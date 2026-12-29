import { randomUUID } from 'node:crypto';
import { respond } from '../bot.js';
import { validSignature } from '../server.js';
import { decide } from '../public/reply.js';
import { check, balance, month } from './db.js';

export const api = 'https://api.ycloud.com/v2';
export const bodyOf = (m) => m?.text?.body || m?.interactive?.body?.text || '';

// A webhook URL selects a candidate credential, never the tenant by itself.
export async function receive({ db, box }, id, signature, raw) {
  const ch = await db.one(
    "SELECT c.*, b.active,b.config->>'ai' AS ai FROM desk.channel c JOIN desk.business b ON b.id=c.business WHERE c.id=$1",
    [id],
  );
  check(ch, 'Unknown channel', 404);
  const { secret } = box.open(ch.business + id, ch.credentials);
  check(validSignature(signature, raw, secret), 'Invalid signature', 401);
  const event = JSON.parse(raw),
    kind = ch.kind;
  if (event.type === kind + '.message.updated') {
    const m = event[kind + 'Message'];
    if (
      !m?.id ||
      m.from !== ch.address ||
      !['accepted', 'sent', 'delivered', 'read', 'failed'].includes(m.status)
    )
      return;
    await db.all(
      `UPDATE desk.job j SET delivery=$1,provider=$2,state='submitted',reason=null
 FROM desk.thread t WHERE j.thread=t.id AND t.channel=$3 AND j.business=$4
 AND (j.provider=$2 OR ($5::text = 'desk-' || j.id::text AND j.state IN ('sending','unknown')))
 AND (j.delivery IS NULL OR j.delivery='accepted' OR (j.delivery='sent' AND $1 IN ('delivered','read','failed')) OR (j.delivery='delivered' AND $1='read'))`,
      [m.status, m.id, id, ch.business, m.externalId || null],
    );
    return;
  }
  if (event.type !== kind + '.inbound_message.received') return;
  const m = event[kind + 'InboundMessage'];
  check(m?.id && m.type, 'Invalid message');
  if (
    m.to !== ch.address ||
    m.from === m.to ||
    ['system', 'reaction', 'request_welcome'].includes(m.type)
  )
    return;
  const customer = m.from || m.fromUserId || m.fromParentUserId;
  check(typeof customer === 'string' && customer.length > 0, 'Missing sender');
  const time = m.sendTime ? new Date(m.sendTime) : new Date();
  check(Number.isFinite(+time) && +time <= Date.now() + 300000, 'Invalid message timestamp');
  const input = decide({ options: [], triggers: '', fallback: '', ai: false }, m).input;
  // Do not persist attachment download URLs or full webhook metadata.
  const inbound = {
    type: m.type,
    from: m.from,
    text: m.text,
    button: m.button,
    interactive: m.interactive,
  };
  for (const type of ['image', 'video', 'document'])
    if (m[type]?.caption) inbound[type] = { caption: m[type].caption };
  await db.tx(async (tx) => {
    const t = await tx.one(
      `INSERT INTO desk.thread(id,business,channel,customer,last_in) VALUES ($1,$2,$3,$4,$5)
 ON CONFLICT(channel,customer) DO UPDATE SET customer=excluded.customer RETURNING id,manual`,
      [randomUUID(), ch.business, id, customer, time],
    );
    const reason = t.manual
      ? 'Human takeover'
      : !ch.active
        ? 'Business suspended'
        : !ch.enabled
          ? 'Channel paused'
          : ch.ai !== 'true'
            ? 'AI paused'
            : null;
    const added = await tx.one(
      `INSERT INTO desk.job(business,thread,event,inbound,content,state,reason)
 VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id`,
      [
        ch.business,
        t.id,
        'in:' + m.id,
        JSON.stringify(inbound),
        input.slice(0, 4096),
        reason ? 'held' : 'queued',
        reason,
      ],
    );
    if (!added) return;
    await tx.all('UPDATE desk.thread SET last_in=greatest(last_in,$2) WHERE id=$1', [t.id, time]);
    await tx.all('UPDATE desk.channel SET last_seen=now() WHERE id=$1', [id]);
  });
}

