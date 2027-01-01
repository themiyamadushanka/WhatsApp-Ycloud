// Clear requests take priority. Taps, acknowledgements and numbers inherit the chat language.
export function language(input, prior, model, selected = false) {
  const s = input.trim().toLowerCase();
  if (selected && prior) return prior;
  if (
    /^(?:please |in )?(?:speak |use |reply (?:in )?|switch to |talk in )?(english|sinhala|singlish|සිංහල|ඉංග්‍රීසි)(?: please| walin| වලින්|ෙන්)?[ .!?]*$/.test(
      s,
    ) ||
    /(?:reply|talk|speak|respond|switch|use|continue|write|chat|please|කතා|පිළිතුරු|කියන්න|kiyanna|katha|walin|puluwanda)/i.test(
      s,
    )
  ) {
    if (
      /(?:in |to |use |^|please )(?:english|ඉංග්‍රීසි)\b|english (?:please|walin|වලින්)|ඉංග්‍රීසියෙන්/.test(
        s,
      )
    )
      return 'en';
    if (/\bsinglish\b/.test(s)) return 'singlish';
    if (/\bsinhala\b|සිංහල/.test(s)) return 'si';
  }
  if (/^(?:ok(?:ay)?|hi|yes|no|thanks|👍|[\d,./ +]+)[.! ]*$/i.test(s) && prior) return prior;
  if (/[අ-ෆ]/.test(s)) return 'si';
  if (
    /\b(mata|api|oyala|kohomada|wena|puluwan\w*|kiyada|keeyada|kiyanna|eka|ekak|hadanna|hadaganna|onee|ganna|hari|ganan|kiyala|meeka|denna|thiyenawada)\b/.test(
      s,
    )
  )
    return 'singlish';
  if (
    /\b(i|we|need|would|could|want|how|your|you|can|what|please|where|much|build|price|is|are|do|my|discount|expensive|hello|interested|make|send|cost|tell|give|order|accept)\b/.test(
      s,
    )
  )
    return 'en';
  if (model === 'en' || model === 'singlish') return model;
  return prior || 'en';
}
export const words = {
  en: {
    ask: 'What would you like us to build?',
    scope: 'What should it do for your customers?',
    name: 'What name should we use for your request?',
    business: 'What’s the business or project name? You can skip this.',
    deadline: 'Do you have a target date, or is the timing flexible?',
    budget: 'Is there a budget you’d like us to keep in mind? You can skip this.',
    confirm: 'Should I submit this request to our team?',
    yes: 'Submit request',
    edit: 'Edit details',
    change: 'What would you like to change?',
    saved: 'Your request is recorded. Our team will confirm the scope, final cost and timing.',
    ref: 'Request',
    estimate: 'Estimated',
    extra: 'Hosting, domains and usage fees may cost extra.',
    voice: 'Calling eligibility needs checking.',
    next: 'Would you like to go ahead or change the scope?',
    handoff: 'I’ve flagged this for our team to review here. I’ll pause while they take over.',
    sorry: 'I’m sorry about that.',
    objection: 'Thank you for letting me know. I’ve flagged the price for our team to review.',
    manual: 'Our team needs to review the requirements before quoting.',
    wait: 'I couldn’t verify that. Could you rephrase it?',
    none: 'I can’t verify an existing request in this chat.',
    status: 'Our team can confirm the latest progress.',
    thanks: 'Thank you.',
    intro: 'How can we help with your Omixelo project?',
    continue: 'Go ahead',
    adjust: 'Change scope',
  },
  si: {
    ask: 'ඔබට අපෙන් සකස් කරගන්න අවශ්‍ය මොනවාද?',
    scope: 'ඒ සඳහා අවශ්‍ය ප්‍රධාන පහසුකම් මොනවාද?',
    name: 'ඉල්ලීමට ඇතුළත් කරන්න ඔබේ නම කියන්න පුළුවන්ද?',
    business: 'ව්‍යාපාරයේ හෝ ව්‍යාපෘතියේ නම කුමක්ද? කැමති නම් මෙය මඟහරින්න.',
    deadline: 'අවසන් කළ යුතු දිනයක් තිබෙනවාද? නැති නම් පසුව තීරණය කළ හැකියි.',
    budget: 'ඔබ වෙන් කර ඇති මුදල සඳහන් කරන්න කැමතිද? මෙය මඟහැරිය හැකියි.',
    confirm: 'මේ ඉල්ලීම අපේ කණ්ඩායමට යොමු කරන්නද?',
    yes: 'යොමු කරන්න',
    edit: 'වෙනස් කරන්න',
    change: 'වෙනස් කරන්න අවශ්‍ය මොනවාද?',
    saved: 'ඉල්ලීම සටහන් කළා. අපේ කණ්ඩායම අවශ්‍යතා, අවසන් මිල සහ කාලය තහවුරු කරයි.',
    ref: 'ඉල්ලීම',
    estimate: 'ඇස්තමේන්තුව',
    extra: 'ඩොමේන්, හොස්ටින් සහ භාවිත ගාස්තු වෙනම අය විය හැකියි.',
    voice: 'ඇමතුම් පහසුකම ලබාගත හැකිදැයි පරීක්ෂා කළ යුතුයි.',
    next: 'ඉදිරියට යමුද නැත්නම් අවශ්‍යතා වෙනස් කරමුද?',
    handoff: 'මෙය කණ්ඩායමේ අවධානයට යොමු කළා. කණ්ඩායමේ අයෙක් පිළිතුරු දෙන තෙක් මම නවතින්නම්.',
    sorry: 'ඒ ගැන සමාව ඉල්ලනවා.',
    objection: 'දැනුම් දුන්නාට ස්තූතියි. මිල නැවත සලකා බැලීමට කණ්ඩායමට යොමු කළා.',
    manual: 'මිලක් ලබා දීමට පෙර අපේ කණ්ඩායම අවශ්‍යතා පරීක්ෂා කළ යුතුයි.',
    wait: 'එය තහවුරු කරගන්න බැරි වුණා. නැවත පැහැදිලි කරන්න පුළුවන්ද?',
    none: 'මේ සංවාදයේ ඉල්ලීමක් තහවුරු කරගන්න බැහැ.',
    status: 'නවතම තත්ත්වය කණ්ඩායමෙන් තහවුරු කළ හැකියි.',
    thanks: 'ස්තූතියි.',
    intro: 'ඔබට අවශ්‍ය සහාය මොකක්ද?',
    continue: 'ඉදිරියට යමු',
    adjust: 'වෙනස් කරමු',
  },
  singlish: {
    ask: 'Obata hadaganna awashya mokakda?',
    scope: 'Awashya pradhana pahasukam monawada?',
    name: 'Illimata athulath karanna obage nama kiyanna puluwanda?',
    business: 'Business eke hari project eke hari nama mokakda? Kamathi nam meka skip karanna.',
    deadline:
      'Project eka awasan karanna awashya dinayak thiyenawada? Nathnam passe theeranaya karanna puluwan.',
    budget: 'Budget ekak thiyenawada? Kamathi nam skip karanna.',
    confirm: 'Me illima ape team ekata yawannada?',
    yes: 'Yawanna',
    edit: 'Wenas karanna',
    change: 'Wenas karanna awashya monawada?',
    saved: 'Illima satahan kala. Ape team eka awashya dewal, awasana mila saha kalaya thahawuru karai.',
    ref: 'Illima',
    estimate: 'Asanna mila',
    extra: 'Hosting, domain saha usage gasthu wenama aya wenna puluwan.',
    voice: 'Calls sandaha sudusukam balanna one.',
    next: 'Idiriyata yamuda, nathnam awashya dewal wenas karannada?',
    handoff: 'Meka ape team ekata yomu kala. Team eken pilithurak denakan mama nawathinnam.',
    sorry: 'E gana samawenna.',
    objection: 'Danum dunnata sthuthiyi. Mila nawatha balanna ape team ekata yomu kala.',
    manual: 'Mila denna kalin ape team eka awashya dewal balanna one.',
    wait: 'Eka thahawuru karaganna bari una. Nawatha pahadili karanna puluwanda?',
    none: 'Me chat eke illimak thahawuru karaganna baha.',
    status: 'Ape team eken aluthma thathwaya thahawuru karanna puluwan.',
    thanks: 'Sthuthiyi.',
    intro: 'Obata kohomada udaw karanna puluwan?',
    continue: 'Idiriyata yamu',
    adjust: 'Wenas karamu',
  },
};
const descriptions = {
  mini: ['පිටු 3ක් දක්වා, WhatsApp සහ සිතියම සමඟ.', 'Pitu 3k dakwa, WhatsApp saha map eka samaga.'],
  portfolio: [
    'පිටු හෝ කොටස් 5ක් දක්වා, ඔබේ නිර්මාණ සහ CV එක පෙන්වන්න.',
    'Pitu ho kotas 5k dakwa, projects saha CV eka pennanna.',
  ],
  business: [
    'පිටු 5ක් දක්වා, විමසීම් සුරැකීම සහ ඊමේල් දැනුම්දීම් සමඟ.',
    'Pitu 5k dakwa, inquiries save kirima saha email alerts samaga.',
  ],
  premium: [
    'පිටු 8ක් දක්වා, අන්තර්ගතය සහ විමසීම් ඔබටම කළමනාකරණය කළ හැකියි.',
    'Pitu 8k dakwa, content saha inquiries obatama manage karanna puluwan.',
  ],
  lms: [
    'මුලින් පාඨමාලා 5ක් දක්වා, සිසුන්ගේ පාඩම් සහ ප්‍රගතිය කළමනාකරණය කරන්න.',
    'Muladi courses 5k dakwa, lessons saha student progress manage karanna puluwan.',
  ],
};
export function quoteText(q, lang, price, brief = false) {
  const w = words[lang];
  return [
    q.label +
      q.lines.map((l) => ' + ' + (l.qty > 1 ? l.qty + ' × ' : '') + l.label).join('') +
      ' · ' +
      (q.estimate ? w.estimate + ' ' : '') +
      price,
    !brief && (lang === 'en' ? q.benefit : descriptions[q.plan]?.[lang === 'si' ? 0 : 1]),
    !brief && q.estimate && w.extra,
    q.plan === 'voice' && w.voice,
  ]
    .filter(Boolean)
    .join('\n');
}
