# Security evidence for the final report

Run date of the evidence below: 13 December 2026, local build of commit at the top of `main`.
Planned checks are marked **planned**; everything else was executed and its raw output is in `evidence/`.

## 1. What changed since Progress Report 2

| Area | PR2 prototype | Final build | Effect on PR2 residual risks |
| --- | --- | --- | --- |
| Stack | Python 3.13, FastAPI, 6 processes, SQLite files | Next.js 16 / TypeScript, 6 logical services in one deployment, Postgres (one schema per service) | R7 reduced (managed Postgres, Neon) |
| User tokens | RS256, PyJWT | EdDSA (Ed25519), `jose`, algorithm pinned, JWKS endpoint | unchanged design intent |
| Authentication | Password only | Password + TOTP (RFC 6238) at the IdP, recovery codes, MFA claim required by the gateway | **R6 reduced**: MFA now exists; IdP still simulated |
| Privileged actions | Session only | Step-up: a fresh TOTP code for every correction decision and MFA reset | new control |
| Revocation | Gateway memory | Shared `gateway.revoked_tokens` table | **R4 closed** |
| Login throttling | In-memory, reset on restart | `gateway.login_attempts` table shared by all instances; MFA attempts throttled too | **R8 closed** |
| Detection | 5 denials / 10 min | Plus 3 distinct students / 10 min (enumeration) and failures-then-success (T1110) | **R5 closed** (TC38) |
| Field encryption | Fernet | AES-256-GCM with pinned 16-byte tag, HKDF-derived per-purpose keys | D08 fixed |
| Browser | Security headers | Plus nonce-based CSP with `strict-dynamic`, `frame-ancestors 'none'` | new control |
| Tooling | Bandit, pip-audit, ZAP and SonarQube planned | ESLint + security plugin, Semgrep, npm audit, Dependabot, GitHub Actions CI, ZAP workflow, SonarCloud config | R10 reduced, R11 tooling ready |

## 2. Traceability matrix

| Threat and impact | Requirement, priority | Design control | Implementation | Test / review and actual result | Residual |
| --- | --- | --- | --- | --- | --- |
| T01 student reads another student's record; privacy breach | SR01, Critical | PDP ownership rule on every read; identical 403 for missing and forbidden | `authz.ts` `evaluate`, `records.ts` `getRecord` | TC01, TC02, TC21, P03 (16 requests, 0 leaks): executed, passed | R1 |
| T02 advisor reads an unassigned student; improper disclosure | SR02, High | Active-assignment check per request; immediate revocation | `authz.ts` `isAssigned`, `setAssignment` | TC03, TC04, TC08: executed, passed | none identified |
| T03 unauthorised or self-approved grade change; wrong record | SR03, Critical | Registrar-only + separation of duties + step-up TOTP | `authz.ts`, `correction.ts` `decideCorrection`, `gateway/auth.ts` `requireStepUp` | TC05, TC06, TC09, TC27 (incl. TC36 invalid step-up): executed, passed | R12 |
| T04 audit log edited or deleted; lost accountability | SR04, High | HMAC chain, append-only triggers, privileged events fail closed | `audit.ts` `emit`, `verifyChain`; `schema.ts` triggers | TC22, TC23, TC26, TC32 (real edit with triggers disabled is detected): executed, passed | R3 |
| T05 credential guessing or forged token; account takeover | SR05, High | EdDSA pinned, 900 s, MFA claim, revocation, DB-backed throttling | `gateway/idpClient.ts`, `gateway/session.ts`, `gateway/ratelimit.ts`, `idp.ts` | TC11–TC14, TC34, TC35, TC37, P10, P12: executed, passed | R12, R14 |
| T06 injection or malformed input; data corruption | SR06, High | Strict schemas, allow-lists, size limit, parameterised SQL | `validation.ts`, `gateway/http.ts`, `db.ts` | TC15–TC18, P04, P05, P08, Semgrep: executed, passed | R13 |
| T07 IdP outage or bad reply; denial or bypass | SR07, High | Fail closed on outage, timeout, malformed body, bad signature | `gateway/idpClient.ts` `callIdp`, `verifyIssued` | TC19 (4 modes), TC20, P09: executed, passed | R6 |
| T03, T04 replayed or concurrent approvals; duplicate change | SR08, Critical | Atomic claim, re-validation, UNIQUE correction id, immutable history | `correction.ts`, `records.ts` `applyCorrection`, `schema.ts` | TC07, TC28, TC29 (10 parallel: 1 succeeds, 9 get 409): executed, passed | none identified |
| T01–T03 probing goes unnoticed | SR09, High | Detector inside the audit transaction; escalation record | `audit.ts` `detect`, `raise` | TC24, TC25, TC38; hunt H1/H2: executed, passed | R5 closed |
| T08 forged internal call bypasses the gateway | SR10, High | 60 s per-caller service tokens, receiver allow-lists, grade writes from correction only | `svc.ts`, `records.ts` `onlyCorrection` | TC10: executed, passed | R1, R2 |
| T09 contact data or TOTP secrets read from a stolen database | Design control | AES-256-GCM, keys never stored in the database | `crypto.ts`, `config.ts` | TC30, TC40: executed, passed | R9 |
| T10 secrets written to logs | Design control | Key-based redaction before hashing | `audit.ts` `redact` | TC23: executed, passed | none identified |
| T11 (new) gateway tricked into sending IdP credentials elsewhere | Design control | IdP URL from configuration, never from Host | `config.ts` `idpBaseUrl` | TC39: executed, passed | none identified |

