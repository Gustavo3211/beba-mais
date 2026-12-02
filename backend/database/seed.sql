-- ============================================================================
-- BEBA+ - Dados iniciais para desenvolvimento e testes (Fase 2)
-- ============================================================================
USE beba_mais;

-- Usuário padrão de demonstração (senha: beba1234 -> bcrypt)
-- Tag NFC de exemplo: NFC-USER-001
INSERT INTO users (name, email, password_hash, nfc_tag_uid, daily_goal_ml, default_cup_ml, timezone)
VALUES (
  'Henrique Brabo',
  'henrique@bebamais.app',
  '$2b$10$fJZpeYPjyr2.x1fgIsqIEuj4gw.0pWLvsDPOF1uhvp5uZqutJsRP.',
  'NFC-USER-001',
  2000,
  250,
  'America/Sao_Paulo'
)
ON DUPLICATE KEY UPDATE
  name = VALUES(name);

-- Bebedouro padrão compatível com o código exibido no NfcModal.tsx do app móvel (BEBA-B700)
-- Chave de dispositivo em texto claro para dev: "dev-fountain-secret-b700"
-- SHA-256("dev-fountain-secret-b700") = 8f347e883e7e20810f3479a5078f15c0e8c9e07a9f37c0ecfd6d1c689c3b8d97
INSERT INTO fountains (code, name, location, api_key_hash, is_active)
VALUES (
  'BEBA-B700',
  'Bebedouro Inteligente Central',
  'UNIFACISA - Bloco Principal',
  SHA2('dev-fountain-secret-b700', 256),
  1
)
ON DUPLICATE KEY UPDATE
  name = VALUES(name),
  location = VALUES(location),
  api_key_hash = VALUES(api_key_hash),
  is_active = 1;
