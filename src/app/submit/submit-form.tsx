"use client";

import { useRef, useState, type FormEvent } from "react";
import { archiveLimit, defaultSubmissionTarget, documentLimit, intakeChannel, maxExternalPaidAmountKrw, maxSubmissionQuestions } from "@/domain/external-submission";
import styles from "./submit.module.css";

type Receipt = { id: string; email: string; createdAt: string };
const supportAddress = "support@mooaresume.com";
const errors: Record<string, string> = {
  REFERENCE_FILE_COUNT_EXCEEDED: "참고자료 ZIP에 항목이 200개를 넘습니다. 필요한 자료를 골라 새 ZIP으로 압축해 주세요.",
  INVALID_REQUEST: "필수 입력 항목과 개인정보 동의를 확인해 주세요.",
  DUPLICATE: "이미 접수된 주문이거나 접수 중입니다. 자료 수정은 고객센터에 문의해 주세요.",
  INVALID_FILE: "첨부파일 전체 용량이 제출 한도를 넘었거나 업로드가 끝나지 않았습니다. 파일을 확인해 주세요.",
  INVALID_LETTER_FILE: "자기소개서 파일을 읽을 수 없습니다. 20MB 이하 PDF·DOCX·UTF-8 TXT 파일인지 확인해 주세요.",
  INVALID_REFERENCE_FILE: "참고자료 ZIP을 읽을 수 없습니다. 암호를 풀거나 압축 파일을 다시 만들어 주세요. 압축 해제 기준 최대 32MB입니다.",
  TOO_MANY_REQUESTS: "접수 요청이 많습니다. 잠시 후 다시 시도해 주세요.",
  DISABLED: "현재 온라인 접수를 이용할 수 없습니다.",
};

function send(form: FormData, onProgress: (percent: number) => void): Promise<Receipt> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/external-submissions");
    xhr.responseType = "json";
    xhr.timeout = 180_000;
    xhr.upload.onprogress = event => {
      if (event.lengthComputable) onProgress(Math.round(100 * event.loaded / event.total));
    };
    xhr.onload = () => xhr.status === 201 ? resolve(xhr.response) :
      reject(new Error(errors[xhr.response?.error] ?? "저장에 실패했습니다. 이 화면에서 다시 시도해 주세요."));
    xhr.onerror = xhr.ontimeout = () => reject(new Error("접수 결과를 확인하지 못했습니다. 이 화면에서 다시 시도해 주세요."));
    xhr.send(form);
  });
}

function UploadHelp() {
  return <details className={styles.uploadHelp}>
    <summary>업로드를 다시 시도해도 실패하나요?</summary>
    <p>첨부가 계속 실패하거나 ZIP 전송 문의가 있으면 <a href={"mailto:" + supportAddress}>{supportAddress}</a>로 보내 주세요. 이미 접수하셨다면 접수번호를, 접수 전이라면 구매자 성함과 주문번호(아는 경우)를 함께 적어 주세요.</p>
    <p>자료는 이메일에 첨부해 주세요. 네이버 톡톡에는 “이메일로 자료 보냈습니다”라고 알려주시거나 접수 여부만 문의해 주시면 됩니다. 톡톡에서는 자료를 받지 않습니다.</p>
  </details>;
}

