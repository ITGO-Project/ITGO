CREATE TABLE growth_activity_receipt (
    shop integer NOT NULL,
    order_id uuid NOT NULL,
    source_tx char(66) NOT NULL,
    source_block_hash char(66) NOT NULL,
    log_index integer NOT NULL,
    destination_chain integer NOT NULL,
    registry char(42) NOT NULL,
    destination_tx char(66) NOT NULL,
    destination_block bigint NOT NULL,
    destination_hash char(66) NOT NULL,
    PRIMARY KEY (shop,order_id),
    UNIQUE (destination_chain,registry,source_tx,log_index),
    FOREIGN KEY (shop,order_id) REFERENCES redemption(shop,order_id)
);
