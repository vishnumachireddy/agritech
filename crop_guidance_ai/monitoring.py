"""
AgroSmart AI — Continuous Application Monitoring Core

Provides zero-SaaS-required structured observability across:
1. Frontend JS exceptions & unhandled promise rejections
2. CORS & browser network failures
3. REST API errors, status codes, validation failures & latency percentiles
4. WebSocket connections, heartbeat RTT, reconnects & message delivery
5. Database connectivity, ping latency, query failures & auto-recovery
6. Per-module CRUD health counters
7. Authentication, authorization & session expiration events
8. AI model/API failures, malformed JSON responses & latency
9. Page load performance & Web Vitals
10. Deployment history, runtime info & critical alert dispatch

Includes strict PII redaction, error fingerprinting/deduplication, optional
Sentry / OTLP forwarding hooks, and bounded in-memory ring buffers backed by
MongoDB persistence when online.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import os
import platform
import re
import sys
import time
import uuid
from collections import Counter, deque
from datetime import datetime, timezone
from typing import Any, Callable, Deque, Dict, List, Optional, Tuple

import httpx

logger = logging.getLogger("agrosmart.monitoring")

# ---------------------------------------------------------------------------
# PII Scrubbing & Fingerprinting
# ---------------------------------------------------------------------------

_EMAIL_RE = re.compile(r"[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+")
_JWT_RE = re.compile(r"\beyJ[a-zA-Z0-9_-]{8,}\.[a-zA-Z0-9_-]{8,}\.[a-zA-Z0-9_-]{8,}\b")
_BEARER_RE = re.compile(r"(?i)bearer\s+[a-zA-Z0-9\-_.~+/]+=*")
_API_KEY_RE = re.compile(r"\b(?:gsk|xkeysib|xsmtpsib|sk|pk)_[a-zA-Z0-9_\-]{12,}\b")
_PHONE_RE = re.compile(r"(?<!\d)(?:\+91[\s\-]?)?[6-9]\d{9}(?!\d)")
_UUID_RE = re.compile(r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b", re.I)
_OBJECT_ID_RE = re.compile(r"\b[0-9a-f]{24}\b", re.I)
_NUM_RE = re.compile(r"\b\d{4,}\b")
_QUERY_SECRET_RE = re.compile(r"(?i)(token|password|passwd|secret|otp|api_key|apikey|authorization)=([^&\s]+)")

_SENSITIVE_KEYS = {
    "password", "new_password", "old_password", "token", "access_token",
    "refresh_token", "authorization", "cookie", "set-cookie", "otp",
    "secret", "jwt_secret", "api_key", "apikey", "brevo_api_key",
    "smtp_password", "groq_api_key", "weather_api_key", "email",
    "farmer_email", "customer_email", "buyer_email", "phone",
    "farmer_contact", "contact", "address", "delivery_address",
}

_SALT = os.getenv("MONITORING_HASH_SALT", "agrosmart-telemetry-salt-v1")

MAX_EVENTS = int(os.getenv("MONITORING_MAX_EVENTS", "1000"))
MAX_LATENCIES = 500
MAX_INCIDENTS = 300
MAX_DEPLOYMENTS = 50
MAX_TEST_RUNS = 50
MAX_HEALING_REPORTS = 100
ALERT_COOLDOWN_SECONDS = int(os.getenv("ALERT_COOLDOWN_SECONDS", "300"))


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def hash_user_ref(user_id: Optional[str]) -> Optional[str]:
    if not user_id:
        return None
    digest = hashlib.sha256(f"{_SALT}:{user_id}".encode("utf-8")).hexdigest()
    return f"usr_{digest[:12]}"


def scrub_text(value: str, max_len: int = 2000) -> str:
    if not value:
        return ""
    text = str(value)
    text = _BEARER_RE.sub("Bearer [REDACTED]", text)
    text = _JWT_RE.sub("[REDACTED_JWT]", text)
    text = _API_KEY_RE.sub("[REDACTED_KEY]", text)
    text = _QUERY_SECRET_RE.sub(r"\1=[REDACTED]", text)
    text = _EMAIL_RE.sub("[REDACTED_EMAIL]", text)
    text = _PHONE_RE.sub("[REDACTED_PHONE]", text)
    if len(text) > max_len:
        text = text[:max_len] + "...[truncated]"
    return text


def scrub_data(obj: Any, depth: int = 0) -> Any:
    if depth > 5:
        return "[nested]"
    if obj is None or isinstance(obj, (bool, int, float)):
        return obj
    if isinstance(obj, str):
        return scrub_text(obj)
    if isinstance(obj, dict):
        cleaned: Dict[str, Any] = {}
        for k, v in obj.items():
            key_str = str(k)
            if key_str.lower() in _SENSITIVE_KEYS:
                cleaned[key_str] = "[REDACTED]"
            else:
                cleaned[key_str] = scrub_data(v, depth + 1)
        return cleaned
    if isinstance(obj, (list, tuple, set)):
        return [scrub_data(item, depth + 1) for item in list(obj)[:50]]
    return scrub_text(str(obj))


def compute_fingerprint(source: str, category: str, module: str, message: str, top_frame: str = "") -> str:
    norm = scrub_text(message, 400).lower()
    norm = _UUID_RE.sub("<uuid>", norm)
    norm = _OBJECT_ID_RE.sub("<oid>", norm)
    norm = _NUM_RE.sub("<n>", norm)
    norm = re.sub(r"\s+", " ", norm).strip()
    frame_norm = re.sub(r":\d+(?::\d+)?", ":<line>", (top_frame or "").strip().lower())
    raw = f"{source}|{category}|{module}|{norm}|{frame_norm}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]


def infer_module_from_path(path: str) -> str:
    p = (path or "").lower()
    if "/auth" in p:
        return "auth"
    if "/monitoring" in p:
        return "monitoring"
    if "/drone-bookings" in p or "/spray-providers" in p or "/spray-booking" in p:
        return "drone_booking"
    if "/weather" in p:
        return "weather"
    if "/voice" in p:
        return "voice"
    if "/crop-disease-scan" in p or "/crop-guidance/scan" in p or "/crop-scanner" in p:
        return "crop_scanner"
    if "/crop-guidance" in p:
        return "crop_guidance"
    if "/fertilizer" in p:
        return "ai_chat"
    if "/bulk_orders" in p or "/bulk_requests" in p or "/bulk" in p:
        return "bulk_orders"
    if "/orders" in p:
        return "orders"
    if "/crops" in p or "/market" in p or "/marketplace" in p:
        return "marketplace"
    if "/government_schemes" in p or "/govt-schemes" in p:
        return "govt_schemes"
    if "/notifications" in p:
        return "notifications"
    if "/profiles" in p or "/profile" in p:
        return "profiles"
    if "/admin" in p:
        return "admin"
    if "/ws/" in p:
        return "websocket"
    if "/health" in p or "/readyz" in p or "/metrics" in p:
        return "health"
    return "general"


def _percentile(values: List[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = int(round((pct / 100.0) * (len(ordered) - 1)))
    idx = max(0, min(len(ordered) - 1, idx))
    return round(ordered[idx], 2)


# ---------------------------------------------------------------------------
# Telemetry Hub
# ---------------------------------------------------------------------------

class MonitoringService:
    def __init__(self) -> None:
        self.started_at = utc_now_iso()
        self.started_monotonic = time.monotonic()

        self.events: Deque[Dict[str, Any]] = deque(maxlen=MAX_EVENTS)
        self.incidents: Dict[str, Dict[str, Any]] = {}
        self.deployments: Deque[Dict[str, Any]] = deque(maxlen=MAX_DEPLOYMENTS)
        self.test_runs: Deque[Dict[str, Any]] = deque(maxlen=MAX_TEST_RUNS)
        self.healing_reports: Deque[Dict[str, Any]] = deque(maxlen=MAX_HEALING_REPORTS)
        self.alerts_sent: Deque[Dict[str, Any]] = deque(maxlen=100)
        self._last_alert_by_fp: Dict[str, float] = {}

        # Request / API metrics
        self.total_requests: int = 0
        self.total_errors_4xx: int = 0
        self.total_errors_5xx: int = 0
        self.status_counts: Counter[str] = Counter()
        self.route_metrics: Dict[str, Dict[str, Any]] = {}
        self.latencies_ms: Deque[float] = deque(maxlen=MAX_LATENCIES)
        self.slow_requests_count: int = 0
        self.cors_failures: int = 0
        self.validation_errors: int = 0
        self.timeline_buckets: Deque[Dict[str, Any]] = deque(maxlen=60)

        # Module CRUD metrics
        self.module_stats: Dict[str, Dict[str, int]] = {}

        # Auth metrics
        self.auth_metrics: Dict[str, int] = {
            "login_success": 0,
            "login_failure": 0,
            "register_success": 0,
            "register_blocked": 0,
            "unauthorized_401": 0,
            "forbidden_403": 0,
            "session_expired": 0,
            "rate_limited_429": 0,
            "otp_sent": 0,
            "otp_failed": 0,
        }

        # WebSocket metrics
        self.ws_metrics: Dict[str, Any] = {
            "active_connections": 0,
            "authenticated_connections": 0,
            "total_connects": 0,
            "total_disconnects": 0,
            "auth_rejections": 0,
            "origin_rejections": 0,
            "messages_sent": 0,
            "messages_received": 0,
            "pings_received": 0,
            "client_reconnects": 0,
            "errors": 0,
            "avg_heartbeat_rtt_ms": 0.0,
            "last_event_at": None,
        }
        self._ws_rtts: Deque[float] = deque(maxlen=100)

        # Database metrics
        self.db_metrics: Dict[str, Any] = {
            "status": "unknown",
            "last_ping_ms": None,
            "last_ping_at": None,
            "last_recovery_at": None,
            "query_count": 0,
            "query_failures": 0,
            "transaction_warnings": 0,
            "offline_events": 0,
        }

        # AI service metrics
        self.ai_metrics: Dict[str, Dict[str, Any]] = {}

        # Frontend Web Vitals & workflow metrics
        self.frontend_perf: Deque[Dict[str, Any]] = deque(maxlen=100)
        self.frontend_error_count: int = 0
        self.browser_network_failures: int = 0

        # Auto-heal hook (registered lazily to avoid circular imports)
        self._on_new_incident_hook: Optional[Callable[[Dict[str, Any]], Any]] = None

        # Record initial deployment entry
        self.record_deployment(
            version=os.getenv("APP_VERSION") or os.getenv("RENDER_GIT_COMMIT", "local-dev")[:12],
            environment=os.getenv("ENVIRONMENT", "development"),
            status="started",
            notes="Backend process initialized",
        )

    def set_incident_hook(self, hook: Callable[[Dict[str, Any]], Any]) -> None:
        self._on_new_incident_hook = hook

    def _get_or_create_bucket(self) -> Dict[str, Any]:
        minute_key = datetime.now(timezone.utc).strftime("%H:%M")
        if self.timeline_buckets and self.timeline_buckets[-1]["bucket"] == minute_key:
            return self.timeline_buckets[-1]
        bucket = {
            "bucket": minute_key,
            "requests": 0,
            "errors": 0,
            "frontend_errors": 0,
            "ai_errors": 0,
            "avg_latency_ms": 0.0,
            "_lat_sum": 0.0,
            "_lat_count": 0,
        }
        self.timeline_buckets.append(bucket)
        return bucket

    def _ensure_module(self, module: str) -> Dict[str, int]:
        if module not in self.module_stats:
            self.module_stats[module] = {"requests": 0, "errors": 0, "writes": 0, "reads": 0}
        return self.module_stats[module]

    def record_request(
        self,
        method: str,
        path: str,
        status_code: int,
        duration_ms: float,
        request_id: str,
        user_id: Optional[str] = None,
    ) -> None:
        if path.startswith("/ws/"):
            return
        self.total_requests += 1
        self.status_counts[str(status_code)] += 1
        self.latencies_ms.append(duration_ms)

        bucket = self._get_or_create_bucket()
        bucket["requests"] += 1
        bucket["_lat_sum"] += duration_ms
        bucket["_lat_count"] += 1
        bucket["avg_latency_ms"] = round(bucket["_lat_sum"] / max(bucket["_lat_count"], 1), 1)

        module = infer_module_from_path(path)
        mod = self._ensure_module(module)
        mod["requests"] += 1
        if method.upper() in ("POST", "PUT", "PATCH", "DELETE"):
            mod["writes"] += 1
        else:
            mod["reads"] += 1

        route_key = f"{method.upper()} {self._normalize_route(path)}"
        rm = self.route_metrics.setdefault(route_key, {
            "count": 0,
            "errors": 0,
            "total_ms": 0.0,
            "max_ms": 0.0,
            "last_status": status_code,
        })
        rm["count"] += 1
        rm["total_ms"] += duration_ms
        rm["max_ms"] = max(rm["max_ms"], duration_ms)
        rm["last_status"] = status_code

        if duration_ms > 1500:
            self.slow_requests_count += 1

        if 400 <= status_code < 500:
            self.total_errors_4xx += 1
            if status_code == 401:
                self.auth_metrics["unauthorized_401"] += 1
            elif status_code == 403:
                self.auth_metrics["forbidden_403"] += 1
            elif status_code == 429:
                self.auth_metrics["rate_limited_429"] += 1
        elif status_code >= 500:
            self.total_errors_5xx += 1
            rm["errors"] += 1
            mod["errors"] += 1
            bucket["errors"] += 1
            self.record_error(
                source="backend",
                category="api",
                module=module,
                severity="high",
                message=f"HTTP {status_code} on {route_key}",
                request_id=request_id,
                user_id=user_id,
                metadata={"method": method, "path": self._normalize_route(path), "status_code": status_code, "duration_ms": round(duration_ms, 2)},
            )

    @staticmethod
    def _normalize_route(path: str) -> str:
        p = _UUID_RE.sub(":id", path or "/")
        p = _OBJECT_ID_RE.sub(":id", p)
        return re.sub(r"/\d+(?=/|$)", "/:id", p)

    def record_auth_event(self, event_name: str, user_id: Optional[str] = None, detail: str = "") -> None:
        if event_name in self.auth_metrics:
            self.auth_metrics[event_name] += 1
        if event_name in ("register_blocked", "session_expired", "otp_failed"):
            self.events.append({
                "id": f"evt-{uuid.uuid4().hex[:10]}",
                "timestamp": utc_now_iso(),
                "source": "backend",
                "category": "auth",
                "module": "auth",
                "severity": "medium" if event_name == "register_blocked" else "low",
                "message": scrub_text(f"{event_name}: {detail}".strip(": ")),
                "user_ref": hash_user_ref(user_id),
            })

    def record_cors_rejection(self, origin: str, path: str, method: str) -> None:
        self.cors_failures += 1
        self.record_error(
            source="backend",
            category="cors",
            module=infer_module_from_path(path),
            severity="high",
            message=f"CORS origin rejected for {method} {self._normalize_route(path)}",
            metadata={"origin": scrub_text(origin, 200), "method": method, "path": self._normalize_route(path)},
        )

    def record_validation_error(self, path: str, method: str, request_id: str, error_fields: List[str]) -> None:
        self.validation_errors += 1
        module = infer_module_from_path(path)
        self.events.append({
            "id": f"evt-{uuid.uuid4().hex[:10]}",
            "timestamp": utc_now_iso(),
            "source": "backend",
            "category": "validation",
            "module": module,
            "severity": "low",
            "message": f"Validation error on {method} {self._normalize_route(path)}",
            "request_id": request_id,
            "metadata": {"fields": error_fields[:15]},
        })

    def record_ws_event(
        self,
        event: str,
        active_connections: Optional[int] = None,
        authenticated_connections: Optional[int] = None,
        rtt_ms: Optional[float] = None,
        detail: str = "",
    ) -> None:
        if active_connections is not None:
            self.ws_metrics["active_connections"] = active_connections
        if authenticated_connections is not None:
            self.ws_metrics["authenticated_connections"] = authenticated_connections
        if event in (
            "total_connects", "total_disconnects", "auth_rejections",
            "origin_rejections", "messages_sent", "messages_received",
            "pings_received", "client_reconnects", "errors",
        ):
            self.ws_metrics[event] = int(self.ws_metrics.get(event, 0)) + 1
        if rtt_ms is not None and rtt_ms >= 0:
            self._ws_rtts.append(rtt_ms)
            self.ws_metrics["avg_heartbeat_rtt_ms"] = round(sum(self._ws_rtts) / len(self._ws_rtts), 2)
        self.ws_metrics["last_event_at"] = utc_now_iso()
        if event in ("errors", "auth_rejections", "origin_rejections") and detail:
            self.record_error(
                source="backend",
                category="websocket",
                module="websocket",
                severity="medium",
                message=f"WebSocket {event}: {detail}",
            )

    def record_db_ping(self, healthy: bool, latency_ms: Optional[float], recovered: bool = False, error: str = "") -> None:
        was_offline = self.db_metrics["status"] == "degraded"
        self.db_metrics["status"] = "healthy" if healthy else "degraded"
        self.db_metrics["last_ping_ms"] = round(latency_ms, 2) if latency_ms is not None else None
        self.db_metrics["last_ping_at"] = utc_now_iso()
        if recovered or (was_offline and healthy):
            self.db_metrics["last_recovery_at"] = utc_now_iso()
            self.events.append({
                "id": f"evt-{uuid.uuid4().hex[:10]}",
                "timestamp": utc_now_iso(),
                "source": "backend",
                "category": "database",
                "module": "database",
                "severity": "low",
                "message": "MongoDB connectivity recovered automatically via health probe",
                "metadata": {"latency_ms": self.db_metrics["last_ping_ms"]},
            })
        elif not healthy:
            self.db_metrics["offline_events"] += 1
            if error:
                self.record_error(
                    source="backend",
                    category="database",
                    module="database",
                    severity="critical",
                    message=f"MongoDB ping failed: {error}",
                )

    def record_db_query(self, ok: bool, operation: str = "", error: str = "") -> None:
        self.db_metrics["query_count"] += 1
        if not ok:
            self.db_metrics["query_failures"] += 1
            self.record_error(
                source="backend",
                category="database",
                module="database",
                severity="high",
                message=f"Database query failure ({operation}): {error}",
            )

    def record_ai_call(
        self,
        provider: str,
        model: str,
        ok: bool,
        latency_ms: float,
        fallback_used: bool = False,
        malformed_response: bool = False,
        error: str = "",
        module: str = "ai_chat",
    ) -> None:
        key = f"{provider}:{model}"
        entry = self.ai_metrics.setdefault(key, {
            "provider": provider,
            "model": model,
            "calls": 0,
            "errors": 0,
            "fallbacks": 0,
            "malformed_responses": 0,
            "total_latency_ms": 0.0,
            "avg_latency_ms": 0.0,
            "last_error": None,
            "last_called_at": None,
        })
        entry["calls"] += 1
        entry["total_latency_ms"] += max(0.0, latency_ms)
        entry["avg_latency_ms"] = round(entry["total_latency_ms"] / entry["calls"], 2)
        entry["last_called_at"] = utc_now_iso()
        if fallback_used:
            entry["fallbacks"] += 1
        if malformed_response:
            entry["malformed_responses"] += 1
        if not ok:
            entry["errors"] += 1
            entry["last_error"] = scrub_text(error, 240)
            bucket = self._get_or_create_bucket()
            bucket["ai_errors"] += 1
            self.record_error(
                source="backend",
                category="ai",
                module=module,
                severity="high" if malformed_response else "medium",
                message=f"AI call failure [{key}]: {error or 'malformed response'}",
                metadata={"provider": provider, "model": model, "latency_ms": round(latency_ms, 2), "malformed": malformed_response},
            )

    def record_frontend_perf(self, route: str, metrics: Dict[str, Any]) -> None:
        self.frontend_perf.append({
            "timestamp": utc_now_iso(),
            "route": scrub_text(route, 120),
            "ttfb_ms": _safe_ms(metrics.get("ttfb_ms")),
            "dom_ready_ms": _safe_ms(metrics.get("dom_ready_ms")),
            "load_ms": _safe_ms(metrics.get("load_ms")),
            "fcp_ms": _safe_ms(metrics.get("fcp_ms")),
        })

    def record_error(
        self,
        source: str,
        category: str,
        module: str,
        severity: str,
        message: str,
        stack: str = "",
        request_id: Optional[str] = None,
        user_id: Optional[str] = None,
        metadata: Optional[Dict[str, Any]] = None,
        route: Optional[str] = None,
    ) -> Dict[str, Any]:
        safe_msg = scrub_text(message, 1000)
        safe_stack = scrub_text(stack, 4000)
        safe_meta = scrub_data(metadata or {})
        user_ref = hash_user_ref(user_id)
        sev = severity if severity in ("critical", "high", "medium", "low") else "medium"
        top_frame = (safe_stack.splitlines()[0] if safe_stack else "").strip()
        fp = compute_fingerprint(source, category, module, safe_msg, top_frame)
        now = utc_now_iso()

        if source == "frontend":
            self.frontend_error_count += 1
            bucket = self._get_or_create_bucket()
            bucket["frontend_errors"] += 1
            if category in ("network", "cors"):
                self.browser_network_failures += 1

        event = {
            "id": f"evt-{uuid.uuid4().hex[:10]}",
            "timestamp": now,
            "fingerprint": fp,
            "source": source,
            "category": category,
            "module": module,
            "severity": sev,
            "message": safe_msg,
            "stack": safe_stack,
            "route": scrub_text(route or "", 160),
            "request_id": request_id,
            "user_ref": user_ref,
            "metadata": safe_meta,
        }
        self.events.append(event)

        is_new_or_reopened = False
        if fp in self.incidents:
            inc = self.incidents[fp]
            inc["count"] += 1
            inc["last_seen"] = now
            inc["last_message"] = safe_msg
            if safe_stack and not inc.get("stack"):
                inc["stack"] = safe_stack
            if sev == "critical" or (sev == "high" and inc["severity"] in ("low", "medium")):
                inc["severity"] = sev
            if request_id and request_id not in inc["sample_request_ids"]:
                inc["sample_request_ids"] = (inc["sample_request_ids"] + [request_id])[-10:]
            if user_ref and user_ref not in inc["_user_refs"] and len(inc["_user_refs"]) < 500:
                inc["_user_refs"].append(user_ref)
                inc["affected_user_count"] = len(inc["_user_refs"])
            if module not in inc["affected_modules"]:
                inc["affected_modules"].append(module)
            if inc["status"] == "resolved":
                inc["status"] = "recurring"
                is_new_or_reopened = True
        else:
            # Bound incident dictionary size by evicting oldest resolved incident
            if len(self.incidents) >= MAX_INCIDENTS:
                resolved_keys = [k for k, v in self.incidents.items() if v["status"] == "resolved"]
                if resolved_keys:
                    self.incidents.pop(resolved_keys[0], None)
                else:
                    oldest_key = min(self.incidents.keys(), key=lambda k: self.incidents[k]["last_seen"])
                    self.incidents.pop(oldest_key, None)
            inc = {
                "id": f"inc-{fp}",
                "fingerprint": fp,
                "source": source,
                "category": category,
                "module": module,
                "affected_modules": [module],
                "severity": sev,
                "status": "new",
                "investigation_status": "pending",
                "title": safe_msg[:140],
                "last_message": safe_msg,
                "stack": safe_stack,
                "route": scrub_text(route or "", 160),
                "count": 1,
                "first_seen": now,
                "last_seen": now,
                "sample_request_ids": [request_id] if request_id else [],
                "_user_refs": [user_ref] if user_ref else [],
                "affected_user_count": 1 if user_ref else 0,
                "metadata": safe_meta,
                "root_cause": None,
                "proposed_fix": None,
                "latest_report_id": None,
            }
            self.incidents[fp] = inc
            is_new_or_reopened = True

        # Optional persistence & async hooks if an event loop is running
        self._schedule_bg(self._persist_event_and_incident(event, self._public_incident(inc)))
        if is_new_or_reopened and sev in ("critical", "high"):
            self._maybe_dispatch_alert(inc)
        if is_new_or_reopened and self._on_new_incident_hook and sev in ("critical", "high"):
            try:
                hook_res = self._on_new_incident_hook(self._public_incident(inc))
                if asyncio.iscoroutine(hook_res):
                    self._schedule_bg(hook_res)
            except Exception as exc:
                logger.warning("Incident hook error: %s", exc)

        # Optional Sentry / OTLP forwarding hook
        if os.getenv("SENTRY_DSN") or os.getenv("OTEL_EXPORTER_OTLP_ENDPOINT"):
            self._schedule_bg(self._forward_external_telemetry(event))

        return self._public_incident(inc)

    def _schedule_bg(self, coro: Any) -> None:
        try:
            loop = asyncio.get_running_loop()
            task = loop.create_task(coro)
            task.add_done_callback(lambda t: t.exception() if not t.cancelled() and t.exception() else None)
        except RuntimeError:
            # No running event loop (e.g. synchronous test context); close coroutine cleanly
            if hasattr(coro, "close"):
                coro.close()

    async def _persist_event_and_incident(self, event: Dict[str, Any], incident: Dict[str, Any]) -> None:
        try:
            import database as _db_mod
            if not _db_mod.is_mongo_online:
                return
            await _db_mod.db.get_collection("monitoring_events").insert_one(dict(event))
            await _db_mod.db.get_collection("monitoring_incidents").update_one(
                {"id": incident["id"]},
                {"$set": dict(incident)},
                upsert=True,
            )
        except Exception as exc:
            logger.debug("Monitoring Mongo persistence skipped: %s", exc)

    async def _forward_external_telemetry(self, event: Dict[str, Any]) -> None:
        otlp_url = os.getenv("OTEL_EXPORTER_OTLP_ENDPOINT", "").strip()
        if not otlp_url:
            return
        try:
            async with httpx.AsyncClient(timeout=3.0) as client:
                await client.post(
                    otlp_url,
                    json={
                        "service": "agrosmart-ai-backend",
                        "timestamp": event["timestamp"],
                        "severity": event["severity"],
                        "category": event["category"],
                        "module": event["module"],
                        "message": event["message"],
                        "request_id": event.get("request_id"),
                    },
                )
        except Exception as exc:
            logger.debug("OTLP forward skipped: %s", exc)

    def _maybe_dispatch_alert(self, inc: Dict[str, Any]) -> None:
        fp = inc["fingerprint"]
        now_mono = time.monotonic()
        last = self._last_alert_by_fp.get(fp, 0.0)
        if now_mono - last < ALERT_COOLDOWN_SECONDS:
            return
        self._last_alert_by_fp[fp] = now_mono

        alert_record = {
            "id": f"alt-{uuid.uuid4().hex[:10]}",
            "timestamp": utc_now_iso(),
            "incident_id": inc["id"],
            "severity": inc["severity"],
            "module": inc["module"],
            "title": inc["title"],
            "root_cause": inc.get("root_cause") or "Investigation pending",
            "proposed_fix": inc.get("proposed_fix") or "Pending AI debugging report",
            "channels": ["dashboard"],
        }
        self.alerts_sent.append(alert_record)
        logger.warning(
            "ALERT [%s] [%s] %s (incident=%s)",
            inc["severity"].upper(),
            inc["module"],
            inc["title"],
            inc["id"],
        )

        webhook_url = os.getenv("ALERT_WEBHOOK_URL", "").strip()
        if webhook_url:
            alert_record["channels"].append("webhook")
            self._schedule_bg(self._send_webhook_alert(webhook_url, alert_record))

        alert_email = os.getenv("ALERT_EMAIL", "").strip()
        if alert_email and (os.getenv("BREVO_API_KEY") or os.getenv("SMTP_PASSWORD")):
            alert_record["channels"].append("email")
            self._schedule_bg(self._send_email_alert(alert_email, alert_record))

    async def _send_webhook_alert(self, url: str, alert: Dict[str, Any]) -> None:
        try:
            async with httpx.AsyncClient(timeout=4.0) as client:
                await client.post(url, json={"service": "AgroSmart AI", "alert": alert})
        except Exception as exc:
            logger.warning("Alert webhook delivery failed: %s", exc)

    async def _send_email_alert(self, recipient: str, alert: Dict[str, Any]) -> None:
        try:
            import html as html_mod
            from email_service import send_raw_email  # Optional helper if available
            subject = f"[AgroSmart {alert['severity'].upper()}] {alert['module']}: {alert['title'][:70]}"
            body = (
                f"<h3>AgroSmart AI Monitoring Alert</h3>"
                f"<p><strong>Severity:</strong> {html_mod.escape(alert['severity'])}</p>"
                f"<p><strong>Module:</strong> {html_mod.escape(alert['module'])}</p>"
                f"<p><strong>Summary:</strong> {html_mod.escape(alert['title'])}</p>"
                f"<p><strong>Root Cause:</strong> {html_mod.escape(alert['root_cause'])}</p>"
                f"<p><strong>Proposed Fix:</strong> {html_mod.escape(alert['proposed_fix'])}</p>"
                f"<p><strong>Incident ID:</strong> {html_mod.escape(alert['incident_id'])}</p>"
            )
            await send_raw_email(recipient, subject, body)
        except Exception as exc:
            logger.debug("Email alert dispatch skipped: %s", exc)

    def record_deployment(self, version: str, environment: str, status: str, notes: str = "") -> Dict[str, Any]:
        dep = {
            "id": f"dep-{uuid.uuid4().hex[:8]}",
            "version": scrub_text(version, 64),
            "environment": scrub_text(environment, 32),
            "status": status,
            "notes": scrub_text(notes, 300),
            "timestamp": utc_now_iso(),
            "python_version": platform.python_version(),
        }
        self.deployments.append(dep)
        return dep

    def record_test_run(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        run = {
            "id": f"test-{uuid.uuid4().hex[:10]}",
            "suite": scrub_text(str(payload.get("suite", "automated")), 80),
            "runner": scrub_text(str(payload.get("runner", "pytest")), 40),
            "environment": scrub_text(str(payload.get("environment", "test")), 32),
            "passed": max(0, int(payload.get("passed", 0))),
            "failed": max(0, int(payload.get("failed", 0))),
            "skipped": max(0, int(payload.get("skipped", 0))),
            "duration_ms": _safe_ms(payload.get("duration_ms")) or 0.0,
            "timestamp": payload.get("timestamp") or utc_now_iso(),
            "checks": scrub_data(payload.get("checks", []))[:100],
            "summary": scrub_text(str(payload.get("summary", "")), 300),
        }
        self.test_runs.append(run)
        return run

    def record_healing_report(self, report: Dict[str, Any]) -> Dict[str, Any]:
        self.healing_reports.appendleft(report)
        inc_id = report.get("incident_id", "")
        fp = inc_id.replace("inc-", "", 1) if inc_id.startswith("inc-") else inc_id
        if fp in self.incidents:
            inc = self.incidents[fp]
            inc["latest_report_id"] = report.get("id")
            inc["investigation_status"] = report.get("status", "proposed")
            inc["root_cause"] = report.get("root_cause")
            inc["proposed_fix"] = report.get("proposed_fix")
            if inc["status"] in ("new", "recurring"):
                inc["status"] = "pr_proposed" if report.get("branch_name") else "investigating"
        return report

    def update_incident_status(self, incident_id: str, new_status: str, notes: str = "") -> Optional[Dict[str, Any]]:
        allowed = {"new", "investigating", "pr_proposed", "acknowledged", "resolved", "recurring"}
        if new_status not in allowed:
            raise ValueError(f"Invalid incident status '{new_status}'")
        fp = incident_id.replace("inc-", "", 1) if incident_id.startswith("inc-") else incident_id
        inc = self.incidents.get(fp)
        if not inc:
            return None
        inc["status"] = new_status
        inc["updated_at"] = utc_now_iso()
        if notes:
            inc["resolution_notes"] = scrub_text(notes, 400)
        return self._public_incident(inc)

    def get_incident(self, incident_id: str) -> Optional[Dict[str, Any]]:
        fp = incident_id.replace("inc-", "", 1) if incident_id.startswith("inc-") else incident_id
        inc = self.incidents.get(fp)
        return self._public_incident(inc) if inc else None

    @staticmethod
    def _public_incident(inc: Dict[str, Any]) -> Dict[str, Any]:
        return {k: v for k, v in inc.items() if not k.startswith("_")}

    def list_incidents(
        self,
        status: Optional[str] = None,
        severity: Optional[str] = None,
        source: Optional[str] = None,
        module: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        items = [self._public_incident(i) for i in self.incidents.values()]
        if status:
            items = [i for i in items if i["status"] == status]
        if severity:
            items = [i for i in items if i["severity"] == severity]
        if source:
            items = [i for i in items if i["source"] == source]
        if module:
            items = [i for i in items if module in i.get("affected_modules", [])]
        items.sort(key=lambda x: x["last_seen"], reverse=True)
        return items

    def get_overview(self, cache_stats: Optional[Dict[str, Any]] = None, groq_configured: bool = False) -> Dict[str, Any]:
        lats = list(self.latencies_ms)
        incidents_all = self.list_incidents()
        unresolved = [i for i in incidents_all if i["status"] != "resolved"]
        critical_open = [i for i in unresolved if i["severity"] == "critical"]
        recurring = [i for i in incidents_all if i["status"] == "recurring"]

        db_status = self.db_metrics["status"]
        error_rate = round((self.total_errors_5xx / max(self.total_requests, 1)) * 100.0, 2)
        if critical_open or (db_status == "degraded" and os.getenv("ENVIRONMENT") == "production"):
            overall_status = "critical"
        elif db_status == "degraded" or error_rate >= 5.0 or any(i["severity"] == "high" for i in unresolved):
            overall_status = "degraded"
        else:
            overall_status = "healthy"

        total_ai_calls = sum(v["calls"] for v in self.ai_metrics.values())
        total_ai_errors = sum(v["errors"] for v in self.ai_metrics.values())
        ai_success_rate = round(((total_ai_calls - total_ai_errors) / total_ai_calls) * 100.0, 2) if total_ai_calls else 100.0

        test_runs = list(self.test_runs)
        latest_test = test_runs[-1] if test_runs else None
        total_passed = sum(t["passed"] for t in test_runs[-5:])
        total_failed = sum(t["failed"] for t in test_runs[-5:])

        rss_mb = None
        try:
            import resource
            rss_mb = round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024.0, 1)
        except Exception:
            rss_mb = None

        timeline = [
            {k: v for k, v in b.items() if not k.startswith("_")}
            for b in self.timeline_buckets
        ]

        return {
            "timestamp": utc_now_iso(),
            "overall_status": overall_status,
            "uptime_seconds": round(time.monotonic() - self.started_monotonic, 1),
            "runtime": {
                "started_at": self.started_at,
                "python_version": platform.python_version(),
                "platform": sys.platform,
                "memory_mb": rss_mb,
                "environment": os.getenv("ENVIRONMENT", "development"),
                "sentry_configured": bool(os.getenv("SENTRY_DSN")),
                "otlp_configured": bool(os.getenv("OTEL_EXPORTER_OTLP_ENDPOINT")),
            },
            "summary": {
                "total_requests": self.total_requests,
                "errors_4xx": self.total_errors_4xx,
                "errors_5xx": self.total_errors_5xx,
                "error_rate_pct": error_rate,
                "slow_requests": self.slow_requests_count,
                "frontend_errors": self.frontend_error_count,
                "browser_network_failures": self.browser_network_failures,
                "cors_failures": self.cors_failures,
                "validation_errors": self.validation_errors,
                "latency_p50_ms": _percentile(lats, 50),
                "latency_p95_ms": _percentile(lats, 95),
                "latency_p99_ms": _percentile(lats, 99),
                "open_incidents": len(unresolved),
                "critical_open": len(critical_open),
                "recurring_incidents": len(recurring),
                "resolved_incidents": len([i for i in incidents_all if i["status"] == "resolved"]),
                "ai_success_rate_pct": ai_success_rate,
                "ai_total_calls": total_ai_calls,
                "recent_tests_passed": total_passed,
                "recent_tests_failed": total_failed,
            },
            "components": {
                "database": self.db_metrics,
                "websocket": self.ws_metrics,
                "cache": cache_stats or {},
                "ai": {
                    "groq_configured": groq_configured,
                    "models": list(self.ai_metrics.values()),
                },
            },
            "auth": self.auth_metrics,
            "modules": [
                {"module": k, **v}
                for k, v in sorted(self.module_stats.items())
            ],
            "top_routes": sorted(
                [
                    {
                        "route": k,
                        "count": v["count"],
                        "errors": v["errors"],
                        "avg_ms": round(v["total_ms"] / max(v["count"], 1), 2),
                        "max_ms": round(v["max_ms"], 2),
                        "last_status": v["last_status"],
                    }
                    for k, v in self.route_metrics.items()
                ],
                key=lambda x: x["count"],
                reverse=True,
            )[:25],
            "status_codes": dict(self.status_counts),
            "timeline": timeline,
            "frontend_perf": list(self.frontend_perf)[-20:],
            "incidents": incidents_all[:50],
            "recent_events": list(self.events)[-50:][::-1],
            "alerts": list(self.alerts_sent)[-25:][::-1],
            "deployments": list(self.deployments)[::-1],
            "test_runs": list(self.test_runs)[::-1],
            "latest_test_run": latest_test,
            "healing_reports": list(self.healing_reports)[:30],
        }

    def to_prometheus_text(self) -> str:
        lats = list(self.latencies_ms)
        lines = [
            "# HELP agrosmart_http_requests_total Total HTTP requests handled",
            "# TYPE agrosmart_http_requests_total counter",
            f"agrosmart_http_requests_total {self.total_requests}",
            "# HELP agrosmart_http_errors_5xx_total Total HTTP 5xx errors",
            "# TYPE agrosmart_http_errors_5xx_total counter",
            f"agrosmart_http_errors_5xx_total {self.total_errors_5xx}",
            "# HELP agrosmart_http_errors_4xx_total Total HTTP 4xx errors",
            "# TYPE agrosmart_http_errors_4xx_total counter",
            f"agrosmart_http_errors_4xx_total {self.total_errors_4xx}",
            "# HELP agrosmart_frontend_errors_total Total frontend error reports",
            "# TYPE agrosmart_frontend_errors_total counter",
            f"agrosmart_frontend_errors_total {self.frontend_error_count}",
            "# HELP agrosmart_cors_failures_total Total CORS rejection events",
            "# TYPE agrosmart_cors_failures_total counter",
            f"agrosmart_cors_failures_total {self.cors_failures}",
            "# HELP agrosmart_ws_active_connections Active WebSocket connections",
            "# TYPE agrosmart_ws_active_connections gauge",
            f"agrosmart_ws_active_connections {self.ws_metrics['active_connections']}",
            "# HELP agrosmart_db_healthy MongoDB health status (1=healthy, 0=degraded)",
            "# TYPE agrosmart_db_healthy gauge",
            f"agrosmart_db_healthy {1 if self.db_metrics['status'] == 'healthy' else 0}",
            "# HELP agrosmart_http_latency_p95_ms Request latency p95 in ms",
            "# TYPE agrosmart_http_latency_p95_ms gauge",
            f"agrosmart_http_latency_p95_ms {_percentile(lats, 95)}",
            "# HELP agrosmart_open_incidents Currently unresolved incidents",
            "# TYPE agrosmart_open_incidents gauge",
            f"agrosmart_open_incidents {len([i for i in self.incidents.values() if i['status'] != 'resolved'])}",
        ]
        for code, count in sorted(self.status_counts.items()):
            lines.append(f'agrosmart_http_responses_by_status_total{{code="{code}"}} {count}')
        return "\n".join(lines) + "\n"

    def reset_for_tests(self) -> None:
        """Reset transient counters (used only in isolated pytest suites)."""
        self.events.clear()
        self.incidents.clear()
        self.alerts_sent.clear()
        self._last_alert_by_fp.clear()
        self.frontend_perf.clear()
        self.frontend_error_count = 0
        self.browser_network_failures = 0
        self.cors_failures = 0
        self.validation_errors = 0
        self.total_requests = 0
        self.total_errors_4xx = 0
        self.total_errors_5xx = 0
        self.slow_requests_count = 0
        self.status_counts.clear()
        self.route_metrics.clear()
        self.latencies_ms.clear()
        self.timeline_buckets.clear()
        self.module_stats.clear()
        self.ai_metrics.clear()
        self.test_runs.clear()
        self.healing_reports.clear()


def _safe_ms(val: Any) -> Optional[float]:
    if val is None:
        return None
    try:
        num = float(val)
        if num < 0 or num != num or num == float("inf"):
            return None
        return round(num, 2)
    except (ValueError, TypeError):
        return None


monitoring_service = MonitoringService()
