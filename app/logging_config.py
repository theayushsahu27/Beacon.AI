"""Structured JSON logging with request correlation and secret redaction."""

from __future__ import annotations

import json
import logging
import re
from contextvars import ContextVar
from datetime import UTC, datetime
from typing import Any

request_id_var: ContextVar[str | None] = ContextVar("request_id", default=None)

_REDACTED_KEYS = frozenset(
    {
        "authorization",
        "password",
        "passwd",
        "secret",
        "token",
        "access_token",
        "refresh_token",
        "accesstoken",
        "refreshtoken",
        "client_secret",
        "sso_client_secret",
        "jwt_secret",
        "cookie",
        "set-cookie",
    }
)
_BEARER_RE = re.compile(r"(Bearer\s+)[A-Za-z0-9\-._~+/]+=*", re.IGNORECASE)
_BASIC_RE = re.compile(r"(Basic\s+)[A-Za-z0-9+/]+=*", re.IGNORECASE)


def _redact_value(key: str, value: Any) -> Any:
    if key.lower() in _REDACTED_KEYS:
        return "[REDACTED]"
    if isinstance(value, str):
        value = _BEARER_RE.sub(r"\1[REDACTED]", value)
        value = _BASIC_RE.sub(r"\1[REDACTED]", value)
        return value
    if isinstance(value, dict):
        return {k: _redact_value(str(k), v) for k, v in value.items()}
    if isinstance(value, list):
        return [_redact_value(key, item) for item in value]
    return value


class JsonLogFormatter(logging.Formatter):
    """Formats log records as single-line JSON with request_id and redaction."""

    def __init__(self, service: str) -> None:
        super().__init__()
        self._service = service

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.now(UTC).isoformat(),
            "level": record.levelname,
            "service": self._service,
            "logger": record.name,
            "message": _redact_value("message", record.getMessage()),
        }
        request_id = getattr(record, "request_id", None) or request_id_var.get()
        if request_id:
            payload["requestId"] = request_id
        if record.exc_info:
            payload["exception"] = _redact_value(
                "exception",
                self.formatException(record.exc_info),
            )
        extra_fields = {
            key: _redact_value(key, value)
            for key, value in record.__dict__.items()
            if key
            not in {
                "name",
                "msg",
                "args",
                "levelname",
                "levelno",
                "pathname",
                "filename",
                "module",
                "exc_info",
                "exc_text",
                "stack_info",
                "lineno",
                "funcName",
                "created",
                "msecs",
                "relativeCreated",
                "thread",
                "threadName",
                "processName",
                "process",
                "taskName",
                "request_id",
            }
        }
        if extra_fields:
            payload["extra"] = extra_fields
        return json.dumps(payload, default=str)


def configure_logging(service: str, level: int = logging.INFO) -> None:
    """Configure root logger for structured JSON output to stdout/stderr."""
    root = logging.getLogger()
    handler = logging.StreamHandler()
    handler.setFormatter(JsonLogFormatter(service=service))
    root.handlers = [handler]
    root.setLevel(level)
