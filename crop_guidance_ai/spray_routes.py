from fastapi import APIRouter, HTTPException, Request, Depends, Header
from pydantic import BaseModel, Field
from typing import Optional, List
from datetime import datetime, date
from zoneinfo import ZoneInfo
import uuid
import os
import asyncio
import logging
import database as _db_mod

logger = logging.getLogger("agrosmart.spray")
from database import db, spray_providers_collection, drone_bookings_collection
from api_routes import manager, extract_token_user
from cache_service import cache_service
from email_service import send_drone_booking_email
from soft_delete import (
    not_deleted_mongo_filter,
    is_active_record,
    build_soft_delete_fields,
    write_audit_log,
)

spray_router = APIRouter()

KOLKATA_TZ = ZoneInfo("Asia/Kolkata")

def validate_booking_date(date_str: str) -> str:
    """
    Validates booking date in Asia/Kolkata timezone (IST, UTC+5:30).
    Rejects past dates (e.g. Nov 11, Nov 12, Nov 13, 2026).
    Accepts today, tomorrow, or any future date.
    Returns normalized YYYY-MM-DD string.
    """
    if not date_str or not str(date_str).strip():
        raise HTTPException(status_code=400, detail="Booking date is required.")

    clean_str = str(date_str).strip().split("T")[0]
    parsed_date = None
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%Y/%m/%d"):
        try:
            parsed_date = datetime.strptime(clean_str, fmt).date()
            break
        except ValueError:
            continue

    if not parsed_date:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid date format '{date_str}'. Please provide a valid date in YYYY-MM-DD format."
        )

    # Calculate authoritative current date in Indian Standard Time
    today_ist = datetime.now(KOLKATA_TZ).date()

    if parsed_date < today_ist:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Booking date '{parsed_date.strftime('%d-%m-%Y')}' is in the past. "
                f"Spray bookings are only accepted for today ({today_ist.strftime('%d-%m-%Y')}) or future dates."
            )
        )

    return parsed_date.strftime("%Y-%m-%d")

async def dispatch_automated_drone_email(booking: dict, new_status: str):
    """Real-time automated flight status email dispatcher."""
    try:
        farmer_email = booking.get("farmer_email")
        farmer_id = booking.get("farmer_id")

        if not farmer_email and farmer_id:
            try:
                from database import profiles_collection, is_mongo_online
                if is_mongo_online:
                    p = await profiles_collection.find_one({"id": farmer_id}, {"email": 1, "_id": 0})
                    if p:
                        farmer_email = p.get("email")
            except Exception:
                pass

        if not farmer_email:
            farmer_email = os.getenv("DEFAULT_ALERT_EMAIL", "239x1a3253@gprec.ac.in")

        if farmer_email and "@" in farmer_email:
            await send_drone_booking_email(farmer_email, booking, new_status)
    except Exception as e:
        print(f"Automated drone email dispatch failed: {e}")

# --- Pydantic Request Models ---

class CreateBookingRequest(BaseModel):
    spray_type: str  # "Drone Spray" or "Pump Spray"
    crop: str
    field_area: float = Field(..., gt=0)
    area_unit: str = "Acres"
    booking_date: str
    preferred_time: Optional[str] = "Morning (07:00 AM - 10:00 AM)"
    farmer_contact: str
    field_location: str
    additional_notes: Optional[str] = ""
    provider_id: str
    farmer_id: Optional[str] = "farmer-demo-1"
    farmer_name: Optional[str] = "Farmer"
    farmer_email: Optional[str] = ""
    client_request_id: Optional[str] = None

class UpdateStatusRequest(BaseModel):
    status: str  # ACCEPTED | REJECTED | SCHEDULED | IN_PROGRESS | COMPLETED | CANCELLED
    notes: Optional[str] = ""

# --- Allowed Status Transitions ---
VALID_TRANSITIONS = {
    "PENDING": ["ACCEPTED", "REJECTED", "CANCELLED"],
    "ACCEPTED": ["SCHEDULED", "CANCELLED"],
    "SCHEDULED": ["IN_PROGRESS", "CANCELLED"],
    "IN_PROGRESS": ["COMPLETED"],
    "REJECTED": [],
    "COMPLETED": [],
    "CANCELLED": []
}

# --- Routes ---

