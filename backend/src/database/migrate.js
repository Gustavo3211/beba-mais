import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';

import { loadConfig } from '../config/env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../../database/migrations');

// Erros seguros de ignorar ao re-aplicar ALTER em bancos já inicializados via schema.sql
const IDEMPOTENT_MYSQL_ERRNOS = new Set([1060, 1061, 1826]);

function splitStatements(sql) {
  return sql
    .split(/;\s*(?:\r?\n|$)/)
    .map((stmt) =>
      stmt
        .split('\n')
        .filter((line) => !line.trim().startsWith('--'))
        .join('\n')
        .trim()
    )
    .filter(Boolean);
}

export async function runMigrations(config = loadConfig()) {
  const connection = await mysql.createConnection({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    // Mesmo motivo do pool: primeiro login apos restart do MySQL (cache vazio).
    allowPublicKeyRetrieval: true,
    multipleStatements: true,
  });

  try {
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${config.db.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
    await connection.query(`USE \`${config.db.database}\``);
    await connection.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(120) NOT NULL,
        applied_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (version)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    const [appliedRows] = await connection.query('SELECT version FROM schema_migrations');
    const applied = new Set(appliedRows.map((row) => row.version));

    const entries = await fs.readdir(MIGRATIONS_DIR);
    const files = entries.filter((f) => f.endsWith('.sql')).sort();

    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = await fs.readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
      const statements = splitStatements(sql);
      for (const stmt of statements) {
        try {
          await connection.query(stmt);
        } catch (err) {
          if (!IDEMPOTENT_MYSQL_ERRNOS.has(err?.errno)) {
            throw err;
          }
        }
      }
      await connection.query('INSERT INTO schema_migrations (version) VALUES (?)', [file]);
      console.log(`[db:migrate] Migration aplicada: ${file}`);
    }

    console.log('[db:migrate] Schema MySQL atualizado com sucesso.');
  } finally {
    await connection.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runMigrations().catch((err) => {
    console.error('[db:migrate] Erro ao aplicar migrations:', err.message);
    process.exit(1);
  });
}
