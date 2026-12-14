-- CaseFlow AI
-- Migration 001: Case ownership integrity
-- Existing NULL ownership is intentionally preserved.
-- Execute using psql --single-transaction -v ON_ERROR_STOP=1.

SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';

LOCK TABLE public.users IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.cases IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN

    IF EXISTS (
        SELECT 1
        FROM public.cases c
        LEFT JOIN public.users u
            ON u.id = c.owner_id
        WHERE c.owner_id IS NOT NULL
          AND u.id IS NULL
    ) THEN

        RAISE EXCEPTION
            'Orphan case owners exist; migration aborted';

    END IF;

END
$$;

ALTER TABLE public.cases
    ADD CONSTRAINT fk_cases_owner_id_users
    FOREIGN KEY (owner_id)
    REFERENCES public.users(id)
    ON DELETE RESTRICT;

CREATE INDEX ix_cases_owner_id
    ON public.cases USING btree (owner_id);

DO $$
BEGIN

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.cases'::regclass
          AND conname = 'fk_cases_owner_id_users'
          AND contype = 'f'
          AND confrelid = 'public.users'::regclass
          AND confdeltype = 'r'
          AND convalidated
    ) THEN

        RAISE EXCEPTION
            'Case ownership foreign key verification failed';

    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_indexes
        WHERE schemaname = 'public'
          AND tablename = 'cases'
          AND indexname = 'ix_cases_owner_id'
    ) THEN

        RAISE EXCEPTION
            'Case ownership index verification failed';

    END IF;

    RAISE NOTICE
        'PASS: Case ownership constraints verified';

END
$$;
