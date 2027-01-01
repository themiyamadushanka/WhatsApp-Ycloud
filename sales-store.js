import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { salesTurn, stages, number, start } from './sales.js';
import { catalog, addons, amount, rates, validateRates } from './catalog.js';
import { decide } from './public/reply.js';

function notice(phone, lead, reason, input, id) {
  const d = lead.details,
    q = lead.quote;
  const message = [
    'WhatsApp · ' + reason,
    'Customer ' + phone,
    /^\+\d{7,15}$/.test(phone) ? 'https://wa.me/' + phone.slice(1) : '',
    lead.reference,
    lead.paused ? 'AI paused. Please take over in WhatsApp.' : '',
    q &&
      [
        q.label,
        ...q.lines.map((x) => x.qty + ' × ' + x.label),
        q.estimate ? 'Estimate' : 'Quote',
        amount(q),
      ].join(' · '),
    ...Object.entries(d)
      .filter(([, v]) => v && v !== '—')
      .map(([k, v]) => k + ' — ' + v),
    'Latest customer message — ' + input.slice(0, 450),
    'https://whatsapp-ycloud.onrender.com/#sales',
  ]
    .filter(Boolean)
    .join('\n');
  return {
    visitor: lead.id,
    name: d.name || 'WhatsApp Customer',
    email: 'whatsapp-chat@omixelo.com',
    message: message.slice(0, 2200),
    requestId: id,
    confirmed: true,
  };
}

