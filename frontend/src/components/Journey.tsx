"use client";
import { useEffect, useState } from "react";
import { ArrowRight, ArrowUpRight, BadgeCheck, Check, ChevronRight, CircleCheck, CircleMinus, Clock3, Landmark, ReceiptText, Ticket } from "lucide-react";
import { Action, Notice, Sheet } from "./Shell";
import { Brand } from "./Brand";
import { ApiError, api, short, won, type Wallet } from "@/lib/api";
import { subscribe } from "@/lib/metamask";

export type Connection = {
  address: string;
  checkout: string;
  payco_available: boolean;
  payco_linked: boolean;
};
export const disconnected: Connection = {
  address: "",
  checkout: "unavailable",
  payco_available: false,
  payco_linked: false,
};
type Order = { id: string; amount: number; state: string; course: number };
type Holding = {
  chain: number;
  quantity: string;
  eligible: boolean;
  block: number;
  can_join: boolean;
  benefit_open: boolean;
  attestation_uid: string;
  participation_tx?: string;
  failed_participation_tx?: string;
  reward: { token: number; tx: string; source_chain: number; source_block: number; source_hash: string }[];
};
type Activity = {
  uses: number;
  recent?: { token: number; used_at: string; discount: number }[];
  evidence?: {
    tx: string;
    block: number;
    discount: number;
    verified: boolean;
    chain: number;
    anchor?: { destination_chain: number; destination_tx: string };
  };
};
export function describe(error: unknown) {
  const code = (error as { code?: number })?.code;
  if (code === 4001) return "지갑 요청을 취소했어요.";
  if (code === 4100) return "MetaMask에서 이 계정의 연결을 허용한 뒤 다시 눌러 주세요.";
  return error instanceof Error ? error.message : "잠시 후 다시 시도해 주세요.";
}
export function PayButton({
  course,
  price,
  name,
  claimed,
  connection,
  login,
  done,
}: {
  course: number;
  price: number;
  name: string;
  claimed: boolean;
  connection: Connection;
  login: () => Promise<string>;
  done: (wallet?: Wallet) => void;
}) {
  const [order, setOrder] = useState<Order | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function open() {
    setBusy(true);
    setError("");
    try {
      if (claimed) {
        done();
        return;
      }
      if (!connection.address) await login();
      const result = await api<Order>("/checkouts/" + course, {});
      setOrder(result);
    } catch (e) {
      setError(describe(e));
    } finally {
      setBusy(false);
    }
  }
  async function confirm() {
    if (!order) return;
    setBusy(true);
    setError("");
    try {
      let w: Wallet | undefined;
      try {
        w = await api<Wallet>("/checkouts/" + order.id + "/sandbox-approval", {});
      } catch (failure) {
        if (!(failure instanceof ApiError) || failure.data.code !== "LEDGER_UNAVAILABLE") throw failure;
        // Approval is durable. Wait for its issued pass without submitting another payment.
        for (let attempt = 0; attempt < 14; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 1200));
          const wallet = await api<Wallet>("/wallet");
          if (wallet.passes.some(pass => pass.course === order.course)) { w = wallet; break; }
        }
        if (!w) throw failure;
      }
      setOrder(null);
      done(w);
    } catch (e) {
      setError(describe(e));
    } finally {
      setBusy(false);
    }
  }
  const close = () => {
    if (busy) return;
    if (order && order.state === "open")
      void api("/checkouts/" + order.id + "/cancel", {}).catch(() => {});
    setOrder(null);
    setError("");
  };
  return (
    <>
      {error && !order && <Notice>{error}</Notice>}
      <Action
        busy={busy}
        disabled={!claimed && connection.checkout === "unavailable"}
        onClick={() => void open()}
      >
        {claimed
          ? "내 패스 열기"
          : connection.checkout === "sandbox"
            ? won(price) + "에 패스 구매"
            : "패스 구매 준비 중"}{" "}
        <ArrowRight size={16} />
      </Action>
      {order && (
        <Sheet title="관광패스 구매" onClose={close}>
          <div className="journey-copy">
            <div className="provider-line"><Brand name="payco" /> <span>결제 수단</span></div>
            <h3>{name}</h3>
            <div className="journey-pair">
              <span>패스 이용료</span>
              <strong>{won(order.amount)}</strong>
            </div>
            {error && <Notice>{error}</Notice>}
            <Action busy={busy} onClick={() => void confirm()}>
              {order.state === "approved" ? "발급된 패스 확인" : "결제하고 패스 받기"}
            </Action>
          </div>
        </Sheet>
      )}
    </>
  );
}
export function GrowthCard({
  address,
  login,
  onReward,
}: {
  address: string;
  login: () => Promise<string>;
  onReward: () => void;
}) {
  const [open, setOpen] = useState(false),
    [holding, setHolding] = useState<Holding | null>(null),
    [activity, setActivity] = useState<Activity | null>(null);
  const [consent, setConsent] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [pending, setPending] = useState("");
  const submittedTx = (pending !== holding?.failed_participation_tx && pending) || holding?.participation_tx;
  const receiptTx = submittedTx || holding?.failed_participation_tx;
  useEffect(() => {
    setHolding(null);
    setConsent(false);
    setPending("");
  }, [address]);
  useEffect(() => {
    if (!open) return;
    let active = true;
    api<Activity>("/growth/activity")
      .then((v) => active && setActivity(v))
      .catch((e) => active && setError(describe(e)));
    return () => {
      active = false;
    };
  }, [open]);
  useEffect(() => {
    if (!open || !address) return;
    let live = true;
    let inspecting = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function inspect() {
      if (!live || inspecting) return;
      inspecting = true;
      clearTimeout(timer);
      try {
        const v = await api<Holding>("/growth/sync", {});
        if (live) {
          setHolding(v);
          setError("");
          if (v.reward.length || (pending && pending === v.failed_participation_tx)) {
            setPending("");
          } else if (pending || v.participation_tx) timer = setTimeout(() => void inspect(), 4000);
        }
      } catch (e) {
        if (live) {
          setError(describe(e));
          timer = setTimeout(() => void inspect(), 8000);
        }
      } finally {
        inspecting = false;
      }
    }
    const onReturn = () => {
      if (document.visibilityState === "visible") void inspect();
    };
    document.addEventListener("visibilitychange", onReturn);
    void inspect();
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onReturn);
      if (timer) clearTimeout(timer);
    };
  }, [open, address, pending]);
  async function join() {
    setError("");
    setBusy(true);
    try {
      if (!address) {
        await login();
        return;
      }
      const intent = await api<{ chain: number; to: string; data: string; value: string }>(
        "/growth/participation",
        {}
      );
      const tx = await subscribe(address, intent);
      setPending(tx);
      await api("/growth/participation/receipt", { tx });
    } catch (e) {
      setError(describe(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        className="link-row"
        onClick={() => {
          setOpen(true);
          setError("");
        }}
      >
        <Landmark size={19} />
        <span>광안리 카페의 성장 계획</span>
        <ChevronRight size={16} />
      </button>
      {open && (
        <Sheet title="광안리 카페 B" onClose={() => setOpen(false)}>
          <div className="journey-copy">
            <div className="provider-line"><Brand name="giwa" /><span>가게 성장에 참여하기</span></div>
            <h3>바다 앞 카페에 다시 올 이유</h3>
            {activity && (
              <details className="journey-proof activity-history">
                <summary>
                  {activity.recent || activity.uses === 0
                    ? <>쿠폰 사용 내역 <b>{activity.uses}건</b></>
                    : "최근 쿠폰 사용 증빙"}
                </summary>
                {activity.recent && activity.recent.length > 0 && (
                  <>
                    {activity.uses > activity.recent.length && (
                      <small>최근 {activity.recent.length}건</small>
                    )}
                    <ul aria-label="최근 쿠폰 사용 거래">
                      {activity.recent.map((use) => (
                        <li key={use.token}>
                          <div>
                            <b>쿠폰 #{use.token}</b>
                            <time dateTime={use.used_at}>{settlementTime.format(new Date(use.used_at))}</time>
                          </div>
                          <strong>{won(use.discount)} 할인</strong>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {activity.evidence && (
                  <div className="activity-evidence">
                    <small>{activity.evidence.verified ? "최근 거래 증빙" : "최근 거래 확인 중"}</small>
                    {activity.evidence.chain === 56357 ? (
                      <a
                        href={
                          "https://explorer-test.avax.network/monthlygol/tx/" + activity.evidence.tx
                        }
                        target="_blank"
                        rel="noreferrer"
                      >
                        쿠폰 사용 영수증 <ArrowUpRight size={13} aria-hidden="true" />
                      </a>
                    ) : (
                      <code>{short(activity.evidence.tx)}</code>
                    )}
                    {activity.evidence.anchor?.destination_chain === 91342 && (
                      <a
                        href={"https://sepolia-explorer.giwa.io/tx/" + activity.evidence.anchor.destination_tx}
                        target="_blank"
                        rel="noreferrer"
                      >
                        GIWA에서 이용 기록 보기 <ArrowUpRight size={13} aria-hidden="true" />
                      </a>
                    )}
                  </div>
                )}
                {activity.uses === 0 && <p>아직 사용한 쿠폰이 없어요.</p>}
              </details>
            )}
            {holding && (
              <>
                <div className="journey-pair">
                  <span>
                    <Brand name="dojang" />
                  </span>
                  <strong className={"record-status " + (holding.eligible ? "is-complete" : "is-pending")}>
                    {holding.eligible ? <BadgeCheck size={17} aria-hidden="true" /> : <Clock3 size={16} aria-hidden="true" />}
                    {holding.eligible ? "참여 인증 완료" : "참여 인증 필요"}
                  </strong>
                </div>
                <div className="journey-pair">
                  <span>내 투자 권리</span>
                  <strong>{holding.quantity}단위</strong>
                </div>
                {holding.chain === 91342 && receiptTx && (
                  <a
                    className="text-button"
                    href={
                      "https://sepolia-explorer.giwa.io/tx/" + receiptTx
                    }
                    target="_blank"
                    rel="noreferrer"
                  >
                    내 투자 참여 거래 보기 ↗
                  </a>
                )}
                {holding.failed_participation_tx && !submittedTx && !holding.reward.length && (
                  <Notice>이전 참여 거래가 실패했어요. 거래 내역을 확인하고 다시 참여할 수 있어요.</Notice>
                )}
                {submittedTx && !holding.reward.length && (
                  <p>
                    지갑에서 요청을 보냈어요. 확정된 권리를 확인하면 재방문 쿠폰이 들어와요. 이
                    화면을 닫아도 괜찮아요.
                  </p>
                )}
                {!holding.eligible && holding.chain === 91342 && (
                  <a
                    className="text-button"
                    href="https://sepolia-playground.giwa.io/"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Dojang에서 참여 인증하기 ↗
                  </a>
                )}
              </>
            )}
            {holding?.reward.length ? (
              <Action
                onClick={() => {
                  setOpen(false);
                  onReward();
                }}
              >
                <Check size={17} /> 재방문 쿠폰 #{holding.reward[0].token} 보기
              </Action>
            ) : (
              <>
                {address && holding?.can_join && (
                  <label className="journey-consent">
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={(e) => setConsent(e.target.checked)}
                    />
                    투자 조건을 확인했어요.
                  </label>
                )}
                <Action
                  busy={busy}
                  disabled={
                    !!address &&
                    (!consent ||
                      !holding?.eligible ||
                      !holding.can_join ||
                      !!submittedTx)
                  }
                  onClick={() => void join()}
                >
                  {!address
                    ? "지갑으로 참여 조건 확인"
                    : submittedTx
                      ? "투자 권리 발행 확인 중"
                      : holding && !holding.can_join
                        ? holding.benefit_open
                          ? "지금은 보유 내역만 볼 수 있어요"
                          : "재방문 혜택 준비 중"
                        : "투자 참여하기"}
                </Action>
              </>
            )}
            {holding?.reward[0]?.source_chain === 91342 && (
              <details className="journey-proof">
                <summary>재방문 쿠폰 발급 근거</summary>
                <p>이 지갑의 Dojang 증명과 투자 권리를 확인한 시점이에요.</p>
                <a href={"https://sepolia-explorer.giwa.io/block/" + holding.reward[0].source_hash}
                  target="_blank" rel="noreferrer">GIWA 블록 {holding.reward[0].source_block.toLocaleString("ko-KR")} ↗</a>
              </details>
            )}
            <details className="journey-proof">
              <summary>매출 분배는 어떻게 확인하나요?</summary>
              <p>약정에 포함된 가게 매출이 확정되면 해당 회차의 보유 권리에 따라 분배해요.</p>
              <a
                href="https://sepolia-explorer.giwa.io/tx/0x13b2aeb2855f25cf7e8d6638f0b774d9c0f3d94f870d15623d52f2789c5e5da0"
                target="_blank"
                rel="noreferrer"
              >
                GIWA Sepolia 분배 영수증 ↗
              </a>
            </details>
            {error && <Notice>{error}</Notice>}
          </div>
        </Sheet>
      )}
    </>
  );
}
type Clearing = {
  order_id: string;
  token: number;
  gross: number;
  discount: number;
  net: number;
  used_at?: string;
  due: string | null;
  accepted_tx: string | null;
  paid_tx: string | null;
  chain_id: number | null;
};
const settlementTime = new Intl.DateTimeFormat("ko-KR", {
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Asia/Seoul",
});

export function SettlementPanel() {
  const [open, setOpen] = useState(false),
    [rows, setRows] = useState<Clearing[] | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    let live = true;
    const refresh = () =>
      api<{ payments: Clearing[] }>("/merchant/settlements")
        .then((v) => {
          if (live) {
            setRows(v.payments);
            setError("");
          }
        })
        .catch((e) => live && setError(describe(e)));
    void refresh();
    const timer = setInterval(refresh, 6000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [open]);
  return (
    <>
      <button className="link-row" onClick={() => setOpen(true)}>
        <ReceiptText size={19} />
        <span>시간별 가맹점 정산</span>
        <ChevronRight size={16} />
      </button>
      {open && (
        <Sheet title="가맹점 정산" onClose={() => setOpen(false)}>
          <div className="journey-copy">
            <div className="provider-line"><Brand name="nhn-kcp" /><Brand name="avalanche" /></div>
            {rows === null && !error && <p role="status">정산 내역을 불러오고 있어요…</p>}
            {rows?.length === 0 && !error && <p>아직 정산할 주문이 없어요.</p>}
            {error && <Notice>{error}</Notice>}
            {rows?.map((row) => {
              const receipt = row.paid_tx || row.accepted_tx;
              const status = row.paid_tx ? { text: "정산 완료", style: "is-complete", icon: CircleCheck }
                : row.net === 0 ? { text: "정산 대상 없음", style: "is-neutral", icon: CircleMinus }
                : row.accepted_tx ? { text: "정산 예정", style: "is-pending", icon: Clock3 }
                : { text: "주문 확인 중", style: "is-neutral", icon: Clock3 };
              const StatusIcon = status.icon;
              return (
                <article className="journey-order" key={row.order_id} aria-label={`쿠폰 #${row.token} 정산`}>
                  <header className="settlement-head">
                    <span className="settlement-ticket"><Ticket size={19} aria-hidden="true" /></span>
                    <div><b>쿠폰 #{row.token}</b>
                      {row.used_at && <time dateTime={row.used_at}>{settlementTime.format(new Date(row.used_at))}</time>}
                    </div>
                    <strong className={"record-status " + status.style}><StatusIcon size={15} aria-hidden="true" />{status.text}</strong>
                  </header>
                  <dl className="settlement-values">
                    <div className="settlement-amount"><dt>할인 후 주문 금액</dt><dd>{won(row.net)}</dd></div>
                    <div><dt>주문 금액</dt><dd>{won(row.gross)}</dd></div>
                    <div><dt>쿠폰 할인</dt><dd>{row.discount > 0 ? "−" : ""}{won(row.discount)}</dd></div>
                  </dl>
                  {row.due && row.net > 0 && row.accepted_tx && !row.paid_tx && (
                    <p className="settlement-due">정산 예정 시각 · {settlementTime.format(new Date(row.due))}</p>
                  )}
                  {receipt && (row.chain_id === 56357 ? (
                    <a className="settlement-receipt"
                      href={"https://explorer-test.avax.network/monthlygol/tx/" + receipt}
                      target="_blank" rel="noreferrer">
                      {row.paid_tx ? "정산 영수증 보기" : "정산 준비 내역 보기"} <ArrowUpRight size={15} aria-hidden="true" />
                    </a>
                  ) : (
                    <details className="settlement-receipt">
                      <summary>거래 기록 보기</summary>
                      <code>{receipt}</code>
                    </details>
                  ))}
                </article>
              );
            })}
          </div>
        </Sheet>
      )}
    </>
  );
}
