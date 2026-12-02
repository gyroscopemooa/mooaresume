// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  admin: vi.fn(), store: vi.fn(), reserve: vi.fn(), start: vi.fn(), review: vi.fn(), download: vi.fn(), after: vi.fn(), mail: vi.fn(), begin: vi.fn(),
}));
vi.mock("next/server", () => ({ after: fake.after, NextResponse: Response }));
vi.mock("@/server/admin/admin-session", () => ({ isAdminRequest: fake.admin }));
vi.mock("@/server/external-orders/submissions", () => ({
  submissionsEnabled: () => true, saveSubmission: fake.store, reserveSubmissionAttempt: fake.reserve,
}));
vi.mock("@/server/external-orders/submission-mail", () => ({ sendSubmissionMail: fake.mail }));
vi.mock("@/server/external-orders/service", () => ({
  externalOrdersEnabled: () => true, externalOrderInputSchema: { shape: { intake: { safeParse: (data: unknown) => ({ success: true, data }) } } },
}));
vi.mock("@/server/external-orders/submission-admin", () => ({
  beginSubmissionAnalysis: fake.begin, startSubmission: fake.start, reviewSubmission: fake.review, downloadSubmissionFile: fake.download,
}));

import { POST as submit } from "./route";
import { GET as adminGet, POST as adminAction } from "../meensoo/external-submissions/route";
import { intakeChannel } from "@/domain/external-submission";

const root = "https://mooaresume.com";
const id = "cde88e4c-84d7-48f4-9b3f-e2f3dca017d2";
const fields = {
  id, salesChannel: intakeChannel, orderNumber: "123", buyerName: "구매자", applicantName: "신청자",
  email: "applicant@example.com", revisionType: "BUILD", targetLength: 700, coverLetter: "자기소개서 본문",
  postingUrl: "", notes: "", website: "", consent: true,
};
async function multipart(overrides = {}, file?: File) {
  const form = new FormData();
  form.set("fields", JSON.stringify({ ...fields, ...overrides }));
  if (file) form.set("letter", file);
  const encoded = new Request(root + "/api/external-submissions", { method: "POST", body: form });
  const body = await encoded.arrayBuffer();
  const headers = new Headers(encoded.headers);
  headers.set("content-length", String(body.byteLength));
  headers.set("origin", root);
  return new Request(encoded.url, {method: "POST", headers, body});
}

describe("external submission HTTP boundaries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fake.admin.mockReturnValue(false);
    fake.reserve.mockResolvedValue(true);
    fake.store.mockResolvedValue({ id, email: fields.email, createdAt: "2026-12-03T00:00:00Z", isNew: true, privateNote: "secret" });
  });

  it("accepts different buyer and applicant names with no account, and returns only the receipt", async () => {
    const response = await submit(await multipart({ orderNumber: "" }, new File(["자료"], "letter.txt")));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id, email: fields.email, createdAt: "2026-12-03T00:00:00Z" });
    expect(fake.store).toHaveBeenCalledWith(id, expect.objectContaining({ buyerName: "구매자", applicantName: "신청자", orderNumber: "", coverLetter: fields.coverLetter }), expect.objectContaining({ name: "letter.txt" }), null);
    expect(fake.after).toHaveBeenCalledTimes(1);
  });

  it("passes a single uploaded cover letter without requiring pasted text", async () => {
    const response = await submit(await multipart({ coverLetter: "" }, new File(["자료"], "letter.txt")));
    expect(response.status).toBe(201);
    expect(fake.store).toHaveBeenCalledWith(id, expect.objectContaining({ coverLetter: "" }), expect.objectContaining({ name: "letter.txt" }), null);
  });

  it("rejects honeypot, no consent, missing file and rate overflow before storage", async () => {
    expect((await submit(await multipart({ website: "spam" }))).status).toBe(400);
    expect((await submit(await multipart({ consent: false }))).status).toBe(400);
    expect((await submit(await multipart())).status).toBe(400);
    fake.reserve.mockResolvedValue(false);
    expect((await submit(await multipart())).status).toBe(429);
    expect(fake.store).not.toHaveBeenCalled();
  });

  it.each(["INVALID_LETTER_FILE", "INVALID_REFERENCE_FILE", "REFERENCE_FILE_COUNT_EXCEEDED"])("returns the rejected file category %s", async code => {
    fake.store.mockRejectedValueOnce(new Error(code));
    const response = await submit(await multipart({}, new File(["자료"], "letter.txt")));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: code });
  });

  it("requires administrator credentials for download, result review and execution", async () => {
    for (const suffix of ["&file=letter", "&review=1"]) {
      expect((await adminGet(new Request(root + "?id=" + id + suffix))).status).toBe(401);
    }
    expect((await adminAction(new Request(root, {method: "POST", body: "{}"}))).status).toBe(401);
    expect(fake.download).not.toHaveBeenCalled();
    expect(fake.review).not.toHaveBeenCalled();
    expect(fake.start).not.toHaveBeenCalled();
  });

  it("accepts the incoming host when Next normalizes the localhost request URL", async () => {
    const original = await multipart({}, new File(["자료"], "letter.txt"));
    const headers = new Headers(original.headers);
    headers.set("host", new URL(root).host);
    const request = new Request("https://internal.example/api/external-submissions", {
      method: "POST", headers, body: await original.arrayBuffer(),
    });
    expect((await submit(request)).status).toBe(201);
  });

  it("queues the start email once after a new linked analysis", async () => {
    fake.admin.mockReturnValue(true);
    fake.begin.mockResolvedValue(undefined);
    fake.mail.mockResolvedValue(undefined);
    fake.start.mockResolvedValueOnce({ analysisRunId: id, newlyQueued: true });
    const start = () => adminAction(new Request(root, {
      method: "POST", headers: { origin: root },
      body: JSON.stringify({ action: "start", id, intake: { writingMode: "BUILD" } }),
    }));
    expect(await (await start()).json()).toEqual({ analysisRunId: id });
    expect(fake.after).toHaveBeenCalledTimes(1);
    await fake.after.mock.calls[0][0]();
    expect(fake.mail).toHaveBeenCalledWith(id, "started");
    expect(fake.begin).toHaveBeenCalledWith(id, id);

    fake.start.mockResolvedValueOnce({ analysisRunId: id, newlyQueued: false });
    expect((await start()).status).toBe(200);
    expect(fake.after).toHaveBeenCalledTimes(1);
  });

  it("requires same-origin administrator mutations", async () => {
    fake.admin.mockReturnValue(true);
    const request = new Request(root, {method: "POST", headers: {origin: "https://other.example"}, body: JSON.stringify({ action: "start", id }) });
    expect((await adminAction(request)).status).toBe(403);
    expect(fake.start).not.toHaveBeenCalled();
  });
});
