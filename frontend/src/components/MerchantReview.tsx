"use client";
import { useState } from "react";
import { Check, ChevronRight } from "lucide-react";
import {
  day,
  won,
  type Funding,
  type FundingStage,
  type MerchantMonth,
} from "@/lib/api";
import { Action, Sheet } from "./Shell";

const steps = [
  ["screening", "대상 선별"],
  ["review", "기관 심사"],
  ["structuring", "상품 구성"],
  ["recruiting", "투자자 모집"],
] as const;
const stages: Record<FundingStage, string> = {
  screening: "신청 접수",
  review: "기관 심사 중",
  structuring: "상품 구성 중",
  recruiting: "투자자 모집 중",
  declined: "심사 종료",
  closed: "모집 종료",
};

export function MonthlyOrders({ months }: { months: MerchantMonth[] }) {
  const [picked, setPicked] = useState("");
  const latest = months.at(-1);
  if (!latest) return null;
  const selected = months.find((m) => m.month === picked) ?? latest;
  const max = Math.max(1, ...months.map((m) => m.uses));
  const change = latest.last_quarter
    ? Math.round(
        (100 * (latest.this_quarter - latest.last_quarter)) /
          latest.last_quarter
      )
    : null;
  const monthName = (m: string) => Number(m.slice(5)) + "월";
  return (
    <section className="card merchant-volume" aria-label="월별 쿠폰 확인 거래">
      <h2>확인된 쿠폰 거래</h2>
      <div className="volume-number" aria-live="polite">
        <span>{monthName(selected.month)}</span>{" "}
        {selected.uses.toLocaleString("ko-KR")}
        <small>건</small>
      </div>
      <div
        className="volume-bars"
        role="group"
        aria-label="최근 6개월 거래 건수"
      >
        {months.map((m) => (
          <button
            key={m.month}
            aria-pressed={m.month === selected.month}
            aria-label={m.month + " 쿠폰 거래 " + m.uses + "건"}
            onClick={() => setPicked(m.month)}
          >
            <span className="volume-track">
              <i
                style={{
                  height: m.uses
                    ? Math.max(5, (100 * m.uses) / max) + "%"
                    : "2px",
                }}
              />
            </span>
            <span>{monthName(m.month)}</span>
          </button>
        ))}
      </div>
      <p className="quarter-compare">
        이번 분기 <b>{latest.this_quarter}건</b>
        <span> · 지난 분기 같은 기간 {latest.last_quarter}건</span>
        {change !== null && (
          <strong>
            {change > 0 ? "+" : ""}
            {change}%
          </strong>
        )}
      </p>
    </section>
  );
}

function FundingTimeline({ app }: { app?: Funding }) {
  const current = steps.findIndex(([key]) => key === app?.stage);
  return (
    <ol className="funding-timeline" aria-label="성장 자금 신청 단계">
      {steps.map(([key, label], i) => {
        const reached =
          app &&
          (key === "screening" || app.decisions.some((d) => d.stage === key));
        return (
          <li
            key={key}
            className={i === current ? "current" : reached ? "complete" : ""}
            aria-current={i === current ? "step" : undefined}
          >
            <i>{reached && i !== current ? <Check size={12} /> : i + 1}</i>
            <span>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function FundingCard({
  app,
  draft,
  edit,
}: {
  app?: Funding;
  draft?: { purpose: string; amount: number };
  edit: () => void;
}) {
  const [open, setOpen] = useState(false);
  const terms = app ?? draft;
  return (
    <section className="card funding-card">
      <div className="section-heading">
        <h2>성장 자금 신청</h2>
        <span className="funding-status">
          {app ? stages[app.stage] : draft ? "초안 저장" : "신청 전"}
        </span>
      </div>
      {terms && (
        <p className="funding-terms">
          <b>{terms.purpose}</b>
          <span>목표 {won(terms.amount)}</span>
        </p>
      )}
      <FundingTimeline app={app} />
      {app ? (
        <Action secondary onClick={() => setOpen(true)}>
          심사 진행 상황 보기 <ChevronRight size={16} />
        </Action>
      ) : (
        <Action secondary onClick={edit}>
          {draft ? "작성한 신청서 보기" : "성장 자금 신청하기"}{" "}
          <ChevronRight size={16} />
        </Action>
      )}
      {open && app && (
        <Sheet title="심사 진행 상황" onClose={() => setOpen(false)}>
          <div className="funding-detail">
            <span className="funding-status">{stages[app.stage]}</span>
            <h3>{app.purpose}</h3>
            <p>
              신청 금액 <b>{won(app.amount)}</b>
            </p>
            <FundingTimeline app={app} />
            <div className="funding-snapshot">
              <span>접수 시 확인된 쿠폰 거래</span>
              <b>
                {app.confirmed_orders}건 · {won(app.confirmed_gross)}
              </b>
            </div>
            <dl className="facts">
              <div>
                <dt>신청 접수</dt>
                <dd>{day(app.submitted)}</dd>
              </div>
              {app.decisions.map((d) => (
                <div key={d.stage}>
                  <dt>{stages[d.stage]}</dt>
                  <dd>{day(d.recorded)}</dd>
                </div>
              ))}
            </dl>
            {["screening", "review", "structuring"].includes(app.stage) && (
              <p>투자자 모집은 기관 심사와 상품 구성을 마친 뒤 시작돼요.</p>
            )}
            {(app.stage === "declined" || app.stage === "closed") && (
              <Action
                secondary
                onClick={() => {
                  setOpen(false);
                  edit();
                }}
              >
                새 신청서 작성
              </Action>
            )}
          </div>
        </Sheet>
      )}
    </section>
  );
}
