import { defaults, menu, decide, validate } from './reply.js';
import { startVoice } from './voice.js';

const $ = (id) => document.getElementById(id);
const icons = {
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3m-4 4v3',
  dots: 'M5 12h.5m6.3 0h.5m6.3 0h.5',
  list: 'M8 5h13M8 12h13M8 19h13M3 5h.5M3 12h.5M3 19h.5',
  tune: 'M3 7h6m4 0h8M3 17h10m4 0h4M9 4v6h4V4zM13 14v6h4v-6z',
  upload: 'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',
  mic: 'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 11v1a7 7 0 0 0 14 0v-1m-7 8v3',
  chat: 'M21 11.5a9 9 0 0 1-13.1 8L3 21l1.4-5A9 9 0 1 1 21 11.5Z',
  send: 'M3 3l18 9-18 9 3-9zM6 12h15',
  check: 'M4 12l5 5L20 6',
  restart: 'M4 5v6h6M4 11a8 8 0 1 1 2 7',
  down: 'M6 9l6 6 6-6',
  reply: 'M9 5 3 11l6 6v-4c6 0 9 1 12 6-1-8-5-10-12-10Z',
};
const icon = (name) =>
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' +
  (name === 'dots' ? 3.3 : 1.8) +
  '" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  icons[name] +
  '"/></svg>';
document.querySelectorAll('[data-icon]').forEach((el) => (el.innerHTML = icon(el.dataset.icon)));
function el(tag, cls, label = '') {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = label;
  return node;
}
let c = structuredClone(defaults),
  state,
  edited = false,
  timer,
  generation = 0,
  history = [],
  previewLead,
  call,
  muted;
function notify(s) {
  clearTimeout(timer);
  $('toast').textContent = s;
  $('toast').hidden = false;
  timer = setTimeout(() => ($('toast').hidden = true), 4500);
}
async function api(path, body = {}, credential) {
  const r = await fetch('/api/' + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-studio': '1',
      ...(credential ? { Authorization: credential } : {}),
    },
    body: JSON.stringify(body),
  });
  const v = await r.json();
  if (!r.ok) {
    if (r.status === 401 && state) {
      state = null;
      status();
    }
    throw Error(v.error || 'Request failed. Please retry.');
  }
  return v;
}
function requireSignIn() {
  if (state) return true;
  $('access').focus();
  return false;
}
function status() {
  document.body.classList.toggle('guest', !state);
  $('env').textContent = state
    ? state.config.ai && state.gemini
      ? 'WhatsApp AI on'
      : 'WhatsApp AI off'
    : 'Preview mode';
  $('login').querySelector('span').textContent = state ? 'Sign out' : 'Sign in';
  $('load').disabled = !state;
  $('mode').textContent = state?.gemini && c.ai ? 'Gemini chat' : 'Local preview';
  if (!$('voicebox').hidden) $('mode').textContent = 'Gemini Live';
  $('presence').textContent = state?.gemini && c.ai ? 'Gemini chat' : 'WhatsApp preview';
}
function restore(value) {
  const error = validate(value);
  if (error) return notify(error);
  c = structuredClone(value);
  for (const k of ['welcome', 'business', 'instructions', 'triggers', 'fallback']) $(k).value = c[k];
  $('ai').checked = c.ai;
  drawButtons();
  refresh();
}
function refresh(change = false) {
  if (change) {
    edited = true;
    $('draft').textContent = 'Draft saved on this device · Unpublished changes';
    try {
      localStorage.setItem('omixelo.draft', JSON.stringify({ ...c, version: 2 }));
    } catch {
      $('draft').textContent = 'Changes in this tab only';
    }
  }
  $('count').textContent = c.welcome.length + ' / 1024';
  $('amount').textContent = c.options.length + ' / 3';
  $('name').textContent = c.business;
  document.querySelector('.avatar').textContent = Array.from(c.business)[0]?.toUpperCase() || 'O';
  status();
  restart();
}
for (const k of ['welcome', 'business', 'instructions', 'triggers', 'fallback', 'ai']) {
  $(k).oninput = () => {
    c[k] = k === 'ai' ? $(k).checked : $(k).value;
    refresh(true);
  };
}
$('agent').onclick = () => panel(true);
$('buttons').onclick = () => panel(false);
function panel(settings) {
  $('buttons').classList.toggle('selected', !settings);
  $('agent').classList.toggle('selected', settings);
  $('editor').hidden = settings;
  $('settings').hidden = !settings;
}
function drawButtons(open = -1) {
  $('options').replaceChildren();
  c.options.forEach((opt, i) => {
    const box = el('div', 'option' + (i === open ? ' open' : ''));
    const btn = el('button', 'choice');
    btn.innerHTML =
      '<span class="count">' + (i + 1) + '</span><b></b><span class="spacer"></span>' + icon('down');
    btn.setAttribute('aria-expanded', String(i === open));
    const title = btn.querySelector('b');
    title.textContent = opt.title || 'New button';
    btn.onclick = () => drawButtons(i === open ? -1 : i);
    box.append(btn);
    if (i === open) {
      const fields = el('div', 'fields');
      for (const [key, label, max] of [
        ['title', 'Button label', 20],
        ['answer', 'Business facts and backup reply', 1400],
        ['keywords', 'Other keywords · comma separated', 240],
      ]) {
        const field = el(key === 'answer' ? 'textarea' : 'input', '');
        field.id = 'option-' + key;
        field.value = opt[key];
        field.maxLength = max;
        if (key === 'answer') field.rows = 4;
        field.oninput = () => {
          opt[key] = field.value;
          if (key === 'title') title.textContent = opt.title || 'New button';
          refresh(true);
        };
        const caption = el('label', '', label);
        caption.htmlFor = field.id;
        fields.append(caption, field);
      }
      const remove = el('button', '', 'Remove button');
      remove.onclick = () => {
        c.options.splice(i, 1);
        drawButtons();
        refresh(true);
      };
      fields.append(remove);
      box.append(fields);
    }
    $('options').append(box);
  });
  $('add').hidden = c.options.length >= 3;
}
$('add').onclick = () => {
  c.options.push({ id: crypto.randomUUID(), title: '', keywords: '', answer: '' });
  drawButtons(c.options.length - 1);
  refresh(true);
  $('option-title').focus();
};

