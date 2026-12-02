import { Router } from 'express';
import { z } from 'zod';

import { validateBody } from '../middlewares/validate.js';
import { ValidationError } from '../utils/errors.js';

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Nome deve ter pelo menos 2 caracteres.').max(120),
  email: z.string().trim().email('E-mail inválido.').max(190),
  password: z.string().min(6, 'Senha deve ter pelo menos 6 caracteres.').max(100),
  nfcTagUid: z.string().trim().min(3).max(64).optional().nullable(),
  dailyGoalMl: z.number().int().min(250).max(10000).optional(),
  defaultCupMl: z.number().int().min(50).max(2000).optional(),
  timezone: z.string().trim().min(3).max(64).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email('E-mail inválido.'),
  password: z.string().min(1, 'Senha é obrigatória.'),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email('E-mail inválido.'),
});

const resetPasswordSchema = z.object({
  token: z.string().trim().min(10, 'Token inválido.'),
  newPassword: z.string().min(6, 'Nova senha deve ter pelo menos 6 caracteres.').max(100),
});

const updateProfileSchema = z.object({
  name: z.string().trim().min(2, 'Nome deve ter pelo menos 2 caracteres.').max(120).optional(),
  privacy: z
    .object({
      hideFromRankings: z.boolean().optional(),
      followersOnly: z.boolean().optional(),
    })
    .optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Senha atual é obrigatória.'),
  newPassword: z.string().min(6, 'Nova senha deve ter pelo menos 6 caracteres.').max(100),
});

const deleteAccountSchema = z.object({
  password: z.string().min(1, 'Informe sua senha para excluir a conta.'),
});

const nfcUpdateSchema = z.object({
  nfcTagUid: z.string().trim().min(3, 'Tag NFC deve ter pelo menos 3 caracteres.').max(64).nullable(),
});

export function createAuthRoutes(authService, requireUserAuth) {
  const router = Router();

  router.post('/register', validateBody(registerSchema), async (req, res) => {
    const result = await authService.register(req.body);
    res.status(201).json(result);
  });

  router.post('/login', validateBody(loginSchema), async (req, res) => {
    const result = await authService.login(req.body);
    res.status(200).json(result);
  });

  router.post('/forgot-password', validateBody(forgotPasswordSchema), async (req, res) => {
    const result = await authService.requestPasswordReset(req.body.email);
    res.status(200).json(result);
  });

  router.post('/reset-password', validateBody(resetPasswordSchema), async (req, res) => {
    const result = await authService.resetPassword(req.body);
    res.status(200).json(result);
  });

  router.get('/me', requireUserAuth, async (req, res) => {
    const user = await authService.getProfile(req.user.id);
    res.status(200).json({ user });
  });

  router.patch('/me', requireUserAuth, validateBody(updateProfileSchema), async (req, res) => {
    const user = await authService.updateProfile(req.user.id, req.body);
    res.status(200).json({ user });
  });

  router.patch('/me/password', requireUserAuth, validateBody(changePasswordSchema), async (req, res) => {
    const result = await authService.changePassword(req.user.id, req.body);
    res.status(200).json(result);
  });

  router.delete('/me', requireUserAuth, validateBody(deleteAccountSchema), async (req, res) => {
    const result = await authService.deleteAccount(req.user.id, req.body.password);
    res.status(200).json(result);
  });

  router.get('/me/blocks', requireUserAuth, async (req, res) => {
    const blocked = await authService.listBlockedUsers(req.user.id);
    res.status(200).json({ blocked });
  });

  router.delete('/me/blocks/:targetId', requireUserAuth, async (req, res) => {
    const targetId = Number(req.params.targetId);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      throw new ValidationError('Identificador de usuário inválido.');
    }
    const result = await authService.unblockUser(req.user.id, targetId);
    res.status(200).json(result);
  });

  router.patch('/me/nfc', requireUserAuth, validateBody(nfcUpdateSchema), async (req, res) => {
    const user = await authService.updateNfcTag(req.user.id, req.body.nfcTagUid);
    res.status(200).json({ user });
  });

  return router;
}
