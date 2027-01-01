import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { calculate, amount, rates, validateRates } from './catalog.js';
import { language } from './language.js';
import { salesTurn, number } from './sales.js';
import { defaults } from './public/reply.js';
import { createSales } from './sales-store.js';
const text = (m) => m.text?.body || m.interactive?.body.text;
const ask = (input, sales, previous, answer = 'What do you need?') =>
  salesTurn(
    { token: 'token', request: async () => Response.json({ answer, sales }) },
    defaults,
    { text: { body: input } },
    previous,
  );
const price = { action: 'price', language: 'en', complexity: 'simple', plan: 'business', extras: [] };

test('permanent package prices, add-ons, allowances and invalid estimates', () => {
  for (const [plan, value] of Object.entries({
    mini: 10000,
    portfolio: 10000,
    business: 15000,
    premium: 20000,
    lms: 30000,
  })) {
    const q = calculate({ plan });
    assert.equal(q.lo, value);
    assert.equal(q.hi, value);
    assert.equal(q.estimate, false);
  }
  const total = (plan, complexity, ...ids) =>
    calculate({ plan, complexity, extras: ids.map((id) => ({ id, qty: 1 })) });
  assert.equal(total('business', 'simple', 'booking', 'email').hi, 21000);
  assert.equal(total('business', 'moderate', 'booking').hi, 22200);
  assert.equal(total('premium', 'simple', 'booking', 'payments', 'admin').lo, 33500);
  assert.equal(total('lms', 'simple', 'login', 'admin').hi, 30000);
  assert.equal(total('store', 'advanced').review, true);
  assert.equal(amount(total('whatsapp', 'simple')), 'LKR 20,000–35,000');
  for (const plan of ['saas', 'constructor', 'ml']) assert.equal(total(plan, 'simple'), null);
  assert.equal(total('business', 'simple', 'unknown'), null);
  assert.equal(total('mini', 'simple', 'booking', 'booking'), null);
  assert.throws(() => validateRates({ ...rates, mini: [50, 100] }));
});
test('latest message controls language, including explicit switches and buttons', () => {
  assert.equal(language('What do you do?', 'si', 'si'), 'en');
  assert.equal(language('සිංහලෙන් කියන්න', 'en', 'en'), 'si');
  assert.equal(language('Please reply in Singlish', 'si', 'si'), 'singlish');
  assert.equal(language('Mata website ekak hadanna one', 'en', 'en'), 'singlish');
  assert.equal(language('Please use English', 'si', 'si'), 'en');
  assert.equal(language('Go ahead', 'si', 'en', true), 'si');
  assert.equal(language('ඔබේ මිල කීයද?', 'en', 'en'), 'si');
});
test('company facts and quotes never redirect, use informal language or invent a price', async () => {
  const unsafe = 'Visit our website https://omixelo.com/project and order for 100 LKR machan';
  const f = await ask('Who are your co-founders?', { action: 'chat' }, undefined, unsafe);
  for (const name of ['Isira', 'Themiya', 'Thuvishka', 'Harindu'])
    assert.match(text(f.result), new RegExp(name));
  const services = await ask('What do you do?', { action: 'chat' }, undefined, unsafe);
  assert.match(text(services.result), /stock/);
  const q = await ask('Price of a business website?', price, undefined, unsafe);
  assert.match(text(q.result), /LKR 15,000/);
  assert.equal(q.alert, undefined);
  assert.equal(q.result.interactive.action.buttons.length, 2);
  for (const t of [q, f, services])
    assert.doesNotMatch(text(t.result), /machan|https|omixelo.com|MySQL|100 LKR/i);
  const manual = await ask('Custom ML model?', { ...price, plan: 'unknown' });
  assert.equal(manual.lead.paused, true);
  assert.equal(manual.alert, 'Manual quote needed');
});
test('acceptance and order interest notify separately from explicit final submission', async () => {
  const q = await ask('How much for a business website?', price);
  const accepted = await ask(
    'I accept the price',
    { ...price, action: 'accept', scope: 'Salon site' },
    q.lead,
  );
  assert.equal(accepted.alert, 'Price accepted');
  assert.equal(accepted.lead.asking, 'name');
  assert.equal(accepted.lead.reference, undefined);
  assert.ok(!accepted.lead.paused);
  const full = { action: 'chat', name: 'Eva', business: 'Salon', budget: '20000', deadline: 'May' };
  const review = await ask('Eva, Salon, May, 20000', full, accepted.lead);
  assert.ok(review.lead.review);
  assert.equal(review.alert, undefined);
  assert.match(text(review.result), /15,000/);
  const ambiguous = await ask('maybe', { action: 'confirm' }, review.lead);
  assert.equal(ambiguous.lead.reference, undefined);
  const yes = await ask('yes', { action: 'confirm' }, ambiguous.lead);
  assert.equal(yes.alert, 'Order requested');
  assert.match(yes.lead.reference, /^OMX-/);
  const interest = await ask('I need a website', { action: 'discover' });
  assert.equal(interest.alert, 'Project interest');
  assert.ok(interest.lead.intake);
});
test('price objections, complaints, manual and human requests stop automation', async () => {
  for (const action of ['negotiate', 'decline', 'complaint', 'human', 'manual', 'cancel']) {
    const out = await ask('message', { action });
    assert.ok(out.alert);
    assert.equal(out.lead.paused, true);
  }
  const out = await ask('That is too expensive', { action: 'accept' });
  assert.equal(out.alert, 'Price negotiation');
});
test('signed delivery pipeline isolates customers, persists quotes, deduplicates alerts and resumes', async (t) => {
  const emails = [],
    answers = [];
  let calls = 0;
  const store = createSales({ YCLOUD_BRIDGE_TOKEN: 'secret' }, async (url, opts) => {
    const d = JSON.parse(opts.body);
    if (url.endsWith('/chat')) {
      calls++;
      assert.equal(d.format, 'sales');
      assert.ok(d.instruction.length <= 12000);
      return Response.json({
        answer: 'How can we help?',
        sales: { ...price, action: d.messages.at(-1) === 'accept' ? 'accept' : 'price' },
      });
    }
    assert.equal(url, 'https://omixelo.com/api/assistant/contact');
    emails.push(d);
    return Response.json({ sent: true });
  });
  t.after(() => store.close());
  const send = (id, s, from = '+12025550123', deliver = async (r) => answers.push(text(r))) =>
    store.handle(defaults, { to: number, id, from, text: { body: s } }, deliver);
  await send('1', 'Price?');
  const { card } = await store.admin({});
  await store.admin({
    action: 'card',
    version: 1,
    prices: { ...card.prices, business: [20000, 20000] },
  });
  await Promise.all([send('2', 'accept'), send('2', 'accept')]);
  await tick();
  assert.equal(emails.length, 1);
  assert.match(emails[0].message, /15,000/);
  assert.equal(emails[0].email, 'whatsapp-chat@omixelo.com');
  assert.equal(emails[0].confirmed, true);
  await send('3', 'too expensive');
  await send('4', 'hello');
  assert.equal(calls, 3);
  assert.equal(answers.length, 3);
  await send('5', 'Price?', '+12025550124');
  assert.match(answers.at(-1), /20,000/);
  const rows = (await store.admin({})).rows;
  assert.equal(rows.length, 2);
  const held = rows.find((r) => r.paused);
  assert.equal(held.turns.at(-1).sent, 'Held');
  await store.admin({ action: 'pause', id: held.id, paused: false });
  await send('6', 'Price?');
  assert.equal(calls, 5);
  assert.equal(emails.length, 2);
});
test('ambiguous email delivery is flagged and a rejected WhatsApp retry reuses its decision', async (t) => {
  let emails = 0,
    calls = 0;
  const store = createSales({ YCLOUD_BRIDGE_TOKEN: 'secret' }, async (url) => {
    if (url.endsWith('/chat')) {
      calls++;
      return Response.json({ sales: { action: 'order' }, answer: 'Hello' });
    }
    emails++;
    throw Error('timeout');
  });
  t.after(() => store.close());
  const msg = {
    id: 'one',
    from: '+12025550123',
    to: number,
    text: { body: 'I want to place an order' },
  };
  await assert.rejects(
    store.handle(defaults, msg, async () => {
      throw Object.assign(Error('rejected'), { rejected: true });
    }),
  );
  await store.handle(defaults, msg, async () => {});
  await tick();
  await store.flush();
  assert.equal(emails, 1);
  assert.equal(calls, 1);
  assert.equal((await store.admin({})).rows[0].alerts[0].status, 'Check delivery');
});

test('project interest is recognized in Sinhala, Singlish and direct English requests', async () => {
  for (const [s, lang] of [
    ['මට වෙබ් අඩවියක් ඕනේ', 'si'],
    ['Mata website ekak one', 'singlish'],
    ['Can you build me an online store?', 'en'],
  ]) {
    const out = await ask(s, { action: 'discover' });
    assert.equal(out.alert, 'Project interest');
    assert.equal(out.lead.lang, lang);
    assert.equal(out.lead.paused, undefined);
    assert.equal(out.lead.asking, 'scope');
  }
  assert.equal((await ask('මට වෙබ් අඩවියක් ඕනේ නැහැ', { action: 'chat' })).alert, undefined);
});
