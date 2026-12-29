import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { check, database, vault, digest, hash, verify, month, balance } from './db.js';
import { api, receive, startWorker, bodyOf } from './worker.js';
import { defaults, validate } from '../public/reply.js';

const files = new Map([
  ['/', 'index.html'],
  ['/style.css', 'style.css'],
  ['/desk.js', 'desk.js'],
]);
const field = (s, max = 100) => {
  check(typeof s === 'string' && s.trim() && s.length <= max, 'Missing or invalid field');
  return s.trim();
};
const loginId = (v) => field(v, 160).toLowerCase();
const credits = (n) => {
  check(Number.isInteger(n) && n >= 0 && n <= 10000000, 'Use a whole number between 0 and 10 million');
  return n;
};
function password(p) {
  check(
    typeof p === 'string' && p.length >= 12 && p.length <= 256,
    'Use 12–256 characters for the password',
  );
  return p;
}
const bool = (v) => {
  check(typeof v === 'boolean', 'Invalid switch');
  return v;
};
const uuid = (id) => {
  check(
    typeof id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id),
    'Invalid ID',
  );
  return id;
};
function settings(value) {
  const { business, welcome, instructions, options, fallback, ai, triggers } = value || {};
  const config = { business, welcome, instructions, options, fallback, ai, triggers };
  const problem = validate(config);
  check(!problem, problem);
  config.options = options.map(({ id, title, answer, keywords }) => ({ id, title, answer, keywords }));
  return config;
}
export async function bootstrap(db, login, pass) {
  if (!(await db.one('SELECT login FROM desk.member WHERE admin'))) {
    await db.all(
      'INSERT INTO desk.member(login,hash,admin) VALUES ($1,$2,true) ON CONFLICT DO NOTHING',
      [loginId(login), await hash(password(pass))],
    );
  }
}

async function admin(db, path, d) {
  if (path === 'overview') {
    const businesses = await db.all(
      `SELECT id,name,plan,active,allowance,created,
 (SELECT login FROM desk.member WHERE business=b.id LIMIT 1) AS owner,
 (SELECT count(*)::int FROM desk.channel WHERE business=b.id) AS channels,
 (SELECT count(*)::int FROM desk.job WHERE business=b.id AND state IN ('unknown','failed') OR (business=b.id AND delivery='failed')) AS issues,
 (SELECT count(*)::int FROM desk.job WHERE business=b.id AND inbound IS NOT NULL) AS messages,
 allowance+coalesce((SELECT sum(amount) FROM desk.credit WHERE business=b.id AND month=$1),0)::int AS available,
 (SELECT sum(total)::int FROM desk.usage WHERE business=b.id AND created>=date_trunc('month',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') AS tokens
 FROM desk.business b ORDER BY created DESC`,
      [month()],
    );
    return { businesses };
  }
  if (path === 'create') {
    const name = field(d.name, 64),
      id = randomUUID(),
      owner = loginId(d.login),
      pass = await hash(password(d.password));
    const config = {
      ...defaults,
      business: name,
      ai: false,
      options: [],
      welcome: 'Hello! Welcome to ' + name + '. How can we help you?',
    };
    await db.tx(async (t) => {
      await t.all('INSERT INTO desk.business(id,name,plan,allowance,config) VALUES($1,$2,$3,$4,$5)', [
        id,
        name,
        field(d.plan, 40),
        credits(d.allowance),
        JSON.stringify(config),
      ]);
      await t.all('INSERT INTO desk.member(login,hash,business) VALUES($1,$2,$3)', [owner, pass, id]);
    });
    return { id };
  }
  if (path === 'manage') {
    const id = uuid(d.id);
    await db.tx(async (t) => {
      check(
        await t.one('UPDATE desk.business SET active=$2,allowance=$3,plan=$4 WHERE id=$1 RETURNING id', [
          id,
          bool(d.active),
          credits(d.allowance),
          field(d.plan, 40),
        ]),
        'Business not found',
        404,
      );
      if (credits(d.topup))
        await t.all("INSERT INTO desk.credit(business,month,amount,reason) VALUES($1,$2,$3,'topup')", [
          id,
          month(),
          d.topup,
        ]);
    });
    return {};
  }
  check(false, 'Admin action unavailable', 403);
}

