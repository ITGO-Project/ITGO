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
DO $$
BEGIN
    IF to_regclass('public.merchant_funding') IS NOT NULL THEN
        GRANT SELECT ON merchant_funding, merchant_funding_decision TO itgo;
        GRANT INSERT (id,shop,purpose,amount) ON merchant_funding TO itgo;
    END IF;
END $$;
DO $$
BEGIN
    IF to_regclass('public.wallet_session') IS NOT NULL THEN
        GRANT SELECT, INSERT, DELETE ON wallet_session, login_challenge TO itgo;
        GRANT SELECT, INSERT, UPDATE ON pass_checkout, growth_application TO itgo;
        GRANT SELECT, INSERT ON holder_award TO itgo;
        GRANT SELECT, INSERT, DELETE ON payco_link_state, payco_link TO itgo;
        GRANT SELECT, INSERT, UPDATE ON merchant_clearing TO itgo;
    END IF;
END $$;
DO $$
BEGIN
    IF to_regclass('public.growth_activity_receipt') IS NOT NULL THEN
        GRANT SELECT, INSERT ON growth_activity_receipt TO itgo;
    END IF;
END $$;
