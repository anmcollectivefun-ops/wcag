BEGIN;
CREATE TABLE IF NOT EXISTS wcag_audit.domains(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),account_id uuid NOT NULL REFERENCES wcag_auth.accounts(id),origin text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(account_id,origin));
ALTER TABLE wcag_audit.scans ADD COLUMN IF NOT EXISTS domain_id uuid REFERENCES wcag_audit.domains(id);
INSERT INTO wcag_audit.domains(account_id,origin) SELECT DISTINCT account_id,substring(url from '^https?://[^/]+') FROM wcag_audit.scans WHERE url ~ '^https?://[^/]+' ON CONFLICT(account_id,origin) DO NOTHING;
UPDATE wcag_audit.scans s SET domain_id=d.id FROM wcag_audit.domains d WHERE s.domain_id IS NULL AND s.account_id=d.account_id AND substring(s.url from '^https?://[^/]+')=d.origin;
CREATE INDEX IF NOT EXISTS scans_domain_created_idx ON wcag_audit.scans(domain_id,created_at DESC);
CREATE TABLE IF NOT EXISTS wcag_audit.contrast_runs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),domain_id uuid NOT NULL REFERENCES wcag_audit.domains(id),created_at timestamptz NOT NULL DEFAULT now(),result jsonb NOT NULL);
GRANT SELECT, INSERT ON wcag_audit.domains,wcag_audit.contrast_runs TO wcag_backend;
COMMIT;