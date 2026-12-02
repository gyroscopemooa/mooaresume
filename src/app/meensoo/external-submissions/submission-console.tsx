"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { intakeDirections, intakeStatuses } from "@/domain/external-submission";
import type { SubmissionRow } from "@/domain/external-submission-admin";
import { ExternalOrderConsole } from "../external-orders/external-order-console";
import styles from "../external-orders/external-orders.module.css";

const api = "/api/meensoo/external-submissions";
const statusLabel = (status: SubmissionRow["status"]) => intakeStatuses[status];
const revisionLabel = (type: string) => type === "BUILD" ? "보완 첨삭" : "최종 첨삭";
const date = (time: string) => new Date(time).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });
const bytes = (value: number) => value.toLocaleString("ko-KR") + " B";
type IndexRow = Pick<SubmissionRow, "id" | "sales_channel" | "order_number" | "buyer_name" | "applicant_name" | "email" | "revision_type" | "product" | "reported_purchase_name" | "reported_paid_amount_krw" | "status" | "attachments" | "created_at">;
type Detail = SubmissionRow & { analysisRunId: string | null };
type Question = { id: string; title: string; answer: string };
const errors: Record<string, string> = {
  RETRY_NOT_AVAILABLE: "현재 재시도할 수 있는 분석이 없습니다.",
  DELIVERY_UNAVAILABLE: "발송 설정과 분석 상태를 확인하세요.",
  REVIEW_REQUIRED: "결과를 먼저 검수하고 발송하세요.",
  SUBMISSION_ACTIVE: "분석 또는 발송이 진행 중인 접수는 삭제할 수 없습니다.",
  ORDER_NUMBER_REQUIRED: "실제 주문번호를 확인해 접수 정보에 저장한 뒤 주문 확인을 완료해 주세요.",
  INVALID_STATE: "현재 상태에서 이 작업을 할 수 없습니다.",
  MISSING_LETTER: "자기소개서를 직접 입력하고 저장한 뒤 원본 파일을 삭제할 수 있습니다.",
  ENGINE_DISABLED: "기존 외부 분석 엔진의 운영 설정을 확인하세요.",
};

async function request<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, body ? {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  } : { cache: "no-store" });
  const result = await response.json();
  if (!response.ok) throw new Error(Array.isArray(result.failed)
    ? "삭제하지 못한 접수번호 " + result.failed.join(", ")
    : errors[result.error] ?? "요청을 처리하지 못했습니다. 입력 또는 접수 상태를 확인하세요.");
  return result as T;
}

