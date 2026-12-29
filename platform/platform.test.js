import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID, createHmac } from 'node:crypto';
import { once } from 'node:events';
import { database, vault, balance, month } from './db.js';
import { desk, bootstrap } from './app.js';
import { step, retrieve } from './worker.js';

test('two sellers, signed events, durable worker, credits and takeover', async (t) => {
  const db = await database(null, 'memory://');
  const box = vault(randomBytes(32).toString('base64'));
  const pass = 'long-test-password';
  await bootstrap(db, 'root', pass);
  const sends = [],
    models = [];
  let interrupt,
    timeout = false;
  const ctx = {
    db,
    box,
    local: true,
    token: 'pool',
    request: async (url, opts) => {
      if (url.endsWith('/chat')) {
        models.push(JSON.parse(opts.body));
        if (interrupt) await interrupt();
        return Response.json({
          answer: 'Response ' + models.length,
          buttons: [],
          usage: { input: 12, output: 4, total: 16 },
        });
      }
      sends.push({ url, key: opts.headers['X-API-Key'], data: JSON.parse(opts.body) });
      if (timeout) throw Error('Lost receipt');
      return Response.json({ id: 'provider-' + sends.length });
    },
  };
  const server = desk(ctx).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.close();
    await db.close();
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  function client() {
    let cookie = '';
    return async (path, data = {}, status = 200) => {
      const res = await fetch(base + '/api/' + path, {
        method: 'POST',
        headers: { cookie, 'x-desk': '1' },
        body: JSON.stringify(data),
      });
      if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
      const value = await res.json();
      assert.equal(res.status, status, path + ' ' + value.error);
      return value;
    };
  }
  const root = client(),
    a = client(),
    b = client();
  await root('overview', {}, 401);
  await root('login', { login: 'root', password: pass });
  const teams = [];
  for (const [i, client] of [a, b].entries()) {
    const login = 'shop' + i;
    const { id } = await root('create', {
      login,
      name: i ? 'Store' : 'Omixelo',
      plan: 'Basic',
      allowance: 3,
      password: pass,
    });
    await client('login', { login, password: pass });
    const { business } = await client('overview');
    const config = { ...business.config, ai: true };
    await client('agent', { config, knowledge: 'Unique fact ' + login });
    const address = '+1202555011' + i;
    const ch = await client('connect', {
      kind: 'whatsapp',
      address,
      key: 'api-' + i,
      secret: 'secret-' + i,
    });
    teams.push({ id, config, channel: ch.id, address, secret: 'secret-' + i });
  }
  const [A, B] = teams;
  await a('create', {}, 403);
  await a('channel', { id: B.channel, enabled: false }, 404);
  const stored = (await db.one('select credentials from desk.channel where id=$1', [A.channel]))
    .credentials;
  assert(!stored.includes('api-0'));
  assert.throws(() => box.open(B.id + B.channel, stored));
  assert(!JSON.stringify(await a('overview')).includes('secret-0'));
  async function event(team, key, extra = {}, status = 204, override) {
    const kind = team.kind || 'whatsapp';
    const raw = JSON.stringify(
      override || {
        id: 'e' + key,
        type: kind + '.inbound_message.received',
        [kind + 'InboundMessage']: {
          id: key,
          from: '+12025550222',
          to: team.address,
          type: 'text',
          text: { body: 'Question ' + key },
          ...extra,
        },
      },
    );
    const time = Math.floor(Date.now() / 1000),
      mac = createHmac('sha256', team.secret)
        .update(time + '.' + raw)
        .digest('hex');
    const res = await fetch(base + '/hooks/' + team.channel, {
      method: 'POST',
      headers: { 'YCloud-Signature': 't=' + time + ',s=' + mac },
      body: raw,
    });
    assert.equal(res.status, status, await res.text());
  }
  const drain = async () => {
    for (let n = 0; n < 30; n++) if (!(await step(ctx))) return;
    assert.fail('queue stuck');
  };
  await event({ ...A, secret: B.secret }, 'bad', {}, 401);
  await event(A, 'wrong', { to: B.address });
  await Promise.all([event(A, '1'), event(A, '1')]);
  await event(B, '1');
  assert.equal(sends.length, 0);
  assert.equal((await db.one('select count(*)::int n from desk.job')).n, 2);
  await drain();
  assert.deepEqual(
    sends.map((x) => x.key),
    ['api-0', 'api-1'],
  );
  assert.match(models[0].instruction, /Unique fact shop0/);
  assert.doesNotMatch(models[0].instruction, /shop1|Thuvishka/);
  assert.doesNotMatch(models[1].instruction, /shop0/);
  assert.equal(models[1].messages.length, 1);
  assert.equal(await balance(db, A.id), 2);
  assert.equal((await a('overview')).usage.total, 16);
  const thread = (await a('overview')).threads[0].id;
  await b('thread', { id: thread }, 404);
  await b('takeover', { id: thread, manual: true }, 404);
  await event(A, 's', {}, 204, {
    type: 'whatsapp.message.updated',
    whatsappMessage: { from: A.address, id: 'provider-1', status: 'delivered' },
  });
  assert.equal((await a('thread', { id: thread })).rows[0].delivery, 'delivered');
  await event(A, '2');
  await drain();
  assert.deepEqual(models[2].messages, ['Question 1', 'Response 1', 'Question 2']);
  await event(A, '3');
  interrupt = () => a('takeover', { id: thread, manual: true });
  await drain();
  interrupt = null;
  assert.equal(sends.length, 3);
  await event(A, '4');
  await drain();
  assert.equal(models.length, 4);
  await a('send', { id: thread, text: 'Manual response', nonce: randomUUID() });
  await drain();
  assert.equal(sends.at(-1).data.text.body, 'Manual response');
  await a('takeover', { id: thread, manual: false });
  await event(A, '5');
  await drain();
  assert.equal(sends.length, 5);
  assert.equal(await balance(db, A.id), 0);
  await event(A, 'over');
  await drain();
  assert.equal(sends.length, 5);
  assert.equal((await a('thread', { id: thread })).rows.at(-1).reason, 'No AI credits');
  const update = { id: A.id, plan: 'Pro', allowance: 3, active: false, topup: 3 };
  await root('manage', update);
  await event(A, '6');
  await drain();
  assert.equal(sends.length, 5);
  await root('manage', { ...update, active: true, topup: 0 });
  await event(A, '7');
  timeout = true;
  await drain();
  timeout = false;
  assert.equal((await a('thread', { id: thread })).rows.at(-1).state, 'unknown');
  await event(A, '7');
  await drain();
  assert.equal(sends.length, 6);
  const m = await a('connect', {
    kind: 'messenger',
    address: '12345678',
    key: 'page',
    secret: 'messenger',
  });
  await event({ kind: 'messenger', channel: m.id, address: '12345678', secret: 'messenger' }, '1', {
    from: '33333333',
  });
  await drain();
  assert.match(sends.at(-1).url, /messenger\/messages\/sendDirectly/);
  assert.equal(sends.at(-1).key, 'page');
  assert.equal(models.at(-1).messages.length, 1);
  assert.equal((await root('overview')).businesses.length, 2);
  await db.all("UPDATE desk.credit SET month='2000-01' WHERE business=$1 AND month=$2", [A.id, month()]);
  assert.equal(await balance(db, A.id), 3);
  await a('logout');
  await a('overview', {}, 401);
});
test('retrieval prioritizes relevant passages even late in long documents', () => {
  assert.match(retrieve('hours\n\n'.repeat(50) + 'delivery in Kandy', 'Kandy?'), /^delivery/);
});
