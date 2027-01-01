import { createHash, timingSafeEqual, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import WebSocket, { WebSocketServer } from 'ws';
import { defaults, validate, promptFor, attachmentTypes } from './public/reply.js';
import { pool, respond } from './bot.js';

const files = new Map(
  ['index.html', 'studio.css', 'studio.js', 'reply.js', 'voice.js', 'mic.js', 'pattern.svg'].map(
    (file) => [file === 'index.html' ? '/' : '/' + file, new URL('./public/' + file, import.meta.url)],
  ),
);
const types = { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml' };
const digest = (s) => createHash('sha256').update(s).digest();
const random = () => randomBytes(32).toString('hex');

function startConfig(env) {
  const value =
    env.BOT_FILE && existsSync(env.BOT_FILE) ? readFileSync(env.BOT_FILE, 'utf8') : env.BOT_CONFIG;
  if (!value) return defaults;
  const c = JSON.parse(value);
  if (validate(c)) throw new Error('Invalid bot settings');
  return c;
}

export function createStudio(
  server,
  env,
  request,
  dial = (url, opts) => new WebSocket(url, opts),
  sales,
) {
  let current = startConfig(env);
  const password = env.ADMIN_PASSWORD
    ? digest(env.ADMIN_PASSWORD)
    : Buffer.from(env.STUDIO_PASSWORD_SHA256 || '', 'hex');
  const token = env.YCLOUD_BRIDGE_TOKEN;
  const links = new Map();
  let nextMail = 0;
  const sessions = new Map(),
    tickets = new Map(),
    attempts = new Map();
  const limited = (name, count) => {
    let slot = attempts.get(name);
    if (!slot || slot.until < Date.now()) {
      if (attempts.size >= 2000) attempts.delete(attempts.keys().next().value);
      attempts.set(name, (slot = { n: 0, until: Date.now() + 60000 }));
    }
    return ++slot.n > count;
  };
  const session = (req) => req.headers.cookie?.match(/(?:^|; )studio=([a-f0-9]{64})(?:;|$)/)?.[1];
  const auth = (req) => sessions.get(session(req)) > Date.now();

  const wss = new WebSocketServer({ noServer: true, maxPayload: 8192, perMessageDeflate: false });
  server.on('upgrade', (req, socket, head) => {
    const ticket = req.headers['sec-websocket-protocol'];
    const access = tickets.get(ticket);
    if (
      !access ||
      access.until < Date.now() ||
      access.session !== session(req) ||
      !auth(req) ||
      req.url !== '/voice' ||
      !['https://' + req.headers.host, 'http://' + req.headers.host].includes(req.headers.origin) ||
      wss.clients.size
    )
      return socket.destroy();
    tickets.delete(ticket);
    wss.handleUpgrade(req, socket, head, (client) => {
      const remote = dial(pool.replace('https:', 'wss:') + '/live', {
        headers: { authorization: 'Bearer ' + token },
        handshakeTimeout: 30000,
        perMessageDeflate: false,
      });
      const stop = () => client.close(1011, 'Voice pool unavailable');
      let ready = false,
        bytes = 0;
      const timer = setTimeout(() => client.close(1000, 'Demo ended'), 180000);
      client.on('error', () => client.terminate());
      client.on('close', () => {
        clearTimeout(timer);
        remote.close();
      });
      remote.on('error', stop);
      remote.on('close', (code) => client.close(code === 1000 ? 1000 : 1011));
      client.on('message', (data, binary) => {
        if (!ready || !binary || data.length % 2 || (bytes += data.length) > 6000000)
          return client.close(1008);
        if (remote.readyState === 1 && remote.bufferedAmount < 64000) remote.send(data);
      });
      remote.on('message', (data, binary) => {
        if (client.readyState !== 1) return;
        if (client.bufferedAmount > 300000) return stop();
        if (binary) return client.send(data);
        try {
          const e = JSON.parse(data);
          if (e.event_type === 'prepared')
            remote.send(JSON.stringify({ event_type: 'activate', instruction: access.prompt }));
          if (e.event_type === 'resume_needed') remote.send('{"event_type":"resume"}');
          if (e.event_type === 'ready') ready = true;
          if (['ready', 'output.interrupted', 'output.transcript.delta'].includes(e.event_type))
            client.send(
              JSON.stringify({
                event: e.event_type,
                text: e.text,
                source: e.source,
                id: e.transcript_id,
              }),
            );
        } catch {
          stop();
        }
      });
    });
  });

  async function serve(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    );
    const json = (status, value) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(value));
    };
    if (['GET', 'HEAD'].includes(req.method) && files.has(req.url)) {
      const file = files.get(req.url);
      res.writeHead(200, { 'Content-Type': types[file.pathname.split('.').pop()] + '; charset=utf-8' });
      return res.end(readFileSync(file));
    }
    if (req.method !== 'POST' || req.headers['x-studio'] !== '1') return json(404, {});
    const cookie = (id) =>
      res.setHeader(
        'Set-Cookie',
        'studio=' +
          id +
          '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
          (id ? 28800 : 0) +
          (env.RENDER || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''),
      );
    if (req.url === '/api/logout') {
      sessions.delete(session(req));
      cookie('');
      return json(200, {});
    }
    const status = () =>
      json(200, {
        config: current,
        gemini: Boolean(token),
        temporary: !!env.RENDER && !env.BOT_FILE?.startsWith('/var/data/'),
      });
    // Owner links never use a client-supplied address or Host header.
    if (req.url === '/api/access') {
      if (password.length !== 32 || env.RENDER_SERVICE_ID !== 'srv-dcohcbss728c7394tst0')
        return json(403, { error: 'Email access is only available on the original Studio.' });
      if (Date.now() < nextMail)
        return json(429, { error: 'Check the company inbox or try again in one minute.' });
      nextMail = Date.now() + 60000;
      const code = random(),
        key = digest(code).toString('hex');
      for (const [k, expiry] of links) if (expiry < Date.now()) links.delete(k);
      links.set(key, Date.now() + 600000);
      try {
        const r = await request('https://omixelo.com/api/assistant/contact', {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(15000),
          headers: { 'Content-Type': 'application/json', Origin: 'https://omixelo.com' },
          body: JSON.stringify({
            visitor: randomUUID(),
            requestId: randomUUID(),
            confirmed: true,
            name: 'Omixelo Studio',
            email: 'whatsapp-chat@omixelo.com',
            message:
              'Private Studio sign-in. Only open this link if you requested access. It expires in 10 minutes. Please do not forward it.\n\nhttps://whatsapp-ycloud.onrender.com/#access=' +
              code,
          }),
        });
        if (r.ok && (await r.json()).sent === true) return json(200, { sent: true });
      } catch {}
      links.delete(key);
      return json(502, { error: 'Could not send the link. Try again in a minute.' });
    }
    if (req.url === '/api/login' || req.url === '/api/redeem') {
      const ip = req.headers['x-forwarded-for']?.split(',').at(-1).trim() || req.socket.remoteAddress;
      if (limited(ip, 12)) return json(429, { error: 'Try again in one minute.' });
      const supplied = digest(req.headers.authorization || '');
      if (req.url === '/api/redeem') {
        const key = supplied.toString('hex');
        if (!(links.get(key) > Date.now()))
          return json(401, { error: 'This link expired or has already been used. Request a new one.' });
        links.delete(key);
      } else if (password.length !== 32 || !timingSafeEqual(password, supplied))
        return json(401, { error: 'Check your studio password.' });
      const id = random();
      if (sessions.size >= 20) sessions.delete(sessions.keys().next().value);
      sessions.set(id, Date.now() + 28800000);
      cookie(id);
      if (token && env.RENDER)
        request(pool.split('/ycloud')[0] + '/healthz', {
          method: 'HEAD',
          signal: AbortSignal.timeout(45000),
        }).catch(() => {});
      return status();
    }
    if (!auth(req) && req.url === '/api/status') return json(200, {});
    if (!auth(req)) return json(401, { error: 'Sign in to use your Gemini pool or publish.' });
    if (req.url === '/api/status') return status();
    if (limited('studio', 60)) return json(429, { error: 'Please slow down.' });
    let data;
    try {
      let n = 0;
      const chunks = [];
      for await (const part of req) {
        if ((n += part.length) > 100000) return json(413, { error: 'Draft too large.' });
        chunks.push(part);
      }
      data = JSON.parse(Buffer.concat(chunks));
    } catch {
      return json(400, { error: 'Invalid request.' });
    }
    if (req.url === '/api/sales') {
      try {
        return json(200, await sales.admin(data));
      } catch (e) {
        return json(400, { error: e.code ? 'Cannot load sales' : e.message });
      }
    }
    const c = data?.config;
    const error = validate(c);
    if (error) return json(400, { error });
    if (req.url === '/api/publish') {
      if (env.BOT_FILE) {
        writeFileSync(env.BOT_FILE + '.new', JSON.stringify(c), { mode: 0o600 });
        renameSync(env.BOT_FILE + '.new', env.BOT_FILE);
      }
      current = c;
      return status();
    }
    if (req.url === '/api/voice') {
      if (!token || wss.clients.size)
        return json(503, { error: 'Voice unavailable or already in use.' });
      const ticket = random();
      tickets.set(ticket, {
        prompt: promptFor(c, true),
        session: session(req),
        until: Date.now() + 20000,
      });
      setTimeout(() => tickets.delete(ticket), 21000).unref();
      return json(200, { ticket });
    }
    if (req.url === '/api/chat') {
      const { history, input = '', button, attachment } = data;
      if (
        !Array.isArray(history) ||
        history.length > 12 ||
        history.length % 2 ||
        !history.every((t) => typeof t === 'string' && t.trim() && t.length <= 4096) ||
        typeof input !== 'string' ||
        (attachment ? !attachmentTypes.includes(attachment) || !!input || !!button : !input.trim()) ||
        input.length > 4096
      )
        return json(400, { error: 'Invalid chat.' });
      const message = attachment
        ? { type: attachment }
        : button
          ? { button: { payload: button, text: input } }
          : { text: { body: input } };
      if (data.sales && token && c.ai && !attachment) {
        // Previews never enter live conversation storage or send email.
        const out = await sales.preview(c, message, data.lead ?? undefined, history);
        return json(200, out);
      }
      return json(200, await respond(c, message, history, token, request));
    }
    return json(404, {});
  }
  return { serve, config: () => current };
}
