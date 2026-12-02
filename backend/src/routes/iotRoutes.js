import { Router } from 'express';
import { z } from 'zod';

import { validateBody } from '../middlewares/validate.js';

const dispenseItemSchema = z
  .object({
    nfcTagUid: z.string().trim().min(3).max(64).optional(),
    userId: z.number().int().positive().optional(),
    amountMl: z.number().int().min(1, 'Volume mínimo é 1 ml (RF01).').max(5000, 'Volume máximo por dispensação é 5000 ml.'),
    recordedAt: z.string().datetime({ offset: true }).optional(),
    idempotencyKey: z.string().trim().min(4).max(100).optional(),
  })
  .refine((data) => Boolean(data.nfcTagUid || data.userId), {
    message: 'É obrigatório informar nfcTagUid ou userId para identificar o usuário (RF02).',
  });

const batchDispenseSchema = z.object({
  events: z.array(dispenseItemSchema).min(1).max(200),
});

export function createIotRoutes(waterService, deviceService, requireDeviceAuth) {
  const router = Router();

  router.use(requireDeviceAuth);

  // RF01 + RF02 + RNF02: ESP32 envia leitura do fluxômetro + identificação NFC do usuário
  router.post('/dispense', validateBody(dispenseItemSchema), async (req, res) => {
    const result = await waterService.recordWaterIntake({
      userId: req.body.userId ?? null,
      nfcTagUid: req.body.nfcTagUid ?? null,
      fountain: req.fountain,
      amountMl: req.body.amountMl,
      source: 'iot',
      recordedAt: req.body.recordedAt ?? null,
      idempotencyKey: req.body.idempotencyKey ?? null,
    });

    res.status(result.deduplicated ? 200 : 201).json({
      fountainCode: req.fountain.code,
      ...result,
    });
  });

  // RNF03: Ingestão em lote de múltiplos pacotes simultâneos / buffer offline do ESP32
  router.post('/dispense/batch', validateBody(batchDispenseSchema), async (req, res) => {
    const result = await waterService.recordBatchIntake(req.fountain, req.body.events);
    res.status(201).json({
      fountainCode: req.fountain.code,
      ...result,
    });
  });

  router.post('/heartbeat', async (req, res) => {
    const result = await deviceService.recordHeartbeat(req.fountain.id);
    res.status(200).json({ fountainCode: req.fountain.code, ...result });
  });

  router.get('/identify/:nfcTagUid', async (req, res) => {
    const user = await deviceService.identifyNfcTag(req.params.nfcTagUid);
    res.status(200).json({ user });
  });

  return router;
}
