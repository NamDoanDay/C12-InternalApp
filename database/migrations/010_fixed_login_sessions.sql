ALTER TABLE refresh_tokens ADD COLUMN session_id CHAR(36) NULL;
ALTER TABLE refresh_tokens ADD INDEX ix_refresh_session_active (session_id, user_id, revoked_at, expires_at);