async function seller(ctx, id, path, d) {
  const { db, request, box } = ctx;
  const b = await db.one('SELECT * FROM desk.business WHERE id=$1', [id]);
  if (path === 'overview') {
    const channels = await db.all(
      'SELECT id,kind,address,enabled,last_seen FROM desk.channel WHERE business=$1 ORDER BY address',
      [id],
    );
    const stats = await db.one(
      `SELECT count(*)::int AS messages,count(distinct thread)::int AS chats,
 count(*) FILTER(WHERE state IN ('queued','generating','ready','sending'))::int AS pending,
 count(*) FILTER(WHERE state IN ('unknown','failed') OR delivery='failed')::int AS issues FROM desk.job WHERE business=$1`,
      [id],
    );
    const usage = await db.one(
      `SELECT sum(input)::int AS input,sum(output)::int AS output,sum(total)::int AS total,
 count(*) FILTER(WHERE total IS NULL)::int AS unmetered FROM desk.usage WHERE business=$1 AND to_char(created AT TIME ZONE 'UTC','YYYY-MM')=$2`,
      [id, month()],
    );
    const ledger = await db.all(
      'SELECT reason,sum(amount)::int AS amount FROM desk.credit WHERE business=$1 AND month=$2 GROUP BY reason',
      [id, month()],
    );
    const threads = await db.all(
      `SELECT t.id,t.customer,t.last_in,t.manual,c.kind,c.address,
 (SELECT content FROM desk.job WHERE thread=t.id AND inbound IS NOT NULL ORDER BY id DESC LIMIT 1) AS snippet
 FROM desk.thread t JOIN desk.channel c ON t.channel=c.id WHERE t.business=$1 ORDER BY last_in DESC LIMIT 200`,
      [id],
    );
    return {
      business: b,
      available: await balance(db, id),
      stats,
      channels,
      usage,
      ledger,
      threads,
      pool: !!ctx.token,
    };
  }
  if (path === 'thread') {
    const thread = await db.one(
      'SELECT id,customer,manual,last_in FROM desk.thread WHERE business=$1 AND id=$2',
      [id, uuid(d.id)],
    );
    check(thread, 'Conversation not found', 404);
    const rows = await db.all(
      'SELECT id,content,reply,state,source,created,sent_at,reason,delivery FROM desk.job WHERE business=$1 AND thread=$2 ORDER BY id DESC LIMIT 100',
      [id, d.id],
    );
    return { thread, rows: rows.reverse().map((row) => ({ ...row, reply: bodyOf(row.reply) })) };
  }
  check(b.active, 'Business suspended', 403);
  if (path === 'agent') {
    const config = settings({ ...d.config, business: b.name });
    check(
      typeof d.knowledge === 'string' && d.knowledge.length <= 100000,
      'Maximum 100,000 knowledge characters',
    );
    check(!config.ai || ctx.token, 'Connect the Gemini pool before enabling AI');
    await db.all('UPDATE desk.business SET config=$2,knowledge=$3 WHERE id=$1', [
      id,
      JSON.stringify(config),
      d.knowledge,
    ]);
    return {};
  }
  if (path === 'connect') {
    const kind = d.kind,
      address = field(d.address, 40);
    check(
      kind === 'whatsapp'
        ? /^\+[1-9]\d{6,14}$/.test(address)
        : kind === 'messenger' && /^\d{5,30}$/.test(address),
      'Enter a WhatsApp number with country code or a numeric Page ID',
    );
    const channel = d.id ? uuid(d.id) : d.hook ? uuid(d.hook) : randomUUID();
    const encrypted = box.seal(id + channel, { key: field(d.key, 1024), secret: field(d.secret, 1024) });
    if (d.id)
      check(
        await db.one(
          'UPDATE desk.channel SET credentials=$3 WHERE id=$1 AND business=$2 AND kind=$4 AND address=$5 RETURNING id',
          [channel, id, encrypted, kind, address],
        ),
        'Channel not found',
        404,
      );
    else
      await db.all(
        'INSERT INTO desk.channel(id,business,kind,address,credentials) VALUES($1,$2,$3,$4,$5)',
        [channel, id, kind, address, encrypted],
      );
    return { id: channel };
  }
  if (path === 'channel') {
    check(
      await db.one('UPDATE desk.channel SET enabled=$3 WHERE business=$1 AND id=$2 RETURNING id', [
        id,
        uuid(d.id),
        bool(d.enabled),
      ]),
      'Channel not found',
      404,
    );
    return {};
  }
  if (path === 'balance') {
    const ch = await db.one('SELECT credentials FROM desk.channel WHERE business=$1 AND id=$2', [
      id,
      uuid(d.id),
    ]);
    check(ch, 'Channel not found', 404);
    const res = await request(api + '/balance', {
      headers: { 'X-API-Key': box.open(id + d.id, ch.credentials).key },
      signal: AbortSignal.timeout(8000),
      redirect: 'error',
    });
    check(res.ok, 'YCloud could not retrieve this balance', 502);
    const { amount, currency } = await res.json();
    return { amount, currency };
  }
  if (path === 'takeover') {
    await db.tx(async (t) => {
      check(
        await t.one('UPDATE desk.thread SET manual=$3 WHERE business=$1 AND id=$2 RETURNING id', [
          id,
          uuid(d.id),
          bool(d.manual),
        ]),
        'Conversation not found',
        404,
      );
      // Even an immediate release must not revive a queued or in-progress AI response.
      if (d.manual) {
        await t.all(
          "UPDATE desk.job SET state='held',reason='Human takeover',lease=null WHERE business=$1 AND thread=$2 AND inbound IS NOT NULL AND state IN ('queued','generating','ready')",
          [id, d.id],
        );
        await t.all(
          "DELETE FROM desk.credit WHERE business=$1 AND reason='reserved' AND job IN (SELECT id FROM desk.job WHERE thread=$2 AND state='held')",
          [id, d.id],
        );
      }
    });
    return {};
  }
  if (path === 'send') {
    const text = field(d.text, 2000);
    const result = await db.one(
      `INSERT INTO desk.job(business,thread,event,state,source,reply)
 SELECT business,id,$3,'ready','human',$4 FROM desk.thread WHERE business=$1 AND id=$2 AND manual AND last_in>now()-interval '24 hours'
 ON CONFLICT DO NOTHING RETURNING id`,
      [id, uuid(d.id), 'out:' + uuid(d.nonce), JSON.stringify({ type: 'text', text: { body: text } })],
    );
    check(result, 'Take over an active conversation within 24 hours before sending', 409);
    return {};
  }
  check(false, 'Unknown action', 403);
}

