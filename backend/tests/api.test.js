import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';

import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { hashDeviceKey } from '../src/utils/crypto.js';
import { dateKeyInTimezone, normalizeSqlDate } from '../src/utils/dates.js';

/**
 * Simulador em memória das tabelas MySQL para testar toda a camada HTTP,
 * autenticação, regras de negócio, SSE e transações sem depender de daemon externo.
 */
function createInMemoryDb() {
  let userSeq = 1;
  let recordSeq = 1;
  let deviceLinkSeq = 1;
  let bottleSeq = 1;

  const state = {
    users: [],
    passwordResets: [],
    blocks: [],
    bottles: [],
    userReminders: new Map(),
    pushTokens: [],
    weeklyPushLogs: new Set(),
    fountains: [
      {
        id: 1,
        code: 'BEBA-B700',
        name: 'Bebedouro Inteligente Central',
        location: 'UNIFACISA - Bloco Principal',
        api_key_hash: hashDeviceKey('dev-fountain-secret-b700'),
        is_active: 1,
        last_heartbeat_at: null,
      },
    ],
    userDevices: [],
    waterRecords: [],
    dailySummaries: new Map(), // `${userId}:${date}` -> { user_id, consumed_date, total_ml, records_count }
  };

  async function query(sql, params = []) {
    const normalized = sql.replace(/\s+/g, ' ').trim();

    if (normalized === 'SELECT 1 AS ok') return [{ ok: 1 }];

    // USERS
    if (normalized.startsWith('SELECT id FROM users WHERE email = ?')) {
      return state.users.filter((u) => u.email === params[0]).map((u) => ({ id: u.id }));
    }
    if (normalized.startsWith('SELECT id FROM users WHERE friend_code = ?')) {
      return state.users.filter((u) => u.friend_code === params[0]).map((u) => ({ id: u.id }));
    }
    if (normalized.startsWith('SELECT id FROM users WHERE nfc_tag_uid = ? AND id <> ?')) {
      return state.users.filter((u) => u.nfc_tag_uid === params[0] && u.id !== Number(params[1])).map((u) => ({ id: u.id }));
    }
    if (normalized.startsWith('SELECT id FROM users WHERE nfc_tag_uid = ?')) {
      return state.users.filter((u) => u.nfc_tag_uid === params[0]).map((u) => ({ id: u.id }));
    }
    if (normalized.startsWith('INSERT INTO users')) {
      const id = userSeq++;
      const row = {
        id,
        name: params[0],
        email: params[1],
        password_hash: params[2],
        nfc_tag_uid: params[3],
        friend_code: params[4],
        daily_goal_ml: params[5],
        default_cup_ml: params[6],
        timezone: params[7],
        privacy_hide_from_rankings: 0,
        privacy_followers_only: 0,
        last_seen_at: new Date(),
      };
      state.users.push(row);
      return { insertId: id };
    }
    if (normalized.startsWith('SELECT id, email, name FROM users WHERE email = ?')) {
      return state.users.filter((u) => u.email === params[0]);
    }
    if (normalized.startsWith('SELECT * FROM users WHERE id = ?')) {
      return state.users.filter((u) => u.id === Number(params[0]));
    }
    if (normalized.startsWith('SELECT * FROM users WHERE email = ?')) {
      return state.users.filter((u) => u.email === params[0]);
    }
    if (normalized.startsWith('SELECT id, name, daily_goal_ml, default_cup_ml, timezone, last_seen_at FROM users WHERE id = ?')) {
      return state.users.filter((u) => u.id === Number(params[0]));
    }
    if (normalized.startsWith('SELECT id, name, daily_goal_ml, default_cup_ml, timezone, last_seen_at FROM users WHERE nfc_tag_uid = ?')) {
      return state.users.filter((u) => u.nfc_tag_uid === params[0]);
    }
    if (normalized.startsWith('SELECT id, name, daily_goal_ml, default_cup_ml, timezone FROM users WHERE nfc_tag_uid = ?')) {
      return state.users.filter((u) => u.nfc_tag_uid === params[0]);
    }
    if (normalized.startsWith('UPDATE users SET last_seen_at = NOW(3) WHERE id = ?')) {
      const u = state.users.find((item) => item.id === Number(params[0]));
      if (u) u.last_seen_at = new Date();
      return { affectedRows: u ? 1 : 0 };
    }
    if (normalized.startsWith('UPDATE users SET friend_code = ? WHERE id = ?')) {
      const u = state.users.find((item) => item.id === Number(params[1]));
      if (u) u.friend_code = params[0];
      return { affectedRows: u ? 1 : 0 };
    }
    if (normalized.startsWith('UPDATE users SET name = ?, privacy_hide_from_rankings = ?, privacy_followers_only = ? WHERE id = ?')) {
      const u = state.users.find((item) => item.id === Number(params[3]));
      if (u) {
        u.name = params[0];
        u.privacy_hide_from_rankings = params[1];
        u.privacy_followers_only = params[2];
      }
      return { affectedRows: u ? 1 : 0 };
    }
    if (normalized.startsWith('UPDATE users SET password_hash = ? WHERE id = ?')) {
      const u = state.users.find((item) => item.id === Number(params[1]));
      if (u) u.password_hash = params[0];
      return { affectedRows: u ? 1 : 0 };
    }
    if (normalized.startsWith('DELETE FROM users WHERE id = ?')) {
      const uid = Number(params[0]);
      const before = state.users.length;
      state.users = state.users.filter((u) => u.id !== uid);
      state.waterRecords = state.waterRecords.filter((r) => r.user_id !== uid);
      for (const key of [...state.dailySummaries.keys()]) {
        if (key.startsWith(`${uid}:`)) state.dailySummaries.delete(key);
      }
      state.passwordResets = state.passwordResets.filter((p) => p.user_id !== uid);
      state.blocks = state.blocks.filter((b) => b.blocker_id !== uid && b.blocked_id !== uid);
      return { affectedRows: before - state.users.length };
    }
    if (normalized.startsWith('UPDATE users SET nfc_tag_uid = ? WHERE id = ?')) {
      const u = state.users.find((item) => item.id === Number(params[1]));
      if (u) u.nfc_tag_uid = params[0];
      return { affectedRows: u ? 1 : 0 };
    }
    if (normalized.startsWith('UPDATE users SET daily_goal_ml = ?, default_cup_ml = ? WHERE id = ?')) {
      const u = state.users.find((item) => item.id === Number(params[2]));
      if (u) {
        u.daily_goal_ml = params[0];
        u.default_cup_ml = params[1];
      }
      return { affectedRows: u ? 1 : 0 };
    }

    // PASSWORD RESETS & BLOCKS
    if (normalized.startsWith('UPDATE password_resets SET used_at = NOW(3) WHERE user_id = ?')) {
      state.passwordResets.forEach((r) => {
        if (r.user_id === Number(params[0]) && !r.used_at) r.used_at = new Date();
      });
      return { affectedRows: 1 };
    }
    if (normalized.startsWith('INSERT INTO password_resets')) {
      state.passwordResets.push({
        id: state.passwordResets.length + 1,
        user_id: Number(params[0]),
        token_hash: params[1],
        expires_at: params[2],
        used_at: null,
      });
      return { insertId: state.passwordResets.length };
    }
    if (normalized.startsWith('SELECT id, user_id, expires_at, used_at FROM password_resets WHERE token_hash = ?')) {
      return state.passwordResets.filter((r) => r.token_hash === params[0]);
    }
    if (normalized.startsWith('UPDATE password_resets SET used_at = NOW(3) WHERE id = ?')) {
      const r = state.passwordResets.find((item) => item.id === Number(params[0]));
      if (r) r.used_at = new Date();
      return { affectedRows: r ? 1 : 0 };
    }
    if (normalized.includes('FROM blocks b INNER JOIN users u')) {
      return state.blocks
        .filter((b) => b.blocker_id === Number(params[0]))
        .map((b) => {
          const u = state.users.find((item) => item.id === b.blocked_id);
          return { id: u.id, name: u.name, friend_code: u.friend_code, created_at: b.created_at };
        });
    }
    if (normalized.startsWith('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?')) {
      const before = state.blocks.length;
      state.blocks = state.blocks.filter(
        (b) => !(b.blocker_id === Number(params[0]) && b.blocked_id === Number(params[1]))
      );
      return { affectedRows: before - state.blocks.length };
    }

    // BOTTLES
    if (normalized.startsWith('SELECT * FROM bottles WHERE user_id = ? AND active = 1')) {
      return state.bottles.filter((b) => b.user_id === Number(params[0]) && b.active === 1);
    }
    if (normalized.startsWith('SELECT id, user_id, active FROM bottles WHERE tag_uid = ?')) {
      return state.bottles.filter((b) => b.tag_uid === params[0]);
    }
    if (normalized.startsWith('SELECT id, user_id FROM bottles WHERE tag_uid = ?')) {
      return state.bottles.filter((b) => b.tag_uid === params[0]);
    }
    if (normalized.startsWith('INSERT INTO bottles (user_id, tag_uid, name, capacity_ml, active)')) {
      const id = bottleSeq++;
      const row = {
        id,
        user_id: Number(params[0]),
        tag_uid: params[1],
        name: params[2],
        capacity_ml: Number(params[3] ?? 500),
        active: 1,
        created_at: new Date(),
      };
      state.bottles.push(row);
      return { insertId: id };
    }
    if (normalized.startsWith('SELECT * FROM bottles WHERE id = ? AND user_id = ?')) {
      return state.bottles.filter((b) => b.id === Number(params[0]) && b.user_id === Number(params[1]));
    }
    if (normalized.startsWith('SELECT * FROM bottles WHERE id = ?')) {
      return state.bottles.filter((b) => b.id === Number(params[0]));
    }
    if (normalized.startsWith('SELECT id, user_id, name, tag_uid FROM bottles WHERE tag_uid = ? AND active = 1')) {
      return state.bottles.filter((b) => b.tag_uid === params[0] && b.active === 1);
    }
    if (normalized.startsWith('SELECT * FROM bottles WHERE tag_uid = ? AND active = 1')) {
      return state.bottles.filter((b) => b.tag_uid === params[0] && b.active === 1);
    }
    if (normalized.startsWith('SELECT name FROM bottles WHERE id = ?')) {
      return state.bottles.filter((b) => b.id === Number(params[0])).map((b) => ({ name: b.name }));
    }
    if (normalized.startsWith('UPDATE bottles SET name = ?, capacity_ml = ?, active = ? WHERE id = ? AND user_id = ?')) {
      const b = state.bottles.find((item) => item.id === Number(params[3]) && item.user_id === Number(params[4]));
      if (b) {
        b.name = params[0];
        b.capacity_ml = Number(params[1]);
        b.active = Number(params[2]);
      }
      return { affectedRows: b ? 1 : 0 };
    }
    if (normalized.startsWith('UPDATE bottles SET active = 1 WHERE id = ?')) {
      const b = state.bottles.find((item) => item.id === Number(params[0]));
      if (b) b.active = 1;
      return { affectedRows: b ? 1 : 0 };
    }
    if (normalized.startsWith('DELETE FROM bottles WHERE id = ? AND user_id = ?')) {
      const before = state.bottles.length;
      state.bottles = state.bottles.filter((b) => !(b.id === Number(params[0]) && b.user_id === Number(params[1])));
      return { affectedRows: before - state.bottles.length };
    }

    // REMINDERS & PUSH TOKENS
    if (normalized.startsWith('SELECT config_json, client_updated_at FROM user_reminders WHERE user_id = ?')) {
      const row = state.userReminders.get(Number(params[0]));
      return row ? [row] : [];
    }
    if (normalized.startsWith('SELECT config_json FROM user_reminders WHERE user_id = ?')) {
      const row = state.userReminders.get(Number(params[0]));
      return row ? [{ config_json: row.config_json }] : [];
    }
    if (normalized.startsWith('INSERT INTO user_reminders')) {
      state.userReminders.set(Number(params[0]), {
        user_id: Number(params[0]),
        config_json: params[1],
        client_updated_at: params[2],
      });
      return { affectedRows: 1 };
    }
    if (normalized.startsWith('INSERT INTO push_tokens')) {
      const existing = state.pushTokens.find((p) => p.expo_push_token === params[1]);
      if (existing) {
        existing.user_id = Number(params[0]);
        existing.platform = params[2];
      } else {
        state.pushTokens.push({ user_id: Number(params[0]), expo_push_token: params[1], platform: params[2] });
      }
      return { affectedRows: 1 };
    }
    if (normalized.startsWith('DELETE FROM push_tokens WHERE user_id = ? AND expo_push_token = ?')) {
      state.pushTokens = state.pushTokens.filter(
        (p) => !(p.user_id === Number(params[0]) && p.expo_push_token === params[1])
      );
      return { affectedRows: 1 };
    }
    if (normalized.startsWith('SELECT expo_push_token FROM push_tokens WHERE user_id = ?')) {
      return state.pushTokens.filter((p) => p.user_id === Number(params[0]));
    }

    // FOUNTAINS & DEVICES
    if (normalized.startsWith('SELECT id FROM fountains WHERE api_key_hash = ?')) {
      return state.fountains.filter((f) => f.api_key_hash === params[0] && f.is_active === 1);
    }
    if (normalized.startsWith('SELECT id, code, name, location, api_key_hash, is_active FROM fountains WHERE code = ?')) {
      return state.fountains.filter((f) => f.code === params[0]);
    }
    if (normalized.startsWith('SELECT id, code, name, location, is_active FROM fountains WHERE code = ?')) {
      return state.fountains.filter((f) => f.code === params[0]);
    }
    if (normalized.startsWith('UPDATE fountains SET last_heartbeat_at =')) {
      const id = params.length === 2 ? Number(params[1]) : Number(params[0]);
      const f = state.fountains.find((item) => item.id === id);
      if (f) f.last_heartbeat_at = params.length === 2 ? params[0] : new Date();
      return { affectedRows: f ? 1 : 0 };
    }
    if (normalized.startsWith('INSERT INTO user_devices')) {
      const exists = state.userDevices.find(
        (d) => d.user_id === Number(params[0]) && d.fountain_id === Number(params[1])
      );
      if (!exists) {
        state.userDevices.push({
          id: deviceLinkSeq++,
          user_id: Number(params[0]),
          fountain_id: Number(params[1]),
          paired_at: new Date(),
        });
      }
      return { affectedRows: 1 };
    }
    if (normalized.includes('FROM user_devices ud INNER JOIN fountains f') && normalized.includes('ud.fountain_id = ?')) {
      const link = state.userDevices.find(
        (d) => d.user_id === Number(params[0]) && d.fountain_id === Number(params[1])
      );
      if (!link) return [];
      const f = state.fountains.find((item) => item.id === link.fountain_id);
      return [{ code: f.code, name: f.name, location: f.location, paired_at: link.paired_at }];
    }
    if (normalized.includes('FROM user_devices ud INNER JOIN fountains f') && normalized.includes('WHERE ud.user_id = ?')) {
      return state.userDevices
        .filter((d) => d.user_id === Number(params[0]))
        .map((d) => {
          const f = state.fountains.find((item) => item.id === d.fountain_id);
          return {
            code: f.code,
            name: f.name,
            location: f.location,
            is_active: f.is_active,
            last_heartbeat_at: f.last_heartbeat_at,
            paired_at: d.paired_at,
          };
        });
    }
    if (normalized.startsWith('DELETE ud FROM user_devices ud')) {
      const fountain = state.fountains.find((f) => f.code === params[1]);
      if (!fountain) return { affectedRows: 0 };
      const before = state.userDevices.length;
      state.userDevices = state.userDevices.filter(
        (d) => !(d.user_id === Number(params[0]) && d.fountain_id === fountain.id)
      );
      return { affectedRows: before - state.userDevices.length };
    }

    // WATER RECORDS
    if (normalized.includes('FROM water_records wr') && normalized.includes('WHERE wr.idempotency_key = ?')) {
      return state.waterRecords
        .filter((r) => r.idempotency_key === params[0])
        .map((r) => ({
          ...r,
          fountain_code: state.fountains.find((f) => f.id === r.fountain_id)?.code ?? null,
          bottle_name: state.bottles.find((b) => b.id === r.bottle_id)?.name ?? null,
        }));
    }
    if (normalized.startsWith('INSERT INTO water_records')) {
      const id = recordSeq++;
      const row = {
        id,
        external_id: params[0],
        user_id: Number(params[1]),
        fountain_id: params[2] ? Number(params[2]) : null,
        bottle_id: params[3] ? Number(params[3]) : null,
        dispenser_id: params[4] ?? null,
        amount_ml: Number(params[5]),
        source: params[6],
        nfc_tag_uid: params[7],
        idempotency_key: params[8],
        consumed_date: params[9],
        recorded_at: params[10],
      };
      state.waterRecords.push(row);
      return { insertId: id };
    }
    if (normalized.startsWith('SELECT wr.*, f.code AS fountain_code') && !normalized.includes('WHERE wr.user_id = ? AND wr.external_id = ?')) {
      let rows = state.waterRecords.filter((r) => r.user_id === Number(params[0]));
      if (normalized.includes('AND wr.consumed_date = ?')) {
        rows = rows.filter((r) => r.consumed_date === params[1]);
      } else if (normalized.includes('BETWEEN ? AND ?')) {
        rows = rows.filter((r) => r.consumed_date >= params[1] && r.consumed_date <= params[2]);
      }
      return rows
        .slice()
        .sort((a, b) => new Date(b.recorded_at) - new Date(a.recorded_at))
        .map((r) => ({
          ...r,
          fountain_code: state.fountains.find((f) => f.id === r.fountain_id)?.code ?? null,
          bottle_name: state.bottles.find((b) => b.id === r.bottle_id)?.name ?? null,
        }));
    }
    if (normalized.startsWith('SELECT external_id FROM water_records WHERE user_id = ? AND consumed_date = ?')) {
      return state.waterRecords
        .filter((r) => r.user_id === Number(params[0]) && r.consumed_date === params[1])
        .sort((a, b) => new Date(b.recorded_at) - new Date(a.recorded_at) || b.id - a.id)
        .slice(0, 1)
        .map((r) => ({ external_id: r.external_id }));
    }
    if (normalized.includes('FROM water_records wr') && normalized.includes('WHERE wr.user_id = ? AND wr.external_id = ?')) {
      return state.waterRecords
        .filter((r) => r.user_id === Number(params[0]) && r.external_id === params[1])
        .map((r) => ({
          ...r,
          fountain_code: state.fountains.find((f) => f.id === r.fountain_id)?.code ?? null,
        }));
    }
    if (normalized.startsWith('UPDATE water_records SET amount_ml = ? WHERE id = ?')) {
      const r = state.waterRecords.find((item) => item.id === Number(params[1]));
      if (r) r.amount_ml = Number(params[0]);
      return { affectedRows: r ? 1 : 0 };
    }
    if (normalized.startsWith('UPDATE daily_summaries SET total_ml = GREATEST(0, CAST(total_ml AS SIGNED) + ?)')) {
      const delta = Number(params[0]);
      const userId = Number(params[1]);
      const date = normalizeSqlDate(params[2]);
      const key = `${userId}:${date}`;
      const existing = state.dailySummaries.get(key);
      if (existing) existing.total_ml = Math.max(0, existing.total_ml + delta);
      return { affectedRows: existing ? 1 : 0 };
    }
    if (normalized.startsWith('SELECT id, external_id, amount_ml, consumed_date FROM water_records WHERE user_id = ? AND external_id = ?')) {
      return state.waterRecords.filter(
        (r) => r.user_id === Number(params[0]) && r.external_id === params[1]
      );
    }
    if (normalized.startsWith('DELETE FROM water_records WHERE id = ?')) {
      const before = state.waterRecords.length;
      state.waterRecords = state.waterRecords.filter((r) => r.id !== Number(params[0]));
      return { affectedRows: before - state.waterRecords.length };
    }

    // DAILY SUMMARIES
    if (normalized.startsWith('INSERT INTO daily_summaries')) {
      const userId = Number(params[0]);
      const date = normalizeSqlDate(params[1]);
      const amount = Number(params[2]);
      const key = `${userId}:${date}`;
      const existing = state.dailySummaries.get(key) ?? {
        user_id: userId,
        consumed_date: date,
        total_ml: 0,
        records_count: 0,
      };
      existing.total_ml += amount;
      existing.records_count += 1;
      state.dailySummaries.set(key, existing);
      return { affectedRows: 1 };
    }
    if (normalized.startsWith('UPDATE daily_summaries SET total_ml = GREATEST')) {
      const amount = Number(params[0]);
      const userId = Number(params[1]);
      const date = normalizeSqlDate(params[2]);
      const key = `${userId}:${date}`;
      const existing = state.dailySummaries.get(key);
      if (existing) {
        existing.total_ml = Math.max(0, existing.total_ml - amount);
        existing.records_count = Math.max(0, existing.records_count - 1);
      }
      return { affectedRows: existing ? 1 : 0 };
    }
    if (normalized.startsWith('DELETE FROM daily_summaries WHERE user_id = ? AND consumed_date = ? AND records_count = 0')) {
      const key = `${Number(params[0])}:${normalizeSqlDate(params[1])}`;
      const existing = state.dailySummaries.get(key);
      if (existing && existing.records_count === 0) state.dailySummaries.delete(key);
      return { affectedRows: 1 };
    }
    if (normalized.startsWith('SELECT consumed_date, total_ml FROM daily_summaries WHERE user_id = ?')) {
      return [...state.dailySummaries.values()]
        .filter((s) => s.user_id === Number(params[0]))
        .sort((a, b) => a.consumed_date.localeCompare(b.consumed_date));
    }
    if (normalized.startsWith('SELECT consumed_date, total_ml, records_count FROM daily_summaries WHERE user_id = ?')) {
      return [...state.dailySummaries.values()].filter(
        (s) =>
          s.user_id === Number(params[0]) &&
          s.consumed_date >= params[1] &&
          s.consumed_date <= params[2]
      );
    }

    throw new Error(`Unhandled SQL in test mock: ${normalized}`);
  }

  return {
    state,
    query,
    async withTransaction(work) {
      return work({ query });
    },
    async ping() {
      return true;
    },
    async close() {},
  };
}

