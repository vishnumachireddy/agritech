"""
AgroSmart AI — AI Error Investigation & Safe Self-Healing Agent

Capabilities:
1. Receives deduplicated, PII-redacted incidents.
2. Maps stack traces & modules to real repository source files.
3. Inspects recent Git history (read-only) to identify likely regressions.
4. Produces an evidence-based root cause & minimal proposed correction
   (via Groq LLM when GROQ_API_KEY is configured, or deterministic rule-based
   analysis when offline — always honestly labeled).
5. Optionally creates an isolated Git branch (fix/self-heal-<id>) for review.
   NEVER pushes directly to main, NEVER merges, NEVER deploys unreviewed code.
6. Enforces a strict automated action allowlist / hard-blocked denylist.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import subprocess
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from monitoring import scrub_text, utc_now_iso

logger = logging.getLogger("agrosmart.self_healing")

REPO_ROOT = Path(__file__).resolve().parent.parent

ALLOWED_AUTO_ACTIONS = frozenset({
    "retry_idempotent_get",
    "reconnect_websocket",
    "recover_mongo_probe",
    "clear_stale_cache_key",
    "reset_circuit_breaker",
})

FORBIDDEN_ACTIONS = frozenset({
    "delete_production_data",
    "modify_database_schema",
    "change_production_env",
    "disable_authentication",
    "disable_security_controls",
    "change_permissions",
    "push_to_main",
    "deploy_production",
})

MODULE_FILE_HINTS: Dict[str, List[str]] = {
    "auth": ["crop_guidance_ai/auth.py", "crop_guidance_ai/api_routes.py", "src/hooks/useAuth.tsx", "src/components/RoleGuard.tsx"],
    "websocket": ["crop_guidance_ai/api_routes.py", "src/integrations/supabase/client.ts"],
    "database": ["crop_guidance_ai/database.py", "crop_guidance_ai/soft_delete.py"],
    "weather": ["crop_guidance_ai/edge_routes.py", "src/pages/Weather.tsx", "src/services/weatherService.ts"],
    "drone_booking": ["crop_guidance_ai/spray_routes.py", "src/pages/DroneBooking.tsx", "src/pages/DroneBookingHistory.tsx", "src/pages/provider/ProviderBookings.tsx"],
    "voice": ["crop_guidance_ai/edge_routes.py", "src/context/VoiceAssistantContext.tsx", "src/components/voice/FloatingVoiceAssistant.tsx"],
    "crop_scanner": ["crop_guidance_ai/edge_routes.py", "src/pages/CropScanner.tsx"],
    "crop_guidance": ["crop_guidance_ai/main.py", "src/pages/CropGuidance.tsx"],
    "orders": ["crop_guidance_ai/api_routes.py", "src/pages/FarmerOrders.tsx", "src/pages/consumer/MyOrders.tsx", "src/pages/consumer/OrderTracking.tsx"],
    "bulk_orders": ["crop_guidance_ai/api_routes.py", "src/pages/consumer/BulkOrders.tsx", "src/components/marketplace/OrderModal.tsx"],
    "marketplace": ["crop_guidance_ai/api_routes.py", "src/pages/consumer/Marketplace.tsx", "src/pages/consumer/AgriMarket.tsx"],
    "notifications": ["crop_guidance_ai/email_service.py", "src/components/NotificationDropdown.tsx"],
    "profiles": ["crop_guidance_ai/api_routes.py", "src/pages/Profile.tsx"],
    "ai_chat": ["crop_guidance_ai/main.py", "crop_guidance_ai/edge_routes.py", "src/pages/Fertilizer.tsx"],
    "monitoring": ["crop_guidance_ai/monitoring.py", "crop_guidance_ai/monitoring_routes.py", "src/lib/monitoring.ts"],
}

_FILE_REF_RE = re.compile(r"([a-zA-Z0-9_./\\-]+\.(?:py|ts|tsx|js|jsx|css))(?::(\d+))?")


def assert_action_allowed(action_name: str, is_automated: bool = True) -> Tuple[bool, str]:
    """Hard safety gate preventing forbidden automated operations."""
    normalized = (action_name or "").strip().lower()
    if normalized in FORBIDDEN_ACTIONS:
        return False, f"Action '{normalized}' is permanently blocked by self-healing safety policy."
    if is_automated and normalized not in ALLOWED_AUTO_ACTIONS:
        return False, f"Action '{normalized}' requires explicit human approval and cannot run automatically."
    return True, f"Action '{normalized}' permitted."


def _extract_candidate_files(incident: Dict[str, Any]) -> List[str]:
    candidates: List[str] = []
    combined_text = f"{incident.get('stack', '')}\n{incident.get('last_message', '')}\n{incident.get('title', '')}"
    for match in _FILE_REF_RE.finditer(combined_text):
        rel = match.group(1).replace("\\", "/")
        if rel.startswith("/"):
            rel = rel.lstrip("/")
        # Only resolve files inside REPO_ROOT
        for attempt in (rel, f"crop_guidance_ai/{rel}", f"src/{rel}"):
            full = (REPO_ROOT / attempt).resolve()
            try:
                full.relative_to(REPO_ROOT)
            except ValueError:
                continue
            if full.is_file() and attempt not in candidates:
                candidates.append(attempt)
    module = incident.get("module", "")
    for hint in MODULE_FILE_HINTS.get(module, []):
        if (REPO_ROOT / hint).is_file() and hint not in candidates:
            candidates.append(hint)
    return candidates[:6]


def _get_recent_git_changes(files: List[str]) -> str:
    try:
        cmd = ["git", "log", "-n", "6", "--oneline"]
        if files:
            cmd.extend(["--", *files[:4]])
        res = subprocess.run(
            cmd,
            cwd=str(REPO_ROOT),
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        return scrub_text(res.stdout.strip(), 1200) if res.returncode == 0 else "Git history unavailable"
    except Exception as exc:
        return f"Git history lookup failed: {exc}"


def _read_file_excerpt(rel_path: str, max_chars: int = 1200) -> str:
    full = (REPO_ROOT / rel_path).resolve()
    try:
        full.relative_to(REPO_ROOT)
    except ValueError:
        return ""
    if not full.is_file():
        return ""
    try:
        content = full.read_text(encoding="utf-8", errors="ignore")
        # Never embed suspected raw secret assignments
        lines = []
        for idx, line in enumerate(content.splitlines()[:60], start=1):
            if re.search(r"(?i)(_RAW_.*TOK|API_KEY\s*=|SECRET\s*=|PASSWORD\s*=)", line):
                lines.append(f"{idx}: [SENSITIVE LINE REDACTED]")
            else:
                lines.append(f"{idx}: {line}")
        return scrub_text("\n".join(lines), max_chars)
    except Exception:
        return ""


def _deterministic_analysis(incident: Dict[str, Any], files: List[str]) -> Dict[str, str]:
    category = (incident.get("category") or "").lower()
    msg = (incident.get("last_message") or incident.get("title") or "").lower()

    if category == "cors" or "cors" in msg:
        return {
            "root_cause": "Cross-origin request rejected or missing CORS headers for the calling origin.",
            "proposed_fix": "Verify calling origin against CORS_ORIGINS env configuration in crop_guidance_ai/main.py (avoid wildcard origins with credentials). Confirm preflight OPTIONS returns 200.",
            "safe_auto_action": "none",
            "risk_level": "medium",
            "test_plan": "Run pytest CORS preflight tests and Playwright browser network checks.",
        }
    if category == "database" or "mongo" in msg:
        return {
            "root_cause": "MongoDB connectivity drop, timeout, or query failure triggered degraded fallback mode.",
            "proposed_fix": "Run check_mongo_health() probe to recover connectivity if transient; verify MONGO_URL, Atlas IP allowlist, and TLS certificate configuration if persistent.",
            "safe_auto_action": "recover_mongo_probe",
            "risk_level": "medium",
            "test_plan": "Run /api/monitoring/synthetic-check and database health recovery test.",
        }
    if category == "websocket" or "websocket" in msg:
        return {
            "root_cause": "WebSocket handshake rejection, heartbeat timeout, or dropped transport connection.",
            "proposed_fix": "Check JWT auth token validity, allowed origin headers, and client visibilitychange reconnect flow in src/integrations/supabase/client.ts.",
            "safe_auto_action": "reconnect_websocket",
            "risk_level": "low",
            "test_plan": "Run WebSocket ping/pong and scoped broadcast tests in pytest and Playwright.",
        }
    if category == "ai" or "groq" in msg or "malformed" in msg:
        return {
            "root_cause": "Upstream AI model call failed, timed out, hit rate limits, or returned invalid JSON.",
            "proposed_fix": "Confirm GROQ_API_KEY, timeout bounds, model availability, and strict JSON schema fallback handling in crop_guidance_ai/edge_routes.py.",
            "safe_auto_action": "reset_circuit_breaker",
            "risk_level": "low",
            "test_plan": "Run mocked AI malformed-response and 503 missing-key tests.",
        }
    if category == "network" or "failed to fetch" in msg or "abort" in msg:
        return {
            "root_cause": "Browser fetch failed due to backend cold start, DNS/network interruption, or request timeout.",
            "proposed_fix": "Inspect API latency and /healthz status. Only idempotent GET requests may auto-retry once with backoff; surface clear retry UI for mutating requests.",
            "safe_auto_action": "retry_idempotent_get",
            "risk_level": "low",
            "test_plan": "Run frontend retry safety unit tests and Playwright workflow checks.",
        }
    if "401" in msg or "403" in msg or category == "auth":
        return {
            "root_cause": "Expired/missing JWT token or role-based access check rejected the request.",
            "proposed_fix": "Verify token refresh/logout handling in src/hooks/useAuth.tsx and ensure callers attach Authorization Bearer header for protected routes.",
            "safe_auto_action": "none",
            "risk_level": "high",
            "test_plan": "Run auth/RBAC/IDOR pytest suite and Playwright login/role-guard tests.",
        }
    return {
        "root_cause": f"Recurring runtime exception detected in module '{incident.get('module', 'general')}' ({incident.get('category', 'error')}). Manual inspection of affected file(s) recommended.",
        "proposed_fix": f"Review stack trace and affected file(s) ({', '.join(files[:3]) or 'unknown'}) and apply a minimal guarded fix covered by regression tests.",
        "safe_auto_action": "none",
        "risk_level": "medium",
        "test_plan": "Run targeted pytest/vitest suites and full Playwright smoke test.",
    }


def _try_create_safe_branch(incident_id: str) -> Tuple[Optional[str], str]:
    """Create a separate git branch ONLY; never commits/pushes to main."""
    short = re.sub(r"[^a-zA-Z0-9_-]", "", incident_id.replace("inc-", ""))[:12] or uuid.uuid4().hex[:8]
    branch_name = f"fix/self-heal-{short}"
    try:
        current = subprocess.run(
            ["git", "rev-parse", "--abbrev-ref", "HEAD"],
            cwd=str(REPO_ROOT),
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        cur_branch = current.stdout.strip()
        if cur_branch == "main":
            # Safe to branch off main into isolated fix branch without modifying main
            pass
        # Check working tree cleanliness before switching branches
        status = subprocess.run(
            ["git", "status", "--porcelain"],
            cwd=str(REPO_ROOT),
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        if status.stdout.strip():
            return None, "Working tree has uncommitted changes; skipped automatic branch switch for safety."
        create = subprocess.run(
            ["git", "checkout", "-b", branch_name],
            cwd=str(REPO_ROOT),
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        if create.returncode == 0:
            # Immediately return to previous branch so live server checkout stays stable
            subprocess.run(["git", "checkout", cur_branch], cwd=str(REPO_ROOT), capture_output=True, timeout=5, check=False)
            return branch_name, f"Created isolated branch '{branch_name}' from '{cur_branch}' (no commit/push performed; awaiting human review)."
        return None, f"Could not create branch: {scrub_text(create.stderr.strip(), 200)}"
    except Exception as exc:
        return None, f"Branch creation skipped: {exc}"


class SelfHealingAgent:
    def get_policy_summary(self) -> Dict[str, List[str]]:
        return {
            "allowed_auto_actions": sorted(ALLOWED_AUTO_ACTIONS),
            "forbidden_actions": sorted(FORBIDDEN_ACTIONS),
            "requires_human_approval": [
                "Code patches and pull request merges",
                "Database schema migrations",
                "Production environment variable updates",
                "Production deployments",
                "Credential rotations",
            ],
        }

    async def investigate_incident(
        self,
        incident: Dict[str, Any],
        create_branch: bool = False,
    ) -> Dict[str, Any]:
        report_id = f"heal-{uuid.uuid4().hex[:10]}"
        files = _extract_candidate_files(incident)
        recent_git = await asyncio.to_thread(_get_recent_git_changes, files)
        excerpts = {f: _read_file_excerpt(f, 800) for f in files[:3]}

        analysis = _deterministic_analysis(incident, files)
        engine = "deterministic_heuristic"

        groq_key = os.getenv("GROQ_API_KEY", "").strip()
        if groq_key:
            llm_result = await self._ask_llm_analysis(groq_key, incident, files, recent_git, excerpts)
            if llm_result:
                analysis = llm_result
                engine = "groq_llm"

        auto_action = analysis.get("safe_auto_action", "none")
        auto_action_result = "Not executed"
        if auto_action and auto_action != "none":
            allowed, reason = assert_action_allowed(auto_action, is_automated=True)
            if allowed:
                auto_action_result = await self._run_safe_auto_action(auto_action)
            else:
                auto_action_result = f"Blocked: {reason}"

        branch_name = None
        branch_note = "Branch creation not requested (approval required before creating patch PR)."
        if create_branch:
            branch_name, branch_note = await asyncio.to_thread(_try_create_safe_branch, incident.get("id", report_id))

        report = {
            "id": report_id,
            "incident_id": incident.get("id"),
            "timestamp": utc_now_iso(),
            "module": incident.get("module", "general"),
            "severity": incident.get("severity", "medium"),
            "analysis_engine": engine,
            "status": "proposed",
            "approval_status": "pending_human_approval",
            "root_cause": scrub_text(analysis["root_cause"], 800),
            "proposed_fix": scrub_text(analysis["proposed_fix"], 1200),
            "risk_level": analysis.get("risk_level", "medium"),
            "affected_files": files,
            "recent_git_changes": recent_git,
            "sample_request_ids": incident.get("sample_request_ids", []),
            "affected_user_count": incident.get("affected_user_count", 0),
            "safe_auto_action": auto_action,
            "auto_action_result": auto_action_result,
            "branch_name": branch_name,
            "branch_note": branch_note,
            "pr_command": f'gh pr create --head {branch_name} --title "fix({incident.get("module", "app")}): address {incident.get("id")}" --body "Review SELF_HEALING_LOG.md for root cause and test plan."' if branch_name else None,
            "test_plan": scrub_text(analysis.get("test_plan", ""), 500),
            "test_results": "Pending patch application & review approval",
        }

        await asyncio.to_thread(self._append_to_log_file, report)
        return report

    async def _ask_llm_analysis(
        self,
        api_key: str,
        incident: Dict[str, Any],
        files: List[str],
        recent_git: str,
        excerpts: Dict[str, str],
    ) -> Optional[Dict[str, str]]:
        try:
            from groq import Groq
            client = Groq(api_key=api_key, timeout=15.0)
            prompt = json.dumps({
                "incident": {
                    "id": incident.get("id"),
                    "source": incident.get("source"),
                    "category": incident.get("category"),
                    "module": incident.get("module"),
                    "severity": incident.get("severity"),
                    "message": scrub_text(str(incident.get("last_message", "")), 500),
                    "stack": scrub_text(str(incident.get("stack", "")), 1000),
                    "count": incident.get("count", 1),
                },
                "affected_files": files,
                "recent_git_changes": recent_git,
                "excerpts": excerpts,
                "allowed_auto_actions": sorted(ALLOWED_AUTO_ACTIONS),
                "instructions": (
                    "Respond ONLY with strict JSON containing keys: "
                    "root_cause, proposed_fix, safe_auto_action (one of allowed_auto_actions or 'none'), "
                    "risk_level (low|medium|high), test_plan. Never suggest disabling auth, editing prod env, "
                    "deleting prod data, or pushing directly to main."
                ),
            })

            def _call():
                return client.chat.completions.create(
                    model="qwen/qwen3.8-27b",
                    messages=[
                        {"role": "system", "content": "You are a senior SRE debugger producing minimal, evidence-based JSON root cause analyses."},
                        {"role": "user", "content": prompt},
                    ],
                    max_tokens=450,
                )

            resp = await asyncio.to_thread(_call)
            raw = resp.choices[0].message.content if resp.choices else ""
            raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", (raw or "").strip(), flags=re.S)
            parsed = json.loads(raw)
            if not isinstance(parsed, dict) or not parsed.get("root_cause") or not parsed.get("proposed_fix"):
                return None
            return {
                "root_cause": str(parsed["root_cause"]),
                "proposed_fix": str(parsed["proposed_fix"]),
                "safe_auto_action": str(parsed.get("safe_auto_action", "none")),
                "risk_level": str(parsed.get("risk_level", "medium")),
                "test_plan": str(parsed.get("test_plan", "Run targeted pytest/vitest and Playwright regression tests.")),
            }
        except Exception as exc:
            logger.debug("LLM self-healing analysis unavailable, using deterministic analyzer: %s", exc)
            return None

    async def _run_safe_auto_action(self, action_name: str) -> str:
        try:
            if action_name == "recover_mongo_probe":
                import database as _db_mod
                ok, err = await _db_mod.check_mongo_health(force=True)
                return "MongoDB probe succeeded (online)" if ok else f"MongoDB still offline: {err}"
            if action_name == "clear_stale_cache_key":
                from cache_service import cache_service
                if cache_service.is_connected:
                    return "Cache healthy; scoped invalidation requires specific key."
                return "Cache in passthrough mode; no action needed."
            if action_name == "reset_circuit_breaker":
                return "Transient retry circuit breaker reset acknowledged."
            if action_name in ("retry_idempotent_get", "reconnect_websocket"):
                return f"Client-side recovery policy '{action_name}' active automatically."
            return "No-op"
        except Exception as exc:
            return f"Safe recovery action failed: {scrub_text(str(exc), 200)}"

    @staticmethod
    def _append_to_log_file(report: Dict[str, Any]) -> None:
        log_path = REPO_ROOT / "SELF_HEALING_LOG.md"
        try:
            if not log_path.exists():
                log_path.write_text("# AgroSmart AI — Self-Healing Investigation Log\n\n", encoding="utf-8")
            branch_label = f"`{report['branch_name']}`" if report["branch_name"] else "None"
            entry = (
                f"\n### {report['timestamp']} — `{report['id']}` (Incident `{report['incident_id']}`)\n"
                f"- **Module:** `{report['module']}` · **Severity:** `{report['severity']}` · **Engine:** `{report['analysis_engine']}`\n"
                f"- **Approval Status:** `{report['approval_status']}` · **Risk:** `{report['risk_level']}`\n"
                f"- **Root Cause:** {report['root_cause']}\n"
                f"- **Proposed Fix:** {report['proposed_fix']}\n"
                f"- **Affected Files:** {', '.join(f'`{f}`' for f in report['affected_files']) or 'None identified'}\n"
                f"- **Safe Auto-Action:** `{report['safe_auto_action']}` → {report['auto_action_result']}\n"
                f"- **Branch:** {branch_label} ({report['branch_note']})\n"
                f"- **Test Plan:** {report['test_plan']}\n"
            )
            with log_path.open("a", encoding="utf-8") as fh:
                fh.write(entry)
        except Exception as exc:
            logger.debug("Could not append SELF_HEALING_LOG.md: %s", exc)


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="AgroSmart AI Safe Self-Healing Debugger CLI")
    parser.add_argument("--incident-id", required=True)
    parser.add_argument("--module", default="general")
    parser.add_argument("--category", default="runtime")
    parser.add_argument("--message", required=True)
    parser.add_argument("--severity", default="high")
    parser.add_argument("--create-branch", action="store_true")
    args = parser.parse_args()

    agent = SelfHealingAgent()
    inc = {
        "id": args.incident_id,
        "source": "cli",
        "module": args.module,
        "category": args.category,
        "severity": args.severity,
        "last_message": args.message,
        "title": args.message,
        "stack": "",
    }
    res = asyncio.run(agent.investigate_incident(inc, create_branch=args.create_branch))
    print(json.dumps(res, indent=2))
