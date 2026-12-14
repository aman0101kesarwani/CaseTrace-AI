from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.auth_dependencies import get_current_user
from app.authorization import require_case_access
from app.database.connection import get_db
from app.models import User
from app.models.document import Document, DocumentPage
from app.services.hybrid_search import hybrid_search
from app.services.keyword_search import keyword_search
from app.services.semantic_search import semantic_search


router = APIRouter(
    prefix="/api/search",
    tags=["Search"],
)


@router.get("/semantic")
def semantic_search_endpoint(
    case_id: int,
    q: str = Query(..., min_length=2),
    limit: int = Query(5, ge=1, le=20),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_case_access(
        case_id,
        db,
        current_user,
    )

    results = semantic_search(
        db=db,
        query=q,
        case_id=case_id,
        limit=limit,
    )

    return {
        "query": q,
        "case_id": case_id,
        "results": results,
    }


@router.get("/keyword")
def keyword_search_endpoint(
    case_id: int,
    q: str = Query(..., min_length=2),
    limit: int = Query(5, ge=1, le=20),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_case_access(
        case_id,
        db,
        current_user,
    )

    results = keyword_search(
        db=db,
        query=q,
        case_id=case_id,
        limit=limit,
    )

    return {
        "query": q,
        "case_id": case_id,
        "results": results,
    }


@router.get("/hybrid")
def hybrid_search_endpoint(
    case_id: int,
    q: str = Query(..., min_length=2),
    limit: int = Query(5, ge=1, le=20),
    document_id: int | None = Query(None),
    page_id: int | None = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_case_access(
        case_id,
        db,
        current_user,
    )

    if document_id is not None:
        document = (
            db.query(Document)
            .filter(
                Document.id == document_id,
                Document.case_id == case_id,
            )
            .first()
        )

        if document is None:
            raise HTTPException(
                status_code=404,
                detail="Document not found",
            )

    if page_id is not None:
        page_query = (
            db.query(DocumentPage)
            .join(
                Document,
                DocumentPage.document_id == Document.id,
            )
            .filter(
                DocumentPage.id == page_id,
                Document.case_id == case_id,
            )
        )

        if document_id is not None:
            page_query = page_query.filter(
                DocumentPage.document_id == document_id
            )

        if page_query.first() is None:
            raise HTTPException(
                status_code=404,
                detail="Page not found",
            )

    results = hybrid_search(
        db=db,
        query=q,
        case_id=case_id,
        limit=limit,
        document_id=document_id,
        page_id=page_id,
    )

    return {
        "query": q,
        "case_id": case_id,
        "results": results,
    }

