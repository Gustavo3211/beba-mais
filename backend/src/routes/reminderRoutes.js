import { Router } from 'express';
import { z } from 'zod';

import { validateBody } from '../middlewares/validate.js';

const autoRuleSchema = z.object({
  enabled: z.boolean(),
  value: z.number().int().min(1).max(30),
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(240),
});

const customRuleSchema = z.object({
  id: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(120),
  message: z.string().trim().min(1).max(240),
  hour: z.number().int().min(0).max(23),
  minute: z.number().int().min(0).max(59),
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  enabled: z.boolean(),
});

const reminderConfigSchema = z.object({
  quietStart: z.string().regex(/^\d{2}:\d{2}$/),
  quietEnd: z.string().regex(/^\d{2}:\d{2}$/),
  dailyCap: z.number().int().min(1).max(24),
  automatic: z.object({
    idle: autoRuleSchema,
    critical: autoRuleSchema,
    habit: autoRuleSchema,
    muted: autoRuleSchema,
  }),
  custom: z.array(customRuleSchema).max(30),
  socialPush: z.object({
    groupInvite: z.boolean(),
    competition: z.boolean(),
    weeklySummary: z.boolean(),
    tap: z.boolean().optional(),
  }),
  updatedAt: z.string().datetime({ offset: true }),
});

export function createReminderRoutes(reminderService, requireUserAuth) {
  const router = Router();
  router.use(requireUserAuth);

  router.get('/', async (req, res) => {
    const result = await reminderService.getReminders(req.user.id);
    res.status(200).json(result);
  });

  router.put('/', validateBody(reminderConfigSchema), async (req, res) => {
    const result = await reminderService.syncReminders(req.user.id, req.body);
    res.status(200).json(result);
  });

  return router;
}
