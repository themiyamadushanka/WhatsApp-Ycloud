import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { mock, test } from 'node:test';
import { createBot } from './server.js';

const credentials = { YCLOUD_API_KEY: 'test-key', YCLOUD_WEBHOOK_SECRET: 'test-secret' };
const message = {
  id: 'msg-123',
  from: '+12025550123',
  to: '+12025550124',
  type: 'text',
  text: { body: 'Hi' },
};
const event = {
  id: 'evt-123',
  type: 'whatsapp.inbound_message.received',
  whatsappInboundMessage: message,
};

async function setup(t, env = credentials, statuses = [], model) {
  const calls = [];
  const server = createBot(env, async (url, options) => {
    calls.push({ url, ...options, body: JSON.parse(options.body) });
    if (url.endsWith('/assistant/contact')) return Response.json({ sent: true });
    if (model && url.endsWith('/ycloud/chat')) return Response.json(model(calls.at(-1).body));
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
      .update(time + '.' + body)
      .digest('hex');
    const response = await fetch(base + '/webhook', {
      method: 'POST',
      headers: { 'YCloud-Signature': 't=' + time + ',s=' + mac },
      body: tamper ? body + ' ' : body,
    });
    return response.status;
  }
  return { post, calls, base };
}

test('signed inbound message replies once to its sender, including on redelivery', async (t) => {
  const { post, calls } = await setup(t);
  assert.deepEqual(await Promise.all([post(event), post(event)]), [204, 204]);
  assert.equal(await post({ ...event, id: 'evt-retry' }), 204);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.ycloud.com/v2/whatsapp/messages');
  assert.equal(calls[0].headers['X-API-Key'], 'test-key');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].body.from, message.to);
  assert.equal(calls[0].body.to, message.from);
  assert.equal(calls[0].body.text.body, defaults.welcome);
});

test('media from a customer with a WhatsApp user ID only', async (t) => {
  const { post, calls } = await setup(t);
  const media = { ...message, type: 'audio', from: undefined, fromUserId: 'US.123456789' };
  assert.equal(await post({ ...event, whatsappInboundMessage: media }), 204);
  assert.equal(calls[0].body.recipient, media.fromUserId);
  assert.equal(calls[0].body.to, undefined);
});

test('rejects tampering, expired signatures and invalid JSON', async (t) => {
  const { post, calls } = await setup(t);
  assert.equal(await post(event, 0, true), 401);
  assert.equal(await post(event, 600), 401);
  assert.equal(await post('{'), 400);
  assert.equal(calls.length, 0);
});

test('ignores delivery updates, system messages, reactions and other business numbers', async (t) => {
  const { post, calls } = await setup(t, { ...credentials, WHATSAPP_NUMBER: message.to });
  assert.equal(await post({ ...event, type: 'whatsapp.message.updated' }), 204);
  for (const change of [{ type: 'system' }, { type: 'reaction' }, { to: '+12025550125' }]) {
    assert.equal(await post({ ...event, whatsappInboundMessage: { ...message, ...change } }), 204);
  }
  assert.equal(calls.length, 0);
});

test('failed submissions can retry', async (t) => {
  const { post, calls } = await setup(t, credentials, [429, 200]);
  assert.equal(await post(event), 502);
  assert.equal(await post(event), 204);
  assert.equal(calls.length, 2);
});

test('no credentials means no sending', async (t) => {
  const { post, calls, base } = await setup(t, {});
  assert.deepEqual(await (await fetch(base + '/health')).json(), { status: 'ok', configured: false });
  assert.equal(await post(event), 503);
  assert.equal(calls.length, 0);
});

