CREATE TABLE IF NOT EXISTS resource_source_configuration (
  id TINYINT UNSIGNED NOT NULL PRIMARY KEY CHECK (id = 1),
  types_json JSON NULL,
  version INT UNSIGNED NOT NULL DEFAULT 0,
  updated_by CHAR(36) NULL,
  updated_at DATETIME(3) NULL,
  FOREIGN KEY (updated_by) REFERENCES app_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT IGNORE INTO resource_source_configuration (id) VALUES (1);
