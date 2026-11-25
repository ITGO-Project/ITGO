"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronRight,
  Compass,
  MapPinned,
  MapPin,
  Ticket as TicketIcon,
  BookOpen,
  Clock3,
  Route,
  CalendarDays,
  WalletCards,
  QrCode,
  CircleCheck,
  ChevronLeft,
  Tag,
  Store,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import CoastMap from "./CoastMap";
import ProductPhoto from "./ProductPhoto";
import CouponTicket, { CouponIdentity, CouponValue, UsedCheck } from "./CouponTicket";
import { IssuanceRecord, TravelerRecord } from "./CouponRecords";
import { Action, Header, Notice, Sheet } from "./Shell";
import { GrowthCard, PayButton, disconnected, describe, type Connection } from "./Journey";
import { metamask, signIn } from "@/lib/metamask";
import {
  api,
  ApiError,
  day,
  openTraveler,
  won,
  travelTime,
  type Catalog,
  type Course,
  type Shop,
  type Ticket,
  type Wallet,
} from "@/lib/api";
type View = "explore" | "pass" | "wallet" | "report";
const pages: View[] = ["explore", "pass", "wallet", "report"];
const blank: Wallet = { passes: [], tickets: [], reservations: [] };

export default function Traveler() {
  const [catalog, setCatalog] = useState<Catalog>({ courses: [], stops: [] });
  const [wallet, setWallet] = useState<Wallet>(blank);
  const [connection,setConnection]=useState<Connection>(disconnected);
  const [accountPanel,setAccountPanel]=useState(false);
  const [walletBusy,setWalletBusy]=useState(false);
  const [issuanceCourse, setIssuanceCourse] = useState<number | null>(null);
  const [view, setView] = useState<View>("explore"),
    [selected, setSelected] = useState(11);
  const [theme, setTheme] = useState("전체"),
    [city, setCity] = useState(false);
  const [shop, setShop] = useState<Shop | null>(null),
    [detail, setDetail] = useState<Ticket | null>(null);
  const [tier, setTier] = useState<"free" | "premium">("free"),
    [reservation, setReservation] = useState(false);
  const [dayValue, setDayValue] = useState(""),
    [guests, setGuests] = useState(2);
  const [travelDate, setTravelDate] = useState("");
  const [qr, setQr] = useState<{ code: string; expires: string; token: number } | null>(null),
    [clock, setClock] = useState(Date.now());
  const [openingQr, setOpeningQr] = useState(false);
  const [busy, setBusy] = useState(false),
    [ready, setReady] = useState(false),
    [error, setError] = useState("");
  const [message, setMessage] = useState(""),
    [reload, setReload] = useState(0);
  const qrRequest = useRef(0);
  const ticketOpener = useRef<HTMLButtonElement | null>(null);
  const setPage = (v: View, id = selected) => {
    qrRequest.current++;
    setOpeningQr(false);
    setView(v);
    setIssuanceCourse(null);
    setSelected(id);
    setError("");
    setDetail(null);
    setQr(null);
    window.history.pushState(null, "", v === "explore" ? "/" : "/?view=" + v + "&course=" + id);
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  useEffect(() => {
    function sync() {
      qrRequest.current++;
      setOpeningQr(false);
      const q = new URLSearchParams(location.search);
      const payco = q.get("payco");
      if (payco) {
        setMessage(payco === "linked" ? "PAYCO 계정을 연결했어요." : "PAYCO 계정을 다시 연결해 주세요.");
        q.delete("payco");
        window.history.replaceState(null, "", location.pathname + (q.size ? "?" + q.toString() : ""));
      }
      const v = q.get("view") as View;
      setView(pages.includes(v) ? v : "explore");
      if (q.get("course")) setSelected(Number(q.get("course")) || 11);
      setDetail(null);
      setIssuanceCourse(null);
      setQr(null);
      setCity(false);
      setShop(null);
      setError("");
    }
    sync();
    const storedDay = localStorage.getItem("itgo:trip-date");
    if (storedDay && storedDay >= new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10))
      setTravelDate(storedDay);
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  useEffect(() => {
    let live = true;
    setError("");
    Promise.all([api<Catalog>("/catalog"), openTraveler(),api<Connection>("/journey")])
      .then(([c, w, connection]) => {
        if (live) {
          setCatalog(c);
          setWallet(w);
          setConnection(connection);
          setReady(true);
        }
      })
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [reload]);
  const refresh = useCallback(async () => {
    const w = await api<Wallet>("/wallet");
    setWallet(w);
    return w;
  }, []);
  async function login(){
    const address=await signIn();
    setConnection(await api<Connection>("/journey"));
    await refresh();
    // Verification remains on the server; a slow investment network must not hold up a trip.
    void api("/growth/sync",{}).then(()=>refresh()).catch(()=>{});
    return address;
  }
  async function accountAction(){
    if(connection.address){setAccountPanel(true);return;}
    setWalletBusy(true);setError("");
    try{await login();setMessage("지갑을 연결했어요.");}
    catch(e){setError(describe(e));setAccountPanel(true);}
    finally{setWalletBusy(false);}
  }
  useEffect(()=>{
    if(!connection.address)return;
    const provider=metamask();
    const changed=(accounts:string[])=>{if(accounts[0]?.toLowerCase()===connection.address.toLowerCase())return;
      void api("/login/logout",{}).then(()=>{setConnection(x=>({...x,address:"",payco_linked:false}));return refresh();}).catch(e=>setError(describe(e)));};
    provider?.on?.("accountsChanged",changed);
    return ()=>provider?.removeListener?.("accountsChanged",changed);
  },[connection.address,refresh]);
  useEffect(() => {
    if (!qr) return;
    let live = true;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    let nextPoll: ReturnType<typeof setTimeout>;
    async function poll(token: number) {
      try {
        const w = await api<Wallet>("/wallet");
        if (!live) return;
        setWallet(w);
        const updated = w.tickets.find((t) => t.token === token && t.state !== "available");
        if (updated) {
          setQr(null);
          setDetail(updated);
          if (updated.state === "used") setMessage("쿠폰 사용이 확인됐어요.");
          return;
        }
      } catch {
        /* Keep the code available until its stated expiry. */
      }
      if (live) nextPoll = setTimeout(() => void poll(token), 1500);
    }
    nextPoll = setTimeout(() => void poll(qr.token), 1000);
    return () => {
      live = false;
      clearInterval(timer);
      clearTimeout(nextPoll);
    };
  }, [qr]);
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(""), 3400);
    return () => clearTimeout(t);
  }, [message]);
  async function act(fn: () => Promise<void>) {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }
  const course = catalog.courses.find((c) => c.id === selected) || catalog.courses[0];
  const stops = catalog.stops.filter((s) => s.course === course?.id);
  const filtered = catalog.courses.filter((c) => theme === "전체" || c.theme.includes(theme));
  const claimed = wallet.passes.some((p) => p.course === course?.id);
  const used = wallet.tickets.filter((t) => t.state === "used");
  const saved = used.reduce((n, t) => n + (t.saved || 0), 0);
  const active = wallet.tickets.filter((t) => t.state === "available").length;
  const chooseTheme = (t: string) => {
    setTheme(t);
    const pool = catalog.courses.filter((c) => t === "전체" || c.theme.includes(t));
    if (!pool.some((c) => c.id === selected) && pool[0]) setSelected(pool[0].id);
  };
  const getQr = (ticket: Ticket) => {
    if (busy) return;
    const request = ++qrRequest.current;
    setDetail(ticket);
    setQr(null);
    setOpeningQr(true);
    void act(async () => {
      try {
        const code = await api<{ code: string; expires: string; token: number }>(
          "/tickets/" + ticket.token + "/qr",
          {},
        );
        if (request !== qrRequest.current) return;
        setQr(code);
        setClock(Date.now());
      } catch (e) {
        if (request !== qrRequest.current) return;
        if (e instanceof ApiError && e.status === 409) {
          const updated = (await refresh()).tickets.find((t) => t.token === ticket.token);
          if (request !== qrRequest.current) return;
          if (updated && updated.state !== "available") {
            setQr(null);
            setDetail(updated);
            return;
          }
        }
        throw e;
      } finally {
        if (request === qrRequest.current) setOpeningQr(false);
      }
    });
  };
  const secondsLeft = qr ? Math.max(0, Math.ceil((Date.parse(qr.expires) - clock) / 1000)) : 0;
  let detailTitle = detail?.state === "used" ? "사용 내역" : "쿠폰 상세";
  if (openingQr) detailTitle = "쿠폰 QR을 준비하고 있어요";
  if (qr) detailTitle = secondsLeft > 0 ? "직원에게 QR을 보여주세요" : "QR 표시 시간이 끝났어요";
  const tabs: [View, string, typeof Compass][] = [
    ["explore", "코스 탐색", Compass],
    ["wallet", "내 패스", WalletCards],
    ["report", "여행 기록", BookOpen],
  ];
  const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  return (
    <>
      <Header
        wallet={<button className="wallet-connect" disabled={walletBusy||!ready} onClick={()=>void accountAction()}>
          <WalletCards size={15}/>{walletBusy?"연결 중":connection.address?connection.address.slice(0,5)+"…"+connection.address.slice(-4):"지갑 연결"}</button>}
        action={() => setCity(true)}
        back={view === "pass" ? () => setPage("explore") : undefined}
      />
      <main className={"traveler page-" + view}>
        {!ready ? (
          <div className="loading-panel">
            {error ? (
              <>
                <Notice>{error}</Notice>
                <Action onClick={() => setReload((x) => x + 1)}>다시 연결</Action>
              </>
            ) : (
              <p>부산 여행 코스를 불러오고 있어요…</p>
            )}
          </div>
        ) : (
          <>
            {view === "explore" && course && (
              <div className="explore-grid">
                <aside className="map-column">
                  <div className="map-heading">
                    <span className="eyebrow">
                      <MapPin size={14} />
                      부산 · 로컬패스
                    </span>
                    <h1>부산의 해안을 따라</h1>
                  </div>
                  <CoastMap stops={stops} select={setShop} />
                  <div className="map-caption">
                    <Route size={15} />
                    {course.name}
                    <span>{stops.length}곳</span>
                  </div>
                </aside>
                <section className="explore-sheet">
                  <div className="handle" />
                  <span className="eyebrow mobile-location">
                    <MapPin size={13} />
                    부산 로컬패스
                  </span>
                  <h2>어떤 여행을 원하세요?</h2>
                  <div className="filters" aria-label="코스 테마">
                    {["전체", "맛집", "카페", "바다", "쇼핑"].map((t) => (
                      <button
                        className={theme === t ? "chip on" : "chip"}
                        aria-pressed={theme === t}
                        key={t}
                        onClick={() => chooseTheme(t)}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                  <div className="list-caption">
                    <strong>
                      추천 코스 <em>{filtered.length}</em>
                    </strong>
                  </div>
                  <div className="course-list">
                    {filtered.map((c) => {
                      const shops = catalog.stops.filter((s) => s.course === c.id);
                      return (
                        <button
                          key={c.id}
                          className={"course-choice " + (course.id === c.id ? "selected" : "")}
                          aria-pressed={course.id === c.id}
                          onClick={() => setSelected(c.id)}
                        >
                          <ProductPhoto
                            className="thumb"
                            src={c.cover}
                            alt={c.cover_alt}
                            sizes="75px"
                          />
                          <span className="card-copy">
                            <strong>{c.name}</strong>
                            <small>
                              가게 {shops.length}곳 <i /> 약 {travelTime(c.minutes)}
                            </small>
                            <span className="tiny-tags">
                              {c.theme.split("·").map((k) => (
                                <span key={k}>{k}</span>
                              ))}
                            </span>
                          </span>
                          {course.id === c.id ? (
                            <span className="selected-check">
                              <Check size={14} />
                            </span>
                          ) : (
                            <span className="course-unselected" aria-hidden="true" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <div className="cta-row">
                    <Action
                      onClick={() => {
                        setTier("free");
                        setPage("pass");
                      }}
                    >
                      이 코스의 패스 보기 <ArrowRight size={17} />
                    </Action>
                  </div>
                </section>
              </div>
            )}
            {view === "pass" && course && (
              <section className="content narrow">
                <div className="pass-hero">
                  <ProductPhoto
                    src={course.cover}
                    alt={course.cover_alt}
                    sizes="(max-width: 620px) 100vw, 620px"
                    priority
                  />
                  <div>
                    <span className="pill glass">
                      <MapPin size={13} />
                      부산 로컬패스
                    </span>
                    <h1>{course.name}</h1>
                    <p>
                      <Clock3 size={14} /> 약 {travelTime(course.minutes)} <span>·</span> 제휴 가게{" "}
                      {stops.length}곳
                    </p>
                  </div>
                </div>
                <section className="card">
                  <span className="eyebrow">관광패스</span>
                  <h2>여행에 맞는 패스를 고르세요</h2>
                  <div className="segmented" aria-label="관광패스 종류">
                    {(["free", "premium"] as const).map((t) => (
                      <button
                        key={t}
                        aria-pressed={tier === t}
                        className={tier === t ? "active" : ""}
                        onClick={() => setTier(t)}
                      >
                        {t === "free" ? (
                          "무료 패스"
                        ) : (
                          <>
                            유료 패스
                          </>
                        )}
                      </button>
                    ))}
                  </div>
                  <div className="price-row">
                    <div>
                      <b>
                        {tier === "free" ? `가게별 쿠폰 ${stops.length}장` : "제휴점 추가 할인"}
                      </b>
                      <small>
                        {tier === "free"
                          ? "원하는 순서로, 가게마다 한 번씩 쓸 수 있어요."
                          : "카페 쿠폰과 함께 코스 내 식당·소품샵에서 1,500원을 더 할인받아요."}
                      </small>
                    </div>
                    <strong>{tier === "free" ? "0원" : won(course.premium_price)}</strong>
                  </div>
                  {tier === "free" && (
                    <div className="stops">
                      {stops.map((s) => (
                        <button key={s.id} className="stop" onClick={() => setShop(s)}>
                          <ProductPhoto src={s.venue_photo} alt={s.venue_alt} sizes="46px" />
                          <span>
                            <b>{s.name}</b>
                            <small>{s.benefit}</small>
                          </span>
                          <ChevronRight size={16} />
                        </button>
                      ))}
                    </div>
                  )}
                  {tier === "free" ? (
                    <>
                      <small className="hint">음식과 상품은 가게에서 따로 결제해요.</small>
                      <Action
                        busy={busy}
                        onClick={() =>
                          act(async () => {
                            if (!claimed) {
                              const issued = await api<Wallet>("/passes/" + course.id, {});
                              setWallet(issued);
                              const count = issued.tickets.filter((t) => t.course === course.id).length;
                              setMessage(`제휴 가게 쿠폰 ${count}장이 내 패스에 담겼어요.`);
                            }
                            setPage("wallet");
                          })
                        }
                      >
                        {claimed ? "내 패스 열기" : "무료 패스 받기"} <TicketIcon size={17} />
                      </Action>
                    </>
                  ) : (
                    <PayButton course={course.id} connection={connection} login={login}
                      claimed={wallet.passes.some(p=>p.course===course.premium_course)}
                      done={w=>{if(w)setWallet(w);setPage("wallet");}}/>
                  )}
                </section>
                {stops.some((x) => x.id === 1) && (
                  <button
                    className="link-row"
                    onClick={() => {
                      setDayValue(travelDate || today);
                      setReservation(true);
                    }}
                  >
                    <CalendarDays size={19} />
                    해운대 갈비집 방문 예약 <ChevronRight size={16} />
                  </button>
                )}
              </section>
            )}
            {view === "wallet" && (
              <section className="content narrow">
                <div className="title-block">
                  <span className="eyebrow">나의 여행</span>
                  <h1>내 패스</h1>
                  <p>매장에서 쿠폰 QR을 보여주세요.</p>
                </div>
                {wallet.passes.length === 0 ? (
                  <div className="empty">
                    <TicketIcon />
                    <h2>첫 패스를 받아보세요</h2>
                    <p>코스를 고르면 가게별 기본 쿠폰을 받을 수 있어요.</p>
                    <Action onClick={() => setPage("explore")}>코스 둘러보기</Action>
                  </div>
                ) : (
                  wallet.passes.map((p) => {
                    const tickets = wallet.tickets.filter((t) => t.course === p.course);
                    return (
                      <div className="pass-group" key={p.id}>
                        <div className="pass-banner">
                          <span>
                            <TicketIcon size={16} /> {p.kind==="holder"?"투자자 재방문 혜택":p.kind==="paid"?"부산 유료 패스":"부산 로컬패스"}
                          </span>
                          <h2>{p.name}</h2>
                          <div className="pass-record-line">
                            <p>
                              쿠폰 {tickets.length}장 <i /> 사용{" "}
                              {tickets.filter((t) => t.state === "used").length}장
                            </p>
                            <button onClick={() => setIssuanceCourse(p.course)} aria-label={p.name + " 발급 내역"}>
                              발급 내역 <ChevronRight size={14} />
                            </button>
                          </div>
                          <div className="ticket-rings" />
                        </div>
                        <div className="coupon-list">
                          {tickets.map((t) => (
                            <div className={"coupon " + t.state} key={t.token}>
                              <button
                                className="coupon-info"
                                id={"wallet-ticket-" + t.token}
                                aria-label={
                                  t.name + (t.state === "used" ? " 사용 내역" : " 쿠폰 상세")
                                }
                                onClick={(event) => {
                                  ticketOpener.current = event.currentTarget;
                                  setDetail(t);
                                  setError("");
                                }}
                              >
                                <CouponIdentity ticket={t} />
                                <span className="coupon-main">
                                  <small>{t.name}</small>
                                  <strong>
                                    <CouponValue ticket={t} />
                                  </strong>
                                  <span className="coupon-terms">
                                    <span>{won(t.minimum)} 이상 주문</span>
                                    <span>{day(t.expires)}까지</span>
                                  </span>
                                </span>
                              </button>
                              {t.state === "available" ? (
                                <button
                                  className="status available"
                                  aria-disabled={busy || undefined}
                                  aria-label={t.name + " QR 보기"}
                                  onClick={(event) => {
                                    if (busy) return;
                                    ticketOpener.current = event.currentTarget;
                                    getQr(t);
                                  }}
                                >
                                  <QrCode size={20} aria-hidden="true" /> QR 보기
                                </button>
                              ) : (
                                <span className={"status " + t.state}>
                                  {t.state === "used" && <UsedCheck />}
                                  {t.state === "used" ? "사용 완료" : "기간 만료"}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })
                )}
              </section>
            )}
            {view === "report" && (
              <section className="content narrow">
                <div className="title-block">
                  <span className="eyebrow">여행 리포트</span>
                  <h1>부산 여행, 이렇게 다녀왔어요</h1>
                </div>
                <div className="report-feature">
                  <BookOpen size={25} />
                  <span>쿠폰으로 아낀 금액</span>
                  <strong>{won(saved)}</strong>
                  <p>
                    가게 {new Set(used.map((t) => t.shop)).size}곳 이용 · 남은 쿠폰 {active}장
                  </p>
                </div>
                <section className="card">
                  <h2>방문한 가게</h2>
                  {used.length ? (
                    used.map((t) => (
                      <button
                        key={t.token}
                        className="visit-card"
                        onClick={(event) => {
                          ticketOpener.current = event.currentTarget;
                          setDetail(t);
                        }}
                      >
                        <ProductPhoto src={t.venue_photo} alt={t.venue_alt} sizes="110px" />
                        <span>
                          <small>
                            <MapPin size={13} />
                            {t.area} · {day(t.used_at!)}
                          </small>
                          <b>{t.name}</b>
                          <span>{t.benefit}</span>
                        </span>
                        <ChevronRight size={16} />
                      </button>
                    ))
                  ) : (
                    <p className="muted">쿠폰을 사용하면 이곳에 방문 기록이 남아요.</p>
                  )}
                </section>
                <GrowthCard address={connection.address} login={login} onReward={()=>{void refresh();setPage("wallet");}}/>
                {wallet.reservations.length > 0 && (
                  <section className="card">
                    <h2>방문 예약</h2>
                    {wallet.reservations.map((r) => (
                      <p key={r.id}>
                        {r.name} · {String(r.visit_day).slice(0, 10)} · {r.guests}명
                      </p>
                    ))}
                  </section>
                )}
              </section>
            )}
            {error && !detail && !reservation && <Notice>{error}</Notice>}
          </>
        )}
      </main>
      {view !== "pass" && (
        <nav className="bottom-nav" aria-label="여행 메뉴">
          {tabs.map(([v, label, Icon]) => (
            <button
              key={v}
              className={view === v ? "active" : ""}
              aria-current={view === v ? "page" : undefined}
              onClick={() => {
                setPage(v);
                if (v !== "explore") refresh().catch((e) => setError(e.message));
              }}
            >
              <Icon size={20} />
              {label}
            </button>
          ))}
        </nav>
      )}
      {city && (
        <Sheet title="여행 일정" onClose={() => setCity(false)}>
          <div className="region-option">
            <MapPinned />
            <span>
              <b>부산</b>
              <small>해운대 · 광안리 · 이기대</small>
            </span>
            <Check size={20} />
          </div>
          <label className="field">
            여행 날짜
            <input
              type="date"
              min={today}
              max={new Date(Date.now() + (60 * 24 + 9) * 3600000).toISOString().slice(0, 10)}
              value={travelDate || today}
              onChange={(e) => setTravelDate(e.target.value)}
            />
          </label>
          <Action
            onClick={() => {
              localStorage.setItem("itgo:trip-date", travelDate || today);
              setCity(false);
              setPage("explore");
            }}
          >
            부산 코스 보기 <ArrowRight size={16} />
          </Action>
          <a className="photo-credit-link" href="/photo-credits">
            여행 사진 출처
          </a>
        </Sheet>
      )}
      {accountPanel&&<Sheet title={connection.address?"연결된 지갑":"지갑 로그인"} onClose={()=>{setAccountPanel(false);setError("");}}>
        <div className="journey-copy">{connection.address?<><small>MetaMask · 서명 확인 완료</small>
        <p className="journey-address">{connection.address}</p>
        {connection.payco_linked?<p>PAYCO 계정을 연결했어요.</p>:connection.payco_available&&<Action secondary onClick={()=>void api<{url:string}>("/account/payco",{}).then(v=>location.assign(v.url)).catch(e=>setError(describe(e)))}>PAYCO 계정 연결</Action>}
        <Action secondary onClick={()=>void api("/login/logout",{}).then(async()=>{setConnection(await api<Connection>("/journey"));await refresh();setAccountPanel(false);})}>지갑 로그아웃</Action>
        </>:<><p>MetaMask에서 로그인 메시지에 서명해 주세요. 네트워크 수수료가 들지 않아요.</p><Action busy={walletBusy} onClick={()=>void accountAction()}>MetaMask 연결</Action></>}
        {error&&<Notice>{error}</Notice>}</div></Sheet>}
      {shop && (
        <Sheet title={shop.name} onClose={() => setShop(null)}>
          <ProductPhoto
            className="shop-cover"
            src={shop.venue_photo}
            alt={shop.venue_alt}
            sizes="(max-width: 430px) 92vw, 410px"
            priority
          />
          <p className="eyebrow">
            {shop.area} · {shop.category}
          </p>
          <div className="shop-offer">
            <ProductPhoto src={shop.photo} alt={shop.photo_alt} sizes="60px" />
            <div>
              <h3>{shop.benefit}</h3>
              <p>{won(shop.minimum)} 이상 주문 시 사용할 수 있어요.</p>
            </div>
          </div>
          <Action onClick={() => setShop(null)}>확인했어요</Action>
        </Sheet>
      )}
      {reservation && (
        <Sheet title="갈비집 방문 예약" onClose={() => setReservation(false)}>
          <p className="muted">지역 실증용 예약이에요. 실제 매장에는 전달되지 않아요.</p>
          <label className="field">
            방문 날짜
            <input
              type="date"
              min={today}
              value={dayValue || today}
              onChange={(e) => setDayValue(e.target.value)}
            />
          </label>
          <label className="field">
            인원
            <select value={guests} onChange={(e) => setGuests(Number(e.target.value))}>
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                <option key={n} value={n}>
                  {n}명
                </option>
              ))}
            </select>
          </label>
          {error && <Notice>{error}</Notice>}
          <Action
            busy={busy}
            onClick={() =>
              act(async () => {
                await api("/reservations", { shop: 1, day: dayValue || today, persons: guests });
                await refresh();
                setReservation(false);
                setPage("report");
                setMessage("방문 예약을 저장했어요.");
              })
            }
          >
            예약 저장
          </Action>
        </Sheet>
      )}
      {issuanceCourse !== null && (
        <Sheet title="패스 발급 내역" onClose={() => setIssuanceCourse(null)}>
          <IssuanceRecord
            key={issuanceCourse}
            course={issuanceCourse}
            onTicket={(token) => {
              const ticket = wallet.tickets.find((t) => t.token === token);
              if (!ticket) return;
              setIssuanceCourse(null);
              ticketOpener.current = document.querySelector<HTMLButtonElement>(`#wallet-ticket-${token}`);
              setError("");
              setDetail(ticket);
            }}
          />
        </Sheet>
      )}
      {detail && (
        <Sheet
          title={detailTitle}
          onClose={() => {
            qrRequest.current++;
            const opener = ticketOpener.current;
            const token = detail.token;
            setOpeningQr(false);
            setQr(null);
            setDetail(null);
            setError("");
            requestAnimationFrame(() => {
              const target = opener?.isConnected
                ? opener
                : document.getElementById("wallet-ticket-" + token);
              target?.focus({ preventScroll: true });
            });
          }}
        >
          {openingQr || qr ? (
            <CouponTicket ticket={detail}>
              {openingQr ? (
                <p className="muted" role="status">매장에 보여줄 QR을 준비하고 있어요.</p>
              ) : qr && secondsLeft > 0 ? (
                <>
                  <div className="qr-panel">
                    <QRCodeSVG
                      value={qr.code}
                      size={196}
                      marginSize={4}
                      level="M"
                      title="직원이 스캔할 쿠폰 QR 코드"
                    />
                    <span role="timer" aria-live="off">
                      남은 시간 {Math.floor(secondsLeft / 60)}분 {secondsLeft % 60}초
                    </span>
                  </div>
                  <details className="manual-code">
                    <summary>직원용 입력 코드</summary>
                    <code data-testid="presentation-code">{qr.code}</code>
                  </details>
                  <p className="hint">직원이 할인을 적용하면 이 화면에 사용 내역이 떠요.</p>
                </>
              ) : (
                <>
                  <p className="muted" role="status">
                    직원에게 보여줄 새 QR을 받아주세요.
                  </p>
                  <Action busy={busy} onClick={() => getQr(detail)}>
                    새 QR 받기
                  </Action>
                </>
              )}
            </CouponTicket>
          ) : (
            <>
              <CouponTicket ticket={detail} busy={busy} onPresent={() => getQr(detail)} />
              <dl className="facts">
                {detail.state !== "used" && (
                  <>
                    <div>
                      <dt>최소 주문 금액</dt>
                      <dd>{won(detail.minimum)}</dd>
                    </div>
                    <div>
                      <dt>사용 기한</dt>
                      <dd>{day(detail.expires)}까지</dd>
                    </div>
                  </>
                )}
                {detail.gross != null && (
                  <>
                    <div>
                      <dt>주문 금액</dt>
                      <dd>{won(detail.gross)}</dd>
                    </div>
                    <div>
                      <dt>쿠폰 할인</dt>
                      <dd>−{won(detail.saved || 0)}</dd>
                    </div>
                    <div className="total">
                      <dt>할인 후 주문 금액</dt>
                      <dd>{won(detail.gross - (detail.saved || 0))}</dd>
                    </div>
                  </>
                )}
              </dl>
              {detail.state === "used" && (
                <TravelerRecord key={detail.token} token={detail.token} shop={detail.name} />
              )}
              {detail.state !== "available" && (
                <Action
                  secondary
                  onClick={() => {
                    setDetail(null);
                    setQr(null);
                    setPage("report");
                  }}
                >
                  여행 기록 보기
                </Action>
              )}
            </>
          )}
          {error && <Notice>{error}</Notice>}
        </Sheet>
      )}
      {message && (
        <div className="toast" role="status">
          <CircleCheck size={16} />
          {message}
        </div>
      )}
    </>
  );
}
