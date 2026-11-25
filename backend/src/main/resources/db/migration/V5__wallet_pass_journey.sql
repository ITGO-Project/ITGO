CREATE TABLE wallet_session (
    secret char(64) PRIMARY KEY, guest uuid NOT NULL REFERENCES guest,
    expires timestamptz NOT NULL
);
CREATE TABLE login_challenge (
    id uuid PRIMARY KEY, browser uuid NOT NULL REFERENCES guest, address char(42) NOT NULL,
    origin text NOT NULL, message text NOT NULL, expires timestamptz NOT NULL
);
ALTER TABLE course ADD COLUMN kind text NOT NULL DEFAULT 'free'
    CHECK (kind IN ('free','paid','holder'));
ALTER TABLE course ADD COLUMN parent integer REFERENCES course;
ALTER TABLE course ADD COLUMN price integer NOT NULL DEFAULT 0 CHECK(price >= 0);
ALTER TABLE stop ADD COLUMN discount_override integer CHECK(discount_override > 0);
INSERT INTO course(id,name,theme,minutes,description,cover,cover_alt,kind,parent,price)
SELECT id+10,name || ' 플러스',theme,minutes,description,cover,cover_alt,'paid',id,3000 FROM course WHERE kind='free';
INSERT INTO stop(course,shop,seq,discount_override)
SELECT course+10,shop,seq,CASE WHEN shop IN (1,3) THEN (SELECT discount+1500 FROM shop WHERE id=shop_id.shop) END
FROM stop AS shop_id WHERE course IN (11,12,13);
INSERT INTO course(id,name,theme,minutes,description,cover,cover_alt,kind,parent)
SELECT 31,'광안리 카페 재방문 혜택',theme,minutes,description,cover,cover_alt,'holder',id FROM course WHERE id=11;
INSERT INTO stop(course,shop,seq) VALUES (31,2,1);

CREATE TABLE pass_checkout (
    id uuid PRIMARY KEY, guest uuid NOT NULL REFERENCES guest, course integer NOT NULL REFERENCES course,
    amount integer NOT NULL CHECK(amount > 0), mode text NOT NULL CHECK(mode IN ('sandbox','partner')),
    state text NOT NULL DEFAULT 'open' CHECK(state IN ('open','approved','cancelled','expired')),
    provider_ref text UNIQUE, created timestamptz NOT NULL DEFAULT now(),
    expires timestamptz NOT NULL, approved_at timestamptz
);
CREATE UNIQUE INDEX pass_checkout_active ON pass_checkout(guest,course) WHERE state IN ('open','approved');
CREATE TABLE holder_award (
    guest uuid PRIMARY KEY REFERENCES guest, wallet char(42) NOT NULL, chain_id integer NOT NULL,
    units char(42) NOT NULL, token_id numeric(78) NOT NULL, proof_block bigint NOT NULL,
    proof_hash char(66) NOT NULL, created timestamptz NOT NULL DEFAULT now(),
    UNIQUE(chain_id,units,token_id,wallet)
);
CREATE TABLE growth_application (
    guest uuid PRIMARY KEY REFERENCES guest, chain_id integer NOT NULL, units char(42) NOT NULL,
    join_tx char(66), created timestamptz NOT NULL DEFAULT now(), last_check timestamptz
);
CREATE TABLE payco_link_state (
    state_hash char(64) PRIMARY KEY, browser_hash char(64) NOT NULL, session_hash char(64) NOT NULL,
    guest uuid NOT NULL REFERENCES guest, expires timestamptz NOT NULL
);
CREATE TABLE payco_link (
    guest uuid PRIMARY KEY REFERENCES guest, member_hash char(64) NOT NULL UNIQUE
);
CREATE TABLE merchant_clearing (
    shop integer NOT NULL, order_id uuid NOT NULL, ref char(66) NOT NULL UNIQUE,
    chain_id integer NOT NULL, clearing char(42) NOT NULL, amount integer NOT NULL CHECK(amount>0),
    due timestamptz NOT NULL, accepted_tx char(66) NOT NULL, paid_tx char(66),
    PRIMARY KEY(shop,order_id), FOREIGN KEY(shop,order_id) REFERENCES redemption(shop,order_id)
);
