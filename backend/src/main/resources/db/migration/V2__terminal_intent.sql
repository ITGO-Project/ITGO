CREATE TABLE pos_intent (
    shop integer NOT NULL REFERENCES shop, order_id uuid NOT NULL, token bigint NOT NULL REFERENCES ticket,
    qr_hash char(64) NOT NULL, gross integer NOT NULL CHECK(gross BETWEEN 1 AND 10000000),
    accepted timestamptz NOT NULL DEFAULT now(), next_try timestamptz NOT NULL DEFAULT now() + interval '10 seconds',
    finished boolean NOT NULL DEFAULT false, PRIMARY KEY(shop,order_id)
);
CREATE INDEX pending_pos_intents ON pos_intent(next_try) WHERE NOT finished;
CREATE TABLE terminal_throttle (bucket text PRIMARY KEY, hits int NOT NULL, expires timestamptz NOT NULL);
