import "server-only";
import { serviceClient } from "@/server/admin/admin-repository";
import { resultDocumentSchema } from "@/domain/result-document";
import { startPendingAnalysis } from "@/server/analysis/start-pending-analysis";
import { SupabaseQuickAnalysisRunRepository } from "@/server/analysis/supabase-quick-analysis-run-repository";
import { effectiveSubmissionStatus, submissionRow } from "@/domain/external-submission-admin";
import { type IntakeFields, type SubmissionAttachment } from "@/domain/external-submission";
import { createExternalOrder, sendExternalDelivery, type externalOrderInputSchema } from "./service";
import { officialExternalSender, recordSubmissionMail, sendSubmissionMail } from "./submission-mail";
import { showDirectSubmissionLink, submissionBucket, submissionPath } from "./submissions";
import type { z } from "zod";

const table = () => serviceClient().from("external_customer_submissions");
const safe = <T>(result: { data: T; error: unknown }) => {
  if (result.error) throw new Error("SUBMISSION_ADMIN_FAILED");
  return result.data;
};

export async function getSubmission(id: string) {
  return submissionRow.parse(safe(await table().select("*").eq("id", id).single()));
}

async function orderFor(id: string) {
  const db = serviceClient();
  const order = safe(await db.from("external_analysis_orders")
    .select("analysis_run_id,owner_user_id,email_status,email_message_id,analysis_runs!inner(status)").eq("id", id).maybeSingle());
  if (!order) return null;
  const run = Array.isArray(order.analysis_runs) ? order.analysis_runs[0] : order.analysis_runs;
  return { ...order, runStatus: String(run?.status ?? "") };
}

