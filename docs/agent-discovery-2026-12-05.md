# MOOA Resume 에이전트 연동 1차 · 2026-12-05

## 공개 API

- `GET /api/public/v1/service`는 한국어 상품 설명, 기본 가격(KRW), 사이트 진입 여부, 공식 가이드와 개인정보처리방침을 반환한다.
- `GET /api/public/v1/openapi.json`은 OpenAPI 3.1 문서다. 카탈로그 응답 스키마는 같은 Zod 정의에서 생성된다.
- `GET /llms.txt`는 공식 공개 자료와 API 명세의 링크 목록이다. 검색 순위나 색인 수단으로 간주하지 않는다.
- 설치나 인증이 필요 없는 읽기 요청이다. 공개 정보만 반환하고 계정, 쿠키, 문서, AI 모델, DB, 결제 공급자를 조회하지 않는다. 브라우저 간 교차 출처 호출은 제공 범위에 포함되지 않는다.
- `basePriceKrw`는 기본 가격이다. 추가 입력과 할인 적용 후의 결제 금액은 기존 웹 결제 단계에서 확인한다. `entryEnabled`는 사이트 진입 가능 여부이며 결제 자격을 표현하지 않는다.
- 분석 접수, 결과 조회, 결제, 사용량, 개발자 자격 증명은 이 API의 범위를 벗어난다. 분석 자료를 공개 엔드포인트로 보내지 않는다.

로컬 실행 시 호출 예시

```sh
curl --fail http://localhost:3000/api/public/v1/service
curl --fail http://localhost:3000/api/public/v1/openapi.json
curl --fail http://localhost:3000/llms.txt
```

## 요청 범위별 현재 상태

1. 검색과 AI 검색. 홈·가이드 canonical, 홈 JSON-LD, OG/X 카드, robots, 사이트맵과 검색 소유권 확인 메타데이터가 있다. 이번에는 공개 자료 색인과 API 카탈로그를 추가했다. 현재 한국어 페이지 집합에 대체 언어 URL이 없으므로 hreflang은 보류했다. llms-full은 공개 HTML과 가격 정보를 중복 유지하므로 보류했다. Google 검색은 AI 전용 파일이나 특수 스키마를 요구하지 않는다. GEO/AEO/AIO와 E-E-A-T는 실제 내용과 출처를 중심으로 평가한다. Search Console, Bing Webmaster Tools, IndexNow 제출과 실제 색인·인용·Core Web Vitals는 운영 소유권과 실측이 남아 있다. [Google AI 검색 가이드](https://developers.google.com/search/docs/appearance/ai-features)
2. 에이전트 인프라. 읽기 전용 공개 REST/OpenAPI가 있다. MCP 도구·리소스·프롬프트, A2A Agent Card, SDK, 등록부, OAuth 위임, API 키 발급, 사용량 조회, API 샌드박스, 에이전트용 웹훅 및 호출 한도는 후속 작업이다. 공개 REST 호출에는 DB나 유료 모델 호출이 없다. A2A는 장기 실행 외부 위임 계약이 생길 때 검토한다.
3. 플랫폼. ChatGPT는 원격 MCP 연결과 디렉터리 제출 경로가 있다. 공개 배포에는 안정적인 HTTPS, 게시자 인증, 권한, 검수, 필요 시 OAuth가 필요하다. Claude는 원격 MCP 맞춤 연결을 지원하며 조직 설정 권한이 별도다. ChatGPT Work/Dots의 제품별 등록, Meta Muse Connector Platform, Gemini/Google AI Agents, Grok Bot, Copilot, Perplexity의 일반 공개 마켓 등록 자격 및 계정별 이용 조건은 이 작업에서 확정하지 않았다. 플랫폼 연결·등록·심사 상태 검증은 미실행이다. [OpenAI 제출 문서](https://developers.openai.com/plugins/deploy/submission) · [Claude 맞춤 연결](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)
4. 자동화. 기존 분석 실행 및 진행 경로와 OpenAI Responses 기반 코드를 유지했다. 서버 재개·재시도·실행 중복 방지를 새 외부 계약으로 검증하는 일이 남아 있다. 브라우저 작업, 멀티에이전트, 장기 기억, RAG/벡터 저장소는 이번 공개 기능에 필요한 업무가 없다. 모델 자동 선택과 폴백은 한국어 품질·지연·원가를 동일한 평가 자료와 승인 예산으로 확인한 뒤 결정한다.
5. 수익화. 웹 상품 가격과 기존 결제·이용권 흐름을 재사용한다. 위임 checkout, 한도, 승인, 환불, 사용량 기반 정산은 미구현이다. 1차 호출의 증분 원가는 HTTP 실행과 전송이며 현금 원가를 실측하지 않았다. 향후 주문 기여이익은 실수납액에서 환불, 공급자 수수료, 모델, 인프라 원가를 빼서 계산한다. 실제 비용·단위 수익성 검증에는 운영 매출·비용 자료가 필요하다.
6. MOOA 특화. QUICK·PRO·FINAL의 발견과 선택까지 지원한다. 분석 접수, 채용공고·문서 분석·면접 질문 호출과 결과 전달은 기존 서비스 기능의 인증 연동이 남아 있다. 첨삭 엔진과 프롬프트에는 변경이 없다. 다른 프로젝트 기능은 별도 저장소 범위다.
7. 보안. 공개 응답은 명시 필드로 구성한다. 향후 도구는 자체 계정 역할과 문서 소유권에 위임 scope를 함께 확인하고, 선택한 SubmissionSnapshot에만 접근시킨다. 별도 audience, 짧은 만료, 철회, 실행 멱등성, 제한, 결제 승인 및 정산 테스트가 필요하다. 동의한 입력만 전송하고 첨부·웹 문서를 신뢰하지 않으며 원문을 감사 로그에 남기지 않는다. 기존 인증·RLS·웹훅 검증·발신 주소·백업은 이번 변경의 대상이 아니며 운영 설정 전수 검증은 하지 않았다.
8. 관리자. API/MCP별 사용량과 모델 원가, 실패율, 순이익, 승인 대기, 연동 이력은 계측 스키마와 실제 트래픽이 생긴 후 제공한다. 추천 횟수나 색인 노출을 추정치로 노출하지 않는다.
9. UI. 기존 제품 화면과 스타일을 그대로 사용한다. PC·모바일 전수 검수는 남아 있다.
10. 배포. 공개 HTTP 확인, Git 및 운영 배포의 실제 결과는 변경 로그와 작업 결과를 확인한다. 배포 후 세 공개 경로의 200/콘텐츠 타입/공개 범위와 홈·가이드·robots·사이트맵 회귀를 검증한다.

## 다음 구현 순서

1. 동의 및 철회가 가능한 사용자의 위임 인증을 설계하고 계정 소유권과 Snapshot별 접근을 합성 데이터로 검증한다.
2. 위임 호출을 기존 분석·이용권 서비스에 연결한다. 승인된 한도, 멱등 실행, 큐와 상태 조회, 비용 계측을 함께 확인한다.
3. 사용자가 확인하는 기존 웹 checkout을 연결하고 서명된 결제 결과에서만 이용권을 발급한다. 중복 결제 통지와 작업 재시도에서 차감이 한 번인지 검증한다.
4. 검증된 REST 계약을 MCP로 노출한다. 실제 MCP 클라이언트, 테스트 계정과 결제 샌드박스를 통과시킨 후 플랫폼별 심사를 진행한다.
