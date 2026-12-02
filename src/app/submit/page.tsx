import Link from "next/link";
import type { Metadata, Viewport } from "next";
import { showDirectSubmissionLink, submissionsEnabled } from "@/server/external-orders/submissions";
import { SubmitForm } from "./submit-form";
import styles from "./submit.module.css";

export const dynamic = "force-dynamic";
export const viewport: Viewport = { width: "device-width", initialScale: 1 };
export const metadata: Metadata = {
  title: "자기소개서 첨삭 자료 제출",
  robots: { index: false, follow: false },
};

export default async function SubmitPage() {
  const enabled = submissionsEnabled();
  const showDirectLink = enabled && await showDirectSubmissionLink().catch(() => false);
  return <main className={styles.page}>
    <header><Link href="/" aria-label="무아레쥬메 홈">무아레쥬메</Link><h1>자기소개서 첨삭 자료 제출</h1></header>
    <section className={styles.panel}>
      <h2>첨삭 자료 제출 안내</h2>
      <p>구매하신 자기소개서 첨삭 서비스를 위해 첨삭받을 자기소개서, 결과 수신 이메일, 채용공고와 참고자료를 준비해 주세요. 참고자료가 여러 개라면 ZIP 파일 하나로 첨부해 주세요.</p>
      <p>별도 요청이 없으면 항목당 700자를 기준으로 진행합니다. 항목마다 글자 수가 다르면 추가 요청사항에 적어 주세요.</p>
      <p>기본 첨삭 방향은 일반 균형형입니다. 소신 강조형, 합격 안정형, 강점 살리기, 담백형 등 원하는 방향이 있다면 추가 요청사항에 작성해 주세요.</p>
      <p>직무 경험, 경력기술서, 활동 이력, 기업 분석 자료처럼 구체적인 참고자료는 첨삭에 도움이 됩니다. 제출 자료는 자기소개서 첨삭 서비스 제공을 위해 사용됩니다.</p>
    </section>
    {enabled ? <SubmitForm /> : <p role="status">현재 온라인 접수를 이용할 수 없습니다. 구매하신 판매처 또는 <a href="mailto:support@mooaresume.com">고객센터</a>로 문의해 주세요.</p>}
    {showDirectLink && <section className={styles.panel}>
      <h2>무아레쥬메에서 직접 첨삭을 진행하고 싶으신가요?</h2>
      <p>무아레쥬메 공식 홈페이지에서는 직접 자료를 입력하고 원하는 첨삭 방향과 상품을 선택하여 서비스를 이용하실 수 있습니다.</p>
      <Link href="/onboarding">무아레쥬메 직접 이용하기</Link>
    </section>}
    {enabled && <section className={styles.panel}>
      <h2>네이버 스마트스토어 리뷰 이벤트</h2>
      <p>첨삭을 이용하신 뒤 스마트스토어에 솔직한 후기를 남겨 주세요. 별점과 관계없이 리뷰를 남겨 주신 분께 <strong>QUICK 무료 이용권 1장</strong>을 드립니다.</p>
      <p>리뷰를 작성하셨다면 네이버 톡톡으로 “리뷰 썼습니다”라고 알려 주세요. 리뷰를 확인한 뒤 1~3일 이내에 첨삭 신청 시 입력하신 이메일로 이용권을 보내 드립니다. 감사합니다.</p>
    </section>}
  </main>;
}
