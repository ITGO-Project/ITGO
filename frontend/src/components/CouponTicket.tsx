import { Check, Ticket as TicketIcon } from "lucide-react";
import { type Ticket, won } from "@/lib/api";
import ProductPhoto from "./ProductPhoto";

const prints: Record<number, { file: string; subject: string }> = {
  1: { file: "haeundae", subject: "해운대 해변을 배경으로 석쇠에 구운 갈비" },
  2: { file: "gwangalli", subject: "광안대교 앞 바닷가에 놓인 아이스라테" },
  3: { file: "igidae", subject: "이기대 바위 해안과 파도 문양의 도자기" },
};

export function CouponArt({ ticket, compact = false }: { ticket: Ticket; compact?: boolean }) {
  const print = prints[ticket.shop];
  if (!print)
    return (
      <ProductPhoto
        className="coupon-art"
        src={ticket.photo}
        alt={compact ? "" : ticket.photo_alt}
        sizes={compact ? "76px" : "156px"}
      />
    );
  const base = "/coupon-art/" + print.file;
  return (
    <img
      className="coupon-art"
      src={base + ".webp"}
      srcSet={base + "-160.webp 160w, " + base + ".webp 480w"}
      sizes={compact ? "76px" : "156px"}
      alt={compact ? "" : print.subject}
      width={480}
      height={600}
      decoding="async"
    />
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

export default function CouponTicket({ ticket }: { ticket: Ticket }) {
  return (
    <div className="detail-ticket">
      <div className="ticket-face">
        <div className="ticket-copy">
          <div className="ticket-issuer">
            <img src="/assets/logo.png" alt="잇고" width={48} height={14} />
            <span className="ticket-shop">{ticket.name}</span>
          </div>
          <h3><CouponValue ticket={ticket} /></h3>
        </div>
        <CouponArt ticket={ticket} />
      </div>
      <div className="ticket-stub">
        <p className="ticket-state">
          {ticket.state === "used" ? <UsedCheck /> : <TicketIcon size={17} aria-hidden="true" />}
          {ticket.state === "used" ? "사용 완료" : ticket.state === "expired" ? "기간 만료" : "사용 가능"}
        </p>
        <small>쿠폰 #{ticket.token}</small>
      </div>
    </div>
  );
}
