"""Prometheus metrics and optional Langfuse LLM tracing."""

from __future__ import annotations

import logging
import threading
import time
from contextlib import contextmanager
from typing import Any, Dict, Generator, Optional

from app.config import settings

logger = logging.getLogger(__name__)

# --- Prometheus Setup ---
try:
    from prometheus_client import (
        CONTENT_TYPE_LATEST,
        Counter,
        Histogram,
        Gauge,
        generate_latest,
    )

    PROMETHEUS_AVAILABLE = True
    HTTP_REQUESTS_TOTAL = Counter(
        "spra_http_requests_total",
        "Total HTTP requests handled by the backend",
        ["method", "endpoint", "status_code"],
    )
    HTTP_REQUEST_DURATION = Histogram(
        "spra_http_request_duration_seconds",
        "HTTP request latency in seconds",
        ["method", "endpoint"],
    )
    AI_REQUESTS_TOTAL = Counter(
        "spra_ai_requests_total",
        "Total AI/LLM requests executed",
        ["operation", "provider", "status"],
    )
    AI_REQUEST_DURATION = Histogram(
        "spra_ai_request_duration_seconds",
        "AI/LLM execution duration in seconds",
        ["operation", "provider"],
    )
    PRODUCTS_INDEXED_GAUGE = Gauge(
        "spra_products_indexed_total",
        "Current number of products indexed for semantic search",
    )
    ACTIVE_USERS_GAUGE = Gauge(
        "spra_active_users",
        "Number of unique authenticated users active within the last 5 minutes",
    )
except Exception as exc:  # pragma: no cover
    PROMETHEUS_AVAILABLE = False
    CONTENT_TYPE_LATEST = "text/plain"
    logger.warning("Prometheus client unavailable: %s", exc)

ACTIVE_USERS_WINDOW_SECONDS = 300  # 5 minutes
_active_users_lock = threading.Lock()
# Maps user_id -> {session_id: last_seen_monotonic_ts}. Never exposed as Prometheus labels.
_active_users: Dict[str, Dict[str, float]] = {}


# --- Langfuse Setup ---
_langfuse_client = None
_langfuse_status = "disabled (credentials not configured)"

if settings.has_langfuse:
    try:
        from langfuse import Langfuse

        _langfuse_client = Langfuse(
            public_key=settings.langfuse_public_key,
            secret_key=settings.langfuse_secret_key,
            base_url=settings.langfuse_host,
            environment=settings.app_env,
        )
        _langfuse_status = "connected"
    except Exception as exc:
        _langfuse_client = None
        _langfuse_status = f"unavailable ({exc.__class__.__name__})"
        logger.warning("Langfuse initialization failed: %s", exc)


def get_monitoring_status() -> Dict[str, Any]:
    return {
        "prometheus": "enabled" if (PROMETHEUS_AVAILABLE and settings.enable_prometheus) else "disabled",
        "langfuse": _langfuse_status,
    }


def flush_monitoring() -> None:
    """Flush pending Langfuse observations (no-op when disabled)."""
    if _langfuse_client is not None:
        try:
            _langfuse_client.flush()
        except Exception as exc:
            logger.debug("Langfuse flush failed: %s", exc)


def record_http_metric(method: str, endpoint: str, status_code: int, duration: float) -> None:
    if not (PROMETHEUS_AVAILABLE and settings.enable_prometheus):
        return
    try:
        HTTP_REQUESTS_TOTAL.labels(
            method=method, endpoint=endpoint, status_code=str(status_code)
        ).inc()
        HTTP_REQUEST_DURATION.labels(method=method, endpoint=endpoint).observe(duration)
    except Exception:
        pass


def set_indexed_products_count(count: int) -> None:
    if not (PROMETHEUS_AVAILABLE and settings.enable_prometheus):
        return
    try:
        PRODUCTS_INDEXED_GAUGE.set(count)
    except Exception:
        pass


def _sync_active_users_gauge(count: int) -> None:
    if PROMETHEUS_AVAILABLE and settings.enable_prometheus:
        try:
            ACTIVE_USERS_GAUGE.set(count)
        except Exception:
            pass


def _prune_active_users_locked(now: float) -> int:
    cutoff = now - ACTIVE_USERS_WINDOW_SECONDS
    empty_users = []
    for uid, sessions in _active_users.items():
        expired_sids = [sid for sid, last_seen in sessions.items() if last_seen <= cutoff]
        for sid in expired_sids:
            sessions.pop(sid, None)
        if not sessions:
            empty_users.append(uid)
    for uid in empty_users:
        _active_users.pop(uid, None)
    return len(_active_users)


