"""
Soft-Delete, Inactivity Archival, Retention Policy & Audit Logging Service for AgroSmart AI.

Design principles:
- Soft deletion marks records (`is_deleted=True`, `deleted_at`, `deleted_by`, `deleted_reason`)
  instead of physically deleting them, preserving referential integrity and historical records.
- Soft deletion alone does NOT reclaim database storage. Separate, explicitly invoked
  archival and backup-gated permanent-purge mechanisms handle eligible inactive records.
- Financial, order, booking, payment, profile, crop, and agricultural history records are
  PROTECTED from automatic permanent deletion regardless of age.
- Permanent purge NEVER runs automatically and requires an explicit admin action,
  a verified backup snapshot ID, and non-protected retention eligibility.
"""

from __future__ import annotations

import hashlib
import json
import logging
import uuid
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger("agrosmart.soft_delete")


# --- Configurable Retention Policies per Collection ---
# protected=True guarantees automatic permanent purge is forbidden.
DEFAULT_RETENTION_POLICIES: Dict[str, Dict[str, Any]] = {
    "profiles": {
        "inactivity_archive_days": 1095,  # 3 years
        "permanent_purge_days": None,
        "protected": True,
        "auto_purge_enabled": False,
        "archive_statuses": [],
        "category": "identity_history",
    },
    "farmer_details": {
        "inactivity_archive_days": 1095,
        "permanent_purge_days": None,
        "protected": True,
        "auto_purge_enabled": False,
        "archive_statuses": [],
        "category": "agricultural_history",
    },
    "crops": {
        "inactivity_archive_days": 365,
        "permanent_purge_days": None,
        "protected": True,
        "auto_purge_enabled": False,
        "archive_statuses": ["sold", "harvested", "closed", "archived"],
        "category": "agricultural_history",
    },
    "orders": {
        "inactivity_archive_days": 730,  # 2 years
        "permanent_purge_days": None,
        "protected": True,
        "auto_purge_enabled": False,
        "archive_statuses": ["delivered", "cancelled", "rejected"],
        "category": "financial_order_history",
    },
    "bulk_orders": {
        "inactivity_archive_days": 730,
        "permanent_purge_days": None,
        "protected": True,
        "auto_purge_enabled": False,
        "archive_statuses": ["fulfilled", "cancelled", "rejected"],
        "category": "financial_order_history",
    },
    "bulk_requests": {
        "inactivity_archive_days": 730,
        "permanent_purge_days": None,
        "protected": True,
        "auto_purge_enabled": False,
        "archive_statuses": ["fulfilled", "cancelled", "rejected"],
        "category": "financial_order_history",
    },
    "farmer_commitments": {
        "inactivity_archive_days": 730,
        "permanent_purge_days": None,
        "protected": True,
        "auto_purge_enabled": False,
        "archive_statuses": ["completed", "cancelled", "rejected"],
        "category": "financial_order_history",
    },
    "drone_bookings": {
        "inactivity_archive_days": 730,
        "permanent_purge_days": None,
        "protected": True,
        "auto_purge_enabled": False,
        "archive_statuses": ["COMPLETED", "CANCELLED", "REJECTED", "completed", "cancelled", "rejected"],
        "category": "booking_history",
    },
    "crop_traceability": {
        "inactivity_archive_days": 1825,  # 5 years
        "permanent_purge_days": None,
        "protected": True,
        "auto_purge_enabled": False,
        "archive_statuses": [],
        "category": "compliance_history",
    },
    "delivery_tracking": {
        "inactivity_archive_days": 180,
        "permanent_purge_days": 730,
        "protected": False,
        "auto_purge_enabled": False,
        "archive_statuses": [],
        "category": "telemetry_log",
    },
    "notifications": {
        "inactivity_archive_days": 90,
        "permanent_purge_days": 365,
        "protected": False,
        "auto_purge_enabled": False,
        "archive_statuses": [],
        "category": "operational_log",
    },
    "email_logs": {
        "inactivity_archive_days": 90,
        "permanent_purge_days": 365,
        "protected": False,
        "auto_purge_enabled": False,
        "archive_statuses": [],
        "category": "operational_log",
    },
    "weather_alert_logs": {
        "inactivity_archive_days": 90,
        "permanent_purge_days": 365,
        "protected": False,
        "auto_purge_enabled": False,
        "archive_statuses": [],
        "category": "operational_log",
    },
    "market_prices": {
        "inactivity_archive_days": 730,
        "permanent_purge_days": None,
        "protected": True,
        "auto_purge_enabled": False,
        "archive_statuses": [],
        "category": "market_analytics",
    },
    "historical_prices": {
        "inactivity_archive_days": 1825,
        "permanent_purge_days": None,
        "protected": True,
        "auto_purge_enabled": False,
        "archive_statuses": [],
        "category": "market_analytics",
    },
    "demand_supply_index": {
        "inactivity_archive_days": 730,
        "permanent_purge_days": None,
        "protected": True,
        "auto_purge_enabled": False,
        "archive_statuses": [],
        "category": "market_analytics",
    },
    "market_trends": {
        "inactivity_archive_days": 730,
        "permanent_purge_days": None,
        "protected": True,
        "auto_purge_enabled": False,
        "archive_statuses": [],
        "category": "market_analytics",
    },
    "government_schemes": {
        "inactivity_archive_days": 1095,
        "permanent_purge_days": None,
        "protected": True,
        "auto_purge_enabled": False,
        "archive_statuses": [],
        "category": "catalog",
    },
    "spray_providers": {
        "inactivity_archive_days": 1095,
        "permanent_purge_days": None,
        "protected": True,
        "auto_purge_enabled": False,
        "archive_statuses": [],
        "category": "catalog",
    },
}

