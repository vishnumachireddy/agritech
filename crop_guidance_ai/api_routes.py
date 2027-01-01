from fastapi import APIRouter, HTTPException, Depends, Header, Request, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, ConfigDict
from typing import Optional, List, Dict, Any, Literal
from datetime import datetime, timedelta, timezone
from collections import defaultdict
import hmac
import re
import uuid
import json
import time
import os
import asyncio
import secrets
import logging

_PROTECTED_PROFILE_FIELDS = frozenset({
    "id", "role", "password", "is_email_verified", "is_deleted", "is_archived",
    "deleted_at", "deleted_by", "created_at", "email", "_id"
})
_PUBLIC_FARMER_FIELDS = {
    "_id": 0, "id": 1, "full_name": 1, "role": 1, "region": 1, "state": 1,
    "district": 1, "primary_crop": 1, "primary_crops": 1, "secondary_crop": 1,
    "land_area": 1, "total_land_area": 1, "total_yield": 1, "monthly_production": 1,
    "expected_price": 1, "water_availability": 1, "farming_type": 1,
    "harvest_cycle": 1, "farm_name": 1, "irrigation_type": 1, "soil_type": 1,
    "years_of_experience": 1, "avatar_url": 1, "created_at": 1,
}
from auth import verify_password, get_password_hash, create_access_token, decode_access_token
import database as _db_mod
from database import db, profiles_collection, crops_collection, orders_collection, mark_mongo_offline
from cache_service import cache_service
from soft_delete import (
    AUDIT_LOGS,
    ARCHIVED_RECORDS,
    ARCHIVE_BACKUPS,
    RETENTION_POLICIES,
    DEFAULT_RETENTION_POLICIES,
    not_deleted_mongo_filter,
    is_active_record,
    build_soft_delete_fields,
    build_restore_fields,
    check_restore_conflict,
    is_record_inactive_for_archive,
    write_audit_log,
    create_backup_snapshot,
    utc_now_iso,
)
from email_service import (
    send_otp_email,
    send_order_delivery_email,
    send_production_milestone_email,
    send_new_production_availability_email,
    send_harvest_ready_email,
    send_bulk_order_event_email
)

logger = logging.getLogger("agrosmart.api")

router = APIRouter()

# --- Security & Table Configuration ---
ALLOWED_TABLES = {
    "profiles", "crops", "orders", "bulk_orders", "bulk_requests",
    "drone_bookings", "market_prices", "government_schemes", "notifications",
    "farmer_commitments", "farmer_details", "delivery_tracking", "market_trends",
    "historical_prices", "demand_supply_index", "crop_traceability", "spray_providers"
}

# Tables that are safe for public reading and can be cached
CACHABLE_TABLES = {
    "government_schemes": 86400,     # 24h
    "market_prices": 3600,           # 1h
    "spray_providers": 3600,         # 1h
    "market_trends": 1800,           # 30m
    "historical_prices": 7200,       # 2h
    "demand_supply_index": 1800      # 30m
}

# --- Shared In-Memory & Redis Rate Limiter ---
class RateLimiter:
    def __init__(self):
        self.requests: Dict[str, List[float]] = defaultdict(list)

    async def is_allowed(self, client_ip: str, action: str, max_requests: int, window_seconds: int) -> bool:
        if cache_service.is_connected and cache_service.redis_client:
            try:
                key = f"rate:{action}:{client_ip}"
                current = await cache_service.redis_client.incr(key)
                if current == 1:
                    await cache_service.redis_client.expire(key, window_seconds)
                return current <= max_requests
            except Exception:
                pass
        now = time.time()
        key = f"{action}:{client_ip}"
        timestamps = self.requests[key]
        self.requests[key] = [t for t in timestamps if now - t < window_seconds]
        if len(self.requests[key]) >= max_requests:
            return False
        self.requests[key].append(now)
        # Bound memory map size lazily
        if len(self.requests) > 5000:
            stale = [k for k, v in self.requests.items() if not v or now - v[-1] > 3600]
            for sk in stale[:1000]:
                self.requests.pop(sk, None)
        return True

    async def check_rate_limit(self, key: str, max_requests: int, window_seconds: int) -> bool:
        return await self.is_allowed(key, "generic", max_requests, window_seconds)

rate_limiter = RateLimiter()

# --- Auth Helpers ---
def extract_token_user(authorization: Optional[str] = Header(None)) -> Optional[dict]:
    if not authorization or not authorization.startswith("Bearer "):
        return None
    token = authorization.split(" ", 1)[1].strip()
    if not token or token in ("null", "undefined"):
        return None
    return decode_access_token(token)

def require_token_user(authorization: Optional[str] = Header(None)) -> dict:
    user = extract_token_user(authorization)
    if not user or "sub" not in user:
        raise HTTPException(status_code=401, detail="Authentication required. Please log in.")
    return user

# --- Realtime WebSocket Connection Manager (Scoped, Bounded & Monitored) ---
_WS_MAX_CONNECTIONS = int(os.getenv("WS_MAX_CONNECTIONS", "200"))
_WS_PRIVATE_TABLES = frozenset({"orders", "notifications", "drone_bookings", "profiles"})

class ConnectionManager:
    def __init__(self):
        self.active_connections: List[WebSocket] = []
        self._conn_meta: Dict[WebSocket, Dict[str, Any]] = {}

    def _auth_count(self) -> int:
        return sum(1 for m in self._conn_meta.values() if m.get("user_id"))

    async def connect(self, websocket: WebSocket, user: Optional[Dict[str, Any]] = None) -> bool:
        if len(self.active_connections) >= _WS_MAX_CONNECTIONS:
            await websocket.close(code=1013, reason="Server connection capacity reached")
            return False
        await websocket.accept()
        self.active_connections.append(websocket)
        self._conn_meta[websocket] = {
            "user_id": user.get("sub") if user else None,
            "role": user.get("role") if user else None,
            "connected_at": time.monotonic(),
        }
        try:
            from monitoring import monitoring_service
            monitoring_service.record_ws_event(
                "total_connects",
                active_connections=len(self.active_connections),
                authenticated_connections=self._auth_count(),
            )
        except Exception:
            pass
        return True

    def authenticate(self, websocket: WebSocket, user: Dict[str, Any]) -> None:
        if websocket in self._conn_meta:
            self._conn_meta[websocket]["user_id"] = user.get("sub")
            self._conn_meta[websocket]["role"] = user.get("role")
            try:
                from monitoring import monitoring_service
                monitoring_service.record_ws_event(
                    "auth_update",
                    active_connections=len(self.active_connections),
                    authenticated_connections=self._auth_count(),
                )
            except Exception:
                pass

    def disconnect(self, websocket: WebSocket):
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)
        self._conn_meta.pop(websocket, None)
        try:
            from monitoring import monitoring_service
            monitoring_service.record_ws_event(
                "total_disconnects",
                active_connections=len(self.active_connections),
                authenticated_connections=self._auth_count(),
            )
        except Exception:
            pass

    def _can_receive(self, meta: Dict[str, Any], table: str, data: dict) -> bool:
        if table not in _WS_PRIVATE_TABLES:
            return True
        user_id = meta.get("user_id")
        role = meta.get("role")
        if not user_id:
            return False
        if role == "admin":
            return True
        owner_ids = {
            str(data.get(k))
            for k in ("user_id", "farmer_id", "consumer_id", "customer_id", "provider_id")
            if data.get(k) is not None
        }
        if table == "profiles":
            return str(data.get("id")) == str(user_id)
        # If event metadata has no owner keys (e.g., generic invalidation), send only to authenticated users
        return True if not owner_ids else (str(user_id) in owner_ids)

    async def broadcast(self, table: str, event_type: str, data: dict = None):
        payload_data = data or {}
        # Strip sensitive fields before broadcasting over WebSocket
        safe_data = {
            k: v for k, v in payload_data.items()
            if k not in ("password", "otp", "token", "_id", "farmer_email", "customer_email", "phone", "farmer_phone")
        }
        if table in _WS_PRIVATE_TABLES:
            # Emit compact invalidation envelope only (clients re-fetch owner-scoped API data)
            compact = {
                k: safe_data[k]
                for k in ("id", "booking_id", "user_id", "farmer_id", "consumer_id", "customer_id", "provider_id", "status", "soft_deleted", "deleted_at")
                if k in safe_data
            }
            message = {"table": table, "event": event_type, "data": compact}
        else:
            message = {"table": table, "event": event_type, "data": safe_data}

        sent = 0
        for connection in list(self.active_connections):
            meta = self._conn_meta.get(connection, {})
            if not self._can_receive(meta, table, safe_data):
                continue
            try:
                await asyncio.wait_for(connection.send_json(message), timeout=2.0)
                sent += 1
            except Exception:
                self.disconnect(connection)
        if sent:
            try:
                from monitoring import monitoring_service
                monitoring_service.record_ws_event("messages_sent", active_connections=len(self.active_connections))
            except Exception:
                pass

manager = ConnectionManager()

@router.websocket("/ws/db-events")
async def websocket_db_events(websocket: WebSocket):
    from monitoring import monitoring_service
    # Validate Origin header when present
    origin = websocket.headers.get("origin")
    if origin:
        raw_origins = os.getenv(
            "CORS_ORIGINS",
            "http://localhost:5173,http://localhost:8080,http://localhost:3000,http://127.0.0.1:5173,http://127.0.0.1:8080,https://agritech-drab-three.vercel.app,https://smart-farming-rgm.onrender.com,https://agritech-l40h.onrender.com"
        )
        allowed = {o.strip().rstrip("/") for o in raw_origins.split(",") if o.strip()}
        if origin.rstrip("/") not in allowed:
            monitoring_service.record_ws_event("origin_rejections", detail=f"Blocked WS origin {origin}")
            await websocket.close(code=1008, reason="Origin not allowed")
            return

    token_param = websocket.query_params.get("token")
    initial_user = decode_access_token(token_param) if token_param else None
    if token_param and not initial_user:
        monitoring_service.record_ws_event("auth_rejections", detail="Invalid query JWT token")

    connected = await manager.connect(websocket, initial_user)
    if not connected:
        return
    try:
        while True:
            text = await asyncio.wait_for(websocket.receive_text(), timeout=120.0)
            monitoring_service.record_ws_event("messages_received")
            try:
                msg = json.loads(text)
                msg_type = msg.get("type")
                if msg_type == "ping":
                    monitoring_service.record_ws_event("pings_received")
                    await websocket.send_json({"type": "pong", "ts": msg.get("ts")})
                elif msg_type == "auth" and isinstance(msg.get("token"), str):
                    decoded = decode_access_token(msg["token"])
                    if decoded and decoded.get("sub"):
                        manager.authenticate(websocket, decoded)
                        await websocket.send_json({"type": "auth_ok", "role": decoded.get("role")})
                    else:
                        monitoring_service.record_ws_event("auth_rejections", detail="Invalid frame JWT token")
                        await websocket.send_json({"type": "auth_error", "message": "Invalid or expired token"})
            except Exception:
                pass
    except (WebSocketDisconnect, asyncio.TimeoutError, Exception):
        manager.disconnect(websocket)

# --- Auth Routes ---

IN_MEMORY_USERS = [
    {
        "id": "farmer-demo-1",
        "email": "farmer@agri.com",
        "password": get_password_hash("farmer123"),
        "full_name": "Ramesh Kumar",
        "role": "farmer",
        "region": "Andhra Pradesh",
        "phone": "+91 9876543210",
        "created_at": "2026-01-01T00:00:00"
    },
    {
        "id": "farmer-demo-2",
        "email": "suresh@agri.com",
        "password": get_password_hash("farmer123"),
        "full_name": "Suresh Patel",
        "role": "farmer",
        "region": "Maharashtra",
        "phone": "+91 9812345678",
        "created_at": "2026-01-01T00:00:00"
    },
    {
        "id": "farmer-demo-3",
        "email": "balwinder@agri.com",
        "password": get_password_hash("farmer123"),
        "full_name": "Balwinder Singh",
        "role": "farmer",
        "region": "Punjab",
        "phone": "+91 9823456789",
        "created_at": "2026-01-01T00:00:00"
    },
    {
        "id": "farmer-demo-4",
        "email": "venkat@agri.com",
        "password": get_password_hash("farmer123"),
        "full_name": "Venkat Reddy",
        "role": "farmer",
        "region": "Telangana",
        "phone": "+91 9834567890",
        "created_at": "2026-01-01T00:00:00"
    },
    {
        "id": "farmer-demo-5",
        "email": "mallesh@agri.com",
        "password": get_password_hash("farmer123"),
        "full_name": "Mallesh Yadav",
        "role": "farmer",
        "region": "Telangana",
        "phone": "+91 9845678901",
        "created_at": "2026-01-01T00:00:00"
    },
    {
        "id": "farmer-demo-6",
        "email": "basavaraj@agri.com",
        "password": get_password_hash("farmer123"),
        "full_name": "Basavaraj Gowda",
        "role": "farmer",
        "region": "Karnataka",
        "phone": "+91 9856789012",
        "created_at": "2026-01-01T00:00:00"
    },
    {
        "id": "consumer-demo-1",
        "email": "consumer@agri.com",
        "password": get_password_hash("consumer123"),
        "full_name": "Anita Sharma",
        "role": "consumer",
        "region": "Telangana",
        "phone": "+91 9123456789",
        "created_at": "2026-01-01T00:00:00"
    }
]

