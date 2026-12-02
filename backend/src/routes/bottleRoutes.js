import { Router } from 'express';
import { z } from 'zod';

import { validateBody } from '../middlewares/validate.js';
import { ValidationError } from '../utils/errors.js';

const createBottleSchema = z.object({
  tagUid: z.string().trim().min(3, 'Tag NFC deve ter pelo menos 3 caracteres.').max(64),
  name: z.string().trim().min(1, 'Dê um nome para a garrafa.').max(120),
  capacityMl: z.number().int().min(50, 'Capacidade mínima é 50 ml.').max(5000, 'Capacidade máxima é 5000 ml.').default(500),
});

const updateBottleSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  capacityMl: z.number().int().min(50).max(5000).optional(),
  active: z.boolean().optional(),
});

export function createBottleRoutes(bottleService, requireUserAuth) {
  const router = Router();
  router.use(requireUserAuth);

  router.get('/', async (req, res) => {
    const bottles = await bottleService.listUserBottles(req.user.id);
    res.status(200).json({ bottles });
  });

  router.post('/', validateBody(createBottleSchema), async (req, res) => {
    const bottle = await bottleService.createBottle(req.user.id, req.body);
    res.status(201).json({ bottle });
  });

  router.patch('/:id', validateBody(updateBottleSchema), async (req, res) => {
    const bottleId = Number(req.params.id);
    if (!Number.isInteger(bottleId) || bottleId <= 0) {
      throw new ValidationError('ID da garrafa inválido.');
    }
    const bottle = await bottleService.updateBottle(req.user.id, bottleId, req.body);
    res.status(200).json({ bottle });
  });

  router.delete('/:id', async (req, res) => {
    const bottleId = Number(req.params.id);
    if (!Number.isInteger(bottleId) || bottleId <= 0) {
      throw new ValidationError('ID da garrafa inválido.');
    }
    const result = await bottleService.deleteBottle(req.user.id, bottleId);
    res.status(200).json(result);
  });

  return router;
}
