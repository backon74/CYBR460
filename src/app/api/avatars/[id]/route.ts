import { gateway } from "@/server/gateway/http";
import { AVATARS } from "@/server/avatars";
import { SubjectId } from "@/server/validation";
import { notFound } from "@/server/errors";

/** Profile photos are personal data: served only to signed-in users, never cached publicly. */
export const GET = gateway("avatar", async (g) => {
  const id = SubjectId.parse(g.params.id);
  const b64 = AVATARS[id];
  if (!b64) throw notFound();
  return new Response(Buffer.from(b64, "base64"), {
    headers: { "content-type": "image/webp", "cache-control": "private, max-age=600", "x-content-type-options": "nosniff" },
  });
});