IN_MEMORY_TABLES: Dict[str, List[dict]] = defaultdict(list)
IN_MEMORY_TABLES["profiles"] = IN_MEMORY_USERS

IN_MEMORY_TABLES["farmer_details"] = [
    {
        "id": "fd-1",
        "user_id": "farmer-demo-1",
        "primary_crop": "Rice",
        "secondary_crop": "Cotton",
        "land_area": 5.5,
        "total_yield": 4500,
        "monthly_production": 400,
        "expected_price": 65,
        "water_availability": "High",
        "farming_type": "Organic",
        "harvest_cycle": "Seasonal",
        "region": "Andhra Pradesh"
    },
    {
        "id": "fd-2",
        "user_id": "farmer-demo-2",
        "primary_crop": "Cotton",
        "secondary_crop": "Soybean",
        "land_area": 7.0,
        "total_yield": 6200,
        "monthly_production": 550,
        "expected_price": 85,
        "water_availability": "Medium",
        "farming_type": "Traditional",
        "harvest_cycle": "Seasonal",
        "region": "Maharashtra"
    },
    {
        "id": "fd-3",
        "user_id": "farmer-demo-3",
        "primary_crop": "Wheat",
        "secondary_crop": "Rice",
        "land_area": 12.0,
        "total_yield": 12000,
        "monthly_production": 1000,
        "expected_price": 75,
        "water_availability": "High",
        "farming_type": "Commercial",
        "harvest_cycle": "Seasonal",
        "region": "Punjab"
    },
    {
        "id": "fd-4",
        "user_id": "farmer-demo-4",
        "primary_crop": "Cotton",
        "secondary_crop": "Maize",
        "land_area": 4.8,
        "total_yield": 3800,
        "monthly_production": 350,
        "expected_price": 60,
        "water_availability": "Medium",
        "farming_type": "Organic",
        "harvest_cycle": "Seasonal",
        "region": "Telangana"
    },
    {
        "id": "fd-5",
        "user_id": "farmer-demo-5",
        "primary_crop": "Rice",
        "secondary_crop": "Maize",
        "land_area": 6.2,
        "total_yield": 5100,
        "monthly_production": 450,
        "expected_price": 58,
        "water_availability": "High",
        "farming_type": "Traditional",
        "harvest_cycle": "Seasonal",
        "region": "Telangana"
    },
    {
        "id": "fd-6",
        "user_id": "farmer-demo-6",
        "primary_crop": "Sugarcane",
        "secondary_crop": "Maize",
        "land_area": 8.5,
        "total_yield": 15000,
        "monthly_production": 1200,
        "expected_price": 90,
        "water_availability": "High",
        "farming_type": "Organic",
        "harvest_cycle": "Annual",
        "region": "Karnataka"
    }
]

IN_MEMORY_TABLES["government_schemes"] = [
    {
        "id": "scheme-1",
        "title": "PM-KISAN (Pradhan Mantri Kisan Samman Nidhi)",
        "category": "Financial",
        "description": "Income support of ₹6,000/- per year in three equal installments to all landholding farmer families.",
        "benefits": ["₹6,000 direct bank transfer per year", "Direct Benefit Transfer (DBT)", "100% Central Govt Funded"],
        "official_url": "https://pmkisan.gov.in/",
        "icon_name": "Landmark",
        "created_at": "2026-01-01T00:00:00"
    },
    {
        "id": "scheme-2",
        "title": "Pradhan Mantri Fasal Bima Yojana (PMFBY)",
        "category": "Insurance",
        "description": "Comprehensive risk insurance coverage to farmers suffering crop loss or damage arising out of natural calamities.",
        "benefits": ["Low premium rate: 1.5% Rabi & 2% Kharif", "Full sum insured protection for calamities", "Fast tech-enabled claim settlement"],
        "official_url": "https://pmfby.gov.in/",
        "icon_name": "ShieldCheck",
        "created_at": "2026-01-02T00:00:00"
    },
    {
        "id": "scheme-3",
        "title": "Paramparagat Krishi Vikas Yojana (PKVY)",
        "category": "Organic",
        "description": "Promotes organic agriculture through cluster approach and Participatory Guarantee System (PGS) certification.",
        "benefits": ["₹50,000/ha financial assistance over 3 years", "Free organic certification support", "Direct market linkage for organic produce"],
        "official_url": "https://pgsindia-ncof.gov.in/",
        "icon_name": "Leaf",
        "created_at": "2026-01-03T00:00:00"
    },
    {
        "id": "scheme-4",
        "title": "Soil Health Card Scheme",
        "category": "Infrastructure",
        "description": "Issues soil health cards to farmers with customized 12-parameter nutrient and fertilizer recommendations.",
        "benefits": ["12-parameter scientific soil testing", "Targeted nutrient dosage guidance", "Lowers fertilizer costs & increases crop yield"],
        "official_url": "https://soilhealth.dac.gov.in/",
        "icon_name": "Building",
        "created_at": "2026-01-04T00:00:00"
    },
    {
        "id": "scheme-5",
        "title": "Kisan Credit Card (KCC) Scheme",
        "category": "Financial",
        "description": "Provides timely and flexible institutional credit to farmers for agriculture and allied activities.",
        "benefits": ["Concessional interest rate at 4% per annum", "Collateral-free loan up to ₹1.60 Lakh", "Flexible repayment schedule matching harvests"],
        "official_url": "https://myscheme.gov.in/schemes/kcc",
        "icon_name": "Landmark",
        "created_at": "2026-01-05T00:00:00"
    },
    {
        "id": "scheme-6",
        "title": "e-NAM (National Agriculture Market)",
        "category": "Marketing",
        "description": "Pan-India electronic trading portal networking APMC mandis to create a unified national agricultural marketplace.",
        "benefits": ["Transparent online electronic price discovery", "Direct market access to bulk buyers nationwide", "Instant online payment settlements"],
        "official_url": "https://enam.gov.in/",
        "icon_name": "BarChart3",
        "created_at": "2026-01-06T00:00:00"
    },
    {
        "id": "scheme-7",
        "title": "Pradhan Mantri Krishi Sinchayee Yojana (PMKSY)",
        "category": "Infrastructure",
        "description": "End-to-end irrigation solution with focus on Per Drop More Crop micro-irrigation systems.",
        "benefits": ["Up to 55% subsidy on drip and sprinkler sets", "Water source sustainability & farm ponds", "Drastic reduction in electricity and water wastage"],
        "official_url": "https://pmksy.gov.in/",
        "icon_name": "Shield",
        "created_at": "2026-01-07T00:00:00"
    }
]

IN_MEMORY_TABLES["orders"] = [
    {
        "id": "order-501",
        "consumer_id": "consumer-demo-1",
        "customer_id": "consumer-demo-1",
        "farmer_id": "farmer-demo-1",
        "crop_id": "crop-101",
        "crop_name": "Organic Sona Masoori Rice",
        "quantity": 50,
        "price_per_kg": 55,
        "total_price": 2750,
        "status": "pending",
        "consumer_name": "Anita Sharma",
        "created_at": datetime.utcnow().isoformat()
    },
    {
        "id": "order-502",
        "consumer_id": "consumer-demo-1",
        "customer_id": "consumer-demo-1",
        "farmer_id": "farmer-demo-1",
        "crop_id": "crop-102",
        "crop_name": "Raw Organic Cotton Bales",
        "quantity": 100,
        "price_per_kg": 120,
        "total_price": 12000,
        "status": "delivered",
        "consumer_name": "Anita Sharma",
        "created_at": datetime.utcnow().isoformat()
    },
    {
        "id": "ord-801",
        "consumer_id": "consumer-demo-1",
        "customer_id": "consumer-demo-1",
        "farmer_id": "farmer-demo-1",
        "crop_id": "crop-101",
        "crop_name": "Organic Sona Masoori Rice",
        "quantity": 50,
        "price_per_kg": 55,
        "total_price": 2750,
        "status": "pending",
        "consumer_name": "Anita Sharma",
        "created_at": datetime.utcnow().isoformat()
    },
    {
        "id": "c3fd72de-2a8c-4a53-8b9a-d6326843435c",
        "consumer_id": "consumer-demo-1",
        "customer_id": "consumer-demo-1",
        "farmer_id": "farmer-demo-1",
        "crop_id": "crop-101",
        "crop_name": "Organic Sona Masoori Rice",
        "quantity": 10,
        "price_per_kg": 55,
        "total_price": 550,
        "status": "pending",
        "consumer_name": "Anita Sharma",
        "created_at": datetime.utcnow().isoformat()
    }
]

IN_MEMORY_TABLES["bulk_orders"] = [
    {
        "id": "bulk-901",
        "customer_id": "consumer-demo-1",
        "consumer_id": "consumer-demo-1",
        "farmer_id": "farmer-demo-1",
        "farmer_name": "Ramesh Kumar",
        "crop_name": "Organic Sona Masoori Rice",
        "quantity_required": 1000,
        "fulfilled_quantity": 250,
        "total_committed": 250,
        "remaining_quantity": 750,
        "progress_pct": 25.0,
        "unit": "kg",
        "region": "Andhra Pradesh",
        "expected_delivery_start": "2026-03-01",
        "expected_delivery_end": "2026-03-15",
        "status": "open",
        "order_type": "bulk",
        "is_bulk": True,
        "created_at": datetime.utcnow().isoformat()
    }
]

IN_MEMORY_TABLES["farmer_commitments"] = [
    {
        "id": "commit-init-1",
        "demand_id": "bulk-901",
        "bulk_order_id": "bulk-901",
        "farmer_id": "farmer-demo-1",
        "farmer_name": "Ramesh Kumar",
        "committed_quantity": 250,
        "status": "committed",
        "created_at": datetime.utcnow().isoformat()
    }
]

IN_MEMORY_TABLES["notifications"] = [
    {
        "id": "notif-init-1",
        "user_id": "farmer-demo-1",
        "title": "Weather Shield Active",
        "message": "Automated sudden weather change detection and registered email alerts are enabled.",
        "type": "weather_alert",
        "severity": "info",
        "read": False,
        "created_at": datetime.utcnow().isoformat()
    }
]

IN_MEMORY_TABLES["crops"] = [
    {
        "id": "crop-101",
        "farmer_id": "farmer-demo-1",
        "farmer_name": "Ramesh Kumar",
        "name": "Organic Sona Masoori Rice",
        "crop_type": "Rice",
        "description": "Premium organic unpolished Sona Masoori rice harvested fresh.",
        "price": 55,
        "quantity": 1200,
        "unit": "kg",
        "location": "Andhra Pradesh",
        "grade": "A+",
        "created_at": datetime.utcnow().isoformat()
    },
    {
        "id": "crop-102",
        "farmer_id": "farmer-demo-2",
        "farmer_name": "Suresh Patel",
        "name": "Raw Organic Cotton Bales",
        "crop_type": "Cotton",
        "description": "High fiber long staple organic cotton.",
        "price": 120,
        "quantity": 800,
        "unit": "kg",
        "location": "Maharashtra",
        "grade": "Super",
        "created_at": datetime.utcnow().isoformat()
    },
    {
        "id": "crop-103",
        "farmer_id": "farmer-demo-3",
        "farmer_name": "Balwinder Singh",
        "name": "Golden Sharbati Wheat",
        "crop_type": "Wheat",
        "description": "Nutrient-rich golden grain Sharbati wheat.",
        "price": 42,
        "quantity": 2500,
        "unit": "kg",
        "location": "Punjab",
        "grade": "A",
        "created_at": datetime.utcnow().isoformat()
    }
]

