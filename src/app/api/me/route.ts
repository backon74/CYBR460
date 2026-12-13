import { gateway } from "@/server/gateway/http";
import { db } from "@/server/db";
import { AVATARS } from "@/server/avatars";
import { ownRecentEvents } from "@/server/audit";

export const GET = gateway("me", async (g) => {
  const s = g.session!;
  const [acct] = await db.query<{ username: string; email: string; mfa_enrolled_at: string | null; last_login_at: string | null }>(
    "SELECT username, email, mfa_enrolled_at, last_login_at FROM idp.accounts WHERE subject = $1",
    [s.sub],
  );
  return {
    id: s.sub,
    name: s.name,
    honorific: s.honorific,
    roles: s.roles,
    expiresAt: s.exp,
    amr: s.amr,
    username: acct?.username,
    email: acct?.email,
    mfaEnrolledAt: acct?.mfa_enrolled_at,
    hasAvatar: s.sub in AVATARS,
    recentSignIns: await ownRecentEvents(await g.to("audit")),
  };
});
