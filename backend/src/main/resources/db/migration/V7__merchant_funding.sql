CREATE TABLE merchant_funding (
    id uuid PRIMARY KEY,
    shop integer NOT NULL REFERENCES shop,
    purpose text NOT NULL CHECK (length(trim(purpose)) BETWEEN 2 AND 300),
    amount bigint NOT NULL CHECK (amount BETWEEN 10000 AND 1000000000),
    confirmed_orders bigint NOT NULL,
    confirmed_gross bigint NOT NULL,
    product_url text CHECK (length(product_url)<=2000 AND product_url ~ '^https://[a-zA-Z0-9.-]+(:[0-9]{1,5})?(/[^[:space:]]*)?$'),
    stage text NOT NULL DEFAULT 'screening' CHECK (stage IN
        ('screening','review','structuring','recruiting','declined','closed')),
    submitted timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX merchant_active_funding ON merchant_funding(shop)
    WHERE stage NOT IN ('declined','closed');
CREATE INDEX merchant_funding_history ON merchant_funding(shop,submitted DESC);

CREATE FUNCTION snapshot_funding_orders() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    SELECT count(*),coalesce(sum(gross),0) INTO NEW.confirmed_orders,NEW.confirmed_gross
        FROM redemption WHERE shop=NEW.shop AND reason=0;
    RETURN NEW;
END $$;
CREATE TRIGGER funding_order_snapshot BEFORE INSERT ON merchant_funding
    FOR EACH ROW EXECUTE FUNCTION snapshot_funding_orders();

CREATE TABLE merchant_funding_decision (
    application uuid NOT NULL REFERENCES merchant_funding,
    stage text NOT NULL,
    decision_ref text NOT NULL CHECK (length(trim(decision_ref)) BETWEEN 1 AND 200),
    recorded timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(application,stage), UNIQUE(application,decision_ref)
);

-- Called by the reviewer with an independently received decision reference.
-- Lock one application so two decisions cannot skip a step or publish twice.
CREATE FUNCTION record_funding_decision(app uuid, next_stage text, source_ref text, listing_url text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    current_stage text;
    prior_stage text;
    published_url text;
BEGIN
    SELECT stage,product_url INTO STRICT current_stage,published_url FROM merchant_funding WHERE id=app FOR UPDATE;
    SELECT stage INTO prior_stage FROM merchant_funding_decision
        WHERE application=app AND decision_ref=trim(source_ref);
    IF prior_stage=next_stage AND (next_stage<>'recruiting' OR published_url=listing_url) THEN RETURN; END IF;
    IF (next_stage='recruiting') IS DISTINCT FROM (listing_url IS NOT NULL) THEN
        RAISE EXCEPTION 'Publication requires a product URL' USING ERRCODE='23514';
    END IF;
    IF prior_stage IS NOT NULL OR NOT (
           (current_stage='screening' AND next_stage IN ('review','declined'))
        OR (current_stage='review' AND next_stage IN ('structuring','declined'))
        OR (current_stage='structuring' AND next_stage IN ('recruiting','declined'))
        OR (current_stage='recruiting' AND next_stage='closed')
    ) THEN RAISE EXCEPTION 'Invalid funding decision for current stage' USING ERRCODE='23514'; END IF;
    INSERT INTO merchant_funding_decision(application,stage,decision_ref)
        VALUES(app,next_stage,trim(source_ref));
    UPDATE merchant_funding SET stage=next_stage,product_url=coalesce(listing_url,product_url) WHERE id=app;
END $$;
REVOKE EXECUTE ON FUNCTION record_funding_decision(uuid,text,text,text) FROM PUBLIC;
