"use client";
import { useState } from "react";
import {
  ArrowRight,
  BookOpen,
  ChevronRight,
  Landmark,
  MapPin,
} from "lucide-react";
import { day, won, type Catalog, type Ticket, type Wallet } from "@/lib/api";
import { GrowthCard } from "./Journey";
import ProductPhoto from "./ProductPhoto";
import { Action, Sheet } from "./Shell";

type Props = {
  wallet: Wallet;
  catalog: Catalog;
  preferredCourse: number;
  address: string;
  login: () => Promise<string>;
  onReward: () => void;
  onExplore: () => void;
  onWallet: () => void;
  onReceipt: (t: Ticket, trigger: HTMLButtonElement) => void;
};

export default function TripReport({
  wallet,
  catalog,
  preferredCourse,
  address,
  login,
  onReward,
  onExplore,
  onWallet,
  onReceipt,
}: Props) {
  const [choice, setChoice] = useState("");
  const [listing, setListing] = useState<Ticket | null>(null);
  const preferred = catalog.courses.find((c) => c.id === preferredCourse);
  const pass =
    wallet.passes.find((p) => p.id === choice) ??
    wallet.passes.find(
      (p) =>
        p.course === preferredCourse || p.course === preferred?.premium_course
    ) ??
    wallet.passes.find((p) => p.kind === "paid") ??
    wallet.passes[0];
  const course = catalog.courses.find(
    (c) => c.premium_course === pass?.course || c.id === pass?.course
  );
  const courseName = course?.name ?? pass?.name;
  const used = wallet.tickets
    .filter((t) => t.course === pass?.course && t.state === "used" && t.used_at)
    .sort((a, b) => Date.parse(a.used_at!) - Date.parse(b.used_at!));
  const shops = [...new Map(used.map((t) => [t.shop, t])).values()];
  const total = used.reduce((sum, t) => sum + (t.saved ?? 0), 0);
  const cover = pass?.cover ?? course?.cover;
  const firstDay = used.length ? day(used[0].used_at!) : "";
  const lastDay = used.length ? day(used[used.length - 1].used_at!) : "";
  const period = firstDay === lastDay ? firstDay : firstDay + " – " + lastDay;
  return (
    <section className="content narrow trip-report">
      <div className="title-block">
        <div className="report-kicker">
          <span className="eyebrow">여행 리포트</span>
          {wallet.passes.length > 1 && (
            <select
              aria-label="리포트로 볼 패스"
              value={pass.id}
              onChange={(e) => setChoice(e.target.value)}
            >
              {wallet.passes.map((p) => (
                <option key={p.id} value={p.id}>
                  {catalog.courses.find(c => c.premium_course === p.course)?.name ?? p.name}
                </option>
              ))}
            </select>
          )}
        </div>
        {pass && (
          <p className="trip-dateline">
            {period && <>{period} · </>}
            {courseName}
          </p>
        )}
        <h1>
          {used.length ? (
            <>
              부산 여행,
              <br />
              이렇게 다녀왔어요
            </>
          ) : (
            "나의 여행 기록"
          )}
        </h1>
      </div>
      {used.length ? (
        <>
          <div
            className="trip-album"
            data-layout={Math.min(4, shops.length + (cover ? 1 : 0))}
          >
            {shops.slice(0, 3).map((t) => (
              <figure key={t.shop}>
                <ProductPhoto
                  src={t.photo}
                  alt={t.photo_alt}
                  sizes="(max-width: 600px) 49vw, 290px"
                  priority
                />
                <figcaption>{t.name}</figcaption>
              </figure>
            ))}
            {cover && (
              <figure className="course-postcard">
                <ProductPhoto
                  src={cover}
                  alt={
                    pass.cover_alt ??
                    course?.cover_alt ??
                    courseName ??
                    "여행 코스"
                  }
                  sizes="(max-width: 600px) 49vw, 290px"
                  priority
                />
                <figcaption>코스 풍경</figcaption>
              </figure>
            )}
          </div>
          <h2 className="trip-savings">
            <b>{shops.length}곳</b> 방문, <b>{won(total)}</b> 아꼈어요
          </h2>
          <section aria-labelledby="report-visits" className="visit-list">
            <h2 id="report-visits" className="section-caption">
              방문한 가게
            </h2>
            {shops.map((t) => (
              <article key={t.shop} className="visit-entry">
                <button
                  className="visit-card"
                  onClick={(e) => onReceipt(t, e.currentTarget)}
                  aria-label={t.name + " 사용 영수증"}
                >
                  <ProductPhoto
                    src={t.venue_photo}
                    alt={t.venue_alt}
                    sizes="60px"
                  />
                  <span>
                    <b>{t.name}</b>
                    <small>
                      {day(t.used_at!)} · {won(t.saved ?? 0)} 할인
                    </small>
                  </span>
                  <ChevronRight size={17} />
                </button>
                {t.funding_purpose && (
                  <button className="link-row" onClick={() => setListing(t)}>
                    <Landmark size={17} />
                    <span>성장 자금 모집 중</span>
                    <span className="visit-more">
                      확인 <ChevronRight size={14} />
                    </span>
                  </button>
                )}
                {t.shop === 2 && (
                  <GrowthCard
                    address={address}
                    login={login}
                    onReward={onReward}
                  />
                )}
              </article>
            ))}
          </section>
        </>
      ) : (
        <section className="card trip-empty">
          <BookOpen size={27} />
          <h2>
            {pass ? "첫 방문을 기다리고 있어요" : "아직 여행 기록이 없어요"}
          </h2>
          <p>
            {pass
              ? "이 패스의 쿠폰을 사용하면 방문한 가게와 아낀 금액이 모여요."
              : "부산 코스를 고르고 여행을 시작해 보세요."}
          </p>
          <Action secondary onClick={pass ? onWallet : onExplore}>
            {pass ? "내 쿠폰 보기" : "코스 둘러보기"} <ArrowRight size={16} />
          </Action>
        </section>
      )}
      {wallet.reservations.length > 0 && (
        <section className="card">
          <h2>
            <MapPin size={17} /> 내 방문 예약
          </h2>
          {wallet.reservations.map((r) => (
            <p key={r.id}>
              {r.name} · {String(r.visit_day).slice(0, 10)} · {r.guests}명
            </p>
          ))}
        </section>
      )}
      {listing && (
        <Sheet
          title={listing.name + " 성장 계획"}
          onClose={() => setListing(null)}
        >
          <div className="journey-copy">
            <span className="eyebrow">투자자 모집</span>
            <h3>{listing.funding_purpose}</h3>
            <div className="journey-pair">
              <span>모집 목표</span>
              <strong>{won(listing.funding_target!)}</strong>
            </div>
            <p>투자 원금과 수익은 보장되지 않아요.</p>
            {listing.funding_url && (
              <a
                className="action"
                href={listing.funding_url}
                target="_blank"
                rel="noopener noreferrer"
              >
                발행사에서 모집 조건 보기 ↗
              </a>
            )}
          </div>
        </Sheet>
      )}
    </section>
  );
}
