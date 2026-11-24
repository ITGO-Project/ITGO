-- Apply only inside the dedicated ITGO staging database, as its provisioning owner.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM itgo;
GRANT SELECT ON shop, course, stop TO itgo;
GRANT SELECT, INSERT ON guest, pass, ticket, presentation, ledger_binding, redemption TO itgo;
GRANT SELECT, INSERT, DELETE ON merchant_session TO itgo;
GRANT SELECT, INSERT, UPDATE ON pos_intent, terminal_throttle, reservation, growth_plan TO itgo;
DO $$
BEGIN
    IF to_regclass('public.pass_intent') IS NOT NULL THEN
        GRANT SELECT, INSERT, UPDATE ON pass_intent, relay_submission TO itgo;
    END IF;
END $$;
