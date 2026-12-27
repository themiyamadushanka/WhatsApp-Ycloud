import { decide, promptFor } from './public/reply.js';

export const pool = 'https://whresponse-gemini-tts.onrender.com/ycloud';
export async function respond(config, message, history, token, request, timeout = 2800) {
  const { input, ask, reply } = decide(config, message, history);
  let source = 'rules',
    result = reply;
  if (ask && token) {
    try {
      const response = await request(pool + '/chat', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(timeout),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({
          instruction: promptFor(config),
          messages: [...history.slice(-12), input.slice(0, 4096)],
        }),
      });
      if (!response.ok) throw new Error('Pool unavailable');
      const answer = (await response.json()).answer?.trim();
      if (!answer) throw new Error('Empty answer');
      result = { type: 'text', text: { body: answer.slice(0, 4000) } };
      source = 'gemini';
    } catch {
      source = 'backup';
      console.warn('Chat unavailable, using local rules');
    }
  }
  return { input, result, source };
}

// Keep short, independent conversations for each customer on each business number.
export function conversations(token, request) {
  const sessions = new Map(),
    pending = new Map();
  const expire = () => {
    for (const [id, session] of sessions) if (session.until <= Date.now()) sessions.delete(id);
  };
  setInterval(expire, 60000).unref();
  return function handle(config, message, deliver) {
    const id = JSON.stringify([
      message.to,
      message.from || message.fromUserId || message.fromParentUserId,
    ]);
    const previous = pending.get(id) || Promise.resolve();
    const next = previous
      .catch(() => {})
      .then(async () => {
        const session = sessions.get(id);
        const history = session?.config === config && session.until > Date.now() ? session.history : [];
        const { input, result, source } = await respond(config, message, history, token, request);
        if (!result) return;
        await deliver(result);
        console.log('YCloud accepted', result.type, source);
        if (sessions.size >= 2000) sessions.delete(sessions.keys().next().value);
        sessions.set(id, {
          config,
          until: Date.now() + 1800000,
          history: [
            ...history,
            input.slice(0, 4096),
            result.text?.body || result.interactive.body.text,
          ].slice(-12),
        });
      })
      .finally(() => {
        if (pending.get(id) === next) pending.delete(id);
      });
    pending.set(id, next);
    return next;
  };
}