DEFAULT_PROVIDERS = [
    {
        "id": "provider-sp-101",
        "provider_name": "AgriFly Precision Drones",
        "service_type": "Drone",
        "phone": "+91 98765 43210",
        "rate_per_acre": 550.0,
        "service_region": "Andhra Pradesh",
        "is_available": True,
        "rating": 4.9
    },
    {
        "id": "provider-sp-102",
        "provider_name": "Kisan Motorized Heavy Spray Services",
        "service_type": "Pump",
        "phone": "+91 98123 45678",
        "rate_per_acre": 350.0,
        "service_region": "Andhra Pradesh",
        "is_available": True,
        "rating": 4.7
    }
]

@spray_router.get("/api/spray-providers")
async def get_spray_providers(service_type: Optional[str] = None, region: Optional[str] = None):
    cache_key = f"providers:{service_type}:{region}"
    cached = await cache_service.get("spray_providers", cache_key)
    if cached is not None:
        return cached

    query = not_deleted_mongo_filter({"is_available": True})
    if service_type and service_type != "all":
        query["$and"][0]["$or"] = [{"service_type": service_type}, {"service_type": "Both"}]
    if region and region != "all":
        query["$and"][0]["service_region"] = region

    providers = []
    if _db_mod.is_mongo_online:
        try:
            cursor = spray_providers_collection.find(query, {"_id": 0})
            providers = await cursor.to_list(length=100)
        except Exception as e:
            _db_mod.mark_mongo_offline()
            print(f"MongoDB query fallback for spray providers: {e}")
            providers = []
    
    # Fallback default providers if database empty or offline
    if not providers:
        providers = DEFAULT_PROVIDERS

    if providers:
        await cache_service.set("spray_providers", cache_key, providers, ttl_seconds=3600)

    return providers

# In-memory runtime cache for fallback support when DB connection times out
IN_MEMORY_BOOKINGS = [
    {
        "id": "booking-sp-801",
        "booking_id": "booking-sp-801",
        "farmer_id": "farmer-demo-1",
        "farmer_name": "Ramesh Kumar",
        "farmer_phone": "+91 98765 43210",
        "spray_type": "Drone Spray",
        "crop": "Organic Sona Masoori Rice",
        "field_area": 3.5,
        "area_unit": "Acres",
        "booking_date": "2026-10-02",
        "preferred_time": "Morning (07:00 AM - 10:00 AM)",
        "field_location": "Kurnool, Andhra Pradesh",
        "additional_notes": "Low-altitude uniform spray requested",
        "provider_id": "provider-sp-101",
        "provider_name": "AgriFly Precision Drones",
        "provider_phone": "+91 98765 43210",
        "provider_rate": 550.0,
        "estimated_cost": 1925.0,
        "status": "PENDING",
        "created_at": datetime.utcnow().isoformat(),
        "updated_at": datetime.utcnow().isoformat()
    }
]

