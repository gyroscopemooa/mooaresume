import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { defaultSubmissionTarget, intakeChannel, publicIntake } from "@/domain/external-submission";
import { mapSimpleIntake } from "@/domain/simple-intake-mapping";
import { effectiveSubmissionStatus } from "@/domain/external-submission-admin";
import { validateSubmissionFile } from "./submission-files";

const fields = {
  id: "cde88e4c-84d7-48f4-9b3f-e2f3dca017d2", salesChannel: intakeChannel, orderNumber: " ab-123 ",
  buyerName: "구매자", applicantName: "신청자", email: "test@example.com", revisionType: "POLISH",
  targetLength: 700, coverLetter: "직접 작성한 자기소개서", postingUrl: "", notes: "", consent: true, website: "",
};

async function zip(entries: Record<string, string>, name = "reference.zip") {
  const archive = new JSZip();
  for (const [filename, content] of Object.entries(entries)) archive.file(filename, content);
  return new File([await archive.generateAsync({ type: "arraybuffer", compression: "DEFLATE" })], name);
}

describe("external submission", () => {
  it("keeps separate names, normalizes the order key and accepts an unlimited request", () => {
    expect(publicIntake.parse({...fields, targetLength: null})).toMatchObject({
      buyerName: "구매자", applicantName: "신청자", orderNumber: "AB-123", targetLength: null,
    });
  });

  it("keeps reported purchase details separate from the requested revision type", () => {
    expect(publicIntake.parse({ ...fields, reportedPurchaseName: " 외부 옵션 ", reportedPaidAmountKrw: 14900 })).toMatchObject({
      revisionType: "POLISH", reportedPurchaseName: "외부 옵션", reportedPaidAmountKrw: 14900,
    });
    expect(publicIntake.parse(fields).reportedPaidAmountKrw).toBeNull();
    expect(publicIntake.safeParse({ ...fields, reportedPaidAmountKrw: -1000 }).success).toBe(false);
    expect(publicIntake.safeParse({ ...fields, reportedPaidAmountKrw: 1000.5 }).success).toBe(false);
  });

  it("carries explicit limits to the corresponding question and defaults omitted input to 700", () => {
    const input = publicIntake.parse({ ...fields, questionLimits: { 1: 1200 }, targetLength: defaultSubmissionTarget });
    const draft = "1. 지원 동기\n첫 번째 답변입니다.\n\n2. 직무 경험\n두 번째 답변입니다.";
    const mapped = mapSimpleIntake(draft, [], input.targetLength, input.questionLimits);
    expect(mapped.questions.map(question => question.targetLength)).toEqual([700, 1200]);
    expect(publicIntake.parse(fields).questionLimits).toEqual({});
    expect(publicIntake.safeParse({ ...fields, questionLimits: { 20: 900 } }).success).toBe(false);
    expect(publicIntake.safeParse({ ...fields, questionLimits: { 1: 3001 } }).success).toBe(false);
  });

  it.each([{ consent: false }, { website: "filled" }, { targetLength: 3001 }, { postingUrl: "javascript:alert(1)" }, { email: "bad" }])
    ("rejects invalid intake fields %j", overrides => {
    expect(publicIntake.safeParse({ ...fields, ...overrides }).success).toBe(false);
  });

  it("validates text, DOCX structure and reference entries by content", async () => {
    await expect(validateSubmissionFile(new File(["한국어 자료"], "편지.txt"), "letter")).resolves.toMatchObject({ name: "편지.txt" });
    const docx = await zip({ "[Content_Types].xml": "<Types/>", "word/document.xml": "<doc/>" }, "letter.docx");
    await expect(validateSubmissionFile(docx, "letter")).resolves.toMatchObject({ kind: "letter" });
    await expect(validateSubmissionFile(await zip({ "resume.txt": "지원 자료" }), "reference")).resolves.toMatchObject({ kind: "reference" });
  });

  it("rejects spoofing, traversal and oversized archives", async () => {
    await expect(validateSubmissionFile(new File(["text"], "letter.pdf"), "letter")).rejects.toThrow();
    await expect(validateSubmissionFile(await zip({ "../resume.txt": "지원 자료" }), "reference")).rejects.toThrow();
    await expect(validateSubmissionFile(await zip(Object.fromEntries(Array.from({ length: 201 }, (_, i) => [i + ".txt", "data"]))), "reference")).rejects.toThrow("REFERENCE_FILE_COUNT_EXCEEDED");
  });

  it("accepts a mixed reference ZIP and skips unsupported members", async () => {
    const mixed = await zip({
      "resume.txt": "지원 자료",
      "photos/photo.jpg": "image bytes are not document input",
      "project/script.js": "arbitrary skipped content",
      ...Object.fromEntries(Array.from({ length: 25 }, (_, i) => [i + ".md", "skipped"])),
    });
    await expect(validateSubmissionFile(mixed, "reference")).resolves.toMatchObject({ kind: "reference" });
    await expect(validateSubmissionFile(await zip({ "photo.jpg": "sample" }), "reference")).resolves.toMatchObject({ kind: "reference" });
    await expect(validateSubmissionFile(await zip({ "spoofed.pdf": "invalid" }), "reference")).rejects.toThrow();
  });

  it("stops on actual inflated size and rejects ZIP encryption flags", async () => {
    const archive = await zip({ "large.txt": "a".repeat(21 * 1024 * 1024) });
    await expect(validateSubmissionFile(archive, "reference")).rejects.toThrow();
    const bytes = Buffer.from(await (await zip({ "file.txt": "text" })).arrayBuffer());
    const central = bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    bytes[central + 8] |= 1;
    await expect(validateSubmissionFile(new File([bytes], "encrypted.zip"), "reference")).rejects.toThrow();
  });

  it("separates queue, analysis, review and delivery states", () => {
    expect(effectiveSubmissionStatus({status: "queued"}, "RUNNING")).toBe("running");
    expect(effectiveSubmissionStatus({status: "queued"}, "COMPLETED", "SKIPPED")).toBe("review");
    expect(effectiveSubmissionStatus({status: "queued"}, "FAILED")).toBe("failed");
    expect(effectiveSubmissionStatus({status: "queued"}, "COMPLETED", "SENT")).toBe("sent");
    expect(effectiveSubmissionStatus({status: "deleting"}, "COMPLETED", "SENT")).toBe("deleting");
  });
});
