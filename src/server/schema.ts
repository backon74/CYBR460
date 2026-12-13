/**
 * One Postgres schema per logical service (replaces PR2's one-SQLite-file-per-service).
 *   idp        simulated identity provider: credentials, MFA secrets (encrypted), recovery codes
 *   gateway    revoked tokens, login attempts (rate limiting / lockout)
 *   authz      advisor assignments (policy information for the PDP)
 *   records    students, courses, enrollments, advising, immutable grade history
 *   correction grade-correction requests and their state machine
 *   audit      hash-chained append-only event log, alerts, escalations
 *   ops        fault-injection flags for the resilience lab (auto-expiring), seed version
 */
export const SCHEMA_SQL: string[] = [
  `CREATE SCHEMA IF NOT EXISTS idp`,
  `CREATE SCHEMA IF NOT EXISTS gateway`,
  `CREATE SCHEMA IF NOT EXISTS authz`,
  `CREATE SCHEMA IF NOT EXISTS records`,
  `CREATE SCHEMA IF NOT EXISTS correction`,
  `CREATE SCHEMA IF NOT EXISTS audit`,
  `CREATE SCHEMA IF NOT EXISTS ops`,

  `CREATE TABLE IF NOT EXISTS idp.accounts (
     subject        text PRIMARY KEY CHECK (subject ~ '^([FS][0-9]{2}00[0-9]{4}|(ADV|REG|AUD)[0-9]{3})$'),
     username       text NOT NULL UNIQUE CHECK (username ~ '^[a-z][a-z0-9.]{2,40}$'),
     display_name   text NOT NULL,
     honorific      text,
     roles          text[] NOT NULL,
     email          text NOT NULL,
     password_hash  text NOT NULL,
     mfa_enabled    boolean NOT NULL DEFAULT false,
     mfa_secret_enc text,
     mfa_pending_enc text,
     mfa_enrolled_at timestamptz,
     recovery_hashes jsonb NOT NULL DEFAULT '[]'::jsonb,
     last_totp_step bigint NOT NULL DEFAULT 0,
     disabled       boolean NOT NULL DEFAULT false,
     created_at     timestamptz NOT NULL DEFAULT now(),
     last_login_at  timestamptz
   )`,

  `CREATE TABLE IF NOT EXISTS gateway.revoked_tokens (
     jti text PRIMARY KEY, expires_at timestamptz NOT NULL, revoked_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS gateway.login_attempts (
     id bigserial PRIMARY KEY, bucket text NOT NULL, ok boolean NOT NULL, at timestamptz NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS login_attempts_bucket_at ON gateway.login_attempts (bucket, at)`,

  `CREATE TABLE IF NOT EXISTS authz.assignments (
     advisor_id text NOT NULL, student_id text NOT NULL, active boolean NOT NULL DEFAULT true,
     assigned_at timestamptz NOT NULL DEFAULT now(), assigned_by text NOT NULL,
     revoked_at timestamptz, revoked_by text,
     PRIMARY KEY (advisor_id, student_id))`,

  `CREATE TABLE IF NOT EXISTS records.students (
     id text PRIMARY KEY CHECK (id ~ '^[FS][0-9]{2}00[0-9]{4}$'),
     program text NOT NULL, year_level int NOT NULL CHECK (year_level BETWEEN 1 AND 5),
     entry_term text NOT NULL, phone_enc text, personal_email_enc text)`,
  `CREATE TABLE IF NOT EXISTS records.courses (
     code text PRIMARY KEY CHECK (code ~ '^[A-Z]{4}[0-9]{3}$'), title text NOT NULL, credits int NOT NULL CHECK (credits BETWEEN 1 AND 6))`,
  `CREATE TABLE IF NOT EXISTS records.enrollments (
     id text PRIMARY KEY, student_id text NOT NULL REFERENCES records.students(id),
     course_code text NOT NULL REFERENCES records.courses(code), term text NOT NULL, term_order int NOT NULL,
     grade text CHECK (grade IS NULL OR grade IN ('A','A-','B+','B','B-','C+','C','C-','D+','D','F')),
     updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (student_id, course_code, term))`,
  `CREATE TABLE IF NOT EXISTS records.grade_history (
     id bigserial PRIMARY KEY, enrollment_id text NOT NULL REFERENCES records.enrollments(id),
     correction_id text NOT NULL UNIQUE, old_grade text NOT NULL, new_grade text NOT NULL,
     requested_by text NOT NULL, approved_by text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS records.advising_requests (
     id text PRIMARY KEY, student_id text NOT NULL REFERENCES records.students(id), advisor_id text NOT NULL,
     topic text NOT NULL, message text NOT NULL, status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','answered','closed')),
     response text, responded_at timestamptz, created_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS records.advising_notes (
     id text PRIMARY KEY, student_id text NOT NULL REFERENCES records.students(id), advisor_id text NOT NULL,
     body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`,

  `CREATE TABLE IF NOT EXISTS correction.requests (
     id text PRIMARY KEY CHECK (id ~ '^[a-f0-9]{32}$'),
     enrollment_id text NOT NULL, student_id text NOT NULL, course_code text NOT NULL, term text NOT NULL,
     current_grade text NOT NULL, proposed_grade text NOT NULL, justification text NOT NULL,
     requested_by text NOT NULL,
     status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approving','approved','rejected','failed')),
     decided_by text, decided_at timestamptz, decision_reason text,
     created_at timestamptz NOT NULL DEFAULT now(),
     CHECK (current_grade <> proposed_grade))`,
  `CREATE UNIQUE INDEX IF NOT EXISTS one_open_correction_per_enrollment
     ON correction.requests (enrollment_id) WHERE status IN ('pending','approving')`,

  `CREATE TABLE IF NOT EXISTS audit.events (
     seq bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), request_id text NOT NULL,
     actor text NOT NULL, actor_role text, action text NOT NULL, outcome text NOT NULL,
     target text, details jsonb NOT NULL DEFAULT '{}'::jsonb, ip text,
     prev_hash text NOT NULL, hash text NOT NULL UNIQUE)`,
  `CREATE INDEX IF NOT EXISTS audit_events_actor_at ON audit.events (actor, at)`,
  `CREATE INDEX IF NOT EXISTS audit_events_action_at ON audit.events (action, at)`,
  `CREATE TABLE IF NOT EXISTS audit.alerts (
     id text PRIMARY KEY, rule text NOT NULL, severity text NOT NULL CHECK (severity IN ('LOW','MEDIUM','HIGH')),
     actor text NOT NULL, status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','acknowledged','resolved')),
     event_count int NOT NULL, distinct_targets int NOT NULL DEFAULT 0,
     first_seen timestamptz NOT NULL, last_seen timestamptz NOT NULL,
     summary text NOT NULL, suggested_action text NOT NULL,
     updated_by text, updated_at timestamptz, note text, created_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS audit.escalations (
     id bigserial PRIMARY KEY, alert_id text NOT NULL REFERENCES audit.alerts(id),
     addressed_to text NOT NULL, message text NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`,

  `CREATE TABLE IF NOT EXISTS ops.faults (
     target text PRIMARY KEY CHECK (target IN ('idp','pdp','audit')),
     mode text NOT NULL, set_by text NOT NULL, expires_at timestamptz NOT NULL)`,

  `CREATE TABLE IF NOT EXISTS ops.meta (key text PRIMARY KEY, value text NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ops.notifications (
     id bigserial PRIMARY KEY, user_id text NOT NULL, kind text NOT NULL, title text NOT NULL, body text NOT NULL,
     data jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now(), read_at timestamptz)`,
  `CREATE INDEX IF NOT EXISTS notifications_user ON ops.notifications (user_id, created_at DESC)`,

  // ---- Integrity controls enforced by the database itself (defence in depth, SR04 / SR08) ----
  `CREATE OR REPLACE FUNCTION audit.block_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN RAISE EXCEPTION 'audit.events is append-only (% blocked)', TG_OP USING ERRCODE = '42501'; END $$`,
  `DROP TRIGGER IF EXISTS events_append_only ON audit.events`,
  `CREATE TRIGGER events_append_only BEFORE UPDATE OR DELETE ON audit.events FOR EACH ROW EXECUTE FUNCTION audit.block_mutation()`,
  `DROP TRIGGER IF EXISTS events_no_truncate ON audit.events`,
  `CREATE TRIGGER events_no_truncate BEFORE TRUNCATE ON audit.events FOR EACH STATEMENT EXECUTE FUNCTION audit.block_mutation()`,

  `CREATE OR REPLACE FUNCTION records.block_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN RAISE EXCEPTION 'grade_history is immutable (% blocked)', TG_OP USING ERRCODE = '42501'; END $$`,
  `DROP TRIGGER IF EXISTS grade_history_immutable ON records.grade_history`,
  `CREATE TRIGGER grade_history_immutable BEFORE UPDATE OR DELETE ON records.grade_history FOR EACH ROW EXECUTE FUNCTION records.block_history_mutation()`,

  // A decided correction can never change again (state machine terminal states).
  `CREATE OR REPLACE FUNCTION correction.lock_decided() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
     IF OLD.status IN ('approved','rejected','failed') THEN
       RAISE EXCEPTION 'correction % already decided', OLD.id USING ERRCODE = '42501';
     END IF;
     IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'corrections cannot be deleted' USING ERRCODE = '42501'; END IF;
     RETURN NEW;
   END $$`,
  `DROP TRIGGER IF EXISTS requests_lock_decided ON correction.requests`,
  `CREATE TRIGGER requests_lock_decided BEFORE UPDATE OR DELETE ON correction.requests FOR EACH ROW EXECUTE FUNCTION correction.lock_decided()`,
];

/** Statements for --reset (development / demo refresh only). Triggers are dropped with the schemas. */
export const RESET_SQL = [
  `DROP SCHEMA IF EXISTS ops CASCADE`,
  `DROP SCHEMA IF EXISTS audit CASCADE`,
  `DROP SCHEMA IF EXISTS correction CASCADE`,
  `DROP SCHEMA IF EXISTS records CASCADE`,
  `DROP SCHEMA IF EXISTS authz CASCADE`,
  `DROP SCHEMA IF EXISTS gateway CASCADE`,
  `DROP SCHEMA IF EXISTS idp CASCADE`,
];