@spray_router.post("/api/drone-bookings")
async def create_spray_booking(req: CreateBookingRequest, authorization: Optional[str] = Header(None)):
    auth_user = extract_token_user(authorization)
    if not auth_user or not auth_user.get("sub"):
        raise HTTPException(status_code=401, detail="Authentication required to create a spray booking.")
    if req.field_area <= 0:
        raise HTTPException(status_code=400, detail="Field area must be greater than 0")

    # Authoritative date validation (Asia/Kolkata timezone)
    validated_booking_date = validate_booking_date(req.booking_date)

    # Enforce owner identity from verified JWT (admin may specify farmer_id for support)
    req_farmer_id = req.farmer_id if (auth_user.get("role") == "admin" and req.farmer_id) else auth_user["sub"]
    if req.client_request_id:
        existing_dup = None
        if _db_mod.is_mongo_online:
            try:
                existing_dup = await drone_bookings_collection.find_one(
                    {"client_request_id": req.client_request_id}, {"_id": 0}
                )
            except Exception:
                existing_dup = None
        if not existing_dup:
            existing_dup = next(
                (b for b in IN_MEMORY_BOOKINGS if b.get("client_request_id") == req.client_request_id),
                None,
            )
        if existing_dup:
            return {**existing_dup, "duplicate_prevented": True}

    now_dt = datetime.utcnow()
    for b in IN_MEMORY_BOOKINGS:
        if (
            b.get("farmer_id") == req_farmer_id
            and b.get("provider_id") == req.provider_id
            and str(b.get("crop", "")).strip().lower() == req.crop.strip().lower()
            and float(b.get("field_area", 0)) == float(req.field_area)
            and b.get("booking_date") == validated_booking_date
            and b.get("preferred_time") == req.preferred_time
            and b.get("status") == "PENDING"
            and is_active_record(b)
        ):
            try:
                created_dt = datetime.fromisoformat(str(b.get("created_at", "")).replace("Z", ""))
                if (now_dt - created_dt).total_seconds() < 60:
                    return {**b, "duplicate_prevented": True}
            except Exception:
                pass

    # Fetch authoritative rate from provider record (never invent default rates silently)
    provider = None
    if _db_mod.is_mongo_online:
        try:
            provider = await spray_providers_collection.find_one({"id": req.provider_id}, {"_id": 0})
        except Exception as e:
            _db_mod.mark_mongo_offline(error=str(e))
            logger.warning("MongoDB query fallback for single provider: %s", e)

    if not provider:
        provider = next((p for p in DEFAULT_PROVIDERS if p["id"] == req.provider_id), None)

    if not provider:
        raise HTTPException(status_code=404, detail=f"Spray provider '{req.provider_id}' not found.")

    rate_per_acre = float(provider["rate_per_acre"])
    provider_name = provider["provider_name"]
    provider_phone = provider.get("phone", "")

    # Server-side cost calculation: area * rate
    calculated_cost = round(req.field_area * rate_per_acre, 2)
    booking_id = f"booking-sp-{uuid.uuid4().hex[:6]}"

    booking_doc = {
        "id": booking_id,
        "booking_id": booking_id,
        "farmer_id": req_farmer_id,
        "farmer_name": req.farmer_name or "Farmer",
        "farmer_email": req.farmer_email or "",
        "farmer_phone": req.farmer_contact,
        "spray_type": req.spray_type,
        "crop": req.crop,
        "field_area": req.field_area,
        "area_unit": req.area_unit,
        "booking_date": validated_booking_date,
        "preferred_time": req.preferred_time,
        "field_location": req.field_location,
        "additional_notes": req.additional_notes,
        "provider_id": req.provider_id,
        "provider_name": provider_name,
        "provider_phone": provider_phone,
        "provider_rate": rate_per_acre,
        "estimated_cost": calculated_cost,
        "status": "PENDING",
        "is_deleted": False,
        "is_archived": False,
        "client_request_id": req.client_request_id,
        "created_at": datetime.utcnow().isoformat(),
        "updated_at": datetime.utcnow().isoformat()
    }

    if _db_mod.is_mongo_online:
        try:
            await drone_bookings_collection.insert_one(dict(booking_doc))
        except Exception as e:
            _db_mod.mark_mongo_offline(error=str(e))
            logger.error("MongoDB insert error for booking: %s", e)

    booking_doc.pop("_id", None)
    IN_MEMORY_BOOKINGS.insert(0, dict(booking_doc))

    await manager.broadcast("drone_bookings", "INSERT", {"id": booking_id, "farmer_id": req_farmer_id, "provider_id": req.provider_id, "status": "PENDING"})
    asyncio.create_task(dispatch_automated_drone_email(booking_doc, "PENDING"))
    try:
        await cache_service.delete_namespace("drone_bookings")
    except Exception:
        pass

    return booking_doc

@spray_router.get("/api/drone-bookings")
async def get_spray_bookings(
    farmer_id: Optional[str] = None,
    provider_id: Optional[str] = None,
    authorization: Optional[str] = Header(None),
):
    auth_user = extract_token_user(authorization)
    if not auth_user or not auth_user.get("sub"):
        raise HTTPException(status_code=401, detail="Authentication required to view spray bookings.")

    effective_farmer_id = farmer_id
    # Strict privacy scoping: farmers only see their own bookings
    if auth_user.get("role") == "farmer":
        effective_farmer_id = auth_user["sub"]

    base_query = {}
    if effective_farmer_id:
        base_query["farmer_id"] = effective_farmer_id
    if provider_id:
        base_query["provider_id"] = provider_id

    mongo_query = not_deleted_mongo_filter(base_query)
    mongo_succeeded = False
    bookings = []
    if _db_mod.is_mongo_online:
        try:
            cursor = drone_bookings_collection.find(mongo_query, {"_id": 0}).sort("created_at", -1)
            bookings = await cursor.to_list(length=200)
            mongo_succeeded = True
        except Exception as e:
            _db_mod.mark_mongo_offline(error=str(e))
            logger.warning("MongoDB query fallback for spray bookings: %s", e)
            bookings = []

    if not mongo_succeeded and not bookings:
        filtered = [b for b in IN_MEMORY_BOOKINGS if is_active_record(b)]
        if effective_farmer_id:
            filtered = [b for b in filtered if b.get("farmer_id") == effective_farmer_id]
        if provider_id:
            filtered = [b for b in filtered if b.get("provider_id") == provider_id]
        bookings = filtered
    return bookings

