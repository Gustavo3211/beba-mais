-- Migration 007: Amizades com aceite, convites de grupo/competição, central de notificações e remoção de tapinhas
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

ALTER TABLE competition_participants
  ADD COLUMN invite_status ENUM('pending', 'accepted') NOT NULL DEFAULT 'accepted' AFTER user_id;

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

-- Converte follows mútuos pré-existentes para amizades aceitas (sem duplicar pares inversos)
INSERT IGNORE INTO friendships (requester_id, addressee_id, status, responded_at)
SELECT f1.follower_id, f1.following_id, 'accepted', NOW(3)
FROM follows f1
WHERE f1.follower_id < f1.following_id
   OR NOT EXISTS (
     SELECT 1 FROM follows f2
     WHERE f2.follower_id = f1.following_id AND f2.following_id = f1.follower_id
   );
