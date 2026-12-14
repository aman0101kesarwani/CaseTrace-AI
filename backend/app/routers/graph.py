from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.auth_dependencies import get_current_user
from app.authorization import require_case_access
from app.database.connection import get_db
from app.database.neo4j import get_neo4j_driver
from app.models.claim import Claim
from app.models.claim_graph_sync import ClaimGraphSync
from app.models.evidence import Evidence
from app.models.document_chunk import DocumentChunk

router = APIRouter(
    prefix="/api/graph",
    tags=["Knowledge Graph"],
    dependencies=[Depends(get_current_user)],
)


@router.get("/{case_id}")
def get_case_graph(
    case_id: int,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    """
    Return the Neo4j knowledge graph for a case.

    The graph contains nodes and relationships synchronized
    from PostgreSQL.
    """

    require_case_access(
        case_id,
        db,
        current_user,
    )

    driver = get_neo4j_driver()

    with driver.session() as session:
        result = session.run(
            """
            MATCH (n)
            WHERE n.case_id = $case_id

            OPTIONAL MATCH (n)-[r]->(m)
            WHERE m.case_id = $case_id

            RETURN
                collect(
                    DISTINCT {
                        id: elementId(n),
                        postgres_id: n.postgres_id,
                        labels: labels(n),
                        properties: properties(n)
                    }
                ) AS nodes,

                collect(
                    DISTINCT CASE
                        WHEN r IS NOT NULL
                        THEN {
                            id: elementId(r),
                            type: type(r),
                            source: elementId(startNode(r)),
                            target: elementId(endNode(r)),
                            postgres_id: r.postgres_id,
                            properties: properties(r)
                        }
                    END
                ) AS relationships
            """,
            case_id=case_id,
        )

        record = result.single()

    if not record:
        return {
            "case_id": case_id,
            "nodes": [],
            "relationships": [],
        }

    relationships = [
        relationship
        for relationship in record["relationships"]
        if relationship is not None
    ]

    # Use one PostgreSQL statement to capture current claim
    # state and pending synchronization consistently.
    claim_rows = (
        db.query(
            Claim.id,
            Claim.revision,
            Claim.claim_text,
            Claim.status,
            Claim.confidence,
            Claim.reason,
            ClaimGraphSync.claim_id.label("pending_id"),
            Evidence.id.label("evidence_id"),
            Evidence.document_chunk_id,
            Evidence.relevance_score,
            Evidence.evidence_type,
            DocumentChunk.page_id,
        )
        .outerjoin(
            ClaimGraphSync,
            ClaimGraphSync.claim_id == Claim.id,
        )
        .outerjoin(
            Evidence,
            (Evidence.claim_id == Claim.id)
            & (Evidence.claim_revision == Claim.revision),
        )
        .outerjoin(
            DocumentChunk,
            DocumentChunk.id == Evidence.document_chunk_id,
        )
        .filter(Claim.case_id == case_id)
        .all()
    )

    current_claims = {}
    current_evidence = {}

    for row in claim_rows:

        current_claims[row.id] = row

        if row.evidence_id is not None:
            current_evidence[row.evidence_id] = row

    safe_nodes = []
    claim_nodes = {}
    page_nodes = {}

    for node in record["nodes"]:

        labels = node["labels"]

        if "Claim" in labels:

            row = current_claims.get(
                node["postgres_id"]
            )

            if row is None:
                continue

            properties = dict(node["properties"])

            graph_revision = properties.get(
                "revision", 1
            )

            pending = (
                row.pending_id is not None
                or graph_revision != row.revision
                or properties.get("claim_text") != row.claim_text
                or properties.get("status") != row.status
                or properties.get("confidence") != row.confidence
                or properties.get("reason") != row.reason
            )

            # PostgreSQL is authoritative even during graph outages.
            properties.update({
                "revision": row.revision,
                "claim_text": row.claim_text,
                "status": row.status,
                "confidence": row.confidence,
                "reason": row.reason,
                "graph_sync_pending": pending,
            })

            node = {
                **node,
                "properties": properties,
            }

            claim_nodes[node["id"]] = (
                row.id,
                pending,
            )

        if "DocumentPage" in labels:

            page_nodes[node["id"]] = node["postgres_id"]

        safe_nodes.append(node)

    valid_node_ids = {
        node["id"] for node in safe_nodes
    }

    safe_relationships = []

    for relationship in relationships:

        if (
            relationship["source"] not in valid_node_ids
            or relationship["target"] not in valid_node_ids
        ):
            continue

        if relationship["type"] == "SUPPORTED_BY":

            claim_info = claim_nodes.get(
                relationship["source"]
            )

            row = current_evidence.get(
                relationship["postgres_id"]
            )

            properties = relationship["properties"]

            if (
                claim_info is None
                or claim_info[1]
                or row is None
                or row.id != claim_info[0]
                or page_nodes.get(
                    relationship["target"]
                ) != row.page_id
                or properties.get(
                    "claim_revision", 1
                ) != row.revision
                or properties.get("case_id") != case_id
                or properties.get(
                    "document_chunk_id"
                ) != row.document_chunk_id
                or properties.get(
                    "relevance_score"
                ) != row.relevance_score
                or properties.get(
                    "evidence_type"
                ) != row.evidence_type
            ):
                continue

        safe_relationships.append(relationship)

    return {
        "case_id": case_id,
        "nodes": safe_nodes,
        "relationships": safe_relationships,
    }