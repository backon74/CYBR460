# Deploying SRAS (Vercel + Neon Postgres)

About five minutes. Everything below is free-tier.

## 1. Import the repository

1. Go to <https://vercel.com/new> and sign in with the GitHub account `backon74`.
2. Choose **Import** next to `backon74/CYBR460`. Framework preset: **Next.js** (detected). Leave the build command as is (`npm run build`, which creates the schema, seeds synthetic data, then builds).
3. **Before** clicking Deploy, open **Environment Variables** and add:

| Name | Value |
| --- | --- |
| `APP_MASTER_SECRET` | 64 random hex characters (root of the key hierarchy). Generate with `openssl rand -hex 32`. |
| `DEMO_PASSWORD` | The shared password for every demo account (the demo uses `password`). |
| `DEMO_MFA_BYPASS` | Optional. Leave unset during the demo so `000000` works at every code prompt; set to `off` afterwards. |

4. Click **Deploy**. The first build will warn that `DATABASE_URL` is missing; that is expected.

## 2. Add the database

1. In the new project, open **Storage → Create Database → Neon (Serverless Postgres)** and accept Neon's terms.
2. Connect it to the project for all environments. Vercel adds `DATABASE_URL` automatically.
3. Go to **Deployments**, open the latest one, and choose **Redeploy**. The build log should show `[setup-db] driver: neon` and `seed: {"seeded":true,...}`.

## 3. Check it

- Open `https://<your-project>.vercel.app/guide` and `/login`.
- Optional: from your laptop, `BASE=https://<your-project>.vercel.app DEMO_PASSWORD=... npm run probe` runs the 12 dynamic probes against the live site.
- Optional: in GitHub, **Actions → OWASP ZAP baseline → Run workflow** with the same URL.

## Resetting demo data

Each build compares the database's seed version with `SEED_VERSION` in `src/server/seed.ts`. When they differ
(after a data-model change), the build drops and reseeds the demo database, which also clears authenticator
enrollments. Otherwise the data is left alone. To start over, run locally with the Neon connection string:

```bash
DATABASE_URL='postgres://...' npm run db:reset
```

(This deletes the audit log too. Do not do it between a demo and the report screenshots you need.)

If someone loses their authenticator, sign in as `auditor.test`, `hana.test` or `syeda.auditor`, use "Someone lost their phone?" on the Security console to reset their
two-step sign-in, or run `DATABASE_URL='...' npm run mfa:reset -- <username>`.

## Notes

- `IDP_BASE_URL` is optional. By default the gateway calls the identity provider on the project's production domain. It is never taken from the request's Host header.
- Keep Vercel's default Deployment Protection (previews only). If you protect production too, the gateway cannot reach the IdP endpoint and sign-in fails closed.
