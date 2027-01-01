# AgroSmart AI — Technical, Security, Reliability & UI/UX Audit Report

**Audit Date:** 2027-01-01  
**Branch:** `agrosmart_monitoring_system`  
**Scope:** Full repository inspection across React/Vite frontend (`src/`), FastAPI backend (`crop_guidance_ai/`), MongoDB/Redis integrations, WebSockets, AI/Voice services, Supabase SQL migrations & edge functions (`supabase/`), deployment configs (`render.yaml`, `vercel.json`, `.github/workflows/ci.yml`), and baseline test/build/lint runs.

> No obfuscated credentials were decoded or printed. Secrets detected in source are referenced by file and line number only and flagged for immediate rotation.

---

## 1. Baseline Tooling & Verification State

| Check | Result | Notes |
| --- | --- | --- |
| `python -m pytest crop_guidance_ai/tests -v` | 32 passed, 5 warnings (31.83s) | Pydantic v2 `class Config` deprecation (`api_routes.py:557`) and FastAPI `@app.on_event` deprecations (`main.py:146,189`). Some tests hit live network APIs (weather, `edge-tts`). |
| `npm test` (`vitest run`) | 8 files, 39 passed (3.20s) | React Router v7 future-flag warnings in `role_guard.test.tsx`. |
| `npx tsc --noEmit` | 0 errors | Clean baseline TypeScript check. |
| `npm run build` | Passed (6.16s) | Warning: main chunk `index-*.js` is **814.49 kB** (254.06 kB gzip), exceeding 500 kB Rollup threshold. |
| `npm run lint` | **432 problems (390 errors, 42 warnings)** | Dominated by `@typescript-eslint/no-explicit-any` and `require()` in `tailwind.config.ts:91`. Not enforced in CI. |
| `npm audit` (via `npm ci`) | **24 vulnerabilities** | 14 moderate, 6 high, 4 critical (requires separate dependency upgrade review). |

---

## 2. Critical & High-Severity Security Findings

