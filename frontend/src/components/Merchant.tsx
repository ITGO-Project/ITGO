"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  CircleCheck,
  ClipboardCheck,
  Clock3,
  FileText,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  MapPin,
  ReceiptText,
  ScanLine,
  Store,
  Ticket,
  X,
} from "lucide-react";
import { Action, Header, Notice, Sheet } from "./Shell";
import { SettlementPanel } from "./Journey";
import { MonthlyOrders, FundingCard } from "./MerchantReview";
import { MerchantCouponHistory, OrderLedger, Verification } from "./CouponRecords";
import Scanner from "./Scanner";
import {
  api,
  ApiError,
  day,
  fmtTime,
  reasons,
  short,
  won,
  type Dashboard,
  type Entry,
  type Proof,
} from "@/lib/api";
type Screen = "home" | "counter" | "result" | "proof" | "uses";
type Sale = { order: string; code: string; gross: number };
const shopOptions = ["해운대 갈비집 A", "광안리 카페 B", "이기대 소품샵 C"];
export default function Merchant() {
  const [state, setState] = useState<Dashboard | null>(null),
    [screen, setScreen] = useState<Screen>("home");
  const [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [shopId, setShopId] = useState(2),
    [pin, setPin] = useState("");
  const [code, setCode] = useState(""),
    [gross, setGross] = useState(""),
    [scanned, setScanned] = useState(false);
  const amountInput = useRef<HTMLInputElement>(null);
  const resultTitle = useRef<HTMLHeadingElement>(null);
  const [proofFrom, setProofFrom] = useState<"home" | "result" | "uses">("home");
  const [usedOrders, setUsedOrders] = useState<Entry[]>([]);
  const [moreUses, setMoreUses] = useState(false);
  const [codeTouched, setCodeTouched] = useState(false);
  const [order, setOrder] = useState<Sale | null>(null),
    [result, setResult] = useState<Entry | null>(null),
    [proof, setProof] = useState<Proof | null>(null);
  const [planOpen, setPlanOpen] = useState(false),
    [purpose, setPurpose] = useState(""),
    [target, setTarget] = useState("");
  const applicationId = useRef("");
  const validTerms = purpose.trim().length >= 2 && Number.isSafeInteger(Number(target))
    && Number(target) >= 10000 && Number(target) <= 1000000000;
  function openPlan() {
    const terms = state?.funding?.[0] ?? state?.plan[0];
    setPurpose(terms?.purpose ?? "");
    setTarget(terms ? String(terms.amount) : "");
    applicationId.current = crypto.randomUUID();
    setError("");
    setPlanOpen(true);
  }
  useEffect(() => {
    if (screen === "counter" && scanned) amountInput.current?.focus();
    if (screen === "result") resultTitle.current?.focus();
  }, [screen, scanned]);
  useEffect(() => {
    let live = true;
    api<Dashboard>("/merchant/state")
      .then((s) => {
        if (live) setState(s);
      })
      .catch((e) => {
        if (live && !(e instanceof ApiError && e.status === 401)) setError(e.message);
      })
      .finally(() => {
        if (live) setReady(true);
      });
    return () => {
      live = false;
    };
  }, []);
  function go(s: Screen) {
    setError("");
    setScreen(s);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function closeTerminal() {
    setState(null);
    setPin("");
    setPlanOpen(false);
    setPurpose("");
    setTarget("");
    applicationId.current = "";
    setOrder(null);
    setResult(null);
    setProof(null);
    setUsedOrders([]);
    setCode("");
    setGross("");
    setScanned(false);
    go("home");
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401 && state) {
        closeTerminal();
      }
      setError(e instanceof Error ? e.message : "연결을 확인해 주세요.");
    } finally {
      setBusy(false);
    }
  }
  async function dashboard() {
    setState(await api<Dashboard>("/merchant/state"));
    go("home");
  }
  function newOrder(keep = false) {
    setOrder(null);
    setResult(null);
    setProof(null);
    setCodeTouched(false);
    if (!keep) {
      setCode("");
      setGross("");
      setScanned(false);
    }
    go("counter");
  }
  const terminalSlot = state ? "itgo:terminal:pending:" + state.shop.id : "";
  function readPending(): Sale | null {
    try {
      const saved = sessionStorage.getItem(terminalSlot);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  }
  async function submit(previous?: Sale) {
    const amount = Number(gross),
      value = code.trim().toUpperCase();
    const cached = order || readPending();
    const sale =
      previous ||
      (cached && cached.gross === amount && cached.code === value
        ? cached
        : { order: crypto.randomUUID(), code: value, gross: amount });
    setOrder(sale);
    sessionStorage.setItem(terminalSlot, JSON.stringify(sale));
    let row: Entry;
    try {
      row = await api<Entry>("/merchant/orders", sale);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && typeof e.data.tx === "string")
        row = e.data as unknown as Entry;
      else {
        if (e instanceof ApiError && [400, 404, 409, 410].includes(e.status)) {
          sessionStorage.removeItem(terminalSlot);
          setOrder(null);
        }
        if (!(e instanceof ApiError) || e.status >= 500) {
          throw new Error(
            "아직 할인 적용 여부를 확인할 수 없어요. 같은 주문으로 다시 확인해 주세요.",
          );
        }
        throw e;
      }
    }
    sessionStorage.removeItem(terminalSlot);
    setResult(row);
    go("result");
  }
  async function openProof(orderId: string) {
    const verified = await api<Proof>("/merchant/proof/" + orderId);
    if (screen !== "proof")
      setProofFrom(screen === "result" || screen === "uses" ? screen : "home");
    setProof(verified);
    go("proof");
  }
  async function loadUses(before?: string) {
    const result = await api<{ orders: Entry[]; has_more: boolean }>(
      "/merchant/uses" + (before ? "?before=" + encodeURIComponent(before) : ""),
    );
    setUsedOrders((previous) => (before ? [...previous, ...result.orders] : result.orders));
    setMoreUses(result.has_more);
    if (!before) {
      setPlanOpen(false);
      go("uses");
    }
  }
  const codeOk = /^ITGO1-[A-F0-9]{20}$/.test(code.trim().toUpperCase());
  const minimum = state?.shop.minimum ?? 0;
  const amountHint = !gross
    ? ""
    : Number(gross) < minimum
      ? `이 가게 쿠폰은 ${won(minimum)} 이상 주문할 때 쓸 수 있어요.`
      : Number(gross) > 10000000
        ? "주문 금액은 1,000만 원까지 입력할 수 있어요."
        : "";
  const formOk = scanned && codeOk && Number(gross) > 0 && !amountHint;
  const retryingOrder =
    order && order.gross === Number(gross) && order.code === code.trim().toUpperCase();
  const back = () => {
    if (screen === "uses") {
      go("home");
      setPlanOpen(true);
      return;
    }
    if (screen === "proof" && proofFrom !== "home") {
      go(proofFrom);
      return;
    }
    void run(dashboard);
  };
  return (
    <>
      <Header merchant back={state && screen !== "home" ? back : undefined} />
      <main className="partner">
        <div className="partner-inner">
          {!ready ? (
            <div className="loading-panel">매장 정보를 불러오고 있어요…</div>
          ) : !state ? (
            <section className="login-card">
              <div className="symbol">
                <Store />
              </div>
              <span className="eyebrow">ITGO 파트너</span>
              <h1>매장에 로그인</h1>
              <p>쿠폰을 확인하고 우리 가게의 이용 기록을 확인하세요.</p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(async () => {
                    setState(await api<Dashboard>("/merchant/login", { shop: shopId, key: pin }));
                    setPin("");
                    go("home");
                  });
                }}
              >
                <label className="field">
                  가맹점
                  <select value={shopId} onChange={(e) => setShopId(Number(e.target.value))}>
                    {shopOptions.map((s, i) => (
                      <option key={s} value={i + 1}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  매장 접근 키
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    required
                  />
                </label>
                {error && <Notice>{error}</Notice>}
                <Action type="submit" disabled={!pin} busy={busy}>
                  매장 열기 <ArrowRight size={17} />
                </Action>
              </form>
            </section>
          ) : (
            <>
              {screen === "home" && (
                <>
                  <div className="partner-title">
                    <div>
                      <span className="eyebrow">
                        <MapPin size={14} />
                        {state.shop.area} · 가맹점
                      </span>
                      <h1>{state.shop.name}</h1>
                    </div>
                    <button
                      className="icon"
                      aria-label="매장 로그아웃"
                      onClick={() =>
                        void run(async () => {
                          await api("/merchant/logout", {});
                          closeTerminal();
                        })
                      }
                    >
                      <LogOut size={18} />
                    </button>
                  </div>
                  <div className="partner-grid">
                    <div className="partner-metrics">
                      <div className="metric-feature">
                        <span>
                          <Ticket size={17} /> 쿠폰 사용
                        </span>
                        <strong data-testid="merchant-uses">
                          {state.totals.uses}
                          <small>건</small>
                        </strong>
                        <p>이 가게에 발급된 쿠폰 {state.issued}장</p>
                      </div>
                      <div className="metric-pair">
                        <div>
                          <small>쿠폰 사용 거래액</small>
                          <b>{won(state.totals.gross)}</b>
                        </div>
                        <div>
                          <small>적용한 할인</small>
                          <b>{won(state.totals.discount)}</b>
                        </div>
                      </div>
                      <Action onClick={() => newOrder()}>
                        <ScanLine size={18} />
                        쿠폰 QR 확인
                      </Action>
                      <a className="insights-shortcut" href="#store-insights">거래 실적·성장 자금 신청 <ChevronRight size={15}/></a>
                    </div>
                    <section className="card history">
                      <div className="section-heading">
                        <h2>매장 이용 기록</h2>
                        <button
                          className="text-button"
                          onClick={() => void run(dashboard)}
                          disabled={busy}
                        >
                          새로고침
                        </button>
                      </div>
                      {!state.logs.length ? (
                        <div className="empty-line">
                          <ReceiptText size={22} />
                          <span>첫 쿠폰 사용을 기다리고 있어요.</span>
                        </div>
                      ) : (
                        state.logs.map((e) => (
                          <button
                            className="log-row"
                            key={e.order_id}
                            onClick={() => void run(() => openProof(e.order_id))}
                          >
                            <span className={"ledger-symbol " + (e.reason ? "blocked" : "")}>
                              {e.reason ? <LockKeyhole size={17} /> : <ClipboardCheck size={18} />}
                            </span>
                            <span>
                              <b>{e.reason === 0 ? "쿠폰 사용 완료" : reasons[e.reason]}</b>
                              <small>
                                {fmtTime(e.created)} · 쿠폰 #{e.token}
                              </small>
                            </span>
                            <strong>{e.reason ? "사용 거절" : won(e.discount) + " 할인"}</strong>
                            <ChevronRight size={14} />
                          </button>
                        ))
                      )}
                    </section>
                  </div>
                  <SettlementPanel/>
                  <div className="merchant-insights" id="store-insights" tabIndex={-1}>
                    {state.months && <MonthlyOrders months={state.months}/>}
                    {state.funding
                      ? <FundingCard app={state.funding[0]} draft={state.plan[0]} edit={openPlan}/>
                      : <Action secondary onClick={openPlan}>가게 성장 계획 {state.plan[0] ? "보기" : "작성"}</Action>}
                  </div>
                </>
              )}
              {screen === "counter" && (
                <section className="panel-narrow">
                  <div className="title-block">
                    <span className="eyebrow">
                      <ScanLine size={15} />
                      {state.shop.name}
                    </span>
                    <h1>{scanned ? "주문 금액 입력" : "쿠폰 QR 확인"}</h1>
                    {!scanned && <p>손님이 보여주는 쿠폰 QR을 읽어주세요.</p>}
                  </div>
                  <form
                    className="card counter-card"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (formOk) void run(() => submit());
                    }}
                  >
                    {!scanned ? (
                      <>
                        <Scanner
                          onCode={(v) => {
                            setCode(v);
                            setScanned(true);
                            setCodeTouched(false);
                            setError("");
                          }}
                          onError={setError}
                        />
                        <details className="manual-entry">
                          <summary>쿠폰 코드 직접 입력</summary>
                          <label className="field">
                            쿠폰 코드
                            <input
                              aria-label="쿠폰 코드"
                              autoCapitalize="characters"
                              spellCheck={false}
                              autoComplete="off"
                              placeholder="ITGO1-…"
                              value={code}
                              aria-invalid={codeTouched && !codeOk}
                              aria-describedby={
                                codeTouched && !codeOk ? "coupon-code-error" : undefined
                              }
                              onBlur={() => setCodeTouched(Boolean(code.trim()))}
                              onKeyDown={(event) => {
                                if (event.key === "Enter") {
                                  event.preventDefault();
                                  setCodeTouched(true);
                                  if (codeOk) {
                                    setScanned(true);
                                    setError("");
                                  }
                                }
                              }}
                              onChange={(e) => {
                                setCode(e.target.value.toUpperCase());
                                setCodeTouched(false);
                              }}
                            />
                          </label>
                          {codeTouched && !codeOk && (
                            <p className="field-error" id="coupon-code-error" role="status">
                              손님의 QR 아래에 있는 직원용 입력 코드를 끝까지 입력해 주세요.
                            </p>
                          )}
                          <Action
                            secondary
                            disabled={!code.trim()}
                            onClick={() => {
                              setCodeTouched(true);
                              if (codeOk) {
                                setScanned(true);
                                setError("");
                              }
                            }}
                          >
                            입력 코드 확인
                          </Action>
                        </details>
                      </>
                    ) : (
                      <>
                        <div className="scan-ok">
                          <span role="status">
                            <CircleCheck size={16} /> 쿠폰 코드를 읽었어요
                          </span>
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => {
                              setCode("");
                              setScanned(false);
                              setCodeTouched(false);
                              setError("");
                            }}
                          >
                            다시 읽기
                          </button>
                        </div>
                        <label className="field">
                          할인 전 주문 금액
                          <div className="money-field">
                            <input
                              aria-label="할인 전 주문 금액"
                              ref={amountInput}
                              aria-invalid={Boolean(amountHint)}
                              aria-describedby="amount-hint"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              placeholder="0"
                              value={gross}
                              onChange={(e) => setGross(e.target.value.replace(/[^0-9]/g, ""))}
                            />
                            <b>원</b>
                          </div>
                        </label>
                        <p
                          className={amountHint ? "field-error" : "hint"}
                          id="amount-hint"
                          role="status"
                        >
                          {amountHint ||
                            `${won(minimum)} 이상 주문 시 ${won(state.shop.discount)} 할인`}
                        </p>
                        <Action type="submit" disabled={!formOk} busy={busy}>
                          {busy
                            ? "사용 여부 확인 중"
                            : retryingOrder
                              ? "같은 주문 다시 확인"
                              : "쿠폰 사용 확정"}{" "}
                          <ArrowRight size={17} />
                        </Action>
                      </>
                    )}
                    {error && <Notice>{error}</Notice>}
                  </form>
                </section>
              )}
              {screen === "result" && result && (
                <section className="panel-narrow">
                  <article className="card sale-result">
                    <div className={"result-icon " + (result.reason ? "warn" : "")}>
                      {result.reason ? <LockKeyhole size={30} /> : <Check size={33} />}
                    </div>
                    <span className="eyebrow">{state.shop.name}</span>
                    <h1 ref={resultTitle} tabIndex={-1}>
                      {result.reason === 0
                        ? "쿠폰 사용 완료"
                        : result.reason === 5
                          ? "이미 사용한 쿠폰이에요"
                          : reasons[result.reason]}
                    </h1>
                    <p>
                      {result.reason === 0
                        ? `이번 주문에서 ${won(result.discount)}을 할인했어요.`
                        : result.reason === 5
                          ? "앞선 주문에서 사용했어요. 이번 주문의 할인은 0원이에요."
                          : "이 주문에는 할인을 적용하지 않았어요."}
                    </p>
                    <dl className="facts">
                      <div>
                        <dt>주문 금액</dt>
                        <dd>{won(result.gross)}</dd>
                      </div>
                      <div>
                        <dt>쿠폰 할인</dt>
                        <dd>
                          {result.discount > 0 ? "−" : ""}
                          {won(result.discount)}
                        </dd>
                      </div>
                      <div className="total">
                        <dt>할인 후 주문 금액</dt>
                        <dd>{won(result.gross - result.discount)}</dd>
                      </div>
                      <div>
                        <dt>주문 번호</dt>
                        <dd>{short(result.order_id)}</dd>
                      </div>
                    </dl>
                    <Action onClick={() => newOrder()}>
                      <ScanLine size={17} /> 다음 쿠폰 스캔
                    </Action>
                    <Action secondary busy={busy} onClick={() => void run(dashboard)}>
                      매장 이용 기록 보기
                    </Action>
                    <button
                      className="text-button"
                      onClick={() => void run(() => openProof(result.order_id))}
                    >
                      이 주문의 거래 증빙 보기
                    </button>
                  </article>
                  {result.reason === 0 && (
                    <details className="card counter-tools">
                      <summary>같은 주문이나 쿠폰 다시 확인</summary>
                      <button className="link-row" onClick={() => newOrder(true)}>
                        <ReceiptText size={17} />
                        같은 쿠폰으로 새 주문 <ChevronRight size={15} />
                      </button>
                      <button
                        className="link-row"
                        disabled={busy || !order}
                        onClick={() => {
                          if (order) void run(() => submit(order));
                        }}
                      >
                        <Clock3 size={17} />
                        같은 주문 다시 확인 <ChevronRight size={15} />
                      </button>
                    </details>
                  )}
                </section>
              )}
              {screen === "uses" && (
                <section className="panel-narrow">
                  <div className="title-block">
                    <span className="eyebrow">{state.shop.name}</span>
                    <h1>쿠폰 사용 실적</h1>
                  </div>
                  <div className="card">
                    {usedOrders.map((entry) => (
                      <button
                        className="history-order"
                        key={entry.order_id}
                        disabled={busy}
                        onClick={() => void run(() => openProof(entry.order_id))}
                      >
                        <ReceiptText size={18} />
                        <span className="history-label">
                          <b>쿠폰 #{entry.token}</b>
                          <small>
                            {day(entry.created)} {fmtTime(entry.created)}
                          </small>
                        </span>
                        <strong>{won(entry.discount)} 할인</strong>
                        <ChevronRight size={15} />
                      </button>
                    ))}
                    {!usedOrders.length && (
                      <p className="muted">아직 사용이 확정된 주문이 없어요.</p>
                    )}
                    {moreUses && (
                      <Action
                        secondary
                        busy={busy}
                        onClick={() =>
                          void run(() => loadUses(usedOrders[usedOrders.length - 1].order_id))
                        }
                      >
                        이전 주문 더 보기
                      </Action>
                    )}
                  </div>
                </section>
              )}
              {screen === "proof" && proof && (
                <section className="panel-narrow merchant-record">
                  <div className="title-block">
                    <span className="eyebrow">
                      <ReceiptText size={15} />
                      {state.shop.name} · 쿠폰 #{proof.receipt.token}
                    </span>
                    <h1>
                      {proof.receipt.reason === 0
                        ? won(proof.receipt.discount) + " 할인을 적용했어요"
                        : proof.receipt.reason === 5
                          ? "이미 쓴 쿠폰이라 할인을 적용하지 않았어요"
                          : reasons[proof.receipt.reason]}
                    </h1>
                    <p>
                      {day(proof.receipt.created)} {fmtTime(proof.receipt.created)} · 주문{" "}
                      {won(proof.receipt.gross)}
                    </p>
                    <Verification verified={proof.verified} />
                  </div>
                  <MerchantCouponHistory
                    proof={proof}
                    busy={busy}
                    onSelect={(id) => void run(() => openProof(id))}
                  />
                  <OrderLedger key={proof.receipt.tx} proof={proof} />
                  <Action secondary busy={busy} onClick={() => void run(dashboard)}>
                    매장으로 돌아가기
                  </Action>
                </section>
              )}
              {error && !planOpen && screen !== "counter" && <Notice>{error}</Notice>}
              {planOpen && (
                <Sheet title="가게 성장 계획" onClose={() => {if (!busy) setPlanOpen(false);}}>
                  <span className="eyebrow">
                    <Store size={13} />
                    {state.shop.name}
                  </span>
                  <dl className="facts">
                    <div>
                      <dt>확인된 쿠폰 사용</dt>
                      <dd>
                        {state.totals.uses ? (
                          <button
                            className="growth-uses"
                            aria-label={"확인된 쿠폰 사용 " + state.totals.uses + "건의 주문 보기"}
                            disabled={busy}
                            onClick={() => void run(() => loadUses())}
                          >
                            {state.totals.uses}건 <ChevronRight size={16} />
                          </button>
                        ) : (
                          "0건"
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>쿠폰 사용 거래액</dt>
                      <dd>{won(state.totals.gross)}</dd>
                    </div>
                  </dl>
                  <label className="field">
                    어디에 사용할 예정인가요?
                    <textarea
                      value={purpose}
                      maxLength={300}
                      onChange={(e) => setPurpose(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    필요 금액 (원)
                    <input
                      inputMode="numeric"
                      maxLength={10}
                      value={target}
                      onChange={(e) => setTarget(e.target.value.replace(/[^0-9]/g, ""))}
                    />
                  </label>
                  {error && <Notice>{error}</Notice>}
                  {state.funding && <>
                  <p className="funding-consent">제출한 신청서는 수정할 수 없어요. 확인된 쿠폰 거래 실적을 심사 참고 자료로 함께 제출해요.</p>
                  <Action busy={busy} disabled={!validTerms}
                    onClick={() => void run(async () => {
                      setState(await api<Dashboard>("/merchant/funding", {
                        id: applicationId.current, purpose, amount: Number(target),
                      }));
                      setPlanOpen(false);
                    })}>
                    성장 자금 신청서 제출
                  </Action>
                  </>}
                  <Action
                    secondary
                    busy={busy}
                    disabled={!validTerms}
                    onClick={() =>
                      void run(async () => {
                        setState(
                          await api<Dashboard>("/merchant/plan", {
                            purpose,
                            amount: Number(target),
                          }),
                        );
                        setPlanOpen(false);
                      })
                    }
                  >
                    초안 저장
                  </Action>
                </Sheet>
              )}
            </>
          )}
        </div>
      </main>
    </>
  );
}
