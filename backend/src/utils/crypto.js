import crypto from 'node:crypto';

/**
 * Gera hash SHA-256 em hexadecimal para chaves secretas de hardware (ESP32).
 */
export function hashDeviceKey(plainKey) {
  return crypto.createHash('sha256').update(String(plainKey), 'utf8').digest('hex');
}

/**
 * Comparação em tempo constante contra timing attacks (RNF01).
 */
export function verifyDeviceKey(plainKey, expectedSha256Hex) {
  if (typeof plainKey !== 'string' || typeof expectedSha256Hex !== 'string') {
    return false;
  }
  const actualHex = hashDeviceKey(plainKey);
  const actualBuf = Buffer.from(actualHex, 'hex');
  const expectedBuf = Buffer.from(expectedSha256Hex.trim().toLowerCase(), 'hex');
  if (actualBuf.length === 0 || actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

/**
 * Gera identificador externo compatível com WaterRecord.id do app móvel.
 */
export function createExternalRecordId(now = new Date()) {
  const randomPart = crypto.randomBytes(4).toString('hex');
  return `r-${now.getTime()}-${randomPart}`;
}

const FRIEND_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Gera código de amigo único de 6 caracteres legíveis (sem 0/O/1/I).
 */
export function generateFriendCode(length = 6) {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += FRIEND_CODE_ALPHABET[bytes[i] % FRIEND_CODE_ALPHABET.length];
  }
  return out;
}

export function generateResetToken() {
  return crypto.randomBytes(24).toString('hex');
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(String(token), 'utf8').digest('hex');
}
