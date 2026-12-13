/** Operator break-glass: re-arm MFA enrollment for one account. Usage: npm run mfa:reset -- <username> */
import { db } from "../src/server/db";

async function main() {
  const username = process.argv[2];
  if (!username || !/^[a-z][a-z0-9.]{2,40}$/.test(username)) throw new Error("usage: npm run mfa:reset -- <username>");
  const r = await db.query(
    `UPDATE idp.accounts SET mfa_enabled = false, mfa_secret_enc = NULL, mfa_pending_enc = NULL, recovery_hashes = '[]'::jsonb, last_totp_step = 0
      WHERE username = $1 RETURNING subject`,
    [username],
  );
  console.log(r.length ? `MFA reset for ${username}; they will enroll again at next sign-in.` : "No such account.");
}
main().then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1); });
