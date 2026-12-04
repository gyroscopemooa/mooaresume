import {
  getPublicService,
  publicDiscoveryCache,
  publicOpenApiPath,
  publicServicePath,
} from "@/lib/public-service";

export function GET() {
  const service = getPublicService();
  const body = [
    "# MOOA Resume (무아레쥬메)",
    "",
    "> 채용공고와 지원자의 경험을 바탕으로 한국어 자기소개서 작성과 첨삭을 돕는 서비스입니다.",
    "",
    "## 공개 서비스 정보",
    "",
    `- [공식 홈페이지](${service.website})`,
    `- [제품 이용 가이드](${service.guide})`,
    `- [개인정보처리방침](${service.privacy})`,
    `- [상품 카탈로그 JSON](${service.website}${publicServicePath})`,
    `- [상품 조회 OpenAPI](${service.website}${publicOpenApiPath})`,
    "",
  ].join("\n");

  return new Response(body, {
    headers: { ...publicDiscoveryCache, "Content-Type": "text/plain; charset=utf-8" },
  });
}