export function retrieve(notes, question, history = []) {
  const words = (s) =>
    new Set(
      s
        .toLowerCase()
        .match(/[\p{L}\p{N}\p{M}]+/gu)
        ?.filter((w) => w.length > 2) || [],
    );
  const current = words(question),
    prior = words(history.slice(-4).join(' '));
  const chunks = notes.split(/\n\s*\n/).flatMap((s) => s.match(/[\s\S]{1,900}/gu) || []);
  return chunks
    .map((text) => ({
      text,
      score: [...words(text)].reduce((n, w) => n + (current.has(w) ? 4 : prior.has(w) ? 1 : 0), 0),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((c) => c.text)
    .join('\n\n')
    .slice(0, 4000);
}

const joined = `SELECT j.*,t.manual,t.customer,t.last_in,c.kind,c.address,c.credentials,c.enabled,c.id channel,b.active,b.config,b.knowledge
 FROM desk.job j JOIN desk.thread t ON t.id=j.thread JOIN desk.channel c ON c.id=t.channel JOIN desk.business b ON b.id=j.business`;
const holdReason = (j) =>
  !j.active
    ? 'Business suspended'
    : !j.enabled
      ? 'Channel paused'
      : +new Date(j.last_in) < Date.now() - 86400000
        ? 'Reply window expired'
        : j.source === 'human'
          ? !j.manual
            ? 'AI resumed'
            : null
          : j.manual
            ? 'Human takeover'
            : !j.config.ai
              ? 'AI paused'
              : null;

async function claim({ db, token }) {
  return db.tx(async (tx) => {
    // A crash after dispatch is ambiguous. Never replay this send automatically.
    await tx.all(
      "UPDATE desk.job SET state='unknown',reason='Check provider before resending' WHERE state='sending' AND due<now()",
    );
    const j = await tx.one(
      joined +
        ` WHERE j.state IN ('queued','generating','ready') AND j.due<=now()
 AND NOT EXISTS (SELECT 1 FROM desk.job prev WHERE prev.thread=j.thread AND prev.id<j.id
 AND prev.state IN ('queued','generating','ready','sending'))
 ORDER BY j.id LIMIT 1 FOR UPDATE OF j SKIP LOCKED`,
    );
    if (!j) return null;
    const hold = async (reason) => {
      await tx.all("UPDATE desk.job SET state='held',reason=$2 WHERE id=$1", [j.id, reason]);
      await tx.all("DELETE FROM desk.credit WHERE job=$1 AND reason='reserved'", [j.id]);
      return { skip: true };
    };
    const reason = holdReason(j);
    if (reason) return hold(reason);
    j.lease = randomUUID();
    if (j.state === 'ready') {
      await tx.all(
        "UPDATE desk.job SET state='sending',lease=$2,due=now()+interval '30 seconds' WHERE id=$1",
        [j.id, j.lease],
      );
      return j;
    }
    if (!token) return hold('Gemini pool unavailable');
    if (j.attempts >= 3) return hold('Worker interrupted');
    if (j.state === 'queued') {
      await tx.one('SELECT id FROM desk.business WHERE id=$1 FOR UPDATE', [j.business]);
      if ((await balance(tx, j.business)) <= 0) return hold('No AI credits');
      await tx.all(
        "INSERT INTO desk.credit(business,month,amount,job,reason) VALUES($1,$2,-1,$3,'reserved')",
        [j.business, month(), j.id],
      );
    }
    await tx.all(
      "UPDATE desk.job SET state='generating',attempts=attempts+1,lease=$2,due=now()+interval '100 seconds' WHERE id=$1",
      [j.id, j.lease],
    );
    return j;
  });
}

async function generate({ db, token, request }, j) {
  const past = await db.all(
    `SELECT content,reply FROM desk.job WHERE business=$1 AND thread=$2 AND id<$3
 AND state='submitted' AND delivery IS DISTINCT FROM 'failed' AND created>now()-interval '30 minutes' ORDER BY id DESC LIMIT 6`,
    [j.business, j.thread, j.id],
  );
  const history = past.reverse().flatMap((p) => [p.content || '[Human agent joined]', bodyOf(p.reply)]);
  const config = { ...j.config, tenantContext: retrieve(j.knowledge, j.content, history) };
  const usage = [];
  const { result, source } = await respond(config, j.inbound, history, token, request, 65000, (u) =>
    usage.push(u),
  );
  await db.tx(async (tx) => {
    const current = await tx.one(
      "SELECT id FROM desk.job WHERE id=$1 AND lease=$2 AND state='generating' FOR UPDATE",
      [j.id, j.lease],
    );
    for (const u of usage)
      await tx.all('INSERT INTO desk.usage(business,job,input,output,total) VALUES($1,$2,$3,$4,$5)', [
        j.business,
        j.id,
        u?.input ?? null,
        u?.output ?? null,
        u?.total ?? null,
      ]);
    if (!current) return;
    if (source === 'gemini')
      await tx.all("UPDATE desk.credit SET reason='generation' WHERE job=$1", [j.id]);
    else await tx.all('DELETE FROM desk.credit WHERE job=$1', [j.id]);
    await tx.all('UPDATE desk.job SET state=$2,source=$3,reply=$4,reason=$5,due=now() WHERE id=$1', [
      j.id,
      result ? 'ready' : 'held',
      source,
      JSON.stringify(result),
      result ? null : 'No model answer',
    ]);
  });
}

async function deliver({ db, box, request }, j) {
  const messenger = j.kind === 'messenger';
  const to = j.customer.startsWith('+') || messenger ? { to: j.customer } : { recipient: j.customer };
  const payload = messenger
    ? { from: j.address, ...to, type: 'text', text: { body: bodyOf(j.reply).slice(0, 2000) } }
    : {
        from: j.address,
        ...to,
        ...j.reply,
        filterBlocked: true,
        filterUnsubscribed: true,
        externalId: 'desk-' + j.id,
      };
  let state = 'unknown',
    reason = 'Check provider before resending',
    provider = null;
  try {
    const { key } = box.open(j.business + j.channel, j.credentials);
    const res = await request(
      api + (messenger ? '/messenger/messages/sendDirectly' : '/whatsapp/messages'),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-Key': key },
        body: JSON.stringify(payload),
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      },
    );
    if (res.ok) {
      state = 'submitted';
      reason = null;
      provider = (await res.json().catch(() => null))?.id || null;
    } else if (res.status >= 400 && res.status < 500 && res.status !== 408) {
      state = 'failed';
      reason = 'YCloud HTTP ' + res.status;
    }
  } catch {}
  await db.all(
    `UPDATE desk.job SET state=$2,reason=$3,provider=$4,sent_at=now() WHERE id=$1 AND lease=$5 AND state='sending'`,
    [j.id, state, reason, provider, j.lease],
  );
}

export async function step(ctx) {
  const j = await claim(ctx);
  if (!j) return false;
  if (!j.skip) await (j.state === 'ready' ? deliver : generate)(ctx, j);
  return true;
}
export function startWorker(ctx) {
  let stopped = false;
  async function loop() {
    let busy = false;
    try {
      busy = await step(ctx);
    } catch (e) {
      console.error('Queue error', e.code || e.name);
    }
    if (!stopped) setTimeout(loop, busy ? 10 : 800);
  }
  loop();
  return () => {
    stopped = true;
  };
}
