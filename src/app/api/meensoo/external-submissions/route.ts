import { isSameOrigin } from "@/server/http/request-guards";
import { after } from "next/server";
import { sendSubmissionMail } from "@/server/external-orders/submission-mail";
import { z } from "zod";
import { isAdminRequest } from "@/server/admin/admin-session";
import { externalOrdersEnabled, externalOrderInputSchema } from "@/server/external-orders/service";
import { setDirectSubmissionLink, submissionsEnabled } from "@/server/external-orders/submissions";
import { directionSchema, intakeFields, submissionStatus } from "@/domain/external-submission";
import {
  beginSubmissionAnalysis, changeSubmissionStatus, deleteSubmission, deliverSubmission, downloadSubmissionFile, editSubmission, listSubmissions,
  removeSubmissionAttachment, retrySubmission, reviewSubmission, startSubmission, submissionDetail, supplementSubmission, updateSubmissionContact,
} from "@/server/external-orders/submission-admin";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" } });
const kind = z.enum(["letter", "reference"]);
const editable = intakeFields.extend({
  adminNote: z.string().trim().max(4000),
  product: z.enum(["QUICK","PRO","FINAL"]).nullable(),
  direction: directionSchema,
});
const actions = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), id: z.uuid(), intake: z.unknown(), paidAmountKrw: z.number().int().min(0).max(100_000_000).optional() }),
  z.object({ action: z.enum(["verify", "cancel", "retry", "resend"]), id: z.uuid() }),
  z.object({ action: z.literal("edit"), id: z.uuid(), input: editable }),
  z.object({ action: z.literal("contact"), id: z.uuid(), email: z.email().max(254), adminNote: z.string().trim().max(4000) }),
  z.object({ action: z.literal("supplement"), id: z.uuid(), message: z.string().trim().min(1).max(2000), requestId: z.uuid() }),
  z.object({ action: z.literal("send"), id: z.uuid(), answers: z.record(z.string(), z.string().trim().min(1).max(30_000)) }),
  z.object({ action: z.literal("remove-file"), id: z.uuid(), kind }),
  z.object({ action: z.literal("link-settings"), showDirectLink: z.boolean() }),
  z.object({ action: z.literal("delete"), ids: z.array(z.uuid()).min(1).max(25) }),
]);

export async function GET(request: Request) {
  if (!isAdminRequest(request)) return json({ error: "UNAUTHORIZED" }, 401);
  if (!submissionsEnabled()) return json({ error: "DISABLED" }, 503);
  const params = new URL(request.url).searchParams;
  try {
    const rawId = params.get("id");
    if (rawId) {
      const id = z.uuid().parse(rawId);
      if (params.has("file")) {
        const url = await downloadSubmissionFile(id, kind.parse(params.get("file")));
        return url ? new Response(null, { status: 302, headers: { Location: url, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } }) : json({ error: "FILE_NOT_FOUND" }, 404);
      }
      if (params.has("review")) return json({ questions: await reviewSubmission(id) });
      return json({ row: await submissionDetail(id) });
    }
    const page = z.coerce.number().int().min(0).max(100000).parse(params.get("page") ?? 0);
    const rawStatus = params.get("status");
    return json(await listSubmissions(page, (params.get("search") ?? "").slice(0, 120).trim(), rawStatus ? submissionStatus.parse(rawStatus) : ""));
  } catch {
    return json({ error: "READ_FAILED" }, 400);
  }
}

export async function POST(request: Request) {
  if (!isAdminRequest(request)) return json({ error: "UNAUTHORIZED" }, 401);
  if (!isSameOrigin(request, true)) return json({ error: "INVALID_ORIGIN" }, 403);
  if (!submissionsEnabled()) return json({ error: "DISABLED" }, 503);
  const parsed = actions.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "INVALID_REQUEST" }, 400);
  const input = parsed.data;
  try {
    if (input.action === "delete") {
      const failed: string[] = [];
      for (const id of new Set(input.ids)) {
        try { await deleteSubmission(id); } catch { failed.push(id); }
      }
      return json({ failed }, failed.length ? 409 : 200);
    }
    if (input.action === "link-settings") {
      await setDirectSubmissionLink(input.showDirectLink);
      return json({ ok: true });
    }
    const { id } = input;
    switch (input.action) {
      case "verify":
      case "cancel": await changeSubmissionStatus(id, input.action); break;
      case "edit": await editSubmission(id, input.input); break;
      case "contact": await updateSubmissionContact(id, input.email, input.adminNote); break;
      case "remove-file": await removeSubmissionAttachment(id, input.kind); break;
      case "retry": await retrySubmission(id); break;
      case "start": {
        if (!externalOrdersEnabled()) return json({ error: "ENGINE_DISABLED" }, 503);
        const intake = externalOrderInputSchema.shape.intake.safeParse(input.intake);
        if (!intake.success || intake.data.writingMode === "CREATE") return json({ error: "INVALID_REQUEST" }, 400);
        const result = await startSubmission(id, intake.data, input.paidAmountKrw);
        if (result.newlyQueued) {
          after(async () => {
            await Promise.all([
              beginSubmissionAnalysis(id, result.analysisRunId).catch(() => console.error("External submission immediate start failed. The analysis scheduler will retry.")),
              sendSubmissionMail(id, "started").catch(() => console.error("External submission start email could not be recorded")),
            ]);
          });
        }
        return json({ analysisRunId: result.analysisRunId });
      }
      case "send": return json(await deliverSubmission(id, input.answers));
      case "resend": return json(await deliverSubmission(id));
      case "supplement": return json({ status: await supplementSubmission(id, input.message, input.requestId) });
    }
    return json({ ok: true });
  } catch (caught) {
    const code = caught instanceof Error && /^[A-Z_]+$/.test(caught.message) ? caught.message : "SUBMISSION_ACTION_FAILED";
    return json({ error: code }, 409);
  }
}
