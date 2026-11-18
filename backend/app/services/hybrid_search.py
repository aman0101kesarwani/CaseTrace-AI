from dns import asyncquery
from sqlalchemy.orm import Session

from app.services.graph_search import graph_search
from app.services.keyword_search import keyword_search
from app.services.semantic_search import semantic_search


def _normalize_scores(results: list[dict], score_key: str) -> list[dict]:
    """
    Normalize scores to the range 0-1 within one retrieval result set.
    """

    if not results:
        return []

    scores = [float(result[score_key]) for result in results]
    minimum = min(scores)
    maximum = max(scores)

    if maximum == minimum:
        normalized_results = []

        for result in results:
            item = result.copy()
            item[f"{score_key}_normalized"] = 1.0
            normalized_results.append(item)

        return normalized_results

    normalized_results = []

    for result in results:
        item = result.copy()
        item[f"{score_key}_normalized"] = (
            float(result[score_key]) - minimum
        ) / (maximum - minimum)
        normalized_results.append(item)

    return normalized_results


def _rerank_results(
    results: list[dict],
    query: str,
) -> list[dict]:
    """
    Rerank hybrid retrieval results using lightweight lexical evidence.

    A small boost is applied when query terms occur in the retrieved
    chunk text. This improves ranking without introducing another
    model or external dependency.
    """

    query_terms = {
        term.strip().lower()
        for term in query.split()
        if term.strip()
    }

    reranked_results = []

    for result in results:
        text = (result.get("text") or "").lower()

        matched_terms = sum(
            1
            for term in query_terms
            if term in text
        )

        term_match_score = (
            matched_terms / len(query_terms)
            if query_terms
            else 0.0
        )

        rerank_score = (
            0.9 * result["hybrid_score"]
            + 0.1 * term_match_score
        )

        item = result.copy()
        item["matched_query_terms"] = matched_terms
        item["term_match_score"] = term_match_score
        item["rerank_score"] = rerank_score

        reranked_results.append(item)

    return sorted(
        reranked_results,
        key=lambda result: result["rerank_score"],
        reverse=True,
    )


def hybrid_search(
    db: Session,
    query: str,
    case_id: int,
    limit: int = 5,
    document_id: int | None = None,
    page_id: int | None = None,
) -> list[dict]:
    """
    Combine semantic/vector, keyword, and graph retrieval,
    then rerank the merged results.
    """

    candidate_limit = max(limit * 2, 10)

    semantic_results = semantic_search(
        db=db,
        query=query,
        case_id=case_id,
        limit=candidate_limit,
        document_id=document_id,
        page_id=page_id,
    )

    keyword_results = keyword_search(
        db=db,
        query=query,
        case_id=case_id,
        limit=candidate_limit,
        document_id=document_id,
        page_id=page_id,
    )

    graph_results = graph_search(
        query=query,
        case_id=case_id,
        limit=candidate_limit,
    )

    semantic_results = _normalize_scores(
        semantic_results,
        "similarity",
    )

    keyword_results = _normalize_scores(
        keyword_results,
        "keyword_score",
    )

    graph_results = _normalize_scores(
        graph_results,
        "graph_score",
    )

    graph_by_page: dict[int, float] = {}

    for result in graph_results:
        page_id = result["properties"].get("page_id")

        if page_id is not None:
            graph_by_page[page_id] = max(
                graph_by_page.get(page_id, 0.0),
                result["graph_score_normalized"],
            )

    merged: dict[int, dict] = {}

    for result in semantic_results:
        chunk_id = result["id"]

        merged[chunk_id] = {
            **result,
            "semantic_score": result["similarity"],
            "semantic_score_normalized": result["similarity_normalized"],
            "keyword_score": 0.0,
            "keyword_score_normalized": 0.0,
            "graph_score": 0.0,
            "graph_score_normalized": 0.0,
        }

    for result in keyword_results:
        chunk_id = result["id"]

        if chunk_id in merged:
            merged[chunk_id]["keyword_score"] = result["keyword_score"]
            merged[chunk_id]["keyword_score_normalized"] = (
                result["keyword_score_normalized"]
            )
        else:
            merged[chunk_id] = {
                **result,
                "semantic_score": 0.0,
                "semantic_score_normalized": 0.0,
                "keyword_score": result["keyword_score"],
                "keyword_score_normalized": result["keyword_score_normalized"],
                "graph_score": 0.0,
                "graph_score_normalized": 0.0,
            }

    for result in merged.values():
        page_id = result.get("page_id")
        graph_score_normalized = graph_by_page.get(page_id, 0.0)

        result["graph_score_normalized"] = graph_score_normalized
        result["graph_score"] = graph_score_normalized

        result["hybrid_score"] = (
            0.4 * result["semantic_score_normalized"]
            + 0.4 * result["keyword_score_normalized"]
            + 0.2 * result["graph_score_normalized"]
        )

    ranked_results = sorted(
        merged.values(),
        key=lambda result: result["hybrid_score"],
        reverse=True,
    )

    reranked_results = _rerank_results(
        ranked_results,
        query,
    )

    return reranked_results[:limit]
