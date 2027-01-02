/* Lead Desk filters and smart search. Loaded before app.js; uses its helpers (cell, stage, leadView...) at call time. */
const Filters = (() => {
  const SESSION_KEY = 'leadDeskFilters', VIEWS_KEY = 'leadDeskSavedViews', RECENT_KEY = 'leadDeskRecentSearches';
  const fold = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const norm = s => fold(s).replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const title = s => String(s).replace(/\b[a-z]/g, c => c.toUpperCase());
  const byId = id => document.getElementById(id);
  const node = (tag, cls, txt) => { const n = document.createElement(tag); if (cls) n.className = cls; if (txt !== undefined) n.textContent = txt; return n; };
  const btn = (cls, txt, onClick) => { const b = node('button', cls, txt); b.type = 'button'; if (onClick) b.addEventListener('click', onClick); return b; };
  const readJson = (store, key, fallback) => { try { return JSON.parse(store.getItem(key)) ?? fallback; } catch { return fallback; } };
  const writeJson = (store, key, value) => { try { store.setItem(key, JSON.stringify(value)); } catch { /* storage may be blocked */ } };

  /* ---------- what each lead is ---------- */
  const ISSUES = { BAD_SSL: 'Bad SSL', NO_HTTPS: 'No HTTPS', WEBSITE_DOWN: 'Website down', HOSTING_EXPIRED: 'Hosting expired', DOMAIN_PARKED: 'Domain parked', NOT_MOBILE_FRIENDLY: 'Not mobile-friendly', NO_WEBSITE: 'No website', SOCIAL_MEDIA_AS_WEBSITE: 'Social page only' };
  const CONTACTS = { mobile: 'Mobile number', landline: 'Landline only', email: 'Email', whatsapp: 'WhatsApp listed', social: 'Social profile', none: 'No contact details' };
  const FOLLOW = { overdue: 'Due now or overdue', today: 'Later today', week: 'Next 7 days', later: 'After 7 days', none: 'No follow-up set' };
  const VIEW_NAMES = { new: 'New', nosite: 'No website', contacted: 'Contacted', ongoing: 'Deals ongoing', closed: 'Clients closed', lost: 'Not interested' };
  const phoneOf = l => cell(l, 'Phone Number') || cell(l, 'Phone');
  const isMobile = p => /^[6-9]\d{9}$/.test(String(p).replace(/\D/g, '').replace(/^(?:0091|91|0)(?=\d{10}$)/, ''));
  function contactKinds(l) {
    const phone = phoneOf(l), wa = cell(l, 'WhatsApp'), out = [];
    if (isMobile(phone) || isMobile(wa)) out.push('mobile'); else if (phone.replace(/\D/g, '')) out.push('landline');
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cell(l, 'Email'))) out.push('email');
    if (wa) out.push('whatsapp');
    if (cell(l, 'Social Media Link') || cell(l, 'Instagram Link') || cell(l, 'Instagram Handle')) out.push('social');
    return out.length ? out : ['none'];
  }
  function followKind(l) {
    const raw = cell(l, 'Follow-up Date & Time') || cell(l, 'Follow-up Date');
    if (!raw) return 'none';
    let d = new Date(raw.replace(' ', 'T')); if (Number.isNaN(d.getTime())) d = new Date(raw);
    if (Number.isNaN(d.getTime())) return 'none';
    const now = new Date(), end = new Date(now); end.setHours(23, 59, 59, 999);
    if (d <= now) return 'overdue'; if (d <= end) return 'today';
    return d - end <= 7 * 864e5 ? 'week' : 'later';
  }
  const callStatus = l => cell(l, 'Call Status') || (isContacted(l) ? 'No outcome recorded' : 'Not called');
  const issueKey = l => cell(l, 'Website Problem').trim().toUpperCase();
  const one = v => v ? [v] : [];
  // pipe: these describe progress, so choosing one looks across every stage tab.
  const FACETS = [
    { id: 'state', name: 'State', get: l => one(stateOf(l)) },
    { id: 'city', name: 'City', get: l => one(title(fold(cityOf(l)))) },
    { id: 'area', name: 'Area', get: l => one(cell(l, 'Area')) },
    { id: 'prof', name: 'Profession', get: l => one(profKey(l)), label: title },
    { id: 'issue', name: 'Website issue', get: l => one(issueKey(l)), label: k => ISSUES[k] || title(fold(k).replace(/_/g, ' ')) },
    { id: 'contact', name: 'Contact', get: contactKinds, label: k => CONTACTS[k] },
    { id: 'status', name: 'Call status', get: l => [callStatus(l)], pipe: true },
    { id: 'stage', name: 'Stage', get: l => [stage(l)], pipe: true },
    { id: 'follow', name: 'Follow-up', get: l => [followKind(l)], label: k => FOLLOW[k], order: Object.keys(FOLLOW), pipe: true },
    { id: 'pay', name: 'Payment', get: l => [payment(l)], pipe: true },
    { id: 'tab', name: 'Sheet tab', get: l => one(l._tab) }
  ];
  const facet = id => FACETS.find(f => f.id === id);
  const labelOf = (id, v) => (facet(id).label || String)(v) || v;

  const F = { sel: {}, all: false, sort: 'smart', q: '' };
  const chosen = id => F.sel[id] || [];
  const anyFacet = () => FACETS.some(f => chosen(f.id).length);
  function toggle(id, value) {
    const cur = chosen(id);
    F.sel[id] = cur.includes(value) ? cur.filter(v => v !== value) : [...cur, value];
    if (!F.sel[id].length) delete F.sel[id];
  }

  /* ---------- smart search: dictionary ---------- */
  const PLACE_ALIAS = { bombay: 'mumbai', 'new bombay': 'navi mumbai', 'new mumbai': 'navi mumbai', poona: 'pune', allahabad: 'prayagraj', banaras: 'varanasi', benares: 'varanasi', 'chhatrapati sambhajinagar': 'aurangabad', sambhajinagar: 'aurangabad', ahilyanagar: 'ahmednagar', gurgaon: 'gurugram', bangalore: 'bengaluru', up: 'uttar pradesh', mh: 'maharashtra' };
  const PROF_WORDS = {
    pharmacies: 'pharmacy|pharmacies|chemist|chemists|medical store|medical stores|medical shop|druggist',
    clinics: 'clinic|clinics|doctor|doctors', hospitals: 'hospital|hospitals|doctor|doctors', dentists: 'dentist|dentists|dental|doctor|doctors',
    'law firms': 'law firm|law firms|lawyer|lawyers|advocate|advocates|attorney|legal',
    'real estate brokers': 'real estate|real estate broker|real estate brokers|broker|brokers|property dealer|property|realtor|estate agent',
    'real estate builders': 'real estate|builder|builders|developer|developers|property',
    restaurants: 'restaurant|restaurants|hotel|dining|food|eatery', cafes: 'cafe|cafes|coffee|coffee shop|food',
    salons: 'salon|salons|parlour|parlor|beauty parlour|hairdresser', gyms: 'gym|gyms|fitness|fitness centre|fitness center',
    'interior designers': 'interior|interiors|interior designer|interior designers|interior design', architects: 'architect|architects',
    'nursing homes': 'nursing home|nursing homes', 'maternity homes': 'maternity home|maternity homes|maternity',
    'pathology labs': 'pathology|pathology lab|pathology labs|lab|labs', 'diagnostic centres': 'diagnostic|diagnostics|diagnostic centre|diagnostic center|diagnostic centres|diagnostic centers'
  };
  const PROF_LOOKUP = {};
  Object.entries(PROF_WORDS).forEach(([key, words]) => words.split('|').forEach(w => (PROF_LOOKUP[w] ||= []).push(key)));
  const INTENTS = [];
  const intent = (phrases, label, test, pipe) => phrases.split('|').forEach(p => INTENTS.push({ phrase: p, label, test, pipe }));
  const issueIs = (...keys) => l => keys.includes(issueKey(l));
  intent('no website|without website|no site', 'No website', issueIs('NO_WEBSITE'));
  intent('social page only|social only', 'Social page only', issueIs('SOCIAL_MEDIA_AS_WEBSITE'));
  intent('bad ssl|ssl|ssl issue|ssl error|certificate', 'Bad SSL', issueIs('BAD_SSL'));
  intent('no https|not secure|http only', 'No HTTPS', issueIs('NO_HTTPS'));
  intent('website down|site down|down website|not loading|not working', 'Website down', issueIs('WEBSITE_DOWN'));
  intent('hosting expired|expired hosting|expired|suspended', 'Hosting expired', issueIs('HOSTING_EXPIRED'));
  intent('domain parked|parked domain|parked', 'Domain parked', issueIs('DOMAIN_PARKED'));
  intent('not mobile friendly|not responsive|no mobile layout', 'Not mobile-friendly', issueIs('NOT_MOBILE_FRIENDLY'));
  const hasKind = k => l => contactKinds(l).includes(k);
  intent('with email|has email|have email', 'Has email', hasKind('email'));
  intent('no email|without email', 'No email', l => !hasKind('email')(l));
  intent('with phone|has phone|have phone', 'Has phone', l => Boolean(phoneOf(l)));
  intent('no phone|without phone', 'No phone', l => !phoneOf(l));
  intent('with mobile|has mobile|mobile number', 'Has mobile number', hasKind('mobile'));
  intent('with whatsapp|has whatsapp', 'WhatsApp listed', hasKind('whatsapp'));
  intent('with instagram|has instagram|with social|has social', 'Has social profile', hasKind('social'));
  intent('not contacted|uncontacted|not called|never called', 'Not contacted', l => !isContacted(l) && !isLost(l), true);
  intent('already contacted|contacted', 'Contacted', l => isContacted(l), true);
  intent('no answer', 'No answer', l => fold(callStatus(l)) === 'no answer', true);
  intent('not interested|lost', 'Not interested', l => leadView(l) === 'lost', true);
  intent('follow up due|followup due|follow ups due|overdue', 'Follow-up due', l => followKind(l) === 'overdue', true);
  intent('follow up today|followup today', 'Follow-up today', l => ['overdue', 'today'].includes(followKind(l)), true);
  intent('unpaid', 'Unpaid', l => payment(l) === 'Unpaid', true);
  intent('half paid', 'Half paid', l => payment(l) === 'Half Paid', true);
  intent('full paid|fully paid', 'Full paid', l => payment(l) === 'Full Paid', true);
  const INTENT_LOOKUP = Object.fromEntries(INTENTS.map(i => [i.phrase, i]));
  const STOP = new Set('in at near the of with for and from to all show me find leads lead businesses business who which are is have has'.split(' '));

  /* ---------- smart search: index ---------- */
  const digits = s => String(s ?? '').replace(/\D/g, '');
  const WEIGHTS = { name: 10, prof: 6, area: 6, site: 6, email: 6, city: 5, state: 3, issue: 3, social: 3, status: 2, notes: 2, address: 2, tab: 1 };
  function indexLead(l) {
    const text = {
      name: norm(cell(l, 'Business Name')), prof: norm(profKey(l)), area: norm(cell(l, 'Area')), city: norm(cityOf(l)), state: norm(stateOf(l)),
      site: norm(cell(l, 'Website URL').replace(/^https?:\/\/(www\.)?/i, '')), email: norm(cell(l, 'Email')), address: norm(cell(l, 'Address')),
      issue: norm(ISSUES[issueKey(l)] || ''), social: norm(cell(l, 'Instagram Handle') + ' ' + cell(l, 'Social Media Link').replace(/^https?:\/\/(www\.)?/i, '')),
      status: norm(stage(l) + ' ' + callStatus(l)), notes: norm(cell(l, 'Call Notes') + ' ' + cell(l, 'Notes')), tab: norm(l._tab)
    };
    const words = {}; for (const k in text) words[k] = text[k].split(' ').filter(Boolean);
    return { text, words, phones: [phoneOf(l), cell(l, 'WhatsApp')].map(digits).filter(Boolean), pin: digits((cell(l, 'Address').match(/\b\d{3}\s?\d{3}\b/g) || []).join(' ')) };
  }
  let index = new Map(), vocab = new Set(), places = new Map();
  function buildIndex() {
    index = new Map(state.leads.map(l => [l, indexLead(l)])); vocab = new Set(); places = new Map();
    const addPlace = raw => { const k = norm(raw); if (k.length > 2) { places.set(k, k); if (k.includes(' ')) places.set(k.replace(/ /g, ''), k); } };
    Object.values(window.PLANNER_DATA || {}).forEach(c => Object.entries(c.cities || {}).forEach(([city, v]) => { addPlace(city); if (v.state) addPlace(v.state); }));
    index.forEach(x => {
      ['area', 'city', 'state'].forEach(k => addPlace(x.text[k]));
      ['name', 'prof', 'area', 'city', 'state', 'site', 'email', 'social', 'notes', 'address'].forEach(k => x.words[k].forEach(w => { if (w.length > 2) vocab.add(w); }));
    });
    Object.entries(PLACE_ALIAS).forEach(([a, k]) => places.set(a, k));
  }
  function distance(a, b, max) { // edits between two words; a swap of two neighbouring letters is one edit
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let before = [], prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      for (let j = 1; j <= b.length; j++) {
        row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
      }
      if (Math.min(...row) > max) return max + 1;
      before = prev; prev = row;
    }
    return prev[b.length];
  }
  function nearest(word, pool) {
    const max = word.length >= 8 ? 2 : word.length >= 4 ? 1 : 0; if (!max) return '';
    let best = '', bestD = max + 1;
    for (const w of pool) { if (w.length < 4 || w.includes(' ')) continue; const d = distance(word, w, max) + (w[0] === word[0] ? 0 : .5); if (d < bestD) { best = w; bestD = d; } }
    return best;
  }

  /* ---------- smart search: turning text into rules ---------- */
  const FIELD_ALIAS = { city: 'city', state: 'state', area: 'area', locality: 'area', profession: 'prof', type: 'prof', name: 'name', business: 'name', email: 'email', site: 'site', website: 'site', domain: 'site', notes: 'notes', note: 'notes', address: 'address', issue: 'issue', problem: 'issue', status: 'status', stage: 'status', tab: 'tab' };
  const inWords = (words, t) => words.some(w => w.startsWith(t));
  const nameHas = (x, phrase) => (' ' + (phrase === 'mumbai' ? x.text.name.replace(/navi mumbai/g, '') : x.text.name) + ' ').includes(' ' + phrase + ' ');
  const placeRule = k => ({ kind: 'place', label: title(k), score: x => x.text.area === k ? 9 : x.text.city === k ? 8 : x.text.state === k ? 7 : nameHas(x, k) ? 4 : 0 });
  const profRule = (word, keys) => ({ kind: 'profession', label: keys.map(title).join(' / '), score: x => (keys.includes(x.text.prof) ? 8 : 0) + (inWords(x.words.name, word.split(' ')[0]) && x.text.name.includes(word) ? 4 : 0) });
  const wordRule = t => ({ kind: 'word', hl: t, score: x => {
    let best = 0;
    for (const k in WEIGHTS) { const w = WEIGHTS[k];
      for (const word of x.words[k]) { const s = word === t ? w * 1.5 : word.startsWith(t) ? w : t.length >= 4 && word.includes(t) ? w * .5 : 0; if (s > best) best = s; } }
    return best;
  } });
  const phraseRule = p => ({ kind: 'exact', label: `“${p}”`, hl: p, score: x => { let b = 0; for (const k in WEIGHTS) if ((' ' + x.text[k] + ' ').includes(' ' + p + ' ')) b = Math.max(b, WEIGHTS[k] * 2); return b; } });
  const phoneRule = d => { const core = d.length > 10 ? d.replace(/^(?:0091|91|0)/, '') : d.length > 1 ? d.replace(/^0(?=\d{5})/, '') : d;
    return { kind: 'number', label: 'Number ' + core, score: x => x.phones.some(p => p.includes(core)) ? 20 : core.length >= 4 && (x.pin.includes(core) || x.words.address.includes(core) || x.words.name.includes(core)) ? 6 : 0 }; };
  function parse(raw) {
    const rules = [], fixes = []; let s = ' ' + fold(raw) + ' ';
    const add = (rule, neg) => { if (rule) rules.push(neg ? { ...rule, neg: true } : rule); };
    s = s.replace(/\s(-?)([a-z]+):\s*("[^"]*"|[^\s"]+)/g, (m, neg, key, val) => {
      const v = norm(val);
      if (key === 'phone' && digits(val)) { add(phoneRule(digits(val)), neg); return ' '; }
      const f = FIELD_ALIAS[key]; if (!f || !v) return m;
      add({ kind: key, label: title(v), score: x => x.text[f] === v ? 12 : (' ' + x.text[f]).includes(' ' + v) ? 9 : 0 }, neg); return ' ';
    });
    s = s.replace(/\s(-?)"([^"]+)"/g, (m, neg, p) => { const v = norm(p); if (v) add(phraseRule(v), neg); return ' '; });
    s = s.replace(/\s\+?\d[\d\s()-]{2,}\d(?=\s)/g, m => { const d = digits(m); if (d.length < 4) return m; add(phoneRule(d)); return ' '; });
    const words = []; s.trim().split(/\s+/).forEach(w => { const neg = /^-[a-z0-9]/.test(w); norm(w).split(' ').filter(Boolean).forEach(t => words.push({ t, neg })); });
    const last = words.length - 1, useful = words.some(w => !STOP.has(w.t));
    const known = (p, neg) => {
      if (INTENT_LOOKUP[p]) { const i = INTENT_LOOKUP[p]; return { kind: 'filter', label: i.label, pipe: i.pipe && !neg, score: (x, l) => i.test(l) ? 5 : 0 }; }
      if (places.has(p)) return placeRule(places.get(p));
      return PROF_LOOKUP[p] ? profRule(p, PROF_LOOKUP[p]) : null;
    };
    for (let i = 0; i < words.length;) {
      let hit = null, used = 1;
      for (let n = Math.min(4, words.length - i); n >= 1 && !hit; n--) {
        if (words.slice(i + 1, i + n).some(w => w.neg)) continue;
        hit = known(words.slice(i, i + n).map(w => w.t).join(' '), words[i].neg); used = n;
      }
      const { t, neg } = words[i];
      if (hit) { add(hit, neg); i += used; continue; }
      i++;
      if (useful && STOP.has(t)) continue;
      if (/^\d{4,}$/.test(t)) { add(phoneRule(t), neg); continue; }
      const exists = [...vocab].some(w => w.startsWith(t) || (t.length >= 4 && w.includes(t)));
      if (!exists && t.length >= 4) {
        // A dictionary word still being typed ("advoc") is not a typo.
        const begun = i - 1 === last && Object.keys(PROF_LOOKUP).find(w => w.startsWith(t));
        if (begun) { add(profRule(begun, PROF_LOOKUP[begun]), neg); continue; }
        const fix = nearest(t, [...Object.keys(PROF_LOOKUP), ...places.keys()]) || nearest(t, vocab);
        if (fix) { fixes.push([t, fix]); add(known(fix, neg) || wordRule(fix), neg); continue; }
      }
      add(wordRule(t), neg);
    }
    return { rules, fixes };
  }
  function relevance(parsed, l) { // 0 = no match; every rule has to match
    const x = index.get(l); let total = 1;
    for (const r of parsed.rules) { const s = r.score(x, l); if (r.neg ? s > 0 : !s) return 0; if (!r.neg) total += s; }
    return total;
  }

  /* ---------- running everything ---------- */
  let parsed = { rules: [], fixes: [] }, counts = {}, viewHits = {}, allScope = false;
  const isActive = () => anyFacet() || parsed.rules.length > 0;
  const SORTS = { smart: 'Nearest to Kandivali', relevance: 'Best match', name: 'Name A–Z', follow: 'Follow-up date', city: 'City, then area' };
  const byName = (a, b) => cell(a, 'Business Name').localeCompare(cell(b, 'Business Name'));
  const nearSort = (a, b) => proximity(a) - proximity(b) || score(a) - score(b) || byName(a, b);
  const followDate = l => cell(l, 'Follow-up Date & Time') || cell(l, 'Follow-up Date') || '9999';
  const currentSort = () => parsed.rules.length && F.sort === 'smart' ? 'relevance' : F.sort;
  function run() {
    buildIndex(); parsed = parse(F.q);
    allScope = F.all || FACETS.some(f => f.pipe && chosen(f.id).length) || parsed.rules.some(r => r.pipe);
    counts = Object.fromEntries(FACETS.map(f => [f.id, {}])); viewHits = {};
    const out = [], rel = new Map(), active = FACETS.filter(f => chosen(f.id).length);
    for (const l of state.leads) {
      const r = relevance(parsed, l); if (!r) continue;
      const fails = active.filter(f => !f.get(l).some(v => chosen(f.id).includes(v)));
      if (fails.length > 1) continue;
      const view = leadView(l), inScope = allScope || view === state.view;
      // Each facet counts what you would get by choosing that option, given every other filter.
      for (const f of FACETS) if ((!fails.length || fails[0] === f) && (inScope || f.pipe)) f.get(l).forEach(v => { counts[f.id][v] = (counts[f.id][v] || 0) + 1; });
      if (fails.length) continue;
      viewHits[view] = (viewHits[view] || 0) + 1;
      if (inScope) { out.push(l); rel.set(l, r); }
    }
    const sorts = { smart: nearSort, relevance: (a, b) => rel.get(b) - rel.get(a) || nearSort(a, b), name: byName, follow: (a, b) => followDate(a).localeCompare(followDate(b)) || nearSort(a, b), city: (a, b) => cityOf(a).localeCompare(cityOf(b)) || cell(a, 'Area').localeCompare(cell(b, 'Area')) || byName(a, b) };
    writeJson(sessionStorage, SESSION_KEY, F);
    return out.sort(sorts[currentSort()] || nearSort);
  }

  /* ---------- drawing ---------- */
  const PRIMARY = ['state', 'city', 'area', 'prof', 'issue', 'contact', 'status', 'stage', 'follow', 'pay', 'tab'];
  let pop = null;
  const apply = () => applyFilters();
  function clearAll() { F.sel = {}; F.q = ''; F.all = false; byId('search').value = ''; closePop(); hideSuggest(); apply(); }
  function options(id) {
    const f = facet(id), c = { ...counts[id] }; chosen(id).forEach(v => { c[v] ??= 0; });
    return Object.keys(c).sort(f.order ? (a, b) => f.order.indexOf(a) - f.order.indexOf(b) : (a, b) => c[b] - c[a] || labelOf(id, a).localeCompare(labelOf(id, b))).map(v => ({ v, n: c[v], label: labelOf(id, v) }));
  }
  function draw() {
    const bar = byId('facet-bar');
    if (!bar.children.length) {
      PRIMARY.forEach(id => { const b = btn('facet', '', () => openFacet(id, b)); b.dataset.facet = id; b.setAttribute('aria-haspopup', 'dialog'); bar.append(b); });
      const saved = btn('facet facet-saved', '★ Saved views', () => openSaved(saved)); saved.setAttribute('aria-haspopup', 'dialog'); bar.append(saved);
    }
    bar.querySelectorAll('[data-facet]').forEach(b => {
      const id = b.dataset.facet, sel = chosen(id);
      b.classList.toggle('on', sel.length > 0); b.setAttribute('aria-expanded', String(pop?.owner === b));
      b.replaceChildren(node('span', '', sel.length === 1 ? `${facet(id).name}: ${labelOf(id, sel[0])}` : facet(id).name), ...(sel.length > 1 ? [node('b', '', String(sel.length))] : []), node('i', 'caret'));
    });
    const chips = byId('active-chips'), list = [];
    FACETS.forEach(f => chosen(f.id).forEach(v => { const c = btn('chip', '', () => { toggle(f.id, v); apply(); }); c.append(node('small', '', f.name), labelOf(f.id, v), node('i', 'x', '×')); c.setAttribute('aria-label', `Remove filter ${f.name}: ${labelOf(f.id, v)}`); list.push(c); }));
    if (list.length || F.q) list.push(btn('chip-clear', 'Clear all', clearAll));
    chips.replaceChildren(...list); chips.hidden = !list.length;
    const note = byId('search-note'), bits = [];
    parsed.fixes.forEach(([from, to]) => { const s = node('span', 'fix'); s.append('No match for “' + from + '”, showing ', node('b', '', to)); bits.push(s); });
    const understood = parsed.rules.filter(r => r.label && !parsed.fixes.some(f => norm(r.label) === f[1]));
    if (understood.length) { const s = node('span'); s.append('Searching for ', ...understood.flatMap((r, i) => [i ? ' + ' : '', node('b', '', (r.neg ? 'not ' : '') + r.label)])); bits.push(s); }
    const elsewhere = allScope || !isActive() ? [] : Object.keys(VIEW_NAMES).filter(v => v !== state.view && viewHits[v]);
    if (elsewhere.length) { const s = node('span'); s.append(`Also found in ${elsewhere.map(v => `${VIEW_NAMES[v]} (${viewHits[v]})`).join(', ')}. `, btn('text-link', 'Show all stages', () => { F.all = true; apply(); })); bits.push(s); }
    note.replaceChildren(...bits); note.hidden = !bits.length;
    byId('scope-all').checked = allScope;
    byId('search-clear').hidden = !F.q;
    byId('sort-by').value = currentSort();
    byId('queue-order').textContent = 'LEAD QUEUE · SORTED BY ' + SORTS[currentSort()].toUpperCase();
    const profs = options('prof'), pills = byId('profession-pills'), total = new Set(chosen('prof')).size;
    const pill = (label, n, on, click) => { const b = btn('prof-pill' + (on ? ' active' : ''), '', click); b.append(label + ' ', node('b', '', String(n))); b.setAttribute('aria-pressed', String(on)); return b; };
    pills.replaceChildren(pill('All', profs.reduce((s, o) => s + o.n, 0), !total, () => { delete F.sel.prof; apply(); }), ...profs.map(o => pill(o.label, o.n, chosen('prof').includes(o.v), () => { toggle('prof', o.v); apply(); })));
    if (pop?.refresh) pop.refresh();
  }

  /* ---------- popovers ---------- */
  function closePop(focus) { if (!pop) return; const o = pop.owner; pop.box.remove(); pop.back.remove(); pop = null; o.setAttribute('aria-expanded', 'false'); if (focus) o.focus(); }
  function openPop(owner, label) {
    if (pop?.owner === owner) { closePop(); return null; }
    closePop(); hideSuggest();
    const back = node('div', 'pop-back'), box = node('div', 'facet-pop'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', label);
    back.addEventListener('click', () => closePop()); document.body.append(back, box);
    pop = { owner, box, back }; owner.setAttribute('aria-expanded', 'true'); return box;
  }
  function placePop() {
    if (!pop || innerWidth <= 700) return;
    const r = pop.owner.getBoundingClientRect();
    pop.box.style.top = r.bottom + scrollY + 6 + 'px'; pop.box.style.left = Math.max(8, Math.min(r.left, document.documentElement.clientWidth - pop.box.offsetWidth - 8)) + scrollX + 'px';
  }
  function openFacet(id, owner) {
    const f = facet(id), box = openPop(owner, 'Filter by ' + f.name); if (!box) return;
    const head = node('div', 'pop-head'), list = node('div', 'pop-list'), clear = btn('text-link', 'Clear', () => { delete F.sel[id]; apply(); });
    head.append(node('strong', '', f.name), clear, btn('pop-done', 'Done', () => closePop(true))); box.append(head);
    const order = options(id).map(o => o.v), find = node('input'); find.type = 'search'; find.placeholder = `Find ${f.name.toLowerCase()}…`; find.setAttribute('aria-label', find.placeholder);
    if (order.length > 8) box.append(find);
    box.append(list);
    const refresh = () => {
      const opts = options(id); opts.forEach(o => { if (!order.includes(o.v)) order.push(o.v); });
      const q = norm(find.value), focused = document.activeElement?.dataset?.value, top = list.scrollTop;
      const shown = opts.sort((a, b) => order.indexOf(a.v) - order.indexOf(b.v)).filter(o => !q || norm(o.label).includes(q));
      list.replaceChildren(...shown.map(o => {
        const row = node('label', 'pop-row' + (o.n ? '' : ' zero')), c = node('input'); c.type = 'checkbox'; c.checked = chosen(id).includes(o.v); c.dataset.value = o.v;
        c.addEventListener('change', () => { toggle(id, o.v); apply(); });
        row.append(c, node('span', '', o.label), node('b', '', String(o.n))); return row;
      }));
      if (!shown.length) list.append(node('p', 'pop-empty', 'Nothing to choose here with the current filters.'));
      list.scrollTop = top; clear.hidden = !chosen(id).length;
      if (focused !== undefined) [...list.querySelectorAll('input')].find(i => i.dataset.value === focused)?.focus({ preventScroll: true });
      placePop();
    };
    find.addEventListener('input', refresh); pop.refresh = refresh; refresh();
    if (innerWidth > 700) (find.isConnected ? find : list.querySelector('input'))?.focus({ preventScroll: true });
  }
  const PRESETS = [
    { name: 'Ready to WhatsApp (new, mobile)', sel: { contact: ['mobile'] }, view: 'new' },
    { name: 'No website, can WhatsApp', sel: { contact: ['mobile'] }, view: 'nosite' },
    { name: 'Follow-ups due', sel: { follow: ['overdue'] }, sort: 'follow' },
    { name: 'Site not opening at all', sel: { issue: ['WEBSITE_DOWN', 'HOSTING_EXPIRED', 'DOMAIN_PARKED'] }, view: 'new' }
  ];
  function useView(v) {
    F.sel = JSON.parse(JSON.stringify(v.sel || {})); F.q = v.q || ''; F.all = Boolean(v.all); F.sort = v.sort || 'smart'; byId('search').value = F.q; closePop();
    if (v.view && v.view !== state.view) location.hash = v.view; else apply();
  }
  function openSaved(owner) {
    const box = openPop(owner, 'Saved views'); if (!box) return;
    const redraw = () => {
      const saved = readJson(localStorage, VIEWS_KEY, []), head = node('div', 'pop-head'), list = node('div', 'pop-list');
      head.append(node('strong', '', 'Saved views'), btn('pop-done', 'Done', () => closePop(true)));
      const row = (v, i) => { const r = node('div', 'pop-view'); r.append(btn('', v.name, () => useView(v))); if (i !== undefined) { const d = btn('pop-del', '×', () => { saved.splice(i, 1); writeJson(localStorage, VIEWS_KEY, saved); redraw(); }); d.setAttribute('aria-label', 'Delete saved view ' + v.name); r.append(d); } return r; };
      list.append(...saved.map(row), node('p', 'pop-sub', 'Quick views'), ...PRESETS.map(v => row(v)));
      const form = node('form', 'pop-save'), name = node('input'); name.placeholder = 'Name this view'; name.maxLength = 40; name.setAttribute('aria-label', 'Name for the current filters');
      const go = node('button', '', 'Save'); go.type = 'submit'; form.append(name, go);
      form.addEventListener('submit', e => { e.preventDefault(); const n = name.value.trim(); if (!n) return; writeJson(localStorage, VIEWS_KEY, [...saved.filter(v => v.name !== n), { name: n, sel: F.sel, q: F.q, all: F.all, sort: F.sort, view: state.view }]); redraw(); });
      box.replaceChildren(head, list, ...(isActive() ? [form] : [node('p', 'pop-empty', 'Set some filters, then save them here with a name.')])); placePop();
    };
    redraw();
  }

  /* ---------- search suggestions ---------- */
  let cursor = -1;
  const sugBox = () => byId('search-suggest');
  function hideSuggest() { const b = sugBox(); if (!b) return; b.hidden = true; cursor = -1; byId('search').setAttribute('aria-expanded', 'false'); byId('search').removeAttribute('aria-activedescendant'); }
  const recent = () => readJson(localStorage, RECENT_KEY, []);
  function remember(q) { q = q.trim(); if (q.length > 2) writeJson(localStorage, RECENT_KEY, [q, ...recent().filter(x => x.toLowerCase() !== q.toLowerCase())].slice(0, 6)); }
  function setQuery(q) { F.q = q; byId('search').value = q; apply(); }
  function suggest() {
    const input = byId('search'), q = norm(input.value), groups = [];
    if (!q) {
      if (recent().length) groups.push(['Recent', recent().map(r => ({ label: r, go: () => setQuery(r) }))]);
      groups.push(['Try', ['dentists in pune', 'bad ssl andheri', 'website down with email', 'lawyers -mumbai'].map(t => ({ label: t, go: () => setQuery(t) }))]);
    } else {
      const facets = [];
      for (const id of ['city', 'state', 'area', 'prof', 'issue']) {
        const c = {}; state.leads.forEach(l => facet(id).get(l).forEach(v => { c[v] = (c[v] || 0) + 1; }));
        Object.keys(c).forEach(v => { const n = norm(labelOf(id, v)); if (!chosen(id).includes(v) && (n.startsWith(q) || n.includes(' ' + q))) facets.push({ label: labelOf(id, v), hint: `${facet(id).name} · ${c[v]}`, n: c[v], go: () => { toggle(id, v); setQuery(''); } }); });
      }
      if (facets.length) groups.push(['Filter by', facets.sort((a, b) => b.n - a.n).slice(0, 5)]);
      const hits = state.leads.map(l => [l, relevance(parsed, l)]).filter(h => h[1]).sort((a, b) => b[1] - a[1]).slice(0, 6);
      if (hits.length) groups.push(['Businesses', hits.map(([l]) => ({ label: cell(l, 'Business Name'), hint: [cell(l, 'Area') || cityOf(l), VIEW_NAMES[leadView(l)]].join(' · '), go: () => { remember(input.value); showDetails(l); } }))]);
    }
    const box = sugBox(); let n = 0; cursor = -1; box.replaceChildren();
    groups.forEach(([name, items]) => { box.append(node('p', 'sug-head', name)); items.forEach(it => {
      const b = btn('sug', '', () => { hideSuggest(); it.go(); }); b.id = 'sug-' + n++; b.tabIndex = -1; b.setAttribute('role', 'option');
      const t = node('span'); highlight(t, it.label); b.append(t); if (it.hint) b.append(node('small', '', it.hint)); box.append(b); }); });
    box.hidden = !n; input.setAttribute('aria-expanded', String(n > 0)); input.removeAttribute('aria-activedescendant');
  }
  function move(step) {
    const items = [...sugBox().querySelectorAll('.sug')]; if (sugBox().hidden || !items.length) { suggest(); return; }
    cursor = (cursor + step + items.length + (cursor < 0 && step < 0 ? 1 : 0)) % items.length;
    items.forEach((b, i) => { b.classList.toggle('on', i === cursor); b.setAttribute('aria-selected', String(i === cursor)); });
    items[cursor].scrollIntoView({ block: 'nearest' }); byId('search').setAttribute('aria-activedescendant', items[cursor].id);
  }
  function highlight(target, value) { // marks the words you typed
    const terms = norm(F.q).split(' ').filter(t => t.length > 1 && !STOP.has(t)).concat(parsed.fixes.map(f => f[1])).sort((a, b) => b.length - a.length);
    if (!terms.length) { target.append(value); return; }
    const re = new RegExp(`(?<![a-z0-9])(${terms.map(t => t.replace(/[^a-z0-9 ]/g, '')).filter(Boolean).join('|')})`, 'ig'); let at = 0;
    for (const m of value.matchAll(re)) { target.append(value.slice(at, m.index), node('mark', '', m[0])); at = m.index + m[0].length; }
    target.append(value.slice(at));
  }

  function init() {
    const saved = readJson(sessionStorage, SESSION_KEY, null);
    if (saved) { F.q = String(saved.q || ''); F.all = Boolean(saved.all); F.sort = SORTS[saved.sort] ? saved.sort : 'smart'; FACETS.forEach(f => { if (Array.isArray(saved.sel?.[f.id]) && saved.sel[f.id].length) F.sel[f.id] = saved.sel[f.id].map(String); }); }
    const input = byId('search'); input.value = F.q;
    byId('sort-by').replaceChildren(...Object.entries(SORTS).map(([v, l]) => new Option(l, v)));
    byId('sort-by').addEventListener('change', e => { F.sort = e.target.value; apply(); });
    byId('scope-all').addEventListener('change', e => { F.all = e.target.checked; if (!F.all) FACETS.forEach(f => { if (f.pipe) delete F.sel[f.id]; }); apply(); });
    let timer; const now = () => { clearTimeout(timer); F.q = input.value; apply(); };
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { now(); if (document.activeElement === input) suggest(); }, 120); });
    input.addEventListener('focus', suggest);
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); move(e.key === 'ArrowDown' ? 1 : -1); }
      else if (e.key === 'Enter') { e.preventDefault(); const pick = sugBox().querySelector('.sug.on'); if (pick) pick.click(); else { now(); remember(input.value); hideSuggest(); } }
      else if (e.key === 'Escape') { e.preventDefault(); if (!sugBox().hidden) hideSuggest(); else { input.value = ''; now(); } }
    });
    byId('search-clear').addEventListener('click', () => { input.value = ''; now(); input.focus(); });
    byId('empty-clear').addEventListener('click', clearAll);
    sugBox().addEventListener('mousedown', e => e.preventDefault());
    input.addEventListener('blur', hideSuggest);
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') closePop(true);
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !document.querySelector('dialog[open]') && !e.target.closest('input,textarea,select') && byId('lead-workspace').offsetParent) { e.preventDefault(); input.focus(); input.select(); }
    });
    addEventListener('resize', placePop);
  }
  // Clicking a stage tab always means "show me this stage".
  function onViewTab() { F.all = false; FACETS.forEach(f => { if (f.pipe) delete F.sel[f.id]; }); closePop(); }
  return { init, run, draw, highlight, onViewTab, closePop, isActive, parse: q => { buildIndex(); return parse(q); }, hits: () => viewHits, allScope: () => allScope, state: F };
})();
