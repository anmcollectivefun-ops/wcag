BEGIN;
CREATE SCHEMA IF NOT EXISTS wcag_audit;
CREATE TABLE IF NOT EXISTS wcag_audit.scans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES wcag_auth.accounts(id),
 url text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 result jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS scans_created_idx ON wcag_audit.scans(created_at DESC);
GRANT USAGE ON SCHEMA wcag_audit TO wcag_backend;
GRANT SELECT, INSERT ON wcag_audit.scans TO wcag_backend;
COMMIT;