@spray_router.get("/api/drone-bookings/{booking_id}")
async def get_single_booking(booking_id: str, authorization: Optional[str] = Header(None)):
    auth_user = extract_token_user(authorization)
    if not auth_user or not auth_user.get("sub"):
        raise HTTPException(status_code=401, detail="Authentication required to view booking details.")
    booking = None
    if _db_mod.is_mongo_online:
        try:
            booking = await drone_bookings_collection.find_one(
                not_deleted_mongo_filter({"$or": [{"id": booking_id}, {"booking_id": booking_id}]}),
                {"_id": 0},
            )
        except Exception as e:
            _db_mod.mark_mongo_offline(error=str(e))
            logger.warning("MongoDB query fallback for single booking: %s", e)
    if not booking:
        booking = next(
            (
                b for b in IN_MEMORY_BOOKINGS
                if is_active_record(b) and (b.get("id") == booking_id or b.get("booking_id") == booking_id)
            ),
            None,
        )
    if not booking:
        raise HTTPException(status_code=404, detail="Booking not found")
    if auth_user.get("role") == "farmer" and booking.get("farmer_id") != auth_user.get("sub"):
        raise HTTPException(status_code=403, detail="Unauthorized: Cannot access another farmer's booking.")
    return booking


@spray_router.delete("/api/drone-bookings/{booking_id}")
async def soft_delete_booking(
    booking_id: str,
    reason: Optional[str] = "",
    authorization: Optional[str] = Header(None),
):
    """Soft-deletes a spray booking while preserving its history and recording an audit trail."""
    auth_user = extract_token_user(authorization)
    if not auth_user or not auth_user.get("sub"):
        raise HTTPException(status_code=401, detail="Authentication required to delete a booking.")
    actor_id = auth_user["sub"]
    actor_role = auth_user.get("role") or "user"

    existing = None
    if _db_mod.is_mongo_online:
        try:
            existing = await drone_bookings_collection.find_one(
                not_deleted_mongo_filter({"$or": [{"id": booking_id}, {"booking_id": booking_id}]}),
                {"_id": 0},
            )
        except Exception as e:
            _db_mod.mark_mongo_offline(error=str(e))
    if not existing:
        existing = next(
            (
                b for b in IN_MEMORY_BOOKINGS
                if is_active_record(b) and (b.get("id") == booking_id or b.get("booking_id") == booking_id)
            ),
            None,
        )
    if not existing:
        raise HTTPException(status_code=404, detail="Booking not found or already deleted")
    if actor_role != "admin" and existing.get("farmer_id") != actor_id:
        raise HTTPException(status_code=403, detail="Unauthorized: Cannot delete another user's booking.")

    sd_fields = build_soft_delete_fields(actor_id=actor_id, reason=reason or "Soft deleted booking")
    if _db_mod.is_mongo_online:
        try:
            await drone_bookings_collection.update_many(
                {"$or": [{"id": booking_id}, {"booking_id": booking_id}]},
                {"$set": sd_fields},
            )
        except Exception as e:
            _db_mod.mark_mongo_offline(error=str(e))
            logger.warning("MongoDB soft-delete warning for booking: %s", e)

    for b in IN_MEMORY_BOOKINGS:
        if b.get("id") == booking_id or b.get("booking_id") == booking_id:
            b.update(sd_fields)

    await write_audit_log(
        action="soft_delete",
        table="drone_bookings",
        record_id=booking_id,
        actor_id=actor_id,
        actor_role=actor_role,
        reason=sd_fields["deleted_reason"],
        db=db,
        is_mongo_online=_db_mod.is_mongo_online,
    )
    await manager.broadcast("drone_bookings", "DELETE", {"id": booking_id, "farmer_id": existing.get("farmer_id"), "soft_deleted": True})
    try:
        await cache_service.delete_namespace("drone_bookings")
    except Exception:
        pass
    return {"status": "soft_deleted", "booking_id": booking_id, "deleted_at": sd_fields["deleted_at"]}

