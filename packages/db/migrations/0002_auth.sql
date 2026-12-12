-- Sign-in (Better Auth), 12 Dec 2026. Kept in its own schema, used only by the server's sign-in code.
-- Ids are uuids, and every sign-in account is mirrored into public.users with the same id, so the rest of
-- Rakancode (memberships, roles, change history) refers to one person id.
CREATE SCHEMA auth;

CREATE TABLE auth."user" (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL,
  email           text NOT NULL UNIQUE,
  email_verified  boolean NOT NULL DEFAULT false,
  image           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE auth.session (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES auth."user"(id) ON DELETE CASCADE,
  token       text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  ip_address  text,
  user_agent  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_session_by_user ON auth.session (user_id);

CREATE TABLE auth.account (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                   uuid NOT NULL REFERENCES auth."user"(id) ON DELETE CASCADE,
  account_id                text NOT NULL,
  provider_id               text NOT NULL,          -- credential | google | hub (OIDC)
  access_token              text,
  refresh_token             text,
  id_token                  text,
  access_token_expires_at   timestamptz,
  refresh_token_expires_at  timestamptz,
  scope                     text,
  password                  text,                    -- hashed by Better Auth
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_account_by_user ON auth.account (user_id);

CREATE TABLE auth.verification (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identifier  text NOT NULL,
  value       text NOT NULL,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Mirror sign-in accounts into public.users (acting as that person, so row-level security allows it).
CREATE FUNCTION auth.mirror_user() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('app.user_id', NEW.id::text, true);
  INSERT INTO public.users (id, email, name) VALUES (NEW.id, lower(NEW.email), NEW.name)
    ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, name = EXCLUDED.name;
  RETURN NEW;
END $$;
CREATE TRIGGER mirror_user AFTER INSERT OR UPDATE OF email, name ON auth."user"
  FOR EACH ROW EXECUTE FUNCTION auth.mirror_user();
