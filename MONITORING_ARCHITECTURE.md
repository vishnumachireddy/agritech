# AgroSmart AI — Continuous Monitoring & Self-Healing Architecture

**Version:** 1.0  
**Last Updated:** 2027-01-01  
**Stack Compatibility:** FastAPI (Python 3.11) · Motor/MongoDB · Redis (optional) · Groq AI · `edge-tts` · React 18 / Vite 5 / TypeScript / Tailwind 3 / Recharts · WebSockets · Python Playwright 1.60 · pytest 8.2 · Vitest 3.2

---

## 1. Design Principles

1. **Zero mandatory paid SaaS dependencies.** Core monitoring, error grouping, tracing, dashboards, synthetic checks, and safe self-healing work fully self-hosted inside the existing FastAPI + React + MongoDB (with bounded in-memory ring-buffer fallback when MongoDB is unavailable).
2. **Optional Sentry & OpenTelemetry exporters.** When `SENTRY_DSN`, `VITE_SENTRY_DSN`, or `OTEL_EXPORTER_OTLP_ENDPOINT` are configured in environment variables, events and W3C trace contexts (`traceparent` / `X-Request-ID`) forward cleanly without changing application code.
3. **Privacy by construction.** All ingested errors, logs, stack traces, API metadata, and user references pass through a centralized PII scrubber (redacting emails, Bearer/JWT tokens, passwords, OTPs, phone numbers, API keys, and Authorization headers). Affected users are counted via salted truncated SHA-256 hashes only.
4. **Evidence-based, human-in-the-loop self-healing.** Low-risk operational recovery actions are allowlisted and automatic. Code patches, schema changes, credential changes, permission updates, and production deployments **always** require human review and approval.

---

## 2. End-to-End Architecture

```mermaid
flowchart LR
    subgraph Browser["Frontend (React 18 + Vite)"]
        ERR["window.onerror / unhandledrejection"]
        EB["React ErrorBoundary + QueryCache"]
        FETCH["Instrumented fetch + Safe GET Retry"]
        WS["Supabase Shim WebSocket Telemetry"]
        PERF["Navigation & Paint Web Vitals"]
        MON_FE["src/lib/monitoring.ts (Batch + PII Scrub)"]
    end

    subgraph Backend["FastAPI Backend (crop_guidance_ai)"]
        MW["Correlation / Trace / Timing Middleware"]
        EXC["HTTP + Validation + Unhandled Handlers"]
        DB_MON["MongoDB Ping Probe & Auto-Recovery"]
        AI_MON["Groq / Whisper / edge-tts Wrapper"]
        WS_HUB["Scoped WS Hub + Heartbeat Tracker"]
        RATE["Redis / In-Memory Rate Limiter"]
        CORE["monitoring.py (Store + Dedupe + Alerts)"]
        ROUTES["monitoring_routes.py (/api/monitoring/*)"]
        AGENT["self_healing_agent.py (Safety Policy + Git Branch)"]
    end

    subgraph Storage["Persistence & Optional Exporters"]
        MONGO["MongoDB (monitoring_* collections)"]
        MEM["Bounded Ring Buffers (Offline Fallback)"]
        ALERT["Webhook / Email Alerts (Cooldown Dedupe)"]
        OTEL["Optional OTLP / Sentry DSN"]
    end

    subgraph QA["Automated Verification"]
        PYTEST["pytest API & Security Suite"]
        PW["Playwright E2E (Desktop + Mobile)"]
        SYNTH["Synthetic Health Checks & CI Cron"]
    end

    subgraph UI["Operator Interface"]
        DASH["/admin/monitoring Dashboard"]
    end

    ERR & EB & FETCH & WS & PERF --> MON_FE
    MON_FE -->|"POST /api/monitoring/ingest/frontend"| ROUTES
    MW & EXC & DB_MON & AI_MON & WS_HUB & RATE --> CORE
    ROUTES --> CORE
    CORE --> MONGO & MEM
    CORE -->|"Critical / Recurring"| ALERT
    CORE -.->|"If env configured"| OTEL
    CORE -->|"New / Escalated Incident"| AGENT
    AGENT -->|"Report + fix/self-heal-* branch (No main push)"| CORE
    PYTEST & PW & SYNTH -->|"POST /api/monitoring/test-runs/ingest"| ROUTES
    DASH -->|"GET/POST /api/monitoring/*"| ROUTES
```