class RegisterRequest(BaseModel):
    email: str
    password: str
    full_name: str
    role: Literal["farmer", "consumer"]
    otp: Optional[str] = None
    region: Optional[str] = ""
    phone: Optional[str] = ""
    primary_crop: Optional[str] = ""
    secondary_crop: Optional[str] = ""
    land_area: Optional[float] = 0.0
    total_yield: Optional[float] = 0.0
    monthly_production: Optional[float] = 0.0
    expected_price: Optional[float] = 0.0
    water_availability: Optional[str] = "Medium"
    farming_type: Optional[str] = "Mixed"
    harvest_cycle: Optional[str] = "Seasonal"
    latitude: Optional[float] = None
    longitude: Optional[float] = None

class LoginRequest(BaseModel):
    email: str
    password: str

class ProfileUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: Optional[str] = None
    phone: Optional[str] = None
    phone_number: Optional[str] = None
    region: Optional[str] = None
    state: Optional[str] = None
    district: Optional[str] = None
    mandal: Optional[str] = None
    village: Optional[str] = None
    address: Optional[str] = None
    primary_crop: Optional[str] = None
    primary_crops: Optional[str] = None
    secondary_crop: Optional[str] = None
    land_area: Optional[float] = None
    total_land_area: Optional[float] = None
    total_yield: Optional[float] = None
    monthly_production: Optional[float] = None
    expected_price: Optional[float] = None
    water_availability: Optional[str] = None
    farming_type: Optional[str] = None
    harvest_cycle: Optional[str] = None
    avatar_url: Optional[str] = None
    farm_name: Optional[str] = None
    irrigation_type: Optional[str] = None
    soil_type: Optional[str] = None
    years_of_experience: Optional[float] = None
    business_name: Optional[str] = None
    business_type: Optional[str] = None
    preferred_crops: Optional[str] = None
    purchase_volume_capacity: Optional[float] = None

class SendOtpRequest(BaseModel):
    email: str
    purpose: Optional[str] = "verification"

class VerifyOtpRequest(BaseModel):
    email: str
    otp: str

class ResetPasswordRequest(BaseModel):
    email: str
    otp: str
    new_password: str

# Central in-memory OTP storage with TTL fallback
OTP_STORE: Dict[str, dict] = {}

async def dispatch_automated_order_email(order: dict, new_status: str):
    """
    Background worker that fetches customer and farmer email and sends automated
    branded delivery notification receipts in real-time.
    """
    try:
        customer_email = order.get("customer_email") or order.get("buyer_email")
        customer_id = order.get("customer_id") or order.get("user_id")

        if not customer_email and customer_id:
            if _db_mod.is_mongo_online:
                try:
                    p = await profiles_collection.find_one({"id": customer_id}, {"email": 1, "full_name": 1, "_id": 0})
                    if p:
                        customer_email = p.get("email")
                        if not order.get("customer_name") and p.get("full_name"):
                            order["customer_name"] = p["full_name"]
                except Exception:
                    pass
            if not customer_email:
                p = next((u for u in IN_MEMORY_USERS if u.get("id") == customer_id), None)
                if p:
                    customer_email = p.get("email")
                    if not order.get("customer_name") and p.get("full_name"):
                        order["customer_name"] = p["full_name"]

        # Fallback to configured alert email for testing/demo orders
        if not customer_email:
            customer_email = os.getenv("DEFAULT_ALERT_EMAIL", "")

        if customer_email and "@" in customer_email:
            logger.info(f"Triggering automated order email for order {order.get('id')} -> {customer_email} ({new_status})")
            await send_order_delivery_email(customer_email, order, new_status, "consumer")

        farmer_id = order.get("farmer_id")
        if farmer_id:
            farmer_email = None
            if _db_mod.is_mongo_online:
                try:
                    f = await profiles_collection.find_one({"id": farmer_id}, {"email": 1, "full_name": 1, "_id": 0})
                    if f:
                        farmer_email = f.get("email")
                        if not order.get("farmer_name") and f.get("full_name"):
                            order["farmer_name"] = f["full_name"]
                except Exception:
                    pass
            if not farmer_email:
                f = next((u for u in IN_MEMORY_USERS if u.get("id") == farmer_id), None)
                if f:
                    farmer_email = f.get("email")
                    if not order.get("farmer_name") and f.get("full_name"):
                        order["farmer_name"] = f["full_name"]
            if farmer_email and "@" in farmer_email and farmer_email != customer_email:
                await send_order_delivery_email(farmer_email, order, new_status, "farmer")
    except Exception as e:
        logger.error(f"Automated order email dispatch failed: {e}")


async def get_interested_buyers_for_crop(crop_name: str, region: Optional[str] = None) -> list:
    """
    Finds consumer profiles interested in the crop without hardcoded test emails.
    Queries previous orders, bulk contracts, and active consumer profiles.
    """
    interested = []
    seen_emails = set()
    clean_crop = (crop_name or "").strip()

    try:
        if _db_mod.is_mongo_online:
            # 1. Query past orders / bulk_orders matching this crop
            regex_query = {"$regex": re.escape(clean_crop), "$options": "i"} if clean_crop else {"$exists": True}
            orders_cur = db.get_collection("orders").find(
                {"crop_name": regex_query},
                {"customer_email": 1, "consumer_id": 1, "customer_id": 1, "customer_name": 1, "_id": 0}
            ).limit(10)
            past_orders = await orders_cur.to_list(length=10)
            user_ids = set()

            for o in past_orders:
                em = (o.get("customer_email") or "").strip().lower()
                if em and "@" in em and em not in seen_emails:
                    seen_emails.add(em)
                    interested.append({"email": em, "full_name": o.get("customer_name", "Valued Buyer")})
                uid = o.get("consumer_id") or o.get("customer_id")
                if uid:
                    user_ids.add(uid)

            # Query consumer profiles for those user_ids
            if user_ids:
                prof_cur = profiles_collection.find(
                    {"id": {"$in": list(user_ids)}},
                    {"email": 1, "full_name": 1, "_id": 0}
                )
                profiles = await prof_cur.to_list(length=10)
                for p in profiles:
                    em = (p.get("email") or "").strip().lower()
                    if em and "@" in em and em not in seen_emails:
                        seen_emails.add(em)
                        interested.append({"email": em, "full_name": p.get("full_name", "Valued Buyer")})

            # If fewer than 2 buyers found, query all active consumer profiles
            if len(interested) < 3:
                c_cur = profiles_collection.find(
                    {"role": "consumer"},
                    {"email": 1, "full_name": 1, "_id": 0}
                ).limit(5)
                consumers = await c_cur.to_list(length=5)
                for c in consumers:
                    em = (c.get("email") or "").strip().lower()
                    if em and "@" in em and em not in seen_emails:
                        seen_emails.add(em)
                        interested.append({"email": em, "full_name": c.get("full_name", "Registered Consumer")})
    except Exception as e:
        logger.warning(f"Error querying interested buyers for {crop_name}: {e}")

    # Fallback to in-memory demo consumers or default alert email if list is empty
    if not interested:
        for u in IN_MEMORY_USERS:
            if u.get("role") == "consumer":
                em = (u.get("email") or "").strip().lower()
                if em and "@" in em and em not in seen_emails:
                    seen_emails.add(em)
                    interested.append({"email": em, "full_name": u.get("full_name", "Consumer")})

    if not interested:
        alert_email = os.getenv("DEFAULT_ALERT_EMAIL", "")
        interested.append({"email": alert_email, "full_name": "AgroSmart Procurement Partner"})

    return interested


async def dispatch_crop_production_events(crop: dict, event: str = "created"):
    """Dispatches automated milestone emails when a farmer lists new production availability."""
    try:
        crop_name = crop.get("name") or crop.get("crop_name", "Produce")
        farmer_id = crop.get("farmer_id")
        farmer_name = crop.get("farmer_name", "Farmer")
        farmer_email = crop.get("farmer_email")

        # Resolve farmer email
        if not farmer_email and farmer_id and _db_mod.is_mongo_online:
            try:
                p = await profiles_collection.find_one({"id": farmer_id}, {"email": 1, "full_name": 1, "_id": 0})
                if p:
                    farmer_email = p.get("email")
                    farmer_name = p.get("full_name", farmer_name)
            except Exception:
                pass

        if not farmer_email:
            farmer_email = os.getenv("DEFAULT_ALERT_EMAIL", "")

        # 1. Notify farmer of published production batch
        if farmer_email and "@" in farmer_email:
            await send_new_production_availability_email(farmer_email, crop, farmer_name)

        # 2. Identify interested buyers and dispatch email
        buyers = await get_interested_buyers_for_crop(crop_name, crop.get("location"))
        for buyer in buyers:
            b_email = buyer["email"]
            if b_email != farmer_email:
                await send_new_production_availability_email(b_email, crop, buyer["full_name"])

        # 3. Broadcast to notification center
        await manager.broadcast("notifications", "INSERT", {
            "id": f"notif-p-{uuid.uuid4().hex[:8]}",
            "title": f"🌾 New Produce Listing: {crop_name}",
            "message": f"Farmer {farmer_name} published {crop.get('quantity', crop.get('available_quantity', ''))} {crop.get('unit', 'kg')} of {crop_name}.",
            "type": "production_listing",
            "created_at": datetime.utcnow().isoformat()
        })
    except Exception as e:
        logger.error(f"Error in dispatch_crop_production_events: {e}")


async def dispatch_crop_production_update_events(previous_crop: dict, update_data: dict):
    """
    Triggered when a farmer updates production quantity or status (e.g. 5,000kg -> 3,000kg or harvest_ready).
    Notifies eligible consumers/buyers and the farmer.
    """
    try:
        merged = dict(previous_crop)
        merged.update(update_data)

        crop_name = merged.get("name") or merged.get("crop_name", "Produce")
        farmer_name = merged.get("farmer_name", "Farmer")
        farmer_id = merged.get("farmer_id")
        farmer_email = merged.get("farmer_email")

        if not farmer_email and farmer_id and _db_mod.is_mongo_online:
            try:
                p = await profiles_collection.find_one({"id": farmer_id}, {"email": 1, "full_name": 1, "_id": 0})
                if p:
                    farmer_email = p.get("email")
                    farmer_name = p.get("full_name", farmer_name)
            except Exception:
                pass

        if not farmer_email:
            farmer_email = os.getenv("DEFAULT_ALERT_EMAIL", "")

        old_qty = float(previous_crop.get("available_quantity", previous_crop.get("quantity", 0)))
        new_qty = float(update_data.get("available_quantity", update_data.get("quantity", old_qty)))

        status = str(update_data.get("production_status") or update_data.get("status") or "").strip().lower()

        buyers = await get_interested_buyers_for_crop(crop_name, merged.get("location"))

        # Event A: Quantity Update Milestone
        if new_qty != old_qty:
            logger.info(f"[PROD MILESTONE] Crop {crop_name} quantity changed from {old_qty} to {new_qty}")
            # Notify farmer
            if farmer_email and "@" in farmer_email:
                await send_production_milestone_email(farmer_email, merged, old_qty, new_qty, farmer_name, is_farmer=True)
            # Notify eligible buyers
            for buyer in buyers:
                if buyer["email"] != farmer_email:
                    await send_production_milestone_email(buyer["email"], merged, old_qty, new_qty, buyer["full_name"], is_farmer=False)

            # Update notification center
            await manager.broadcast("notifications", "INSERT", {
                "id": f"notif-q-{uuid.uuid4().hex[:8]}",
                "title": f"🌾 Production Update: {crop_name}",
                "message": f"Farmer {farmer_name} updated available quantity to {new_qty} {merged.get('unit', 'kg')}.",
                "type": "production_update",
                "created_at": datetime.utcnow().isoformat()
            })

        # Event B: Harvest Ready Status
        if status == "harvest_ready":
            logger.info(f"[HARVEST READY] Crop {crop_name} is now harvest ready!")
            if farmer_email and "@" in farmer_email:
                await send_harvest_ready_email(farmer_email, merged, farmer_name)
            for buyer in buyers:
                if buyer["email"] != farmer_email:
                    await send_harvest_ready_email(buyer["email"], merged, buyer["full_name"])

            await manager.broadcast("notifications", "INSERT", {
                "id": f"notif-h-{uuid.uuid4().hex[:8]}",
                "title": f"🎉 Harvest Ready: {crop_name}",
                "message": f"{crop_name} produced by {farmer_name} is now ready for collection and dispatch.",
                "type": "harvest_ready",
                "created_at": datetime.utcnow().isoformat()
            })
    except Exception as e:
        logger.error(f"Error in dispatch_crop_production_update_events: {e}")


