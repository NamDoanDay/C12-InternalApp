ALTER TABLE outbox_events
  ADD COLUMN available_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  ADD COLUMN lease_owner CHAR(36) NULL,
  ADD COLUMN leased_until DATETIME(3) NULL,
  ADD COLUMN last_error_code VARCHAR(80) NULL,
  ADD COLUMN dead_lettered_at DATETIME(3) NULL,
  ADD KEY ix_outbox_delivery (published_at, dead_lettered_at, available_at, leased_until, occurred_at);
