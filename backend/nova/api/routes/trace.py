"""Authenticated live execution traces for the current backend process."""

import asyncio
from contextlib import suppress

from bson.errors import InvalidId
from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.security import HTTPAuthorizationCredentials

from nova.settings import settings
from nova.orchestration.trace import TraceManager
from nova.auth.dependencies import get_current_user

router = APIRouter()


@router.websocket("/api/ws/trace/{trace_id}")
async def trace_socket(websocket: WebSocket, trace_id: str):
    origin = websocket.headers.get("origin")
    if origin and "*" not in settings.CORS_ORIGINS and origin not in settings.CORS_ORIGINS:
        await websocket.close(code=1008)
        return

    # Native browser WebSockets cannot set an Authorization header.
    authorization = websocket.headers.get("authorization", "")
    scheme, _, header_token = authorization.partition(" ")
    token = header_token if scheme.lower() == "bearer" else ""
    token = token or websocket.query_params.get("token") or websocket.query_params.get("access_token")
    if not token or len(trace_id) > 200:
        await websocket.close(code=1008)
        return
    try:
        user = await get_current_user(websocket, HTTPAuthorizationCredentials(scheme="Bearer", credentials=token))
    except (HTTPException, ValueError, InvalidId):
        await websocket.close(code=1008)
        return

    loop = asyncio.get_running_loop()
    queue = asyncio.Queue(maxsize=256)

    def enqueue(event):
        if queue.full():
            queue.get_nowait()
        queue.put_nowait(event)

    def on_event(event):
        # Executor callbacks may run on worker threads; only touch the queue on its loop.
        loop.call_soon_threadsafe(enqueue, dict(event))

    subscription = TraceManager.register(trace_id, on_event, user_id=user["_id"])
    tasks = []
    try:
        await websocket.accept()

        async def send_events():
            while True:
                await websocket.send_json(await queue.get())

        async def wait_for_disconnect():
            while True:
                await websocket.receive_text()

        tasks = [asyncio.create_task(send_events()), asyncio.create_task(wait_for_disconnect())]
        done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for task in done:
            task.result()
    except WebSocketDisconnect:
        pass
    finally:
        TraceManager.unregister(trace_id, subscription, user_id=user["_id"])
        for task in tasks:
            task.cancel()
        for task in tasks:
            with suppress(asyncio.CancelledError, WebSocketDisconnect):
                await task