async def dispatch_bulk_order_lifecycle_email(order: dict, event_type: str):
    """Dispatches bulk order placement, acceptance, rejection, and completion emails."""
    try:
        customer_email = order.get("customer_email") or order.get("consumer_email")
        customer_id = order.get("customer_id") or order.get("consumer_id")
        farmer_email = order.get("farmer_email")
        farmer_id = order.get("farmer_id")

        if not customer_email and customer_id and _db_mod.is_mongo_online:
            try:
                p = await profiles_collection.find_one({"id": customer_id}, {"email": 1, "full_name": 1, "_id": 0})
                if p:
                    customer_email = p.get("email")
                    order.setdefault("customer_name", p.get("full_name"))
            except Exception:
                pass

        if not farmer_email and farmer_id and _db_mod.is_mongo_online:
            try:
                p = await profiles_collection.find_one({"id": farmer_id}, {"email": 1, "full_name": 1, "_id": 0})
                if p:
                    farmer_email = p.get("email")
                    order.setdefault("farmer_name", p.get("full_name"))
            except Exception:
                pass

        default_alert = os.getenv("DEFAULT_ALERT_EMAIL", "")
        if not customer_email:
            customer_email = default_alert
        if not farmer_email:
            farmer_email = default_alert

        # Dispatch to buyer
        if customer_email and "@" in customer_email:
            await send_bulk_order_event_email(customer_email, order, event_type=event_type, recipient_role="consumer")

        # Dispatch to farmer
        if farmer_email and "@" in farmer_email and farmer_email != customer_email:
            await send_bulk_order_event_email(farmer_email, order, event_type=event_type, recipient_role="farmer")

        # Live notification center broadcast
        crop_name = order.get("crop_name", "Bulk Crop")
        order_id = str(order.get("id", ""))[:8]
        await manager.broadcast("notifications", "INSERT", {
            "id": f"notif-bo-{uuid.uuid4().hex[:8]}",
            "title": f"📦 Bulk Order #{order_id} {event_type.upper()}",
            "message": f"Bulk contract for {order.get('quantity_required', order.get('quantity', ''))} {order.get('unit', 'kg')} of {crop_name} is {event_type}.",
            "type": "bulk_order_event",
            "created_at": datetime.utcnow().isoformat()
        })
    except Exception as e:
        logger.error(f"Error in dispatch_bulk_order_lifecycle_email: {e}")


@router.post("/api/auth/register")
async def register(req: RegisterRequest, request: Request):
    from monitoring import monitoring_service
    client_ip = request.client.host if request.client else "unknown"
    if not await rate_limiter.is_allowed(client_ip, "register", max_requests=15, window_seconds=300):
        raise HTTPException(status_code=429, detail="Too many registration attempts. Please try again shortly.")

    clean_email = req.email.strip().lower()
    if req.role not in ("farmer", "consumer"):
        monitoring_service.record_auth_event("register_blocked", detail=f"Rejected role {req.role}")
        raise HTTPException(status_code=400, detail="Role must be 'farmer' or 'consumer'.")
    existing = None
    if _db_mod.is_mongo_online:
        try:
            existing = await profiles_collection.find_one({"email": clean_email})
        except Exception as e:
            _db_mod.mark_mongo_offline(error=str(e))
            logger.warning("MongoDB query fallback for existing user: %s", e)

    if not existing:
        existing = next((u for u in IN_MEMORY_USERS if u["email"].lower() == clean_email), None)

    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")

    if req.otp:
        clean_otp = req.otp.strip()
        record = OTP_STORE.get(clean_email)
        if not record and _db_mod.is_mongo_online:
            try:
                record = await db.get_collection("auth_otps").find_one({"email": clean_email})
            except Exception:
                _db_mod.mark_mongo_offline()
        if not record or not hmac.compare_digest(str(record.get("otp", "")).strip(), clean_otp):
            monitoring_service.record_auth_event("otp_failed", detail="register")
            raise HTTPException(status_code=400, detail="Invalid verification code. Please check your email.")
        expires_at = record.get("expires_at", datetime.min)
        if expires_at.tzinfo is not None:
            expires_at = expires_at.astimezone(timezone.utc).replace(tzinfo=None)
        if datetime.utcnow() > expires_at:
            raise HTTPException(status_code=400, detail="Verification code has expired. Please request a new OTP.")
    
    user_id = str(uuid.uuid4())
    # Run CPU-intensive bcrypt hashing off the async event loop so concurrent logins never stall
    hashed_pw = await asyncio.to_thread(get_password_hash, req.password)
    
    new_user = {
        "id": user_id,
        "email": clean_email,
        "password": hashed_pw,
        "full_name": req.full_name,
        "role": req.role,
        "is_email_verified": True if req.otp else False,
        "region": req.region,
        "phone": req.phone,
        "primary_crop": req.primary_crop,
        "secondary_crop": req.secondary_crop,
        "land_area": req.land_area,
        "total_yield": req.total_yield,
        "monthly_production": req.monthly_production,
        "expected_price": req.expected_price,
        "water_availability": req.water_availability,
        "farming_type": req.farming_type,
        "harvest_cycle": req.harvest_cycle,
        "latitude": req.latitude,
        "longitude": req.longitude,
        "created_at": datetime.utcnow().isoformat()
    }

    if _db_mod.is_mongo_online:
        try:
            await profiles_collection.insert_one(dict(new_user))
        except Exception as e:
            _db_mod.mark_mongo_offline(error=str(e))
            logger.warning("MongoDB insert warning for user profile: %s", e)

    user_dict = dict(new_user)
    user_dict.pop("_id", None)
    IN_MEMORY_USERS.append(user_dict)

    try:
        await manager.broadcast("profiles", "INSERT", {"id": user_id})
    except Exception:
        pass

    monitoring_service.record_auth_event("register_success", user_id=user_id)
    token = create_access_token({"sub": user_id, "role": req.role})
    safe_user = {k: v for k, v in user_dict.items() if k != "password"}
    return {"token": token, "user": safe_user}

def _demo_accounts_enabled() -> bool:
    env_flag = os.getenv("ENABLE_DEMO_ACCOUNTS")
    if env_flag is not None:
        return env_flag.strip().lower() in ("true", "1", "yes")
    is_prod = os.getenv("ENVIRONMENT", "development").lower() == "production" or os.getenv("RENDER", "").lower() == "true"
    return not is_prod

@router.post("/api/auth/login")
async def login(req: LoginRequest, request: Request):
    from monitoring import monitoring_service
    client_ip = request.client.host if request.client else "unknown"
    if not await rate_limiter.is_allowed(client_ip, "login", max_requests=25, window_seconds=300):
        raise HTTPException(status_code=429, detail="Too many login attempts. Please wait a few minutes.")

    clean_email = req.email.strip().lower()

    user = None
    if _db_mod.is_mongo_online:
        try:
            user = await profiles_collection.find_one({"email": clean_email})
        except Exception as e:
            _db_mod.mark_mongo_offline(error=str(e))
            logger.warning("MongoDB query fallback for login: %s", e)

    # Check in-memory users only when MongoDB returned no user (or demo accounts enabled outside production)
    if not user and (_demo_accounts_enabled() or not _db_mod.is_mongo_online):
        user = next((u for u in IN_MEMORY_USERS if u["email"].lower() == clean_email), None)

    if not user or not await asyncio.to_thread(verify_password, req.password, user.get("password", "")):
        monitoring_service.record_auth_event("login_failure")
        raise HTTPException(status_code=400, detail="Invalid credentials. Please check email and password.")

    monitoring_service.record_auth_event("login_success", user_id=user["id"])
    token = create_access_token({"sub": user["id"], "role": user["role"]})
    safe_user = {k: v for k, v in user.items() if k not in ("password", "_id")}
    return {"token": token, "user": safe_user}

@router.get("/api/auth/me")
async def get_me(authorization: Optional[str] = Header(None)):
    # Strictly require authenticated Bearer token (fixes unauthenticated ?user_id= IDOR)
    payload = require_token_user(authorization)
    target_id = payload["sub"]

    user = None
    if _db_mod.is_mongo_online:
        try:
            user = await profiles_collection.find_one({"id": target_id}, {"_id": 0, "password": 0})
        except Exception as e:
            _db_mod.mark_mongo_offline(error=str(e))
            logger.warning("MongoDB query fallback for me endpoint: %s", e)

    if not user:
        user = next((u for u in IN_MEMORY_USERS if u["id"] == target_id), None)

    if not user:
        raise HTTPException(status_code=404, detail="User profile not found")

    safe_user = {k: v for k, v in user.items() if k not in ("password", "_id")}
    return safe_user

@router.put("/api/auth/profile")
async def update_profile(req: ProfileUpdateRequest, authorization: Optional[str] = Header(None)):
    payload = require_token_user(authorization)
    target_id = payload["sub"]
    update_data = {k: v for k, v in req.model_dump(exclude_none=True).items() if k not in _PROTECTED_PROFILE_FIELDS}

    if update_data:
        if _db_mod.is_mongo_online:
            try:
                await profiles_collection.update_one({"id": target_id}, {"$set": update_data})
            except Exception as e:
                _db_mod.mark_mongo_offline(error=str(e))
                logger.warning("MongoDB update warning for profile: %s", e)

        for u in IN_MEMORY_USERS:
            if u["id"] == target_id:
                u.update(update_data)

    return await get_me(authorization=authorization)

# --- Email OTP Verification & Password Recovery Endpoints ---

@router.post("/api/auth/send-otp")
async def send_otp_endpoint(req: SendOtpRequest, request: Request):
    from monitoring import monitoring_service
    client_ip = request.client.host if request.client else "unknown"
    if not await rate_limiter.is_allowed(client_ip, "send_otp", max_requests=10, window_seconds=300):
        raise HTTPException(status_code=429, detail="Too many OTP requests. Please wait before requesting another code.")
    monitoring_service.record_auth_event("otp_sent")
    email = req.email.strip().lower()
    if not email or "@" not in email:
        raise HTTPException(status_code=400, detail="A valid email address is required")

    otp = f"{secrets.randbelow(900000) + 100000}"
    expires_at = datetime.utcnow() + timedelta(minutes=10)

    otp_data = {
        "email": email,
        "otp": otp,
        "purpose": req.purpose or "Verification",
        "expires_at": expires_at,
        "verified": False,
        "created_at": datetime.utcnow().isoformat()
    }

    OTP_STORE[email] = otp_data

    if _db_mod.is_mongo_online:
        try:
            await db.get_collection("auth_otps").update_one(
                {"email": email},
                {"$set": otp_data},
                upsert=True
            )
        except Exception as e:
            logger.warning(f"Failed to persist OTP to MongoDB: {e}")

    # Dispatch email
    dispatch_res = await send_otp_email(email, otp, req.purpose or "Verification")
    if dispatch_res.get("status") == "error":
        error_msg = dispatch_res.get("error", "SMTP delivery failure")
        logger.error(f"Failed to dispatch OTP email to {email}: {error_msg}")
        raise HTTPException(
            status_code=502,
            detail=f"Email delivery error: {error_msg}. If using Brevo SMTP, please ensure your IP address is authorized in Brevo or use Gmail App Password."
        )

    logger.info(f"Dispatched automated OTP to {email} for {req.purpose}")

    return {
        "success": True,
        "message": f"6-digit verification code dispatched to {email}",
        "expires_in_seconds": 600,
        "mode": dispatch_res.get("mode")
    }

@router.post("/api/auth/verify-otp")
async def verify_otp_endpoint(req: VerifyOtpRequest, request: Request):
    from monitoring import monitoring_service
    client_ip = request.client.host if request.client else "unknown"
    if not await rate_limiter.is_allowed(client_ip, "verify_otp", max_requests=15, window_seconds=300):
        raise HTTPException(status_code=429, detail="Too many verification attempts. Please wait before trying again.")

    email = req.email.strip().lower()
    otp = req.otp.strip()

    record = OTP_STORE.get(email)
    if not record and _db_mod.is_mongo_online:
        try:
            record = await db.get_collection("auth_otps").find_one({"email": email})
        except Exception:
            pass

    if not record:
        monitoring_service.record_auth_event("otp_failed", detail="missing_otp")
        raise HTTPException(status_code=400, detail="No active verification code found for this email. Please request a new OTP.")

    exp = record.get("expires_at", datetime.min)
    if exp.tzinfo is not None:
        exp = exp.astimezone(timezone.utc).replace(tzinfo=None)
    if datetime.utcnow() > exp:
        monitoring_service.record_auth_event("otp_failed", detail="expired")
        raise HTTPException(status_code=400, detail="Verification code has expired. Please request a fresh OTP.")

    if not hmac.compare_digest(str(record.get("otp", "")), otp):
        monitoring_service.record_auth_event("otp_failed", detail="invalid_code")
        raise HTTPException(status_code=400, detail="Invalid verification code. Please check and try again.")

    record["verified"] = True
    OTP_STORE[email] = record

    if _db_mod.is_mongo_online:
        try:
            await db.get_collection("auth_otps").update_one({"email": email}, {"$set": {"verified": True}})
            await profiles_collection.update_many({"email": email}, {"$set": {"is_email_verified": True}})
        except Exception:
            pass

    return {
        "success": True,
        "verified": True,
        "message": "Email verified."
    }

