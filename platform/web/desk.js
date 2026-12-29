const $ = (s) => document.querySelector(s),
  app = $('#app'),
  dialog = $('dialog');
dialog.addEventListener('close', () => dialog.replaceChildren());
let data,
  view = '',
  selected = '',
  toastTimeout,
  epoch = 0;
const paths = {
  logo: 'M5 13 11 5H20L14 13H5ZM4 19H13L19 11',
  overview: 'M3 3h7v8H3z M14 3h7v5h-7z M3 15h7v6H3z M14 12h7v9h-7z',
  businesses: 'M3 21h18M5 21V4h10v17M15 10h5v11M8 8h3M8 12h3M8 16h3',
  agent: 'M12 2v4M4 6h16v13H4zM8 11v2m8-2v2m-6 3h4M1 10v5m22-5v5',
  inbox: 'M4 4h16v13H9l-5 4zM8 9h8M8 12h5',
  channels: 'M10 13a5 5 0 0 0 7 0l4-4a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-4 4a5 5 0 0 0 7 7l2-2',
  usage: 'M4 20V10M12 20V4M20 20V14',
  add: 'M12 5v14M5 12h14',
  logout: 'M10 4H4v16h6M9 12h12m-5-5 5 5-5 5',
  refresh: 'M20 11a8 8 0 1 0-2 7M20 4v7h-7',
  password: 'M6 10h12v11H6z M8 10V7a4 4 0 0 1 8 0v3M12 15v2',
  active: 'M3 12l6 6L21 6',
  issues: 'M12 2 2 21h20ZM12 9v4M12 17v.2',
};
const icon = (i) =>
  '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  paths[i] +
  '"/></svg>';
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const brand = '<div class="brand"><span class="mark">' + icon('logo') + '</span>Omixelo</div>';
const num = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US'));
const date = (d) =>
  d
    ? new Date(d).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'No events yet';
const btn = (label, action, id = '', cls = '', symbol = '') =>
  '<button type="button" class="' +
  cls +
  '" data-action="' +
  action +
  '" data-id="' +
  esc(id) +
  '">' +
  (symbol ? icon(symbol) : '') +
  esc(label) +
  '</button>';
const submit = (label) =>
  '<p class="error" role="alert"></p><button class="primary" type="submit">' + label + '</button>';
const input = (label, name, value = '', type = 'text', other = 'required') =>
  '<label>' +
  label +
  '<input name="' +
  name +
  '" type="' +
  type +
  '" value="' +
  esc(value) +
  '" ' +
  other +
  '></label>';
const check = (label, name, on) =>
  '<label class="check"><input name="' +
  name +
  '" type="checkbox" ' +
  (on ? 'checked' : '') +
  '>' +
  label +
  '</label>';
const area = (label, name, value, max, rows = 4, required = '') =>
  '<label>' +
  label +
  '<textarea name="' +
  name +
  '" rows="' +
  rows +
  '" maxlength="' +
  max +
  '" ' +
  required +
  '>' +
  esc(value) +
  '</textarea></label>';
const tag = (text, ok = true) => '<span class="tag ' + (ok ? '' : 'off') + '">' + esc(text) + '</span>';
const title = (h, sub, action = '') =>
  '<div class="title"><div><h1>' + esc(h) + '</h1><p>' + esc(sub) + '</p></div>' + action + '</div>';
const empty = (h, p, extra = '') =>
  '<div class="empty panel"><h2>' + esc(h) + '</h2>' + esc(p) + '<div>' + extra + '</div></div>';
const metric = (label, n, symbol, i) =>
  '<div class="metric"><div class="split">' +
  label +
  '<span class="avatar c' +
  i +
  '">' +
  icon(symbol) +
  '</span></div><strong>' +
  num(n) +
  '</strong></div>';
const metrics = (list) =>
  '<div class="metrics">' + list.map((v, i) => metric(...v, i)).join('') + '</div>';
