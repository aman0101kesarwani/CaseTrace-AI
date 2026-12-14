from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.auth_dependencies import get_current_user
from app.authorization import is_admin
from app.database.connection import get_db
from app.models.case import Case
from app.models.document import Document
from app.models.document_correction import DocumentCorrection
from app.schemas.document_correction import (
    DOCUMENT_TYPES,
    DocumentCorrectionCreate,
    DocumentCorrectionResponse,
)
from app.services.document_graph_sync import (
    enqueue_document_graph_sync,
    process_document_graph_sync,
)


router = APIRouter(
    prefix="/api/documents",
    tags=["Document Corrections"],
)


@router.patch(
    "/{document_id}/correction",
    response_model=DocumentCorrectionResponse,
)
def correct_document(
    document_id: int,
    correction: DocumentCorrectionCreate,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    try:
        query = db.query(Document).filter(
            Document.id == document_id
        )

        if not is_admin(current_user):
            query = query.filter(
                Document.case_id.in_(
                    db.query(Case.id)
                    .filter(Case.owner_id == current_user.id)
                    .statement
                )
            )

        document = query.with_for_update().first()

        if document is None:
            raise HTTPException(
                status_code=404,
                detail="Document not found",
            )

        if correction.field_name != "document_type":
            raise HTTPException(
                status_code=400,
                detail="Invalid document correction field",
            )

        corrected_value = correction.corrected_value

        if (
            corrected_value is not None
            and corrected_value not in DOCUMENT_TYPES
        ):
            raise HTTPException(
                status_code=400,
                detail="Invalid document classification",
            )

        original_value = document.document_type

        if original_value == corrected_value:
            raise HTTPException(
                status_code=400,
                detail="Classification is unchanged",
            )

        document.document_type = corrected_value

        record = DocumentCorrection(
            document_id=document.id,
            corrected_by=current_user.id,
            field_name="document_type",
            original_value=original_value,
            corrected_value=corrected_value,
        )

        db.add(record)
        db.flush()
        db.refresh(record)

        response = DocumentCorrectionResponse.model_validate(
            record
        )

        enqueue_document_graph_sync(db, document_id)

        db.commit()

    except HTTPException:
        db.rollback()
        raise

    except SQLAlchemyError:
        db.rollback()

        raise HTTPException(
            status_code=500,
            detail="Unable to save document classification",
        )

    # PostgreSQL correction and audit are already committed.
    # A graph failure leaves the durable queue entry intact.
    process_document_graph_sync(document_id)

    return response
