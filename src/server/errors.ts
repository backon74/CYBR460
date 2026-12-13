/** Errors that are safe to show: a status, a stable code and a fixed message. Never the input, never a stack trace. */
export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    public publicMessage: string,
  ) {
    super(code);
  }
}
export const forbidden = () =>
  new AppError(403, "forbidden", "You don't have access to this. If you think you should, contact the registrar.");
export const notFound = () => new AppError(404, "not_found", "That item doesn't exist.");
export const conflict = (msg: string) => new AppError(409, "conflict", msg);
export const unavailable = (msg = "This service is temporarily unavailable. Nothing was changed. Try again shortly.") =>
  new AppError(503, "service_unavailable", msg);