@router.post("/api/auth/reset-password")
async def reset_password_endpoint(req: ResetPasswordRequest, request: Request):
    from monitoring import monitoring_service
    client_ip = request.client.host if request.client else "unknown"
    if not await rate_limiter.is_allowed(client_ip, "reset_password", max_requests=10, window_seconds=300):
        raise HTTPException(status_code=429, detail="Too many password reset attempts. Please wait before trying again.")

    email = req.email.strip().lower()
    otp = req.otp.strip()
    new_password = req.new_password

    if not new_password or len(new_password) < 6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters")

    record = OTP_STORE.get(email)
    if not record and _db_mod.is_mongo_online:
        try:
            record = await db.get_collection("auth_otps").find_one({"email": email})
        except Exception:
            pass

    if not record or not hmac.compare_digest(str(record.get("otp", "")), otp):
        monitoring_service.record_auth_event("otp_failed", detail="reset_invalid")
        raise HTTPException(status_code=400, detail="Invalid or missing OTP code for password reset")

    exp = record.get("expires_at", datetime.min)
    if exp.tzinfo is not None:
        exp = exp.astimezone(timezone.utc).replace(tzinfo=None)
    if datetime.utcnow() > exp:
        monitoring_service.record_auth_event("otp_failed", detail="reset_expired")
        raise HTTPException(status_code=400, detail="OTP has expired. Please request a fresh reset code")

    hashed_pw = await asyncio.to_thread(get_password_hash, new_password)

    user_found = False
    if _db_mod.is_mongo_online:
        try:
            res = await profiles_collection.update_many({"email": email}, {"$set": {"password": hashed_pw}})
            if res.modified_count > 0:
                user_found = True
        except Exception as e:
            logger.error(f"Error resetting password in MongoDB: {e}")

    for u in IN_MEMORY_USERS:
        if u.get("email") == email:
            u["password"] = hashed_pw
            user_found = True

    if not user_found:
        raise HTTPException(status_code=404, detail="No registered account found with this email address")

    OTP_STORE.pop(email, None)
    if _db_mod.is_mongo_online:
        try:
            await db.get_collection("auth_otps").delete_many({"email": email})
        except Exception:
            pass

    logger.info(f"Successfully reset password for {email}")
    return {
        "success": True,
        "message": "Password reset successfully. You can now log in with your new password."
    }

# --- Specific RPC Endpoints ---

@router.api_route("/api/rpc/{func_name}", methods=["GET", "POST"])
async def call_rpc(func_name: str, request: Request):
    try:
        if func_name == "get_public_farmer_profiles":
            cursor = profiles_collection.find(not_deleted_mongo_filter({"role": "farmer"}), _PUBLIC_FARMER_FIELDS)
            farmers = await cursor.to_list(length=1000)
            if farmers:
                return farmers
        if func_name in ("count_farmers", "count_farmers_rpc"):
            count = await profiles_collection.count_documents(not_deleted_mongo_filter({"role": "farmer"}))
            return count
        if func_name == "count_consumers":
            count = await profiles_collection.count_documents(not_deleted_mongo_filter({"role": "consumer"}))
            return count
        if func_name == "get_avg_market_price":
            cursor = db.get_collection("crops").find(not_deleted_mongo_filter({}), {"price": 1, "_id": 0})
            rows = await cursor.to_list(length=1000)
            prices = [float(r["price"]) for r in rows if isinstance(r.get("price"), (int, float)) and r["price"] > 0]
            if prices:
                return round(sum(prices) / len(prices), 2)
    except Exception as e:
        logger.warning("MongoDB RPC fallback for %s: %s", func_name, e)

    if func_name == "get_public_farmer_profiles":
        return [{k: v for k, v in u.items() if k in _PUBLIC_FARMER_FIELDS and k != "_id"} for u in IN_MEMORY_USERS if u.get("role") == "farmer" and is_active_record(u)]
    if func_name in ("count_farmers", "count_farmers_rpc"):
        return len([u for u in IN_MEMORY_USERS if u.get("role") == "farmer" and is_active_record(u)])
    if func_name == "count_consumers":
        return len([u for u in IN_MEMORY_USERS if u.get("role") == "consumer" and is_active_record(u)])
    if func_name == "get_avg_market_price":
        active_prices = [float(c["price"]) for c in IN_MEMORY_TABLES.get("crops", []) if is_active_record(c) and isinstance(c.get("price"), (int, float)) and c["price"] > 0]
        return round(sum(active_prices) / len(active_prices), 2) if active_prices else 0.0

    return []


# --- Soft-Delete, Restore, Archival, Retention Policies & Audit Log Admin Endpoints ---

def _require_admin(authorization: Optional[str] = Header(None)) -> dict:
    user = require_token_user(authorization)
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Administrator authorization required.")
    return user


class RetentionPolicyUpdateRequest(BaseModel):
    inactivity_archive_days: Optional[int] = None
    permanent_purge_days: Optional[int] = None
    archive_statuses: Optional[List[str]] = None
    auto_purge_enabled: Optional[bool] = None


class ArchiveRunRequest(BaseModel):
    table: Optional[str] = None
    override_days: Optional[int] = None
    dry_run: bool = True
    reason: Optional[str] = "Scheduled inactivity archival"


class PurgeRunRequest(BaseModel):
    table: str
    backup_id: Optional[str] = None
    confirm_permanent_purge: bool = False
    dry_run: bool = True
    reason: Optional[str] = "Approved retention purge"


class RestoreRecordRequest(BaseModel):
    reason: Optional[str] = "Restored by administrator"


def _get_table_mem_store(table: str) -> List[dict]:
    if table == "profiles":
        return IN_MEMORY_USERS
    return IN_MEMORY_TABLES.get(table, [])


async def _fetch_all_raw(table: str, query: Optional[dict] = None) -> List[dict]:
    q = query or {}
    if _db_mod.is_mongo_online:
        try:
            cur = db.get_collection(table).find(q, {"_id": 0, "password": 0})
            rows = await cur.to_list(length=5000)
            if rows is not None:
                # Merge any in-memory-only records not yet synced? Only if Mongo returned empty
                if rows or table not in IN_MEMORY_TABLES:
                    return rows
        except Exception as exc:
            logger.warning(f"Mongo _fetch_all_raw fallback for {table}: {exc}")

    rows = []
    for r in _get_table_mem_store(table):
        if all(str(r.get(k)) == str(v) for k, v in q.items() if k != "$and"):
            rows.append({k: v for k, v in r.items() if k not in ("_id", "password")})
    return rows


@router.get("/api/admin/retention-policies")
async def get_retention_policies(authorization: Optional[str] = Header(None)):
    _require_admin(authorization)
    return {"policies": RETENTION_POLICIES, "defaults": DEFAULT_RETENTION_POLICIES}


@router.put("/api/admin/retention-policies/{table}")
async def update_retention_policy(
    table: str,
    req: RetentionPolicyUpdateRequest,
    authorization: Optional[str] = Header(None),
):
    admin = _require_admin(authorization)
    if table not in RETENTION_POLICIES:
        raise HTTPException(status_code=404, detail=f"No retention policy for collection '{table}'.")

    policy = RETENTION_POLICIES[table]
    if req.inactivity_archive_days is not None:
        if req.inactivity_archive_days < 7:
            raise HTTPException(status_code=400, detail="inactivity_archive_days must be at least 7.")
        policy["inactivity_archive_days"] = int(req.inactivity_archive_days)
    if req.permanent_purge_days is not None:
        if policy.get("protected"):
            raise HTTPException(
                status_code=400,
                detail=f"Collection '{table}' is protected historical data and cannot have automatic permanent purge enabled.",
            )
        if req.permanent_purge_days < int(policy["inactivity_archive_days"]):
            raise HTTPException(
                status_code=400,
                detail="permanent_purge_days must be >= inactivity_archive_days.",
            )
        policy["permanent_purge_days"] = int(req.permanent_purge_days)
    if req.archive_statuses is not None:
        policy["archive_statuses"] = list(req.archive_statuses)
    if req.auto_purge_enabled is not None:
        if req.auto_purge_enabled and policy.get("protected"):
            raise HTTPException(
                status_code=400,
                detail=f"Cannot enable auto_purge on protected collection '{table}'.",
            )
        policy["auto_purge_enabled"] = bool(req.auto_purge_enabled)

    if _db_mod.is_mongo_online:
        try:
            await db.get_collection("retention_policies").update_one(
                {"table_name": table},
                {"$set": {**policy, "table_name": table, "updated_at": utc_now_iso(), "updated_by": admin["sub"]}},
                upsert=True,
            )
        except Exception as exc:
            logger.warning(f"Failed to persist retention policy for {table}: {exc}")

    await write_audit_log(
        action="policy_update",
        table=table,
        record_id=table,
        actor_id=admin["sub"],
        actor_role="admin",
        reason="Updated retention policy thresholds",
        metadata=policy,
        db=db,
        is_mongo_online=_db_mod.is_mongo_online,
    )
    return {"table": table, "policy": policy}


@router.get("/api/admin/deleted-records/{table}")
async def list_deleted_records(table: str, authorization: Optional[str] = Header(None)):
    _require_admin(authorization)
    if table not in ALLOWED_TABLES:
        raise HTTPException(status_code=400, detail=f"Collection '{table}' is not allowed.")
    rows = await _fetch_all_raw(table, {"is_deleted": True})
    return {"table": table, "count": len(rows), "records": rows}


@router.post("/api/admin/records/{table}/{record_id}/restore")
async def restore_soft_deleted_record(
    table: str,
    record_id: str,
    req: Optional[RestoreRecordRequest] = None,
    authorization: Optional[str] = Header(None),
):
    admin = _require_admin(authorization)
    if table not in ALLOWED_TABLES:
        raise HTTPException(status_code=400, detail=f"Collection '{table}' is not allowed.")

    all_rows = await _fetch_all_raw(table)
    target = next((r for r in all_rows if str(r.get("id")) == str(record_id) or str(r.get("booking_id")) == str(record_id)), None)
    if not target:
        raise HTTPException(status_code=404, detail=f"Record '{record_id}' not found in '{table}'.")
    if not target.get("is_deleted"):
        raise HTTPException(status_code=400, detail=f"Record '{record_id}' is not soft-deleted.")

    # Duplicate-prevention check against currently active records
    active_rows = [r for r in all_rows if is_active_record(r) and str(r.get("id")) != str(record_id)]
    conflict = check_restore_conflict(table, target, active_rows)
    if conflict:
        raise HTTPException(status_code=409, detail=conflict)

    restore_fields = build_restore_fields(actor_id=admin["sub"])
    if _db_mod.is_mongo_online:
        try:
            await db.get_collection(table).update_many(
                {"$or": [{"id": record_id}, {"booking_id": record_id}]},
                {"$set": restore_fields},
            )
        except Exception as exc:
            logger.warning(f"Mongo restore warning for {table}/{record_id}: {exc}")

    for r in _get_table_mem_store(table):
        if str(r.get("id")) == str(record_id) or str(r.get("booking_id")) == str(record_id):
            r.update(restore_fields)

    restored = {**target, **restore_fields}
    await write_audit_log(
        action="restore",
        table=table,
        record_id=record_id,
        actor_id=admin["sub"],
        actor_role="admin",
        reason=(req.reason if req else "Restored by administrator"),
        db=db,
        is_mongo_online=_db_mod.is_mongo_online,
    )
    await manager.broadcast(table, "INSERT", restored)
    try:
        await cache_service.delete_namespace(table)
    except Exception:
        pass
    return {"status": "restored", "table": table, "record_id": record_id, "record": restored}