---

## 3. Coverage Across All 10 Monitoring Domains

| # | Domain | Capture Mechanism | Storage & Alerting |
| --- | --- | --- | --- |
| 1 | Frontend JS exceptions & unhandled rejections | `window.error`, `window.unhandledrejection`, `ErrorBoundary`, React Query `QueryCache`/`MutationCache` | `monitoring_events` (`source=frontend`), grouped incident fingerprint, critical alert on spike. |
| 2 | CORS & browser network failures | Backend CORS origin-rejection logger + frontend `fetch` `TypeError`/opaque failure detection | `category=cors` / `category=network`, affected origin & route recorded without credentials. |
| 3 | REST API failures, HTTP status, validation & timeouts | FastAPI middleware + `RequestValidationError` + `HTTPException` + unhandled exception handlers; client `AbortController` timeouts | Request count, error count, status histogram, p50/p95/p99 latency, slow request alerts (>1.5s). |
| 4 | WebSocket connection, heartbeat, reconnect & delivery | Backend `ConnectionManager` lifecycle counters + client visibility/reconnect/pong RTT telemetry | Active connections, auth rejections, reconnects, heartbeat RTT, messages delivered, errors. |
| 5 | Database connectivity, query failures & transactions | `check_mongo_health()` periodic/on-demand ping (auto-recovers `is_mongo_online`), query latency & error hooks | Status (`healthy`/`degraded`), ping latency ms, total failures, last recovery timestamp. |
| 6 | CRUD operations across all modules | API instrumentation by module + synthetic check probes + isolated pytest/Playwright test-run ingestion | Per-module request/error stats & latest automated CRUD pass/fail results. |
| 7 | Auth, authorization & session expiration | Login/register/OTP/401/403/rate-limit events + frontend `agri_session_expired` dispatcher | Counts of failed logins, expired sessions, IDOR/RBAC denials, anonymized user hash only. |
| 8 | AI model/API failures, malformed responses & latency | Instrumented `Groq`, Whisper, Vision, and `edge-tts` wrappers with explicit timeouts & schema validation | Per-provider/model call count, error count, fallback count, malformed JSON count, avg/p95 latency. |
| 9 | Page loading, performance & broken workflows | Navigation Timing API (TTFB, DOM ready, Load), FCP `PerformanceObserver`, route render errors | Stored as `category=performance` events and surfaced in Monitoring Dashboard. |
| 10 | Deployment & runtime failures | Startup/shutdown lifespan hooks, deployment registry (`APP_VERSION` / `RENDER_GIT_COMMIT`), uptime & process memory | Deployment timeline correlated with incidents for regression investigation. |

---

## 4. Incident Grouping & Deduplication

Each error generates a deterministic fingerprint:

```text
fingerprint = sha256(f"{source}|{category}|{module}|{normalized_message}|{top_frame}")[:16]
```

Normalization strips dynamic UUIDs, Mongo ObjectIds, numeric IDs, query tokens, and timestamps so identical recurring defects group into a single incident with:
- `count`, `first_seen`, `last_seen`
- `affected_modules`, `affected_user_count` (derived from unique salted hashes)
- `sample_request_ids` (up to 10 correlation IDs)
- `status`: `new` → `investigating` → `pr_proposed` → `acknowledged` → `resolved` (re-opens to `recurring` if seen again after `resolved`)
- `severity`: `critical` | `high` | `medium` | `low`

---

## 5. Safe Self-Healing Policy Matrix

