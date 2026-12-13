# Live demo script (about 8 minutes)

Before class: every presenter has signed in once and enrolled their authenticator. **Never sign in to `syeda.advisor`,
`syeda.registrar` or `syeda.auditor`**: the first person to sign in enrolls their own phone, so those three are left
for Dr. Shirazi. Rehearse with the `*.test` accounts. If one is enrolled by mistake, reset it from the Security console ("Someone lost their phone?")
or with `npm run mfa:reset`. During the demo, `000000` works at any code prompt. Open four browser profiles
(or one normal window plus private windows), one per role, and sign in ahead of time. Sessions last 15 minutes,
so sign in again just before your turn.

| # | Presenter | Account | What to show | Say |
| --- | --- | --- | --- | --- |
| 1 | Wasan | `wasan.test` | Overview: exam banner, timetable, calendar, degree progress; then My record: GPA by semester, path to graduation | "Students see only their own record. Contact details are encrypted at rest." |
| 2 | Wasan | same | Change the address to `/app/students/S24000587` | "Changing the ID is T01. The server returns the same 403 as for a student who doesn't exist, and logs it." (SR01) |
| 3 | Hana | `advisor.test` | Advisees list, open Yousif S., choose Correct on a graded course, submit | "Advisors propose; they have no route that writes a grade. The student ID is taken from the enrollment, not from the request." (SR02, SR03) |
| 4 | Hamza | `hamza.test` | Corrections, Approve, enter a fresh authenticator code | "A privileged action needs a fresh second factor even inside the session. The approval is an atomic claim, so ten parallel approvals give exactly one change." (SR03, SR08, TC29) |
| 5 | Hamza | `omar.test` | Corrections, Registrar queue, approve his own request | "Dual-role user, same person proposed it: refused. This was ARF-03 in our architecture review." |
| 6 | Wasan | student window | Grade history now shows the change with proposer and approver | "History is immutable, enforced by a database trigger." |
| 7 | Salman | `hana.test` | Security console, steps 1 and 2: alerts, Check the log, Pretend it was edited, Try to edit it for real | "Every event is chained with an HMAC. Editing any row breaks every later link. The database itself refuses updates." (SR04) |
| 8 | Salman | student, then auditor | Student opens five other records; auditor sees HIGH alert and escalation | "Detection and response: safe denial, alert, escalation record. A person decides; we don't auto-lock." (SR09) |
| 9 | Salman | auditor | Step 4, "What just happened": the plain-language feed of everything above | "H1 and H2 run live over our audit log. The enumeration rule closes the R5 gap from PR2." |
| 10 | Hana | auditor + private window | Step 3, "Break something on purpose": Sign-in service, Send a fake pass, then try to sign in | "Integration failure fails closed: 503, no session, nothing internal shown. The fault switches itself off." (SR07) |

Questions you may get, with evidence to point at:

- *Is it really microservices?* Logical services with service tokens and allow-lists in one deployment; the IdP is a real HTTP integration. Residual risk R1 explains the trade-off.
- *What if the database admin edits the log?* TC32 disables the trigger and edits a row; `/verify` still finds it. Tail deletion remains R3.
- *Why TOTP and not passkeys?* Course scope and a free stack; TOTP is phishable, recorded as R6.
- *Is any of this real student data?* No. Classmates appear as first name and initial, with consent; every grade and contact detail is generated (R15, PDPL Art. 8).
- *Why does 000000 work?* A labelled demo concession (R16) so visitors without an authenticator app can follow along. It is audited and switched off with one environment variable.
