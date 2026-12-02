-- ============================================================================
-- BEBA+ (Sistema Bebedouro Inteligente) - Schema MySQL 8.0+
-- Fase 2: Backend Node.js + Banco de Dados Relacional MySQL
-- Requisitos atendidos: RF01-RF05, RNF01-RNF03
-- ============================================================================

CREATE DATABASE IF NOT EXISTS beba_mais
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE beba_mais;

-- ----------------------------------------------------------------------------
-- 1. Usuários e metas pessoais de hidratação
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  nfc_tag_uid VARCHAR(64) NULL COMMENT 'UID da tag NFC/RFID ou smartphone para identificação no bebedouro (RF02)',
  friend_code VARCHAR(12) NULL COMMENT 'Código de amigo único de 6 caracteres',
  daily_goal_ml INT UNSIGNED NOT NULL DEFAULT 2000,
  default_cup_ml INT UNSIGNED NOT NULL DEFAULT 250,
  timezone VARCHAR(64) NOT NULL DEFAULT 'America/Sao_Paulo',
  privacy_hide_from_rankings TINYINT(1) NOT NULL DEFAULT 0,
  privacy_followers_only TINYINT(1) NOT NULL DEFAULT 0,
  streak_freeze_week VARCHAR(10) NULL,
  streak_freeze_date DATE NULL,
  last_seen_at DATETIME(3) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_users_email (email),
  UNIQUE KEY uk_users_nfc_tag_uid (nfc_tag_uid),
  UNIQUE KEY uk_users_friend_code (friend_code),
  CONSTRAINT chk_users_goal_range CHECK (daily_goal_ml BETWEEN 250 AND 10000),
  CONSTRAINT chk_users_cup_range CHECK (default_cup_ml BETWEEN 50 AND 2000)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 2. Bebedouros inteligentes (Hardware Edge - ESP32 + Fluxômetro)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fountains (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(64) NOT NULL COMMENT 'Código de pareamento NFC exibido no app (ex: BEBA-B700)',
  name VARCHAR(120) NOT NULL,
  location VARCHAR(160) NULL,
  api_key_hash CHAR(64) NOT NULL COMMENT 'Hash SHA-256 da chave secreta do dispositivo ESP32 (RNF01)',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  last_heartbeat_at DATETIME(3) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_fountains_code (code),
  KEY idx_fountains_active (is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 3. Pareamento entre usuários e bebedouros via NFC
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_devices (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  fountain_id BIGINT UNSIGNED NOT NULL,
  paired_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_user_devices_pair (user_id, fountain_id),
  KEY idx_user_devices_fountain (fountain_id),
  CONSTRAINT fk_user_devices_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_user_devices_fountain
    FOREIGN KEY (fountain_id) REFERENCES fountains (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 3b. Garrafas com tag NFC (bottles)
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 4. Registros de ingestão de água (alto volume de pacotes IoT - RNF03)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS water_records (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  external_id VARCHAR(64) NOT NULL COMMENT 'Identificador compatível com o cliente móvel',
  user_id BIGINT UNSIGNED NOT NULL,
  fountain_id BIGINT UNSIGNED NULL COMMENT 'NULL quando o registro é manual no app',
  bottle_id BIGINT UNSIGNED NULL COMMENT 'Garrafa vinculada via tag NFC',
  dispenser_id VARCHAR(64) NULL COMMENT 'Identificador do bebedouro que dispensou a água',
  amount_ml INT UNSIGNED NOT NULL COMMENT 'Volume dispensado/consumido em mililitros (RF01)',
  source ENUM('iot', 'manual', 'dispenser', 'phone_tap') NOT NULL DEFAULT 'iot',
  nfc_tag_uid VARCHAR(64) NULL COMMENT 'Tag NFC lida no momento da dispensação',
  idempotency_key VARCHAR(100) NULL COMMENT 'Evita duplicidade em retentativas de rede do ESP32',
  consumed_date DATE NOT NULL COMMENT 'Data local YYYY-MM-DD para consolidação diária/calendário',
  recorded_at DATETIME(3) NOT NULL COMMENT 'Timestamp UTC do fim da dispensação',
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_water_records_external_id (external_id),
  UNIQUE KEY uk_water_records_idempotency (idempotency_key),
  KEY idx_water_records_user_date (user_id, consumed_date, recorded_at DESC),
  KEY idx_water_records_fountain_time (fountain_id, recorded_at DESC),
  CONSTRAINT fk_water_records_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_water_records_fountain
    FOREIGN KEY (fountain_id) REFERENCES fountains (id) ON DELETE SET NULL,
  CONSTRAINT fk_water_records_bottle
    FOREIGN KEY (bottle_id) REFERENCES bottles (id) ON DELETE SET NULL,
  CONSTRAINT chk_water_records_amount CHECK (amount_ml BETWEEN 1 AND 5000)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 5. Sumário diário materializado (Calendário RF04, Streak RF05 e RNF02 < 5s)
-- Mantido de forma atômica via transação a cada inserção/remoção de registro
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS daily_summaries (
  user_id BIGINT UNSIGNED NOT NULL,
  consumed_date DATE NOT NULL,
  total_ml INT UNSIGNED NOT NULL DEFAULT 0,
  records_count INT UNSIGNED NOT NULL DEFAULT 0,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, consumed_date),
  KEY idx_daily_summaries_date (consumed_date),
  CONSTRAINT fk_daily_summaries_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 6. Tokens de recuperação de senha (uso único, expira em 1h)
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 7. Bloqueios entre usuários
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 8. Lembretes e tokens de push remoto
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_reminders (
  user_id BIGINT UNSIGNED NOT NULL,
  config_json JSON NOT NULL,
  client_updated_at DATETIME(3) NOT NULL,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id),
  CONSTRAINT fk_user_reminders_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS push_tokens (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  expo_push_token VARCHAR(255) NOT NULL,
  platform VARCHAR(20) NOT NULL DEFAULT 'unknown',
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_push_tokens_token (expo_push_token),
  KEY idx_push_tokens_user (user_id),
  CONSTRAINT fk_push_tokens_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS weekly_push_logs (
  user_id BIGINT UNSIGNED NOT NULL,
  week_key VARCHAR(12) NOT NULL,
  sent_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, week_key),
  CONSTRAINT fk_weekly_push_logs_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 9. Social (seguidores, grupos, tapinhas e conquistas)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS follows (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  follower_id BIGINT UNSIGNED NOT NULL,
  following_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_follows_pair (follower_id, following_id),
  KEY idx_follows_following (following_id),
  CONSTRAINT fk_follows_follower
    FOREIGN KEY (follower_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_follows_following
    FOREIGN KEY (following_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `groups` (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  invite_code VARCHAR(32) NOT NULL,
  owner_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_groups_invite_code (invite_code),
  KEY idx_groups_owner (owner_id),
  CONSTRAINT fk_groups_owner
    FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS group_members (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  group_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  role ENUM('owner', 'member') NOT NULL DEFAULT 'member',
  joined_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_group_members_pair (group_id, user_id),
  KEY idx_group_members_user (user_id),
  CONSTRAINT fk_group_members_group
    FOREIGN KEY (group_id) REFERENCES `groups` (id) ON DELETE CASCADE,
  CONSTRAINT fk_group_members_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS taps (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sender_id BIGINT UNSIGNED NOT NULL,
  receiver_id BIGINT UNSIGNED NOT NULL,
  tap_date DATE NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_taps_daily (sender_id, receiver_id, tap_date),
  KEY idx_taps_receiver (receiver_id, tap_date),
  CONSTRAINT fk_taps_sender
    FOREIGN KEY (sender_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_taps_receiver
    FOREIGN KEY (receiver_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tap_mutes (
  user_id BIGINT UNSIGNED NOT NULL,
  muted_user_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, muted_user_id),
  CONSTRAINT fk_tap_mutes_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_tap_mutes_muted
    FOREIGN KEY (muted_user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_achievements (
  user_id BIGINT UNSIGNED NOT NULL,
  achievement_key VARCHAR(64) NOT NULL,
  unlocked_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id, achievement_key),
  CONSTRAINT fk_user_achievements_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 10. Competições
-- ----------------------------------------------------------------------------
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
  invite_status ENUM('pending', 'accepted') NOT NULL DEFAULT 'accepted',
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

-- ----------------------------------------------------------------------------
-- 11. Amizades com aceite, convites de grupo e central de notificações
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS friendships (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  requester_id BIGINT UNSIGNED NOT NULL,
  addressee_id BIGINT UNSIGNED NOT NULL,
  status ENUM('pending', 'accepted') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  responded_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_friendships_pair (requester_id, addressee_id),
  KEY idx_friendships_addressee_status (addressee_id, status),
  CONSTRAINT fk_friendships_requester
    FOREIGN KEY (requester_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_friendships_addressee
    FOREIGN KEY (addressee_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS group_invites (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  group_id BIGINT UNSIGNED NOT NULL,
  inviter_id BIGINT UNSIGNED NOT NULL,
  invitee_id BIGINT UNSIGNED NOT NULL,
  status ENUM('pending', 'accepted', 'declined') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  responded_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_group_invites_pair (group_id, invitee_id),
  KEY idx_group_invites_invitee_status (invitee_id, status),
  CONSTRAINT fk_group_invites_group
    FOREIGN KEY (group_id) REFERENCES `groups` (id) ON DELETE CASCADE,
  CONSTRAINT fk_group_invites_inviter
    FOREIGN KEY (inviter_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_group_invites_invitee
    FOREIGN KEY (invitee_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notifications_inbox (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  kind VARCHAR(40) NOT NULL,
  title VARCHAR(160) NOT NULL,
  body VARCHAR(280) NOT NULL,
  ref_type VARCHAR(40) NULL,
  ref_id BIGINT UNSIGNED NULL,
  read_at DATETIME(3) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_notifications_inbox_user_read (user_id, read_at, created_at DESC),
  CONSTRAINT fk_notifications_inbox_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