@router.get("/api/admin/inactive-candidates")
async def scan_inactive_candidates(
    table: Optional[str] = None,
    override_days: Optional[int] = None,
    authorization: Optional[str] = Header(None),
):
    _require_admin(authorization)
    tables_to_scan = [table] if table else list(RETENTION_POLICIES.keys())
    report: Dict[str, Any] = {}
    for t in tables_to_scan:
        if t not in ALLOWED_TABLES:
            continue
        rows = await _fetch_all_raw(t)
        eligible = []
        for r in rows:
            ok, why = is_record_inactive_for_archive(t, r, override_days=override_days)
            if ok:
                eligible.append({
                    "id": r.get("id") or r.get("booking_id"),
                    "status": r.get("status") or r.get("production_status"),
                    "reason": why,
                    "created_at": r.get("created_at"),
                    "updated_at": r.get("updated_at"),
                    "deleted_at": r.get("deleted_at"),
                })
        report[t] = {
            "protected": bool(RETENTION_POLICIES.get(t, {}).get("protected", True)),
            "inactivity_archive_days": override_days or RETENTION_POLICIES.get(t, {}).get("inactivity_archive_days"),
            "eligible_count": len(eligible),
            "candidates": eligible[:100],
        }
    return {"dry_run": True, "scanned_at": utc_now_iso(), "report": report}


@router.post("/api/admin/archive/run")
async def run_archival(req: ArchiveRunRequest, authorization: Optional[str] = Header(None)):
    admin = _require_admin(authorization)
    tables = [req.table] if req.table else list(RETENTION_POLICIES.keys())
    summary: Dict[str, Any] = {}

    for t in tables:
        if t not in ALLOWED_TABLES:
            raise HTTPException(status_code=400, detail=f"Collection '{t}' is not permitted.")
        rows = await _fetch_all_raw(t)
        to_archive = [
            (r, why) for r in rows
            for ok, why in [is_record_inactive_for_archive(t, r, override_days=req.override_days)]
            if ok
        ]
        if req.dry_run or not to_archive:
            summary[t] = {"dry_run": req.dry_run, "eligible_count": len(to_archive), "archived_count": 0}
            continue

        backup_info = await create_backup_snapshot(
            table=t,
            records=[r for r, _ in to_archive],
            actor_id=admin["sub"],
            reason=f"Pre-archive snapshot: {req.reason}",
            db=db,
            is_mongo_online=_db_mod.is_mongo_online,
        )
        now = utc_now_iso()
        archived_count = 0
        for rec, why in to_archive:
            rec_id = str(rec.get("id") or rec.get("booking_id") or "")
            archive_doc = {
                "id": f"arch-{uuid.uuid4().hex[:10]}",
                "source_collection": t,
                "source_record_id": rec_id,
                "payload": rec,
                "archive_reason": f"{req.reason} ({why})",
                "archived_by": admin["sub"],
                "archived_at": now,
                "backup_id": backup_info["backup_id"],
            }
            ARCHIVED_RECORDS.insert(0, archive_doc)
            if _db_mod.is_mongo_online:
                try:
                    await db.get_collection("archived_records").insert_one(dict(archive_doc))
                    await db.get_collection(t).update_one(
                        {"id": rec_id},
                        {"$set": {"is_archived": True, "archived_at": now, "updated_at": now}},
                    )
                except Exception as exc:
                    logger.warning(f"Archive write error for {t}/{rec_id}: {exc}")
            for m in _get_table_mem_store(t):
                if str(m.get("id")) == rec_id or str(m.get("booking_id")) == rec_id:
                    m["is_archived"] = True
                    m["archived_at"] = now
                    m["updated_at"] = now
            await write_audit_log(
                action="archive",
                table=t,
                record_id=rec_id,
                actor_id=admin["sub"],
                actor_role="admin",
                reason=archive_doc["archive_reason"],
                backup_id=backup_info["backup_id"],
                db=db,
                is_mongo_online=_db_mod.is_mongo_online,
            )
            archived_count += 1

        try:
            await cache_service.delete_namespace(t)
        except Exception:
            pass
        summary[t] = {
            "dry_run": False,
            "eligible_count": len(to_archive),
            "archived_count": archived_count,
            "backup_id": backup_info["backup_id"],
        }

    return {"executed_at": utc_now_iso(), "dry_run": req.dry_run, "summary": summary}


@router.post("/api/admin/purge/run")
async def run_controlled_purge(req: PurgeRunRequest, authorization: Optional[str] = Header(None)):
    """
    Controlled permanent purge ONLY for non-protected operational log collections
    that have already been archived AND backed up with a verified backup_id.
    Never executes automatically or on protected financial/booking/farmer/crop history.
    """
    admin = _require_admin(authorization)
    if req.table not in RETENTION_POLICIES:
        raise HTTPException(status_code=404, detail=f"Unknown collection '{req.table}'.")
    policy = RETENTION_POLICIES[req.table]
    if policy.get("protected"):
        raise HTTPException(
            status_code=403,
            detail=f"Collection '{req.table}' contains protected historical records and cannot be permanently purged.",
        )

    purge_days = policy.get("permanent_purge_days")
    if not purge_days:
        raise HTTPException(
            status_code=400,
            detail=f"Collection '{req.table}' does not have a permanent_purge_days policy configured.",
        )

    rows = await _fetch_all_raw(req.table, {"is_archived": True})
    from datetime import timedelta, timezone
    cutoff = datetime.now(timezone.utc) - timedelta(days=int(purge_days))
    eligible = []
    for r in rows:
        arch_dt_str = r.get("archived_at") or r.get("deleted_at") or r.get("created_at")
        try:
            arch_dt = datetime.fromisoformat(str(arch_dt_str).replace("Z", "+00:00"))
            if arch_dt.tzinfo is None:
                arch_dt = arch_dt.replace(tzinfo=timezone.utc)
            if arch_dt <= cutoff:
                eligible.append(r)
        except Exception:
            continue

    if req.dry_run or not req.confirm_permanent_purge:
        return {
            "dry_run": True,
            "table": req.table,
            "eligible_count": len(eligible),
            "purged_count": 0,
            "note": "Permanent purge requires dry_run=false, confirm_permanent_purge=true, and a verified backup_id.",
        }

    if not req.backup_id or req.backup_id not in ARCHIVE_BACKUPS:
        raise HTTPException(
            status_code=400,
            detail="A verified pre-purge backup_id is required before permanent deletion is permitted.",
        )
    if ARCHIVE_BACKUPS[req.backup_id].get("collection") != req.table:
        raise HTTPException(
            status_code=400,
            detail=f"Backup '{req.backup_id}' does not belong to collection '{req.table}'.",
        )

    purged_ids = [str(r.get("id")) for r in eligible if r.get("id")]
    if purged_ids:
        if _db_mod.is_mongo_online:
            try:
                await db.get_collection(req.table).delete_many({"id": {"$in": purged_ids}, "is_archived": True})
            except Exception as exc:
                logger.warning(f"Purge delete warning for {req.table}: {exc}")
        if req.table in IN_MEMORY_TABLES:
            IN_MEMORY_TABLES[req.table] = [
                r for r in IN_MEMORY_TABLES[req.table] if str(r.get("id")) not in purged_ids
            ]
        for pid in purged_ids:
            await write_audit_log(
                action="purge",
                table=req.table,
                record_id=pid,
                actor_id=admin["sub"],
                actor_role="admin",
                reason=req.reason or "Approved retention purge",
                backup_id=req.backup_id,
                db=db,
                is_mongo_online=_db_mod.is_mongo_online,
            )

    return {
        "dry_run": False,
        "table": req.table,
        "backup_id": req.backup_id,
        "purged_count": len(purged_ids),
    }


@router.get("/api/admin/audit-logs")
async def get_audit_logs(
    table: Optional[str] = None,
    limit: int = 100,
    authorization: Optional[str] = Header(None),
):
    _require_admin(authorization)
    safe_limit = max(1, min(500, limit))
    if _db_mod.is_mongo_online:
        try:
            q = {"collection": table} if table else {}
            cur = db.get_collection("deletion_audit_logs").find(q, {"_id": 0}).sort("created_at", -1).limit(safe_limit)
            rows = await cur.to_list(length=safe_limit)
            if rows:
                return {"count": len(rows), "logs": rows}
        except Exception:
            pass
    filtered = [l for l in AUDIT_LOGS if not table or l.get("collection") == table][:safe_limit]
    return {"count": len(filtered), "logs": filtered}


# --- Generic REST Endpoints for Supabase Mocking ---

@router.get("/api/tables/{table}")
async def get_tables_alias(table: str, request: Request):
    return await get_records(table, request)

@router.get("/api/{table}")
async def get_records(table: str, request: Request):
    if table not in ALLOWED_TABLES:
        raise HTTPException(status_code=400, detail=f"Access to collection '{table}' is not permitted.")

    query_params = dict(request.query_params)
    auth_user = extract_token_user(request.headers.get("Authorization"))
    include_deleted = (
        query_params.get("include_deleted", "").lower() == "true"
        and auth_user is not None
        and auth_user.get("role") == "admin"
    )

    # 1. Check cache for public read collections (never cache include_deleted admin reads)
    cache_key = None
    if table in CACHABLE_TABLES and not include_deleted:
        param_str = "_".join(f"{k}:{v}" for k, v in sorted(query_params.items())) or "all"
        cache_key = f"{table}:{param_str}"
        cached = await cache_service.get(table, cache_key)
        if cached is not None:
            return cached

    # Private tables strictly require authentication
    _PRIVATE_READ_TABLES = {"orders", "notifications", "drone_bookings"}
    if table in _PRIVATE_READ_TABLES and not auth_user:
        raise HTTPException(status_code=401, detail=f"Authentication required to access '{table}'.")

    results = []
    projection = {"_id": 0}
    if table == "profiles":
        # Never leak passwords; restrict PII to authenticated owner/admin
        if auth_user and auth_user.get("role") == "admin":
            projection["password"] = 0
        else:
            projection = dict(_PUBLIC_FARMER_FIELDS)

    # Strict owner scoping when authenticated on private collections
    private_scoped_user_id = None
    if auth_user and auth_user.get("role") in ("farmer", "consumer") and table in _PRIVATE_READ_TABLES:
        private_scoped_user_id = auth_user.get("sub")

    mongo_succeeded = False
    if _db_mod.is_mongo_online:
        try:
            collection = db.get_collection(table)
            base_filter: Dict[str, Any] = {}
            for k, v in query_params.items():
                if k not in ("select", "order", "limit", "include_deleted") and not k.startswith("$"):
                    if k in ("consumer_id", "customer_id"):
                        base_filter["$or"] = [{"consumer_id": v}, {"customer_id": v}]
                    elif "," in v:
                        base_filter[k] = {"$in": v.split(",")}
                    else:
                        base_filter[k] = v

            if private_scoped_user_id:
                if table == "notifications":
                    base_filter["user_id"] = private_scoped_user_id
                elif table == "drone_bookings" and auth_user.get("role") == "farmer":
                    base_filter["farmer_id"] = private_scoped_user_id
                elif table == "orders":
                    owner_clause = (
                        {"farmer_id": private_scoped_user_id}
                        if auth_user.get("role") == "farmer"
                        else {"$or": [{"consumer_id": private_scoped_user_id}, {"customer_id": private_scoped_user_id}]}
                    )
                    base_filter = {"$and": [base_filter, owner_clause]} if base_filter else owner_clause

            filter_query = base_filter if include_deleted else not_deleted_mongo_filter(base_filter)
            cursor = collection.find(filter_query, projection)

            if "order" in query_params:
                cursor = cursor.sort(query_params["order"], -1)

            if "limit" in query_params:
                try:
                    limit = max(1, min(1000, int(query_params["limit"])))
                    cursor = cursor.limit(limit)
                except Exception:
                    pass

            results = await cursor.to_list(length=1000)
            mongo_succeeded = True
        except Exception as e:
            mark_mongo_offline(error=str(e))
            logger.warning("MongoDB get_records fallback for table %s: %s", table, e)

    # Only fall back to in-memory seed tables when MongoDB is offline/failed (never return deleted records or leak across users)
    if not mongo_succeeded and not results and table in IN_MEMORY_TABLES:
        mem_records = IN_MEMORY_TABLES.get(table, [])
        filtered = []
        for r in mem_records:
            if not include_deleted and not is_active_record(r):
                continue
            if private_scoped_user_id:
                if table == "notifications" and str(r.get("user_id")) != str(private_scoped_user_id):
                    continue
                if table == "drone_bookings" and auth_user.get("role") == "farmer" and str(r.get("farmer_id")) != str(private_scoped_user_id):
                    continue
                if table == "orders":
                    if auth_user.get("role") == "farmer" and str(r.get("farmer_id")) != str(private_scoped_user_id):
                        continue
                    if auth_user.get("role") == "consumer" and str(r.get("consumer_id")) != str(private_scoped_user_id) and str(r.get("customer_id")) != str(private_scoped_user_id):
                        continue
            match = True
            for k, v in query_params.items():
                if k not in ("select", "order", "limit", "include_deleted") and not k.startswith("$"):
                    if k in ("consumer_id", "customer_id"):
                        if str(r.get("consumer_id")) != str(v) and str(r.get("customer_id")) != str(v):
                            match = False
                            break
                    elif str(r.get(k)) != str(v):
                        match = False
                        break
            if match:
                if table == "profiles" and not (auth_user and auth_user.get("role") == "admin"):
                    clean_r = {k: v for k, v in r.items() if k in _PUBLIC_FARMER_FIELDS and k != "_id"}
                else:
                    clean_r = {k: v for k, v in r.items() if k not in ("_id", "password")}
                filtered.append(clean_r)
        results = filtered

    # Cache result if table is cachable
    if cache_key and results:
        ttl = CACHABLE_TABLES.get(table, 300)
        await cache_service.set(table, cache_key, results, ttl_seconds=ttl)

    return results

