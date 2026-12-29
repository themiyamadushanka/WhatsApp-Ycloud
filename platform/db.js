import { readFileSync } from 'node:fs';
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHash,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';

export function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { http: status });
}
export const digest = (value) => createHash('sha256').update(value).digest('hex');
export async function hash(password, salt = randomBytes(16).toString('hex')) {
  const key = await promisify(scrypt)(password, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 });
  return salt + '.' + key.toString('hex');
}
export async function verify(password, stored) {
  const attempt = await hash(password, stored?.split('.')[0] || 'no-user');
  return !!stored && timingSafeEqual(Buffer.from(attempt), Buffer.from(stored));
}
export function vault(secret) {
  const key = Buffer.from(secret || '', 'base64');
  check(key.length === 32, 'DESK_KEY must be 32 random bytes encoded as base64');
  return {
    seal(id, data) {
      const iv = randomBytes(12),
        cipher = createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(Buffer.from(id));
      const encrypted = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
    },
    open(id, value) {
      const raw = Buffer.from(value, 'base64'),
        cipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
      cipher.setAAD(Buffer.from(id));
      cipher.setAuthTag(raw.subarray(12, 28));
      return JSON.parse(Buffer.concat([cipher.update(raw.subarray(28)), cipher.final()]).toString());
    },
  };
}

function queries(client) {
  const all = async (sql, params = []) => (await client.query(sql, params)).rows;
  return { all, one: async (...args) => (await all(...args))[0] };
}
export async function database(url, path) {
  const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
  if (!url) {
    check(path, 'Set DESK_DATABASE_URL or a local data directory.');
    const { PGlite } = await import('@electric-sql/pglite');
    const local = new PGlite(path);
    await local.exec(schema);
    return {
      ...queries(local),
      tx: (fn) => local.transaction((t) => fn(queries(t))),
      close: () => local.close(),
    };
  }
  const { Pool } = await import('pg');
  const pool = new Pool({ connectionString: url, max: 6, connectionTimeoutMillis: 8000 });
  pool.on('error', (error) => console.error('Idle database connection lost', error.code));
  // Hosted deployments can install schema.sql separately under a migration role.
  if (process.env.DESK_SCHEMA_READY === '1') await pool.query('SELECT 1 FROM desk.member LIMIT 1');
  else await pool.query(schema);
  return {
    ...queries(pool),
    close: () => pool.end(),
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(queries(client));
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
  };
}
export const month = () => new Date().toISOString().slice(0, 7);
export async function balance(db, business) {
  return (
    await db.one(
      `SELECT allowance + coalesce((SELECT sum(amount) FROM desk.credit WHERE business=$1 AND month=$2),0)::int AS available FROM desk.business WHERE id=$1`,
      [business, month()],
    )
  ).available;
}
