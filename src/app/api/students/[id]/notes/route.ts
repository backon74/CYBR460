import { gateway } from "@/server/gateway/http";
import { listNotes, addNote } from "@/server/records";
import { StudentId, NoteBody } from "@/server/validation";

export const GET = gateway("notes.list", async (g) => listNotes(await g.to("records"), StudentId.parse(g.params.id)));
export const POST = gateway("notes.create", async (g) => {
  const { body } = await g.body(NoteBody);
  return addNote(await g.to("records"), StudentId.parse(g.params.id), body);
});
