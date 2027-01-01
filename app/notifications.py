import logging

from fastapi import WebSocket

logger = logging.getLogger(__name__)


class NotificationConnections:
    def __init__(self) -> None:
        self._connections: dict[str, set[WebSocket]] = {}

    async def connect(self, email: str, websocket: WebSocket) -> None:
        normalized = email.lower()
        await websocket.accept()
        self._connections.setdefault(normalized, set()).add(websocket)

    def disconnect(self, email: str, websocket: WebSocket) -> None:
        normalized = email.lower()
        connections = self._connections.get(normalized)
        if connections is None:
            return
        connections.discard(websocket)
        if not connections:
            self._connections.pop(normalized, None)

    async def notify(self, email: str, payload: dict) -> None:
        normalized = email.lower()
        for websocket in tuple(self._connections.get(normalized, set())):
            try:
                await websocket.send_json(payload)
            except Exception:
                logger.exception("Could not deliver a notification to %s", normalized)
                self.disconnect(normalized, websocket)
