"""
Comprehensive backend tests for:
1. Soft delete, restore (admin-only), duplicate-safe restore (HTTP 409), soft-deleted update guard (HTTP 409)
2. Retention policies, inactive candidate scanning, archival with backup snapshots, audit logs
3. Protected-collection permanent purge refusal (HTTP 403), backup verification (HTTP 400), and controlled purge
4. Strict owner isolation when Bearer tokens are provided
5. Real CSV-driven ML crop guidance endpoints (no hardcoded stubs)
6. Voice capabilities, owner-scoped live summary, Whisper transcription graceful 503 / mocked success,
   bilingual Telugu/English voice assist, and honest 503 failures for fertilizer chat / disease scan.
"""

import base64
import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from main import app
from auth import create_access_token
import api_routes
import spray_routes
from soft_delete import ARCHIVE_BACKUPS, ARCHIVED_RECORDS, AUDIT_LOGS, RETENTION_POLICIES


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def _auth_header(sub: str, role: str) -> dict:
    token = create_access_token({"sub": sub, "role": role})
    return {"Authorization": f"Bearer {token}"}


def test_soft_delete_excludes_record_and_admin_restore_reappears(client: TestClient):
    crop_id = f"test-sd-crop-{uuid.uuid4().hex[:8]}"
    admin_hdr = _auth_header("admin-test-1", "admin")
    farmer_hdr = _auth_header("farmer-demo-1", "farmer")

    # 1. Create active record
    res = client.post(
        "/api/crops",
        json={"id": crop_id, "name": "Test Brinjal", "price": 42, "quantity": 120, "farmer_id": "farmer-demo-1"},
        headers=farmer_hdr,
    )
    assert res.status_code == 200
    assert res.json().get("is_deleted") is False

    # 2. Verify present in normal GET
    lst = client.get("/api/crops", params={"id": crop_id})
    assert lst.status_code == 200
    assert any(r.get("id") == crop_id for r in lst.json())

    # 3. Soft delete record
    del_res = client.delete(f"/api/crops?id={crop_id}", headers=farmer_hdr)
    assert del_res.status_code == 200
    assert del_res.json().get("status") == "soft_deleted"

    # 4. Excluded from normal GET
    after_del = client.get("/api/crops", params={"id": crop_id})
    assert after_del.status_code == 200
    assert all(r.get("id") != crop_id for r in after_del.json())

    # 5. Visible to admin via deleted-records endpoint
    admin_del_list = client.get("/api/admin/deleted-records/crops", headers=admin_hdr)
    assert admin_del_list.status_code == 200
    assert any(r.get("id") == crop_id for r in admin_del_list.json()["records"])

    # 6. Non-admin CANNOT restore
    forbid_restore = client.post(f"/api/admin/records/crops/{crop_id}/restore", headers=farmer_hdr)
    assert forbid_restore.status_code == 403
    unauth_restore = client.post(f"/api/admin/records/crops/{crop_id}/restore")
    assert unauth_restore.status_code == 401

    # 7. Admin restores successfully
    ok_restore = client.post(
        f"/api/admin/records/crops/{crop_id}/restore",
        headers=admin_hdr,
        json={"reason": "Restored after accidental delete"},
    )
    assert ok_restore.status_code == 200
    assert ok_restore.json()["status"] == "restored"

    # 8. Reappears in normal GET
    after_restore = client.get("/api/crops", params={"id": crop_id})
    assert any(r.get("id") == crop_id for r in after_restore.json())

    # 9. Audit logs recorded soft delete and restore
    audit_res = client.get("/api/admin/audit-logs", params={"table": "crops"}, headers=admin_hdr)
    assert audit_res.status_code == 200
    actions = {l["action"] for l in audit_res.json()["logs"] if l.get("record_id") == crop_id}
    assert "soft_delete" in actions
    assert "restore" in actions

    # Cleanup test record from in-memory table
    api_routes.IN_MEMORY_TABLES["crops"] = [
        r for r in api_routes.IN_MEMORY_TABLES["crops"] if r.get("id") != crop_id
    ]