test('menu buttons give distinct replies and customers can reopen the menu', async (t) => {
  const { post, calls } = await setup(t);
  async function send(content) {
    const msg = { from: message.from, to: message.to, id: 'm' + calls.length, ...content };
    assert.equal(await post({ ...event, id: 'evt-' + msg.id, whatsappInboundMessage: msg }), 204);
    return calls.at(-1).body;
  }
  const menu = await send({ type: 'text', text: { body: 'menu' } });
  const buttons = menu.interactive.action.buttons;
  assert.deepEqual(
    buttons.map((b) => b.reply.title),
    ['Our services', 'Get a quote', 'Contact us'],
  );
  const expected = [/software/, /LKR 10,000/, /call/];
  for (const [i, button] of buttons.entries()) {
    assert.equal(button.type, 'reply');
    const result = await send({
      type: 'interactive',
      interactive: { type: 'button_reply', button_reply: button.reply },
    });
    assert.equal(result.type, 'text');
    assert.match(result.text.body, expected[i]);
  }
  assert.deepEqual((await send({ type: 'text', text: { body: 'MENU' } })).interactive, menu.interactive);
  assert.equal((await send({ type: 'text', text: { body: 'Thanks 👋' } })).type, 'text');
});

import { aiMessage, defaults, validate } from './public/reply.js';
import { conversations } from './bot.js';

test('only an authenticated editor can publish changes, including new button names and answers', async (t) => {
  const { base, post, calls } = await setup(t, { ...credentials, ADMIN_PASSWORD: 'example-only' });
  const config = {
    ...defaults,
    welcome: 'Welcome!',
    options: [{ id: 'pickup', title: 'Collect', keywords: 'pickup', answer: 'At our store' }],
  };
  const api = (path, cookie = '', password = '', value = config) =>
    fetch(base + '/api/' + path, {
      method: 'POST',
      headers: { 'x-studio': '1', cookie, authorization: password },
      body: JSON.stringify({ config: value }),
    });
  assert.equal((await api('publish')).status, 401);
  assert.equal((await api('chat')).status, 401);
  assert.equal((await api('voice')).status, 401);
  assert.equal((await api('login', '', 'bad')).status, 401);
  const login = await api('login', '', 'example-only');
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal(
    (await api('publish', cookie, '', { ...config, options: [...defaults.options, ...config.options] }))
      .status,
    400,
  );
  assert.equal((await api('publish', cookie)).status, 200);
  await post({ ...event, whatsappInboundMessage: { ...message, text: { body: 'menu' } } });
  assert.equal(calls[0].body.interactive.body.text, 'Welcome!');
  const button_reply = calls[0].body.interactive.action.buttons[0].reply;
  assert.equal(button_reply.title, 'Collect');
  await post({
    ...event,
    whatsappInboundMessage: {
      ...message,
      id: 'second',
      type: 'interactive',
      interactive: { button_reply },
    },
  });
  assert.equal(calls[1].body.text.body, 'At our store');
  await api('logout', cookie);
  assert.equal((await api('publish', cookie)).status, 401);
  assert.ok(validate({ ...config, options: [{ ...config.options[0], title: 'x'.repeat(21) }] }));
});

test('unknown messages only get one backup per sender and explicit menu reopens', async (t) => {
  const { post, calls } = await setup(t);
  async function send(id, body, from = message.from) {
    assert.equal(
      await post({ ...event, whatsappInboundMessage: { ...message, id, from, text: { body } } }),
      204,
    );
  }
  await send('1', 'Hi');
  await send('2', 'Hello');
  await send('3', 'Is it open?');
  await send('4', '???');
  await send('5', 'menu');
  await send('6', '???', '+12025550188');
  assert.deepEqual(
    calls.map((c) => c.body.type),
    ['text', 'text', 'interactive', 'text'],
  );
});

test('chat sends only the matching customer history and the configured instruction to the pool', async () => {
  const calls = [],
    replies = [];
  const handle = conversations('test-bridge', async (url, opts) => {
    assert.equal(url, 'https://whresponse-gemini-tts.onrender.com/ycloud/chat');
    assert.equal(opts.headers.Authorization, 'Bearer test-bridge');
    calls.push(JSON.parse(opts.body));
    return Response.json({ answer: 'Answer ' + calls.length });
  });
  const config = { ...defaults, ai: true, instructions: 'Use Sinhala.' };
  const send = (text, from = 'one') =>
    handle(config, { ...message, from, text: { body: text } }, (m) => replies.push(m.text.body));
  await Promise.all([send('Where?'), send('And when?')]);
  await send('Who?', 'two');
  assert.match(calls[0].instruction, /Use Sinhala/);
  assert.deepEqual(calls[1].messages, ['Where?', 'Answer 1', 'And when?']);
  assert.deepEqual(calls[2].messages, ['Who?']);
  assert.deepEqual(replies, ['Answer 1', 'Answer 2', 'Answer 3']);
});

