import os
import hmac
import hashlib
import secrets
import uuid
import logging
from datetime import datetime, timedelta, timezone
from typing import Optional, Dict, Any
import jwt
import bcrypt

logger = logging.getLogger("agrosmart.auth")

_ENV = os.getenv("ENVIRONMENT", "development").strip().lower()
_IS_PROD = _ENV == "production" or os.getenv("RENDER", "").strip().lower() == "true"

SECRET_KEY = os.getenv("JWT_SECRET", "").strip()
if not SECRET_KEY:
    if _IS_PROD:
        raise RuntimeError(
            "FATAL SECURITY CONFIGURATION: JWT_SECRET environment variable must be set in production."
        )
    # Ephemeral cryptographically random secret for local dev/test only (never hardcoded!)
    SECRET_KEY = secrets.token_urlsafe(48)
    logger.warning(
        "JWT_SECRET not set in %s environment. Generated an ephemeral runtime secret; sessions reset on restart.",
        _ENV,
    )

ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("JWT_EXPIRE_MINUTES", str(60 * 24 * 7)))

LEGACY_STATIC_SALT = "agri_assist_static_salt_2026"

def get_password_hash(password: str) -> str:
    """
    Hash passwords using salted bcrypt (Blowfish-based key derivation).
    Rounds=10 provides strong OWASP-compliant security with high responsiveness on cloud instances.
    """
    salt = bcrypt.gensalt(rounds=10)
    hashed = bcrypt.hashpw(password.encode("utf-8"), salt)
    return hashed.decode("utf-8")

def verify_password(plain_password: str, hashed_password: str) -> bool:
    """
    Verify password against bcrypt hash, with backward-compatibility for legacy SHA-256 hashes.
    """
    if not hashed_password or not plain_password:
        return False
        
    # Check if hash is bcrypt ($2a$ or $2b$)
    if hashed_password.startswith("$2a$") or hashed_password.startswith("$2b$"):
        try:
            return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))
        except Exception as e:
            logger.error(f"Bcrypt verification error: {e}")
            return False

    # Backward compatibility with legacy SHA-256 hashes (constant-time comparison)
    legacy_hash = hashlib.sha256((plain_password + LEGACY_STATIC_SALT).encode("utf-8")).hexdigest()
    return hmac.compare_digest(legacy_hash, str(hashed_password))

def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    now = datetime.now(timezone.utc)
    expire = now + (expires_delta if expires_delta else timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES))
    to_encode.update({
        "exp": expire,
        "iat": now,
        "jti": uuid.uuid4().hex,
    })
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)

def decode_access_token(token: str) -> Optional[Dict[str, Any]]:
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        return payload
    except jwt.ExpiredSignatureError:
        logger.debug("JWT token has expired")
        return None
    except jwt.PyJWTError as e:
        logger.debug(f"Invalid JWT token: {e}")
        return None
