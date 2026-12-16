import asyncio
import logging

from app.services.entity_graph_sync import (
    process_pending_entity_graph_sync,
)


logger = logging.getLogger(__name__)


async def run_entity_graph_worker(stop_event):
    while not stop_event.is_set():
        try:
            await asyncio.to_thread(
                process_pending_entity_graph_sync,
                10,
            )

        except Exception:
            logger.exception(
                "Entity graph synchronization worker failed"
            )

        try:
            await asyncio.wait_for(
                stop_event.wait(),
                timeout=30,
            )

        except asyncio.TimeoutError:
            pass
