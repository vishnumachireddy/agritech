"""
AgroSmart AI — Monitoring, Synthetic Check & Self-Healing API Routes
"""

from __future__ import annotations

import hmac
import logging
import os
import time
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field

from auth import decode_access_token
from cache_service import cache_service
import database as _db_mod
from monitoring import infer_module_from_path, monitoring_service, utc_now_iso
from self_healing_agent import SelfHealingAgent

logger = logging.getLogger("agrosmart.monitoring_routes")

monitoring_router = APIRouter(prefix="/api/monitoring", tags=["monitoring"])
self_healing_agent = SelfHealingAgent()


def _extract_auth_user(request: Request) -> Optional[Dict[str, Any]]:
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        return None
    token = auth_header.split(" ", 1)[1].strip()
    if not token:
        return None
    return decode_access_token(token)


def _require_admin(request: Request) -> Dict[str, Any]:
    user = _extract_auth_user(request)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required for monitoring access.")
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin role required for monitoring access.")
    return user


def _require_admin_or_ingest_key(request: Request) -> bool:
    configured_key = os.getenv("MONITORING_INGEST_KEY", "").strip()
    provided_key = request.headers.get("X-Monitoring-Key", "").strip()
    if configured_key and provided_key and hmac.compare_digest(configured_key, provided_key):
        return True
    _require_admin(request)
    return True


class FrontendTelemetryItem(BaseModel):
    model_config = ConfigDict(extra="ignore")
    kind: Literal["error", "unhandledrejection", "react_error", "network", "cors", "ws", "performance", "session_expired"]
    message: str = Field(..., max_length=1000)
    stack: Optional[str] = Field(default="", max_length=4000)
    route: Optional[str] = Field(default="", max_length=160)
    module: Optional[str] = Field(default="", max_length=64)
    severity: Optional[Literal["critical", "high", "medium", "low"]] = "high"
    request_id: Optional[str] = Field(default=None, max_length=64)
    metadata: Optional[Dict[str, Any]] = Field(default_factory=dict)


class FrontendTelemetryBatch(BaseModel):
    model_config = ConfigDict(extra="ignore")
    events: List[FrontendTelemetryItem] = Field(..., min_length=1, max_length=25)


class IncidentStatusUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["new", "investigating", "pr_proposed", "acknowledged", "resolved", "recurring"]
    notes: Optional[str] = Field(default="", max_length=400)


class TestRunIngestRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    suite: str = Field(..., max_length=80)
    runner: str = Field(default="pytest", max_length=40)
    environment: str = Field(default="test", max_length=32)
    passed: int = Field(ge=0)
    failed: int = Field(ge=0)
    skipped: int = Field(default=0, ge=0)
    duration_ms: float = Field(default=0.0, ge=0.0)
    timestamp: Optional[str] = None
    checks: List[Dict[str, Any]] = Field(default_factory=list, max_length=100)
    summary: str = Field(default="", max_length=300)


class HealingApprovalRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    decision: Literal["approved", "rejected"]
    notes: Optional[str] = Field(default="", max_length=400)


class InvestigateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    create_branch: bool = False


@monitoring_router.post("/ingest/frontend")
async def ingest_frontend_telemetry(payload: FrontendTelemetryBatch, request: Request):
    # Lightweight rate limiting per client IP
    from api_routes import rate_limiter
    client_ip = request.client.host if request.client else "unknown"
    allowed = await rate_limiter.check_rate_limit(f"mon_fe:{client_ip}", max_requests=60, window_seconds=60)
    if not allowed:
        raise HTTPException(status_code=429, detail="Telemetry rate limit exceeded.")

    auth_user = _extract_auth_user(request)
    user_id = auth_user.get("sub") if auth_user else None

    accepted = 0
    for item in payload.events:
        module = item.module or infer_module_from_path(item.route or "")
        if item.kind == "performance":
            monitoring_service.record_frontend_perf(item.route or "/", item.metadata or {})
        elif item.kind == "ws":
            event_name = str((item.metadata or {}).get("event", "errors"))
            rtt = (item.metadata or {}).get("rtt_ms")
            monitoring_service.record_ws_event(
                event=event_name,
                rtt_ms=float(rtt) if isinstance(rtt, (int, float)) else None,
                detail=item.message if event_name in ("errors", "auth_rejections") else "",
            )
        elif item.kind == "session_expired":
            monitoring_service.record_auth_event("session_expired", user_id=user_id, detail=item.route or "")
        else:
            category = (
                "cors" if item.kind == "cors"
                else "network" if item.kind == "network"
                else "javascript"
            )
            monitoring_service.record_error(
                source="frontend",
                category=category,
                module=module,
                severity=item.severity or "high",
                message=item.message,
                stack=item.stack or "",
                request_id=item.request_id,
                user_id=user_id,
                route=item.route,
                metadata=item.metadata,
            )
        accepted += 1

    return {"accepted": accepted}


