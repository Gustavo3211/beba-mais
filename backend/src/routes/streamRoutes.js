import { Router } from 'express';

/**
 * Canal Server-Sent Events (SSE) em tempo real para o app móvel (RNF02 < 5s).
 */
export function createStreamRoutes(streamManager, requireUserAuth) {
  const router = Router();

  router.get('/', requireUserAuth, (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    res.write(`event: connected\ndata: ${JSON.stringify({ userId: req.user.id, timestamp: new Date().toISOString() })}\n\n`);

    const removeClient = streamManager.addClient(req.user.id, res);
    const keepAlive = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 25_000);
    keepAlive.unref?.();

    req.on('close', () => {
      clearInterval(keepAlive);
      removeClient();
    });
  });

  return router;
}
