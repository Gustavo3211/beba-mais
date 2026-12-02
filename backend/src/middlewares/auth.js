import jwt from 'jsonwebtoken';

import { hashDeviceKey, verifyDeviceKey } from '../utils/crypto.js';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

/**
 * Autenticação de usuário (Aplicativo Móvel) via Bearer JWT.
 * Para SSE (EventSource), também aceita ?token= quando Authorization não está presente.
 */
export function createUserAuthMiddleware(jwtSecret) {
  return function requireUserAuth(req, _res, next) {
    const authHeader = req.headers.authorization;
    let token = null;

    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    } else if (typeof req.query?.token === 'string' && req.baseUrl === '/api/v1/stream') {
      token = req.query.token.trim();
    }

    if (!token) {
      return next(new UnauthorizedError('Token JWT ausente.'));
    }

    try {
      const payload = jwt.verify(token, jwtSecret);
      const userId = Number(payload.sub);
      if (!Number.isFinite(userId) || userId <= 0) {
        return next(new UnauthorizedError('Token JWT inválido.'));
      }
      req.user = { id: userId, email: payload.email };
      return next();
    } catch {
      return next(new UnauthorizedError('Token JWT inválido ou expirado.'));
    }
  };
}

/**
 * Autenticação de hardware IoT (ESP32) via cabeçalhos:
 *   X-Device-Code: BEBA-B700
 *   X-Device-Key:  <chave secreta do bebedouro>
 */
export function createDeviceAuthMiddleware(db) {
  return async function requireDeviceAuth(req, _res, next) {
    try {
      const deviceCode = req.headers['x-device-code']?.toString().trim();
      const deviceKey = req.headers['x-device-key']?.toString().trim();

      if (!deviceCode || !deviceKey) {
        return next(new UnauthorizedError('Credenciais do bebedouro (X-Device-Code e X-Device-Key) são obrigatórias.'));
      }

      const rows = await db.query(
        'SELECT id, code, name, location, api_key_hash, is_active FROM fountains WHERE code = ? LIMIT 1',
        [deviceCode]
      );
      const fountain = rows[0];

      if (!fountain || !verifyDeviceKey(deviceKey, fountain.api_key_hash)) {
        return next(new UnauthorizedError('Bebedouro não autenticado.'));
      }

      if (!fountain.is_active) {
        return next(new ForbiddenError('Bebedouro desativado no sistema.'));
      }

      req.fountain = {
        id: Number(fountain.id),
        code: fountain.code,
        name: fountain.name,
        location: fountain.location,
      };
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

/**
 * Autenticação do endpoint /api/v1/dispensers/fill por header x-device-key.
 */
export function createDispenserKeyMiddleware(db, config) {
  const configuredHash = hashDeviceKey(config.dispenserDeviceKey);

  return async function requireDispenserKey(req, _res, next) {
    try {
      const deviceKey = req.headers['x-device-key']?.toString().trim();
      if (!deviceKey) {
        return next(new UnauthorizedError('Header x-device-key é obrigatório.'));
      }

      if (verifyDeviceKey(deviceKey, configuredHash)) {
        return next();
      }

      const keyHash = hashDeviceKey(deviceKey);
      const rows = await db.query(
        'SELECT id FROM fountains WHERE api_key_hash = ? AND is_active = 1 LIMIT 1',
        [keyHash]
      );
      if (rows.length > 0) {
        return next();
      }

      return next(new UnauthorizedError('Chave de dispositivo inválida.'));
    } catch (error) {
      return next(error);
    }
  };
}
