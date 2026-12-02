import { Router } from 'express';
import { z } from 'zod';

import { validateBody } from '../middlewares/validate.js';
import { isValidDateKey } from '../utils/dates.js';
import { ValidationError } from '../utils/errors.js';

const manualRecordSchema = z.object({
  amountMl: z.number().int().min(1).max(5000),
  recordedAt: z.string().datetime({ offset: true }).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data deve estar no formato YYYY-MM-DD.').optional(),
  idempotencyKey: z.string().trim().min(3).max(100).optional(),
  source: z.enum(['manual', 'phone_tap']).optional(),
  bottleId: z.number().int().positive().nullable().optional(),
});

const syncRecordsSchema = z.object({
  records: z
    .array(
      z.object({
        idempotencyKey: z.string().trim().min(3).max(100),
        amountMl: z.number().int().min(1).max(5000),
        recordedAt: z.string().datetime({ offset: true }).optional(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        source: z.enum(['manual', 'phone_tap']).optional(),
        bottleId: z.number().int().positive().nullable().optional(),
      })
    )
    .max(500),
});

const updateRecordSchema = z.object({
  amountMl: z.number().int().min(1).max(5000),
});

export function createWaterRoutes(waterService, requireUserAuth) {
  const router = Router();
  router.use(requireUserAuth);

  // RF03 + RF05: Painel principal com progresso diário e streak atual
  router.get('/dashboard', async (req, res) => {
    const dashboard = await waterService.getDashboard(req.user.id);
    res.status(200).json(dashboard);
  });

  router.get('/records', async (req, res) => {
    const { date, from, to, limit } = req.query;
    if (date && !isValidDateKey(String(date))) {
      throw new ValidationError('Parâmetro date inválido (use YYYY-MM-DD).');
    }
    if ((from && !isValidDateKey(String(from))) || (to && !isValidDateKey(String(to)))) {
      throw new ValidationError('Parâmetros from/to inválidos (use YYYY-MM-DD).');
    }

    const records = await waterService.listRecords(req.user.id, {
      date: date ? String(date) : undefined,
      from: from ? String(from) : undefined,
      to: to ? String(to) : undefined,
      limit,
    });
    res.status(200).json({ records });
  });

  router.post('/records', validateBody(manualRecordSchema), async (req, res) => {
    const result = await waterService.recordWaterIntake({
      userId: req.user.id,
      amountMl: req.body.amountMl,
      source: req.body.source ?? 'manual',
      bottleId: req.body.bottleId ?? null,
      recordedAt: req.body.recordedAt ?? null,
      dateOverride: req.body.date ?? null,
      idempotencyKey: req.body.idempotencyKey ?? null,
    });
    res.status(result.deduplicated ? 200 : 201).json(result);
  });

  router.post('/records/sync', validateBody(syncRecordsSchema), async (req, res) => {
    const result = await waterService.syncOfflineRecords(req.user.id, req.body.records);
    res.status(200).json(result);
  });

  router.patch('/records/:id', validateBody(updateRecordSchema), async (req, res) => {
    const result = await waterService.updateRecordByExternalId(req.user.id, req.params.id, {
      amountMl: req.body.amountMl,
    });
    res.status(200).json(result);
  });

  router.delete('/records/last', async (req, res) => {
    const result = await waterService.undoLastToday(req.user.id);
    res.status(200).json(result);
  });

  router.delete('/records/:id', async (req, res) => {
    const result = await waterService.deleteRecordByExternalId(req.user.id, req.params.id);
    res.status(200).json(result);
  });

  // RF04: Calendário mensal indicando dias em que a meta foi atingida
  router.get('/calendar', async (req, res) => {
    const now = new Date();
    const year = req.query.year ? Number(req.query.year) : now.getUTCFullYear();
    const month = req.query.month ? Number(req.query.month) : now.getUTCMonth() + 1;

    if (!Number.isInteger(year) || year < 2020 || year > 2100) {
      throw new ValidationError('Ano inválido.');
    }
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      throw new ValidationError('Mês inválido (1-12).');
    }

    const calendar = await waterService.getCalendar(req.user.id, year, month);
    res.status(200).json(calendar);
  });

  // RF05 + Estatísticas anuais (compatível com ProfileScreen.tsx)
  router.get('/stats', async (req, res) => {
    const year = req.query.year ? Number(req.query.year) : null;
    if (year !== null && (!Number.isInteger(year) || year < 2020 || year > 2100)) {
      throw new ValidationError('Ano inválido.');
    }
    const stats = await waterService.getStats(req.user.id, year);
    res.status(200).json(stats);
  });

  return router;
}
