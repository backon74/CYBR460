import { gateway } from "@/server/gateway/http";
import { listAssignments, setAssignment } from "@/server/authz";
import { AssignmentBody } from "@/server/validation";

export const GET = gateway("assignments.list", async (g) => listAssignments(await g.to("authz")));
export const POST = gateway("assignments.set", async (g) => {
  const b = await g.body(AssignmentBody);
  await setAssignment(await g.to("authz"), b.advisorId, b.studentId, b.active);
  return { ok: true };
});