test('AI errors fall back once and do not echo customer text', async () => {
  const handle = conversations('test-bridge', async () => new Response(null, { status: 503 }));
  const c = { ...defaults, ai: true };
  const replies = [];
  for (let n = 0; n < 2; n++)
    await handle(c, { ...message, text: { body: 'sensitive data' } }, (m) => replies.push(m.text.body));
  assert.deepEqual(replies, [c.fallback]);
});

test('signed WhatsApp greetings, keywords, menu, typed messages and taps all use Gemini', async (t) => {
  const env = { ...credentials, YCLOUD_BRIDGE_TOKEN: 'test-bridge' };
  const { post, calls } = await setup(t, env, [], ({ messages }) => ({
    answer: 'AI replied to ' + messages.at(-1),
    buttons: messages.length === 3 ? ['Build an app', 'Build a site'] : [],
  }));
  const send = async (input, fields) => {
    const before = calls.length;
    const incoming = {
      ...event,
      whatsappInboundMessage: {
        from: message.from,
        to: message.to,
        id: 'in-' + before,
        ...(fields || { type: 'text', text: { body: input } }),
      },
    };
    assert.equal(await post(incoming), 204);
    assert.equal(await post(incoming), 204);
    assert.equal(calls.length, before + 2);
    const [chat, out] = calls.slice(-2);
    assert.equal(chat.body.format, 'whatsapp');
    assert.equal(chat.body.messages.at(-1), input);
    assert.ok(chat.body.messages.length <= 13);
    assert.equal(out.url, 'https://api.ycloud.com/v2/whatsapp/messages');
    assert.equal(out.body.text?.body || out.body.interactive.body.text, 'AI replied to ' + input);
    return out.body;
  };
  assert.equal((await send('Hi')).type, 'text');
  const first = await send('Which project?');
  const suggestion = first.interactive.action.buttons[0].reply;
  await send('Build an app', { type: 'interactive', interactive: { button_reply: suggestion } });
  assert.deepEqual(calls[4].body.messages.slice(-3), [
    'Which project?',
    'AI replied to Which project?',
    'Build an app',
  ]);
  assert.match(calls[4].body.instruction, /just tapped/);
  assert.equal((await send('price')).type, 'text');
  assert.match(calls[6].body.instruction, /Relevant business topic: Get a quote/);
  const menu = await send('menu');
  const button = menu.interactive.action.buttons[1].reply;
  await send('Get a quote', { type: 'interactive', interactive: { button_reply: { id: button.id } } });
  await send('Schedule a call', {
    type: 'button',
    button: { payload: 'call', text: 'Schedule a call' },
  });
  await send('මට website එකක් හදාගන්න ඕන');
  await send('How much for that?');
  await send('Thanks!');
});

test('quick replies are unique, short, optional and limited to three', () => {
  const data = {
    answer: 'Which option would you like?',
    buttons: [
      '',
      'Book',
      'book!',
      null,
      'Too long for a WhatsApp button',
      'Our services',
      'When',
      'Extra',
    ],
  };
  const result = aiMessage(defaults, {}, data);
  assert.deepEqual(
    result.interactive.action.buttons.map((b) => b.reply.title),
    ['Book', 'Our services', 'When'],
  );
  assert.equal(result.interactive.action.buttons[1].reply.id, defaults.options[0].id);
  assert.equal(aiMessage({ ...defaults, options: [] }, {}, data).type, 'text');
  assert.equal(aiMessage(defaults, {}, { ...data, answer: 'a'.repeat(1025) }).type, 'text');
});

test('disabling AI avoids the pool even when connected', async () => {
  const request = mock.fn();
  const handle = conversations('test-bridge', request);
  let result;
  await handle({ ...defaults, ai: false }, message, (m) => {
    result = m;
  });
  assert.equal(request.mock.callCount(), 0);
  assert.equal(result.text.body, defaults.welcome);
});