const feed = $('feed');
function append(node) {
  feed.append(node);
  feed.scrollTop = feed.scrollHeight;
}
function bubble(s, mine = false) {
  const b = el('div', 'bubble' + (mine ? ' me' : ''), s);
  b.append(el('time', '', new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })));
  return b;
}
function display(result) {
  if (result.text) return append(bubble(result.text.body));
  const group = el('div', 'menu');
  group.append(bubble(result.interactive.body.text));
  for (const { reply } of result.interactive.action.buttons) {
    const btn = el('button', '');
    btn.innerHTML = icon('reply');
    btn.append(document.createTextNode(reply.title || 'New button'));
    btn.onclick = () => send(reply.title, reply.id);
    group.append(btn);
  }
  append(group);
}
function restart() {
  generation++;
  $('composer').querySelector('button').disabled = false;
  feed.replaceChildren();
  history = [];
  previewLead = undefined;
  append(el('div', 'day', 'Today'));
  if (state?.gemini && c.ai) {
    append(el('div', 'meta', 'Sample menu · Type a message or tap a button'));
  } else {
    history = ['menu', c.welcome];
    append(bubble('menu', true));
  }
  display(menu(c));
}
$('restart').onclick = restart;
async function send(input, button) {
  const submit = $('composer').querySelector('button');
  if (!input.trim() || submit.disabled) return;
  if (validate(c)) return notify(validate(c));
  const epoch = generation;
  submit.disabled = true;
  $('message').value = '';
  append(bubble(input, true));
  const wait = el('div', 'meta', 'Typing…');
  append(wait);
  try {
    const msg = button ? { button: { payload: button, text: input } } : { text: { body: input } };
    let { reply: result, ask } = decide(c, msg, history);
    if (ask && !state) {
      append(el('div', 'meta', 'Sign in to try Gemini. Showing local rules.'));
    }
    if (ask && state) {
      const data = await api('chat', {
        config: c,
        input,
        button,
        history,
        sales: true,
        lead: previewLead,
      });
      if (epoch !== generation) return;
      previewLead = data.lead;
      if (data.alert) append(el('div', 'meta', 'Preview only · ' + data.alert + ' · No email sent'));
      result = data.result;
      if (!data.lead && data.source !== 'gemini')
        append(el('div', 'meta', 'Gemini unavailable · Using local rules'));
    }
    if (result) {
      display(result);
      history = [...history, input, result.text?.body || result.interactive.body.text].slice(-12);
    } else append(el('div', 'meta', 'No repeat reply · Waiting for a team member'));
  } catch (e) {
    notify(e.message);
  } finally {
    wait.remove();
    if (epoch === generation) submit.disabled = false;
  }
}
$('composer').onsubmit = (e) => {
  e.preventDefault();
  send($('message').value);
};
$('more').onclick = () => ($('actions').hidden = !$('actions').hidden);
document.addEventListener('click', (e) => {
  if (!e.target.closest('#more')) $('actions').hidden = true;
});
$('backup').onclick = () => {
  const link = el('a', '');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(c, null, 2)], { type: 'application/json' }));
  link.download = 'agent-settings.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(JSON.stringify(c));
    notify('Copied. Save as BOT_CONFIG in Render to survive redeploys.');
  } catch {
    notify('Clipboard unavailable. Export settings instead.');
  }
};
$('import').onclick = () => $('file').click();
$('file').onchange = async () => {
  try {
    const data = JSON.parse(await $('file').files[0].text());
    if (validate(data)) throw Error();
    restore(data);
    refresh(true);
  } catch {
    notify('Choose a valid settings file.');
  }
  $('file').value = '';
};
$('reset').onclick = () => {
  if (confirm('Replace this draft with the example?')) {
    restore(defaults);
    refresh(true);
  }
};
$('load').onclick = async () => {
  try {
    state = await api('status');
    restore(state.config);
    edited = false;
    localStorage.removeItem('omixelo.draft');
    $('draft').textContent = 'Published settings loaded';
  } catch (e) {
    notify(e.message);
  }
};
$('login').onclick = async () => {
  if (!state) return requireSignIn();
  call?.close();
  try {
    await api('logout');
    localStorage.removeItem('omixelo.draft');
    location.reload();
  } catch (e) {
    notify(e.message);
  }
};
$('access').onclick = async () => {
  const b = $('access');
  b.disabled = true;
  $('accessNote').textContent = 'Sending…';
  try {
    await api('access');
    $('accessNote').textContent = 'Check the company inbox. Open the link within 10 minutes.';
    b.textContent = 'Send again';
    setTimeout(() => (b.disabled = false), 60000);
  } catch (e) {
    $('accessNote').textContent = e.message;
    b.disabled = false;
  }
};
$('publish').onclick = () => {
  if (!requireSignIn()) return;
  if (validate(c)) return notify(validate(c));
  $('notice').textContent =
    'This updates replies on connected numbers. ' +
    (c.ai ? 'Gemini will process customer text and button selections. ' : '') +
    (state.temporary
      ? 'Free Render storage resets on restart. Use “Copy for Render” and set BOT_CONFIG to keep these settings.'
      : '');
  $('confirm').showModal();
};
$('back').onclick = () => $('confirm').close();
$('apply').onclick = async () => {
  $('confirm').close();
  try {
    state = await api('publish', { config: c });
    status();
    edited = false;
    $('draft').textContent = state.temporary
      ? 'Published · Back up settings before a Render restart.'
      : 'Published to WhatsApp';
    notify('Changes published.');
  } catch (e) {
    notify(e.message);
  }
};

