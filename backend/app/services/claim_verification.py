import json
import math
from functools import wraps

from fastapi import HTTPException

from openai import (
    OpenAI,
    APIConnectionError,
    APITimeoutError,
    APIStatusError,
)
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import settings
from app.services.semantic_search import semantic_search
from app.services.claim_persistence import persist_claim_verification
from app.services.claim_revision import (
    ClaimRevisionSnapshot,
    capture_claim_revision,
)




def acquire_verification_lock(
    db: Session,
    case_id: int,
    claim_text: str,
) -> None:
    """Serialize verification of the same case and claim text."""

    lock_key = json.dumps(
        ["caseflow.claim.verification.v1", case_id, claim_text],
        ensure_ascii=False,
        separators=(",", ":"),
    )

    acquired = db.execute(
        text(
            "SELECT pg_try_advisory_xact_lock("
            "hashtextextended(:lock_key, 0))"
        ),
        {"lock_key": lock_key},
    ).scalar_one()

    if not acquired:
        raise HTTPException(
            status_code=409,
            detail=(
                "Verification is already running for this claim. "
                "Please retry after it finishes."
            ),
        )


def verification_transaction(function):
    """Release verification locks on failed operations."""

    @wraps(function)
    def wrapped(
        db: Session,
        claim_text: str,
        case_id: int,
        *args,
        **kwargs,
    ):
        try:
            acquire_verification_lock(
                db,
                case_id,
                claim_text,
            )

            return function(
                db,
                claim_text,
                case_id,
                *args,
                **kwargs,
            )

        except Exception:
            db.rollback()
            raise

    return wrapped


def request_verification_completion(client, **kwargs):
    """Translate upstream model failures into safe API errors."""

    try:
        return client.chat.completions.create(**kwargs)

    except APITimeoutError:
        raise HTTPException(
            status_code=504,
            detail="The verification model timed out. Please retry.",
        ) from None

    except (APIConnectionError, APIStatusError):
        raise HTTPException(
            status_code=502,
            detail="The verification model is unavailable. Please retry.",
        ) from None


def parse_verification_response(raw_content: str | None) -> dict:
    """Validate the model response without changing stored claims."""

    error = HTTPException(
        status_code=502,
        detail="The verification model returned an unusable result. Please retry.",
    )

    if not isinstance(raw_content, str) or not raw_content.strip():
        raise error

    try:
        result = json.loads(raw_content.strip())
    except (json.JSONDecodeError, ValueError):
        raise error from None

    if not isinstance(result, dict):
        raise error

    status = result.get("status")
    confidence = result.get("confidence")
    reason = result.get("reason")

    if not isinstance(status, str) or status not in {
        "SUPPORTED",
        "CONTRADICTED",
        "INSUFFICIENT",
    }:
        raise error

    if (
        isinstance(confidence, bool)
        or not isinstance(confidence, (int, float))
    ):
        raise error

    try:
        confidence = float(confidence)
    except (TypeError, ValueError, OverflowError):
        raise error from None

    if not math.isfinite(confidence) or not 0 <= confidence <= 1:
        raise error

    if (
        not isinstance(reason, str)
        or not reason.strip()
        or "\x00" in reason
    ):
        raise error

    return {
        "status": status,
        "confidence": confidence,
        "reason": reason.strip(),
    }


def build_sources(retrieved_chunks: list[dict]) -> list[dict]:
    return [
        {
            "id": chunk["id"],
            "document_id": chunk["document_id"],
            "page_id": chunk["page_id"],
            "page_number": chunk["page_number"],
            "chunk_index": chunk["chunk_index"],
            "similarity": chunk.get("similarity"),
            "semantic_score": chunk.get("semantic_score"),
            "keyword_score": chunk.get("keyword_score"),
            "graph_score": chunk.get("graph_score"),
            "hybrid_score": chunk.get("hybrid_score"),
            "rerank_score": chunk.get("rerank_score"),
            "text": chunk["text"],
        }
        for chunk in retrieved_chunks
    ]

