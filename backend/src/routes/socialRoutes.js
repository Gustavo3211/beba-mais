import { Router } from 'express';

import { ValidationError } from '../utils/errors.js';

function parsePositiveId(raw, label = 'ID') {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new ValidationError(`${label} inválido.`);
  }
  return num;
}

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

  router.get('/followers', async (req, res) => {
    const followers = await socialService.listFollowers(req.user.id);
    res.status(200).json({ followers });
  });

  router.get('/following', async (req, res) => {
    const following = await socialService.listFollowing(req.user.id);
    res.status(200).json({ following });
  });

  router.post('/follow/:userId', async (req, res) => {
    const targetId = parsePositiveId(req.params.userId, 'Usuário');
    const result = await socialService.followUser(req.user.id, targetId);
    res.status(200).json(result);
  });

  router.delete('/follow/:userId', async (req, res) => {
    const targetId = parsePositiveId(req.params.userId, 'Usuário');
    const result = await socialService.unfollowUser(req.user.id, targetId);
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

  router.get('/home-highlight', async (req, res) => {
    const highlight = await socialService.getHomeHighlight(req.user.id);
    res.status(200).json({ highlight });
  });

  router.post('/tap/:userId', async (req, res) => {
    const targetId = parsePositiveId(req.params.userId, 'Usuário');
    const result = await socialService.sendTap(req.user.id, targetId);
    res.status(200).json(result);
  });

  router.post('/tap-mute/:userId', async (req, res) => {
    const targetId = parsePositiveId(req.params.userId, 'Usuário');
    const result = await socialService.muteTaps(req.user.id, targetId);
    res.status(200).json(result);
  });

  router.delete('/tap-mute/:userId', async (req, res) => {
    const targetId = parsePositiveId(req.params.userId, 'Usuário');
    const result = await socialService.unmuteTaps(req.user.id, targetId);
    res.status(200).json(result);
  });

  router.get('/achievements', async (req, res) => {
    const achievements = await socialService.getAchievements(req.user.id);
    res.status(200).json({ achievements });
  });

  return router;
}