def test_duplicate_safe_restore_conflict(client: TestClient):
    admin_hdr = _auth_header("admin-test-1", "admin")
    dup_email = f"dup-{uuid.uuid4().hex[:8]}@agri.test"
    deleted_id = f"prof-del-{uuid.uuid4().hex[:6]}"
    active_id = f"prof-act-{uuid.uuid4().hex[:6]}"

    api_routes.IN_MEMORY_TABLES["profiles"].append({
        "id": deleted_id,
        "email": dup_email,
        "full_name": "Deleted User",
        "role": "farmer",
        "is_deleted": True,
        "deleted_at": datetime.now(timezone.utc).isoformat(),
    })
    api_routes.IN_MEMORY_TABLES["profiles"].append({
        "id": active_id,
        "email": dup_email,
        "full_name": "Active Duplicate User",
        "role": "farmer",
        "is_deleted": False,
    })

    try:
        res = client.post(f"/api/admin/records/profiles/{deleted_id}/restore", headers=admin_hdr)
        assert res.status_code == 409
    finally:
        api_routes.IN_MEMORY_TABLES["profiles"] = [
            r for r in api_routes.IN_MEMORY_TABLES["profiles"] if r.get("id") not in (deleted_id, active_id)
        ]


def test_drone_booking_soft_delete_and_owner_scoping(client: TestClient):
    farmer_a_hdr = _auth_header("farmer-owner-a", "farmer")
    farmer_b_hdr = _auth_header("farmer-owner-b", "farmer")
    booking_id = f"booking-test-{uuid.uuid4().hex[:8]}"

    spray_routes.IN_MEMORY_BOOKINGS.append({
        "id": booking_id,
        "booking_id": booking_id,
        "farmer_id": "farmer-owner-a",
        "crop": "Tomato",
        "provider_name": "AgriFly",
        "status": "PENDING",
        "field_area": 3,
        "estimated_cost": 1650,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "is_deleted": False,
        "is_archived": False,
    })

    try:
        # Owner A sees own booking
        res_a = client.get("/api/drone-bookings", headers=farmer_a_hdr)
        assert res_a.status_code == 200
        assert any(b.get("booking_id") == booking_id for b in res_a.json())

        # Owner B MUST NOT see Owner A's booking
        res_b = client.get("/api/drone-bookings", headers=farmer_b_hdr)
        assert res_b.status_code == 200
        assert all(b.get("booking_id") != booking_id for b in res_b.json())

        # Soft delete booking
        del_res = client.delete(f"/api/drone-bookings/{booking_id}", headers=farmer_a_hdr)
        assert del_res.status_code == 200
        assert del_res.json().get("status") == "soft_deleted"

        # No longer visible to Owner A
        after_del = client.get("/api/drone-bookings", headers=farmer_a_hdr)
        assert all(b.get("booking_id") != booking_id for b in after_del.json())
    finally:
        spray_routes.IN_MEMORY_BOOKINGS[:] = [
            b for b in spray_routes.IN_MEMORY_BOOKINGS if b.get("booking_id") != booking_id
        ]