| ID | Severity | Area | Evidence | Impact | Planned Action |
| --- | --- | --- | --- | --- | --- |
| SEC-01 | Critical | Hardcoded obfuscated credentials | `crop_guidance_ai/email_service.py:24-31,86-88` | XOR-encoded Brevo API & SMTP fallback credentials embedded in repo. | Remove hardcoded fallbacks; load strictly from env vars. **User action required: rotate Brevo API & SMTP keys.** |
| SEC-02 | Critical | Hardcoded fallback JWT secret | `crop_guidance_ai/auth.py:11-14` | Falls back to `"supersecret_jwt_key_123_development_only"` when `JWT_SECRET` is unset, enabling token forgery. | Fail closed in production (`ENVIRONMENT=production` / `RENDER=true`); generate ephemeral secret in dev/test only with explicit warning. |
| SEC-03 | Critical | Self-assigned `admin` role & optional OTP on register | `crop_guidance_ai/api_routes.py:533-538,924-947,980` | `RegisterRequest.role` is unvalidated `str`, allowing anyone to register as `admin` and access `/api/admin/*`. | Allowlist `role` to `"farmer" \| "consumer"` only; reject `"admin"` with HTTP 400. Document OTP requirement policy. |
| SEC-04 | Critical | Mass assignment on profile updates | `crop_guidance_ai/api_routes.py:557-587,1042-1065,1982-1988` | `ProfileUpdateRequest` uses `extra = "allow"` and writes arbitrary keys (incl. `role`, `password`, `is_email_verified`). `PUT /api/profiles` only checks owner when `?id=` is passed. | Switch to `ConfigDict(extra="forbid")` + field allowlist; always enforce ownership on `PUT /api/profiles` and strip protected fields. |
| SEC-05 | Critical | Missing auth & IDOR on REST & `/auth/me` | `crop_guidance_ai/api_routes.py:1013-1023,1211-1244,1671-2331`; `spray_routes.py:205-531`; `edge_routes.py:873-884` | `GET /api/auth/me?user_id=...` bypasses auth. Generic CRUD allows unauthenticated read/write/delete across private tables. `get_public_farmer_profiles` leaks email/phone/address/lat/lon. Drone bookings lack auth on `POST`/`PUT` and scope checks for unauth/`consumer`. `run-proactive-monitoring` lacks admin guard. | Require auth & owner checks across private reads/writes, spray bookings, and admin endpoints; sanitize public farmer RPC projection. |
| SEC-06 | High | Unauthenticated email relay & hardcoded fallback email | `crop_guidance_ai/edge_routes.py:490-615`; `api_routes.py:633,730,755,804,879`; `spray_routes.py:81`; `src/pages/consumer/BulkOrders.tsx:369` | Unauthenticated callers can send arbitrary weather alert emails. Missing user emails fall back to hardcoded personal/institutional email `239x1a3253@gprec.ac.in`. | Require auth on email/defense-scan triggers; remove hardcoded email fallbacks; require env `DEFAULT_ALERT_EMAIL` only when intended. |
| SEC-07 | High | Unwired rate limiter | `crop_guidance_ai/api_routes.py:65-88` | `rate_limiter` is instantiated and never called. OTP verification, login, email, weather, and AI endpoints are unthrottled. | Wire `rate_limiter` across auth, OTP, email, AI/voice, weather, and telemetry ingest endpoints. |
| SEC-08 | High | Unauthenticated WebSocket broadcast leak | `crop_guidance_ai/api_routes.py:104-139,1951,2162-2239` | `/ws/db-events` has no JWT auth, no origin check, no connection cap, no heartbeat timeout, and broadcasts full private docs (`orders`, `profiles`, `notifications`, `drone_bookings`) to every connected client. | Add origin validation, connection cap, heartbeat timeout, JWT auth (`?token=` or first-frame auth), and owner/role-scoped event delivery. |
| SEC-09 | High | Overly broad credentialed CORS regex | `crop_guidance_ai/main.py:54-57` | `allow_origin_regex=r"https://.*\.vercel\.app"` with `allow_credentials=True` allows any third-party Vercel subdomain. | Restrict to explicit `CORS_ORIGINS` allowlist (env-configurable `CORS_ORIGIN_REGEX` opt-in only) and log/monitor rejected origins. |
| SEC-10 | High | HTML injection in outbound emails | `crop_guidance_ai/email_service.py:388-1394` | `html` imported at L6 but never called; user fields interpolated raw into HTML email f-strings. | Escape all user-controlled template fields with `html.escape()`. |
| SEC-11 | High | Hardcoded demo credentials & consumer demo producer controls | `crop_guidance_ai/api_routes.py:143-214,989-993`; `src/pages/consumer/OrderTracking.tsx:304-358` | 7 demo accounts bypass MongoDB in prod login; consumer tracking view renders producer status-mutation buttons (`Quick Demo Controls`). | Gate demo accounts behind `ENABLE_DEMO_ACCOUNTS` (default `true` only outside prod); hide/gate demo producer controls from consumer tracking view. |
| SEC-12 | High | Prompt injection, cleartext HTTP, unescaped regex | `edge_routes.py:100,303-304,950-953,1340-1622`; `api_routes.py:675`; `main.py:447,489,530-538` | OpenWeather geo fallback uses plain `http://` with raw query interpolation; Mongo `$regex` and pandas `str.contains` unescaped; unbounded base64 payloads; English-only unsafe-action regex. | Use HTTPS + `params={}`; escape Mongo `$regex`; use `regex=False` in pandas; cap base64/text payload sizes; expand destructive-action filter. |
| SEC-13 | High | Supabase latest migrations RLS & schema conflict | `supabase/migrations/20260227164246_bulk_order_system.sql`; `20261229000001_soft_delete_and_archival.sql` | `retention_policies`, `deletion_audit_logs`, `archived_records`, `archive_backups` lack RLS and immutability trigger. `bulk_orders` column mismatch between migrations. | Do not alter applied migrations silently; emit proposed additive SQL migration (`20270101000001_audit_rls_hardening.sql.proposed`) requiring user approval. |
| SEC-14 | High | Missing security headers & unsafe HTML sinks | `vercel.json`; `src/pages/GovtSchemes.tsx:147`; `src/pages/consumer/Traceability.tsx:246-253` | No CSP/HSTS/X-Frame-Options/Referrer-Policy headers in `vercel.json`; unvalidated `official_url` scheme; unsandboxed OSM iframe. | Add security headers to `vercel.json`, validate `https?://` on scheme links, add `sandbox` on iframe. |

