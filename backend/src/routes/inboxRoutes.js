import { Router } from 'express';

export function createInboxRoutes(inboxService, requireUserAuth) {
  const router = Router();
  router.use(requireUserAuth);

  router.get('/inbox', async (req, res) => {
    const inbox = await inboxService.getInbox(req.user.id);
    res.status(200).json(inbox);
  });

  router.post('/inbox/read', async (req, res) => {
    const result = await inboxService.markAlertsRead(req.user.id);
    res.status(200).json(result);
  });

  return router;
}