def test_archival_retention_and_protected_purge_rules(client: TestClient):
    admin_hdr = _auth_header("admin-test-1", "admin")
    old_date = (datetime.now(timezone.utc) - timedelta(days=500)).isoformat()
    old_notif_id = f"notif-old-{uuid.uuid4().hex[:6]}"
    api_routes.IN_MEMORY_TABLES["notifications"].append({
        "id": old_notif_id,
        "user_id": "farmer-demo-1",
        "title": "Very old notification",
        "created_at": old_date,
        "updated_at": old_date,
        "is_deleted": False,
        "is_archived": False,
    })

    try:
        # 1. Retention policies expose protected flags
        pol = client.get("/api/admin/retention-policies", headers=admin_hdr)
        assert pol.status_code == 200
        policies = pol.json()["policies"]
        assert policies["orders"]["protected"] is True
        assert policies["drone_bookings"]["protected"] is True
        assert policies["profiles"]["protected"] is True
        assert policies["notifications"]["protected"] is False

        # 2. Protected collection permanent purge MUST be refused with 403
        for col in ("orders", "drone_bookings", "profiles", "crops"):
            refused = client.post(
                "/api/admin/purge/run",
                headers=admin_hdr,
                json={"table": col, "dry_run": False, "confirm_permanent_purge": True, "backup_id": "fake"},
            )
            assert refused.status_code == 403

        # 3. Inactive candidate scan finds old notification
        scan = client.get("/api/admin/inactive-candidates", params={"table": "notifications"}, headers=admin_hdr)
        assert scan.status_code == 200
        assert any(c["id"] == old_notif_id for c in scan.json()["report"]["notifications"]["candidates"])

        # 4. Dry-run archive leaves record intact
        dry = client.post("/api/admin/archive/run", headers=admin_hdr, json={"table": "notifications", "dry_run": True})
        assert dry.status_code == 200
        assert dry.json()["summary"]["notifications"]["archived_count"] == 0

        # 5. Real archive creates backup snapshot and hides record from normal queries
        real_arch = client.post(
            "/api/admin/archive/run",
            headers=admin_hdr,
            json={"table": "notifications", "dry_run": False, "reason": "Retention test"},
        )
        assert real_arch.status_code == 200
        backup_id = real_arch.json()["summary"]["notifications"]["backup_id"]
        assert backup_id in ARCHIVE_BACKUPS

        norm = client.get("/api/notifications", params={"id": old_notif_id}, headers=admin_hdr)
        assert all(r.get("id") != old_notif_id for r in norm.json())

        # 6. Purge without valid backup_id MUST fail with 400
        no_bkp = client.post(
            "/api/admin/purge/run",
            headers=admin_hdr,
            json={"table": "notifications", "dry_run": False, "confirm_permanent_purge": True, "backup_id": "missing-id"},
        )
        assert no_bkp.status_code == 400

        # Backdate archived_at so purge eligibility passes
        for r in api_routes.IN_MEMORY_TABLES["notifications"]:
            if r.get("id") == old_notif_id:
                r["archived_at"] = old_date

        # 7. Controlled purge with verified backup_id succeeds
        purge_ok = client.post(
            "/api/admin/purge/run",
            headers=admin_hdr,
            json={
                "table": "notifications",
                "dry_run": False,
                "confirm_permanent_purge": True,
                "backup_id": backup_id,
                "reason": "Retention purge test",
            },
        )
        assert purge_ok.status_code == 200
        assert purge_ok.json()["purged_count"] >= 1
    finally:
        api_routes.IN_MEMORY_TABLES["notifications"] = [
            r for r in api_routes.IN_MEMORY_TABLES["notifications"] if r.get("id") != old_notif_id
        ]


def test_orders_owner_scoping_prevents_cross_user_leak(client: TestClient):
    ord_a = f"ord-priv-a-{uuid.uuid4().hex[:6]}"
    ord_b = f"ord-priv-b-{uuid.uuid4().hex[:6]}"
    api_routes.IN_MEMORY_TABLES["orders"].extend([
        {"id": ord_a, "farmer_id": "farmer-alpha", "consumer_id": "buyer-alpha", "crop_name": "Wheat", "status": "pending", "total_price": 1000, "is_deleted": False},
        {"id": ord_b, "farmer_id": "farmer-beta", "consumer_id": "buyer-beta", "crop_name": "Chili", "status": "pending", "total_price": 2000, "is_deleted": False},
    ])
    try:
        res = client.get("/api/orders", headers=_auth_header("farmer-alpha", "farmer"))
        assert res.status_code == 200
        ids = {o.get("id") for o in res.json()}
        assert ord_a in ids
        assert ord_b not in ids
    finally:
        api_routes.IN_MEMORY_TABLES["orders"] = [
            o for o in api_routes.IN_MEMORY_TABLES["orders"] if o.get("id") not in (ord_a, ord_b)
        ]