@verification_transaction
def verify_claim_against_sources(
    db: Session,
    claim_text: str,
    case_id: int,
    retrieved_chunks: list[dict],
    relevance_score_key: str = "similarity",
) -> dict:
    """
    Verify a claim against already-retrieved case evidence.

    This allows RAG answer claims to be verified against the exact
    evidence retrieved for the answer instead of performing a second
    independent retrieval.
    """

    snapshot = capture_claim_revision(
        db, case_id, claim_text
    )

    # 1. No evidence available.
    if not retrieved_chunks:
        reason = "No relevant evidence was found in the case documents."

        persisted = persist_claim_verification(
            db=db,
            case_id=case_id,
            claim_text=claim_text,
            status="INSUFFICIENT",
            confidence=0.0,
            reason=reason,
            sources=[],
            snapshot=snapshot,
        )

        return {
            "claim_id": persisted.id,
            "revision": persisted.revision,
            "status": "INSUFFICIENT",
            "confidence": 0.0,
            "reason": reason,
            "sources": [],
        }

    # 2. Build evidence context.
    context_parts = []

    for chunk in retrieved_chunks:
        score = chunk.get(
            relevance_score_key,
            chunk.get("similarity", 0.0),
        )

        context_parts.append(
            f"""
Document ID: {chunk["document_id"]}
Page: {chunk["page_number"]}
Chunk: {chunk["chunk_index"]}
Relevance Score: {float(score):.4f}

Text:
{chunk["text"]}
""".strip()
        )

    context = "\n\n---\n\n".join(context_parts)

    # 3. Create LLM client.
    client = OpenAI(
        api_key=settings.nvidia_api_key,
        base_url=settings.nvidia_base_url,
        timeout=90.0,
        max_retries=0,
    )

    # 4. Strict verification prompt.
    system_prompt = """
You are CaseFlow AI, a legal evidence verification assistant.

Your task is to evaluate ONE CLAIM against ONLY the supplied case
evidence.

You must classify the claim as exactly one of:

SUPPORTED
CONTRADICTED
INSUFFICIENT

Definitions:

SUPPORTED:
The supplied evidence directly supports the claim.

CONTRADICTED:
The supplied evidence explicitly states or clearly establishes that
the claim is false or did not occur.

A competing statement, allegation, interpretation, or claim by another
party is NOT by itself enough to classify the claim as CONTRADICTED.
For example, if the claim is "the plaintiff claims ownership" and the
evidence says "the defendant claims competing ownership", this does
not contradict the fact that the plaintiff claims ownership.
A disagreement or competing position between parties supports a claim
that a dispute exists; it does not contradict the existence of the dispute.

INSUFFICIENT:
The supplied evidence does not contain enough information to determine
whether the claim is supported or contradicted.

Rules:
1. Use ONLY the supplied evidence.
2. Do not use outside knowledge.
3. Do not invent facts.
4. Do not assume facts that are not stated.
5. Do not treat semantic similarity alone as proof.
6. Base the classification on the actual text of the evidence.
7. If the evidence explicitly states the same factual proposition as the
   claim, classify the claim as SUPPORTED.
8. A claim is CONTRADICTED only when the evidence directly negates the
   claim, not merely because another party gives a conflicting position.
9. A competing statement, allegation, interpretation, or claim by another
   party does not contradict a claim that the party made that statement.
10. Distinguish between a factual assertion and the fact that a party
    made an allegation or claim.
11. If the evidence both supports and conflicts with different aspects of
    a claim, evaluate the exact factual proposition being verified and
    explain the distinction in the reason.
12. Confidence must be a number between 0 and 1.
13. Give a short factual reason consistent with the selected status.
14. Do not invent document numbers or page numbers.

Return ONLY valid JSON in this exact structure:

{
  "status": "SUPPORTED",
  "confidence": 0.0,
  "reason": "Short explanation"
}
"""

    user_prompt = f"""
Claim:

{claim_text}

Case evidence:

{context}

Verify the claim using only the evidence above.

Return ONLY the requested JSON object.
"""

    # 5. Call the LLM.
    response = request_verification_completion(
        client,
        model=settings.nvidia_model,
        messages=[
            {
                "role": "system",
                "content": system_prompt,
            },
            {
                "role": "user",
                "content": user_prompt,
            },
        ],
        max_tokens=1000,
        temperature=0.2,
        extra_body={
            "reasoning": {
                "enabled": False,
            }
        },
    )

    # 6. Safely read the model response.
    if not response.choices:
        raise HTTPException(
            status_code=502,
            detail="The verification model returned no result. Please retry.",
        )

    raw_content = response.choices[0].message.content
    verification = parse_verification_response(raw_content)

    sources = build_sources(retrieved_chunks)
    status = verification["status"]
    confidence = verification["confidence"]
    reason = verification["reason"]

    persisted = persist_claim_verification(
        db=db,
        case_id=case_id,
        claim_text=claim_text,
        status=status,
        confidence=confidence,
        reason=reason,
        sources=sources,
        relevance_score_key=relevance_score_key,
        snapshot=snapshot,
    )

    return {
        "claim_id": persisted.id,
        "revision": persisted.revision,
        "status": status,
        "confidence": confidence,
        "reason": reason,
        "sources": sources,
    }