async function startTestServer(configOverrides = {}) {
  const db = createInMemoryDb();
  const config = loadConfig({
    JWT_SECRET: 'test-jwt-secret-key-with-at-least-32-chars',
    IOT_RATE_LIMIT_MAX_REQUESTS: '1000',
    RATE_LIMIT_MAX_REQUESTS: '1000',
    ...configOverrides,
  });
  const { app, streamManager } = createApp({ db, config });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    db,
    baseUrl,
    async stop() {
      streamManager.closeAll();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

test('Fluxo completo BEBA+ Fase 2: Auth, Pareamento NFC, IoT ESP32, SSE, Calendário, Streak e Desfazer', async () => {
  const srv = await startTestServer();
  try {
    // 1. Healthcheck
    const healthRes = await fetch(`${srv.baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.database, 'connected');

    // 2. Cadastro de usuário com tag NFC
    const regRes = await fetch(`${srv.baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Gustavo Pires',
        email: 'gustavo@bebamais.app',
        password: 'password123',
        nfcTagUid: 'NFC-TAG-999',
        dailyGoalMl: 1000,
        defaultCupMl: 250,
      }),
    });
    assert.equal(regRes.status, 201);
    const { token, user } = await regRes.json();
    assert.ok(token);
    assert.equal(user.nfcTagUid, 'NFC-TAG-999');

    // 3. Pareamento com bebedouro BEBA-B700
    const pairRes = await fetch(`${srv.baseUrl}/api/v1/devices/pair`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ code: 'BEBA-B700' }),
    });
    assert.equal(pairRes.status, 201);
    const paired = await pairRes.json();
    assert.equal(paired.device.code, 'BEBA-B700');

    // 4. Conectar canal SSE (RNF02 < 5s) antes do hardware dispensar água
    const sseController = new AbortController();
    const sseRes = await fetch(`${srv.baseUrl}/api/v1/stream?token=${encodeURIComponent(token)}`, {
      signal: sseController.signal,
    });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body.getReader();
    const decoder = new TextDecoder();

    // Lê evento inicial "connected"
    const initialChunk = await reader.read();
    assert.match(decoder.decode(initialChunk.value), /event: connected/);

    // 5. ESP32 identifica tag NFC e envia 600ml (RF01 + RF02)
    const idCheck = await fetch(`${srv.baseUrl}/api/v1/iot/identify/NFC-TAG-999`, {
      headers: {
        'X-Device-Code': 'BEBA-B700',
        'X-Device-Key': 'dev-fountain-secret-b700',
      },
    });
    assert.equal(idCheck.status, 200);

    const startedAt = Date.now();
    const dispenseRes = await fetch(`${srv.baseUrl}/api/v1/iot/dispense`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Code': 'BEBA-B700',
        'X-Device-Key': 'dev-fountain-secret-b700',
      },
      body: JSON.stringify({
        nfcTagUid: 'NFC-TAG-999',
        amountMl: 600,
        idempotencyKey: 'pkt-b700-001',
      }),
    });
    assert.equal(dispenseRes.status, 201);
    const dispenseBody = await dispenseRes.json();
    assert.equal(dispenseBody.progress.consumedMl, 600);
    assert.equal(dispenseBody.progress.goalMet, false);

    // Verifica que o SSE entregou em tempo real (< 5s, RNF02)
    const sseEventChunk = await reader.read();
    const elapsedMs = Date.now() - startedAt;
    const sseText = decoder.decode(sseEventChunk.value);
    assert.match(sseText, /event: water\.recorded/);
    assert.match(sseText, /"amount":600/);
    assert.ok(elapsedMs < 5000, `Latência SSE excedeu 5s: ${elapsedMs}ms`);
    sseController.abort();

    // 6. Retentativa do ESP32 com mesma idempotencyKey não duplica registro (RNF03)
    const retryRes = await fetch(`${srv.baseUrl}/api/v1/iot/dispense`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Code': 'BEBA-B700',
        'X-Device-Key': 'dev-fountain-secret-b700',
      },
      body: JSON.stringify({
        nfcTagUid: 'NFC-TAG-999',
        amountMl: 600,
        idempotencyKey: 'pkt-b700-001',
      }),
    });
    assert.equal(retryRes.status, 200);
    const retryBody = await retryRes.json();
    assert.equal(retryBody.deduplicated, true);
    assert.equal(retryBody.progress.consumedMl, 600);

    // 7. Ingestão em lote (RNF03) completa a meta diária de 1000ml
    const batchRes = await fetch(`${srv.baseUrl}/api/v1/iot/dispense/batch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Code': 'BEBA-B700',
        'X-Device-Key': 'dev-fountain-secret-b700',
      },
      body: JSON.stringify({
        events: [
          { nfcTagUid: 'NFC-TAG-999', amountMl: 600, idempotencyKey: 'pkt-b700-001' }, // duplicado
          { nfcTagUid: 'NFC-TAG-999', amountMl: 450, idempotencyKey: 'pkt-b700-002' }, // novo
        ],
      }),
    });
    assert.equal(batchRes.status, 201);
    const batchBody = await batchRes.json();
    assert.equal(batchBody.insertedCount, 1);
    assert.equal(batchBody.deduplicatedCount, 1);

    // 8. Dashboard (RF03 + RF05)
    const dashRes = await fetch(`${srv.baseUrl}/api/v1/water/dashboard`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(dashRes.status, 200);
    const dash = await dashRes.json();
    assert.equal(dash.today.consumedMl, 1050);
    assert.equal(dash.today.goalMet, true);
    assert.equal(dash.streak.current, 1);
    assert.equal(dash.devices.length, 1);

    // 9. Calendário (RF04)
    const today = dateKeyInTimezone(new Date(), 'America/Sao_Paulo');
    const [yearStr, monthStr] = today.split('-');
    const calRes = await fetch(
      `${srv.baseUrl}/api/v1/water/calendar?year=${Number(yearStr)}&month=${Number(monthStr)}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    assert.equal(calRes.status, 200);
    const cal = await calRes.json();
    const todayEntry = cal.days.find((d) => d.date === today);
    assert.equal(todayEntry.totalMl, 1050);
    assert.equal(todayEntry.goalMet, true);

    // 10. Desfazer último registro reduz o consumo abaixo da meta e recalcula streak
    const undoRes = await fetch(`${srv.baseUrl}/api/v1/water/records/last`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(undoRes.status, 200);
    const undoBody = await undoRes.json();
    assert.equal(undoBody.progress.consumedMl, 600);
    assert.equal(undoBody.progress.goalMet, false);
    assert.equal(undoBody.progress.currentStreak, 0);
  } finally {
    await srv.stop();
  }
});