---

## 3. Reliability, Backend & Data Integrity Bugs

| ID | Area | Evidence | Defect |
| --- | --- | --- | --- |
| REL-01 | Route shadowing | `main.py:121,610` | `GET /api/test-groq` is mounted after `GET /api/{table}`, so it always hits allowlist 400. |
| REL-02 | Dead code / `NameError` | `main.py:540-595` | `ImageProcessor.process_image` uses `base64` without importing it; `CropAiEngine` fabricates random diagnoses. |
| REL-03 | Readiness probe lie | `main.py:213-215` | `/readyz` unconditionally returns `{"ready": true}` regardless of DB state. |
| REL-04 | MongoDB one-way latch | `database.py:19-28,52` | Once `is_mongo_online` flips to `False`, nothing ever re-pings or restores it until restart. |
| REL-05 | Zero-hit geocode cache | `edge_routes.py:56-122` | Reads `cache_service.get("geocode", ...)` without ever calling `cache_service.set(...)`. |
| REL-06 | AI/TTS missing timeouts & validation | `main.py:129,230-245`; `edge_routes.py:896,1313-1318,1548,1616,1662` | Groq client has no explicit `timeout`; recreated per request in `edge_routes`; `edge-tts` stream has no `asyncio.wait_for`; vision double-prefixes `data:image/jpeg;base64,`; `crop_disease_scan` returns 500 instead of 503 when key missing; unvalidated JSON output. |
| REL-07 | Proactive weather daemon bugs | `edge_routes.py:641,668-669,692,760`; `main.py:185` | Projection omits `lat`/`lon`/`latitude`/`longitude`; lacks soft-delete filter; `float(None)` crash; task never cancelled on shutdown. |
| REL-08 | Order/bulk/purge consistency | `api_routes.py:1520,1606,1789,1910-1948,1990-2034,2121-2136`; `spray_routes.py:170-171,259-261,442-500`; `soft_delete.py:236,355-358,391-426` | `ALLOWED_ORDER_STATUSES` omits `confirmed`/`shipped`; no state transition checks; `run_controlled_purge` does not verify `backup["collection"] == req.table`; `not_deleted_mongo_filter` skips `is_archived` check; swallowed Mongo write errors return HTTP 200; silent default provider rate `500.0`. |
| REL-09 | Redis safety & leak | `cache_service.py:16,50,59,117` | Logs full Redis URL (potential password leak); uses blocking `KEYS`; deprecated `close()`; no circuit breaker/reconnect. |
| REL-10 | Email hygiene | `email_service.py:158-167,691,888-894,1006,1345` | SMTP connection not in context manager; hardcoded `localhost:8080` links; `or` treats `0` price/quantity as falsy. |
| REL-11 | Missing MongoDB indexes | `database.py:82-146` | Missing TTL/indexes on `auth_otps`, `weather_alert_logs`, `orders.consumer_id`, `bulk_orders.consumer_id`, `spray_providers`, etc. |
| REL-12 | Log injection & deprecations | `main.py:64,146,189`; `auth.py:52-55`; `api_routes.py:557` | Unsanitized `X-Request-ID`; `@app.on_event`; `datetime.utcnow()`; Pydantic v2 `class Config`. |
| REL-13 | Missing ML models dir | `main.py:155-167` | `crop_guidance_ai/models/` absent; silently falls back to CSV weighted k-NN (honestly flagged as `dataset_knn`, good). |
| REL-14 | CI & Render config gaps | `.github/workflows/ci.yml`; `render.yaml` | CI only runs `npm run build` + `compileall` (no `pytest`, `vitest`, `tsc`, `eslint`, Playwright, audits). `render.yaml` lacks `healthCheckPath`, `CORS_ORIGINS`, `PYTHON_VERSION` mismatch (3.10 vs 3.11). |

