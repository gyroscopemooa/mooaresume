import { z } from "zod";

export const intakeChannel = "네이버 스마트스토어";
export const defaultSubmissionTarget = 700;
export const maxSubmissionQuestions = 20;
export const submissionQuestionLimits = z.record(z.string().regex(/^(?:[0-9]|1[0-9])$/), z.number().int().min(100).max(3000));
export const intakeConsentVersion = "2026-12-03";
export const documentLimit = 20 * 1024 * 1024;
export const externalReferenceExtensions = ["pdf", "docx", "txt"] as const;
export const externalArchiveEntryLimit = 200;
export const archiveLimit = 50 * 1024 * 1024;
export const intakeDirections = {
  balanced: "일반 균형형",
  conviction: "소신 강조형",
  safe: "합격 안정형",
  strength: "강점 살리기",
  concise: "담백형",
} as const;
export const intakeStatuses = {
  uploading: "업로드 중",
  pending: "접수 대기",
  verified: "주문 확인",
  queued: "첨삭 대기",
  running: "첨삭 진행 중",
  review: "검수 대기",
  sent: "발송 완료",
  cancelled: "취소",
  failed: "처리 실패",
  deleting: "삭제 중",
} as const;
export const intakeFields = z.object({
  salesChannel: z.literal(intakeChannel),
  orderNumber: z.string().trim().max(150).regex(/^[a-zA-Z0-9-]*$/).transform(v => v.toUpperCase()).default(""),
  buyerName: z.string().trim().min(1).max(120),
  applicantName: z.string().trim().min(1).max(120),
  email: z.email().max(254),
  revisionType: z.enum(["BUILD", "POLISH"]),
  targetLength: z.number().int().min(100).max(3000).nullable(),
  coverLetter: z.string().trim().max(50_000),
  postingUrl: z.string().max(2048).pipe(z.union([z.literal(""), z.url({protocol: /^https?$/})])),
  notes: z.string().trim().max(2000),
});
export const maxExternalPaidAmountKrw = 100_000_000;
export const publicIntake = intakeFields.extend({
  reportedPurchaseName: z.string().trim().max(200).default(""),
  reportedPaidAmountKrw: z.number().int().min(0).max(maxExternalPaidAmountKrw).nullable().default(null),
  id: z.uuid(),
  questionLimits: submissionQuestionLimits.default({}),
  consent: z.literal(true),
  website: z.literal(""),
});
export const attachmentSchema = z.object({
  kind: z.enum(["letter", "reference"]),
  name: z.string().min(1).max(255),
  bytes: z.number().int().positive(),
});
export const attachmentList = z.array(attachmentSchema).max(2);
export type SubmissionAttachment = z.infer<typeof attachmentSchema>;
export type IntakeFields = z.infer<typeof intakeFields>;
export const submissionStatus = z.enum(Object.keys(intakeStatuses) as [keyof typeof intakeStatuses, ...(keyof typeof intakeStatuses)[]]);
export const directionSchema = z.enum(["balanced", "conviction", "safe", "strength", "concise"]);