const notice = (s) => '<div class="notice">' + esc(s) + '</div>';
function toast(s) {
  clearTimeout(toastTimeout);
  $('#toast').hidden = false;
  $('#toast').textContent = s;
  toastTimeout = setTimeout(() => ($('#toast').hidden = true), 4000);
}
function modal(h, action, body, label, id = '') {
  dialog.innerHTML =
    '<div class="split"><h2>' +
    esc(h) +
    '</h2>' +
    btn('Close', 'close', '', 'plain') +
    '</div><form class="stack" data-form="' +
    action +
    '" data-id="' +
    esc(id) +
    '">' +
    body +
    submit(label) +
    '</form>';
  dialog.showModal();
}
function login() {
  data = null;
  selected = '';
  view = '';
  dialog.close();
  app.innerHTML =
    '<section class="auth"><form class="panel stack" data-form="login">' +
    brand +
    '<div><h1>Customer desk</h1><p class="hint">Sign in to your workspace</p></div>' +
    input('Login', 'login', '', 'text', 'required autocomplete="username"') +
    input('Password', 'password', '', 'password', 'required autocomplete="current-password"') +
    submit('Sign in') +
    '</form></section>';
}
async function api(path, d = {}) {
  const res = await fetch('/api/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-desk': '1' },
    body: JSON.stringify(d),
  });
  const obj = await res.json();
  if (!res.ok) {
    if (res.status === 401 && path !== 'login') login();
    throw Error(obj.error || 'Request failed');
  }
  return obj;
}
async function load(next = view) {
  const seq = ++epoch;
  const result = await api('overview');
  if (seq !== epoch) return;
  data = result;
  const admin = data.account.admin;
  const nav = admin ? ['businesses', 'usage'] : ['overview', 'inbox', 'agent', 'channels', 'usage'];
  view = nav.includes(next) ? next : nav[0];
  const labels = {
    businesses: 'Businesses',
    overview: 'Overview',
    inbox: 'Inbox',
    agent: 'AI agent',
    channels: 'Channels',
    usage: 'Usage',
  };
  const role = admin ? 'Platform admin' : 'Business owner';
  const name = admin ? 'Platform' : data.business.name;
  const side =
    brand +
    '<div class="cap">Workspace</div><nav>' +
    nav.map((n) => btn(labels[n], 'nav', n, n === view ? 'active' : '', n)).join('') +
    '</nav><footer>' +
    btn('Sign out', 'logout', '', '', 'logout') +
    '<div class="user"><span class="avatar">' +
    esc(data.account.login.slice(0, 2).toUpperCase()) +
    '</span><div class="grow"><b class="cut">' +
    esc(data.account.login) +
    '</b><small>' +
    role +
    '</small></div></div></footer>';
  app.innerHTML =
    '<aside>' +
    side +
    '</aside><main><div class="bar split"><div class="row"><b>' +
    esc(name) +
    '</b><span class="muted"> / &nbsp; ' +
    labels[view] +
    '</span></div><div class="row">' +
    btn('Refresh', 'refresh', '', '', 'refresh') +
    btn('Account', 'password', '', '', 'password') +
    '</div></div><div class="page"></div></main>';
  const page = $('.page');
  page.innerHTML =
    (data.business && !data.business.active
      ? notice('This business is suspended. Contact the platform administrator.')
      : '') + (admin ? portfolio() : { overview, inbox, agent, channels, usage }[view]());
  if (admin) filterTable();
  if (view === 'inbox' && data.threads.length)
    await openThread(data.threads.some((t) => t.id === selected) ? selected : data.threads[0].id);
}
function portfolio() {
  const businesses = data.businesses,
    usage = view === 'usage';
  const sum = (k) => businesses.reduce((n, b) => n + b[k], 0);
  const add = btn('New business', 'create', '', 'primary', 'add');
  const top = title(
    usage ? 'Usage by business' : 'Businesses',
    usage
      ? 'Monthly AI credits and reported tokens · UTC'
      : 'Manage subscriptions, channels and access.',
    usage ? '' : add,
  );
  const cards = metrics([
    ['Businesses', businesses.length, 'businesses'],
    ['Active', businesses.filter((b) => b.active).length, 'active'],
    ['Channels', sum('channels'), 'channels'],
    ['Needs review', sum('issues'), 'issues'],
  ]);
  return (
    top +
    cards +
    (businesses.length
      ? '<div class="panel"><div class="toolbar split"><h2>' +
        (usage ? 'Credit balances' : 'Business directory') +
        '</h2><input id="search" placeholder="Search businesses" aria-label="Search businesses"></div><div class="scroll"><table><thead><tr><th>Business</th><th>Plan</th>' +
        (usage
          ? '<th>Messages</th><th>Tokens</th><th>Allowance</th>'
          : '<th>Status</th><th>Channels</th>') +
        '<th>Credits left</th><th>Action</th></tr></thead><tbody></tbody></table></div></div>'
      : empty('Add your first business', 'Set up an owner login and monthly credit allowance.', add))
  );
}
function filterTable() {
  if (!$('#search')) return;
  const s = $('#search').value.toLowerCase();
  $('tbody').innerHTML =
    data.businesses
      .filter((b) => (b.name + ' ' + b.owner).toLowerCase().includes(s))
      .map(
        (b, i) =>
          '<tr><td><div class="row"><span class="avatar c' +
          (i % 4) +
          '">' +
          esc(b.name.slice(0, 2).toUpperCase()) +
          '</span><div><b>' +
          esc(b.name) +
          '</b><small>' +
          esc(b.owner) +
          '</small></div></div></td><td>' +
          esc(b.plan) +
          '</td>' +
          (view === 'usage'
            ? '<td>' +
              num(b.messages) +
              '</td><td>' +
              num(b.tokens) +
              '</td><td>' +
              num(b.allowance) +
              '</td>'
            : '<td>' +
              tag(b.active ? 'Active' : 'Suspended', b.active) +
              '</td><td>' +
              num(b.channels) +
              '</td>') +
          '<td>' +
          num(b.available) +
          '</td><td>' +
          btn('Manage', 'manage', b.id) +
          '</td></tr>',
      )
      .join('') || '<tr><td colspan="7">No matches</td></tr>';
}
function overview() {
  const { business: b, stats: s } = data;
  return (
    title(
      b.name,
      'Workspace overview · ' + b.plan,
      btn('Open inbox', 'nav', 'inbox', 'primary', 'inbox'),
    ) +
    metrics([
      ['AI credits left', data.available, 'usage'],
      ['Conversations', s.chats, 'inbox'],
      ['In queue', s.pending, 'channels'],
      ['Needs review', s.issues, 'issues'],
    ]) +
    '<div class="stack"><div class="panel pad stack"><h2>Workspace setup</h2>' +
    [
      [
        'Channels',
        data.channels.length + ' saved · ' + data.channels.filter((c) => c.enabled).length + ' enabled',
        'channels',
      ],
      [
        'AI agent',
        !data.pool
          ? 'Gemini pool unavailable'
          : b.config.ai
            ? 'Automatic replies enabled'
            : 'Automatic replies paused',
        'agent',
      ],
      [
        'Knowledge',
        b.knowledge.length
          ? num(b.knowledge.length) + ' characters'
          : 'Add company facts before enabling replies',
        'agent',
      ],
    ]
      .map(
        ([h, p, n]) =>
          '<div class="split rule"><div><b>' +
          h +
          '</b><p>' +
          p +
          '</p></div>' +
          btn('Configure', 'nav', n) +
          '</div>',
      )
      .join('') +
    '</div><div class="panel pad split"><div><h2>Inbound messages</h2><p>All channels · all time</p></div><h1>' +
    num(s.messages) +
    '</h1></div></div>'
  );
}
function usage() {
  const u = data.usage;
  return (
    title('Usage', 'Current month · UTC') +
    metrics([
      ['Credits left', data.available, 'usage'],
      ['Input tokens', u.input, 'inbox'],
      ['Output tokens', u.output, 'agent'],
      ['Total tokens', u.total, 'channels'],
    ]) +
    '<div class="panel pad stack"><h2>AI credits</h2><div class="split">Monthly allowance<b>' +
    num(data.business.allowance) +
    '</b></div>' +
    data.ledger
      .map((l) => '<div class="split rule">' + esc(l.reason) + '<b>' + num(l.amount) + '</b></div>')
      .join('') +
    '<p>One credit per generated AI reply. Reservations reduce availability while a reply is being prepared. Manual replies and local backups are free. Check YCloud charges separately under Channels.</p><p>' +
    num(u.unmetered) +
    ' model responses without token reports. Totals include only reported usage.</p></div>'
  );
}
function channels() {
  const add = btn('Add channel', 'connect', '', 'primary', 'add');
  return (
    title('Channels', 'Connect seller-owned YCloud accounts.', add) +
    '<div class="stack">' +
    (data.channels
      .map(
        (c) =>
          '<div class="panel pad stack"><div class="split"><div><h2>' +
          (c.kind === 'whatsapp' ? 'WhatsApp' : 'Messenger') +
          ' · ' +
          esc(c.address) +
          '</h2><p class="hint">' +
          date(c.last_seen) +
          '</p></div>' +
          tag(c.enabled ? 'Enabled' : 'Paused', c.enabled) +
          '</div><div><div class="inline"><input aria-label="Webhook URL" readonly value="' +
          location.origin +
          '/hooks/' +
          c.id +
          '">' +
          btn('Copy URL', 'copy', c.id) +
          '</div><p class="hint">Subscribe to ' +
          c.kind +
          '.inbound_message.received and ' +
          c.kind +
          '.message.updated in YCloud.</p></div><div class="row wrap">' +
          btn('Check balance', 'balance', c.id) +
          btn('Update keys', 'connect', c.id) +
          btn(c.enabled ? 'Pause' : 'Enable', 'toggle', c.id) +
          '</div></div>',
      )
      .join('') || empty('No channels yet', 'Add a WhatsApp number or Messenger page.', add)) +
    '</div>'
  );
}
function option(o) {
  return (
    '<section class="stack rule" data-key="' +
    esc(o.id) +
    '"><div class="split"><b>Menu option</b>' +
    btn('Remove', 'remove', '', 'plain danger') +
    '</div>' +
    input('Button label', 'title', o.title, 'text', 'required maxlength="20"') +
    input('Keywords', 'keywords', o.keywords, 'text', 'maxlength="240"') +
    area('Approved answer', 'answer', o.answer, 1400, 3, 'required') +
    '</section>'
  );
}
function agent() {
  const c = data.business.config;
  return (
    title('AI agent', 'Set how your business responds to customers.') +
    '<form class="stack" data-form="agent"><div class="pair"><div class="stack"><section class="panel pad stack"><h2>Conversation</h2>' +
    check('Enable automatic AI replies', 'ai', c.ai) +
    area('Instructions', 'instructions', c.instructions, 3500, 6) +
    area('Greeting', 'welcome', c.welcome, 1024, 2, 'required') +
    input('Greeting keywords', 'triggers', c.triggers, 'text', 'maxlength="300"') +
    area('Backup message', 'fallback', c.fallback, 1000, 3, 'required') +
    '<small>When enabled, Gemini receives customer text, attachment types, up to six recent exchanges and relevant company information.</small></section></div><div class="stack"><section class="panel pad stack"><h2>Company knowledge</h2>' +
    area(
      'Approved facts · separate topics with blank lines',
      'knowledge',
      data.business.knowledge,
      100000,
      9,
    ) +
    '<label>Append a text or Markdown file<input type="file" id="file" accept=".txt,.md"></label><small>Use customer-facing facts only. Keep secrets and personal records out.</small></section><section class="panel pad stack"><h2>WhatsApp choices</h2><p>Save up to three menu options. Leave empty for text-only chat.</p><div id="options" class="stack">' +
    c.options.map(option).join('') +
    '</div>' +
    btn('Add option', 'option') +
    '</section></div></div>' +
    submit('Save agent settings') +
    '</form>'
  );
}
function inbox() {
  return (
    title('Inbox', 'Latest 200 conversations · Updates every 10 seconds') +
    (data.threads.length
      ? '<div class="inbox panel"><div class="threads">' +
        data.threads
          .map(
            (t) =>
              '<button class="thread" data-action="thread" data-id="' +
              t.id +
              '"><b>' +
              esc(t.customer) +
              '</b><small class="cut">' +
              esc(t.kind) +
              ' · ' +
              esc(t.address) +
              '</small><span class="cut muted">' +
              esc(t.snippet) +
              '</span></button>',
          )
          .join('') +
        '</div><div class="chat"></div></div>'
      : empty('Your inbox is empty', 'Signed messages from your connected channels will appear here.'))
  );
}
function messages(rows) {
  return rows
    .map(
      (r) =>
        (r.content
          ? '<div class="bubble">' + esc(r.content) + '<small>' + date(r.created) + '</small></div>'
          : '') +
        (r.reply
          ? '<div class="bubble mine">' +
            esc(r.reply) +
            '<small>' +
            esc(r.source) +
            ' · ' +
            esc(r.delivery || r.state) +
            '</small></div>'
          : '') +
        (r.reason ? '<p>' + esc(r.reason) + '</p>' : ''),
    )
    .join('');
}
function renderFeed(feed, rows) {
  const html = messages(rows);
  if (feed.innerHTML !== html) {
    feed.innerHTML = html;
    feed.scrollTop = feed.scrollHeight;
  }
}
async function openThread(id) {
  selected = id;
  const { thread: t, rows } = await api('thread', { id });
  if (selected !== id || !$('.chat')) return;
  data.threads.find((x) => x.id === id).manual = t.manual;
  document
    .querySelectorAll('.thread')
    .forEach((n) => n.classList.toggle('current', n.dataset.id === id));
  $('.chat').innerHTML =
    '<div class="split"><b>' +
    esc(t.customer) +
    '</b>' +
    btn(t.manual ? 'Release takeover' : 'Take over', 'takeover', id, 'primary') +
    '</div><div class="feed">' +
    messages(rows) +
    '</div>' +
    (t.manual
      ? '<form data-form="send" data-id="' +
        id +
        '" class="inline"><input name="text" placeholder="Reply as business" required maxlength="2000" aria-label="Reply as business">' +
        submit('Send') +
        '</form>'
      : '<p class="hint">Take over to pause automated replies in this conversation.</p>');
  $('.feed').scrollTop = $('.feed').scrollHeight;
}
const pass = (label = 'Temporary password') =>
  input(
    label,
    'password',
    '',
    'password',
    'required minlength="12" maxlength="256" autocomplete="new-password"',
  );