## 3. Executed tests

`npm test` on 23 Dec 2026: **54 passed, 0 failed** (3 files, about 9 s). Raw output `evidence/test_output.txt`, JUnit `evidence/junit.xml`.
TC31 operational result: p50 about 7 ms, p95 about 13 ms for an authorised record read (in-process, local).

| ID | SR | Case | Result |
| --- | --- | --- | --- |
| TC01 | SR01 | Student reads own record | 200 |
| TC02 | SR01 | Student changes the ID; and a non-existent ID | 403, body identical for both, no data, denial logged |
| TC03 | SR02 | Assigned vs unassigned advisor | 200 / 403 |
| TC04 | SR02 | Assignment revoked, then read and stale approval | 403; approval 409, grade unchanged |
| TC05 | SR03 | Advisor approves via API and via direct service call | 403 at gateway; 403 at PDP |
| TC06 | SR03 | Dual-role user approves own request | 403 `separation_of_duties` |
| TC07 | SR03, SR08 | Registrar rejects | grade unchanged, reason stored |
| TC08 | SR02, SR06 | Unassigned advisor proposes; extra `studentId` field | 403; 422 |
| TC09 | SR03 | Student on 8 staff routes | 403 each |
| TC10 | SR10 | Missing, wrong-audience, non-allow-listed service tokens; gateway calling grade write | rejected each time |
| TC11 | SR05 | Fresh token | exp − iat = 900, amr = pwd, otp |
| TC12 | SR05 | Missing, oversized, altered, forged, expired, alg:none | all rejected with distinct reasons |
| TC13 | SR05 | 5 wrong passwords then right one; unknown username | 401 ×5 then 429 for both (no enumeration) |
| TC14 | SR05 | Cookie flags; CSRF header missing; foreign Origin; reuse after logout | HttpOnly Secure SameSite=Strict; 403; 403; 401 `token_revoked` |
| TC15 | SR06 | Error bodies | generic, no echo, `no-store` |
| TC16 | SR06 | Malformed IDs | 403 / 422, never 5xx |
| TC17 | SR06 | Wrong types, bad grade, 20 KB body, broken JSON | 422 / 413, nothing stored |
| TC18 | SR06 | Quotes and SQL-like text in a note | stored verbatim as data |
| TC19 | SR07 | IdP outage, timeout, malformed, forged | 503 each, no cookie, all four reasons audited |
| TC20 | SR07 | IdP control/client endpoints without secrets | 401 |
| TC21 | SR01 | PDP outage during read | 403 (deny), 200 after recovery |
| TC22 | SR04 | Audit outage during submission | 503, request voided, grade unchanged |
| TC23 | SR04 | Events exist; scan for passwords, JWTs, TOTP secrets | present; none found |
| TC24 | SR09 | 4 denials / 5th denial / 6 spread over 12.5 min | no alert / alert / no alert |
| TC25 | SR09 | 5 cross-student reads | HIGH alert, count 5, 1 escalation |
| TC26 | SR04 | Non-auditors read audit | 403 |
| TC27 | all | End to end incl. invalid step-up (TC36) | 401 then 200; student sees new grade and history |
| TC28 | SR08 | History fields; replay; duplicate open request; UPDATE on history | complete; 409; 409; refused by trigger |
| TC29 | SR08 | 10 parallel approvals | 1 success, 9 × 409, one history row |
| TC30 | T09 | Database inspection | contact and TOTP secrets `v1.` ciphertext; scrypt hashes; recovery codes hashed |
| TC31 | Ops | 60 reads | p95 < 1000 ms (13 ms) |
| TC32 | SR04 | UPDATE/DELETE audit rows; simulated edit; real edit with triggers disabled | refused; detected at #5; detected at #3 |
| TC33 | SR05 | RFC 6238 Appendix B vectors, drift window | all match |
| TC34 | SR05 | Same TOTP code twice | second use 401 |
| TC35 | SR05 | Recovery code twice | 200 then 401 |
| TC37 | SR05 | Valid signature but no second factor | `token_without_mfa`, 401 |
| TC38 | SR09 | 3 distinct students | enumeration alert, no SR09 alert |
| TC39 | T11 | Forged Host header on login | normal behaviour, IdP URL unaffected |
| TC40 | T09 | Truncated GCM tag, modified ciphertext | rejected (regression for D08) |
| TC41 | R16 | Demo code 000000 at enrollment, sign-in and step-up while the switch is on | accepted; session amr = pwd, demo; uses audited as `demo_code` |
| TC42 | R16 | Same with `DEMO_MFA_BYPASS=off` | 000000 refused; existing demo sessions rejected (401) |
| TC44 | Ops | Graduation plan with many failed courses (regression for D12) | packs retakes five per term, no crash |
| TC43 | Privacy | Notifications go only to the people concerned; a user cannot read or mark another user's | student, advisor, registrar and auditor each get only their own; foreign IDs ignored |
| TC45 | SR11 | Five wrong step-up codes, then the right one (regression for D13) | 401 ×5 then 429; request still pending; `auth.stepup_locked` audited |

