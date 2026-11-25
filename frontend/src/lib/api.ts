export type Shop = {
  id: number;
  name: string;
  area: string;
  category: string;
  benefit: string;
  discount: number;
  minimum: number;
  photo: string;
  photo_alt: string;
  venue_photo: string;
  venue_alt: string;
  course: number;
  seq: number;
};
export type Course = {
  premium_price: number;
  premium_course: number;
  id: number;
  name: string;
  theme: string;
  minutes: number;
  description: string;
  cover: string;
  cover_alt: string;
};
export type Catalog = { courses: Course[]; stops: Shop[] };
export type Ticket = {
  token: number;
  course: number;
  shop: number;
  name: string;
  area: string;
  photo: string;
  photo_alt: string;
  venue_photo: string;
  venue_alt: string;
  minimum: number;
  discount: number;
  benefit: string;
  state: "available" | "used" | "expired";
  expires: string;
  use_tx: string | null;
  gross: number | null;
  saved: number | null;
  used_at: string | null;
  funding_purpose?: string | null;
  funding_target?: number | null;
  funding_url?: string | null;
};
export type Pass = {
  kind: "free" | "paid" | "holder";
  id: string;
  course: number;
  name: string;
  tx: string;
  block_no: number;
  issued: string;
  cover?: string;
  cover_alt?: string;
};
export type Wallet = {
  passes: Pass[];
  tickets: Ticket[];
  reservations: { id: string; name: string; visit_day: string; guests: number }[];
};
export type Entry = {
  order_id: string;
  token: number;
  reason: number;
  gross: number;
  discount: number;
  tx: string;
  block_no: number;
  created: string;
  log_index?: number;
  block_hash?: string;
  code?: string;
};
export type Dashboard = {
  shop: Shop;
  issued: number;
  totals: { uses: number; rejected: number; gross: number; discount: number };
  logs: Entry[];
  plan: { purpose: string; amount: number }[];
  months?: MerchantMonth[];
  funding?: Funding[];
};
export type MerchantMonth = { month: string; uses: number; this_quarter: number; last_quarter: number };
export type FundingStage = "screening" | "review" | "structuring" | "recruiting" | "declined" | "closed";
export type Funding = {
  id: string; purpose: string; amount: number; stage: FundingStage; submitted: string;
  confirmed_orders: number; confirmed_gross: number;
  decisions: { stage: FundingStage; recorded: string }[];
};
export type LedgerRecord = {
  verified: boolean;
  chain_id: number;
  network: string;
  contract: string;
  event: string;
};
export type PassReceipt = LedgerRecord & {
  tx: string;
  block_no: number;
  tickets: { token: number; name: string }[];
};
export type CouponReceipt = LedgerRecord & {
  order_ref: string;
  anchor?: { destination_chain: number; destination_tx: string; destination_block: number };
  receipt: Omit<Entry, "order_id"> & { order_id?: string };
};
export type Proof = CouponReceipt & {
  receipt: Entry;
  history: (Pick<Entry, "order_id" | "reason" | "discount" | "block_no"> & { verified: boolean })[];
  shop_uses: number;
  coupon_uses: number;
};
export class ApiError extends Error {
  constructor(
    public status: number,
    public data: Record<string, unknown>,
  ) {
    super(String(data.message || "요청을 처리할 수 없어요. 다시 시도해 주세요."));
  }
}
export async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch("/api" + path, {
    method: body === undefined ? "GET" : "POST",
    cache: "no-store",
    credentials: "same-origin",
    headers:
      body === undefined ? {} : { "Content-Type": "application/json", "X-ITGO-Request": "1" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => {
    throw new Error("연결을 확인한 뒤 다시 시도해 주세요.");
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error("서비스에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.");
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}
let starting: Promise<Wallet> | undefined;
export function openTraveler() {
  return (starting ??= api<Wallet>("/session", {}).finally(() => {
    starting = undefined;
  }));
}
export const won = (n: number) => new Intl.NumberFormat("ko-KR").format(n) + "원";
export function travelTime(minutes: number) {
  const hours = Math.floor(minutes / 60);
  return [hours && hours + "시간", minutes % 60 && (minutes % 60) + "분"].filter(Boolean).join(" ");
}
export const short = (s: string) => s.slice(0, 9) + "…" + s.slice(-6);
export const fmtTime = (s: string) =>
  new Date(s).toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: "Asia/Seoul",
  });
export const day = (s: string) =>
  new Date(s).toLocaleDateString("ko-KR", {
    month: "short",
    day: "numeric",
    timeZone: "Asia/Seoul",
  });
export const reasons = [
  "사용 완료",
  "소유자 불일치",
  "다른 가게의 쿠폰",
  "유효기간 만료",
  "최소 주문 금액 미달",
  "이미 사용한 쿠폰",
  "활성 대기",
  "다른 주문 처리 중",
  "취소된 쿠폰",
];
