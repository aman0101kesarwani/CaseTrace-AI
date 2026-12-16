BEGIN;

CREATE TABLE entity_graph_sync (
    entity_id INTEGER PRIMARY KEY
        REFERENCES entities(id) ON DELETE CASCADE,

    attempts INTEGER NOT NULL DEFAULT 0,

    last_error TEXT,

    updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,

    CONSTRAINT ck_entity_graph_sync_attempts
        CHECK (attempts >= 0)
);

COMMIT;