## 4. Static and dynamic analysis

| Tool and version | Configuration | Findings | Triage and action | Evidence |
| --- | --- | --- | --- | --- |
| Semgrep 1.189.0 | `p/typescript p/nextjs p/secrets p/jwt` | 1 blocking: `gcm-no-tag-length` in `crypto.ts` decrypt | **Confirmed** (a truncated tag could be accepted, enabling forgery). Fixed as D08: tag length pinned to 16 on cipher and decipher, length check. Retest: 0 findings, TC40 added | `semgrep_before_remediation.txt`, `semgrep_after_remediation.txt` |
| ESLint 10 + eslint-plugin-security | recommended | 8 errors (unused import, unknown rule reference, prefer-const, `any` in tests), 20 warnings `detect-object-injection` (23 after the probe scripts were added) | Errors fixed (`eslint_after_remediation.txt`: 0 errors). All the warnings are false positives: every flagged index is a compile-time union type (role, rule, receiver), a constant table, or a value already validated by a regex/enum; none takes an attacker-chosen key. Kept as warnings so new cases stay visible | `eslint_before_remediation.txt` |
| npm audit (npm 10.9) | `--omit=dev` and full | 0 vulnerabilities | none needed; Dependabot weekly + CI gate at `high` | `npm_audit_prod.txt`, `npm_audit_all.txt` |
| Own DAST probe `scripts/dast-probe.mjs` | 12 probes, synthetic probe account only | 12/12 passed locally | see table below; to be re-run against the Vercel URL for the report | `dast_probe_local.txt` |
| OWASP ZAP baseline | `.github/workflows/zap.yml` | **planned** (run against the deployed URL) | expected informational: `style-src 'unsafe-inline'` (R13) | — |
| SonarQube (SonarCloud) | `sonar-project.properties` | **planned** | — | — |

DAST probes P01–P12: anonymous access (13 routes → 401), student on staff routes (10 → 403), IDOR sweep (16 → 0 leaks),
injection and fuzzing (20 → no 5xx, no reflection), stored XSS (422), method tampering (405), headers and cookie flags,
malformed and mass-assignment JSON (422), IdP without secrets (401), password guessing (401 ×5 then 429), CSRF (403),
TOTP guessing (401 ×5 then 429).

## 5. Defect log (continues PR2's D01–D07)