---

## 4. Frontend Reliability & Error-Handling Bugs

| ID | Area | Evidence | Defect |
| --- | --- | --- | --- |
| FE-01 | Fake success / swallowed errors | `src/integrations/supabase/client.ts:289,297,476`; `OrderModal.tsx:62-68,145-147`; `Profile.tsx:189-203,214-238` | `QueryBuilder` returns `[]` with `error: null` on HTTP/network failure; `OrderModal` and `Profile` show `toast.success(...)` inside failure/catch branches; avatar upload is a stub returning a hardcoded Unsplash headshot. |
| FE-02 | Missing Authorization headers | `DroneBooking.tsx:312`, `DroneBookingHistory.tsx:208`, `ProviderBookings.tsx:104`, `Weather.tsx:148`, `OrderModal.tsx:41,78,104,131`, `ConsumerDashboard.tsx:30,47`, `Profile.tsx:171-176` | Requests omit bearer token or send `Bearer null`. |
| FE-03 | RoleGuard & auth hydration gaps | `RoleGuard.tsx:27`; `useAuth.tsx:44,58,77-88,110-113`; `client.ts:327-330,350,373`; `App.tsx:134-135` | `RoleGuard` permits access if `role === null`; optimistic hydration renders before `/auth/me` verification; ignores `403`; duplicated localStorage keys drift out of sync; `onAuthStateChange` unsubscribe is a no-op. |
| FE-04 | WebSocket auth, visibility & filter bugs | `src/integrations/supabase/client.ts:54-60,114,419-430` | No auth token sent; tab hide stops heartbeat without closing socket so resume leaves heartbeat dead; `RealtimeChannel` ignores `filter.filter`. |
| FE-05 | Missing timeouts, `res.ok` checks & empty catches | `src/` (67 `fetch` calls, 8 empty catches, 48 `console.*` logs); `CropScanner.tsx:244-252` | Unbounded fetches without `AbortController`; dead timeout in `CropScanner`; `res.json()` called before `res.ok`/`content-type`. |
| FE-06 | State, ID & resource-leak bugs | `AgriMarket.tsx:117`; `OrderModal.tsx:53,90,139`; `CropScanner.tsx:546`; `OrderTracking.tsx:77,82,193-195`; `Irrigation.tsx:19`; `FarmerOrders.tsx:40`; `MyOrders.tsx:32`; `LiveTrackingMap.tsx:159,215` | Sends `crop_id: item.farmer_id`; closing scanner modal skips `closeCamera()` (webcam stays active); tracking polls forever after delivery; infinite loaders when `!user`; `LiveTrackingMap` progress bar stuck at `30%` for >= 1km and calls `setState` inside updater. |
| FE-07 | Hardcoded fallback/mock data | `Profile.tsx:416-446,550`; `Marketplace.tsx:131-173`; `Traceability.tsx:141-142`; `BulkOrders.tsx:296-297,365-369`; `DroneBooking.tsx:326`; `Weather.tsx:90,135` | `State A/B/C` placeholder dropdowns; `Invalid Date`; fake marketplace listings when empty; `"Organic Fertilizer"`/`"No pesticide"` fallback claims; hardcoded demo IDs/emails. |
| FE-08 | `ErrorBoundary` dev check & no telemetry | `src/components/ErrorBoundary.tsx:29-31,83` | Uses `process.env.NODE_ENV` instead of `import.meta.env.DEV`; logs to console only with zero backend reporting; no `window.onerror`/`unhandledrejection` or React Query error hooks. |

