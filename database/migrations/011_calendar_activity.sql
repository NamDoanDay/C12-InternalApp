ALTER TABLE entity_revisions
  ADD COLUMN actor_name_at_write VARCHAR(255) NULL,
  ADD COLUMN deletion_audience_json JSON NULL,
  ADD INDEX ix_revision_feed_time (created_at DESC, id DESC);
