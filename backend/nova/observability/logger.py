import logging
import json
import datetime
import contextvars
import os
import re
import time
import inspect
from typing import Optional, Any

# Context variables to hold request-specific information
request_id_ctx = contextvars.ContextVar("request_id", default="system")
user_id_ctx = contextvars.ContextVar("user_id", default="system")
service_name_ctx = contextvars.ContextVar("service_name", default="meridian-backend")
trace_id_ctx = contextvars.ContextVar("trace_id", default="")
pipeline_started_ctx = contextvars.ContextVar("pipeline_started", default={})


class ConsoleTraceFormatter(logging.Formatter):
    """Compact aligned development trace; JSON remains available for production."""

    COLORS = {
        "heading": "\x1b[38;2;232;240;247m", "muted": "\x1b[38;2;130;149;167m",
        "meta": "\x1b[38;2;166;207;255m", "success": "\x1b[38;2;165;226;187m",
        "active": "\x1b[38;2;166;207;255m", "warn": "\x1b[38;2;244;202;134m",
        "error": "\x1b[38;2;255;147;147m", "reset": "\x1b[0m",
    }

    def _paint(self, text: str, color: str) -> str:
        if os.getenv("NO_COLOR", "").lower() in {"1", "true", "yes"} or os.getenv("LOG_COLOR", "true").lower() == "false":
            return text
        return f"{self.COLORS[color]}{text}{self.COLORS['reset']}"

    @staticmethod
    def _duration(value: object) -> str:
        if value is None:
            return ""
        try:
            seconds = float(value)
            return f"{seconds * 1000:.0f}ms" if seconds < 1 else f"{seconds:.1f}s"
        except (TypeError, ValueError):
            return str(value)

    def format(self, record: logging.LogRecord) -> str:
        event = getattr(record, "pipeline_event", None)
        stage = getattr(record, "pipeline_stage", None)
        fields = getattr(record, "pipeline_fields", {}) or {}
        if event and stage:
            symbol = "✓" if event in {"completed", "plan_created", "direct_response", "agent_loaded", "response_sent"} else "!" if "approval" in event or "waiting" in event else "✕" if "failed" in event else "→"
            color = "success" if symbol == "✓" else "warn" if symbol == "!" else "error" if symbol == "✕" else "active"
            description = event.replace("_", " ")
            if event == "intent_completed":
                description = f"Intent: {fields.get('mode', 'unknown')}"
            elif event == "plan_created":
                description = "Plan created"
            elif event == "tool_started":
                description = str(fields.get("tool", "tool"))
            elif event == "tool_completed":
                description = str(fields.get("tool", "tool"))
            duration = self._duration(fields.get("duration"))
            line = f"{symbol:<2} {str(stage).upper():<10} {description:<28} {duration:>8}".rstrip()
            details = []
            source = fields.get("source")
            if source:
                details.append(f"            source={source}")
            for key in ("status", "provider", "model", "tokens_in", "tokens_out", "execution_id", "results"):
                if fields.get(key) is not None:
                    details.append(f"            {key}={fields[key]}")
            return "\n".join([self._paint(line, color), *[self._paint(d, "muted") for d in details]])
        message = record.getMessage()
        location = f"[{record.module}:{record.funcName}:{record.lineno}]"
        return self._paint(
            f"{location} {message}",
            "error" if record.levelno >= logging.ERROR else "warn" if record.levelno >= logging.WARNING else "muted",
        )

class JSONFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        log_record = {
            "timestamp": datetime.datetime.utcnow().isoformat() + "Z",
            "service": service_name_ctx.get(),
            "layer": "backend",
            "module": record.module,
            "function": record.funcName,
            "log_level": record.levelname,
            "message": record.getMessage(),
            "status_code": getattr(record, "status_code", 0),
            "request_id": request_id_ctx.get(),
            "user_id": user_id_ctx.get(),
        }
        
        if record.exc_info:
            log_record["exception"] = self.formatException(record.exc_info)
            
        return json.dumps(log_record)


class TerminalJSONFormatter(JSONFormatter):
    """Keep structured JSON while making terminal stages easy to scan.

    INFO (successful/progress) is green, WARNING (approval/waiting/fallback)
    is yellow, and ERROR/CRITICAL (failed stages) is red. ``NO_COLOR=1``
    disables ANSI escapes for CI and log collectors.
    """

    _COLORS = {
        logging.INFO: "\x1b[32m",       # green
        logging.WARNING: "\x1b[33m",   # yellow
        logging.ERROR: "\x1b[31m",     # red
        logging.CRITICAL: "\x1b[1;31m",
    }
    _RESET = "\x1b[0m"

    def format(self, record: logging.LogRecord) -> str:
        message = super().format(record)
        if os.getenv("NO_COLOR", "").lower() in {"1", "true", "yes"}:
            return message
        color = self._COLORS.get(record.levelno)
        return f"{color}{message}{self._RESET}" if color else message

def get_logger(name: str) -> logging.Logger:
    logger = logging.getLogger(name)
    logger.setLevel(logging.INFO)
    
    # Avoid adding multiple handlers if get_logger is called multiple times
    if not logger.handlers:
        handler = logging.StreamHandler()
        formatter = ConsoleTraceFormatter() if os.getenv("LOG_FORMAT", "console").lower() == "console" else TerminalJSONFormatter()
        handler.setFormatter(formatter)
        logger.addHandler(handler)
        logger.propagate = False
        
    return logger


def pipeline_event(stage: str, event: str, **fields: Any) -> None:
    """Emit a semantic lifecycle event rendered as console trace or JSON."""
    caller = inspect.currentframe().f_back if inspect.currentframe() else None
    if caller is not None:
        code = caller.f_code
        fields.setdefault("source", f"{code.co_filename}:{caller.f_lineno}:{code.co_name}")
    started = dict(pipeline_started_ctx.get())
    key = f"{stage}:{fields.get('step', '')}"
    if event in {"started", "intent_started", "step_started", "tool_started", "validation_started"}:
        started[key] = time.perf_counter()
    elif event in {"completed", "intent_completed", "tool_completed", "plan_created", "direct_response", "response_sent", "failed"}:
        start = started.pop(key, None)
        if start is not None and "duration" not in fields:
            fields["duration"] = time.perf_counter() - start
    pipeline_started_ctx.set(started)
    get_logger("pipeline").info(
        event,
        extra={"pipeline_stage": stage, "pipeline_event": event, "pipeline_fields": fields},
    )
