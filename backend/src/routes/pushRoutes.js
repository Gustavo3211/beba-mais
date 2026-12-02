import { Router } from 'express';
import { z } from 'zod';

import { validateBody } from '../middlewares/validate.js';

const pushTokenSchema = z.object({
  token: z.string().trim().min(10).max(255),
  platform: z.string().trim().min(2).max(20).optional(),
});

export function createPushRoutes(pushService, requireUserAuth) {
  const router = Router();
  router.use(requireUserAuth);

  router.post('/', validateBody(pushTokenSchema), async (req, res) => {
    const result = await pushService.registerToken(req.user.id, req.body);
    res.status(200).json(result);
  });

  router.delete('/', validateBody(z.object({ token: z.string().trim().min(10).max(255) })), async (req, res) => {
    const result = await pushService.removeToken(req.user.id, req.body.token);
    res.status(200).json(result);
  });

  return router;
}
