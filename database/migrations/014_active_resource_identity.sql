-- Keep the identity of archived resources while allowing it to be reused.
ALTER TABLE resources
  ADD COLUMN active_identity_marker TINYINT
    GENERATED ALWAYS AS (IF(archived_at IS NULL, 1, NULL)) VIRTUAL,
  DROP INDEX uq_resources_identity,
  ADD UNIQUE INDEX uq_resources_identity (identity_key, active_identity_marker);
