"""Secure authentication utilities: Argon2id password hashing, JWT tokens, and FastAPI dependency."""

from __future__ import annotations

import hashlib
import logging
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import HTTPException, Request, Response, status

from app.config import settings
from app.services.db_service import db_service
from app.services.monitoring_service import record_active_user, remove_active_user

logger = logging.getLogger(__name__)

_password_hasher = PasswordHasher()
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def normalize_email(email: str) -> str:
    return (email or "").strip().lower()


def validate_email_format(email: str) -> str:
    normalized = normalize_email(email)
    if not normalized or len(normalized) > 254 or not _EMAIL_RE.match(normalized):
        raise ValueError("Please enter a valid email address.")
    return normalized


def hash_password(plain_password: str) -> str:
    return _password_hasher.hash(plain_password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    try:
        return _password_hasher.verify(password_hash, plain_password)
    except (VerifyMismatchError, InvalidHashError, Exception):
        return False


def password_needs_rehash(password_hash: str) -> bool:
    try:
        return _password_hasher.check_needs_rehash(password_hash)
    except Exception:
        return False


def _require_jwt_secret() -> str:
    if not settings.has_jwt_secret:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication is not configured on the server (missing JWT_SECRET_KEY).",
        )
    return settings.jwt_secret_key


def create_access_token(user_id: str, email: str, expires_delta: Optional[timedelta] = None) -> str:
    secret = _require_jwt_secret()
    now = datetime.now(timezone.utc)
    expire = now + (expires_delta or timedelta(minutes=settings.jwt_access_token_expire_minutes))
    payload = {
        "sub": user_id,
        "email": normalize_email(email),
        "type": "access",
        "jti": uuid.uuid4().hex,
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
    }
    return jwt.encode(payload, secret, algorithm=settings.jwt_algorithm)


def get_session_id(token: str) -> str:
    """Return an opaque SHA-256 hash of a session token (never exposes the raw token)."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def decode_access_token(token: str) -> Dict[str, Any]:
    secret = _require_jwt_secret()
    try:
        payload = jwt.decode(
            token,
            secret,
            algorithms=[settings.jwt_algorithm],
            options={"require": ["sub", "exp", "type"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your session has expired. Please log in again.",
        ) from exc
    except jwt.InvalidTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token.",
        ) from exc

    if payload.get("type") != "access" or not payload.get("sub"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token.",
        )
    return payload


def set_auth_cookie(response: Response, token: str) -> None:
    max_age = settings.jwt_access_token_expire_minutes * 60
    samesite = settings.cookie_samesite if settings.cookie_samesite in ("lax", "strict", "none") else "lax"
    secure = settings.cookie_secure or (samesite == "none")
    response.set_cookie(
        key=settings.cookie_name,
        value=token,
        httponly=True,
        secure=secure,
        samesite=samesite,
        max_age=max_age,
        path="/",
    )


def clear_auth_cookie(response: Response) -> None:
    samesite = settings.cookie_samesite if settings.cookie_samesite in ("lax", "strict", "none") else "lax"
    secure = settings.cookie_secure or (samesite == "none")
    response.delete_cookie(
        key=settings.cookie_name,
        path="/",
        httponly=True,
        secure=secure,
        samesite=samesite,
    )


def serialize_user(user_doc: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": user_doc["id"],
        "email": user_doc["email"],
        "created_at": user_doc.get("created_at"),
    }


def _extract_token(request: Request) -> Optional[str]:
    cookie_token = request.cookies.get(settings.cookie_name)
    if cookie_token:
        return cookie_token.strip()
    auth_header = request.headers.get("Authorization", "")
    if auth_header.lower().startswith("bearer "):
        return auth_header[7:].strip()
    return None


def remove_active_session_from_request(request: Request) -> None:
    """Best-effort removal of the caller's active session during logout."""
    token = _extract_token(request)
    if not token:
        return
    try:
        payload = decode_access_token(token)
    except HTTPException:
        return
    user_id = payload.get("sub")
    if user_id:
        remove_active_user(str(user_id), session_id=get_session_id(token))


def get_current_user(request: Request) -> Dict[str, Any]:
    """Validate the session JWT and return the authenticated user document (without password_hash)."""
    if not db_service.is_connected:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication service unavailable: persistent database is disconnected.",
        )

    token = _extract_token(request)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please log in.",
        )

    payload = decode_access_token(token)
    try:
        user = db_service.get_user_by_id(str(payload["sub"]))
    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session is no longer valid. Please log in again.",
        )

    record_active_user(user["id"], session_id=get_session_id(token))
    return serialize_user(user)