def record_active_user(
    user_id: str,
    session_id: Optional[str] = None,
    now: Optional[float] = None,
) -> int:
    """Record an authenticated user session as active (never exposed as a metric label)."""
    if not user_id:
        return refresh_active_users(now=now)
    ts = time.monotonic() if now is None else now
    sid = str(session_id) if session_id else "__default__"
    with _active_users_lock:
        _active_users.setdefault(str(user_id), {})[sid] = ts
        count = _prune_active_users_locked(ts)
    _sync_active_users_gauge(count)
    return count


def remove_active_user(
    user_id: str,
    session_id: Optional[str] = None,
    now: Optional[float] = None,
) -> int:
    """Remove an active session (or all sessions) for a user on logout."""
    ts = time.monotonic() if now is None else now
    with _active_users_lock:
        uid = str(user_id) if user_id else ""
        if uid and uid in _active_users:
            if session_id:
                _active_users[uid].pop(str(session_id), None)
                if not _active_users[uid]:
                    _active_users.pop(uid, None)
            else:
                _active_users.pop(uid, None)
        count = _prune_active_users_locked(ts)
    _sync_active_users_gauge(count)
    return count


def refresh_active_users(now: Optional[float] = None) -> int:
    """Prune expired active sessions (>5 min idle) and sync the spra_active_users gauge."""
    ts = time.monotonic() if now is None else now
    with _active_users_lock:
        count = _prune_active_users_locked(ts)
    _sync_active_users_gauge(count)
    return count


def get_metrics_payload() -> tuple[bytes, str]:
    if not PROMETHEUS_AVAILABLE:
        return b"# prometheus_client not installed\n", "text/plain; charset=utf-8"
    refresh_active_users()
    return generate_latest(), CONTENT_TYPE_LATEST


@contextmanager
def trace_ai_call(
    operation: str,
    provider: str,
    prompt_input: Optional[Any] = None,
    metadata: Optional[Dict[str, Any]] = None,
    model: Optional[str] = None,
    model_parameters: Optional[Dict[str, Any]] = None,
    as_type: str = "generation",
) -> Generator[Dict[str, Any], None, None]:
    """Context manager that times AI calls for Prometheus and traces via Langfuse v5 OTEL API."""
    start = time.perf_counter()
    obs_cm = None
    observation = None
    exc_info: tuple[Any, Any, Any] = (None, None, None)
    ctx: Dict[str, Any] = {
        "output": None,
        "status": "ok",
        "error": None,
        "usage_details": None,
        "model": model,
        "trace_id": None,
        "trace_url": None,
    }

    if _langfuse_client is not None:
        try:
            obs_kwargs: Dict[str, Any] = {
                "name": operation,
                "as_type": as_type,
                "input": prompt_input,
                "metadata": {"provider": provider, **(metadata or {})},
            }
            if as_type == "generation":
                if model:
                    obs_kwargs["model"] = model
                if model_parameters:
                    obs_kwargs["model_parameters"] = model_parameters
            obs_cm = _langfuse_client.start_as_current_observation(**obs_kwargs)
            observation = obs_cm.__enter__()
            ctx["trace_id"] = _langfuse_client.get_current_trace_id()
            if ctx["trace_id"]:
                ctx["trace_url"] = _langfuse_client.get_trace_url(trace_id=ctx["trace_id"])
        except Exception as exc:
            logger.debug("Langfuse observation start failed: %s", exc)
            obs_cm = None
            observation = None

    try:
        yield ctx
    except Exception as exc:
        ctx["status"] = "error"
        ctx["error"] = str(exc)
        exc_info = (type(exc), exc, exc.__traceback__)
        raise
    finally:
        duration = time.perf_counter() - start
        duration_ms = round(duration * 1000, 2)
        if PROMETHEUS_AVAILABLE and settings.enable_prometheus:
            try:
                AI_REQUESTS_TOTAL.labels(
                    operation=operation, provider=provider, status=ctx["status"]
                ).inc()
                AI_REQUEST_DURATION.labels(operation=operation, provider=provider).observe(
                    duration
                )
            except Exception:
                pass
        if observation is not None:
            try:
                update_kwargs: Dict[str, Any] = {
                    "output": ctx["output"],
                    "level": "ERROR" if ctx["status"] == "error" else "DEFAULT",
                    "metadata": {
                        "provider": provider,
                        "status": ctx["status"],
                        "duration_ms": duration_ms,
                        "error": ctx["error"],
                        **(metadata or {}),
                    },
                }
                if ctx["error"]:
                    update_kwargs["status_message"] = str(ctx["error"])
                if as_type == "generation":
                    if ctx.get("model"):
                        update_kwargs["model"] = ctx["model"]
                    if ctx.get("usage_details"):
                        update_kwargs["usage_details"] = ctx["usage_details"]
                observation.update(**update_kwargs)
            except Exception as exc:
                logger.debug("Langfuse observation update failed: %s", exc)
        if obs_cm is not None:
            try:
                obs_cm.__exit__(*exc_info)
            except Exception as exc:
                logger.debug("Langfuse observation exit failed: %s", exc)