---

## 5. UI/UX & Human-Centered Design Findings

| Category | Count / Examples | Remediation |
| --- | --- | --- |
| Broken Tailwind v3 classes | 16 occurrences (`shadow-2xs`, `shadow-xs`, `rounded-br-xs`, `rounded-bl-xs`, `xs:`, `to-primary-focus`, `bg-dot-pattern`) | Replace with valid Tailwind v3 classes (`shadow-sm`, `rounded-sm`, `sm:`, standard tokens). |
| Brand inconsistency | `"AgroSmart AI"` (`index.html`, `Landing.tsx`) vs `"AgriAssist"` (`AppLayout`, `ConsumerLayout`, `Login`, `Register`, `ConsumerDashboard`) | Standardize brand name to **AgroSmart AI** while preserving Telugu localization. |
| Hue gradients, glows, purple/indigo & sparkles | `.agri-gradient*` text/orbs, `blur-[120px]` blobs (`Landing.tsx`), purple accents (`BulkOrders`, `OrderTracking`, `ProviderBookings`, `DroneBooking`, `Weather`, `RegionalInsights`), `Sparkles` icons | Replace chrome gradients/glows/blobs with neutral surfaces, quiet hairlines, and calibrated forest-green accent; remove decorative sparkles. |
| Emojis used as UI icons | 43 hits across `Weather`, `Irrigation`, `BulkOrders`, `DemandSupply`, `DroneBooking`, `OrderTracking`, `MyOrders`, `ConsumerDashboard`, `Traceability`, `FarmerOrders`, `LiveTrackingMap`, `FloatingVoiceAssistant` | Replace with consistent `lucide-react` line icons (`16px`, stroke `1.5`) or plain status text. |
| Typography & micro-text | Duplicate Google Fonts load (`index.html:11` + `src/index.css:1`); 173 `font-bold`/`extrabold`/`black`; 31 uppercase tracked labels; 83 sub-11px (`text-[8px|9px|10px]`) labels | Single font load; weights 400–600; sentence case labels; `tabular-nums` on figures; minimum `11px` readable type. |
| Copy, hype & unverified claims | Greeting headlines (`Login`, `ConsumerDashboard`); 27 exclamation marks; `"The Future of Agriculture is Here"`, `"AI-powered"`, `"seamlessly"`, `"unlock"`, `"Hyper-Local"`; unverified `50K+`, `98%`, `$12M+` USD claim on INR app; duplicate feature card on `Landing.tsx` | Calm, concrete, agriculture-specific copy in INR context; remove duplicate card and unverified stats. |
| Motion & looping animations | 12 `animate-pulse`/`animate-ping`/`animate-pulse-gentle` on non-live items; 18 `transition-all`; 2 `hover:scale-*` | Keep live dot strictly for genuine live streams; replace `transition-all` with explicit property transitions. |
| Accessibility, nav & error states | Missing `aria-label` on icon toggles (`AppLayout`, `ConsumerLayout`, `Landing`, `UserDropdown`, `NotificationDropdown`, `FloatingVoiceAssistant`); unassociated `<Label>/<Input>` in `Profile`, `OrderModal`, `AgriMarket`; exact-match sidebar active state misses nested routes; missing API error + retry states on several pages | Add `aria-label`, `htmlFor`/`id`, `startsWith` active route matching, touch targets >= 36–44px, and explicit error/empty states. |
| Dead/redundant files | `src/pages/consumer/ConsumerProfile.tsx` (unrouted duplicate), `src/App.css` (unused Vite CSS) | Document and leave unreferenced or remove safely if unused (keep changes minimal). |
