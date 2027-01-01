# AgroSmart AI — Self-Healing Investigation Log

> Automated investigation reports recorded by `crop_guidance_ai/self_healing_agent.py`. All code patches, branch merges, and production deployments require explicit human approval. The entries below were generated automatically during isolated `pytest` and Playwright E2E test runs (testing unreachable MongoDB fallback, rejected untrusted CORS origins, simulated JS exceptions, and missing `GROQ_API_KEY` 503 handling).


### 2027-01-01T08:30:11.392852+00:00 — `heal-c74ee220e3` (Incident `inc-1c1a53a8058839e3`)
- **Module:** `database` · **Severity:** `critical` · **Engine:** `deterministic_heuristic`
- **Approval Status:** `pending_human_approval` · **Risk:** `medium`
- **Root Cause:** MongoDB connectivity drop, timeout, or query failure triggered degraded fallback mode.
- **Proposed Fix:** Run check_mongo_health() probe to recover connectivity if transient; verify MONGO_URL, Atlas IP allowlist, and TLS certificate configuration if persistent.
- **Affected Files:** `crop_guidance_ai/database.py`, `crop_guidance_ai/soft_delete.py`
- **Safe Auto-Action:** `recover_mongo_probe` → MongoDB still offline: Event loop is closed
- **Branch:** None (Branch creation not requested (approval required before creating patch PR).)
- **Test Plan:** Run /api/monitoring/synthetic-check and database health recovery test.

### 2027-01-01T08:30:13.649352+00:00 — `heal-e25c1c9a19` (Incident `inc-5cec1143c9822eae`)
- **Module:** `health` · **Severity:** `high` · **Engine:** `deterministic_heuristic`
- **Approval Status:** `pending_human_approval` · **Risk:** `medium`
- **Root Cause:** Cross-origin request rejected or missing CORS headers for the calling origin.
- **Proposed Fix:** Verify calling origin against CORS_ORIGINS env configuration in crop_guidance_ai/main.py (avoid wildcard origins with credentials). Confirm preflight OPTIONS returns 200.
- **Affected Files:** None identified
- **Safe Auto-Action:** `none` → Not executed
- **Branch:** None (Branch creation not requested (approval required before creating patch PR).)
- **Test Plan:** Run pytest CORS preflight tests and Playwright browser network checks.

### 2027-01-01T08:30:13.654038+00:00 — `heal-2b9c66c0a4` (Incident `inc-1c1a53a8058839e3`)
- **Module:** `database` · **Severity:** `critical` · **Engine:** `deterministic_heuristic`
- **Approval Status:** `pending_human_approval` · **Risk:** `medium`
- **Root Cause:** MongoDB connectivity drop, timeout, or query failure triggered degraded fallback mode.
- **Proposed Fix:** Run check_mongo_health() probe to recover connectivity if transient; verify MONGO_URL, Atlas IP allowlist, and TLS certificate configuration if persistent.
- **Affected Files:** `crop_guidance_ai/database.py`, `crop_guidance_ai/soft_delete.py`
- **Safe Auto-Action:** `recover_mongo_probe` → MongoDB still offline: Event loop is closed
- **Branch:** None (Branch creation not requested (approval required before creating patch PR).)
- **Test Plan:** Run /api/monitoring/synthetic-check and database health recovery test.

### 2027-01-01T08:30:13.714589+00:00 — `heal-bb5f51d153` (Incident `inc-7427deed8d0ecf3e`)
- **Module:** `general` · **Severity:** `high` · **Engine:** `deterministic_heuristic`
- **Approval Status:** `pending_human_approval` · **Risk:** `medium`
- **Root Cause:** Recurring runtime exception detected in module 'general' (javascript). Manual inspection of affected file(s) recommended.
- **Proposed Fix:** Review stack trace and affected file(s) (unknown) and apply a minimal guarded fix covered by regression tests.
- **Affected Files:** None identified
- **Safe Auto-Action:** `none` → Not executed
- **Branch:** None (Branch creation not requested (approval required before creating patch PR).)
- **Test Plan:** Run targeted pytest/vitest suites and full Playwright smoke test.

### 2027-01-01T08:30:13.745595+00:00 — `heal-cb63646b39` (Incident `inc-58fd660a750bab32`)
- **Module:** `database` · **Severity:** `high` · **Engine:** `deterministic_heuristic`
- **Approval Status:** `pending_human_approval` · **Risk:** `medium`
- **Root Cause:** MongoDB connectivity drop, timeout, or query failure triggered degraded fallback mode.
- **Proposed Fix:** Run check_mongo_health() probe to recover connectivity if transient; verify MONGO_URL, Atlas IP allowlist, and TLS certificate configuration if persistent.
- **Affected Files:** `crop_guidance_ai/database.py`, `crop_guidance_ai/soft_delete.py`
- **Safe Auto-Action:** `recover_mongo_probe` → MongoDB still offline: Event loop is closed
- **Branch:** None (Branch creation not requested (approval required before creating patch PR).)
- **Test Plan:** Run /api/monitoring/synthetic-check and database health recovery test.

