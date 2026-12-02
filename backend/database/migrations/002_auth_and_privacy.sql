-- Migration 002: Auth avançado (código de amigo, privacidade, reset de senha) e bloqueios
ALTER TABLE users ADD COLUMN friend_code VARCHAR(12) NULL AFTER nfc_tag_uid;
ALTER TABLE users ADD COLUMN privacy_hide_from_rankings TINYINT(1) NOT NULL DEFAULT 0 AFTER timezone;
ALTER TABLE users ADD COLUMN privacy_followers_only TINYINT(1) NOT NULL DEFAULT 0 AFTER privacy_hide_from_rankings;
ALTER TABLE users ADD COLUMN streak_freeze_week VARCHAR(10) NULL AFTER privacy_followers_only;
ALTER TABLE users ADD COLUMN streak_freeze_date DATE NULL AFTER streak_freeze_week;
ALTER TABLE users ADD UNIQUE KEY uk_users_friend_code (friend_code);

CREATE TABLE IF NOT EXISTS password_resets (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  used_at DATETIME(3) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_password_resets_token_hash (token_hash),
  KEY idx_password_resets_user (user_id),
  CONSTRAINT fk_password_resets_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS blocks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  blocker_id BIGINT UNSIGNED NOT NULL,
  blocked_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_blocks_pair (blocker_id, blocked_id),
  KEY idx_blocks_blocked (blocked_id),
  CONSTRAINT fk_blocks_blocker
    FOREIGN KEY (blocker_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_blocks_blocked
    FOREIGN KEY (blocked_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
