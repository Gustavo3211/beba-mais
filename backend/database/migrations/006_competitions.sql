-- Migration 006: Competições com placar congelado ao encerrar
CREATE TABLE IF NOT EXISTS competitions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  title VARCHAR(120) NOT NULL,
  creator_id BIGINT UNSIGNED NOT NULL,
  group_id BIGINT UNSIGNED NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status ENUM('scheduled', 'active', 'finished') NOT NULL DEFAULT 'scheduled',
  winner_user_id BIGINT UNSIGNED NULL,
  frozen_at DATETIME(3) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_competitions_group (group_id),
  KEY idx_competitions_dates (start_date, end_date),
  CONSTRAINT fk_competitions_creator
    FOREIGN KEY (creator_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_competitions_group
    FOREIGN KEY (group_id) REFERENCES `groups` (id) ON DELETE SET NULL,
  CONSTRAINT fk_competitions_winner
    FOREIGN KEY (winner_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS competition_participants (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  competition_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  final_avg_pct DECIMAL(7,2) NULL,
  final_goal_days INT UNSIGNED NULL,
  final_rank INT UNSIGNED NULL,
  joined_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_comp_participants_pair (competition_id, user_id),
  KEY idx_comp_participants_user (user_id),
  CONSTRAINT fk_comp_participants_comp
    FOREIGN KEY (competition_id) REFERENCES competitions (id) ON DELETE CASCADE,
  CONSTRAINT fk_comp_participants_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