ALLOWED_ORDER_STATUSES = {"pending", "confirmed", "accepted", "packed", "shipped", "out_for_delivery", "delivered", "rejected", "cancelled"}

@router.post("/api/{table}")
async def create_record(table: str, request: Request):
    if table not in ALLOWED_TABLES:
        raise HTTPException(status_code=400, detail=f"Access to collection '{table}' is not permitted.")
    if table == "profiles":
        raise HTTPException(status_code=403, detail="Direct creation of user profiles is not permitted. Use /api/auth/register.")
    auth_user = require_token_user(request.headers.get("Authorization"))

    data = await request.json()
    if not isinstance(data, dict):
        data = {}
        
    if "id" not in data:
        data["id"] = str(uuid.uuid4())
        
    data["created_at"] = datetime.utcnow().isoformat()
    data.setdefault("updated_at", data["created_at"])
    data.setdefault("is_deleted", False)
    data.setdefault("is_archived", False)
    
    # Normalize consumer_id and customer_id
    if "consumer_id" in data and "customer_id" not in data:
        data["customer_id"] = data["consumer_id"]
    elif "customer_id" in data and "consumer_id" not in data:
        data["consumer_id"] = data["customer_id"]

    # Bulk order calculations - calculate exact progress using (fulfilled / total) * 100
    if table == "bulk_orders" or data.get("is_bulk") or data.get("order_type") == "bulk":
        qty_req = float(data.get("quantity_required", data.get("quantity", 100)))
        fulfilled = float(data.get("fulfilled_quantity", 0))
        # Clamp between 0 and qty_req to prevent negative or invalid values
        fulfilled = max(0.0, min(qty_req, fulfilled))
        remaining = max(0.0, qty_req - fulfilled)
        progress = round((fulfilled / qty_req) * 100, 1) if qty_req > 0 else 0.0

        data["quantity_required"] = qty_req
        data["fulfilled_quantity"] = fulfilled
        data["total_committed"] = fulfilled
        data["remaining_quantity"] = remaining
        data["progress_pct"] = progress

    if _db_mod.is_mongo_online:
        try:
            collection = db.get_collection(table)
            await collection.insert_one(dict(data))
        except Exception as e:
            mark_mongo_offline()
            print(f"MongoDB create_record fallback for table {table}: {e}")

    record_copy = dict(data)
    record_copy.pop("_id", None)
    IN_MEMORY_TABLES[table].append(record_copy)

    # Cross-sync bulk orders between tables
    if table == "orders" and (data.get("order_type") == "bulk" or data.get("is_bulk")):
        bulk_record = {
            "id": data.get("bulk_order_id") or data["id"],
            "order_id": data["id"],
            "customer_id": data.get("consumer_id") or data.get("customer_id"),
            "consumer_id": data.get("consumer_id") or data.get("customer_id"),
            "farmer_id": data.get("farmer_id"),
            "farmer_name": data.get("farmer_name", "Farmer"),
            "crop_name": data.get("crop_name", "Bulk Crop"),
            "quantity_required": data.get("quantity_required", data.get("quantity", 100)),
            "fulfilled_quantity": data.get("fulfilled_quantity", 0),
            "total_committed": data.get("fulfilled_quantity", 0),
            "remaining_quantity": data.get("remaining_quantity", data.get("quantity", 100)),
            "progress_pct": data.get("progress_pct", 0.0),
            "unit": "kg",
            "region": data.get("region", "Andhra Pradesh"),
            "status": data.get("status", "open"),
            "order_type": "bulk",
            "is_bulk": True,
            "created_at": data["created_at"]
        }
        if _db_mod.is_mongo_online:
            try:
                await db.get_collection("bulk_orders").update_one({"id": bulk_record["id"]}, {"$set": bulk_record}, upsert=True)
            except Exception:
                pass
        IN_MEMORY_TABLES["bulk_orders"].append(bulk_record)
        try:
            await manager.broadcast("bulk_orders", "INSERT", bulk_record)
        except Exception:
            pass

    elif table == "bulk_orders":
        order_record = {
            "id": data["id"],
            "consumer_id": data.get("customer_id") or data.get("consumer_id"),
            "customer_id": data.get("customer_id") or data.get("consumer_id"),
            "farmer_id": data.get("farmer_id", "open-demand"),
            "farmer_name": data.get("farmer_name", "Market Demand"),
            "crop_name": data.get("crop_name", "Bulk Crop"),
            "quantity": data.get("quantity_required", 100),
            "quantity_required": data.get("quantity_required", 100),
            "fulfilled_quantity": data.get("fulfilled_quantity", 0),
            "total_committed": data.get("fulfilled_quantity", 0),
            "remaining_quantity": data.get("remaining_quantity", data.get("quantity_required", 100)),
            "progress_pct": data.get("progress_pct", 0.0),
            "price_per_kg": 50,
            "total_price": float(data.get("quantity_required", 100)) * 50,
            "status": data.get("status", "open"),
            "order_type": "bulk",
            "is_bulk": True,
            "bulk_order_id": data["id"],
            "region": data.get("region", "Andhra Pradesh"),
            "created_at": data["created_at"]
        }
        if _db_mod.is_mongo_online:
            try:
                await db.get_collection("orders").update_one({"id": order_record["id"]}, {"$set": order_record}, upsert=True)
            except Exception:
                pass
        IN_MEMORY_TABLES["orders"].append(order_record)
        try:
            await manager.broadcast("orders", "INSERT", order_record)
        except Exception:
            pass

    elif table == "farmer_commitments":
        # Synchronize commitment with corresponding bulk order
        target_demand_id = data.get("demand_id") or data.get("bulk_order_id")
        committed_qty = float(data.get("committed_quantity", data.get("quantity", 0)))
        if target_demand_id and committed_qty > 0:
            for bo in IN_MEMORY_TABLES.get("bulk_orders", []):
                if str(bo.get("id")) == str(target_demand_id) or str(bo.get("bulk_order_id")) == str(target_demand_id):
                    current_committed = float(bo.get("total_committed", bo.get("fulfilled_quantity", 0)))
                    new_committed = current_committed + committed_qty
                    req_qty = float(bo.get("quantity_required", 100))
                    bo["total_committed"] = new_committed
                    bo["fulfilled_quantity"] = new_committed
                    bo["remaining_quantity"] = max(0.0, req_qty - new_committed)
                    bo["progress_pct"] = round((new_committed / req_qty) * 100, 1) if req_qty > 0 else 0.0
                    if bo["remaining_quantity"] <= 0:
                        bo["status"] = "fulfilled"
                    elif bo.get("status") == "open":
                        bo["status"] = "in_progress"

                    if _db_mod.is_mongo_online:
                        try:
                            await db.get_collection("bulk_orders").update_one(
                                {"id": bo["id"]},
                                {"$set": {
                                    "total_committed": bo["total_committed"],
                                    "fulfilled_quantity": bo["fulfilled_quantity"],
                                    "remaining_quantity": bo["remaining_quantity"],
                                    "progress_pct": bo["progress_pct"],
                                    "status": bo["status"]
                                }},
                                upsert=True
                            )
                        except Exception:
                            pass
                    try:
                        await manager.broadcast("bulk_orders", "UPDATE", bo)
                    except Exception:
                        pass
                    break

    try:
        await manager.broadcast(table, "INSERT", record_copy)
    except Exception:
        pass

    # Real-time automated email notifications
    if table == "orders":
        asyncio.create_task(dispatch_automated_order_email(record_copy, record_copy.get("status", "pending")))
    elif table == "crops":
        asyncio.create_task(dispatch_crop_production_events(record_copy, event="created"))
    elif table == "bulk_orders":
        asyncio.create_task(dispatch_bulk_order_lifecycle_email(record_copy, event_type="placed"))

    try:
        await cache_service.delete_namespace(table)
    except Exception:
        pass

    return record_copy

