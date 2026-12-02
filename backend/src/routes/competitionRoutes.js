import { Router } from 'express';
import { z } from 'zod';

import { validateBody } from '../middlewares/validate.js';
import { ValidationError } from '../utils/errors.js';

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

const createCompetitionSchema = z.object({
  title: z.string().trim().min(2, 'Título deve ter pelo menos 2 caracteres.').max(120),
  startDate: z.string().regex(dateRegex, 'Data de início inválida (YYYY-MM-DD).'),
  endDate: z.string().regex(dateRegex, 'Data de término inválida (YYYY-MM-DD).'),
  groupId: z.number().int().positive().nullable().optional(),
  participantIds: z.array(z.number().int().positive()).max(50).optional(),
});

const updateCompetitionSchema = z.object({
  title: z.string().trim().min(2).max(120).optional(),
  startDate: z.string().regex(dateRegex).optional(),
  endDate: z.string().regex(dateRegex).optional(),
});

function parseId(raw) {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new ValidationError('ID inválido.');
  return n;
}

export function createCompetitionRoutes(competitionService, requireUserAuth) {
  const router = Router();
  router.use(requireUserAuth);

  router.get('/', async (req, res) => {
    const competitions = await competitionService.listCompetitions(req.user.id);
    res.status(200).json({ competitions });
  });

  router.post('/', validateBody(createCompetitionSchema), async (req, res) => {
    const competition = await competitionService.createCompetition(req.user.id, req.body);
    res.status(201).json({ competition });
  });

  router.get('/:id', async (req, res) => {
    const compId = parseId(req.params.id);
    const competition = await competitionService.getCompetitionDetail(req.user.id, compId);
    res.status(200).json({ competition });
  });

  router.patch('/:id', validateBody(updateCompetitionSchema), async (req, res) => {
    const compId = parseId(req.params.id);
    const competition = await competitionService.updateCompetition(req.user.id, compId, req.body);
    res.status(200).json({ competition });
  });

  return router;
}