# Natural uniqueness keys checked before restoring a soft-deleted record to prevent duplicates
NATURAL_UNIQUE_KEYS: Dict[str, List[Tuple[str, ...]]] = {
    "profiles": [("email",)],
    "crops": [("id",), ("farmer_id", "name", "location", "expected_harvest_date")],
    "orders": [("id",), ("client_request_id",)],
    "drone_bookings": [("id",), ("booking_id",), ("client_request_id",)],
    "bulk_orders": [("id",)],
    "spray_providers": [("id",), ("provider_name", "service_type", "service_region")],
    "government_schemes": [("id",), ("title",)],
}

# Runtime mutable copy (can be updated via admin retention-policies endpoint)
RETENTION_POLICIES: Dict[str, Dict[str, Any]] = deepcopy(DEFAULT_RETENTION_POLICIES)

# In-memory fallback stores for audit trail, archives, and backups
AUDIT_LOGS: List[Dict[str, Any]] = []
ARCHIVED_RECORDS: List[Dict[str, Any]] = []
ARCHIVE_BACKUPS: Dict[str, Dict[str, Any]] = {}


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def parse_timestamp(raw: Any) -> Optional[datetime]:
    if raw is None:
        return None
    if isinstance(raw, datetime):
        return raw if raw.tzinfo else raw.replace(tzinfo=timezone.utc)
    text = str(raw).strip()
    if not text:
        return None
    try:
        normalized = text.replace("Z", "+00:00")
        dt = datetime.fromisoformat(normalized)
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except Exception:
        return None


