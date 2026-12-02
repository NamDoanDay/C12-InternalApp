ALTER TABLE stored_files ADD COLUMN storage_provider ENUM('filesystem', 'minio') NOT NULL DEFAULT 'filesystem';