function FileField({ label, accept, file, setFile, required = false }: {
  label: string; accept: string; required?: boolean; file: File | null; setFile: (file: File | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return <div>
    <label>{label}<input ref={input} type="file" accept={accept} required={required} onChange={e => setFile(e.target.files?.[0] ?? null)} /></label>
    {file && <p className={styles.file}>{file.name} · {(file.size / 1048576).toLocaleString("ko-KR", { maximumFractionDigits: 2 })} MB
      <button type="button" onClick={() => { setFile(null); if (input.current) input.current.value = ""; }}>삭제</button>
    </p>}
  </div>;
}

export function SubmitForm() {
  const requestId = useRef("");
  const inFlight = useRef(false);
  const [buyer, setBuyer] = useState("");
  const [same, setSame] = useState(false);
  const [applicant, setApplicant] = useState("");
  const [questionCount, setQuestionCount] = useState(1);
  const [letter, setLetter] = useState<File | null>(null);
  const [reference, setReference] = useState<File | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const fields = new FormData(event.currentTarget);
    if (!letter) return setError("자기소개서 파일을 첨부해 주세요.");
    if (letter.size > documentLimit || (reference && reference.size > archiveLimit)) {
      return setError("자기소개서는 20MB, 참고자료 ZIP은 50MB 이하로 첨부해 주세요.");
    }
    requestId.current ||= crypto.randomUUID();
    const purchaseAmount = String(fields.get("reportedPaidAmountKrw") ?? "").trim();
    const singleLength = questionCount === 1 ? fields.get("questionLength-0") : null;
    const questionLimits = questionCount === 1 ? {} : Object.fromEntries(
      Array.from({ length: questionCount }, (_, index) => {
        const value = fields.get("questionLength-" + index);
        return value ? [[index, Number(value)]] : [];
      }).flat(),
    );
    const form = new FormData();
    form.set("fields", JSON.stringify({
      id: requestId.current, salesChannel: fields.get("salesChannel"), orderNumber: fields.get("orderNumber"),
      reportedPurchaseName: fields.get("reportedPurchaseName"), reportedPaidAmountKrw: purchaseAmount ? Number(purchaseAmount) : null,
      buyerName: buyer, applicantName: same ? buyer : applicant, email: String(fields.get("email")).trim(),
      revisionType: fields.get("revisionType"), targetLength: singleLength ? Number(singleLength) : defaultSubmissionTarget, questionLimits,
      coverLetter: fields.get("coverLetter") ?? "", postingUrl: fields.get("postingUrl"), notes: fields.get("notes"),
      consent: fields.get("consent") === "on", website: fields.get("website"),
    }));
    form.set("letter", letter);
    if (reference) form.set("reference", reference);
    setError("");
    setProgress(0);
    inFlight.current = true;
    try {
      setReceipt(await send(form, setProgress));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "접수 오류");
    } finally {
      inFlight.current = false;
      setProgress(null);
    }
  }

  if (receipt) return <section role="status" className={styles.panel}>
    <h2>제출이 완료되었습니다.</h2>
    <p>보내주신 자료와 구매 내역을 확인한 후 첨삭을 진행합니다. 첨삭이 완료되면 입력하신 이메일 주소로 결과를 전달해 드립니다.</p>
    <dl><dt>접수번호</dt><dd>{receipt.id}</dd><dt>접수 일시</dt>
      <dd>{new Date(receipt.createdAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}</dd>
      <dt>결과 수신 이메일</dt><dd>{receipt.email}</dd></dl>
    <p><strong>첨삭이 시작되면 제출한 자료를 수정할 수 없습니다.</strong> 시작 전 수정이 필요하면 접수번호와 함께 <a href={"mailto:" + supportAddress}>고객센터</a>로 문의해 주세요.</p>
  </section>;

  return <form onSubmit={submit}>
    <fieldset disabled={progress !== null} className={styles.panel}>
      <legend>주문과 신청자 정보</legend>
      <div className={styles.grid}>
        <label>구매처 (필수)<select name="salesChannel" required><option>{intakeChannel}</option></select></label>
        <label>주문번호 (선택)<input name="orderNumber" placeholder="예: 2026120300012345" maxLength={150} pattern="[a-zA-Z0-9\-]+" /></label>
        <label>구매 상품명 (선택)<input name="reportedPurchaseName" maxLength={200} placeholder="예: 주문 내역에 표시된 상품명 또는 옵션명" /></label>
        <label>실제 결제 금액 (원, 선택)<input name="reportedPaidAmountKrw" type="number" inputMode="numeric" min={0} max={maxExternalPaidAmountKrw} step={1} placeholder="예: 14900" /></label>
        <label>구매자 성함 (필수)<input required placeholder="예: 김민수" value={buyer} maxLength={120} onChange={e => setBuyer(e.target.value)} /></label>
        <label>첨삭 신청자 성함 (필수)<input required placeholder="예: 박서연" maxLength={120} value={same ? buyer : applicant} readOnly={same} onChange={e => setApplicant(e.target.value)} /></label>
      </div>
      <label className={styles.check}><input type="checkbox" checked={same} onChange={e => setSame(e.target.checked)} />구매자와 동일</label>
      <label>결과 수신 이메일 (필수)<input type="email" placeholder="예: applicant@example.com" name="email" required maxLength={254} autoComplete="email" /></label>
    </fieldset>
    <fieldset disabled={progress !== null} className={styles.panel}>
      <legend>첨삭 방식과 자료</legend>
      <p>첨삭 유형 (필수)</p>
      <label className={styles.check}><input type="radio" name="revisionType" value="BUILD" defaultChecked />보완 첨삭</label>
      <p>기존 자기소개서의 내용과 지원자의 경험을 기반으로 부족한 부분을 보완하고, 문장 구성과 전달력을 개선합니다.</p>
      <label className={styles.check}><input type="radio" name="revisionType" value="POLISH" />최종 첨삭</label>
      <p>실제 제출을 목표로 자기소개서 전체의 완성도, 일관성, 표현 및 직무 적합성을 종합적으로 검토하고 개선합니다.</p>
      <div>
        <p>미입력 시 기본 700자입니다. 문항마다 글자 수가 다르면 문항을 추가해 주세요.</p>
        <div className={styles.grid}>
          {Array.from({ length: questionCount }, (_, index) => <label key={index}>
            {questionCount === 1 ? "자소서 문항별 글자 수 (선택)" : (index + 1) + "번 문항 글자 수 (선택)"}
            <input name={"questionLength-" + index} type="number" min={100} max={3000} step={1} placeholder="예: 700" />
          </label>)}
        </div>
        <div className={styles.check}>
          <button type="button" disabled={questionCount >= maxSubmissionQuestions} onClick={() => setQuestionCount(count => count + 1)}>문항 추가</button>
          {questionCount > 1 && <button type="button" onClick={() => setQuestionCount(count => count - 1)}>마지막 문항 제거</button>}
        </div>
      </div>
      <FileField label="자기소개서 파일 (필수, PDF·DOCX·TXT, 최대 20MB)" accept=".pdf,.docx,.txt" file={letter} setFile={setLetter} required />
      <p>첨부 예시 · 자기소개서.pdf. HWP·HWPX는 PDF·DOCX·TXT로 변환해 주세요.</p>
      <label>자기소개서 직접 입력 (선택)<textarea name="coverLetter" rows={6} maxLength={50_000} placeholder="예: 1. 지원 동기&#10;직접 입력한 본문이 있으면 이 내용을 기준으로 첨삭합니다." /></label>
      <label>채용공고 링크 (선택)<input name="postingUrl" type="url" maxLength={2048} placeholder="예: https://example.com/jobs/123" /></label>
      <FileField label="기타 참고자료 (선택, ZIP 최대 50MB)" accept=".zip" file={reference} setFile={setReference} />
      <p>ZIP에 여러 형식이 섞여 있어도 제출할 수 있습니다. 첨삭에는 글자를 읽을 수 있는 PDF·DOCX·UTF-8 TXT만 사용하며 JPG·PNG와 그 밖의 파일은 자동으로 제외합니다.</p>
      <UploadHelp />
      <label>추가 요청사항 (선택)<textarea name="notes" placeholder="예: 지원 직무와 연결되는 경험을 강조해 주세요." maxLength={2000} rows={4} /></label>
    </fieldset>
    <fieldset disabled={progress !== null} className={styles.panel}>
      <legend>개인정보 수집 및 이용 동의</legend>
      <p>주문 확인, 첨삭, 결과 발송을 위해 구매 정보, 성함, 이메일, 제출 자료를 수집합니다. 자료의 보관과 삭제는 <a href="/privacy" target="_blank" rel="noopener noreferrer">개인정보 처리방침</a>을 따릅니다. 동의를 거부할 수 있으며, 거부 시 온라인 접수가 제한됩니다.</p>

      <div hidden><label>웹사이트<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
      {error && <div role="alert"><p className={styles.error}>{error}</p><p>첨부가 계속 실패하면 <a href={"mailto:" + supportAddress}>{supportAddress}</a>로 자료를 보내 주세요.</p></div>}
      {progress !== null && <div role="status"><progress aria-label="자료 업로드 진행률" max={100} value={progress} /> {progress === 100 ? "파일 확인 및 저장 중…" : progress + "%"}</div>}
      <div className={styles.submitActions}>
        <label className={styles.check}><input name="consent" type="checkbox" required />개인정보 수집 및 이용에 동의합니다 (필수)</label>
        <button type="submit" className={styles.primary}>{progress === null ? "첨삭 자료 제출" : "제출 중…"}</button>
      </div>
    </fieldset>
  </form>;
}