def not_deleted_mongo_filter(base: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """
    Exclude soft-deleted and archived records while remaining compatible with
    legacy documents that predate `is_deleted` / `is_archived`.
    """
    clause = {"is_deleted": {"$ne": True}, "is_archived": {"$ne": True}}
    if not base:
        return clause
    if "$and" in base:
        return {**base, "$and": [*base["$and"], clause]}
    # Avoid overwriting callers that already passed is_deleted explicitly,
    # while still excluding archived records unless explicitly requested.
    if "is_deleted" in base:
        merged = dict(base)
        if "is_archived" not in merged:
            merged["is_archived"] = {"$ne": True}
        return merged
    return {"$and": [base, clause]}


def is_active_record(record: Optional[Dict[str, Any]]) -> bool:
    if not isinstance(record, dict):
        return False
    if record.get("is_deleted") is True:
        return False
    if record.get("is_archived") is True or record.get("archived_at"):
        return False
    return True


def build_soft_delete_fields(
    actor_id: str = "system",
    reason: str = "",
) -> Dict[str, Any]:
    now = utc_now_iso()
    return {
        "is_deleted": True,
        "deleted_at": now,
        "deleted_by": actor_id or "system",
        "deleted_reason": (reason or "").strip() or "Soft deleted via API",
        "updated_at": now,
    }


def build_restore_fields(actor_id: str = "system") -> Dict[str, Any]:
    now = utc_now_iso()
    return {
        "is_deleted": False,
        "deleted_at": None,
        "deleted_by": None,
        "deleted_reason": None,
        "restored_at": now,
        "restored_by": actor_id or "system",
        "updated_at": now,
    }


def compute_backup_checksum(records: List[Dict[str, Any]]) -> str:
    canonical = json.dumps(records, sort_keys=True, default=str).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def check_restore_conflict(
    table: str,
    candidate: Dict[str, Any],
    active_records: List[Dict[str, Any]],
) -> Optional[str]:
    """
    Returns a human-readable conflict description if restoring `candidate`
    would duplicate an existing active record; otherwise returns None.
    """
    key_tuples = NATURAL_UNIQUE_KEYS.get(table, [("id",)])
    cand_id = str(candidate.get("id") or "")

    for existing in active_records:
        if not is_active_record(existing):
            continue
        exist_id = str(existing.get("id") or "")
        # Exact same doc being toggled back isn't a conflict
        if cand_id and exist_id and cand_id == exist_id and existing is candidate:
            continue
        for key_tuple in key_tuples:
            cand_vals = tuple(candidate.get(k) for k in key_tuple)
            if any(v is None or str(v).strip() == "" for v in cand_vals):
                continue
            exist_vals = tuple(existing.get(k) for k in key_tuple)
            normalized_cand = tuple(str(v).strip().lower() for v in cand_vals)
            normalized_exist = tuple(str(v).strip().lower() for v in exist_vals)
            if normalized_cand == normalized_exist:
                key_label = ", ".join(key_tuple)
                return (
                    f"Cannot restore {table} record '{cand_id}': an active record "
                    f"('{exist_id}') already exists with the same ({key_label})."
                )
    return None


def is_record_inactive_for_archive(
    table: str,
    record: Dict[str, Any],
    now: Optional[datetime] = None,
    override_days: Optional[int] = None,
) -> Tuple[bool, str]:
    """
    Determine whether a record is eligible for safe archival based on
    configurable inactivity thresholds and terminal status rules.
    """
    policy = RETENTION_POLICIES.get(table)
    if not policy:
        return False, "No retention policy configured"
    if record.get("is_archived") is True or record.get("archived_at"):
        return False, "Already archived"

    threshold_days = (
        override_days
        if override_days is not None and override_days >= 1
        else int(policy.get("inactivity_archive_days") or 365)
    )
    ref_time = (
        parse_timestamp(record.get("deleted_at"))
        or parse_timestamp(record.get("updated_at"))
        or parse_timestamp(record.get("created_at"))
        or parse_timestamp(record.get("date"))
    )
    if not ref_time:
        return False, "Missing activity timestamp"

    current = now or datetime.now(timezone.utc)
    cutoff = current - timedelta(days=threshold_days)
    if ref_time > cutoff:
        return False, f"Active within {threshold_days} days"

    # For transactional records, require terminal status unless already soft-deleted
    allowed_statuses = {str(s).strip().lower() for s in (policy.get("archive_statuses") or [])}
    if allowed_statuses and not record.get("is_deleted"):
        rec_status = str(record.get("status") or record.get("production_status") or "").strip().lower()
        if rec_status not in allowed_statuses:
            return False, f"Status '{rec_status or 'unknown'}' is not terminal/archivable"

    return True, f"Inactive >= {threshold_days} days"


async def write_audit_log(
    action: str,
    table: str,
    record_id: str,
    actor_id: str = "system",
    actor_role: str = "system",
    reason: str = "",
    backup_id: Optional[str] = None,
    metadata: Optional[Dict[str, Any]] = None,
    db: Any = None,
    is_mongo_online: bool = False,
) -> Dict[str, Any]:
    entry = {
        "id": f"audit-{uuid.uuid4().hex[:10]}",
        "action": action,
        "collection": table,
        "record_id": str(record_id),
        "actor_id": actor_id or "system",
        "actor_role": actor_role or "system",
        "reason": reason or "",
        "backup_id": backup_id,
        "metadata": metadata or {},
        "created_at": utc_now_iso(),
    }
    AUDIT_LOGS.insert(0, entry)
    if len(AUDIT_LOGS) > 2000:
        del AUDIT_LOGS[2000:]

    if is_mongo_online and db is not None:
        try:
            await db.get_collection("deletion_audit_logs").insert_one(dict(entry))
        except Exception as exc:
            logger.warning(f"Failed to persist audit log to MongoDB: {exc}")
    return entry


async def create_backup_snapshot(
    table: str,
    records: List[Dict[str, Any]],
    actor_id: str = "system",
    reason: str = "Pre-purge backup snapshot",
    db: Any = None,
    is_mongo_online: bool = False,
) -> Dict[str, Any]:
    clean_records = [{k: v for k, v in r.items() if k != "_id"} for r in records]
    backup_id = f"bkp-{table}-{uuid.uuid4().hex[:8]}"
    checksum = compute_backup_checksum(clean_records)
    snapshot = {
        "backup_id": backup_id,
        "collection": table,
        "record_count": len(clean_records),
        "checksum_sha256": checksum,
        "reason": reason,
        "created_by": actor_id,
        "created_at": utc_now_iso(),
        "records": clean_records,
    }
    ARCHIVE_BACKUPS[backup_id] = snapshot

    if is_mongo_online and db is not None:
        try:
            await db.get_collection("archive_backups").insert_one(dict(snapshot))
        except Exception as exc:
            logger.warning(f"Failed to persist backup snapshot to MongoDB: {exc}")

    await write_audit_log(
        action="backup",
        table=table,
        record_id=backup_id,
        actor_id=actor_id,
        reason=reason,
        backup_id=backup_id,
        metadata={"record_count": len(clean_records), "checksum_sha256": checksum},
        db=db,
        is_mongo_online=is_mongo_online,
    )
    return {
        "backup_id": backup_id,
        "collection": table,
        "record_count": len(clean_records),
        "checksum_sha256": checksum,
        "created_at": snapshot["created_at"],
    }
