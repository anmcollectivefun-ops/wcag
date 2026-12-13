BEGIN;
CREATE TABLE IF NOT EXISTS wcag_audit.domain_pages(domain_id uuid NOT NULL REFERENCES wcag_audit.domains(id),url text NOT NULL,status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','done','error')),result jsonb,error text,checked_at timestamptz,PRIMARY KEY(domain_id,url));
INSERT INTO wcag_audit.domain_pages(domain_id,url) SELECT id,origin||'/' FROM wcag_audit.domains ON CONFLICT DO NOTHING;
GRANT SELECT,INSERT,UPDATE ON wcag_audit.domain_pages TO wcag_backend;
COMMIT;