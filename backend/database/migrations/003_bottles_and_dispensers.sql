-- Migration 003: Garrafas NFC (bottles) e registros vindos de bebedouro/toque
CREATE TABLE IF NOT EXISTS bottles (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  tag_uid VARCHAR(64) NOT NULL,
  name VARCHAR(120) NOT NULL,
  capacity_ml INT UNSIGNED NOT NULL DEFAULT 500,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_bottles_tag_uid (tag_uid),
  KEY idx_bottles_user_active (user_id, active),
  CONSTRAINT fk_bottles_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT chk_bottles_capacity CHECK (capacity_ml BETWEEN 50 AND 5000)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE water_records
  MODIFY COLUMN source ENUM('iot', 'manual', 'dispenser', 'phone_tap') NOT NULL DEFAULT 'iot';

ALTER TABLE water_records
  ADD COLUMN bottle_id BIGINT UNSIGNED NULL AFTER fountain_id;

ALTER TABLE water_records
  ADD COLUMN dispenser_id VARCHAR(64) NULL AFTER bottle_id;

ALTER TABLE water_records
  ADD CONSTRAINT fk_water_records_bottle
  FOREIGN KEY (bottle_id) REFERENCES bottles (id) ON DELETE SET NULL;
