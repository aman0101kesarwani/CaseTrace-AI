BEGIN;

SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';

LOCK TABLE claims, evidence, human_claim_reviews
IN ACCESS EXCLUSIVE MODE;

ALTER TABLE claims
    ADD COLUMN revision INTEGER NOT NULL DEFAULT 1,
    ADD CONSTRAINT ck_claims_revision_positive
        CHECK (revision >= 1);

ALTER TABLE evidence
    ADD COLUMN claim_revision INTEGER NOT NULL DEFAULT 1,
    ADD CONSTRAINT ck_evidence_revision_positive
        CHECK (claim_revision >= 1);

ALTER TABLE human_claim_reviews
    ADD COLUMN claim_revision INTEGER NOT NULL DEFAULT 1,
    ADD CONSTRAINT ck_human_review_revision_positive
        CHECK (claim_revision >= 1);

CREATE INDEX ix_evidence_claim_revision
    ON evidence (claim_id, claim_revision);

CREATE INDEX ix_human_reviews_claim_revision
    ON human_claim_reviews (claim_id, claim_revision);

CREATE TABLE claim_corrections (
    id SERIAL PRIMARY KEY,

    claim_id INTEGER NOT NULL
        REFERENCES claims(id) ON DELETE CASCADE,

    corrected_by INTEGER
        REFERENCES users(id) ON DELETE SET NULL,

    field_name VARCHAR(100) NOT NULL,
    original_value TEXT NOT NULL,
    corrected_value TEXT NOT NULL,

    original_revision INTEGER NOT NULL,
    corrected_revision INTEGER NOT NULL,

    previous_status VARCHAR(30),
    previous_confidence DOUBLE PRECISION,
    previous_reason TEXT,

    corrected_at TIMESTAMP WITHOUT TIME ZONE
        NOT NULL DEFAULT now(),

    CONSTRAINT ck_claim_correction_revision
        CHECK (
            original_revision >= 1
            AND corrected_revision = original_revision + 1
        ),

    CONSTRAINT uq_claim_correction_revision
        UNIQUE (claim_id, corrected_revision)
);

CREATE INDEX ix_claim_corrections_claim_id
    ON claim_corrections (claim_id);

CREATE TABLE claim_graph_sync (
    claim_id INTEGER PRIMARY KEY
        REFERENCES claims(id) ON DELETE CASCADE,

    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,

    updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,

    CONSTRAINT ck_claim_graph_sync_attempts
        CHECK (attempts >= 0)
);

COMMIT;
