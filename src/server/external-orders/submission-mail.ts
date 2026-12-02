import "server-only";
import { serviceClient } from "@/server/admin/admin-repository";

export function officialExternalSender() {
  const address = process.env.ANALYSIS_EMAIL_FROM?.trim().toLowerCase();
  return address && /^(support|noreply)@mooaresume\.com$/.test(address) ? address : null;
}

export async function recordSubmissionMail(id: string, kind: string, status: string, messageId?: string) {
  const { error } = await serviceClient().rpc("append_external_submission_mail", {
    p_id: id, p_entry: { kind, status, messageId, at: new Date().toISOString() },
  });
  if (error) throw new Error("MAIL_LOG_FAILED");
}

export async function sendSubmissionMail(id: string, kind: "receipt" | "supplement", text?: string, requestId = id) {
  const db = serviceClient();
  const row = await db.from("external_customer_submissions").select("email,status").eq("id", id).single();
  if (row.error || !row.data || ["deleting", "uploading", "cancelled"].includes(row.data.status)) throw new Error("UNAVAILABLE");
  const from = officialExternalSender();
  const key = process.env.RESEND_API_KEY?.trim();
  let status = "FAILED";
  let messageId: string | undefined;
  try {
    if (!from || !key) throw new Error("UNCONFIGURED");
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json", "Idempotency-Key": "external-submission/" + kind + "/" + requestId },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        from: "MOOA Resume <" + from + ">", to: [row.data.email], reply_to: "support@mooaresume.com",
        subject: kind === "receipt" ? "자기소개서 첨삭 자료 접수 안내" : "자기소개서 첨삭 자료 보완 요청",
        text: (kind === "receipt" ? "자료를 접수했습니다. 자료와 구매 내역을 확인한 후 첨삭을 진행합니다." : text) +
          "\n\n접수번호 " + id + "\n문의 support@mooaresume.com",
      }),
    });
    if (response.ok) {
      const payload = await response.json() as { id?: string };
      messageId = payload.id;
      status = "SENT";
    }
  } catch {
    // Store a generic status. A provider error could include the recipient.
  }
  await recordSubmissionMail(id, kind, status, messageId);
  return status;
}
