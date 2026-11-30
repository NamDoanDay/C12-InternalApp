CREATE TABLE resource_actual_allocations (
  resource_id CHAR(36) NOT NULL,
  document_id CHAR(36) NOT NULL,
  rows_json JSON NOT NULL,
  PRIMARY KEY (resource_id, document_id),
  FOREIGN KEY (resource_id) REFERENCES resources(id),
  FOREIGN KEY (document_id) REFERENCES documents(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE resource_appendix_schemas ADD COLUMN numeric_columns JSON NULL;
