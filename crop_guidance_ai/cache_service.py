import os
import json
import logging
import re
import time
from datetime import datetime, date
from typing import Optional, Any, Callable, Awaitable

logger = logging.getLogger("agrosmart.cache")

def _redact_url(url: str) -> str:
    return re.sub(r"://([^:@/]+):([^@/]+)@", r"://\1:[REDACTED]@", url or "")

# Custom JSON Encoder for caching complex documents (datetimes, ObjectIds, etc.)
class SafeCacheJSONEncoder(json.JSONEncoder):
    def default(self, obj):
        if isinstance(obj, (datetime, date)):
            return obj.isoformat()
        try:
            return str(obj)
        except Exception:
            return super().default(obj)

class CacheService:
    def __init__(self):
        self.redis_client = None
        self.redis_url = None
        self.is_connected = False
        self.hits = 0
        self.misses = 0
        self.errors = 0
        self.last_error_log = 0.0
        self.circuit_open_until = 0.0

    async def initialize(self):
        """Initialize Redis connection asynchronously with timeouts and pooling."""
        redis_url = os.getenv("REDIS_URL")
        self.redis_url = redis_url
        if not redis_url:
            logger.info("REDIS_URL not configured. Cache will operate in passthrough mode (direct database).")
            self.is_connected = False
            return

        try:
            import redis.asyncio as aioredis
            self.redis_client = aioredis.from_url(
                redis_url,
                encoding="utf-8",
                decode_responses=True,
                socket_timeout=2.0,
                socket_connect_timeout=2.0,
                max_connections=50
            )
            await self.redis_client.ping()
            self.is_connected = True
            self.circuit_open_until = 0.0
            logger.info("Connected to Redis cache at %s", _redact_url(redis_url))
        except Exception as e:
            self.is_connected = False
            self.redis_client = None
            logger.warning("Could not connect to Redis (%s). Operating in passthrough mode.", e)

    async def close(self):
        if self.redis_client:
            try:
                if hasattr(self.redis_client, "aclose"):
                    await self.redis_client.aclose()
                else:
                    await self.redis_client.close()
            except Exception:
                pass
            self.redis_client = None
            self.is_connected = False

    def _is_circuit_open(self) -> bool:
        return time.monotonic() < self.circuit_open_until

    def _format_key(self, namespace: str, key: str) -> str:
        return f"agrosmart:{namespace}:{key}"

    async def get(self, namespace: str, key: str) -> Optional[Any]:
        if not self.is_connected or not self.redis_client or self._is_circuit_open():
            self.misses += 1
            return None

        cache_key = self._format_key(namespace, key)
        try:
            val = await self.redis_client.get(cache_key)
            if val is not None:
                self.hits += 1
                return json.loads(val)
            self.misses += 1
            return None
        except Exception as e:
            self._handle_redis_error(e)
            self.misses += 1
            return None

    async def set(self, namespace: str, key: str, value: Any, ttl_seconds: int = 300) -> bool:
        if not self.is_connected or not self.redis_client or self._is_circuit_open():
            return False

        cache_key = self._format_key(namespace, key)
        try:
            serialized = json.dumps(value, cls=SafeCacheJSONEncoder)
            await self.redis_client.set(cache_key, serialized, ex=ttl_seconds)
            return True
        except Exception as e:
            self._handle_redis_error(e)
            return False

    async def delete(self, namespace: str, key: str) -> bool:
        if not self.is_connected or not self.redis_client or self._is_circuit_open():
            return False

        cache_key = self._format_key(namespace, key)
        try:
            await self.redis_client.delete(cache_key)
            return True
        except Exception as e:
            self._handle_redis_error(e)
            return False

    async def delete_namespace(self, namespace: str) -> int:
        """Invalidate all keys under a given namespace using non-blocking SCAN."""
        if not self.is_connected or not self.redis_client or self._is_circuit_open():
            return 0

        pattern = f"agrosmart:{namespace}:*"
        deleted = 0
        try:
            cursor = 0
            while True:
                cursor, keys = await self.redis_client.scan(cursor=cursor, match=pattern, count=100)
                if keys:
                    deleted += await self.redis_client.delete(*keys)
                if cursor == 0:
                    break
            return deleted
        except Exception as e:
            self._handle_redis_error(e)
            return 0

    async def get_or_set(
        self,
        namespace: str,
        key: str,
        fetcher: Callable[[], Awaitable[Any]],
        ttl_seconds: int = 300
    ) -> Any:
        cached = await self.get(namespace, key)
        if cached is not None:
            return cached

        data = await fetcher()
        if data is not None:
            await self.set(namespace, key, data, ttl_seconds)
        return data

    def _handle_redis_error(self, e: Exception):
        self.errors += 1
        now = time.monotonic()
        self.circuit_open_until = now + 30.0
        if now - self.last_error_log > 30:
            logger.warning("Redis cache operation failed (%s). Circuit open 30s; using DB fallback.", e)
            self.last_error_log = now

    def get_stats(self) -> dict:
        total = self.hits + self.misses
        hit_ratio = round((self.hits / total * 100), 2) if total > 0 else 0.0
        return {
            "is_connected": self.is_connected,
            "connected": self.is_connected,
            "circuit_open": self._is_circuit_open(),
            "hits": self.hits,
            "misses": self.misses,
            "total_requests": total,
            "hit_ratio_pct": hit_ratio,
            "errors": self.errors,
        }

# Global singleton instance
cache_service = CacheService()
