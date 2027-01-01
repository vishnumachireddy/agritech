import os
import time
import certifi
import logging
from typing import Tuple
from motor.motor_asyncio import AsyncIOMotorClient
import pymongo
from dotenv import load_dotenv

load_dotenv()
# Also explicitly load backend directory .env if present
backend_env = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env")
if os.path.exists(backend_env):
    load_dotenv(backend_env)

logger = logging.getLogger("agrosmart.database")

MONGO_URL = os.getenv("MONGO_URL", "mongodb://localhost:27017")
MONGO_DB_NAME = os.getenv("MONGO_DB_NAME", "agri_db")
ALLOW_INSECURE_TLS = os.getenv("MONGO_TLS_INSECURE", "false").lower() in ("true", "1", "yes")

is_mongo_online = False
_last_probe_monotonic = 0.0
_PROBE_COOLDOWN_SECONDS = 15.0

def mark_mongo_offline(error: str = ""):
    global is_mongo_online
    was_online = is_mongo_online
    is_mongo_online = False
    if was_online:
        logger.warning("MongoDB marked OFFLINE. Using in-memory/cache fallback.")
    try:
        from monitoring import monitoring_service
        monitoring_service.record_db_ping(healthy=False, latency_ms=None, error=error)
    except Exception:
        pass

def mark_mongo_online(latency_ms: float | None = None):
    global is_mongo_online
    recovered = not is_mongo_online
    is_mongo_online = True
    try:
        from monitoring import monitoring_service
        monitoring_service.record_db_ping(healthy=True, latency_ms=latency_ms, recovered=recovered)
    except Exception:
        pass

# Client options for production connection pooling
client_kwargs = {
    "serverSelectionTimeoutMS": 3000,
    "connectTimeoutMS": 3000,
    "socketTimeoutMS": 5000,
    "maxPoolSize": int(os.getenv("MONGO_MAX_POOL_SIZE", "50")),
    "minPoolSize": int(os.getenv("MONGO_MIN_POOL_SIZE", "1")),
    "maxIdleTimeMS": 45000,
    "retryWrites": True,
}

if "mongodb+srv://" in MONGO_URL or "tls=true" in MONGO_URL.lower():
    if ALLOW_INSECURE_TLS:
        client_kwargs["tlsAllowInvalidCertificates"] = True
        client_kwargs["tlsAllowInvalidHostnames"] = True
    else:
        client_kwargs["tlsCAFile"] = certifi.where()

try:
    client = AsyncIOMotorClient(MONGO_URL, **client_kwargs)
except Exception as e:
    logger.error(f"Failed to initialize primary MongoDB client: {e}")
    is_mongo_online = False
    client = AsyncIOMotorClient("mongodb://localhost:27017", serverSelectionTimeoutMS=2000)

# Database Name
db = client[MONGO_DB_NAME]

# Collections
profiles_collection = db.get_collection("profiles")
crops_collection = db.get_collection("crops")
orders_collection = db.get_collection("orders")
market_prices_collection = db.get_collection("market_prices")
notifications_collection = db.get_collection("notifications")
historical_prices_collection = db.get_collection("historical_prices")
demand_supply_collection = db.get_collection("demand_supply_index")
market_trends_collection = db.get_collection("market_trends")
spray_providers_collection = db.get_collection("spray_providers")
drone_bookings_collection = db.get_collection("drone_bookings")
bulk_orders_collection = db.get_collection("bulk_orders")
bulk_requests_collection = db.get_collection("bulk_requests")
farmer_commitments_collection = db.get_collection("farmer_commitments")
farmer_details_collection = db.get_collection("farmer_details")
government_schemes_collection = db.get_collection("government_schemes")
crop_traceability_collection = db.get_collection("crop_traceability")
email_logs_collection = db.get_collection("email_logs")
weather_alert_logs_collection = db.get_collection("weather_alert_logs")
deletion_audit_logs_collection = db.get_collection("deletion_audit_logs")
archived_records_collection = db.get_collection("archived_records")
archive_backups_collection = db.get_collection("archive_backups")
retention_policies_collection = db.get_collection("retention_policies")

async def check_mongo_health(force: bool = False) -> Tuple[bool, str]:
    """Actively probe MongoDB and automatically recover is_mongo_online if reachable."""
    global _last_probe_monotonic
    now = time.monotonic()
    if not force and (now - _last_probe_monotonic) < _PROBE_COOLDOWN_SECONDS:
        return is_mongo_online, "" if is_mongo_online else "Cached degraded state (probe cooldown)"
    _last_probe_monotonic = now
    t0 = time.monotonic()
    try:
        await client.admin.command("ping")
        latency_ms = (time.monotonic() - t0) * 1000.0
        mark_mongo_online(latency_ms=latency_ms)
        return True, ""
    except Exception as exc:
        err_msg = str(exc)
        mark_mongo_offline(error=err_msg)
        return False, err_msg

