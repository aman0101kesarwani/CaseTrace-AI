from app.database.neo4j import get_neo4j_driver


def graph_search(
    query: str,
    case_id: int,
    limit: int = 5,
) -> list[dict]:
    """
    Search case-scoped Neo4j graph nodes using lexical matching.

    Each non-empty query term is matched independently against
    relevant graph node properties. Nodes matching more query
    terms receive a higher graph score.
    """
    query_terms = [
        term.strip().lower()
        for term in query.split()
        if term.strip()
    ]

    if not query_terms:
        return []

    driver = get_neo4j_driver()

    cypher = """
        MATCH (n)
        WHERE n.case_id = $case_id
          AND any(
              term IN $query_terms
              WHERE
                  toLower(coalesce(n.name, '')) CONTAINS term
                  OR toLower(coalesce(n.claim_text, '')) CONTAINS term
                  OR toLower(coalesce(n.event_type, '')) CONTAINS term
                  OR toLower(coalesce(n.description, '')) CONTAINS term
                  OR toLower(coalesce(n.file_name, '')) CONTAINS term
          )
        WITH n,
             [
                 term IN $query_terms
                 WHERE
                     toLower(coalesce(n.name, '')) CONTAINS term
                     OR toLower(coalesce(n.claim_text, '')) CONTAINS term
                     OR toLower(coalesce(n.event_type, '')) CONTAINS term
                     OR toLower(coalesce(n.description, '')) CONTAINS term
                     OR toLower(coalesce(n.file_name, '')) CONTAINS term
             ] AS matched_terms
        WITH n,
             matched_terms,
             toFloat(size(matched_terms)) / size($query_terms) AS graph_score
        RETURN
            n.postgres_id AS postgres_id,
            labels(n) AS labels,
            properties(n) AS properties,
            graph_score
        ORDER BY graph_score DESC, postgres_id
        LIMIT $limit
    """

    with driver.session() as session:
        result = session.run(
            cypher,
            case_id=case_id,
            query_terms=query_terms,
            limit=limit,
        )

        return [
            {
                "postgres_id": record["postgres_id"],
                "labels": record["labels"],
                "properties": record["properties"],
                "graph_score": float(record["graph_score"]),
            }
            for record in result
        ]