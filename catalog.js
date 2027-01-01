function check(ok, message) {
  if (!ok) throw new Error(message);
}

// Rows are [label, lower LKR, upper LKR, benefit, included extras].
export const catalog = {
  mini: [
    'Mini Website',
    10000,
    10000,
    'Up to 3 mobile-friendly pages with WhatsApp, maps and social links.',
  ],
  portfolio: [
    'Portfolio Website',
    10000,
    10000,
    'Up to 5 pages or sections for your work, skills, CV and contact form.',
    ['email'],
  ],
  business: [
    'Business Website',
    15000,
    15000,
    'Up to 5 pages with WhatsApp, maps, saved inquiries and email alerts.',
    ['email'],
  ],
  premium: [
    'Business Premium',
    20000,
    20000,
    'Up to 8 pages with content and inquiry management and visitor analytics.',
    ['admin'],
  ],
  lms: [
    'LMS Premium',
    30000,
    30000,
    'Up to 5 initial courses with student login, lessons, manual enrollment and progress tracking.',
    ['login', 'admin'],
  ],
  landing: ['Landing page', 8000, 12000, 'One campaign page.'],
  custom: ['Custom website', 15000, 30000, 'A tailored business website.'],
  booking: ['Booking website', 20000, 40000, 'A dedicated appointment website.', ['booking']],
  store: ['Online store', 25000, 50000, 'A product catalogue, shopping cart and checkout.'],
  inventory: ['Inventory system', 25000, 50000, 'Track stock and movements.'],
  school: ['School system', 35000, 70000, 'Manage students, classes and records.'],
  restaurant: ['Restaurant system', 25000, 50000, 'Manage menus and orders.'],
  app: ['Custom web application', 30000, 100000, 'Custom workflows. Larger systems need review.'],
  bot: ['Website AI chatbot', 10000, 15000, 'Answer common visitor questions.'],
  knowledge: ['Knowledge chatbot', 15000, 25000, 'Answer from your business information.'],
  whatsapp: [
    'WhatsApp AI sales assistant',
    20000,
    35000,
    'Handle inquiries and collect order requests.',
  ],
  documents: ['AI document assistant', 20000, 40000, 'Find and summarize information in documents.'],
  automation: ['AI automation', 15000, 40000, 'Automate a business workflow.'],
  voice: ['AI voice assistant', 30000, 60000, 'Voice support subject to calling eligibility.'],
};
export const addons = {
  page: ['Extra page', 1500, 1500],
  login: ['Customer login', 4000, 4000],
  admin: ['Admin dashboard', 7500, 7500],
  payments: ['Online payments', 7500, 7500],
  booking: ['Appointment booking', 6000, 6000],
  language: ['Additional language', 3000, 3000],
  email: ['Email notifications', 2500, 2500],
  reports: ['Advanced reporting', 5000, 5000],
  integration: ['External integration', 5000, 15000],
};
export const rates = Object.fromEntries(
  [...Object.entries(catalog), ...Object.entries(addons).map(([id, v]) => ['extra_' + id, v])].map(
    ([id, [, lo, hi]]) => [id, [lo, hi]],
  ),
);
export function validateRates(value) {
  check(value && Object.keys(value).length === Object.keys(rates).length, 'Invalid catalogue');
  for (const [id, [min, max]] of Object.entries(rates)) {
    const pair = value[id];
    check(
      Array.isArray(pair) &&
        pair.length === 2 &&
        pair.every((v) => Number.isSafeInteger(v) && v > 0 && v <= 10000000) &&
        pair[0] <= pair[1] &&
        (min !== max || pair[0] === pair[1]),
      'Check price for ' + id,
    );
  }
  return value;
}
export function calculate({ plan, extras = [], complexity = 'simple' }, prices = rates, version = 1) {
  if (
    !Object.hasOwn(catalog, plan) ||
    !Array.isArray(extras) ||
    extras.length > 10 ||
    !['simple', 'moderate', 'advanced'].includes(complexity)
  )
    return null;
  const [label, , , benefit, included = []] = catalog[plan];
  const [base, top] = prices[plan];
  let lo = base,
    hi = top;
  const lines = [],
    seen = new Set();
  for (const extra of extras) {
    const { id, qty } = extra ?? {};
    if (
      !Object.hasOwn(addons, id) ||
      seen.has(id) ||
      !Number.isInteger(qty) ||
      qty < 1 ||
      qty > (id === 'page' ? 12 : id === 'language' ? 4 : 1)
    )
      return null;
    seen.add(id);
    if (included.includes(id)) continue;
    const [min, max] = prices['extra_' + id];
    lines.push({ id, label: addons[id][0], qty, min, max });
    lo += qty * min;
    hi += qty * max;
  }
  if (complexity === 'moderate') hi += Math.round((hi - top) * 0.2);
  return {
    version,
    plan,
    label,
    benefit,
    base,
    top,
    lo,
    hi,
    lines,
    complexity,
    review: complexity === 'advanced',
    estimate: lo !== hi || complexity === 'advanced' || catalog[plan][1] !== catalog[plan][2],
  };
}
const money = (n) => n.toLocaleString('en-US');
export function amount(q) {
  return 'LKR ' + money(q.lo) + (q.hi === q.lo ? '' : '–' + money(q.hi)) + (q.plan === 'app' ? '+' : '');
}