@verification_transaction
def verify_claim(
    db: Session,
    claim_text: str,
    case_id: int,
    limit: int = 5,
    *,
    snapshot: ClaimRevisionSnapshot | None = None,
) -> dict:
    """
    Verify a claim against semantically retrieved case evidence.

    Possible statuses:
        SUPPORTED
        CONTRADICTED
        INSUFFICIENT
    """

    if snapshot is None:
        snapshot = capture_claim_revision(
            db, case_id, claim_text
        )

    if (
        snapshot.case_id != case_id
        or snapshot.claim_text != claim_text
    ):
        raise ValueError("Verification snapshot mismatch.")

    # 1. Retrieve relevant evidence.
    retrieved_chunks = semantic_search(
        db=db,
        query=claim_text,
        case_id=case_id,
        limit=limit,
    )

    # 2. No evidence available.
    if not retrieved_chunks:
        reason = "No relevant evidence was found in the case documents."

        persisted = persist_claim_verification(
            db=db,
            case_id=case_id,
            claim_text=claim_text,
            status="INSUFFICIENT",
            confidence=0.0,
            reason=reason,
            sources=[],
            snapshot=snapshot,
        )

        return {
            "claim_id": persisted.id,
            "revision": persisted.revision,
            "status": "INSUFFICIENT",
            "confidence": 0.0,
            "reason": reason,
            "sources": [],
        }

    # 3. Build evidence context.
    context_parts = []

    for chunk in retrieved_chunks:
        context_parts.append(
            f"""
Document ID: {chunk["document_id"]}
Page: {chunk["page_number"]}
Chunk: {chunk["chunk_index"]}
Similarity: {chunk["similarity"]:.4f}

Text:
{chunk["text"]}
""".strip()
        )

    context = "\n\n---\n\n".join(context_parts)

    # 4. Create LLM client.
    client = OpenAI(
        api_key=settings.nvidia_api_key,
        base_url=settings.nvidia_base_url,
        timeout=90.0,
        max_retries=0,
    )

    # 5. Strict verification prompt.
    system_prompt = """
You are CaseFlow AI, a legal evidence verification assistant.

Your task is to evaluate ONE CLAIM against ONLY the supplied case
evidence.

You must classify the claim as exactly one of:

SUPPORTED
CONTRADICTED
INSUFFICIENT

Definitions:

SUPPORTED:
The supplied evidence directly supports the claim.

CONTRADICTED:
The supplied evidence directly conflicts with the claim.

INSUFFICIENT:
The supplied evidence does not contain enough information to determine
whether the claim is supported or contradicted.

Rules:
1. Use ONLY the supplied evidence.
2. Do not use outside knowledge.
3. Do not invent facts.
4. Do not assume facts that are not stated.
5. Do not treat semantic similarity alone as proof.
6. Base the classification on the actual text of the evidence.
7. Confidence must be a number between 0 and 1.
8. Give a short factual reason.
9. Do not invent document numbers or page numbers.

Return ONLY valid JSON in this exact structure:

{
  "status": "SUPPORTED",
  "confidence": 0.0,
  "reason": "Short explanation"
}
"""

    user_prompt = f"""
Claim:

{claim_text}

Case evidence:

{context}

Verify the claim using only the evidence above.

Return ONLY the requested JSON object.
"""

    # 6. Call the LLM.
    response = request_verification_completion(
        client,
        model=settings.nvidia_model,
        messages=[
            {
                "role": "system",
                "content": system_prompt,
            },
            {
                "role": "user",
                "content": user_prompt,
            },
        ],
        max_tokens=1000,
        temperature=0.2,
    )

    # 7. Safely read the model response.
    if not response.choices:
        raise HTTPException(
            status_code=502,
            detail="The verification model returned no result. Please retry.",
        )

    raw_content = response.choices[0].message.content
    verification = parse_verification_response(raw_content)

    sources = build_sources(retrieved_chunks)
    status = verification["status"]
    confidence = verification["confidence"]
    reason = verification["reason"]

    persisted = persist_claim_verification(
        db=db,
        case_id=case_id,
        claim_text=claim_text,
        status=status,
        confidence=confidence,
        reason=reason,
        sources=sources,
        snapshot=snapshot,
    )

    return {
        "claim_id": persisted.id,
        "revision": persisted.revision,
        "status": status,
        "confidence": confidence,
        "reason": reason,
        "sources": sources,
    }