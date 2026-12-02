import "server-only";
import type { z } from "zod";
import { createHmac } from "node:crypto";
import { serviceClient } from "@/server/admin/admin-repository";
import { intakeConsentVersion, type publicIntake } from "@/domain/external-submission";
import { externalOrderSigningSecret } from "./token";
import { validateSubmissionFile } from "./submission-files";

export const submissionBucket = "external-submission-files";
export const submissionPath = (id: string, kind: string) => id + "/" + kind;
export const submissionsEnabled = () => process.env.EXTERNAL_SUBMISSIONS_ENABLED === "true" && externalOrderSigningSecret().length >= 32;

export async function reserveSubmissionAttempt(scope: string, value: string, max: number) {
  const key = createHmac("sha256", externalOrderSigningSecret()).update(scope + ":" + value).digest("hex");
  const { data, error } = await serviceClient().rpc("reserve_external_submission", { p_key: key, p_limit: max });
  if (error) throw new Error("RATE_LIMIT_UNAVAILABLE");
  return data === true;
}

export async function saveSubmission(id: string, fields: z.infer<typeof publicIntake>, letter: File | null, reference: File | null) {
  const db = serviceClient();
  const { data: prior, error: lookupError } = await db.from("external_customer_submissions")
    .select("id,email,created_at,status").eq("id", id).maybeSingle();
  if (lookupError) throw new Error("SAVE_FAILED");
  if (prior) {
    if (prior.email !== fields.email || prior.status === "uploading" || prior.status === "deleting") throw new Error("DUPLICATE");
    return { id: prior.id, email: fields.email, createdAt: prior.created_at, isNew: false };
  }
  if (!await reserveSubmissionAttempt("email", fields.email.toLowerCase(), 3)) throw new Error("TOO_MANY_REQUESTS");
  const files = [];
  for (const { file, kind } of [{ file: letter, kind: "letter" }, { file: reference, kind: "reference" }] as const) {
    if (!file) continue;
    const info = await validateSubmissionFile(file, kind).catch((error: unknown) => {
      if (kind === "reference" && error instanceof Error && error.message === "REFERENCE_FILE_COUNT_EXCEEDED") throw error;
      throw new Error(kind === "letter" ? "INVALID_LETTER_FILE" : "INVALID_REFERENCE_FILE");
    });
    files.push({ file, info });
  }
  const attachments = files.map(file => file.info);
  const { data, error } = await db.from("external_customer_submissions").insert({
    id, sales_channel: fields.salesChannel, order_number: fields.orderNumber, buyer_name: fields.buyerName,
    applicant_name: fields.applicantName, email: fields.email, revision_type: fields.revisionType,
    reported_purchase_name: fields.reportedPurchaseName || null, reported_paid_amount_krw: fields.reportedPaidAmountKrw,
    target_length: fields.targetLength, question_limits: fields.questionLimits, cover_letter: fields.coverLetter, posting_url: fields.postingUrl,
    notes: fields.notes, consent_version: intakeConsentVersion, attachments,
  }).select("created_at").single();
  if (error) throw new Error(error.code === "23505" ? "DUPLICATE" : "SAVE_FAILED");
  const storage = db.storage.from(submissionBucket);
  try {
    for (const { file, info } of files) {
      const uploaded = await storage.upload(submissionPath(id, info.kind), file.slice(0, file.size, "application/octet-stream"));
      if (uploaded.error) throw new Error("SAVE_FAILED");
    }
    const saved = await db.from("external_customer_submissions").update({ status: "pending" }).eq("id", id).eq("status", "uploading");
    if (saved.error) throw new Error("SAVE_FAILED");
  } catch (error) {
    const removed = attachments.length ? await storage.remove(attachments.map(file => submissionPath(id, file.kind))) : null;
    if (!removed?.error) await db.from("external_customer_submissions").delete().eq("id", id).eq("status", "uploading");
    throw error;
  }
  return { id, email: fields.email, createdAt: data.created_at, isNew: true };
}

export async function showDirectSubmissionLink() {
  const { data, error } = await serviceClient().from("external_submission_settings").select("show_direct_link").eq("id", true).single();
  if (error) throw new Error("SUBMISSION_SETTINGS_UNAVAILABLE");
  return data?.show_direct_link === true;
}

export async function setDirectSubmissionLink(showDirectLink: boolean) {
  const { error } = await serviceClient().from("external_submission_settings").update({ show_direct_link: showDirectLink })
    .eq("id", true).select("id").single();
  if (error) throw new Error("SUBMISSION_SETTINGS_UNAVAILABLE");
}
