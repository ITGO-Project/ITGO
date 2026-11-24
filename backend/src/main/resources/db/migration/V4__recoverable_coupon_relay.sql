CREATE TABLE pass_intent (
    guest uuid NOT NULL REFERENCES guest, course integer NOT NULL REFERENCES course,
    accepted timestamptz NOT NULL DEFAULT now(), next_try timestamptz NOT NULL DEFAULT now() + interval '10 seconds',
    finished boolean NOT NULL DEFAULT false, failure_code text, attempts integer NOT NULL DEFAULT 0,
    PRIMARY KEY (guest, course)
);
CREATE INDEX pending_pass_intents ON pass_intent(next_try) WHERE NOT finished AND failure_code IS NULL;
ALTER TABLE pos_intent ADD COLUMN failure_code text, ADD COLUMN attempts integer NOT NULL DEFAULT 0;
ALTER TABLE pos_intent ADD COLUMN check_legacy_receipt boolean NOT NULL DEFAULT false;
UPDATE pos_intent SET check_legacy_receipt=true WHERE NOT finished;

-- The same deployment/signer must never allocate one sequence number to two commands.
-- Persist the signed transaction before broadcasting. A restart can resend the identical bytes.
CREATE TABLE relay_submission (
    ref char(66) PRIMARY KEY, payload_hash char(66) NOT NULL, signer char(42) NOT NULL,
    nonce bigint NOT NULL CHECK (nonce >= 0), gas_price numeric(78,0) NOT NULL CHECK (gas_price > 0),
    raw_tx text, tx_hash char(66),
    CHECK ((raw_tx IS NULL) = (tx_hash IS NULL)), UNIQUE (signer, nonce)
);