test('Segurança RNF01: rejeita dispositivo inválido e exige HTTPS quando ENFORCE_HTTPS=true', async () => {
  const srv = await startTestServer({ ENFORCE_HTTPS: 'true', TRUST_PROXY: 'true' });
  try {
    // HTTP puro deve retornar 426 HTTPS_REQUIRED
    const insecureRes = await fetch(`${srv.baseUrl}/health`);
    assert.equal(insecureRes.status, 426);

    // Com X-Forwarded-Proto: https é aceito
    const secureHealth = await fetch(`${srv.baseUrl}/health`, {
      headers: { 'X-Forwarded-Proto': 'https' },
    });
    assert.equal(secureHealth.status, 200);

    // Dispositivo com chave incorreta é rejeitado (401)
    const badDevice = await fetch(`${srv.baseUrl}/api/v1/iot/dispense`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-Proto': 'https',
        'X-Device-Code': 'BEBA-B700',
        'X-Device-Key': 'chave-errada',
      },
      body: JSON.stringify({ nfcTagUid: 'NFC-TAG-999', amountMl: 250 }),
    });
    assert.equal(badDevice.status, 401);
  } finally {
    await srv.stop();
  }
});

test('Auth avançado: edição de perfil/privacidade, troca e reset de senha, sync idempotente e exclusão de conta', async () => {
  const srv = await startTestServer();
  try {
    const reg = await fetch(`${srv.baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Ana Lima',
        email: 'ana@bebamais.app',
        password: 'password123',
      }),
    });
    assert.equal(reg.status, 201);
    const { token, user } = await reg.json();
    assert.equal(user.friendCode.length, 6);

    // Sync offline sem duplicação
    const syncBody = {
      records: [
        { idempotencyKey: 'r-local-1', amountMl: 300, source: 'manual' },
        { idempotencyKey: 'r-local-2', amountMl: 400, source: 'manual' },
      ],
    };
    const sync1 = await fetch(`${srv.baseUrl}/api/v1/water/records/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(syncBody),
    });
    assert.equal(sync1.status, 200);
    assert.equal((await sync1.json()).insertedCount, 2);

    const sync2 = await fetch(`${srv.baseUrl}/api/v1/water/records/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(syncBody),
    });
    const sync2Data = await sync2.json();
    assert.equal(sync2Data.insertedCount, 0);
    assert.equal(sync2Data.deduplicatedCount, 2);

    // Editar registro
    const editRes = await fetch(`${srv.baseUrl}/api/v1/water/records/r-local-1`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ amountMl: 500 }),
    });
    assert.equal(editRes.status, 200);
    assert.equal((await editRes.json()).progress.consumedMl, 900);

    // Editar nome e privacidade
    const patchMe = await fetch(`${srv.baseUrl}/api/v1/auth/me`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name: 'Ana Silva',
        privacy: { hideFromRankings: true, followersOnly: true },
      }),
    });
    assert.equal(patchMe.status, 200);
    const updatedUser = (await patchMe.json()).user;
    assert.equal(updatedUser.name, 'Ana Silva');
    assert.equal(updatedUser.privacy.hideFromRankings, true);

    // Trocar senha
    const passRes = await fetch(`${srv.baseUrl}/api/v1/auth/me/password`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ currentPassword: 'password123', newPassword: 'newpassword123' }),
    });
    assert.equal(passRes.status, 200);

    // Excluir conta com senha errada falha, com senha certa apaga
    const delWrong = await fetch(`${srv.baseUrl}/api/v1/auth/me`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ password: 'wrong' }),
    });
    assert.equal(delWrong.status, 401);

    const delOk = await fetch(`${srv.baseUrl}/api/v1/auth/me`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ password: 'newpassword123' }),
    });
    assert.equal(delOk.status, 200);
    assert.equal(srv.db.state.users.length, 0);
  } finally {
    await srv.stop();
  }
});

test('Garrafas NFC + /api/v1/dispensers/fill + compatibilidade PATCH /me/nfc', async () => {
  const srv = await startTestServer();
  try {
    const reg = await fetch(`${srv.baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Lucas',
        email: 'lucas@bebamais.app',
        password: 'password123',
      }),
    });
    const { token } = await reg.json();

    // PATCH /me/nfc cria garrafa automaticamente para compatibilidade
    const legacyNfc = await fetch(`${srv.baseUrl}/api/v1/auth/me/nfc`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ nfcTagUid: 'NFC-LEGACY-1' }),
    });
    assert.equal(legacyNfc.status, 200);

    // Criar garrafa explícita
    const createBottle = await fetch(`${srv.baseUrl}/api/v1/bottles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ tagUid: 'NFC-GARRAFA-01', name: 'Térmica Azul', capacityMl: 750 }),
    });
    assert.equal(createBottle.status, 201);
    const { bottle } = await createBottle.json();
    assert.equal(bottle.name, 'Térmica Azul');

    const listBottles = await fetch(`${srv.baseUrl}/api/v1/bottles`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal((await listBottles.json()).bottles.length, 2);

    // Tag desconhecida -> 404
    const unknownRes = await fetch(`${srv.baseUrl}/api/v1/dispensers/fill`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-device-key': 'dev-fountain-secret-b700' },
      body: JSON.stringify({ dispenserId: 'BEBA-B700', tagUid: 'NAO-EXISTE', ml: 300 }),
    });
    assert.equal(unknownRes.status, 404);

    // ml fora de 1..2000 -> 400
    const badMl = await fetch(`${srv.baseUrl}/api/v1/dispensers/fill`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-device-key': 'dev-fountain-secret-b700' },
      body: JSON.stringify({ dispenserId: 'BEBA-B700', tagUid: 'NFC-GARRAFA-01', ml: 2500 }),
    });
    assert.equal(badMl.status, 400);

    // Dispenser fill válido + idempotência por eventId
    const fill1 = await fetch(`${srv.baseUrl}/api/v1/dispensers/fill`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-device-key': 'dev-fountain-secret-b700' },
      body: JSON.stringify({
        dispenserId: 'BEBA-B700',
        tagUid: 'NFC-GARRAFA-01',
        ml: 480,
        eventId: 'evt-fill-01',
      }),
    });
    assert.equal(fill1.status, 201);
    const fill1Body = await fill1.json();
    assert.equal(fill1Body.record.source, 'dispenser');
    assert.equal(fill1Body.record.bottleName, 'Térmica Azul');

    const fill2 = await fetch(`${srv.baseUrl}/api/v1/dispensers/fill`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-device-key': 'dev-fountain-secret-b700' },
      body: JSON.stringify({
        dispenserId: 'BEBA-B700',
        tagUid: 'NFC-GARRAFA-01',
        ml: 480,
        eventId: 'evt-fill-01',
      }),
    });
    assert.equal(fill2.status, 200);
    assert.equal((await fill2.json()).deduplicated, true);
  } finally {
    await srv.stop();
  }
});

test('Lembretes: sync LWW por updatedAt e registro de push token', async () => {
  const srv = await startTestServer();
  try {
    const reg = await fetch(`${srv.baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Bia', email: 'bia@bebamais.app', password: 'password123' }),
    });
    const { token } = await reg.json();

    const newerConfig = {
      quietStart: '22:00',
      quietEnd: '07:00',
      dailyCap: 6,
      automatic: {
        idle: { enabled: true, value: 2, title: 'Hora de hidratar', body: 'Beba um gole!' },
        critical: { enabled: true, value: 5, title: 'Que tal um copo?', body: 'Faz 5h do último gole.' },
        habit: { enabled: true, value: 2, title: 'Seu horário de sempre', body: 'Vamos manter o ritmo?' },
        muted: { enabled: true, value: 7, title: 'Pausa', body: 'Voltamos quando você abrir.' },
      },
      custom: [
        { id: 'c1', title: 'Pós-almoço', message: 'Um copo agora!', hour: 13, minute: 30, days: [1, 2, 3, 4, 5], enabled: true },
      ],
      socialPush: { tap: false, groupInvite: true, competition: false, weeklySummary: false },
      updatedAt: '2026-12-02T15:00:00.000Z',
    };

    const put1 = await fetch(`${srv.baseUrl}/api/v1/reminders`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(newerConfig),
    });
    assert.equal(put1.status, 200);
    assert.equal((await put1.json()).winner, 'client');

    // Envio mais antigo não sobrescreve o mais recente
    const olderConfig = { ...newerConfig, dailyCap: 3, updatedAt: '2026-12-02T14:00:00.000Z' };
    const put2 = await fetch(`${srv.baseUrl}/api/v1/reminders`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(olderConfig),
    });
    const put2Body = await put2.json();
    assert.equal(put2Body.winner, 'server');
    assert.equal(put2Body.config.dailyCap, 6);

    const pushRes = await fetch(`${srv.baseUrl}/api/v1/push-tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ token: 'ExponentPushToken[test-token-123]', platform: 'android' }),
    });
    assert.equal(pushRes.status, 200);
  } finally {
    await srv.stop();
  }
});
