import { z } from "zod";

/** Server-side input validation (SR06, T06). Strict objects reject unknown fields (mass assignment). */
export const GRADES = ["A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "F"] as const;
export const GRADE_POINTS: Record<string, number> = {
  A: 4, "A-": 3.7, "B+": 3.3, B: 3, "B-": 2.7, "C+": 2.3, C: 2, "C-": 1.7, "D+": 1.3, D: 1, F: 0,
};

export const StudentId = z.string().regex(/^[FS]\d{2}00\d{4}$/);
export const AdvisorId = z.string().regex(/^ADV\d{3}$/);
export const SubjectId = z.string().regex(/^([FS]\d{2}00\d{4}|ADV\d{3}|REG\d{3}|AUD\d{3})$/);
export const CorrectionId = z.string().regex(/^[a-f0-9]{32}$/);
export const EnrollmentId = z.string().regex(/^[a-f0-9]{24}$/);
export const AlertId = z.string().regex(/^ALR-[A-F0-9]{8}$/);
export const Grade = z.enum(GRADES);

// Free text: letters in any script, digits, whitespace and ordinary punctuation. Angle brackets,
// backticks, braces and backslashes are refused outright (no markup can be stored).
const FREE_TEXT = /^[\p{L}\p{M}\p{N}\s.,;:'"!?()\-/&%+#@=*_[\]]*$/u;
export const freeText = (min: number, max: number) =>
  z.string().trim().min(min).max(max).regex(FREE_TEXT, "contains characters that are not allowed");

export const Username = z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9.]{2,40}$/);
export const TotpCode = z.string().regex(/^\d{6}$/);
export const RecoveryCode = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);

export const LoginBody = z.strictObject({ username: Username, password: z.string().min(1).max(128) });
export const MfaBody = z.strictObject({ code: z.union([TotpCode, RecoveryCode]) });
export const EnrollConfirmBody = z.strictObject({ code: TotpCode });
export const CorrectionBody = z.strictObject({
  enrollmentId: EnrollmentId,
  expectedCurrentGrade: Grade,
  proposedGrade: Grade,
  justification: freeText(20, 600),
});
export const DecisionBody = z.strictObject({
  decision: z.enum(["approve", "reject"]),
  reason: freeText(0, 400).optional(),
  code: TotpCode,
});
export const NoteBody = z.strictObject({ body: freeText(3, 1000) });
export const AdvisingBody = z.strictObject({ topic: freeText(3, 80), message: freeText(10, 1000) });
export const AdvisingResponseBody = z.strictObject({ response: freeText(3, 1000) });
export const AssignmentBody = z.strictObject({ advisorId: AdvisorId, studentId: StudentId, active: z.boolean() });
export const AlertUpdateBody = z.strictObject({ status: z.enum(["acknowledged", "resolved"]), note: freeText(0, 300) });
export const FaultBody = z.strictObject({
  target: z.enum(["idp", "pdp", "audit"]),
  mode: z.enum(["outage", "timeout", "malformed", "forged", "off"]),
});
export const MfaResetBody = z.strictObject({ subject: SubjectId, code: TotpCode });
export const TamperBody = z.strictObject({ seq: z.number().int().positive().max(1e9) });
