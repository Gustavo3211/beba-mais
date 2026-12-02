import { Router } from 'express';
import { z } from 'zod';

import { validateBody } from '../middlewares/validate.js';

const pairDeviceSchema = z.object({
  code: z.string().trim().min(3, 'Código do bebedouro deve ter pelo menos 3 caracteres.').max(64),
});

export function createDeviceRoutes(deviceService, requireUserAuth) {
  const router = Router();
  router.use(requireUserAuth);

  router.get('/', async (req, res) => {
    const devices = await deviceService.listUserDevices(req.user.id);
    res.status(200).json({ devices });
  });

  router.post('/pair', validateBody(pairDeviceSchema), async (req, res) => {
    const device = await deviceService.pairDevice(req.user.id, req.body.code);
    res.status(201).json({ device });
  });

  router.delete('/:code', async (req, res) => {
    const result = await deviceService.unpairDevice(req.user.id, req.params.code);
    res.status(200).json(result);
  });

  return router;
}
