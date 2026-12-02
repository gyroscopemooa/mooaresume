import { z } from "zod";
import { attachmentList, directionSchema, submissionQuestionLimits, submissionStatus } from "@/domain/external-submission";

export const submissionRow = z.object({
  id: z.uuid(), sales_channel: z.string(), order_number: z.string(), buyer_name: z.string(), applicant_name: z.string(),
  email: z.email(), revision_type: z.enum(["BUILD", "POLISH"]), target_length: z.number().nullable(), question_limits: submissionQuestionLimits.default({}),
  reported_purchase_name: z.string().nullable().default(null), reported_paid_amount_krw: z.number().int().nullable().default(null),
  cover_letter: z.string(), posting_url: z.string(), notes: z.string(), admin_note: z.string(),
  product: z.enum(["QUICK", "PRO", "FINAL"]).nullable(), direction: directionSchema, status: submissionStatus,
  attachments: attachmentList, created_at: z.iso.datetime({ offset: true }), finished_at: z.string().nullable(),
  start_claimed_at: z.string().nullable(), reviewed_at: z.string().nullable(), reviewed_answers: z.record(z.string(), z.string()).nullable(),
  mail_history: z.array(z.object({kind: z.string(), status: z.string(), at: z.string(), messageId: z.string().optional()})),
});
export type SubmissionRow = z.infer<typeof submissionRow>;

export function effectiveSubmissionStatus(row: Pick<SubmissionRow, "status">, runStatus?: string, mailStatus?: string) {
  if (!["queued", "running", "review", "failed", "sent"].includes(row.status)) return row.status;
  if (runStatus === "COMPLETED") return mailStatus === "SENT" ? "sent" : "review";
  if (runStatus === "RUNNING") return "running";
  if (runStatus === "FAILED") return "failed";
  return row.status;
}
