import { createHmac, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { conversations } from './bot.js';
import { createSales } from './sales-store.js';
import { createStudio } from './studio.js';

function validSignature(header, raw, secret) {
  const match = /^t=(\d+),\s*s=([a-f0-9]{64})$/i.exec(header);
  if (!match) return false;
  const [, timestamp, signature] = match;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;

  const expected = createHmac('sha256', secret)
    .update(timestamp + '.')
    .update(raw)
    .digest();
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

async function sendReply(message, apiKey, request, reply) {
  const destination = message.from
    ? { to: message.from }
    : { recipient: message.fromUserId || message.fromParentUserId };

  const response = await request('https://api.ycloud.com/v2/whatsapp/messages', {
    method: 'POST',
    headers: { 'X-API-Key': apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: message.to,
      ...destination,
      ...reply,
      externalId: message.id,
      filterBlocked: true,
      filterUnsubscribed: true,
    }),
    signal: AbortSignal.timeout(4500),
  });
  await response.body?.cancel();
  if (!response.ok) {
    console.error('YCloud rejected reply, HTTP', response.status);
    throw Object.assign(new Error('Send failed'), { rejected: true });
  }
}

export function createBot(env = process.env, request = fetch, dial) {
  const { YCLOUD_API_KEY: key, YCLOUD_WEBHOOK_SECRET: secret, WHATSAPP_NUMBER: number } = env;
  // Share pending sends across concurrent retries. Keep successful IDs for 24 hours.
  const recent = new Map();

  const sales = createSales(env, request);
  const handle = conversations(env.YCLOUD_BRIDGE_TOKEN, request);
  const server = createServer(async (req, res) => {
    const finish = (status) => res.writeHead(status).end();
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({ status: 'ok', configured: Boolean(key && secret) }));
    }
    if (req.url !== '/webhook') {
      try {
        return await studio.serve(req, res);
      } catch {
        if (!res.headersSent) return finish(500);
        return res.end();
      }
    }
    if (req.method !== 'POST') return finish(405);
    if (!key || !secret) return finish(503);

    let event;
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 1024 * 1024) return finish(413);
        chunks.push(chunk);
      }
      const raw = Buffer.concat(chunks);
      if (!validSignature(req.headers['ycloud-signature'], raw, secret)) return finish(401);
      event = JSON.parse(raw);
    } catch {
      return finish(400);
    }

    if (!event?.id || !event.type) return finish(400);
    if (event.type !== 'whatsapp.inbound_message.received') return finish(204);
    const msg = event.whatsappInboundMessage;
    if (!msg?.id || !msg.type) return finish(400);
    if (['system', 'reaction', 'request_welcome'].includes(msg.type)) return finish(204);
    if (number && msg.to !== number) return finish(204);
    if (!msg.to || !(msg.from || msg.fromUserId || msg.fromParentUserId)) return finish(400);
    if (msg.from === msg.to) return finish(204);

    const id = msg.id;
    if (!recent.has(id)) {
      const config = studio.config();
      const route =
        msg.to === sales.number && sales.enabled && config.ai && env.SALES_DISABLED !== '1'
          ? sales.handle
          : handle;
      const send = route(config, msg, (reply) => sendReply(msg, key, request, reply))
        .then(() => {
          setTimeout(() => recent.delete(id), 86400000).unref();
        })
        .catch((error) => {
          recent.delete(id);
          console.error('Reply failed:', error.name);
          throw error;
        });
      recent.set(id, send);
    }
    try {
      await recent.get(id);
      return finish(204);
    } catch {
      return finish(502); // Let YCloud retry.
    }
  });
  server.once('close', () => sales.close());
  const studio = createStudio(server, env, request, dial, sales);
  return server;
}

if (import.meta.main) {
  const port = process.env.PORT || 3000;
  createBot({ SALES_FILE: '.sales.sqlite', BOT_FILE: '.bot.json', ...process.env }).listen(
    port,
    '0.0.0.0',
    () => console.log('Listening on port', port),
  );
}