@router.put("/api/{table}")
async def update_record(table: str, request: Request):
    if table not in ALLOWED_TABLES:
        raise HTTPException(status_code=400, detail=f"Access to collection '{table}' is not permitted.")

    query_params = dict(request.query_params)
    auth_user = require_token_user(request.headers.get("Authorization"))
    data = await request.json()
    
    if not isinstance(data, dict):
        raise HTTPException(status_code=400, detail="Invalid JSON update payload")

    # IDOR & mass-assignment protection for user profiles
    if table == "profiles":
        target_id = query_params.get("id")
        if auth_user.get("role") != "admin":
            if not target_id or auth_user.get("sub") != target_id:
                raise HTTPException(status_code=403, detail="Unauthorized: Cannot modify another user's profile.")
        data = {k: v for k, v in data.items() if k not in _PROTECTED_PROFILE_FIELDS}

    # 1. Status Validation for Orders
    if table == "orders" and "status" in data:
        normalized_status = str(data["status"]).strip().lower()
        if normalized_status not in ALLOWED_ORDER_STATUSES:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid order status '{data['status']}'. Allowed statuses are: {', '.join(sorted(ALLOWED_ORDER_STATUSES))}"
            )
        data["status"] = normalized_status
        data["updated_at"] = datetime.utcnow().isoformat()

    # 2. Bulk Orders Quantity & Progress Recalculation
    if table == "bulk_orders" or "fulfilled_quantity" in data or "total_committed" in data or "quantity_required" in data:
        if "fulfilled_quantity" in data or "total_committed" in data or "quantity_required" in data:
            current_target = None
            if table == "bulk_orders":
                # Find current record to obtain base values
                if _db_mod.is_mongo_online:
                    try:
                        current_target = await db.get_collection("bulk_orders").find_one(query_params, {"_id": 0})
                    except Exception:
                        pass
                if not current_target:
                    current_target = next((r for r in IN_MEMORY_TABLES.get("bulk_orders", []) if all(str(r.get(k)) == str(v) for k, v in query_params.items())), None)
                
                base_req = float(data.get("quantity_required") or (current_target.get("quantity_required") if current_target else 100))
                base_fulfilled = float(data.get("fulfilled_quantity") if "fulfilled_quantity" in data else data.get("total_committed") if "total_committed" in data else (current_target.get("fulfilled_quantity", 0) if current_target else 0))
                
                # Formula: Progress (%) = (Fulfilled quantity / Total ordered quantity) * 100
                clamped_fulfilled = max(0.0, min(base_req, base_fulfilled))
                remaining = max(0.0, base_req - clamped_fulfilled)
                progress = round((clamped_fulfilled / base_req) * 100, 1) if base_req > 0 else 0.0
                
                data["quantity_required"] = base_req
                data["fulfilled_quantity"] = clamped_fulfilled
                data["total_committed"] = clamped_fulfilled
                data["remaining_quantity"] = remaining
                data["progress_pct"] = progress
                
                # Consistent status transition: Only mark fulfilled when 100% completed
                if clamped_fulfilled >= base_req and base_req > 0 and data.get("status") not in ("cancelled", "rejected"):
                    data["status"] = "fulfilled"
                elif clamped_fulfilled > 0 and data.get("status") == "open":
                    data["status"] = "in_progress"

    if query_params:
        data.setdefault("updated_at", datetime.utcnow().isoformat())
        target_id = query_params.get("id")

        target_crop = None
        if table == "crops":
            if _db_mod.is_mongo_online:
                try:
                    target_crop = await db.get_collection("crops").find_one(query_params, {"_id": 0})
                except Exception:
                    pass
            if not target_crop:
                target_crop = next((r for r in IN_MEMORY_TABLES.get("crops", []) if all(str(r.get(k)) == str(v) for k, v in query_params.items())), None)

        target_bulk = None
        if table == "bulk_orders":
            if _db_mod.is_mongo_online:
                try:
                    target_bulk = await db.get_collection("bulk_orders").find_one(query_params, {"_id": 0})
                except Exception:
                    pass
            if not target_bulk:
                target_bulk = next((r for r in IN_MEMORY_TABLES.get("bulk_orders", []) if all(str(r.get(k)) == str(v) for k, v in query_params.items())), None)

        # 3. Synchronize with corresponding crop / yield record
        if table == "orders" and "status" in data:
            new_status = data["status"]
            # Look up order details
            target_order = None
            if _db_mod.is_mongo_online:
                try:
                    target_order = await db.get_collection("orders").find_one(query_params, {"_id": 0})
                except Exception:
                    pass
            if not target_order:
                target_order = next((r for r in IN_MEMORY_TABLES.get("orders", []) if all(str(r.get(k)) == str(v) for k, v in query_params.items())), None)

            if target_order:
                crop_name = target_order.get("crop_name")
                crop_id = target_order.get("crop_id")
                qty = float(target_order.get("quantity", 0))

                crop_filter = {}
                if crop_id:
                    crop_filter["id"] = crop_id
                elif crop_name:
                    crop_filter["name"] = crop_name

                if crop_filter:
                    crop_update = {
                        "last_order_status": new_status,
                        "last_updated": datetime.utcnow().isoformat()
                    }
                    if new_status in ("accepted", "packed", "delivered"):
                        crop_update["yield_status"] = new_status
                    if _db_mod.is_mongo_online:
                        try:
                            await db.get_collection("crops").update_many(crop_filter, {"$set": crop_update})
                        except Exception:
                            pass
                    for c in IN_MEMORY_TABLES.get("crops", []):
                        if (crop_id and str(c.get("id")) == str(crop_id)) or (crop_name and str(c.get("name")) == str(crop_name)):
                            c.update(crop_update)

        # Enrich order & bulk order updates with real database transition timestamps
        if table in ("orders", "bulk_orders") and "status" in data:
            st = str(data["status"]).lower()
            now_iso = datetime.utcnow().isoformat()
            now_fmt = datetime.utcnow().strftime("%d %b %Y, %I:%M %p UTC")
            data.setdefault("updated_at", now_iso)
            if st in ("out_for_delivery", "shipped") and "dispatch_time" not in data:
                data["dispatch_time"] = now_fmt
            elif st in ("delivered", "completed") and "delivery_time" not in data:
                data["delivery_time"] = now_fmt
            elif st in ("accepted", "confirmed") and "accepted_time" not in data:
                data["accepted_time"] = now_fmt
            elif st == "packed" and "packed_time" not in data:
                data["packed_time"] = now_fmt

        if _db_mod.is_mongo_online:
            try:
                collection = db.get_collection(table)
                active_query = not_deleted_mongo_filter(query_params)
                update_res = await collection.update_many(active_query, {"$set": data})
                
                # If document was not yet in MongoDB (e.g. from in-memory seeds), persist the full record!
                if update_res.matched_count == 0:
                    mem_match = next((r for r in IN_MEMORY_TABLES.get(table, []) if is_active_record(r) and all(str(r.get(k)) == str(v) for k, v in query_params.items())), None)
                    if mem_match:
                        merged = dict(mem_match)
                        merged.update(data)
                        await collection.insert_one(dict(merged))
                    elif target_id:
                        existing_deleted = await collection.find_one({**query_params, "is_deleted": True}, {"_id": 0})
                        if existing_deleted:
                            raise HTTPException(status_code=409, detail="Cannot update a soft-deleted record. Restore it first.")
                        merged = dict(query_params)
                        merged.update(data)
                        merged.setdefault("created_at", datetime.utcnow().isoformat())
                        merged.setdefault("is_deleted", False)
                        merged.setdefault("is_archived", False)
                        await collection.insert_one(dict(merged))

                cursor = collection.find(active_query, {"_id": 0})
                results = await cursor.to_list(length=100)
                
                # Cross-table synchronization for status & quantity updates on bulk orders
                if "status" in data or "fulfilled_quantity" in data:
                    sync_fields = {}
                    if "status" in data: sync_fields["status"] = data["status"]
                    if "fulfilled_quantity" in data:
                        sync_fields["fulfilled_quantity"] = data["fulfilled_quantity"]
                        sync_fields["total_committed"] = data["fulfilled_quantity"]
                        sync_fields["remaining_quantity"] = data["remaining_quantity"]
                        sync_fields["progress_pct"] = data["progress_pct"]

                    if table == "orders":
                        sync_query = {"$or": [{"id": target_id}, {"order_id": target_id}, {"bulk_order_id": target_id}]} if target_id else query_params
                        await db.get_collection("bulk_orders").update_many(sync_query, {"$set": sync_fields})
                        await db.get_collection("bulk_requests").update_many(sync_query, {"$set": sync_fields})
                    elif table == "bulk_orders":
                        sync_query = {"$or": [{"id": target_id}, {"order_id": target_id}, {"bulk_order_id": target_id}]} if target_id else query_params
                        await db.get_collection("orders").update_many(sync_query, {"$set": sync_fields})

                if results:
                    payload_data = results[0] if len(results) > 0 else data
                    try:
                        await manager.broadcast(table, "UPDATE", payload_data)
                        if target_id:
                            if table == "orders":
                                await manager.broadcast("bulk_orders", "UPDATE", {**payload_data, "id": target_id, **data})
                                await manager.broadcast("bulk_requests", "UPDATE", {**payload_data, "id": target_id, **data})
                            elif table == "bulk_orders":
                                await manager.broadcast("orders", "UPDATE", {**payload_data, "id": target_id, **data})
                    except Exception:
                        pass

                    # Automated Real-time Order & Crop Production Email Dispatch
                    if table == "orders" and "status" in data:
                        merged_info = dict(target_order or (results[0] if results else query_params))
                        merged_info.update(data)
                        asyncio.create_task(dispatch_automated_order_email(merged_info, data["status"]))
                    elif table == "crops" and target_crop:
                        asyncio.create_task(dispatch_crop_production_update_events(target_crop, data))
                    elif table == "bulk_orders" and "status" in data:
                        merged_info = dict(target_bulk or (results[0] if results else query_params))
                        merged_info.update(data)
                        asyncio.create_task(dispatch_bulk_order_lifecycle_email(merged_info, data["status"]))

                    try:
                        await cache_service.delete_namespace(table)
                    except Exception:
                        pass
                    return results
            except HTTPException:
                raise
            except Exception as e:
                mark_mongo_offline()
                print(f"MongoDB update_record fallback for table {table}: {e}")

        updated_items = []
        for r in IN_MEMORY_TABLES.get(table, []):
            if not is_active_record(r):
                continue
            match = True
            for k, v in query_params.items():
                if str(r.get(k)) != str(v):
                    match = False
                    break
            if match:
                r.update(data)
                clean_r = {k: v for k, v in r.items() if k != "_id"}
                updated_items.append(clean_r)

        # Cross-table in-memory synchronization
        if target_id and ("status" in data or "fulfilled_quantity" in data):
            sync_fields = {}
            if "status" in data: sync_fields["status"] = data["status"]
            if "fulfilled_quantity" in data:
                sync_fields["fulfilled_quantity"] = data["fulfilled_quantity"]
                sync_fields["total_committed"] = data["fulfilled_quantity"]
                sync_fields["remaining_quantity"] = data["remaining_quantity"]
                sync_fields["progress_pct"] = data["progress_pct"]

            if table == "orders":
                for r in IN_MEMORY_TABLES.get("bulk_orders", []):
                    if r.get("id") == target_id or r.get("order_id") == target_id:
                        r.update(sync_fields)
                for r in IN_MEMORY_TABLES.get("bulk_requests", []):
                    if r.get("id") == target_id or r.get("order_id") == target_id:
                        r.update(sync_fields)
            elif table == "bulk_orders":
                for r in IN_MEMORY_TABLES.get("orders", []):
                    if r.get("id") == target_id or r.get("bulk_order_id") == target_id:
                        r.update(sync_fields)

        try:
            fallback_data = updated_items[0] if len(updated_items) > 0 else data
            await manager.broadcast(table, "UPDATE", fallback_data)
            if target_id:
                if table == "orders":
                    await manager.broadcast("bulk_orders", "UPDATE", {**fallback_data, "id": target_id, **data})
                    await manager.broadcast("bulk_requests", "UPDATE", {**fallback_data, "id": target_id, **data})
                elif table == "bulk_orders":
                    await manager.broadcast("orders", "UPDATE", {**fallback_data, "id": target_id, **data})
        except Exception:
            pass

        # Automated Real-time Order & Crop Production Email Dispatch (Fallback path)
        if table == "orders" and "status" in data:
            merged_info = dict(target_order or (updated_items[0] if updated_items else query_params))
            merged_info.update(data)
            asyncio.create_task(dispatch_automated_order_email(merged_info, data["status"]))
        elif table == "crops" and target_crop:
            asyncio.create_task(dispatch_crop_production_update_events(target_crop, data))
        elif table == "bulk_orders" and "status" in data:
            merged_info = dict(target_bulk or (updated_items[0] if updated_items else query_params))
            merged_info.update(data)
            asyncio.create_task(dispatch_bulk_order_lifecycle_email(merged_info, data["status"]))

        try:
            await cache_service.delete_namespace(table)
        except Exception:
            pass
        return updated_items
    return []

@router.delete("/api/{table}")
async def delete_record(table: str, request: Request):
    """
    Soft-deletes matching records instead of physically destroying data.
    Preserves historical records, referential integrity, and writes an audit trail.
    """
    if table not in ALLOWED_TABLES:
        raise HTTPException(status_code=400, detail=f"Access to collection '{table}' is not permitted.")
    if table == "profiles":
        raise HTTPException(status_code=403, detail="Direct deletion of user profiles is prohibited.")

    query_params = dict(request.query_params)
    reason = query_params.pop("reason", "Soft deleted via API")
    auth_user = require_token_user(request.headers.get("Authorization"))
    actor_id = auth_user["sub"]
    actor_role = auth_user.get("role") or "user"

    affected_ids: List[str] = []
    if query_params:
        sd_fields = build_soft_delete_fields(actor_id=actor_id, reason=reason)
        if _db_mod.is_mongo_online:
            try:
                collection = db.get_collection(table)
                existing_cur = collection.find(not_deleted_mongo_filter(query_params), {"id": 1, "booking_id": 1, "_id": 0})
                existing_docs = await existing_cur.to_list(length=500)
                affected_ids.extend([str(d.get("id") or d.get("booking_id")) for d in existing_docs if d.get("id") or d.get("booking_id")])
                await collection.update_many(not_deleted_mongo_filter(query_params), {"$set": sd_fields})
            except Exception as e:
                print(f"MongoDB soft_delete fallback for table {table}: {e}")

        for r in IN_MEMORY_TABLES.get(table, []):
            if not is_active_record(r):
                continue
            if all(str(r.get(k)) == str(v) for k, v in query_params.items()):
                r.update(sd_fields)
                rid = str(r.get("id") or r.get("booking_id") or "")
                if rid and rid not in affected_ids:
                    affected_ids.append(rid)

        for rid in (affected_ids or [str(query_params.get("id") or "query")]):
            await write_audit_log(
                action="soft_delete",
                table=table,
                record_id=rid,
                actor_id=actor_id,
                actor_role=actor_role,
                reason=sd_fields["deleted_reason"],
                metadata={"query": query_params},
                db=db,
                is_mongo_online=_db_mod.is_mongo_online,
            )

        try:
            await manager.broadcast(table, "DELETE", {**query_params, "soft_deleted": True, "deleted_at": sd_fields["deleted_at"]})
        except Exception:
            pass

        try:
            await cache_service.delete_namespace(table)
        except Exception:
            pass

        return {
            "status": "soft_deleted",
            "deleted_count": len(affected_ids),
            "deleted_ids": affected_ids,
            "deleted_at": sd_fields["deleted_at"],
        }

    return {"status": "soft_deleted", "deleted_count": 0}