### 2027-01-01T08:30:13.746101+00:00 — `heal-b20252e008` (Incident `inc-a8ee412ec32ba985`)
- **Module:** `crop_scanner` · **Severity:** `high` · **Engine:** `deterministic_heuristic`
- **Approval Status:** `pending_human_approval` · **Risk:** `medium`
- **Root Cause:** Recurring runtime exception detected in module 'crop_scanner' (api). Manual inspection of affected file(s) recommended.
- **Proposed Fix:** Review stack trace and affected file(s) (crop_guidance_ai/edge_routes.py, src/pages/CropScanner.tsx) and apply a minimal guarded fix covered by regression tests.
- **Affected Files:** `crop_guidance_ai/edge_routes.py`, `src/pages/CropScanner.tsx`
- **Safe Auto-Action:** `none` → Not executed
- **Branch:** None (Branch creation not requested (approval required before creating patch PR).)
- **Test Plan:** Run targeted pytest/vitest suites and full Playwright smoke test.

### 2027-01-01T08:34:59.467890+00:00 — `heal-25732d2b42` (Incident `inc-1c1a53a8058839e3`)
- **Module:** `database` · **Severity:** `critical` · **Engine:** `deterministic_heuristic`
- **Approval Status:** `pending_human_approval` · **Risk:** `medium`
- **Root Cause:** MongoDB connectivity drop, timeout, or query failure triggered degraded fallback mode.
- **Proposed Fix:** Run check_mongo_health() probe to recover connectivity if transient; verify MONGO_URL, Atlas IP allowlist, and TLS certificate configuration if persistent.
- **Affected Files:** `crop_guidance_ai/database.py`, `crop_guidance_ai/soft_delete.py`
- **Safe Auto-Action:** `recover_mongo_probe` → MongoDB still offline: Event loop is closed
- **Branch:** None (Branch creation not requested (approval required before creating patch PR).)
- **Test Plan:** Run /api/monitoring/synthetic-check and database health recovery test.

### 2027-01-01T08:35:01.658118+00:00 — `heal-eb9b8bf21d` (Incident `inc-1c1a53a8058839e3`)
- **Module:** `database` · **Severity:** `critical` · **Engine:** `deterministic_heuristic`
- **Approval Status:** `pending_human_approval` · **Risk:** `medium`
- **Root Cause:** MongoDB connectivity drop, timeout, or query failure triggered degraded fallback mode.
- **Proposed Fix:** Run check_mongo_health() probe to recover connectivity if transient; verify MONGO_URL, Atlas IP allowlist, and TLS certificate configuration if persistent.
- **Affected Files:** `crop_guidance_ai/database.py`, `crop_guidance_ai/soft_delete.py`
- **Safe Auto-Action:** `recover_mongo_probe` → MongoDB still offline: Event loop is closed
- **Branch:** None (Branch creation not requested (approval required before creating patch PR).)
- **Test Plan:** Run /api/monitoring/synthetic-check and database health recovery test.

### 2027-01-01T08:35:01.662629+00:00 — `heal-a74ab7ab88` (Incident `inc-5cec1143c9822eae`)
- **Module:** `health` · **Severity:** `high` · **Engine:** `deterministic_heuristic`
- **Approval Status:** `pending_human_approval` · **Risk:** `medium`
- **Root Cause:** Cross-origin request rejected or missing CORS headers for the calling origin.
- **Proposed Fix:** Verify calling origin against CORS_ORIGINS env configuration in crop_guidance_ai/main.py (avoid wildcard origins with credentials). Confirm preflight OPTIONS returns 200.
- **Affected Files:** None identified
- **Safe Auto-Action:** `none` → Not executed
- **Branch:** None (Branch creation not requested (approval required before creating patch PR).)
- **Test Plan:** Run pytest CORS preflight tests and Playwright browser network checks.

### 2027-01-01T08:35:01.717233+00:00 — `heal-543966e73a` (Incident `inc-7427deed8d0ecf3e`)
- **Module:** `general` · **Severity:** `high` · **Engine:** `deterministic_heuristic`
- **Approval Status:** `pending_human_approval` · **Risk:** `medium`
- **Root Cause:** Recurring runtime exception detected in module 'general' (javascript). Manual inspection of affected file(s) recommended.
- **Proposed Fix:** Review stack trace and affected file(s) (unknown) and apply a minimal guarded fix covered by regression tests.
- **Affected Files:** None identified
- **Safe Auto-Action:** `none` → Not executed
- **Branch:** None (Branch creation not requested (approval required before creating patch PR).)
- **Test Plan:** Run targeted pytest/vitest suites and full Playwright smoke test.