export function createSales(env, request) {
  const db = new DatabaseSync(env.SALES_FILE || ':memory:');
  const ctx = { token: env.YCLOUD_BRIDGE_TOKEN, request };
  const queue = new Map();
  db.exec(`PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS leads(id TEXT PRIMARY KEY,phone TEXT,active INTEGER,updated INTEGER,info TEXT);
 CREATE UNIQUE INDEX IF NOT EXISTS current_lead ON leads(phone) WHERE active=1;
 CREATE TABLE IF NOT EXISTS events(phone TEXT,id TEXT,lead TEXT,created INTEGER,input TEXT,reply TEXT,sent TEXT,PRIMARY KEY(phone,id));
 CREATE INDEX IF NOT EXISTS timeline ON events(lead,created);
 CREATE TABLE IF NOT EXISTS mail(id TEXT PRIMARY KEY,lead TEXT,kind TEXT,payload TEXT,status TEXT,attempts INTEGER DEFAULT 0,due INTEGER);
 CREATE TABLE IF NOT EXISTS card(version INTEGER PRIMARY KEY,prices TEXT);
 UPDATE mail SET status='Check delivery' WHERE status='Sending';
 UPDATE events SET sent='Check delivery' WHERE sent='Sending';`);
  const run = (sql, ...p) => db.prepare(sql).run(...p);
  const one = (sql, ...p) => db.prepare(sql).get(...p);
  const all = (sql, ...p) => db.prepare(sql).all(...p);
  run('INSERT OR IGNORE INTO card VALUES(1,?)', JSON.stringify(rates));
  function card() {
    const c = one('SELECT * FROM card ORDER BY version DESC LIMIT 1');
    return { version: c.version, prices: JSON.parse(c.prices) };
  }
  function serial(phone, fn) {
    const next = (queue.get(phone) || Promise.resolve())
      .catch(() => {})
      .then(fn)
      .finally(() => {
        if (queue.get(phone) === next) queue.delete(phone);
      });
    queue.set(phone, next);
    return next;
  }
  let sending = false,
    closed = false;
  async function flush() {
    if (sending || closed) return;
    const item = one(
      "SELECT * FROM mail WHERE status='Pending' AND due<=? ORDER BY due LIMIT 1",
      Date.now(),
    );
    if (!item) return;
    sending = true;
    run("UPDATE mail SET status='Sending',attempts=attempts+1 WHERE id=?", item.id);
    let status = 'Check delivery';
    try {
      const res = await request('https://omixelo.com/api/assistant/contact', {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json', Origin: 'https://omixelo.com' },
        body: item.payload,
        signal: AbortSignal.timeout(15000),
      });
      const result = await res.json().catch(() => null);
      if (res.ok && result?.sent === true) status = 'Sent';
      else if (
        result?.sent === false ||
        res.status === 429 ||
        (res.status >= 400 && res.status < 500 && res.status !== 408)
      )
        status =
          item.attempts < 2 && (res.status === 429 || res.status >= 500 || res.ok)
            ? 'Pending'
            : 'Failed';
    } catch {}
    sending = false;
    if (closed) return;
    run(
      'UPDATE mail SET status=?,due=? WHERE id=?',
      status,
      Date.now() + 30000 * (item.attempts + 1),
      item.id,
    );
    console.log('Sales email', item.kind, status);
    void flush();
  }
  const timer = setInterval(() => void flush(), 10000);
  timer.unref();
  function save(phone, lead) {
    run(
      'INSERT INTO leads VALUES(?,?,1,?,?) ON CONFLICT(id) DO UPDATE SET info=excluded.info,updated=excluded.updated',
      lead.id,
      phone,
      Date.now(),
      JSON.stringify(lead),
    );
  }
  async function processMessage(config, message, phone, deliver) {
    let event = one('SELECT * FROM events WHERE phone=? AND id=?', phone, message.id);
    if (!event) {
      const row = one('SELECT * FROM leads WHERE phone=? AND active=1', phone);
      const current = row ? JSON.parse(row.info) : start();
      const history = all(
        "SELECT input,reply FROM events WHERE lead=? AND sent='Sent' AND created>? ORDER BY rowid DESC LIMIT 6",
        current.id,
        Date.now() - 1800000,
      )
        .reverse()
        .flatMap(({ input, reply }) => {
          const m = JSON.parse(reply);
          return [input, m.text?.body || m.interactive.body.text];
        });
      const out = current.paused
        ? { lead: current, input: decide(config, message).input.slice(0, 4096) }
        : await salesTurn(ctx, config, message, current, history, card());
      const { lead, input, result, alert, archive } = out;
      // One transaction per incoming message. A delivery retry reuses the saved decision and outbox ID.
      db.exec('BEGIN IMMEDIATE');
      try {
        if (archive) run('UPDATE leads SET active=0 WHERE id=?', archive.id);
        save(phone, lead);
        run(
          'INSERT INTO events VALUES(?,?,?,?,?,?,?)',
          phone,
          message.id,
          lead.id,
          Date.now(),
          input,
          JSON.stringify(result || null),
          result ? 'Ready' : 'Held',
        );
        if (alert) {
          const id = randomUUID();
          run(
            "INSERT INTO mail(id,lead,kind,payload,status,due) VALUES(?,?,?,?,'Pending',?)",
            id,
            lead.id,
            alert,
            JSON.stringify(notice(phone, lead, alert, input, id)),
            Date.now(),
          );
        }
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
      void flush();
      event = one('SELECT * FROM events WHERE phone=? AND id=?', phone, message.id);
    }
    if (event.sent !== 'Ready') return;
    run("UPDATE events SET sent='Sending' WHERE phone=? AND id=?", phone, message.id);
    try {
      await deliver(JSON.parse(event.reply));
      run("UPDATE events SET sent='Sent' WHERE phone=? AND id=?", phone, message.id);
      console.log('YCloud accepted sales reply');
    } catch (e) {
      run(
        'UPDATE events SET sent=? WHERE phone=? AND id=?',
        e.rejected ? 'Ready' : 'Check delivery',
        phone,
        message.id,
      );
      throw e;
    }
  }
  function overview() {
    const rows = all('SELECT * FROM leads ORDER BY updated DESC LIMIT 300').map(
      ({ id, phone, info, updated, active }) => {
        const lead = JSON.parse(info);
        return {
          ...lead,
          phone,
          updated,
          active,
          price: lead.quote ? amount(lead.quote) : '',
          alerts: all('SELECT id,kind,status FROM mail WHERE lead=?', id),
          turns: all('SELECT input,reply,sent FROM events WHERE lead=? ORDER BY rowid DESC LIMIT 6', id)
            .reverse()
            .map((t) => {
              const m = JSON.parse(t.reply);
              return { ...t, reply: m?.text?.body || m?.interactive?.body?.text };
            }),
        };
      },
    );
    return {
      rows,
      stages,
      card: card(),
      labels: Object.fromEntries(
        [...Object.entries(catalog), ...Object.entries(addons).map(([k, v]) => ['extra_' + k, v])].map(
          ([k, [label, min, max]]) => [k, { label, range: min !== max }],
        ),
      ),
    };
  }
  async function admin(d) {
    if (d.action === 'card') {
      if (d.version !== card().version) throw Error('Refresh to load newer prices');
      run('INSERT INTO card VALUES(?,?)', d.version + 1, JSON.stringify(validateRates(d.prices)));
    } else if (d.action === 'retry') {
      if (
        !run(
          "UPDATE mail SET status='Pending',attempts=0,due=? WHERE id=? AND status IN ('Failed','Check delivery')",
          Date.now(),
          d.id,
        ).changes
      )
        throw Error('Email is not pending review');
      void flush();
    } else if (d.action === 'stage' || d.action === 'pause') {
      const row = one('SELECT phone FROM leads WHERE id=? AND active=1', d.id);
      if (!row) throw Error('Unknown request');
      await serial(row.phone, async () => {
        const r = one('SELECT info FROM leads WHERE id=? AND active=1', d.id);
        if (!r) throw Error('Request changed');
        const lead = JSON.parse(r.info);
        if (d.action === 'pause' && typeof d.paused === 'boolean') {
          lead.paused = d.paused;
          lead.review = null;
          if (!lead.paused && lead.stage === 'Human')
            lead.stage = lead.reference ? 'Requested' : lead.quote ? 'Quoted' : 'Interested';
        } else if (d.action === 'stage' && stages.includes(d.stage)) {
          lead.stage = d.stage;
          if (d.stage === 'Human') lead.paused = true;
        } else throw Error('Invalid update');
        save(row.phone, lead);
      });
    }
    return overview();
  }
  return {
    admin,
    flush,
    enabled: !!ctx.token,
    number,
    handle(config, msg, deliver) {
      const phone = msg.from || msg.fromUserId || msg.fromParentUserId;
      return serial(phone, () => processMessage(config, msg, phone, deliver));
    },
    preview: (config, message, lead, history) => salesTurn(ctx, config, message, lead, history, card()),
    close() {
      closed = true;
      clearInterval(timer);
      db.close();
    },
  };
}
