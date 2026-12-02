CREATE TABLE IF NOT EXISTS resource_appendix_row_ids (
  id CHAR(36) NOT NULL,
  resource_id CHAR(36) NOT NULL,
  document_id CHAR(36) NOT NULL,
  row_kind ENUM('shared', 'private') NOT NULL,
  position INT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_appendix_row_position (resource_id, document_id, row_kind, position),
  FOREIGN KEY (resource_id) REFERENCES resources(id),
  FOREIGN KEY (document_id) REFERENCES documents(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS shared_links (
  id CHAR(36) NOT NULL,
  title VARCHAR(160) NOT NULL,
  url VARCHAR(2048) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  description VARCHAR(1000) NOT NULL DEFAULT '',
  created_by CHAR(36) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  version INT UNSIGNED NOT NULL DEFAULT 1,
  archived_at DATETIME(3) NULL,
  active_url_hash BINARY(32) GENERATED ALWAYS AS (
    CASE WHEN archived_at IS NULL THEN UNHEX(SHA2(url, 256)) ELSE NULL END
  ) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY uq_shared_links_active_url (active_url_hash),
  KEY idx_shared_links_listing (archived_at, created_at, id),
  KEY idx_shared_links_creator (created_by),
  FOREIGN KEY (created_by) REFERENCES app_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