const plan = (b) =>
  input('Plan', 'plan', b?.plan || 'Starter', 'text', 'required maxlength="40"') +
  input(
    'Monthly AI credits',
    'allowance',
    b?.allowance ?? 0,
    'number',
    'required min="0" max="10000000"',
  );
function error(e) {
  const out = $('dialog[open] .error') || $('.auth .error');
  if (out) out.textContent = e.message;
  else toast(e.message);
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-action]');
  if (!b) return;
  const { action, id } = b.dataset;
  const channel = data?.channels?.find((c) => c.id === id);
  b.disabled = true;
  try {
    switch (action) {
      case 'nav':
        return await load(id);
      case 'refresh':
        return await load();
      case 'logout':
        await api('logout');
        return login();
      case 'close':
        return dialog.close();
      case 'password':
        return modal(
          'Change password',
          'password',
          input('Current password', 'current', '', 'password') + pass('New password'),
          'Update and sign out',
        );
      case 'create':
        return modal(
          'New business',
          'create',
          input('Business name', 'name', '', 'text', 'required maxlength="64"') +
            input('Owner login', 'login') +
            pass() +
            plan() +
            '<small>Share the temporary password privately. Automatic replies start paused.</small>',
          'Create business',
        );
      case 'manage': {
        const x = data.businesses.find((v) => v.id === id);
        return modal(
          x.name,
          'manage',
          check('Active subscription', 'active', x.active) +
            plan(x) +
            input('Extra credits this month', 'topup', 0, 'number', 'required min="0" max="10000000"') +
            '<small>Changes apply immediately. Extra credits expire at month end.</small>',
          'Save changes',
          id,
        );
      }
      case 'connect': {
        const hook = id || crypto.randomUUID();
        const setup =
          '<p class="hint">Register this URL in YCloud for inbound messages and delivery updates, then paste the signing secret below.</p><div class="inline"><input readonly aria-label="New webhook URL" value="' +
          location.origin +
          '/hooks/' +
          hook +
          '">' +
          btn('Copy URL', 'copy', hook) +
          '</div><input type="hidden" name="hook" value="' +
          hook +
          '">';
        return modal(
          channel ? 'Update keys' : 'Add channel',
          'connect',
          setup +
            (channel
              ? '<b>' + esc(channel.address) + '</b>'
              : '<label>Channel<select name="kind"><option value="whatsapp">WhatsApp</option><option value="messenger">Messenger</option></select></label>' +
                input('WhatsApp number (+94…) or Facebook Page ID', 'address')) +
            input('YCloud tenant API key', 'key', '', 'password', 'required autocomplete="off"') +
            input('Webhook signing secret', 'secret', '', 'password', 'required autocomplete="off"'),
          'Save connection',
          id,
        );
      }
      case 'toggle':
        await api('channel', { id, enabled: !channel.enabled });
        return await load();
      case 'balance': {
        const { amount, currency } = await api('balance', { id });
        return toast('YCloud account balance · ' + amount + ' ' + currency);
      }
      case 'copy':
        await navigator.clipboard.writeText(location.origin + '/hooks/' + id);
        b.textContent = 'Copied';
        setTimeout(() => (b.textContent = 'Copy URL'), 1800);
        return;
      case 'option':
        if ($('#options').childElementCount >= 3) return toast('Three options maximum');
        return $('#options').insertAdjacentHTML('beforeend', option({ id: crypto.randomUUID() }));
      case 'remove':
        return b.closest('section').remove();
      case 'thread':
        return await openThread(id);
      case 'takeover':
        await api('takeover', { id, manual: !data.threads.find((t) => t.id === id).manual });
        return await load();
    }
  } catch (e) {
    error(e);
  } finally {
    b.disabled = false;
  }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'search') filterTable();
});
document.addEventListener('change', async (e) => {
  if (e.target.id !== 'file' || !e.target.files.length) return;
  const f = e.target.files[0];
  if (f.size > 400000 || !/[.](txt|md)$/i.test(f.name))
    return toast('Choose a smaller text or Markdown file');
  const text = $('[name=knowledge]'),
    combined = (text.value + '\n\n' + (await f.text())).trim();
  if (combined.length > 100000) return toast('Maximum 100,000 characters');
  text.value = combined;
  toast('Appended to draft. Save to apply.');
});
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target,
    action = f.dataset.form,
    id = f.dataset.id,
    d = Object.fromEntries(new FormData(f));
  const button = f.querySelector('[type=submit]');
  button.disabled = true;
  try {
    if (action === 'agent') {
      const options = [...f.querySelectorAll('[data-key]')].map((s) => ({
        id: s.dataset.key,
        ...Object.fromEntries([...s.querySelectorAll('[name]')].map((n) => [n.name, n.value])),
      }));
      const { instructions, triggers, welcome, fallback, knowledge } = d;
      await api(action, {
        config: { instructions, triggers, welcome, fallback, options, ai: !!d.ai },
        knowledge,
      });
    } else {
      if (id) d.id = id;
      if (action === 'connect' && id) {
        const c = data.channels.find((c) => c.id === id);
        d.address = c.address;
        d.kind = c.kind;
      }
      if (action === 'manage') {
        d.active = !!d.active;
        d.topup = Number(d.topup);
      }
      if (action === 'manage' || action === 'create') d.allowance = Number(d.allowance);
      if (action === 'send') d.nonce = f.dataset.nonce ||= crypto.randomUUID();
      await api(action, d);
    }
    dialog.close();
    if (action === 'password') return login();
    await load();
    if (action !== 'login') toast(action === 'send' ? 'Reply queued' : 'Saved');
  } catch (e) {
    f.querySelector('.error').textContent = e.message;
  } finally {
    button.disabled = false;
  }
});
load().catch((e) => {
  if (!$('.auth')) {
    login();
    error(e);
  }
});

// Keep active drafts and scroll position intact while an agent is reading history.
setInterval(async () => {
  if (
    view !== 'inbox' ||
    document.hidden ||
    dialog.open ||
    document.activeElement?.matches('input,textarea') ||
    $('[name=text]')?.value
  )
    return;
  const feed = $('.feed');
  if (feed && feed.scrollHeight - feed.clientHeight - feed.scrollTop > 30) return;
  const seq = epoch;
  try {
    const result = await api('overview');
    if (
      seq !== epoch ||
      view !== 'inbox' ||
      dialog.open ||
      $('[name=text]')?.value ||
      document.activeElement?.matches('input,textarea')
    )
      return;
    if (JSON.stringify(result.threads) !== JSON.stringify(data.threads)) await load();
    else if (selected && feed && seq === epoch) {
      const { rows, thread } = await api('thread', { id: selected });
      if (seq === epoch && feed === $('.feed') && selected === thread.id) renderFeed(feed, rows);
    }
  } catch (e) {
    error(e);
  }
}, 10000);
