import { Router } from 'express';
import { z } from 'zod';

import { validateBody } from '../middlewares/validate.js';

const settingsSchema = z.object({
  goal: z.number().int().min(250).max(10000),
  defaultCup: z.number().int().min(50).max(2000),
});

export function createSettingsRoutes(authService, streamManager, requireUserAuth) {
  const router = Router();
  router.use(requireUserAuth);

  router.get('/', async (req, res) => {
    const user = await authService.getProfile(req.user.id);
    res.status(200).json({ settings: user.settings });
  });

  router.put('/', validateBody(settingsSchema), async (req, res) => {
    const user = await authService.updateSettings(req.user.id, req.body);
    streamManager?.emitToUser(req.user.id, 'settings.updated', { settings: user.settings });
    res.status(200).json({ settings: user.settings });
  });

  return router;
}
