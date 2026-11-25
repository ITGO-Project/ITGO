"use client";
import { useEffect, useState, type ReactNode } from "react";
import {
  Ban,
  Check,
  ChevronRight,
  CircleCheck,
  Copy,
  ReceiptText,
  ShieldCheck,
} from "lucide-react";
import {
  api,
  day,
  fmtTime,
  won,
  type CouponReceipt,
  type LedgerRecord,
  type PassReceipt,
  type Proof,
} from "@/lib/api";

import { Brand } from "./Brand";

function RemoteRecord<T>({ path, children }: { path: string; children: (data: T) => ReactNode }) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    api<T>(path)
      .then((value) => {
        if (live) setData(value);
      })
      .catch((e: Error) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [path, attempt]);
  if (data) return children(data);
  if (error)
    return (
      <div className="record-feedback">
        <p role="alert">{error}</p>
        <button
          className="text-button"
          onClick={() => {
            setError("");
            setAttempt(attempt + 1);
          }}
        >
          기록 다시 확인
        </button>
      </div>
    );
  return (
    <p role="status" className="record-feedback">
      블록체인 기록을 대조하고 있어요…
    </p>
  );
}

function LedgerDetails({
  record,
  tx,
  block,
  children,
}: {
  record: LedgerRecord;
  tx: string;
  block: number;
  children?: ReactNode;
}) {
  const [copy, setCopy] = useState("");
  return (
    <details className="ledger-details">
      <summary>
        <ShieldCheck size={16} aria-hidden="true" />
        블록체인 기록 보기
        <ChevronRight size={16} />
      </summary>
      <dl>
        <div>
          <dt>네트워크</dt>
          <dd>
            {record.chain_id === 56357 && <div className="provider-line"><Brand name="nhn-kcp" /><Brand name="avalanche" /></div>}
            {record.network} · 체인 {record.chain_id}
          </dd>
        </div>
        <div>
          <dt>블록 번호</dt>
          <dd>#{block}</dd>
        </div>
        <div>
          <dt>이벤트</dt>
          <dd>
            <code>{record.event}</code>
          </dd>
        </div>
        <div>
          <dt>거래 해시</dt>
          <dd>
            <code>{tx}</code>
            {record.chain_id === 56357 && (
              <a className="record-copy" href={"https://explorer-test.avax.network/monthlygol/tx/" + tx} target="_blank" rel="noreferrer">
                Avalanche에서 영수증 보기 ↗
              </a>
            )}
            <button
              className="record-copy"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(tx);
                  setCopy("복사했어요");
                } catch {
                  setCopy("거래 해시를 선택해 복사해 주세요");
                }
              }}
            >
              <Copy size={13} />
              거래 해시 복사
            </button>{" "}
            <span role="status">{copy}</span>
          </dd>
        </div>
        <div>
          <dt>컨트랙트</dt>
          <dd>
            <code>{record.contract}</code>
          </dd>
        </div>
        {children}
      </dl>
    </details>
  );
}

export function OrderLedger({ proof }: { proof: CouponReceipt }) {
  const r = proof.receipt;
  return (
    <LedgerDetails key={r.tx} record={proof} tx={r.tx} block={r.block_no}>
      {proof.anchor?.destination_chain === 91342 && (
        <div>
          <dt>가게 성장 지표</dt>
          <dd><a className="record-copy" href={"https://sepolia-explorer.giwa.io/tx/" + proof.anchor.destination_tx} target="_blank" rel="noreferrer">GIWA에서 같은 사용 건 보기 ↗</a></dd>
        </div>
      )}
      {r.order_id && (
        <div>
          <dt>매장 주문 번호</dt>
          <dd>
            <code>{r.order_id}</code>
          </dd>
        </div>
      )}
      <div>
        <dt>주문 참조값</dt>
        <dd>
          <code>{proof.order_ref}</code>
        </dd>
      </div>
      <div>
        <dt>블록 해시</dt>
        <dd>
          <code>{r.block_hash}</code>
        </dd>
      </div>
      <div>
        <dt>이벤트 위치</dt>
        <dd>{r.log_index}</dd>
      </div>
    </LedgerDetails>
  );
}