async def ensure_database_indexes():
    """Ensure all required production indexes exist on startup."""
    global is_mongo_online
    try:
        # Ping cluster to test connection
        t0 = time.monotonic()
        await client.admin.command("ping")
        mark_mongo_online(latency_ms=(time.monotonic() - t0) * 1000.0)
        logger.info("MongoDB cluster ping successful. Ensuring indexes...")
        
        # 1. Profiles
        await profiles_collection.create_index("id")
        await profiles_collection.create_index("email", unique=True, sparse=True)
        await profiles_collection.create_index("role")

        # 2. Orders
        await orders_collection.create_index("id")
        await orders_collection.create_index([("customer_id", pymongo.ASCENDING), ("created_at", pymongo.DESCENDING)])
        await orders_collection.create_index([("consumer_id", pymongo.ASCENDING), ("created_at", pymongo.DESCENDING)])
        await orders_collection.create_index([("farmer_id", pymongo.ASCENDING), ("created_at", pymongo.DESCENDING)])
        await orders_collection.create_index("status")

        # 3. Crops
        await crops_collection.create_index("id")
        await crops_collection.create_index("farmer_id")
        await crops_collection.create_index("crop_type")

        # 4. Bulk Orders
        await bulk_orders_collection.create_index("id")
        await bulk_orders_collection.create_index("customer_id")
        await bulk_orders_collection.create_index("consumer_id")
        await bulk_orders_collection.create_index("farmer_id")
        await bulk_orders_collection.create_index("status")

        # 5. Drone Bookings
        await drone_bookings_collection.create_index("id")
        await drone_bookings_collection.create_index("booking_id")
        await drone_bookings_collection.create_index("farmer_id")
        await drone_bookings_collection.create_index("provider_id")
        await drone_bookings_collection.create_index("status")

        # 6. Market Prices
        await market_prices_collection.create_index([("crop_name", pymongo.ASCENDING), ("state", pymongo.ASCENDING)])
        await market_prices_collection.create_index([("date", pymongo.DESCENDING)])

        # 7. Notifications
        await notifications_collection.create_index([("user_id", pymongo.ASCENDING), ("read", pymongo.ASCENDING)])

        # 8. Schemes
        await government_schemes_collection.create_index("category")

        # 9. Email Logs & Weather Alert Logs (Audit & Deduplication + TTL)
        await email_logs_collection.create_index([("event_key", pymongo.ASCENDING), ("recipient", pymongo.ASCENDING)])
        await email_logs_collection.create_index("created_at")
        await weather_alert_logs_collection.create_index([("farmer_id", pymongo.ASCENDING), ("alert_type", pymongo.ASCENDING), ("created_at", pymongo.DESCENDING)])
        await db.get_collection("auth_otps").create_index("email")

        # 10. Monitoring collections
        await db.get_collection("monitoring_events").create_index([("timestamp", pymongo.DESCENDING)])
        await db.get_collection("monitoring_events").create_index("fingerprint")
        await db.get_collection("monitoring_incidents").create_index("id", unique=True, sparse=True)
        await db.get_collection("monitoring_incidents").create_index([("status", pymongo.ASCENDING), ("last_seen", pymongo.DESCENDING)])

        # 11. Soft-delete & Archival Indexes
        for col in (
            profiles_collection, crops_collection, orders_collection,
            bulk_orders_collection, drone_bookings_collection,
            market_prices_collection, notifications_collection,
            government_schemes_collection, spray_providers_collection,
        ):
            await col.create_index([("is_deleted", pymongo.ASCENDING), ("is_archived", pymongo.ASCENDING)])
            await col.create_index("deleted_at")
        await deletion_audit_logs_collection.create_index([("collection", pymongo.ASCENDING), ("created_at", pymongo.DESCENDING)])
        await archived_records_collection.create_index([("source_collection", pymongo.ASCENDING), ("source_record_id", pymongo.ASCENDING)])
        await archive_backups_collection.create_index("backup_id", unique=True, sparse=True)

        logger.info("MongoDB indexes verified and ready.")
    except Exception as e:
        mark_mongo_offline(error=str(e))
        logger.warning(f"Could not connect to MongoDB cluster for index initialization: {e}")
