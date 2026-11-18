import json

from openai import OpenAI
from sqlalchemy.orm import Session

from app.config import settings
from app.services.hybrid_search import hybrid_search
from app.services.claim_verification import verify_claim_against_sources


def extract_answer_claims(
    client: OpenAI,
    answer: str,
) -> list[str]:
    """
    Extract factual claims from a generated RAG answer.

    Returns a list of concise claims that can be individually
    verified against the retrieved case evidence.
    """

    if not answer or not answer.strip():
        return []

    system_prompt = """
You are a legal claim extraction assistant.

Extract the factual claims made in the supplied answer.

Rules:
1. Extract only factual claims.
2. Do not add facts that are not present in the answer.
3. Do not rewrite the meaning of a claim.
4. Split separate factual statements into separate claims.
5. Ignore citations such as [Document ID: 2, Page: 1].
6. Ignore opinions, instructions, questions, and disclaimers.
7. Return ONLY valid JSON.
8. The JSON must contain exactly one key named "claims".
9. "claims" must be an array of strings.

Example:

{
  "claims": [
    "The property was acquired by Rahul Sharma.",
    "A dispute arose regarding possession."
  ]
}
"""

    user_prompt = f"""
Generated answer:

{answer}

Extract the factual claims from this answer.
Return ONLY the requested JSON object.
"""

    response = client.chat.completions.create(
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
        max_tokens=500,
        temperature=0.0,
        extra_body={
            "reasoning": {
                "enabled": False,
            }
        },
    )

    raw_content = response.choices[0].message.content

    if not raw_content:
        return []

    try:
        result = json.loads(raw_content.strip())
    except json.JSONDecodeError:
        return []

    claims = result.get("claims", [])

    if not isinstance(claims, list):
        return []

    return [
        claim.strip()
        for claim in claims
        if isinstance(claim, str) and claim.strip()
    ]


def generate_rag_answer(
    db: Session,
    question: str,
    case_id: int,
    limit: int = 5,
) -> dict:
    """
    Generate a grounded answer for a case question.

    Flow:
        Question
            ↓
        Hybrid Retrieval
            ↓
        Relevant document chunks
            ↓
        NVIDIA Nemotron via OpenRouter
            ↓
        Answer + source information
    """

    # 1. Retrieve relevant chunks using hybrid retrieval.
    retrieved_chunks = hybrid_search(
        db=db,
        query=question,
        case_id=case_id,
        limit=limit,
    )

    # 2. Handle cases where no relevant evidence exists.
    if not retrieved_chunks:
        return {
            "answer": "I could not find relevant evidence in the documents for this question.",
            "sources": [],
        }

    # 3. Build grounded context from retrieved chunks.
    context_parts = []

    for index, chunk in enumerate(retrieved_chunks, start=1):
        context_parts.append(
            f"""
Evidence {index}
Document ID: {chunk["document_id"]}
Page: {chunk["page_number"]}
Chunk: {chunk["chunk_index"]}
Semantic Score: {chunk["semantic_score"]:.4f}
Keyword Score: {chunk["keyword_score"]:.4f}
Graph Score: {chunk["graph_score"]:.4f}
Hybrid Score: {chunk["hybrid_score"]:.4f}
Rerank Score: {chunk["rerank_score"]:.4f}

Text:
{chunk["text"]}
""".strip()
        )

    context = "\n\n---\n\n".join(context_parts)

    # 4. Create the LLM client.
    client = OpenAI(
        api_key=settings.nvidia_api_key,
        base_url=settings.nvidia_base_url,
    )

    # 5. Ground the model strictly in retrieved evidence.
    system_prompt = """
You are CaseFlow AI, a legal case document analysis assistant.

Answer the user's question using ONLY the retrieved evidence provided
by the system.

IMPORTANT CITATION RULES:
1. Never invent, renumber, or rename documents or evidence.
2. Never create citation labels such as "Evidence 1", "Evidence 2",
   "Document 1", "Document 2", etc.
3. The retrieved evidence already contains authoritative metadata:
   Document ID, Page, and Chunk.
4. When referring to evidence, use the exact metadata provided.
5. Use citations in this exact format:
   [Document ID: <id>, Page: <page>]
6. Do not cite information that is not present in the retrieved evidence.
7. Do not use outside knowledge.
8. If the retrieved evidence does not contain enough information to
   answer the question, clearly say so.
9. Be precise, concise, and factual.
10. Distinguish clearly between what the documents state and what cannot
    be established from the retrieved evidence.

This is an evidence-grounded retrieval task.
"""

    user_prompt = f"""
User question:

{question}

Retrieved case evidence:

{context}

Answer the question using only the retrieved evidence.
"""

    # 6. Call NVIDIA Nemotron through OpenRouter.
    response = client.chat.completions.create(
        model=settings.nvidia_model,
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        max_tokens=1000,
        temperature=0.2,
        extra_body={
            "reasoning": {
                "enabled": False,
            }
        },
    )

    answer = response.choices[0].message.content

    answer_claims = extract_answer_claims(
        client=client,
        answer=answer or "",
    )

    # 7. Return answer together with provenance.
    sources = [
        {
            "document_id": chunk["document_id"],
            "page_id": chunk["page_id"],
            "page_number": chunk["page_number"],
            "chunk_index": chunk["chunk_index"],
            "semantic_score": chunk["semantic_score"],
            "keyword_score": chunk["keyword_score"],
            "graph_score": chunk["graph_score"],
            "hybrid_score": chunk["hybrid_score"],
            "rerank_score": chunk["rerank_score"],
            "text": chunk["text"],
        }
        for chunk in retrieved_chunks
    ]

    claim_verifications = []

    for claim in answer_claims:
        verification = verify_claim_against_sources(
            db=db,
            claim_text=claim,
            case_id=case_id,
            retrieved_chunks=retrieved_chunks,
            relevance_score_key="rerank_score",
        )

        claim_verifications.append(
            {
                "claim": claim,
                **verification,
            }
        )

    return {
        "answer": answer,
        "sources": sources,
        "claims": answer_claims,
        "verifications": claim_verifications,
    }