test('502 while generating a WhatsApp response retries in plain text and delivers once', async (t) => {
  const attempts = [];
  const deliveries = [];
  const handle = conversations('test-bridge', async (_, options) => {
    attempts.push(JSON.parse(options.body));
    if (attempts.length === 1) return new Response(null, { status: 502 });
    return Response.json({ answer: 'ඔයාට ඕන මොන වගේ වෙබ් අඩවියක්ද?' });
  });
  await handle(defaults, { ...message, text: { body: 'මගේ කඩේට website එකක් හදාගන්න ඕන' } }, (m) =>
    deliveries.push(m),
  );
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0].format, 'whatsapp');
  assert.equal(attempts[1].format, undefined);
  assert.match(attempts[1].instruction, /plain text/);
  assert.match(attempts[1].instruction, /Sinhala script/);
  assert.deepEqual(attempts[0].messages, attempts[1].messages);
  assert.deepEqual(deliveries, [{ type: 'text', text: { body: 'ඔයාට ඕන මොන වගේ වෙබ් අඩවියක්ද?' } }]);
});

test('captionless media uses AI without sharing private media data or repeating menus', async (t) => {
  const env = { ...credentials, YCLOUD_BRIDGE_TOKEN: 'test-bridge' };
  const { post, calls } = await setup(t, env, [], () => ({ answer: '😊', buttons: ['Buy now'] }));
  for (const type of ['sticker', 'video', 'image', 'audio', 'document', 'unsupported']) {
    const msg = {
      id: type,
      type,
      from: message.from,
      to: message.to,
      [type]: { link: 'https://private.example', id: 'secret-file-id' },
    };
    const incoming = { ...event, whatsappInboundMessage: msg };
    assert.deepEqual(await Promise.all([post(incoming), post(incoming)]), [204, 204]);
    const [model, send] = calls.slice(-2);
    assert.equal(model.body.messages.at(-1), '[Customer attachment: ' + type + ']');
    assert.match(model.body.instruction, /cannot see or hear/);
    assert.doesNotMatch(JSON.stringify(model.body), /private.example|secret-file-id/);
    assert.equal(send.body.text.body, '😊');
  }
  assert.equal(calls.length, 12);
});

test('a pool outage during a sticker reaction never sends the technical backup', async () => {
  const request = mock.fn(async () => new Response(null, { status: 502 }));
  const replies = [];
  await conversations('test-bridge', request)(
    defaults,
    { type: 'sticker', from: message.from, to: message.to },
    (m) => replies.push(m.text.body),
  );
  assert.equal(request.mock.callCount(), 2);
  assert.deepEqual(replies, ['Thank you.']);
});

test('authentication and quota errors are not retried', async () => {
  for (const status of [401, 403, 429]) {
    const request = mock.fn(async () => new Response(null, { status }));
    await conversations('test-bridge', request)(defaults, message, () => {});
    assert.equal(request.mock.callCount(), 1);
  }
});

test('signed-in preview can simulate a sticker without delivering customer messages', async (t) => {
  const { base, calls } = await setup(
    t,
    { ...credentials, ADMIN_PASSWORD: 'sample', YCLOUD_BRIDGE_TOKEN: 'sample' },
    [],
    () => ({ answer: '😊' }),
  );
  const login = await fetch(base + '/api/login', {
    method: 'POST',
    headers: { 'x-studio': '1', authorization: 'sample' },
  });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const preview = (attachment) =>
    fetch(base + '/api/chat', {
      method: 'POST',
      headers: { 'x-studio': '1', cookie },
      body: JSON.stringify({ attachment, history: [], config: defaults }),
    });
  assert.equal((await preview('unknown')).status, 400);
  const result = await (await preview('sticker')).json();
  assert.equal(result.source, 'gemini');
  assert.equal(result.result.text.body, '😊');
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.endsWith('/ycloud/chat'));
});

