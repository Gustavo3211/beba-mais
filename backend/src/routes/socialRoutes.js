import { Router } from 'express';
import { z } from 'zod';

import { validateBody } from '../middlewares/validate.js';
import { isValidDateKey } from '../utils/dates.js';
import { ValidationError } from '../utils/errors.js';

function parsePositiveId(raw, label = 'ID') {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new ValidationError(`${label} inválido.`);
  }
  return num;
}

const respondSchema = z.object({
  accept: z.boolean(),
});

export function createSocialRoutes(socialService, requireUserAuth) {
  const router = Router();
  router.use(requireUserAuth);

  router.get('/users/search', async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const users = q ? await socialService.searchUsers(req.user.id, q) : [];
    res.status(200).json({ users });
  });

  router.get('/users/:userId', async (req, res) => {
    const targetId = parsePositiveId(req.params.userId, 'Usuário');
    const profile = await socialService.getUserPublicProfile(req.user.id, targetId);
    res.status(200).json({ profile });
  });

  router.get('/friends', async (req, res) => {
    const friends = await socialService.listFriends(req.user.id);
    res.status(200).json({ friends });
  });

  router.post('/friends/request/:userId', async (req, res) => {
    const targetId = parsePositiveId(req.params.userId, 'Usuário');
    const result = await socialService.sendFriendRequest(req.user.id, targetId);
    res.status(200).json(result);
  });

  router.post(
    '/friends/requests/:userId/respond',
    validateBody(respondSchema),
    async (req, res) => {
      const requesterId = parsePositiveId(req.params.userId, 'Usuário');
      const result = await socialService.respondFriendRequest(
        req.user.id,
        requesterId,
        req.body.accept
      );
      res.status(200).json(result);
    }
  );

  router.delete('/friends/:userId', async (req, res) => {
    const targetId = parsePositiveId(req.params.userId, 'Usuário');
    const result = await socialService.removeFriend(req.user.id, targetId);
    res.status(200).json(result);
  });

  router.post('/block/:userId', async (req, res) => {
    const targetId = parsePositiveId(req.params.userId, 'Usuário');
    const result = await socialService.blockUser(req.user.id, targetId);
    res.status(200).json(result);
  });

  router.get('/ranking', async (req, res) => {
    const data = await socialService.getFriendsRanking(req.user.id);
    res.status(200).json(data);
  });

  router.get('/calendar-day', async (req, res) => {
    const date = String(req.query.date ?? '').trim();
    if (!isValidDateKey(date)) {
      throw new ValidationError('Parâmetro date inválido (use YYYY-MM-DD).');
    }
    const data = await socialService.getFriendsConsumptionForDate(req.user.id, date);
    res.status(200).json(data);
  });

  router.get('/home-highlight', async (req, res) => {
    const highlight = await socialService.getHomeHighlight(req.user.id);
    res.status(200).json({ highlight });
  });

  router.get('/achievements', async (req, res) => {
    const achievements = await socialService.getAchievements(req.user.id);
    res.status(200).json({ achievements });
  });

  return router;
}