### 2027-01-01T08:35:01.751251+00:00 — `heal-4b8ea7602f` (Incident `inc-58fd660a750bab32`)
- **Module:** `database` · **Severity:** `high` · **Engine:** `deterministic_heuristic`
- **Approval Status:** `pending_human_approval` · **Risk:** `medium`
- **Root Cause:** MongoDB connectivity drop, timeout, or query failure triggered degraded fallback mode.
- **Proposed Fix:** Run check_mongo_health() probe to recover connectivity if transient; verify MONGO_URL, Atlas IP allowlist, and TLS certificate configuration if persistent.
- **Affected Files:** `crop_guidance_ai/database.py`, `crop_guidance_ai/soft_delete.py`
- **Safe Auto-Action:** `recover_mongo_probe` → MongoDB still offline: Event loop is closed
- **Branch:** None (Branch creation not requested (approval required before creating patch PR).)
- **Test Plan:** Run /api/monitoring/synthetic-check and database health recovery test.

### 2027-01-01T08:35:01.760290+00:00 — `heal-36ebbd1c08` (Incident `inc-a8ee412ec32ba985`)
- **Module:** `crop_scanner` · **Severity:** `high` · **Engine:** `deterministic_heuristic`
- **Approval Status:** `pending_human_approval` · **Risk:** `medium`
- **Root Cause:** Recurring runtime exception detected in module 'crop_scanner' (api). Manual inspection of affected file(s) recommended.
- **Proposed Fix:** Review stack trace and affected file(s) (crop_guidance_ai/edge_routes.py, src/pages/CropScanner.tsx) and apply a minimal guarded fix covered by regression tests.
- **Affected Files:** `crop_guidance_ai/edge_routes.py`, `src/pages/CropScanner.tsx`
- **Safe Auto-Action:** `none` → Not executed
- **Branch:** None (Branch creation not requested (approval required before creating patch PR).)
- **Test Plan:** Run targeted pytest/vitest suites and full Playwright smoke test.

### 2027-01-01T08:35:55.442435+00:00 — `heal-fd5c3ba76c` (Incident `inc-5cec1143c9822eae`)
- **Module:** `health` · **Severity:** `high` · **Engine:** `deterministic_heuristic`
- **Approval Status:** `pending_human_approval` · **Risk:** `medium`
- **Root Cause:** Cross-origin request rejected or missing CORS headers for the calling origin.
- **Proposed Fix:** Verify calling origin against CORS_ORIGINS env configuration in crop_guidance_ai/main.py (avoid wildcard origins with credentials). Confirm preflight OPTIONS returns 200.
- **Affected Files:** None identified
- **Safe Auto-Action:** `none` → Not executed
- **Branch:** None (Branch creation not requested (approval required before creating patch PR).)
- **Test Plan:** Run pytest CORS preflight tests and Playwright browser network checks.

### 2027-01-01T08:37:28.902637+00:00 — `heal-562c68b496` (Incident `inc-5cec1143c9822eae`)
- **Module:** `health` · **Severity:** `high` · **Engine:** `deterministic_heuristic`
- **Approval Status:** `pending_human_approval` · **Risk:** `medium`
- **Root Cause:** Cross-origin request rejected or missing CORS headers for the calling origin.
- **Proposed Fix:** Verify calling origin against CORS_ORIGINS env configuration in crop_guidance_ai/main.py (avoid wildcard origins with credentials). Confirm preflight OPTIONS returns 200.
- **Affected Files:** None identified
- **Safe Auto-Action:** `none` → Not executed
- **Branch:** None (Branch creation not requested (approval required before creating patch PR).)
- **Test Plan:** Run pytest CORS preflight tests and Playwright browser network checks.

### 2027-01-01T08:38:34.257613+00:00 — `heal-61d7090c61` (Incident `inc-5cec1143c9822eae`)
- **Module:** `health` · **Severity:** `high` · **Engine:** `deterministic_heuristic`
- **Approval Status:** `pending_human_approval` · **Risk:** `medium`
- **Root Cause:** Cross-origin request rejected or missing CORS headers for the calling origin.
- **Proposed Fix:** Verify calling origin against CORS_ORIGINS env configuration in crop_guidance_ai/main.py (avoid wildcard origins with credentials). Confirm preflight OPTIONS returns 200.
- **Affected Files:** None identified
- **Safe Auto-Action:** `none` → Not executed
- **Branch:** None (Branch creation not requested (approval required before creating patch PR).)
- **Test Plan:** Run pytest CORS preflight tests and Playwright browser network checks.
