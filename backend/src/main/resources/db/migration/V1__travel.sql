CREATE TABLE shop (
    id integer PRIMARY KEY, name text NOT NULL, area text NOT NULL, category text NOT NULL,
    discount integer NOT NULL CHECK(discount>0), minimum integer NOT NULL CHECK(minimum>=discount),
    photo text NOT NULL, benefit text NOT NULL
);
INSERT INTO shop VALUES
 (1,'해운대 갈비집 A','해운대','맛집',2000,20000,'/assets/galbi.png','식사 2,000원 할인'),
 (2,'광안리 카페 B','광안리','카페',1000,5000,'/assets/coffee.png','음료 1,000원 할인'),
 (3,'이기대 소품샵 C','이기대','소품·체험',1500,10000,'/assets/giftshop.jpg','소품 1,500원 할인');
CREATE TABLE course(id integer PRIMARY KEY, name text NOT NULL, theme text NOT NULL, minutes integer NOT NULL, description text NOT NULL);
INSERT INTO course VALUES
 (11,'부산 동부 해안 코스','맛집·바다',240,'해운대에서 점심을 먹고, 광안리 바다와 이기대 골목을 따라 걷는 코스'),
 (12,'광안리 야경 코스','카페·바다',150,'바다 앞 카페에서 시작해 해 질 무렵 해운대에서 저녁을 즐기는 코스'),
 (13,'이기대 골목 산책','쇼핑·카페',120,'이기대에서 소품을 고르고 광안리 카페에서 쉬어 가는 코스');
CREATE TABLE stop(course integer REFERENCES course, shop integer REFERENCES shop, seq integer NOT NULL,
    PRIMARY KEY(course,shop),UNIQUE(course,seq));
INSERT INTO stop VALUES (11,1,1),(11,2,2),(11,3,3),(12,2,1),(12,1,2),(13,3,1),(13,2,2);
CREATE TABLE guest(id uuid PRIMARY KEY, secret char(64) NOT NULL UNIQUE, wallet char(42) NOT NULL UNIQUE, expires timestamptz NOT NULL);
CREATE TABLE merchant_session(secret char(64) PRIMARY KEY, shop integer NOT NULL REFERENCES shop, expires timestamptz NOT NULL);
CREATE TABLE ledger_binding(singleton boolean PRIMARY KEY CHECK(singleton), identity text NOT NULL);
CREATE TABLE pass(id uuid PRIMARY KEY, guest uuid NOT NULL REFERENCES guest, course integer NOT NULL REFERENCES course,
    tx char(66) NOT NULL, block_no bigint NOT NULL, issued timestamptz NOT NULL DEFAULT now(), UNIQUE(guest,course));
CREATE TABLE ticket(token bigint PRIMARY KEY, pass uuid NOT NULL REFERENCES pass, shop integer NOT NULL REFERENCES shop,
    expires timestamptz NOT NULL, UNIQUE(pass,shop));
CREATE TABLE presentation(code_hash char(64) PRIMARY KEY, token bigint NOT NULL REFERENCES ticket, expires timestamptz NOT NULL);
CREATE INDEX presentation_expiry ON presentation(expires);
CREATE TABLE redemption(id uuid PRIMARY KEY, shop integer NOT NULL REFERENCES shop, order_id uuid NOT NULL, token bigint NOT NULL REFERENCES ticket,
    gross integer NOT NULL, discount integer NOT NULL, reason integer NOT NULL, tx char(66) NOT NULL UNIQUE,
    block_no bigint NOT NULL, block_hash char(66) NOT NULL, log_index integer NOT NULL, created timestamptz NOT NULL,
    UNIQUE(shop,order_id));
CREATE UNIQUE INDEX ticket_redeemed_once ON redemption(token) WHERE reason=0;
CREATE INDEX redemption_by_shop ON redemption(shop,created DESC);
CREATE TABLE reservation(id uuid PRIMARY KEY, guest uuid NOT NULL REFERENCES guest, shop integer NOT NULL REFERENCES shop,
    visit_day date NOT NULL, guests integer NOT NULL CHECK(guests BETWEEN 1 AND 8), UNIQUE(guest,shop,visit_day));
CREATE TABLE growth_plan(shop integer PRIMARY KEY REFERENCES shop, purpose text NOT NULL, amount bigint NOT NULL CHECK(amount>0), modified timestamptz NOT NULL DEFAULT now());