| Action | Allowed Automatically? | Guardrail |
| --- | --- | --- |
| Retry idempotent `GET`/`HEAD` on transient `502`/`503`/`504`/network drop | Yes | Max 1 retry, jittered backoff; never retries mutating verbs. |
| Reconnect dropped WebSocket | Yes | Exponential backoff + jitter, cap 30s, pauses cleanly when tab hidden. |
| Re-probe MongoDB and restore `is_mongo_online` flag | Yes | Bounded ping timeout (3s), throttled cooldown (15s). |
| Reset circuit breaker / clear stale in-memory cache entry | Yes | Scoped to transient cache/external probe state only. |
| Delete production data | **NO (Hard-Blocked)** | Rejected by `FORBIDDEN_ACTIONS` guard. |
| Modify database schemas | **NO (Hard-Blocked)** | Generates `.sql.proposed` draft only for approval. |
| Change production environment variables | **NO (Hard-Blocked)** | Surfaces required env vars in report. |
| Disable authentication or security controls | **NO (Hard-Blocked)** | Rejected by policy guard. |
| Change user/role permissions | **NO (Hard-Blocked)** | Rejected by policy guard. |
| Push directly to `main` or deploy unreviewed code | **NO (Hard-Blocked)** | Agent creates `fix/self-heal-<id>` branch locally only; PR creation & merge require human approval. |

---

## 6. Security Controls for Monitoring Endpoints

- `POST /api/monitoring/ingest/frontend`: Strictly rate-limited, max payload size capped, validates Pydantic schema, scrubs PII before storage, never reflects arbitrary headers/scripts.
- `GET/PATCH/POST /api/monitoring/*` (overview, incidents, events, deployments, self-healing, synthetic check): Requires authenticated `admin` JWT (`_require_admin`).
- `POST /api/monitoring/test-runs/ingest`: Requires either `admin` JWT or `X-Monitoring-Key` matching `MONITORING_INGEST_KEY` env var (constant-time compare).
- `GET /metrics/prometheus`: Exposes aggregate numeric counters/gauges only (zero PII, zero stack traces, zero secrets).
- `POST /api/monitoring/ingest/frontend` uses a dedicated client-side circuit breaker so monitoring outages can never cause cascading UI errors or infinite request loops.

---

## 7. Environment Variables

| Variable | Side | Purpose |
| --- | --- | --- |
| `ENVIRONMENT` | Backend | `development` / `test` / `production` (enforces fail-closed `JWT_SECRET` in production). |
| `APP_VERSION` / `RENDER_GIT_COMMIT` | Backend | Deployment version recorded in deployment history & incidents. |
| `FRONTEND_URL` | Backend | Base URL for email deep links (replaces hardcoded `localhost:8080`). |
| `CORS_ORIGINS` | Backend | Comma-separated explicit allowed origins. |
| `CORS_ORIGIN_REGEX` | Backend | Optional regex override (disabled by default to prevent arbitrary `*.vercel.app` access). |
| `ENABLE_DEMO_ACCOUNTS` | Backend | Enables demo login fallback outside production (default `true` in dev/test, `false` in prod). |
| `MONITORING_INGEST_KEY` | Backend | Optional shared key for CI/synthetic test-run ingestion. |
| `ALERT_WEBHOOK_URL` | Backend | Optional Slack/Discord/generic JSON webhook for critical alerts. |
| `ALERT_EMAIL` | Backend | Optional recipient email for critical incident notifications (no hardcoded personal email). |
| `SENTRY_DSN` / `OTEL_EXPORTER_OTLP_ENDPOINT` | Backend | Optional external observability forwarding. |
| `VITE_SENTRY_DSN` / `VITE_MONITORING_ENABLED` | Frontend | Optional Sentry DSN hook & runtime toggle (enabled by default). |
| `VITE_ENABLE_DEMO_CONTROLS` | Frontend | Gates demo producer order controls in consumer tracking (default `false`). |
