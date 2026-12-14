import asyncio
import logging

from app.services.event_graph_sync import (
    retry_pending_event_graph_sync,
)


logger = logging.getLogger(__name__)

RETRY_INTERVAL_SECONDS = 30
RETRY_BATCH_SIZE = 10


async def run_event_graph_worker(
    stop_event: asyncio.Event,
    interval: float = RETRY_INTERVAL_SECONDS,
):
    logger.info("Event graph synchronization worker started")

    try:
        while not stop_event.is_set():

            try:
                result = await asyncio.to_thread(
                    retry_pending_event_graph_sync,
                    RETRY_BATCH_SIZE,
                )

                if result["processed"] > 0:
                    logger.info(
                        "Event graph retry result: %s",
                        result,
                    )

            except Exception:
                logger.exception(
                    "Event graph retry cycle failed"
                )

            try:
                await asyncio.wait_for(
                    stop_event.wait(),
                    timeout=interval,
                )
            except TimeoutError:
                pass

    finally:
        logger.info(
            "Event graph synchronization worker stopped"
        )