export function desk(ctx) {
  const { db } = ctx,
    attempts = new Map();
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    const json = (value, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(value));
    };
    try {
      if (req.method === 'GET' && req.url === '/health') {
        await db.one('SELECT 1');
        return json({ status: 'ok' });
      }
      if (req.method === 'GET' && files.has(req.url)) {
        const file = files.get(req.url);
        res.setHeader(
          'Content-Type',
          { js: 'text/javascript', html: 'text/html', css: 'text/css' }[file.split('.')[1]] +
            '; charset=utf-8',
        );
        return res.end(readFileSync(new URL('./web/' + file, import.meta.url)));
      }
      check(req.method === 'POST', 'Not found', 404);
      const hook = req.url.match(/^\/hooks\/([0-9a-f-]+)$/);
      if (!hook) check(req.url.startsWith('/api/') && req.headers['x-desk'] === '1', 'Forbidden', 403);
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        check(size <= 1048576, 'Payload too large', 413);
        chunks.push(chunk);
      }
      const raw = Buffer.concat(chunks);
      if (hook) {
        await receive(ctx, uuid(hook[1]), req.headers['ycloud-signature'], raw);
        return res.writeHead(204).end();
      }
      const path = req.url.slice(5),
        d = JSON.parse(raw);
      check(d && typeof d === 'object', 'Invalid request');
      const token = req.headers.cookie?.match(/(?:^|; )desk=([a-f0-9]{64})/)?.[1] || '';
      const cookie = (v) =>
        res.setHeader(
          'Set-Cookie',
          'desk=' +
            v +
            '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' +
            (v ? 28800 : 0) +
            (ctx.local ? '' : '; Secure'),
        );
      if (path === 'login') {
        const login = loginId(d.login);
        const now = Date.now();
        for (const [k, v] of attempts) if (v.until <= now) attempts.delete(k);
        for (const k of [req.socket.remoteAddress, 'user:' + login]) {
          const v = attempts.get(k) || { count: 0, until: now + 60000 };
          check(++v.count <= (k.startsWith('user:') ? 8 : 60), 'Try again in a minute', 429);
          attempts.set(k, v);
        }
        const m = await db.one('SELECT * FROM desk.member WHERE login=$1', [login]);
        check(
          typeof d.password === 'string' &&
            d.password.length <= 256 &&
            (await verify(d.password, m?.hash)),
          'Invalid login or password',
          401,
        );
        const fresh = randomBytes(32).toString('hex');
        await db.all('DELETE FROM desk.session WHERE expires<=now() OR digest=$1', [digest(token)]);
        await db.all("INSERT INTO desk.session VALUES ($1,$2,now()+interval '8 hours')", [
          digest(fresh),
          login,
        ]);
        cookie(fresh);
        return json({});
      }
      if (path === 'logout') {
        cookie('');
        await db.all('DELETE FROM desk.session WHERE digest=$1', [digest(token)]);
        return json({});
      }
      const m = await db.one(
        'SELECT m.login,m.business,m.admin FROM desk.member m JOIN desk.session s USING(login) WHERE digest=$1 AND expires>now()',
        [digest(token)],
      );
      check(m, 'Sign in', 401);
      if (path === 'password') {
        const old = await db.one('SELECT hash FROM desk.member WHERE login=$1', [m.login]);
        check(await verify(password(d.current), old.hash), 'Incorrect current password', 403);
        const updated = await hash(password(d.password));
        await db.tx(async (t) => {
          await t.all('UPDATE desk.member SET hash=$1 WHERE login=$2', [updated, m.login]);
          await t.all('DELETE FROM desk.session WHERE login=$1', [m.login]);
        });
        cookie('');
        return json({});
      }
      const result = m.admin ? await admin(db, path, d) : await seller(ctx, m.business, path, d);
      json({ ...result, account: { login: m.login, admin: m.admin } });
    } catch (e) {
      if (e.http) return json({ error: e.message }, e.http);
      if (e instanceof SyntaxError) return json({ error: 'Invalid JSON' }, 400);
      if (e.code === '23505') return json({ error: 'Already registered' }, 409);
      console.error('Request failed', e.code || e.name);
      json({ error: 'Request failed' }, 500);
    }
  });
}

if (import.meta.main) {
  const env = process.env,
    local = env.DESK_LOCAL === '1';
  const box = vault(env.DESK_KEY);
  const db = await database(env.DESK_DATABASE_URL, local ? '.platform-data' : null);
  const ctx = { db, box, request: fetch, token: env.YCLOUD_BRIDGE_TOKEN, local };
  const workerOnly = process.argv.includes('--worker');
  if (!workerOnly) {
    await bootstrap(db, env.DESK_ADMIN, env.DESK_PASSWORD);
    desk(ctx).listen(Number(env.PORT || 3100), local ? '127.0.0.1' : '0.0.0.0', () =>
      console.log('Desk listening'),
    );
  }
  if (workerOnly || env.DESK_EXTERNAL_WORKER !== '1') startWorker(ctx);
}
