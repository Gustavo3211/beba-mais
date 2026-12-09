import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';

import {
  createDeviceAuthMiddleware,
  createDispenserKeyMiddleware,
  createUserAuthMiddleware,
} from './middlewares/auth.js';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.js';
import { createHttpsMiddleware } from './middlewares/httpsRedirect.js';
import { createStreamManager } from './realtime/streamManager.js';
import { createAuthRoutes } from './routes/authRoutes.js';
import { createBottleRoutes } from './routes/bottleRoutes.js';
import { createCompetitionRoutes } from './routes/competitionRoutes.js';
import { createDeviceRoutes } from './routes/deviceRoutes.js';
import { createDispenserRoutes } from './routes/dispenserRoutes.js';
import { createGroupRoutes } from './routes/groupRoutes.js';
import { createInboxRoutes } from './routes/inboxRoutes.js';
import { createIotRoutes } from './routes/iotRoutes.js';
import { createPushRoutes } from './routes/pushRoutes.js';
import { createReminderRoutes } from './routes/reminderRoutes.js';
import { createSettingsRoutes } from './routes/settingsRoutes.js';
import { createSocialRoutes } from './routes/socialRoutes.js';
import { createStreamRoutes } from './routes/streamRoutes.js';
import { createWaterRoutes } from './routes/waterRoutes.js';
import { createAuthService } from './services/authService.js';
import { createBottleService } from './services/bottleService.js';
import { createCompetitionService } from './services/competitionService.js';
import { createDeviceService } from './services/deviceService.js';
import { createGroupService } from './services/groupService.js';
import { createInboxService } from './services/inboxService.js';
import { createPushService } from './services/pushService.js';
import { createReminderService } from './services/reminderService.js';
import { createSocialService } from './services/socialService.js';
import { createWaterService } from './services/waterService.js';

export function createApp({ db, config, streamManager = createStreamManager() }) {
  const app = express();

  if (config.trustProxy) {
    app.set('trust proxy', 1);
  }

  app.use(helmet());
  app.use(
    cors({
      origin: config.corsOrigins,
      credentials: true,
    })
  );
  app.use(createHttpsMiddleware(config.enforceHttps));
  app.use(express.json({ limit: '256kb' }));

  const standardLimiter = rateLimit({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.maxRequests,
    standardHeaders: true,
    legacyHeaders: false,
  });

  const authLimiter = rateLimit({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.authMaxRequests,
    standardHeaders: true,
    legacyHeaders: false,
  });

  const iotLimiter = rateLimit({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.iotMaxRequests,
    standardHeaders: true,
    legacyHeaders: false,
  });

  const requireUserAuth = createUserAuthMiddleware(config.jwtSecret);
  const requireDeviceAuth = createDeviceAuthMiddleware(db);
  const requireDispenserKey = createDispenserKeyMiddleware(db, config);

  const authService = createAuthService(db, config);
  const bottleService = createBottleService(db);
  const reminderService = createReminderService(db);
  const pushService = createPushService(db);
  const inboxService = createInboxService(db, streamManager);
  const socialService = createSocialService(db, pushService, inboxService, streamManager);
  const groupService = createGroupService(db, pushService, inboxService, streamManager);
  const competitionService = createCompetitionService(db, pushService, inboxService, streamManager);
  const waterService = createWaterService(db, streamManager);
  const deviceService = createDeviceService(db);

  app.get('/health', async (_req, res) => {
    try {
      const dbOk = await db.ping();
      res.status(dbOk ? 200 : 503).json({
        status: dbOk ? 'ok' : 'degraded',
        service: 'beba-mais-backend',
        database: dbOk ? 'connected' : 'unreachable',
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({
        status: 'degraded',
        service: 'beba-mais-backend',
        database: 'unreachable',
        timestamp: new Date().toISOString(),
      });
    }
  });

  app.use('/api/v1/auth', authLimiter, createAuthRoutes(authService, requireUserAuth));
  app.use('/api/v1/bottles', standardLimiter, createBottleRoutes(bottleService, requireUserAuth));
  app.use('/api/v1/dispensers', iotLimiter, createDispenserRoutes(waterService, requireDispenserKey));
  app.use('/api/v1/iot', iotLimiter, createIotRoutes(waterService, deviceService, requireDeviceAuth));
  app.use('/api/v1/water', standardLimiter, createWaterRoutes(waterService, requireUserAuth));
  app.use('/api/v1/devices', standardLimiter, createDeviceRoutes(deviceService, requireUserAuth));
  app.use('/api/v1/reminders', standardLimiter, createReminderRoutes(reminderService, requireUserAuth));
  app.use('/api/v1/push-tokens', standardLimiter, createPushRoutes(pushService, requireUserAuth));
  app.use('/api/v1/notifications', standardLimiter, createInboxRoutes(inboxService, requireUserAuth));
  app.use('/api/v1/social', standardLimiter, createSocialRoutes(socialService, requireUserAuth));
  app.use('/api/v1/groups', standardLimiter, createGroupRoutes(groupService, requireUserAuth));
  app.use('/api/v1/competitions', standardLimiter, createCompetitionRoutes(competitionService, requireUserAuth));
  app.use('/api/v1/settings', standardLimiter, createSettingsRoutes(authService, streamManager, requireUserAuth));
  app.use('/api/v1/stream', createStreamRoutes(streamManager, requireUserAuth));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return { app, streamManager, pushService };
}
