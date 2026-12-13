BEGIN;
CREATE SCHEMA wcag_auth;
CREATE SCHEMA wcag_core;
CREATE TYPE wcag_auth.platform_role AS ENUM ('CLIENT','AUDITOR','SUPER_ADMIN');
CREATE TYPE wcag_core.member_role AS ENUM ('ADMIN','MEMBER');
CREATE TABLE wcag_auth.accounts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 email text NOT NULL UNIQUE CHECK (email = lower(btrim(email))),
 password_hash text NOT NULL,
 display_name text NOT NULL,
 role wcag_auth.platform_role NOT NULL DEFAULT 'CLIENT',
 email_verified_at timestamptz,
 disabled_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE wcag_auth.sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES wcag_auth.accounts(id) ON DELETE CASCADE,
 token_hash text NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz,
 CHECK (expires_at > created_at)
);
CREATE INDEX sessions_account_idx ON wcag_auth.sessions(account_id);
CREATE INDEX sessions_expiry_idx ON wcag_auth.sessions(expires_at);
CREATE TABLE wcag_auth.action_tokens (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES wcag_auth.accounts(id) ON DELETE CASCADE,
 purpose text NOT NULL CHECK (purpose IN ('VERIFY_EMAIL','RESET_PASSWORD')),
 token_hash text NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 used_at timestamptz,
 CHECK (expires_at > created_at)
);
CREATE INDEX action_tokens_account_idx ON wcag_auth.action_tokens(account_id);
CREATE TABLE wcag_core.organizations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL,
 nip text CHECK (nip IS NULL OR nip ~ '^[0-9]{10}$'),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE wcag_core.memberships (
 organization_id uuid NOT NULL REFERENCES wcag_core.organizations(id) ON DELETE CASCADE,
 account_id uuid NOT NULL REFERENCES wcag_auth.accounts(id) ON DELETE CASCADE,
 role wcag_core.member_role NOT NULL DEFAULT 'MEMBER',
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (organization_id, account_id)
);
CREATE INDEX memberships_account_idx ON wcag_core.memberships(account_id);
CREATE TABLE wcag_core.websites (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid REFERENCES wcag_core.organizations(id) ON DELETE CASCADE,
 owner_account_id uuid REFERENCES wcag_auth.accounts(id) ON DELETE CASCADE,
 url text NOT NULL CHECK (url ~ '^https?://'),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((organization_id IS NULL) <> (owner_account_id IS NULL))
);
CREATE INDEX websites_org_idx ON wcag_core.websites(organization_id);
CREATE INDEX websites_owner_idx ON wcag_core.websites(owner_account_id);
CREATE TABLE wcag_auth.security_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 actor_id uuid REFERENCES wcag_auth.accounts(id) ON DELETE SET NULL,
 event_type text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 details jsonb NOT NULL DEFAULT '{}'::jsonb
);
COMMIT;
