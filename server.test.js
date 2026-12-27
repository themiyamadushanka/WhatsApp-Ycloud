import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { createBot } from './server.js';

const credentials = { YCLOUD_API_KEY: 'test-key', YCLOUD_WEBHOOK_SECRET: 'test-secret' };
const message = { id: 'msg-123', from: '+12025550123', to: '+12025550124', type: 'text', text: { body: 'Hi' } };
const event = { id: 'evt-123', type: 'whatsapp.inbound_message.received', whatsappInboundMessage: message };

async function setup(t, env = credentials, statuses = []) {
  const calls = [];
  const server = createBot(env, async (url, options) => {
    calls.push({ url, ...options, body: JSON.parse(options.body) });
    return new Response(null, { status: statuses.shift() ?? 200 });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;

  async function post(data, age = 0, tamper = false) {
    const body = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
    const time = Math.floor(Date.now() / 1000) - age;
    const mac = createHmac('sha256', credentials.YCLOUD_WEBHOOK_SECRET)
      .update(time + '.' + body).digest('hex');
    const response = await fetch(base + '/webhook', {
      method: 'POST',
      headers: { 'YCloud-Signature': 't=' + time + ',s=' + mac },
      body: tamper ? body + ' ' : body
    });
    return response.status;
  }
  return { post, calls, base };
}

test('signed inbound message replies once to its sender, including on redelivery', async t => {
  const { post, calls } = await setup(t);
  assert.deepEqual(await Promise.all([post(event), post(event)]), [204, 204]);
  assert.equal(await post({ ...event, id: 'evt-retry' }), 204);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.ycloud.com/v2/whatsapp/messages');
  assert.equal(calls[0].headers['X-API-Key'], 'test-key');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].body.from, message.to);
  assert.equal(calls[0].body.to, message.from);
  assert.equal(calls[0].body.type, 'interactive');
  assert.equal(calls[0].body.interactive.type, 'button');
});

test('media from a customer with a WhatsApp user ID only', async t => {
  const { post, calls } = await setup(t);
  const media = { ...message, type: 'audio', from: undefined, fromUserId: 'US.123456789' };
  assert.equal(await post({ ...event, whatsappInboundMessage: media }), 204);
  assert.equal(calls[0].body.recipient, media.fromUserId);
  assert.equal(calls[0].body.to, undefined);
});

test('rejects tampering, expired signatures and invalid JSON', async t => {
  const { post, calls } = await setup(t);
  assert.equal(await post(event, 0, true), 401);
  assert.equal(await post(event, 600), 401);
  assert.equal(await post('{'), 400);
  assert.equal(calls.length, 0);
});

test('ignores delivery updates, system messages, reactions and other business numbers', async t => {
  const { post, calls } = await setup(t, { ...credentials, WHATSAPP_NUMBER: message.to });
  assert.equal(await post({ ...event, type: 'whatsapp.message.updated' }), 204);
  for (const change of [{ type: 'system' }, { type: 'reaction' }, { to: '+12025550125' }]) {
    assert.equal(await post({ ...event, whatsappInboundMessage: { ...message, ...change } }), 204);
  }
  assert.equal(calls.length, 0);
});

test('failed submissions can retry', async t => {
  const { post, calls } = await setup(t, credentials, [429, 200]);
  assert.equal(await post(event), 502);
  assert.equal(await post(event), 204);
  assert.equal(calls.length, 2);
});

test('no credentials means no sending', async t => {
  const { post, calls, base } = await setup(t, {});
  assert.deepEqual(await (await fetch(base + '/health')).json(), { status: 'ok', configured: false });
  assert.equal(await post(event), 503);
  assert.equal(calls.length, 0);
});

test('menu buttons give distinct replies and customers can reopen the menu', async t => {
  const { post, calls } = await setup(t);
  async function send(content) {
    const msg = { from: message.from, to: message.to, id: 'm' + calls.length, ...content };
    assert.equal(await post({ ...event, id: 'evt-' + msg.id, whatsappInboundMessage: msg }), 204);
    return calls.at(-1).body;
  }
  const menu = await send({ type: 'text', text: { body: 'test' } });
  const buttons = menu.interactive.action.buttons;
  assert.deepEqual(buttons.map(b => b.reply.title), ['Our services', 'Get a quote', 'Contact us']);
  const expected = [/software/, /Pricing/, /call/];
  for (const [i, button] of buttons.entries()) {
    assert.equal(button.type, 'reply');
    const result = await send({
      type: 'interactive', interactive: { type: 'button_reply', button_reply: button.reply }
    });
    assert.equal(result.type, 'text');
    assert.match(result.text.body, expected[i]);
  }
  assert.deepEqual((await send({ type: 'text', text: { body: 'MENU' } })).interactive, menu.interactive);
  assert.equal((await send({ type: 'text', text: { body: 'Thanks 👋' } })).type, 'text');
});