export async function listSubmissions(page: number, search: string, filter: string) {
  let query = serviceClient().from("external_customer_submission_index").select("*", { count: "exact" });
  if (search) {
    const pattern = "%" + search.replace(/[%_\\,"()*]/g, " ").trim() + "%";
    query = query.or(["buyer_name", "applicant_name", "email", "order_number"].map(field => field + ".ilike." + pattern).join(","));
  }
  if (filter) query = query.eq("status", filter);
  const rows = await query.order("created_at", { ascending: false }).order("id").range(page * 25, page * 25 + 24);
  const data = safe(rows) ?? [];
  const totals = safe(await serviceClient().rpc("external_submission_storage_bytes"));
  return { rows: data, total: rows.count ?? 0, bytes: Number(totals ?? 0), showDirectLink: await showDirectSubmissionLink() };
}

export async function submissionDetail(id: string) {
  const [row, order] = await Promise.all([getSubmission(id), orderFor(id)]);
  return { ...row, status: effectiveSubmissionStatus(row, order?.runStatus, order?.email_status),
    analysisRunId: order?.analysis_run_id ?? null };
}

export async function downloadSubmissionFile(id: string, kind: SubmissionAttachment["kind"]) {
  const row = await getSubmission(id);
  const file = row.attachments.find(item => item.kind === kind);
  if (!file || ["uploading", "deleting"].includes(row.status)) return null;
  const { data } = await serviceClient().storage.from(submissionBucket)
    .createSignedUrl(submissionPath(id, file.kind), 60, { download: file.name });
  return data?.signedUrl ?? null;
}

export async function editSubmission(id: string, input: IntakeFields & { adminNote: string; product: "QUICK" | "PRO" | "FINAL" | null; direction: string }) {
  const row = await getSubmission(id);
  if (!["pending", "verified", "cancelled"].includes(row.status)) throw new Error("INVALID_STATE");
  if (!input.coverLetter && !row.attachments.some(file => file.kind === "letter")) throw new Error("MISSING_LETTER");
  safe(await table().update({
    order_number: row.status === "pending" ? input.orderNumber : row.order_number, buyer_name: input.buyerName, applicant_name: input.applicantName, email: input.email,
    revision_type: input.revisionType, target_length: input.targetLength, cover_letter: input.coverLetter,
    posting_url: input.postingUrl, notes: input.notes, admin_note: input.adminNote, product: input.product, direction: input.direction,
  }).eq("id", id).eq("status", row.status).select("id").single());
}

export async function changeSubmissionStatus(id: string, action: "verify" | "cancel") {
  const row = await getSubmission(id);
  if (action === "verify") {
    if (row.status !== "pending") throw new Error("INVALID_STATE");
    if (!row.order_number) throw new Error("ORDER_NUMBER_REQUIRED");
    safe(await serviceClient().rpc("verify_external_customer_submission", { p_id: id }));
  } else {
    if (!["pending", "verified"].includes(row.status)) throw new Error("INVALID_STATE");
    safe(await table().update({status: "cancelled"}).eq("id", id).eq("status", row.status).select("id").single());
  }
}

export async function startSubmission(id: string, intake: z.infer<typeof externalOrderInputSchema>["intake"], paidAmountKrw?: number) {
  const row = await getSubmission(id);
  if (row.status === "queued") {
    const previous = await orderFor(id);
    if (previous) return { analysisRunId: previous.analysis_run_id, newlyQueued: false };
  }
  if (!["verified", "queued"].includes(row.status)) throw new Error("ORDER_NOT_VERIFIED");
  const claimedAt = new Date().toISOString();
  let claimQuery = table().update({ status: "queued", product: intake.product, revision_type: intake.writingMode, start_claimed_at: claimedAt })
    .eq("id", id).eq("status", row.status);
  if (row.status === "queued") {
    claimQuery = claimQuery.lt("start_claimed_at", new Date(Date.now() - 15 * 60000).toISOString());
  }
  const claim = await claimQuery.select("id").maybeSingle();
  // Only the request holding this timestamp may release the start claim.
  if (claim.error) throw new Error("SUBMISSION_START_FAILED");
  if (!claim.data) throw new Error("SUBMISSION_START_IN_PROGRESS");
  try {
    const order = await createExternalOrder({ id, intake, paidAmountKrw, autoEmail: false, confirmed: true,
      customerEmail: row.email, customerName: row.applicant_name, salesChannel: row.sales_channel, orderNumber: row.order_number });
    return { ...order, newlyQueued: true };
  } catch (error) {
    if (!await orderFor(id)) await table().update({ status: "verified", start_claimed_at: null }).eq("id", id).eq("status", "queued").eq("start_claimed_at", claimedAt);
    throw error;
  }
}

export async function beginSubmissionAnalysis(id: string, analysisRunId: string) {
  const order = await orderFor(id);
  if (!order || order.analysis_run_id !== analysisRunId || order.runStatus !== "PENDING") return;
  await startPendingAnalysis({ id: analysisRunId, ownerUserId: order.owner_user_id });
}

export async function reviewSubmission(id: string) {
  const order = await orderFor(id);
  if (!order || order.runStatus !== "COMPLETED") throw new Error("RESULT_NOT_READY");
  const result = safe(await serviceClient().from("analysis_results").select("result_data")
    .eq("analysis_run_id", order.analysis_run_id).eq("owner_user_id", order.owner_user_id).single());
  const document = resultDocumentSchema.parse(result?.result_data);
  const row = await getSubmission(id);
  return document.questions.map(question => ({
    id: question.id, title: question.title, answer: row.reviewed_answers?.[question.id] ?? question.revisedAnswer,
  }));
}

export async function retrySubmission(id: string) {
  const row = await getSubmission(id);
  const order = await orderFor(id);
  if (row.status === "deleting" || !order || order.runStatus !== "FAILED") throw new Error("RETRY_NOT_AVAILABLE");
  const repo = new SupabaseQuickAnalysisRunRepository(order.owner_user_id);
  try { await repo.prepareRetry(order.analysis_run_id); }
  catch { await repo.prepareOrphanRetry(order.analysis_run_id); }
  safe(await table().update({ status: "queued" }).eq("id", id).in("status", ["queued", "failed"]));
}

export async function deliverSubmission(id: string, answers?: Record<string, string>) {
  const row = await getSubmission(id);
  const order = await orderFor(id);
  if (!officialExternalSender() || !order || order.runStatus !== "COMPLETED" || row.status === "deleting" || !["queued","review","sent"].includes(row.status)) throw new Error("DELIVERY_UNAVAILABLE");
  if (answers) {
    const questions = await reviewSubmission(id);
    if (questions.length !== Object.keys(answers).length || questions.some(question => !Object.hasOwn(answers, question.id))) throw new Error("INVALID_REVIEW");
    safe(await table().update({ reviewed_answers: answers, reviewed_at: new Date().toISOString() })
      .eq("id", id).is("reviewed_at", null).in("status", ["queued", "review"]).select("id").single());
  } else if (!row.reviewed_at) {
    throw new Error("REVIEW_REQUIRED");
  }
  const delivered = await sendExternalDelivery(id, true, true);
  const current = await orderFor(id);
  if (delivered.status !== "SENDING") await recordSubmissionMail(id, "result", delivered.status, current?.email_message_id ?? undefined);
  if (delivered.status === "SENT") {
    safe(await table().update({ status: "sent", finished_at: row.finished_at ?? new Date().toISOString() }).eq("id", id).neq("status", "deleting"));
  }
  return delivered;
}

export async function supplementSubmission(id: string, message: string, requestId: string) {
  return sendSubmissionMail(id, "supplement", message, requestId);
}

export async function updateSubmissionContact(id: string, email: string, memo: string) {
  safe(await serviceClient().rpc("update_external_submission_contact", { p_id: id, p_email: email, p_admin_note: memo }));
}

export async function removeSubmissionAttachment(id: string, kind: SubmissionAttachment["kind"]) {
  const row = await getSubmission(id);
  const order = await orderFor(id);
  if (!["pending", "verified", "cancelled", "sent", "failed"].includes(row.status) &&
    !["FAILED", "COMPLETED"].includes(order?.runStatus ?? "")) throw new Error("INVALID_STATE");
  if (row.status === "deleting" || (kind === "letter" && !row.cover_letter && !order && row.status !== "cancelled")) throw new Error("MISSING_LETTER");
  if (!row.attachments.some(file => file.kind === kind)) return;
  safe(await serviceClient().storage.from(submissionBucket).remove([submissionPath(id, kind)]));
  safe(await serviceClient().rpc("detach_external_submission_file", { p_id: id, p_kind: kind }));
}

export async function deleteSubmission(id: string) {
  const row = await getSubmission(id);
  const order = await orderFor(id);
  if (["PENDING", "RUNNING"].includes(order?.runStatus ?? "") || order?.email_status === "SENDING" ||
    (row.status === "queued" && !order && Date.now() - Date.parse(row.start_claimed_at ?? row.created_at) < 15 * 60000) || (row.status === "uploading" && Date.now() - Date.parse(row.created_at) < 86400_000)) throw new Error("SUBMISSION_ACTIVE");
  safe(await table().update({ status: "deleting" }).eq("id", id).eq("status", row.status).select("id").single());
  safe(await serviceClient().storage.from(submissionBucket).remove(["letter", "reference"].map(kind => submissionPath(id, kind))));
  safe(await serviceClient().rpc("purge_external_submission", { p_id: id }));
}

export async function expireExternalSubmissions() {
  const now = Date.now();
  const olderThan = (days: number) => new Date(now - days * 86400_000).toISOString();
  const db = serviceClient();
  const rows = safe(await table().select("id").or(
    "status.eq.deleting,and(status.eq.uploading,created_at.lt." + olderThan(1) +
    "),and(status.eq.sent,finished_at.lt." + olderThan(30) + ")",
  ).order("created_at").limit(5));
  for (const row of rows ?? []) await deleteSubmission(String(row.id)).catch(() => console.error("external_submission_purge_failed"));
  safe(await db.from("external_submission_rate_buckets").delete().lt("hour_start", olderThan(2)));
  safe(await db.from("external_submission_transaction_records").delete().lt("verified_at", new Date(new Date(now).setUTCFullYear(new Date(now).getUTCFullYear() - 5)).toISOString()));
}
