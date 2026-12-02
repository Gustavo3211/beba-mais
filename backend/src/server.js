import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';

import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { createDatabasePool } from './database/pool.js';

const config = loadConfig();
const db = createDatabasePool(config.db);
const { app, streamManager } = createApp({ db, config });

function startServer() {
  const hasTls = Boolean(config.sslCertPath && config.sslKeyPath);

  if (hasTls) {
    const credentials = {
      cert: fs.readFileSync(config.sslCertPath),
      key: fs.readFileSync(config.sslKeyPath),
    };
    const server = https.createServer(credentials, app);
    server.listen(config.port, config.host, () => {
      console.log(`[BEBA+ API] HTTPS ativo em https://${config.host}:${config.port}`);
    });
    return server;
  }

  const server = http.createServer(app);
  server.listen(config.port, config.host, () => {
    console.log(`[BEBA+ API] HTTP ativo em http://${config.host}:${config.port}`);
  });
  return server;
}

const server = startServer();

async function shutdown(signal) {
  console.log(`[BEBA+ API] Encerrando (${signal})...`);
  streamManager.closeAll();
  server.close(async () => {
    await db.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