$('voice').onclick = () => switchMode(true);
$('chat').onclick = () => switchMode(false);
function switchMode(voice) {
  if (!voice) call?.close();
  $('voicebox').hidden = !voice;
  $('chatbox').hidden = voice;
  $('voice').classList.toggle('selected', voice);
  $('chat').classList.toggle('selected', !voice);
  $('mode').textContent = voice
    ? 'Gemini Live'
    : state?.gemini && c.ai
      ? 'Gemini chat'
      : 'Local preview';
}
for (const h of [14, 28, 42, 22, 50, 65, 43, 28, 44, 20, 12]) {
  const bar = el('i', '');
  bar.style.height = h + 'px';
  bar.style.animationDelay = -h / 45 + 's';
  $('wave').append(bar);
}
const lines = $('transcript');
$('mute').onclick = () => {
  muted = !muted;
  call.mute(muted);
  $('mute').textContent = muted ? 'Unmute' : 'Mute';
};
$('call').onclick = async () => {
  if (call) return call.close();
  if (!requireSignIn()) return;
  if (validate(c)) return notify(validate(c));
  lines.replaceChildren();
  $('call').disabled = true;
  $('callstate').textContent = 'Connecting…';
  $('callhint').textContent = 'Allow your microphone to start a Gemini Live test.';
  function finish(reason) {
    call = null;
    $('voicebox').classList.remove('active');
    $('callstate').textContent = reason;
    $('callhint').textContent = 'Microphone off';
    $('call').querySelector('span').textContent = 'Start voice test';
    $('mute').hidden = true;
  }
  call = await startVoice(
    async () => (await api('voice', { config: c })).ticket,
    (e) => {
      if (e.event === 'ready') {
        $('callstate').textContent = 'Listening';
        $('callhint').textContent = 'Ask a question. You can interrupt at any time.';
      }
      if (e.text) {
        const key = e.id || e.source;
        if (!lines.lastChild || lines.lastChild.key !== key) {
          const p = el('p', '', e.source === 'user' ? 'You · ' : 'Agent · ');
          p.key = key;
          lines.append(p);
        }
        lines.lastChild.append(document.createTextNode(e.text));
        lines.scrollTop = lines.scrollHeight;
      }
    },
    finish,
  );
  $('call').disabled = false;
  if (call) {
    if ($('voicebox').hidden) return call.close();
    muted = false;
    $('mute').textContent = 'Mute';
    $('mute').hidden = false;
    $('voicebox').classList.add('active');
    $('call').querySelector('span').textContent = 'End call';
  }
};
window.addEventListener('pagehide', () => call?.close());
restore(defaults);
try {
  const draft = JSON.parse(localStorage.getItem('omixelo.draft'));
  if (draft && !validate(draft)) {
    const { version, ...settings } = draft;
    if (!version) settings.ai = defaults.ai;
    restore(settings);
    edited = true;
    $('draft').textContent = 'Device draft loaded · Check before publishing';
  }
} catch {}
window.addEventListener('hashchange', () => {
  if (location.hash.startsWith('#access=')) location.reload();
});
const access = location.hash.match(/^#access=([a-f0-9]{64})$/)?.[1];
if (access) window.history.replaceState(null, '', location.pathname);
(access ? api('redeem', {}, access) : api('status'))
  .then((data) => {
    if (!data.config) return;
    if (location.hash === '#sales') queueMicrotask(() => showSales());
    state = data;
    if (!edited) restore(state.config);
    else refresh();
  })
  .catch((e) => {
    $('accessNote').textContent = e.message;
  });

const salesButton = (label, onClick) => {
  const b = el('button', 'outline', label);
  b.type = 'button';
  b.onclick = onClick;
  return b;
};
let salesData;
async function showSales(update = {}) {
  if (!requireSignIn()) return;
  const list = $('pipeline');
  try {
    const data = await api('sales', update);
    if (!state) return;
    salesData = data;
    if (!$('orders').open) $('orders').showModal();
    const count = (f) => data.rows.filter(f).length;
    const orders = count((r) => r.reference);
    list.replaceChildren(
      el(
        'p',
        '',
        data.rows.length +
          ' recent inquiries · ' +
          count((r) => r.paused) +
          ' paused · ' +
          orders +
          ' submitted · ' +
          Math.round((orders * 100) / (data.rows.length || 1)) +
          '% submitted',
      ),
    );
    if (!data.rows.length)
      list.append(el('p', '', 'New requests and email delivery status will appear here.'));
    for (const r of data.rows) {
      const item = el('details', '');
      item.open = r.id === update.id;
      const pending = r.alerts.some((a) => a.status !== 'Sent');
      item.append(
        el(
          'summary',
          r.paused || pending ? 'attention' : '',
          [
            r.details.name || r.phone,
            r.quote?.label || r.details.service,
            r.price,
            r.stage,
            r.paused ? 'Paused' : '',
            pending ? 'Check email' : '',
          ]
            .filter(Boolean)
            .join(' · '),
        ),
      );
      item.append(
        el(
          'p',
          '',
          [r.phone, r.reference, new Date(r.updated).toLocaleString(), r.reason]
            .filter(Boolean)
            .join(' · '),
        ),
      );
      item.append(
        el(
          'p',
          '',
          Object.entries(r.details)
            .map(([key, v]) => key + ' — ' + v)
            .join('\n'),
        ),
      );
      if (r.quote)
        item.append(
          el(
            'p',
            '',
            [
              r.quote.label,
              ...r.quote.lines.map((l) => l.qty + ' × ' + l.label),
              r.quote.estimate ? 'Estimate' : 'Price',
              r.price,
              'v' + r.quote.version,
            ].join(' · '),
          ),
        );
      for (const turn of r.turns) {
        item.append(
          el(
            'p',
            '',
            'Customer · ' +
              turn.input +
              (turn.reply ? '\n' + turn.sent + ' · ' + turn.reply : '\nHeld for team'),
          ),
        );
      }
      for (const a of r.alerts) {
        item.append(el('p', a.status === 'Sent' ? '' : 'attention', a.kind + ' · Email ' + a.status));
        if (['Failed', 'Check delivery'].includes(a.status))
          item.append(
            salesButton('Retry email', () => {
              if (confirm('Check the team inbox first. Retry this email?'))
                showSales({ action: 'retry', id: a.id });
            }),
          );
      }
      if (r.active) {
        const controls = el('div', 'row'),
          sel = el('select', '');
        sel.setAttribute('aria-label', 'Request stage');
        for (const s of data.stages) sel.add(new Option(s, s, false, s === r.stage));
        sel.onchange = () => showSales({ action: 'stage', id: r.id, stage: sel.value });
        controls.append(
          sel,
          salesButton(r.paused ? 'Resume AI' : 'Pause AI', () =>
            showSales({ action: 'pause', id: r.id, paused: !r.paused }),
          ),
        );
        if (/^\+\d{7,15}$/.test(r.phone)) {
          const link = el('a', '', 'Open WhatsApp');
          link.href = 'https://wa.me/' + r.phone.slice(1);
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          controls.append(link);
        }
        item.append(controls);
      }
      list.append(item);
    }
  } catch (e) {
    if ($('orders').open) list.prepend(el('p', 'notice', e.message));
    else notify(e.message);
  }
}
$('sales').onclick = () => showSales();
$('done').onclick = () => $('orders').close();
$('orders').onclose = () => {
  $('pipeline').replaceChildren();
  salesData = null;
};
$('refreshSales').onclick = () => showSales();
$('rates').onclick = () => {
  const { labels, card } = salesData;
  const form = el('form', '');
  form.append(
    el('p', '', 'LKR · Edit fixed prices or estimate ranges. Existing quotes keep their saved amounts.'),
  );
  for (const [id, { label, range }] of Object.entries(labels)) {
    const row = el('div', 'rate');
    row.append(el('span', '', (id.startsWith('extra_') ? '+ ' : '') + label));
    card.prices[id].slice(0, range ? 2 : 1).forEach((v, i) => {
      const field = el('input', '');
      field.type = 'number';
      field.min = 1;
      field.max = 10000000;
      field.required = true;
      field.name = id + i;
      field.value = v;
      field.setAttribute('aria-label', label + (range ? (i ? ' maximum' : ' minimum') : ' price'));
      row.append(field);
    });
    form.append(row);
  }
  const submit = el('button', 'primary', 'Save prices');
  form.append(submit);
  form.onsubmit = (e) => {
    e.preventDefault();
    const prices = {};
    for (const id in labels)
      prices[id] = [0, 1].map((i) =>
        Number(form.elements[id + i]?.value || form.elements[id + 0].value),
      );
    showSales({ action: 'card', version: card.version, prices });
  };
  $('pipeline').replaceChildren(form);
};