export function Verification({ verified }: { verified: boolean }) {
  return (
    <p className={"record-check" + (verified ? "" : " warning")}>
      {verified ? <ShieldCheck size={15} /> : <Ban size={15} />}
      {verified
        ? "매장 주문과 블록체인 기록이 일치해요"
        : "매장 주문과 블록체인 기록을 다시 확인해 주세요"}
    </p>
  );
}

export function TravelerRecord({ token, shop }: { token: number; shop: string }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="traveler-record" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <ReceiptText size={17} />이 쿠폰의 사용 기록 보기
        <ChevronRight size={16} />
      </summary>
      {open && (
        <RemoteRecord<CouponReceipt> path={`/tickets/${token}/receipt`}>
          {(proof) => (
            <div className="traveler-receipt-body">
              <strong>
                {shop} · 쿠폰 #{proof.receipt.token}
              </strong>
              <p>
                {day(proof.receipt.created)} {fmtTime(proof.receipt.created)} ·{" "}
                {won(proof.receipt.discount)} 할인
              </p>
              <Verification verified={proof.verified} />
              <OrderLedger proof={proof} />
            </div>
          )}
        </RemoteRecord>
      )}
    </details>
  );
}

export function IssuanceRecord({
  course,
  onTicket,
}: {
  course: number;
  onTicket: (token: number) => void;
}) {
  return (
    <RemoteRecord<PassReceipt> path={`/passes/${course}/receipt`}>
      {(data) => (
        <>
          <p className="issuance-caption">
            {data.verified
              ? `제휴 가게 쿠폰 ${data.tickets.length}장을 한 번에 발급했어요.`
              : "저장된 쿠폰과 발급 기록을 다시 확인해 주세요."}
          </p>
          <ul className="issued-tickets">
            {data.tickets.map((t) => (
              <li key={t.token}>
                <button
                  aria-label={`${t.name} 쿠폰 #${t.token} 열기`}
                  onClick={() => onTicket(t.token)}
                >
                  <span>{t.name}</span>
                  <b>쿠폰 #{t.token}</b>
                  <ChevronRight size={15} />
                </button>
              </li>
            ))}
          </ul>
          <LedgerDetails record={data} tx={data.tx} block={data.block_no} />
        </>
      )}
    </RemoteRecord>
  );
}

export function MerchantCouponHistory({
  proof,
  onSelect,
  busy,
}: {
  proof: Proof;
  onSelect: (id: string) => void;
  busy: boolean;
}) {
  return (
    <section className="card coupon-history" aria-label="같은 쿠폰의 사용 기록">
      {proof.chain_id === 56357 && <div className="provider-line"><Brand name="nhn-kcp" /><Brand name="avalanche" /></div>}
      <h2>쿠폰 #{proof.receipt.token} 사용 기록</h2>
      {proof.history.map((row) => {
        const selected = row.order_id === proof.receipt.order_id;
        return (
          <button
            key={row.order_id}
            className="history-order"
            aria-current={selected ? "true" : undefined}
            disabled={busy}
            onClick={() => onSelect(row.order_id)}
          >
            <span className={"history-mark" + (row.reason === 0 ? "" : " denied")}>
              {row.reason === 0 ? <Check size={18} /> : <Ban size={18} />}
            </span>
            <span className="history-label">
              <b>{row.reason === 0 ? "첫 사용 주문" : "재사용 거절"}</b>
              <small>
                블록 #{row.block_no} · {row.verified ? "기록 일치" : "확인 필요"}
              </small>
            </span>
            <strong>
              {row.reason === 0 ? won(row.discount) + " 할인" : "할인 " + won(row.discount)}
            </strong>
            <ChevronRight size={15} />
          </button>
        );
      })}
      <div className="history-total">
        <span>
          <CircleCheck size={17} />
          이 쿠폰의 매장 사용
        </span>
        <strong>{proof.coupon_uses.toLocaleString("ko-KR")}건</strong>
      </div>
    </section>
  );
}