test('only selection questions with multiple usable choices get automatic buttons', () => {
  const data = { answer: 'Email or phone?', buttons: ['Email', 'Phone'] };
  assert.equal(aiMessage(defaults, {}, data).type, 'interactive');
  assert.equal(
    aiMessage(defaults, { greeting: true }, { ...data, answer: 'Hi! How can I help?' }).type,
    'text',
  );
  assert.equal(
    aiMessage(defaults, {}, { ...data, answer: 'We offer software and AI services.' }).type,
    'text',
  );
  assert.equal(aiMessage(defaults, {}, { ...data, buttons: ['Email', 'email'] }).type, 'text');
  assert.equal(aiMessage(defaults, {}, { answer: 'What is your name?', buttons: [] }).type, 'text');
});

test('Omixelo profile grounds chat and stays out of other business prompts', async () => {
  const prompts = [];
  const handle = conversations('test-bridge', async (_, opts) => {
    prompts.push(JSON.parse(opts.body).instruction);
    return Response.json({ answer: 'OK' });
  });
  for (const business of ['Omixelo', 'Another shop']) {
    await handle({ ...defaults, business, options: [] }, message, () => {});
  }
  assert.match(prompts[0], /automatically update stock/);
  assert.doesNotMatch(prompts[0], /omixelo.com\/project/);
  assert.match(prompts[0], /Thuvishka Dasanayaka/);
  assert.ok(prompts[0].length <= 12000);
  assert.doesNotMatch(prompts[1], /Thuvishka|automatically update stock/);
});

test('company support rejects familiar address and laughter before delivery', async () => {
  const delivered = [];
  const prompts = [];
  const handle = conversations('test-bridge', async (_, opts) => {
    prompts.push(JSON.parse(opts.body).instruction);
    return Response.json({ answer: prompts.length === 1 ? 'Sorry machan!' : 'Hehe 😂' });
  });
  await handle(defaults, { ...message, text: { body: 'Mcn? Exceeding Ur limits' } }, (m) =>
    delivered.push(m.text.body),
  );
  assert.equal(prompts.length, 2);
  for (const prompt of prompts) {
    assert.match(prompt, /Stay within the company profile/);
    assert.match(prompt, /apologize sincerely/);
  }
  assert.equal(delivered.length, 1);
  assert.doesNotMatch(delivered[0], /machan|hehe|😂/i);
});

test('only the original Omixelo number routes signed messages to sales', async (t) => {
  const { post, calls, base } = await setup(
    t,
    { ...credentials, YCLOUD_BRIDGE_TOKEN: 'test' },
    [],
    () => ({
      answer: 'go to our website',
      sales: { action: 'price', plan: 'mini', complexity: 'simple' },
    }),
  );
  const e = {
    ...event,
    whatsappInboundMessage: { ...message, to: '+94701464455', text: { body: 'mini website price?' } },
  };
  assert.equal(await post(e), 204);
  assert.equal(await post(e), 204);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].body.format, 'sales');
  assert.match(calls[1].body.interactive.body.text, /10,000/);
  assert.equal(
    (await fetch(base + '/api/sales', { method: 'POST', headers: { 'x-studio': '1' }, body: '{}' }))
      .status,
    401,
  );
});

test('owner sign-in uses only the fixed company inbox, throttles requests and consumes each link once', async (t) => {
  const { base, calls } = await setup(t, {
    ...credentials,
    ADMIN_PASSWORD: 'sample',
    RENDER_SERVICE_ID: 'srv-dcohcbss728c7394tst0',
  });
  const page = await (await fetch(base)).text();
  assert.doesNotMatch(page, /type="password"/);
  const post = (path, key = '') =>
    fetch(base + '/api/' + path, {
      method: 'POST',
      headers: { 'x-studio': '1', authorization: key },
      body: JSON.stringify({ email: 'outside@example.com' }),
    });
  assert.equal((await post('redeem', 'bad')).status, 401);
  assert.equal((await post('access')).status, 200);
  assert.equal((await post('access')).status, 429);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://omixelo.com/api/assistant/contact');
  assert.equal(calls[0].body.email, 'whatsapp-chat@omixelo.com');
  const code = calls[0].body.message.split('#access=')[1];
  const r = await post('redeem', code);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('set-cookie'), /HttpOnly/);
  assert.equal((await post('redeem', code)).status, 401);
});
