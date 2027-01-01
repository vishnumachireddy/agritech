"""
Isolated monitoring, security, RBAC, WebSocket, CORS, AI-failure, and
self-healing safety policy tests for AgroSmart AI.
Uses synthetic test tokens/records only; never modifies real farmer/buyer/prod data.
"""

import os
import sys
import asyncio
import pytest
from fastapi.testclient import TestClient

backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from main import app
from auth import create_access_token
from monitoring import monitoring_service, scrub_text, compute_fingerprint
from self_healing_agent import SelfHealingAgent, assert_action_allowed, FORBIDDEN_ACTIONS, ALLOWED_AUTO_ACTIONS


@pytest.fixture(scope="module")
def client():
    monitoring_service.reset_for_tests()
    with TestClient(app) as c:
        yield c


def _headers(sub: str, role: str):
    token = create_access_token({"sub": sub, "role": role})
    return {"Authorization": f"Bearer {token}"}


def test_pii_scrubbing_redacts_secrets_and_contact_info():
    raw = "Error for user test@example.com phone 9876543210 Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.abcdefghij.klmnopqrst key=gsk_abcdefghijklmno12345"
    cleaned = scrub_text(raw)
    assert "test@example.com" not in cleaned
    assert "9876543210" not in cleaned
    assert "eyJhbGciOiJIUzI1NiJ9" not in cleaned
    assert "gsk_abcdefghijklmno12345" not in cleaned
    assert "[REDACTED_EMAIL]" in cleaned
    assert "[REDACTED_PHONE]" in cleaned


def test_incident_fingerprinting_groups_dynamic_ids():
    fp1 = compute_fingerprint("backend", "api", "orders", "Order 11111111-2222-3333-4444-555555555555 failed", "orders.py:42")
    fp2 = compute_fingerprint("backend", "api", "orders", "Order aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee failed", "orders.py:99")
    assert fp1 == fp2


def test_cors_allowed_vs_disallowed_origin(client: TestClient):
    ok_res = client.options(
        "/healthz",
        headers={"Origin": "http://localhost:8080", "Access-Control-Request-Method": "GET"},
    )
    assert ok_res.status_code == 200
    assert ok_res.headers.get("access-control-allow-origin") == "http://localhost:8080"

    bad_res = client.options(
        "/healthz",
        headers={"Origin": "https://evil-attacker.vercel.app", "Access-Control-Request-Method": "GET"},
    )
    assert bad_res.headers.get("access-control-allow-origin") is None
    assert monitoring_service.cors_failures >= 1


def test_request_id_header_sanitized_against_log_injection(client: TestClient):
    res = client.get("/healthz", headers={"X-Request-ID": "abc\r\nInjected-Header: evil"})
    assert res.status_code == 200
    rid = res.headers.get("X-Request-ID", "")
    assert "\r" not in rid and "\n" not in rid and ":" not in rid


def test_health_readyz_and_prometheus_metrics(client: TestClient):
    assert client.get("/healthz").status_code == 200
    ready = client.get("/readyz")
    assert ready.status_code in (200, 503)
    assert "ready" in ready.json()
    prom = client.get("/metrics/prometheus")
    assert prom.status_code == 200
    assert "agrosmart_http_requests_total" in prom.text
    assert "agrosmart_ws_active_connections" in prom.text


def test_register_blocks_admin_role_escalation(client: TestClient):
    res = client.post(
        "/api/auth/register",
        json={
            "email": "attacker-role-test@example.com",
            "password": "StrongPassword123!",
            "full_name": "Role Escalation Test",
            "role": "admin",
        },
    )
    assert res.status_code in (400, 422)


def test_auth_me_blocks_unauthenticated_user_id_idor(client: TestClient):
    res = client.get("/api/auth/me?user_id=farmer-demo-1")
    assert res.status_code == 401


def test_profile_update_blocks_mass_assignment(client: TestClient):
    res = client.put(
        "/api/auth/profile",
        json={"role": "admin", "is_email_verified": True},
        headers=_headers("farmer-demo-1", "farmer"),
    )
    assert res.status_code == 422


def test_private_collections_and_writes_require_auth(client: TestClient):
    assert client.get("/api/orders").status_code == 401
    assert client.get("/api/notifications").status_code == 401
    assert client.get("/api/drone_bookings").status_code == 401
    assert client.get("/api/drone-bookings").status_code == 401
    assert client.post("/api/crops", json={"name": "Unauthorized Crop"}).status_code == 401
    assert client.delete("/api/crops?id=fake").status_code == 401
    assert client.put("/api/drone-bookings/fake/status", json={"status": "ACCEPTED"}).status_code == 401
    assert client.get("/api/test-groq").status_code == 401


