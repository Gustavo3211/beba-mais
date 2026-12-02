import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';

import { loadConfig } from '../config/env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = path.resolve(__dirname, '../../database/schema.sql');

export async function runMigrations(config = loadConfig()) {
  const sql = await fs.readFile(SCHEMA_PATH, 'utf8');
  const connection = await mysql.createConnection({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    multipleStatements: true,
  });

  try {
    await connection.query(sql);
    console.log('[db:migrate] Schema MySQL aplicado com sucesso.');
  } finally {
    await connection.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runMigrations().catch((err) => {
    console.error('[db:migrate] Erro ao aplicar schema:', err.message);
    process.exit(1);
  });
}