function EditSubmission({ row, save, disabled }: { row: Detail; save: (input: unknown) => void; disabled: boolean }) {
  const [unlimited, setUnlimited] = useState(row.target_length === null);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    save({
      salesChannel: row.sales_channel, orderNumber: data.get("orderNumber"), buyerName: data.get("buyerName"),
      applicantName: data.get("applicantName"), email: data.get("email"), revisionType: data.get("revisionType"),
      targetLength: unlimited ? null : Number(data.get("targetLength")), coverLetter: data.get("coverLetter"),
      postingUrl: data.get("postingUrl"), notes: data.get("notes"), adminNote: data.get("adminNote"),
      product: data.get("product") || null, direction: data.get("direction"),
    });
  }
  return <form onSubmit={submit} className={styles.form}>
    <fieldset disabled={disabled} className={styles.section}>
      <legend>접수 정보 수정</legend>
      <div className={styles.two}>
        <label>주문번호<input name="orderNumber" placeholder="구매 내역 확인 후 입력" defaultValue={row.order_number} readOnly={row.status !== "pending"} /></label>
        <label>구매자 성함<input name="buyerName" required defaultValue={row.buyer_name} maxLength={120} /></label>
        <label>신청자 성함<input name="applicantName" required defaultValue={row.applicant_name} maxLength={120} /></label>
        <label>결과 수신 이메일<input name="email" type="email" required defaultValue={row.email} maxLength={254} /></label>
        <label>구매 상품<select name="product" defaultValue={row.product ?? ""}><option value="">지정 전</option>
          {["QUICK", "PRO", "FINAL"].map(product => <option key={product}>{product}</option>)}
        </select></label>
        <label>첨삭 유형<select name="revisionType" defaultValue={row.revision_type}>
          <option value="BUILD">보완 첨삭</option><option value="POLISH">최종 첨삭</option>
        </select></label>
        <label>첨삭 방향<select name="direction" defaultValue={row.direction}>
          {Object.entries(intakeDirections).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <label>항목당 글자 수<input type="number" name="targetLength" min={100} max={3000} defaultValue={row.target_length ?? 700}
          disabled={unlimited || disabled} required={!unlimited} /></label>
      </div>
      <label className={styles.check}><input type="checkbox" checked={unlimited} onChange={e => setUnlimited(e.target.checked)} />글자 수 제한 없음</label>
      <label>채용공고 링크<input type="url" name="postingUrl" defaultValue={row.posting_url} maxLength={2048} /></label>
      <label>자기소개서 직접 입력<textarea name="coverLetter" rows={6} defaultValue={row.cover_letter} maxLength={50000} /></label>
      <label>추가 요청사항<textarea name="notes" rows={3} defaultValue={row.notes} maxLength={2000} /></label>
      <label>관리자 메모<textarea name="adminNote" rows={3} defaultValue={row.admin_note} maxLength={4000} /></label>
      <button type="submit">접수 정보 저장</button>
    </fieldset>
  </form>;
}

