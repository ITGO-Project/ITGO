import { Check, QrCode, Ticket as TicketIcon } from "lucide-react";
import type { ReactNode } from "react";
import { type Ticket, day, fmtTime, won } from "@/lib/api";
import ProductPhoto from "./ProductPhoto";

export function CouponIdentity({ ticket }: { ticket: Ticket }) {
  return (
    <span className="coupon-identity">
      <img src="/assets/logo.png" alt="잇고" width={43} height={12} />
      <span>부산 로컬패스</span>
      <small>쿠폰 #{ticket.token}</small>
    </span>
  );
}

export function UsedCheck() {
  return <Check className="redemption-check" size={18} strokeWidth={3} aria-hidden="true" />;
}

export function CouponValue({ ticket }: { ticket: Ticket }) {
  const amount = won(ticket.discount);
  const suffix = amount + " 할인";
  if (ticket.discount <= 0 || !ticket.benefit.endsWith(suffix)) return <>{ticket.benefit}</>;
  const appliesTo = ticket.benefit.slice(0, -suffix.length).trim();
  return (
    <>
      {appliesTo && <span className="coupon-kind">{appliesTo} </span>}
      <span className="coupon-denomination">
        {amount.slice(0, -1)}<span className="coupon-unit">원 할인</span>
      </span>
    </>
  );
}

export default function CouponTicket({ ticket, onPresent, busy, children }: {
  ticket: Ticket;
  onPresent?: () => void;
  busy?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className={"detail-ticket" + (children ? " presenting" : "")}>
      <CouponIdentity ticket={ticket} />
      <div className="ticket-face">
        <div className="ticket-copy">
          <span className="ticket-shop">{ticket.name}</span>
          <h3><CouponValue ticket={ticket} /></h3>
        </div>
        <ProductPhoto className="coupon-photo" src={ticket.photo} alt="" sizes="140px" />
      </div>
      {children ? (
        <div className="ticket-presentation">{children}</div>
      ) : (
        <div className={"ticket-stub" + (ticket.state === "used" ? " redeemed" : "")}>
          <p className="ticket-state">
            {ticket.state === "used" ? <UsedCheck /> : <TicketIcon size={17} aria-hidden="true" />}
            {ticket.state === "used" ? "사용 완료" : ticket.state === "expired" ? "기간 만료" : "사용 가능"}
          </p>
          {onPresent && ticket.state === "available" ? (
            <button type="button" className="ticket-present-button" disabled={busy} onClick={onPresent}>
              <QrCode size={17} aria-hidden="true" /> 매장에서 QR 제시
            </button>
          ) : ticket.used_at ? (
            <time dateTime={ticket.used_at}>{day(ticket.used_at)} {fmtTime(ticket.used_at)} 사용</time>
          ) : null}
        </div>
      )}
    </div>
  );
}
