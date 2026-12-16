import asyncio
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.database.connection import Base, engine
from app import models  # noqa: F401
from app.services.document_graph_worker import (
    run_document_graph_worker,
)
from app.routers import document_corrections, relationship_corrections
from app.services.relationship_graph_worker import (
    run_relationship_graph_worker,
)

from app.services.entity_graph_worker import (
    run_entity_graph_worker,
)

from app.services.claim_graph_worker import (
    run_claim_graph_worker,
)

from app.services.event_graph_worker import (
    run_event_graph_worker,
)

from app.routers import (
    health,
    cases,
    documents,
    dashboard,
    users,
    auth,
    human_claim_reviews,
    entity_corrections,
    event_corrections,
)
from app.routers.search import router as search_router
from app.routers import rag, claims, contradictions, dates, events, graph, date_corrections


Path(settings.upload_dir).mkdir(parents=True, exist_ok=True)

Base.metadata.create_all(bind=engine)


@asynccontextmanager
async def lifespan(app: FastAPI):
    stop_event = asyncio.Event()

    worker_task = asyncio.create_task(
        run_event_graph_worker(stop_event)
    )

    document_worker_task = asyncio.create_task(
        run_document_graph_worker(stop_event)
    )

    relationship_worker_task = asyncio.create_task(
        run_relationship_graph_worker(stop_event)
    )

    claim_worker_task = asyncio.create_task(
        run_claim_graph_worker(stop_event)
    )

    entity_worker_task = asyncio.create_task(
        run_entity_graph_worker(stop_event)
    )

    try:
        yield

    finally:
        stop_event.set()
        await asyncio.gather(
            worker_task,
            document_worker_task,
            relationship_worker_task,
            claim_worker_task,
            entity_worker_task,
        )


app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    lifespan=lifespan,
)


app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


app.include_router(
    health.router,
    prefix=settings.api_v1_prefix
)

app.include_router(
    cases.router,
    prefix=settings.api_v1_prefix
)

app.include_router(
    documents.router,
    prefix=settings.api_v1_prefix
)

app.include_router(
    dashboard.router,
    prefix=settings.api_v1_prefix
)

app.include_router(
    users.router,
    prefix=settings.api_v1_prefix
)

app.include_router(
    auth.router,
    prefix=settings.api_v1_prefix
)

app.include_router(search_router)

app.include_router(rag.router)

app.include_router(claims.router)

from app.routers import claim_corrections

app.include_router(claim_corrections.router)

app.include_router(human_claim_reviews.router)

app.include_router(entity_corrections.router)

app.include_router(event_corrections.router)

app.include_router(contradictions.router)

app.include_router(dates.router)

app.include_router(date_corrections.router)

app.include_router(document_corrections.router)
app.include_router(relationship_corrections.router)

app.include_router(events.router)

app.include_router(graph.router)

from app.routers import correction_history

app.include_router(correction_history.router)