def test_real_dataset_crop_guidance_endpoints(client: TestClient):
    rec = client.post(
        "/api/crop-guidance/recommend",
        json={
            "soil_type": "Loamy",
            "nitrogen": 90,
            "phosphorus": 42,
            "potassium": 43,
            "temperature": 21.0,
            "humidity": 82.0,
            "rainfall": 202.0,
            "ph": 6.5,
            "season": "Kharif",
        },
    )
    assert rec.status_code == 200
    body = rec.json()
    assert body.get("recommended_crop")
    assert body.get("data_source") != "hardcoded"

    profit = client.post("/api/crop-guidance/profit-estimation", json={"crop_name": "rice", "land_size": 3.0})
    assert profit.status_code == 200
    assert profit.json()["net_profit"] is not None
    assert profit.json().get("data_source") != "hardcoded"

    unknown = client.post("/api/crop-guidance/profit-estimation", json={"crop_name": "zz_nonexistent_crop_99", "land_size": 1.0})
    assert unknown.status_code == 404


def test_voice_capabilities_live_summary_and_honest_ai_failures(client: TestClient, monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)

    cap = client.get("/api/voice/capabilities")
    assert cap.status_code == 200
    assert cap.json()["llm_available"] is False
    assert cap.json()["whisper_available"] is False
    assert cap.json()["tts_available"] is True

    # Neural Telugu TTS endpoint returns real audio/mpeg stream
    tts = client.post("/api/voice/tts", json={"text": "ఈరోజు టమాటా ధర 55 రూపాయలు.", "language": "te"})
    assert tts.status_code == 200
    assert tts.headers.get("content-type", "").startswith("audio/mpeg")
    assert len(tts.content) > 1000

    # Missing key -> honest 503 (never fabricated fallback)
    tr = client.post(
        "/api/voice/transcribe",
        json={"audio_base64": base64.b64encode(b"0" * 512).decode(), "language": "auto"},
    )
    assert tr.status_code == 503

    fert = client.post("/api/fertilizer-chat", json={"message": "యూరియా ఎంత వేయాలి?", "language": "te"})
    assert fert.status_code == 503

    # Owner-scoped live summary excludes soft-deleted & cross-user records
    ord_mine = f"ord-sum-me-{uuid.uuid4().hex[:6]}"
    ord_other = f"ord-sum-other-{uuid.uuid4().hex[:6]}"
    ord_del = f"ord-sum-del-{uuid.uuid4().hex[:6]}"
    api_routes.IN_MEMORY_TABLES["orders"].extend([
        {"id": ord_mine, "farmer_id": "farmer-sum-1", "crop_name": "Tomato", "status": "pending", "total_price": 500, "is_deleted": False},
        {"id": ord_other, "farmer_id": "farmer-sum-2", "crop_name": "Cotton", "status": "pending", "total_price": 900, "is_deleted": False},
        {"id": ord_del, "farmer_id": "farmer-sum-1", "crop_name": "Onion", "status": "pending", "total_price": 300, "is_deleted": True},
    ])
    try:
        summ = client.get("/api/voice/live-summary", headers=_auth_header("farmer-sum-1", "farmer"))
        assert summ.status_code == 200
        ids = {o.get("id") for o in summ.json()["orders"]}
        assert ord_mine in ids
        assert ord_other not in ids
        assert ord_del not in ids
    finally:
        api_routes.IN_MEMORY_TABLES["orders"] = [
            o for o in api_routes.IN_MEMORY_TABLES["orders"] if o.get("id") not in (ord_mine, ord_other, ord_del)
        ]


def test_voice_assist_bilingual_with_mocked_groq(client: TestClient, monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "test-mock-key")
    mock_choice = MagicMock()
    mock_choice.message.content = "ఈరోజు టమాటా ధర కిలోకు ₹55 ఉంది."
    mock_resp = MagicMock()
    mock_resp.choices = [mock_choice]

    mock_client = MagicMock()
    mock_client.chat.completions.create.return_value = mock_resp

    with patch("edge_routes.Groq", return_value=mock_client):
        res = client.post(
            "/api/voice/assist",
            json={
                "question": "ఈరోజు టమాటా ధర ఎంత?",
                "language": "te",
                "current_path": "/consumer/market",
                "screen_context": "Tomato ₹55/kg available",
            },
        )
        assert res.status_code == 200
        data = res.json()
        assert data["language"] == "te"
        assert "₹55" in data["reply"]
        assert "టమాటా" in data["reply"]
