import os
import subprocess
import sys
import uuid
import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

import api_routes
import database as _db_mod
import edge_routes
from main import app
from auth import create_access_token


def test_production_defaults_have_no_hardcoded_farmers_or_consumers():
    """Freshly importing backend modules must start with zero fake farmers, consumers, or bookings."""
    code = (
        f"import sys; sys.path.insert(0, {BACKEND_DIR!r}); "
        "import api_routes, spray_routes; "
        "assert api_routes.IN_MEMORY_USERS == [], api_routes.IN_MEMORY_USERS; "
        "assert api_routes.IN_MEMORY_TABLES['farmer_details'] == []; "
        "assert api_routes.IN_MEMORY_TABLES['orders'] == []; "
        "assert api_routes.IN_MEMORY_TABLES['bulk_orders'] == []; "
        "assert api_routes.IN_MEMORY_TABLES['farmer_commitments'] == []; "
        "assert api_routes.IN_MEMORY_TABLES['notifications'] == []; "
        "assert api_routes.IN_MEMORY_TABLES['crops'] == []; "
        "assert spray_routes.IN_MEMORY_BOOKINGS == []; "
        "assert api_routes._demo_accounts_enabled() is False; "
        "print('DEFAULTS_CLEAN')"
    )
    env = {k: v for k, v in os.environ.items() if k != "ENABLE_DEMO_ACCOUNTS"}
    proc = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, env=env, check=True)
    assert "DEFAULTS_CLEAN" in proc.stdout


def test_newly_registered_farmer_is_dynamic_and_synced(monkeypatch):
    monkeypatch.setattr(_db_mod, "is_mongo_online", False)
    client = TestClient(app)
    unique = uuid.uuid4().hex[:8]
    email = f"dyn-farmer-{unique}@example.com"
    try:
        reg = client.post(
            "/api/auth/register",
            json={
                "email": email,
                "password": "StrongPassword123!",
                "full_name": f"Dynamic Farmer {unique}",
                "role": "farmer",
                "phone": "9876543210",
                "region": "Guntur, Andhra Pradesh",
                "primary_crop": "Chilli",
                "secondary_crop": "Cotton",
                "land_area": 8.0,
                "total_yield": 6400.0,
                "monthly_production": 500.0,
                "expected_price": 140.0,
                "water_availability": "High",
                "farming_type": "Organic",
                "harvest_cycle": "Seasonal",
            },
        )
        assert reg.status_code == 200
        body = reg.json()
        farmer_id = body["user"]["id"]
        token = body["token"]

        # Synchronized farmer_details entry created
        fd_res = client.get(f"/api/farmer_details?user_id={farmer_id}")
        assert fd_res.status_code == 200
        assert any(d.get("user_id") == farmer_id and d.get("primary_crop") == "Chilli" for d in fd_res.json())

        # Remove farmer_details row and verify public farmer RPC STILL returns farmer & crop details
        api_routes.IN_MEMORY_TABLES["farmer_details"][:] = [
            d for d in api_routes.IN_MEMORY_TABLES["farmer_details"] if d.get("user_id") != farmer_id
        ]
        rpc = client.get("/api/rpc/get_public_farmer_profiles")
        assert rpc.status_code == 200
        match = next((f for f in rpc.json() if f.get("id") == farmer_id), None)
        assert match is not None
        assert match["primary_crop"] == "Chilli"
        assert match["secondary_crop"] == "Cotton"
        assert match["land_area"] == 8.0
        assert "password" not in match
        assert "email" not in match
        assert "phone" not in match

        # Profile update re-syncs farmer_details
        upd = client.put(
            "/api/auth/profile",
            headers={"Authorization": f"Bearer {token}"},
            json={"primary_crop": "Turmeric", "expected_price": 165.0},
        )
        assert upd.status_code == 200
        fd_after = client.get(f"/api/farmer_details?user_id={farmer_id}").json()
        assert any(d.get("primary_crop") == "Turmeric" and d.get("expected_price") == 165.0 for d in fd_after)
    finally:
        api_routes.IN_MEMORY_USERS[:] = [u for u in api_routes.IN_MEMORY_USERS if u.get("email") != email]
        api_routes.IN_MEMORY_TABLES["farmer_details"][:] = [
            d for d in api_routes.IN_MEMORY_TABLES["farmer_details"] if d.get("primary_crop") not in ("Chilli", "Turmeric")
        ]


def test_proactive_weather_scan_skips_when_no_farmers_configured(monkeypatch):
    monkeypatch.setattr(_db_mod, "is_mongo_online", False)
    monkeypatch.delenv("DEFAULT_ALERT_EMAIL", raising=False)
    client = TestClient(app)
    admin_hdr = {"Authorization": f"Bearer {create_access_token({'sub': 'admin-test-1', 'role': 'admin'})}"}
    res = client.post("/api/weather/run-proactive-monitoring", json={"force_check": True}, headers=admin_hdr)
    assert res.status_code == 200
    assert res.json()["summary"]["scanned_farmers"] == 0
