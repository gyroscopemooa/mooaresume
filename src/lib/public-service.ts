import { z } from "zod";
import { isFinalEnabled } from "@/domain/final-availability";
import {
  FINAL_BASE_PRICE_KRW,
  PRO_BASE_PRICE_KRW,
  QUICK_BASE_PRICE_KRW,
  productTierSchema,
} from "@/domain/usage-entitlement";
import { getSiteUrl } from "@/lib/site-url";

export const publicServiceSchema = z.object({
  name: z.literal("MOOA Resume"),
  language: z.literal("ko-KR"),
  website: z.url(),
  guide: z.url(),
  privacy: z.url(),
  purchaseChannel: z.literal("website"),
  currency: z.literal("KRW"),
  products: z.array(z.object({
    tier: productTierSchema,
    description: z.string(),
    basePriceKrw: z.number().int().positive(),
    entryEnabled: z.boolean().describe("Whether the website exposes the product entry flow. Check the website for the final price and payment eligibility."),
  })),
});

export const publicServicePath = "/api/public/v1/service";
export const publicOpenApiPath = "/api/public/v1/openapi.json";
export const publicDiscoveryCache = { "Cache-Control": "public, max-age=300" };

export function getPublicService(): z.infer<typeof publicServiceSchema> {
  const website = getSiteUrl();
  return {
    name: "MOOA Resume",
    language: "ko-KR",
    website,
    guide: `${website}/guide`,
    privacy: `${website}/privacy`,
    purchaseChannel: "website",
    currency: "KRW",
    products: [
      {
        tier: "QUICK",
        description: "작성한 자기소개서의 문장·논리·구체성을 검토하고 수정안을 제공합니다.",
        basePriceKrw: QUICK_BASE_PRICE_KRW,
        entryEnabled: true,
      },
      {
        tier: "PRO",
        description: "채용공고와 지원자료를 연결해 자기소개서 작성부터 최종 검수까지 지원합니다.",
        basePriceKrw: PRO_BASE_PRICE_KRW,
        entryEnabled: true,
      },
      {
        tier: "FINAL",
        description: "PRO 범위에 답변 평가, 꼬리질문과 면접 리포트를 더합니다.",
        basePriceKrw: FINAL_BASE_PRICE_KRW,
        entryEnabled: isFinalEnabled(),
      },
    ],
  };
}
