from threading import RLock

from nova.observability.logger import user_id_ctx


class TraceManager:
    """Process-local, user-scoped subscriptions for execution events."""
    _listeners = {}
    _lock = RLock()

    @classmethod
    def register(cls, trace_id: str, callback, *, user_id: str):
        key = (str(user_id), trace_id)
        subscription = object()
        with cls._lock:
            cls._listeners.setdefault(key, {})[subscription] = callback
        return subscription

    @classmethod
    def unregister(cls, trace_id: str, subscription, *, user_id: str):
        key = (str(user_id), trace_id)
        with cls._lock:
            listeners = cls._listeners.get(key)
            if listeners is not None:
                listeners.pop(subscription, None)
                if not listeners:
                    cls._listeners.pop(key, None)

    @classmethod
    def emit(cls, trace_id: str, data: dict):
        with cls._lock:
            callbacks = tuple(cls._listeners.get((str(user_id_ctx.get()), trace_id), {}).values())
        for callback in callbacks:
            try:
                callback(data)
            except Exception:
                pass