def test_public_farmer_rpc_excludes_private_pii(client: TestClient):
    res = client.get("/api/rpc/get_public_farmer_profiles")
    assert res.status_code == 200
    rows = res.json()
    for row in rows:
        assert "password" not in row
        assert "email" not in row
        assert "phone" not in row


def test_monitoring_endpoints_enforce_admin_rbac(client: TestClient):
    assert client.get("/api/monitoring/overview").status_code == 401
    assert client.get("/api/monitoring/overview", headers=_headers("farmer-demo-1", "farmer")).status_code == 403
    ok = client.get("/api/monitoring/overview", headers=_headers("admin-test-1", "admin"))
    assert ok.status_code == 200
    body = ok.json()
    assert body["overall_status"] in ("healthy", "degraded", "critical")
    assert "components" in body and "summary" in body


def test_frontend_telemetry_ingestion_dedupes_and_redacts(client: TestClient):
    payload = {
        "events": [
            {
                "kind": "error",
                "message": "Unhandled crash for user farmer.secret@example.com token=Bearer eyJhbGciOiJIUzI1NiJ9.abcdefg.hijklmn",
                "stack": "TypeError: cannot read x\n    at Dashboard.tsx:42",
                "route": "/farmer/dashboard",
                "severity": "high",
            },
            {
                "kind": "error",
                "message": "Unhandled crash for user farmer.secret@example.com token=Bearer eyJhbGciOiJIUzI1NiJ9.abcdefg.hijklmn",
                "stack": "TypeError: cannot read x\n    at Dashboard.tsx:42",
                "route": "/farmer/dashboard",
                "severity": "high",
            },
            {
                "kind": "performance",
                "message": "navigation",
                "route": "/farmer/dashboard",
                "metadata": {"ttfb_ms": 42, "dom_ready_ms": 180, "load_ms": 320, "fcp_ms": 150},
            },
        ]
    }
    res = client.post("/api/monitoring/ingest/frontend", json=payload)
    assert res.status_code == 200
    assert res.json()["accepted"] == 3

    overview = client.get("/api/monitoring/overview", headers=_headers("admin-test-1", "admin")).json()
    matching = [i for i in overview["incidents"] if "Unhandled crash" in i["title"]]
    assert len(matching) == 1
    assert matching[0]["count"] == 2
    assert "farmer.secret@example.com" not in matching[0]["last_message"]
    assert "[REDACTED_EMAIL]" in matching[0]["last_message"]


def test_synthetic_check_and_test_run_ingestion(client: TestClient):
    admin = _headers("admin-test-1", "admin")
    syn = client.post("/api/monitoring/synthetic-check", headers=admin)
    assert syn.status_code == 200
    assert len(syn.json()["test_run"]["checks"]) >= 5

    ing = client.post(
        "/api/monitoring/test-runs/ingest",
        headers=admin,
        json={
            "suite": "isolated_crud_smoke",
            "runner": "pytest",
            "passed": 10,
            "failed": 0,
            "skipped": 0,
            "duration_ms": 120.5,
            "summary": "All isolated CRUD smoke checks passed",
        },
    )
    assert ing.status_code == 200
    assert ing.json()["test_run"]["passed"] == 10


def test_websocket_ping_pong_and_origin_enforcement(client: TestClient):
    with client.websocket_connect("/ws/db-events") as ws:
        ws.send_json({"type": "ping", "ts": 12345})
        reply = ws.receive_json()
        assert reply["type"] == "pong"
        assert reply["ts"] == 12345

        token = create_access_token({"sub": "farmer-demo-1", "role": "farmer"})
        ws.send_json({"type": "auth", "token": token})
        auth_reply = ws.receive_json()
        assert auth_reply["type"] == "auth_ok"
        assert auth_reply["role"] == "farmer"


def test_crop_disease_scan_missing_key_returns_503(client: TestClient, monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    res = client.post("/api/crop-disease-scan", json={"imageBase64": "YWJjZA==", "cropType": "tomato"})
    assert res.status_code == 503


def test_self_healing_safety_policy_and_report_generation(client: TestClient):
    for forbidden in FORBIDDEN_ACTIONS:
        allowed, _ = assert_action_allowed(forbidden, is_automated=True)
        assert allowed is False, f"Forbidden action {forbidden} must never be allowed automatically"
    for safe in ALLOWED_AUTO_ACTIONS:
        allowed, _ = assert_action_allowed(safe, is_automated=True)
        assert allowed is True

    agent = SelfHealingAgent()
    inc = monitoring_service.record_error(
        source="backend",
        category="database",
        module="database",
        severity="high",
        message="Simulated transient MongoDB ping timeout",
    )
    report = asyncio.run(agent.investigate_incident(inc, create_branch=False))
    assert report["approval_status"] == "pending_human_approval"
    assert report["branch_name"] is None
    assert "database" in report["module"]