@spray_router.put("/api/drone-bookings/{booking_id}/status")
async def update_booking_status(booking_id: str, req: UpdateStatusRequest, authorization: Optional[str] = Header(None)):
    auth_user = extract_token_user(authorization)
    if not auth_user or not auth_user.get("sub"):
        raise HTTPException(status_code=401, detail="Authentication required to update booking status.")

    existing = None
    if _db_mod.is_mongo_online:
        try:
            existing = await drone_bookings_collection.find_one(
                not_deleted_mongo_filter({"$or": [{"id": booking_id}, {"booking_id": booking_id}]}),
                {"_id": 0},
            )
        except Exception as e:
            _db_mod.mark_mongo_offline(error=str(e))
            logger.warning("MongoDB query fallback for update status: %s", e)

    if not existing:
        existing = next(
            (b for b in IN_MEMORY_BOOKINGS if is_active_record(b) and (b.get("id") == booking_id or b.get("booking_id") == booking_id)),
            None,
        )

    if not existing:
        raise HTTPException(status_code=404, detail="Booking not found")

    new_status = req.status.upper()
    role = auth_user.get("role")
    if role == "farmer":
        if existing.get("farmer_id") != auth_user.get("sub"):
            raise HTTPException(status_code=403, detail="Unauthorized: Cannot modify another farmer's booking.")
        if new_status != "CANCELLED":
            raise HTTPException(status_code=403, detail="Farmers may only cancel their own bookings.")

    current_status = existing.get("status", "PENDING")
    allowed = VALID_TRANSITIONS.get(current_status, [])
    if new_status not in allowed:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid transition from {current_status} to {new_status}. Allowed: {allowed}"
        )

    now_ist = datetime.now(KOLKATA_TZ).strftime("%d %b %Y, %I:%M %p IST")
    now_iso = datetime.utcnow().isoformat()
    
    update_fields = {
        "status": new_status,
        "updated_at": now_iso
    }
    if req.notes:
        update_fields["notes"] = req.notes

    if new_status == "SCHEDULED":
        update_fields.setdefault("scheduled_at", now_ist)
    elif new_status == "IN_PROGRESS":
        update_fields["service_start_time"] = now_ist
    elif new_status == "COMPLETED":
        update_fields["completion_time"] = now_ist
    elif new_status == "CANCELLED":
        update_fields["cancelled_at"] = now_ist
        if req.notes:
            update_fields["cancellation_reason"] = req.notes.strip()
    elif new_status == "ACCEPTED":
        update_fields["accepted_at"] = now_ist
    elif new_status == "REJECTED":
        update_fields["rejected_at"] = now_ist
        if req.notes:
            update_fields["rejection_reason"] = req.notes.strip()

    if _db_mod.is_mongo_online:
        try:
            await drone_bookings_collection.update_many(
                not_deleted_mongo_filter({"$or": [{"id": booking_id}, {"booking_id": booking_id}]}),
                {"$set": update_fields}
            )
        except Exception as e:
            _db_mod.mark_mongo_offline(error=str(e))
            logger.warning("MongoDB update warning for status: %s", e)

    refreshed = None
    if _db_mod.is_mongo_online:
        try:
            refreshed = await drone_bookings_collection.find_one(
                {"$or": [{"id": booking_id}, {"booking_id": booking_id}]},
                {"_id": 0}
            )
        except Exception:
            refreshed = None

    if not refreshed:
        existing.update(update_fields)
        refreshed = existing
    else:
        existing.update(refreshed)

    for b in IN_MEMORY_BOOKINGS:
        if b.get("id") == booking_id or b.get("booking_id") == booking_id:
            b.update(update_fields)

    await manager.broadcast("drone_bookings", "UPDATE", {"id": booking_id, "farmer_id": existing.get("farmer_id"), "status": new_status})
    asyncio.create_task(dispatch_automated_drone_email(refreshed, new_status))
    try:
        await cache_service.delete_namespace("drone_bookings")
    except Exception:
        pass

    return refreshed