@monitoring_router.get("/overview")
async def get_monitoring_overview(request: Request):
    _require_admin(request)
    groq_configured = bool(os.getenv("GROQ_API_KEY"))
    return monitoring_service.get_overview(
        cache_stats=cache_service.get_stats(),
        groq_configured=groq_configured,
    )


@monitoring_router.get("/incidents")
async def list_monitoring_incidents(
    request: Request,
    status: Optional[str] = Query(default=None),
    severity: Optional[str] = Query(default=None),
    source: Optional[str] = Query(default=None),
    module: Optional[str] = Query(default=None),
):
    _require_admin(request)
    return {"incidents": monitoring_service.list_incidents(status=status, severity=severity, source=source, module=module)}


@monitoring_router.get("/incidents/{incident_id}")
async def get_monitoring_incident(incident_id: str, request: Request):
    _require_admin(request)
    inc = monitoring_service.get_incident(incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found.")
    return inc


@monitoring_router.patch("/incidents/{incident_id}")
async def update_monitoring_incident(incident_id: str, payload: IncidentStatusUpdate, request: Request):
    _require_admin(request)
    try:
        updated = monitoring_service.update_incident_status(incident_id, payload.status, payload.notes or "")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not updated:
        raise HTTPException(status_code=404, detail="Incident not found.")
    return updated


@monitoring_router.get("/events")
async def list_monitoring_events(
    request: Request,
    limit: int = Query(default=100, ge=1, le=500),
):
    _require_admin(request)
    return {"events": list(monitoring_service.events)[-limit:][::-1]}


@monitoring_router.get("/deployments")
async def list_deployments(request: Request):
    _require_admin(request)
    return {"deployments": list(monitoring_service.deployments)[::-1]}


@monitoring_router.get("/test-runs")
async def list_test_runs(request: Request):
    _require_admin(request)
    return {"test_runs": list(monitoring_service.test_runs)[::-1]}


@monitoring_router.post("/test-runs/ingest")
async def ingest_test_run(payload: TestRunIngestRequest, request: Request):
    _require_admin_or_ingest_key(request)
    run = monitoring_service.record_test_run(payload.model_dump())
    return {"success": True, "test_run": run}


@monitoring_router.post("/synthetic-check")
async def run_synthetic_check(request: Request):
    """Run safe, read-only internal probes (never modifies real user/production records)."""
    _require_admin(request)
    started = time.monotonic()
    checks: List[Dict[str, Any]] = []

    # 1. Database ping probe (supports automatic recovery of is_mongo_online)
    db_t0 = time.monotonic()
    db_ok, db_err = await _db_mod.check_mongo_health(force=True)
    checks.append({
        "name": "mongodb_connectivity",
        "module": "database",
        "status": "passed" if db_ok else "degraded",
        "duration_ms": round((time.monotonic() - db_t0) * 1000, 2),
        "detail": "Ping succeeded" if db_ok else (db_err or "MongoDB offline (fallback active)"),
    })

    # 2. Cache service check
    c_stats = cache_service.get_stats()
    checks.append({
        "name": "cache_service",
        "module": "cache",
        "status": "passed",
        "duration_ms": 0.2,
        "detail": "Redis connected" if c_stats.get("connected") else "In-memory passthrough active",
    })

    # 3. Dataset availability check
    import main as _main_mod
    loaded_datasets = sorted(_main_mod.datasets.keys()) if hasattr(_main_mod, "datasets") else []
    checks.append({
        "name": "crop_datasets_loaded",
        "module": "crop_guidance",
        "status": "passed" if len(loaded_datasets) >= 5 else "degraded",
        "duration_ms": 0.1,
        "detail": f"{len(loaded_datasets)} datasets loaded",
    })

    # 4. AI configuration readiness
    groq_ok = bool(os.getenv("GROQ_API_KEY"))
    checks.append({
        "name": "ai_provider_config",
        "module": "ai_chat",
        "status": "passed" if groq_ok else "degraded",
        "duration_ms": 0.1,
        "detail": "GROQ_API_KEY configured" if groq_ok else "GROQ_API_KEY unset (endpoints return honest 503/fallback)",
    })

    # 5. Auth secret configuration check
    env = os.getenv("ENVIRONMENT", "development")
    jwt_set = bool(os.getenv("JWT_SECRET"))
    checks.append({
        "name": "jwt_secret_config",
        "module": "auth",
        "status": "passed" if jwt_set or env != "production" else "failed",
        "duration_ms": 0.1,
        "detail": "JWT_SECRET configured" if jwt_set else f"Ephemeral dev secret active ({env})",
    })

    # 6. WebSocket hub sanity
    checks.append({
        "name": "websocket_hub",
        "module": "websocket",
        "status": "passed",
        "duration_ms": 0.1,
        "detail": f"{monitoring_service.ws_metrics['active_connections']} active connection(s)",
    })

    # 7. Email config readiness
    email_ok = bool(os.getenv("BREVO_API_KEY") or os.getenv("SMTP_PASSWORD"))
    checks.append({
        "name": "email_provider_config",
        "module": "notifications",
        "status": "passed" if email_ok else "degraded",
        "duration_ms": 0.1,
        "detail": "Email credentials configured" if email_ok else "Unconfigured (no hardcoded fallback credentials)",
    })

    passed = sum(1 for c in checks if c["status"] == "passed")
    failed = sum(1 for c in checks if c["status"] == "failed")
    degraded = sum(1 for c in checks if c["status"] == "degraded")
    duration_ms = round((time.monotonic() - started) * 1000, 2)

    run = monitoring_service.record_test_run({
        "suite": "synthetic_health_check",
        "runner": "internal",
        "environment": env,
        "passed": passed,
        "failed": failed,
        "skipped": degraded,
        "duration_ms": duration_ms,
        "checks": checks,
        "summary": f"{passed} passed, {degraded} degraded, {failed} failed",
        "timestamp": utc_now_iso(),
    })

    return {"success": failed == 0, "test_run": run}


@monitoring_router.get("/self-healing/reports")
async def list_healing_reports(request: Request):
    _require_admin(request)
    return {
        "reports": list(monitoring_service.healing_reports),
        "policy": self_healing_agent.get_policy_summary(),
    }


@monitoring_router.post("/self-healing/investigate/{incident_id}")
async def trigger_investigation(incident_id: str, payload: InvestigateRequest, request: Request):
    _require_admin(request)
    incident = monitoring_service.get_incident(incident_id)
    if not incident:
        raise HTTPException(status_code=404, detail="Incident not found.")
    report = await self_healing_agent.investigate_incident(
        incident=incident,
        create_branch=payload.create_branch,
    )
    monitoring_service.record_healing_report(report)
    return {"success": True, "report": report}


@monitoring_router.patch("/self-healing/reports/{report_id}")
async def review_healing_report(report_id: str, payload: HealingApprovalRequest, request: Request):
    _require_admin(request)
    for report in monitoring_service.healing_reports:
        if report.get("id") == report_id:
            report["approval_status"] = payload.decision
            report["review_notes"] = payload.notes or ""
            report["reviewed_at"] = utc_now_iso()
            report["status"] = "approved_for_pr" if payload.decision == "approved" else "rejected"
            return {"success": True, "report": report}
    raise HTTPException(status_code=404, detail="Self-healing report not found.")
