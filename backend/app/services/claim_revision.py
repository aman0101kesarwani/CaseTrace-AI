from dataclasses import dataclass
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models.case import Case
from app.models.user import User
from app.models.claim import Claim
from app.models.claim_correction import ClaimCorrection
from app.models.claim_graph_sync import ClaimGraphSync


@dataclass(frozen=True)
class ClaimRevisionSnapshot:
    case_id: int
    claim_text: str
    claim_id: int | None
    revision: int | None


def capture_claim_revision(
    db: Session,
    case_id: int,
    claim_text: str,
) -> ClaimRevisionSnapshot:

    rows = (
        db.query(Claim.id, Claim.revision)
        .filter(
            Claim.case_id == case_id,
            Claim.claim_text == claim_text,
        )
        .limit(2)
        .all()
    )

    if len(rows) > 1:
        raise HTTPException(
            status_code=409,
            detail="Ambiguous claim identity",
        )

    if rows:
        return ClaimRevisionSnapshot(
            case_id=case_id,
            claim_text=claim_text,
            claim_id=rows[0].id,
            revision=rows[0].revision,
        )

    return ClaimRevisionSnapshot(
        case_id=case_id,
        claim_text=claim_text,
        claim_id=None,
        revision=None,
    )


def lock_case(db: Session, case_id: int):

    case = (
        db.query(Case)
        .filter(Case.id == case_id)
        .populate_existing()
        .with_for_update()
        .first()
    )

    if case is None:
        raise HTTPException(
            status_code=404,
            detail="Case not found",
        )

    return case



def bind_verification_actor(
    db: Session,
    user_id: int,
) -> None:
    """Bind the authenticated actor to this request session."""

    if type(user_id) is not int or user_id <= 0:
        raise ValueError("Invalid verification actor.")

    previous = db.info.get("claim_verification_actor_id")

    if previous is not None and previous != user_id:
        raise RuntimeError("Verification actor cannot change.")

    db.info["claim_verification_actor_id"] = user_id


def require_verification_actor_access(
    db: Session,
    case: Case,
) -> None:
    """Recheck access against current database state."""

    actor_id = db.info.get("claim_verification_actor_id")

    # Preserve trusted internal service calls and
    # rollback-only regression harnesses.
    if actor_id is None:
        return

    actor = (
        db.query(User)
        .filter(User.id == actor_id)
        .populate_existing()
        .with_for_update(read=True)
        .first()
    )

    if actor is None:
        raise HTTPException(
            status_code=401,
            detail="Verification user no longer exists.",
        )

    if actor.role == "ADMIN":
        return

    if case.owner_id != actor.id:
        raise HTTPException(
            status_code=404,
            detail="Case not found",
        )


def resolve_verification_claim(
    db: Session,
    snapshot: ClaimRevisionSnapshot,
) -> Claim:

    case = lock_case(db, snapshot.case_id)
    require_verification_actor_access(db, case)

    if snapshot.claim_id is not None:

        claim = (
            db.query(Claim)
            .filter(
                Claim.id == snapshot.claim_id,
                Claim.case_id == snapshot.case_id,
            )
            .populate_existing()
            .with_for_update()
            .first()
        )

        if (
            claim is None
            or claim.revision != snapshot.revision
            or claim.claim_text != snapshot.claim_text
        ):
            raise HTTPException(
                status_code=409,
                detail="Claim changed during verification. Retry.",
            )

        return claim

    existing = (
        db.query(Claim)
        .filter(
            Claim.case_id == snapshot.case_id,
            Claim.claim_text == snapshot.claim_text,
        )
        .populate_existing()
        .with_for_update()
        .limit(2)
        .all()
    )

    if existing:
        raise HTTPException(
            status_code=409,
            detail="Claim appeared during verification. Retry.",
        )

    historical = (
        db.query(ClaimCorrection.id)
        .join(
            Claim,
            Claim.id == ClaimCorrection.claim_id,
        )
        .filter(
            Claim.case_id == snapshot.case_id,
            ClaimCorrection.original_value
            == snapshot.claim_text,
        )
        .first()
    )

    if historical is not None:
        raise HTTPException(
            status_code=409,
            detail="Claim text belongs to a historical revision.",
        )

    claim = Claim(
        case_id=snapshot.case_id,
        claim_text=snapshot.claim_text,
        revision=1,
    )

    db.add(claim)
    db.flush()

    return claim


def enqueue_claim_graph_sync(
    db: Session,
    claim_id: int,
):

    queue = db.get(ClaimGraphSync, claim_id)

    if queue is None:
        queue = ClaimGraphSync(claim_id=claim_id)
        db.add(queue)

    queue.attempts = 0
    queue.last_error = None
    queue.updated_at = datetime.now(
        timezone.utc
    ).replace(tzinfo=None)

    return queue
