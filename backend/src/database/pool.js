import mysql from 'mysql2/promise';

/**
 * Cria o pool de conexões MySQL configurado para suportar alto volume de
 * requisições simultâneas de sensores ESP32 (RNF03).
 */
export function createDatabasePool(dbConfig) {
  const pool = mysql.createPool({
    host: dbConfig.host,
    port: dbConfig.port,
    user: dbConfig.user,
    password: dbConfig.password,
    database: dbConfig.database,
    waitForConnections: true,
    connectionLimit: dbConfig.connectionLimit ?? 20,
    maxIdle: 10,
    idleTimeout: 60_000,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10_000,
    // Dev em rede local/loopback: sem isto, o primeiro login apos subir o MySQL
    // falha ("needs the server's RSA public key") porque o cache de
    // caching_sha2_password do servidor nasce vazio a cada restart.
    allowPublicKeyRetrieval: true,
    timezone: 'Z',
    decimalNumbers: true,
  });

  return {
    pool,
    async query(sql, params = []) {
      const [rows] = await pool.execute(sql, params);
      return rows;
    },
    async withTransaction(work) {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const tx = {
          async query(sql, params = []) {
            const [rows] = await connection.execute(sql, params);
            return rows;
          },
        };
        const result = await work(tx);
        await connection.commit();
        return result;
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },
    async ping() {
      const [rows] = await pool.query('SELECT 1 AS ok');
      return Array.isArray(rows) && rows[0]?.ok === 1;
    },
    async close() {
      await pool.end();
    },
  };
}