export function SubmissionConsole({ enabled, engineEnabled }: { enabled: boolean; engineEnabled: boolean }) {
  const [rows, setRows] = useState<IndexRow[]>([]);
  const [total, setTotal] = useState(0);
  const [storage, setStorage] = useState(0);
  const [showDirectLink, setShowDirectLink] = useState(false);
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [engine, setEngine] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const detailRequest = useRef(0);
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    const params = new URLSearchParams({ page: String(page), search, status });
    const data = await request<{ rows: IndexRow[]; total: number; bytes: number; showDirectLink: boolean }>(api + "?" + params);
    setRows(data.rows);
    setTotal(data.total);
    setStorage(data.bytes);
    setShowDirectLink(data.showDirectLink);
  }, [enabled, page, search, status]);

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh().catch(caught => setError(caught.message)), 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  async function open(id: string, showSettings = false) {
    const token = ++detailRequest.current;
    const current = await request<{ row: Detail }>(api + "?id=" + id);
    if (token !== detailRequest.current) return;
    setDetail(current.row);
    setEngine(showSettings && current.row.status === "verified" && Boolean(current.row.product));
    setQuestions([]);
  }
  const detailId = detail?.id;
  const analysisActive = detail?.status === "queued" || detail?.status === "running";
  useEffect(() => {
    if (!detailId || !analysisActive) return;
    let active = true;
    let reading = false;
    const timer = window.setInterval(async () => {
      if (reading) return;
      reading = true;
      try {
        const data = await request<{ row: Detail }>(api + "?id=" + detailId);
        if (active) {
          setDetail(current => current?.id === detailId && ["queued", "running"].includes(current.status) ? data.row : current);
          if (!["queued", "running"].includes(data.row.status)) void refresh().catch(() => {});
        }
      } catch {
        // Keep the last visible state. The operator can also refresh manually.
      } finally {
        reading = false;
      }
    }, 7000);
    return () => { active = false; window.clearInterval(timer); };
  }, [detailId, analysisActive, refresh]);

  async function run(body: unknown, after?: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await request<{ status?: string }>(api, body);
      setNotice(result.status === "FAILED" || result.status === "SKIPPED" ? "발송 실패. 발송 설정을 확인해 주세요."
        : result.status === "SENDING" ? "발송 처리 중입니다." : "처리했습니다.");
      await after?.();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "처리 오류");
    } finally {
      await refresh().catch(() => setError(current => current || "목록을 갱신하지 못했습니다."));
      inFlight.current = false;
      setBusy(false);
    }
  }
  function remove(ids: string[]) {
    if (!ids.length || !window.confirm("선택한 접수와 원본 파일을 삭제할까요?")) return;
    void run({ action: "delete", ids }, async () => {
      if (detail && ids.includes(detail.id)) setDetail(null);
      setSelected([]);
    });
  }
  const editAllowed = detail && ["pending", "verified", "cancelled"].includes(detail.status);
  const update = (action: string, fields = {}) => {
    if (detail) void run({action, id: detail.id, ...fields}, () => open(detail.id, action === "verify" || (action === "edit" && detail.status === "verified")));
  };

  return <main className={styles.page}>
    <header><h1>외부 주문 접수</h1><p>전체 {total.toLocaleString("ko-KR")}건 · 파일 저장 용량 {bytes(storage)}</p></header>
    {!enabled && <p role="status">외부 고객 접수가 비활성 상태입니다.</p>}
    {notice && <p role="status" className={styles.success}>{notice}</p>}
    {error && <p role="alert" className={styles.warning}>{error}</p>}
    {enabled && <details className={styles.history}>
      <summary>접수 페이지 설정</summary>
      <p>현재 직접 이용 안내 {showDirectLink ? "노출" : "숨김"}. 판매처의 직거래 유도 정책을 확인한 뒤 설정하세요.</p>
      <a href="https://safety.smartstore.naver.com/main/rules/safety/regulation" target="_blank" rel="noopener noreferrer">스마트스토어 판매 이용규칙</a>
      <button type="button" disabled={busy} onClick={() => {
        if (showDirectLink || window.confirm("판매처 정책을 확인했으며 직접 이용 안내를 노출하시겠습니까?")) {
          void run({ action: "link-settings", showDirectLink: !showDirectLink });
        }
      }}>{showDirectLink ? "안내 숨기기" : "안내 노출하기"}</button>
    </details>}
    {enabled && <section className={styles.history}>
      <form className={styles.inline} onSubmit={event => {
        event.preventDefault();
        setSearch(String(new FormData(event.currentTarget).get("search") ?? "").trim());
        setPage(0);
      }}>
        <input aria-label="이름, 이메일, 주문번호 검색" name="search" placeholder="이름, 이메일, 주문번호" maxLength={120} />
        <button type="submit">검색</button>
        <select aria-label="처리 상태" value={status} onChange={event => { setStatus(event.target.value); setPage(0); }}>
          <option value="">모든 상태</option>
          {Object.entries(intakeStatuses).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <button type="button" onClick={() => void refresh().catch(caught => setError(caught.message))}>새로고침</button>
        <button type="button" disabled={busy || !selected.length} onClick={() => remove(selected)}>선택 삭제 ({selected.length})</button>
      </form>
      <div className={styles.inline}>
        <button disabled={page === 0} onClick={() => setPage(page - 1)}>이전</button>
        <span>{page + 1} / {Math.max(1, Math.ceil(total / 25))}</span>
        <button disabled={(page + 1) * 25 >= total} onClick={() => setPage(page + 1)}>다음</button>
      </div>
      {!rows.length && <p>접수 내역이 없습니다.</p>}
      {rows.map(row => <article key={row.id} className={styles.order}>
        <div className={styles.inline}>
          <label className={styles.check}><input type="checkbox" checked={selected.includes(row.id)}
            disabled={!selected.includes(row.id) && selected.length >= 25}
            onChange={e => setSelected(current => e.target.checked ? [...current, row.id] : current.filter(id => id !== row.id))} />선택</label>
          <b>{row.buyer_name} 구매 · {row.applicant_name} 신청</b><span>{statusLabel(row.status)}</span>
          <button type="button" disabled={busy} onClick={() => void open(row.id).catch(caught => setError(caught.message))}>상세 열기</button>
          {row.status === "verified" && row.product && engineEnabled && <button type="button" disabled={busy}
            onClick={() => void open(row.id, true).catch(caught => setError(caught.message))}>자료·설정 검수</button>}
        </div>
        <p>{row.sales_channel} · 주문 {row.order_number || "미입력"} · {row.email}</p>
        {(row.reported_purchase_name || row.reported_paid_amount_krw != null) && <p>고객 입력 구매 정보 · {[row.reported_purchase_name, row.reported_paid_amount_krw != null ? row.reported_paid_amount_krw.toLocaleString("ko-KR") + "원" : null].filter(Boolean).join(" · ")}</p>}
        <p>{revisionLabel(row.revision_type)} · {row.product ?? "상품 지정 전"} · 첨부 {row.attachments.length}개 ({bytes(row.attachments.reduce((total, file) => total + file.bytes, 0))})</p>
        <small>{date(row.created_at)} · {row.id}</small>
      </article>)}
    </section>}
    {detail && <section className={styles.history} aria-label="접수 상세">
      <div className={styles.inline}><h2>접수 상세 · {statusLabel(detail.status)}</h2>
        <button disabled={busy} onClick={() => void open(detail.id).catch(caught => setError(caught.message))}>상태 갱신</button>
        <button disabled={busy} onClick={() => { detailRequest.current++; setDetail(null); }}>닫기</button>
      </div>
      <p>{detail.id} · {detail.email}</p>
      <p>고객 입력 상품명 {detail.reported_purchase_name || "미입력"} · 결제 금액 {detail.reported_paid_amount_krw == null ? "미입력" : detail.reported_paid_amount_krw.toLocaleString("ko-KR") + "원"}</p>
      {detail.posting_url && <a href={detail.posting_url} target="_blank" rel="noopener noreferrer">고객 제출 채용공고</a>}
      <p>추가 요청사항 {detail.notes || "없음"}</p>
      {detail.cover_letter && <details><summary>제출한 자기소개서</summary><pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{detail.cover_letter}</pre></details>}
      <p>관리자 메모 {detail.admin_note || "없음"}</p>
      {detail.attachments.map(file => <div className={styles.inline} key={file.kind}>
        <a href={api + "?id=" + detail.id + "&file=" + file.kind} rel="noreferrer">{file.name} 다운로드</a>
        <span>{bytes(file.bytes)}</span>
        {(editAllowed || ["review", "sent", "failed"].includes(detail.status)) && <button disabled={busy} onClick={() => {
          if (window.confirm("이 원본 파일을 삭제할까요?")) update("remove-file", { kind: file.kind });
        }}>파일 삭제</button>}
      </div>)}
      {detail.analysisRunId && <section className={styles.order} aria-label="분석 진행 상태">
        <h3>첨삭 진행 상태</h3>
        <p>{detail.product} · {revisionLabel(detail.revision_type)} · {statusLabel(detail.status)}</p>
        {analysisActive && <p role="status">분석 중에는 이 화면에서 상태가 자동으로 갱신됩니다. 완료하면 결과를 검수하고 발송할 수 있습니다. 원본 파일과 접수 삭제는 분석 종료 후 가능합니다.</p>}
        <a href={"/meensoo/analyses/" + detail.analysisRunId}>기존 분석 상세</a>
      </section>}
      <div className={styles.inline}>
        {detail.status === "pending" && <button disabled={busy} onClick={() => update("verify")}>구매 내역 확인 완료</button>}
        {["pending", "verified"].includes(detail.status) && <button disabled={busy} onClick={() => update("cancel")}>접수 취소</button>}
        {(detail.status === "verified" || (detail.status === "queued" && !detail.analysisRunId)) && <button disabled={busy || !engineEnabled || !detail.product} onClick={() => setEngine(true)}>자료·설정 검수</button>}
        {detail.status === "verified" && !detail.product && <span>구매 상품을 지정한 뒤 시작할 수 있습니다.</span>}
        {detail.status === "failed" && <button disabled={busy} onClick={() => update("retry")}>분석 재시도</button>}
        {["review", "sent"].includes(detail.status) && <button disabled={busy} onClick={() => {
          void request<{ questions: Question[] }>(api + "?id=" + detail.id + "&review=1")
            .then(data => setQuestions(data.questions)).catch(caught => setError(caught.message));
        }}>결과 검수</button>}
        {detail.reviewed_at && ["review", "sent"].includes(detail.status) && <button disabled={busy} onClick={() => update("resend")}>{detail.status === "sent" ? "결과 재발송" : "검수한 결과 발송 재시도"}</button>}
        {!["queued", "running", "uploading"].includes(detail.status) && <button disabled={busy} onClick={() => remove([detail.id])}>접수 및 자료 삭제</button>}
      </div>
      {editAllowed && !engine && <EditSubmission key={JSON.stringify(detail)} row={detail} disabled={busy} save={input => update("edit", {input})} />}
      {!editAllowed && detail.analysisRunId && <form key={detail.id + detail.email + detail.admin_note} onSubmit={event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        update("contact", { email: fields.get("email"), adminNote: fields.get("adminNote") });
      }}>
        <fieldset className={styles.section} disabled={busy || detail.status === "deleting"}>
          <legend>연락처와 관리자 메모</legend>
          <label>결과 수신 이메일<input name="email" type="email" required defaultValue={detail.email} maxLength={254} /></label>
          <label>관리자 메모<textarea name="adminNote" rows={2} defaultValue={detail.admin_note} maxLength={4000} /></label>
          <button type="submit">연락처와 메모 저장</button>
        </fieldset>
      </form>}
      {engine && <ExternalOrderConsole key={detail.id} enabled={engineEnabled} submission={detail} onStarted={() => {
        setNotice("첨삭을 접수했습니다. 고객에게 시작 안내 메일을 보내고, 결과는 검수 후 발송할 수 있습니다.");
        void Promise.all([open(detail.id), refresh()]).catch(caught => setError(caught.message));
      }} />}
      {questions.length > 0 && <form className={styles.form} onSubmit={event => {
        event.preventDefault();
        const answers = Object.fromEntries(new FormData(event.currentTarget));
        update("send", { answers });
      }}><fieldset className={styles.section} disabled={busy || Boolean(detail.reviewed_at)}>
        <legend>최종 답변 검수</legend>
        {questions.map((q, index) => <label key={q.id}>{q.title || "문항 " + (index + 1)}
          <textarea name={q.id} defaultValue={q.answer} required maxLength={30000} rows={7} /></label>)}
        <button type="submit">검수 완료 및 결과 발송</button>
      </fieldset></form>}
      {!["cancelled", "uploading", "deleting"].includes(detail.status) && <form onSubmit={event => {
        event.preventDefault();
        update("supplement", {message: new FormData(event.currentTarget).get("message"), requestId: crypto.randomUUID()});
      }}><fieldset className={styles.section} disabled={busy}>
        <legend>자료 보완 요청</legend><label>고객에게 전달할 내용<textarea name="message" rows={3} required maxLength={2000} /></label>
        <button type="submit">자료 보완 요청 발송</button>
      </fieldset></form>}
      <details><summary>이메일 발송 이력</summary>
        <ul>{detail.mail_history.map((item, index) => <li key={index}>{date(item.at)} · {item.kind === "receipt" ? "접수 안내" : item.kind === "supplement" ? "자료 보완" : item.kind === "started" ? "첨삭 시작" : "결과 전달"} · {item.status === "SENT" ? "발송 요청 성공" : "발송 실패"}</li>)}</ul>
      </details>
    </section>}
  </main>;
}