| ID | Found by | Defect | Fix | Retest |
| --- | --- | --- | --- | --- |
| D08 | Semgrep | AES-GCM decrypt did not pin the authentication tag length | `authTagLength: 16` and explicit length check | Semgrep 0 findings; TC40 passes |
| D09 | Test TC34 (first run) | Token `iat` came from `new Date()` and `exp` from `Date.now()`; the gateway's lifetime check could disagree with the IdP | IdP computes both from one timestamp | TC11, TC34 pass |
| D10 | Visual review | Audit-log filter controls stretched to full width; mobile cards overflowed the sheet | separate field style without `w-full`; grid children `min-width: 0` | screenshots re-checked |
| D11 | Test TC18 (first run) | `=` was not in the free-text allow-list, so ordinary notes such as "1=1" were refused | allow-list extended with `= * _ [ ]` (still no `< > { } \` or backtick) | TC18 passes |
| D13 | Code review | Step-up codes had no attempt limit, so a stolen registrar session could keep guessing | Five wrong codes in 5 minutes lock step-up for that account | TC45 fails before the fix and passes after it |

## 6. Residual risks

| ID | Risk | L | I | Status and production fix |
| --- | --- | --- | --- | --- |
| R1 | Logical services share one process and one database connection; a code-execution bug in one reaches the others | Low | High | Accepted for the demo. Split into separate deployments with per-schema database roles |
| R2 | Service tokens are HS256 keys derived from one root secret | Low | High | Asymmetric service identities or mTLS / service mesh |
| R3 | Deleting the newest audit rows is not detectable by the chain alone | Low | High | Publish the chain head to an external store on a schedule (the auditor UI already shows it) |
| R4 | Revocation checked only at the gateway | — | — | **Closed**: shared revocation table |
| R5 | Slow enumeration under the alert threshold | — | — | **Closed** by the enumeration rule (TC38); a single slow probe of 2 students still goes unalerted |
| R6 | Simulated IdP; no phishing-resistant MFA | Medium | High | Real OIDC provider with WebAuthn/passkeys; TOTP remains phishable |
| R7 | Single database | Low | Medium | Neon provides replicated storage; add point-in-time recovery policy |
| R8 | In-memory rate limiter | — | — | **Closed**: database-backed |
| R9 | Root secret held in Vercel environment variables | Medium | High | Secret manager / KMS with rotation |
| R10 | Supply chain (Next.js, jose, zod, Neon driver) | Low | High | Pinned exact versions, lockfile, npm audit in CI, Dependabot |
| R11 | ZAP and SonarQube not yet run | Medium | Medium | Workflows and config committed; run before submission |
| R12 | Demo accounts share the password `password`; whoever signs in first enrolls MFA (trust on first use) | High | High | Accepted for the classroom demo only. Production: per-user activation links, identity proofing, a password policy (length plus breached-password check) |
| R13 | CSP allows inline styles (`style-src 'unsafe-inline'`) | Low | Low | Hash-based style CSP once the UI framework supports it |
| R14 | Per-IP throttling trusts `x-forwarded-for` (set by Vercel's edge; spoofable if self-hosted without a proxy) | Low | Medium | Use the platform's verified client IP header |
| R15 | Classmates' first names and last initials appear next to synthetic grades | Low | Low | Consent obtained; last names removed; records only visible after sign-in |
| R16 | Demo switch: the fixed code 000000 is accepted as a second factor, so with R12 the second factor is effectively off for anyone who knows a username | High | High | Accepted during the presentation only, audited as `demo_code`, and the gateway rejects demo sessions once `DEMO_MFA_BYPASS=off`. Turn it off after the demo |

## 7. Legal and ethical decisions reflected in the build

| Decision | Basis | Where |
| --- | --- | --- |
| Only synthetic grades, contact details and events; names used with the class's agreement | Bahrain PDPL (Law 30/2018) Art. 8; ACM Code 1.6 | `seed.ts`, footer notice, `/guide` |
| All simulated attack traffic is attributed to a fictional probe account (STU1099), never to a real classmate | ACM Code 1.2 (avoid harm), 1.6 | `seed.ts`, `dast-probe.mjs` |
| Contact details encrypted and shown only to the student and current advisor, not the registrar | PDPL data minimisation and security duties | `records.ts` `getRecord` |
| Audit events hold identifiers and outcomes, never grades, contact data or credentials | Accountability balanced against privacy (OWASP Logging Cheat Sheet) | `audit.ts` `redact` |
| No personal photos are used; every account shows initials | Minimisation for personal images | `components/ui.tsx` `Avatar` |
| Classmates are shown by first name and last initial only; usernames and e-mail addresses follow the same pattern | PDPL data minimisation | `seed.ts` |
| Fault injection and the DAST probe run only against our own deployment, and faults expire after two minutes | Authorised testing; ACM Code 2.8 | `faults.ts`, `zap.yml` |
