import { isSameOrigin } from "@/server/http/request-guards";
import { after } from "next/server";
import { archiveLimit, documentLimit, publicIntake } from "@/domain/external-submission";
import { reserveSubmissionAttempt, saveSubmission, submissionsEnabled } from "@/server/external-orders/submissions";
import { sendSubmissionMail } from "@/server/external-orders/submission-mail";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const failure = (error: string, status: number) => json({ error }, status);

export async function POST(request: Request) {
  if (!submissionsEnabled()) return failure("DISABLED", 503);
  if (!isSameOrigin(request, true)) return failure("INVALID_REQUEST", 403);
  const size = Number(request.headers.get("content-length"));
  if (!Number.isSafeInteger(size) || size <= 0 || size > archiveLimit + documentLimit + 300_000) return failure("INVALID_FILE", 413);
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data;")) return failure("INVALID_REQUEST", 415);

  try {
    const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
    if (!await reserveSubmissionAttempt("ip", ip, 8)) return failure("TOO_MANY_REQUESTS", 429);
    const form = await request.formData().catch(() => null);
    if (!form) return failure("INVALID_REQUEST", 400);
    const raw = form.get("fields");
    let fields: unknown;
    try { fields = typeof raw === "string" ? JSON.parse(raw) : null; } catch { return failure("INVALID_REQUEST", 400); }
    const intake = publicIntake.safeParse(fields);
    const letter = form.get("letter");
    const reference = form.get("reference");
    if (!intake.success || !(letter instanceof File) || (reference !== null && !(reference instanceof File))) return failure("INVALID_REQUEST", 400);
    const result = await saveSubmission(intake.data.id, intake.data, letter, reference);
    if (result.isNew) after(() => sendSubmissionMail(result.id, "receipt").catch(() => {}));
    return json({ id: result.id, email: result.email, createdAt: result.createdAt }, 201);
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (code === "DUPLICATE") return failure(code, 409);
    if (["INVALID_LETTER_FILE", "INVALID_REFERENCE_FILE", "REFERENCE_FILE_COUNT_EXCEEDED", "REFERENCE_UNSUPPORTED_FILE_TYPE"].includes(code)) return failure(code, 400);
    if (code === "TOO_MANY_REQUESTS") return failure(code, 429);
    return failure("SAVE_FAILED", 502);
  }
}
