import asyncio
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import edge_routes
import spray_routes
from api_routes import IN_MEMORY_TABLES


def test_owner_scoped_live_snapshot_counts_and_privacy():
    # Ensure consumer cannot read another provider's private drone bookings
    spray_routes.IN_MEMORY_BOOKINGS.append({
        "id": "bk-priv-other",
        "booking_id": "BK-PRIV-OTHER",
        "farmer_id": "farmer-other-999",
        "provider_id": "provider-other-999",
        "crop": "Paddy",
        "status": "PENDING",
        "is_deleted": False,
    })
    try:
        consumer_snap = asyncio.run(
            edge_routes._build_owner_scoped_live_snapshot({"sub": "consumer-123", "role": "consumer"})
        )
        # Consumer MUST NOT see farmer-other-999 / provider-other-999 booking!
        bk_ids = [b["booking_id"] for b in consumer_snap["drone_bookings"]]
        assert "BK-PRIV-OTHER" not in bk_ids

        # Counts and source_modes must always be populated & JSON-serializable
        assert "counts" in consumer_snap
        assert "orders" in consumer_snap["counts"]
        assert "drone_bookings" in consumer_snap["counts"]
        assert "bulk_orders" in consumer_snap["counts"]
        assert "notifications" in consumer_snap["counts"]
        assert "source_modes" in consumer_snap
        serialized = json.dumps(consumer_snap, ensure_ascii=False, default=str)
        assert json.loads(serialized)["authenticated"] is True
    finally:
        spray_routes.IN_MEMORY_BOOKINGS[:] = [
            b for b in spray_routes.IN_MEMORY_BOOKINGS if b.get("id") != "bk-priv-other"
        ]


def test_snapshot_excludes_soft_deleted_records():
    IN_MEMORY_TABLES.setdefault("crops", []).append({
        "id": "crop-deleted-test",
        "name": "GhostCrop",
        "is_deleted": True,
    })
    try:
        snap = asyncio.run(
            edge_routes._build_owner_scoped_live_snapshot({"sub": "farmer-demo-1", "role": "farmer"})
        )
        crop_names = [c["name"] for c in snap["crops"]]
        assert "GhostCrop" not in crop_names
        assert snap["counts"]["crops"] == len(snap["crops"])
    finally:
        IN_MEMORY_TABLES["crops"] = [
            c for c in IN_MEMORY_TABLES.get("crops", []) if c.get("id") != "crop-deleted-test"
        ]
