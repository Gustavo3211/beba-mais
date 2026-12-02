import { Router } from 'express';
import { z } from 'zod';

import { validateBody } from '../middlewares/validate.js';

const fillSchema = z.object({
  dispenserId: z.string().trim().min(2, 'dispenserId é obrigatório.').max(64),
  tagUid: z.string().trim().min(3, 'tagUid é obrigatório.').max(64),
  ml: z.number().int().min(1, 'ml deve estar entre 1 e 2000.').max(2000, 'ml deve estar entre 1 e 2000.'),
  eventId: z.string().trim().min(3).max(100).optional(),
});

export function createDispenserRoutes(waterService, requireDispenserKey) {
  const router = Router();
  router.use(requireDispenserKey);

  router.post('/fill', validateBody(fillSchema), async (req, res) => {
    const result = await waterService.recordDispenserFill(req.body);
    res.status(result.deduplicated ? 200 : 201).json(result);
  });

  return router;
}
