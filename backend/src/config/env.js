import 'dotenv/config';

function parseBool(value, fallback = false) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

function parseNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadConfig(overrides = {}) {
  const env = { ...process.env, ...overrides };

  const corsOriginRaw = env.CORS_ORIGIN ?? '*';
  const corsOrigins =
    corsOriginRaw === '*'
      ? '*'
      : corsOriginRaw
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean);

  return {
    nodeEnv: env.NODE_ENV ?? 'development',
    port: parseNumber(env.PORT, 3333),
    host: env.HOST ?? '0.0.0.0',
    enforceHttps: parseBool(env.ENFORCE_HTTPS, false),
    trustProxy: parseBool(env.TRUST_PROXY, false),
    sslCertPath: env.SSL_CERT_PATH?.trim() || '',
    sslKeyPath: env.SSL_KEY_PATH?.trim() || '',
    corsOrigins,
    jwtSecret: env.JWT_SECRET ?? 'dev-insecure-secret-change-in-production',
    jwtExpiresIn: env.JWT_EXPIRES_IN ?? '7d',
    db: {
      host: env.DB_HOST ?? '127.0.0.1',
      port: parseNumber(env.DB_PORT, 3306),
      user: env.DB_USER ?? 'beba_app',
      password: env.DB_PASSWORD ?? 'beba_secret_123',
      database: env.DB_NAME ?? 'beba_mais',
      connectionLimit: parseNumber(env.DB_POOL_LIMIT, 20),
    },
    rateLimit: {
      windowMs: parseNumber(env.RATE_LIMIT_WINDOW_MS, 60_000),
      // O limite é por IP: vários apps na mesma Wi-Fi (demo) somam no mesmo
      // balde, e o polling em tempo real consome ~20 req/min por aparelho.
      // 600/min/IP dá folga pra isso sem perder a proteção anti-abuso.
      maxRequests: parseNumber(env.RATE_LIMIT_MAX_REQUESTS, 600),
      authMaxRequests: parseNumber(env.AUTH_RATE_LIMIT_MAX_REQUESTS, 120),
      iotMaxRequests: parseNumber(env.IOT_RATE_LIMIT_MAX_REQUESTS, 600),
    },
    smtpHost: env.SMTP_HOST?.trim() || '',
    appResetUrl: env.APP_RESET_URL?.trim() || 'bebamais://reset-password',
    dispenserDeviceKey: env.DISPENSER_DEVICE_KEY?.trim() || 'dev-fountain-secret-b700',
  };
}
