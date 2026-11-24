"use client";
import { useEffect, useState } from "react";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  CircleCheck,
  ClipboardCheck,
  Clock3,
  FileText,
  Landmark,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  MapPin,
  ReceiptText,
  ScanLine,
  ShieldCheck,
  Store,
  Ticket,
  TriangleAlert,
  X,
} from "lucide-react";
import { Action, Header, Notice, Sheet } from "./Shell";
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
type Screen = "home" | "counter" | "result" | "proof";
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
  const [order, setOrder] = useState<Sale | null>(null),
    [result, setResult] = useState<Entry | null>(null),
    [proof, setProof] = useState<Proof | null>(null);
  const [planOpen, setPlanOpen] = useState(false),
    [purpose, setPurpose] = useState(""),
    [target, setTarget] = useState("");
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
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401 && state) {
        setState(null);
        setPin("");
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
        throw e;
      }
    }
    sessionStorage.removeItem(terminalSlot);
    setResult(row);
    go("result");
  }
  async function openProof(row: Entry) {
    const verified = await api<Proof>("/merchant/proof/" + row.order_id);
    setProof(verified);
    go("proof");
  }
  const formOk =
    /^ITGO1-[A-F0-9]{20}$/.test(code.trim().toUpperCase()) &&
    /^\d+$/.test(gross) &&
    Number(gross) > 0 &&
    Number(gross) <= 10000000;
  return (
    <>
      <Header merchant back={state && screen !== "home" ? () => void run(dashboard) : undefined} />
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
                      <p>우리 가게의 관광패스 이용 현황이에요.</p>
                    </div>
                    <button
                      className="icon"
                      aria-label="매장 로그아웃"
                      onClick={() =>
                        void run(async () => {
                          await api("/merchant/logout", {});
                          setState(null);
                          setOrder(null);
                          setResult(null);
                          setProof(null);
                          setCode("");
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
                            onClick={() => void run(() => openProof(e))}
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
                  <button
                    className="link-row"
                    onClick={() => {
                      setPurpose(state.plan[0]?.purpose || "");
                      setTarget(state.plan.length ? String(state.plan[0].amount) : "");
                      setPlanOpen(true);
                    }}
                  >
                    <Landmark size={18} />
                    <span>가게 성장 계획 {state.plan.length ? "보기" : "작성"}</span>
                    <ChevronRight size={16} />
                  </button>
                </>
              )}
              {screen === "counter" && (
                <section className="panel-narrow">
                  <div className="title-block">
                    <span className="eyebrow">
                      <ScanLine size={15} />
                      {state.shop.name}
                    </span>
                    <h1>쿠폰 QR 확인</h1>
                    <p>손님이 보여주는 쿠폰을 읽고, 할인 전 주문 금액을 입력하세요.</p>
                  </div>
                  <form
                    className="card counter-card"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void run(() => submit());
                    }}
                  >
                    <Scanner
                      onCode={(v) => {
                        setCode(v);
                        setScanned(true);
                        setError("");
                      }}
                      onError={setError}
                    />
                    {scanned && (
                      <div className="scan-ok">
                        <CircleCheck size={16} /> 쿠폰 QR을 읽었어요
                      </div>
                    )}
                    <label className="field">
                      쿠폰 코드
                      <input
                        aria-label="쿠폰 코드"
                        autoCapitalize="characters"
                        spellCheck={false}
                        autoComplete="off"
                        placeholder="ITGO1-…"
                        value={code}
                        onChange={(e) => {
                          setCode(e.target.value.toUpperCase());
                          setScanned(false);
                        }}
                      />
                    </label>
                    <label className="field">
                      할인 전 주문 금액
                      <div className="money-field">
                        <input
                          aria-label="할인 전 주문 금액"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          placeholder="0"
                          value={gross}
                          onChange={(e) => setGross(e.target.value.replace(/[^0-9]/g, ""))}
                        />
                        <b>원</b>
                      </div>
                    </label>
                    <p className="hint">로컬 매장 주문으로 쿠폰 사용을 확인해요.</p>
                    <Action type="submit" disabled={!formOk} busy={busy}>
                      쿠폰 사용 요청 <ArrowRight size={17} />
                    </Action>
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
                    <h1>
                      {result.reason === 0
                        ? "쿠폰 사용 완료"
                        : result.reason === 5
                          ? "이미 사용한 쿠폰이에요"
                          : reasons[result.reason]}
                    </h1>
                    <p>
                      {result.reason === 0
                        ? "이 주문에 할인을 한 번 적용했어요."
                        : "이 주문에는 할인을 적용하지 않았어요."}
                    </p>
                    <dl className="facts">
                      <div>
                        <dt>쿠폰</dt>
                        <dd>#{result.token}</dd>
                      </div>
                      <div>
                        <dt>주문 금액</dt>
                        <dd>{won(result.gross)}</dd>
                      </div>
                      <div>
                        <dt>적용한 할인</dt>
                        <dd>{won(result.discount)}</dd>
                      </div>
                      {result.reason === 0 && (
                        <div className="total">
                          <dt>할인 후 금액</dt>
                          <dd>{won(result.gross - result.discount)}</dd>
                        </div>
                      )}
                      <div>
                        <dt>주문 번호</dt>
                        <dd>{short(result.order_id)}</dd>
                      </div>
                    </dl>
                    <Action onClick={() => void run(dashboard)}>
                      매장 이용 기록 보기 <ChevronRight size={16} />
                    </Action>
                    <button className="text-button" onClick={() => void run(() => openProof(result))}>
                      이 주문의 기술 증빙
                    </button>
                  </article>
                  {result.reason === 0 && (
                    <div className="card counter-tools">
                      <h2>주문 확인</h2>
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
                    </div>
                  )}
                </section>
              )}
              {screen === "proof" && proof && (
                <section className="panel-narrow">
                  <div className="title-block">
                    <span className="eyebrow">
                      <Activity size={15} />
                      {proof.network} · 체인 {proof.chain_id}
                    </span>
                    <h1>거래 증빙</h1>
                    <p>매장 주문과 컨트랙트 영수증을 대조했어요.</p>
                  </div>
                  <article className="card proof-card">
                    <div className={"proof-banner " + (!proof.verified ? "warn" : "")}>
                      {proof.verified ? <ShieldCheck size={25} /> : <TriangleAlert size={25} />}
                      <div>
                        <b>{proof.verified ? "주문·체인 기록 일치" : "기록 확인 필요"}</b>
                        <small>
                          {proof.event} · 블록 #{proof.receipt.block_no}
                        </small>
                      </div>
                    </div>
                    <dl className="facts">
                      <div>
                        <dt>쿠폰 상태</dt>
                        <dd>{reasons[proof.receipt.reason]}</dd>
                      </div>
                      <div>
                        <dt>쿠폰 번호</dt>
                        <dd>#{proof.receipt.token}</dd>
                      </div>
                      <div>
                        <dt>적용한 할인</dt>
                        <dd>{won(proof.receipt.discount)}</dd>
                      </div>
                    </dl>
                    <div className="hash-stack">
                      <label>
                        매장 주문 번호<code>{proof.receipt.order_id}</code>
                      </label>
                      <label>
                        거래 해시<code>{proof.receipt.tx}</code>
                      </label>
                      <details>
                        <summary>검증 값 전체 보기</summary>
                        <label>
                          컨트랙트<code>{proof.contract}</code>
                        </label>
                        <label>
                          주문 참조값<code>{proof.order_ref}</code>
                        </label>
                        <label>
                          블록 해시<code>{proof.receipt.block_hash}</code>
                        </label>
                      </details>
                    </div>
                    <Action secondary onClick={() => void run(dashboard)}>
                      매장으로 돌아가기
                    </Action>
                  </article>
                </section>
              )}
              {error && !planOpen && <Notice>{error}</Notice>}
              {planOpen && (
                <Sheet title="가게 성장 계획" onClose={() => setPlanOpen(false)}>
                  <span className="eyebrow">
                    <Store size={13} />
                    {state.shop.name}
                  </span>
                  <dl className="facts">
                    <div>
                      <dt>확인된 쿠폰 사용</dt>
                      <dd>{state.totals.uses}건</dd>
                    </div>
                    <div>
                      <dt>쿠폰 사용 거래액</dt>
                      <dd>{won(state.totals.gross)}</dd>
                    </div>
                  </dl>
                  <p className="muted">
                    이용 실적과 함께 가게의 다음 계획을 보관해요. 금융 심사를 받으려면 별도 신청이
                    필요해요.
                  </p>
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
                      value={target}
                      onChange={(e) => setTarget(e.target.value.replace(/[^0-9]/g, ""))}
                    />
                  </label>
                  {error && <Notice>{error}</Notice>}
                  <Action
                    busy={busy}
                    disabled={purpose.trim().length < 2 || Number(target) < 10000}
                    onClick={() =>
                      void run(async () => {
                        setState(
                          await api<Dashboard>("/merchant/plan", { purpose, amount: Number(target) }),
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
