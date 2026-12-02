import { Router } from 'express';
import { z } from 'zod';

import { validateBody } from '../middlewares/validate.js';
import { ValidationError } from '../utils/errors.js';

const createGroupSchema = z.object({
  name: z.string().trim().min(2, 'Nome do grupo deve ter pelo menos 2 caracteres.').max(120),
  inviteCode: z.string().trim().min(3).max(32).optional(),
});

const joinGroupSchema = z.object({
  inviteCode: z.string().trim().min(3, 'Informe o código do convite.').max(32),
});

const inviteUserSchema = z.object({
  userId: z.number().int().positive(),
});

const respondSchema = z.object({
  accept: z.boolean(),
});

function parseId(raw, label = 'ID') {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new ValidationError(`${label} inválido.`);
  return n;
}

export function createGroupRoutes(groupService, requireUserAuth) {
  const router = Router();
  router.use(requireUserAuth);

  router.get('/', async (req, res) => {
    const groups = await groupService.listMyGroups(req.user.id);
    res.status(200).json({ groups });
  });

  router.post('/', validateBody(createGroupSchema), async (req, res) => {
    const group = await groupService.createGroup(req.user.id, req.body);
    res.status(201).json({ group });
  });

  router.post('/join', validateBody(joinGroupSchema), async (req, res) => {
    const group = await groupService.joinGroup(req.user.id, req.body.inviteCode);
    res.status(200).json({ group });
  });

  router.post('/invites/:inviteId/respond', validateBody(respondSchema), async (req, res) => {
    const inviteId = parseId(req.params.inviteId, 'Convite');
    const result = await groupService.respondGroupInvite(req.user.id, inviteId, req.body.accept);
    res.status(200).json(result);
  });

  router.get('/:id', async (req, res) => {
    const groupId = parseId(req.params.id, 'Grupo');
    const period = req.query.period === 'week' ? 'week' : 'day';
    const group = await groupService.getGroupDetail(req.user.id, groupId, period);
    res.status(200).json({ group });
  });

  router.post('/:id/invite', validateBody(inviteUserSchema), async (req, res) => {
    const groupId = parseId(req.params.id, 'Grupo');
    const result = await groupService.inviteUserToGroup(req.user.id, groupId, req.body.userId);
    res.status(200).json(result);
  });

  router.delete('/:id/leave', async (req, res) => {
    const groupId = parseId(req.params.id, 'Grupo');
    const result = await groupService.leaveGroup(req.user.id, groupId);
    res.status(200).json(result);
  });

  router.delete('/:id/members/:userId', async (req, res) => {
    const groupId = parseId(req.params.id, 'Grupo');
    const targetUserId = parseId(req.params.userId, 'Membro');
    const result = await groupService.removeMember(req.user.id, groupId, targetUserId);
    res.status(200).json(result);
  });

  router.post('/:id/regenerate-code', async (req, res) => {
    const groupId = parseId(req.params.id, 'Grupo');
    const result = await groupService.regenerateInviteCode(req.user.id, groupId);
    res.status(200).json(result);
  });

  return router;
}
