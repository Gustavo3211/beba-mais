/**
 * Middleware de segurança (RNF01):
 * Garante comunicação exclusiva via HTTPS quando ENFORCE_HTTPS=true.
 */
export function createHttpsMiddleware(enforceHttps) {
  return function httpsGuard(req, res, next) {
    if (!enforceHttps) return next();

    const forwardedProto = req.headers['x-forwarded-proto']?.toString().split(',')[0].trim();
    const isHttps = req.secure || forwardedProto === 'https';

    if (isHttps) return next();

    return res.status(426).json({
      error: {
        code: 'HTTPS_REQUIRED',
        message: 'Conexão insegura rejeitada. Utilize HTTPS conforme RNF01.',
      },
    });
  };
}
