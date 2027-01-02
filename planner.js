// Run planner: choose a country, city, localities, categories and problems, see what the run will cost
// and how long it will take, then copy one "plan" line into GitHub's run form. No secrets are involved.
(() => {
  const DATA = window.PLANNER_DATA || {};
  const CATEGORIES = ['restaurants','dentists','clinics','hospitals','law firms','real estate brokers','salons','gyms','cafes','interior designers','pharmacies','nursing homes','diagnostic centres','pathology labs','maternity homes'];
  // Healthcare focus: recent state rules are reported to require websites for these businesses (not verified as in force).
  const STATE_HINTS = {
    'Maharashtra': ['hospitals','clinics','dentists','nursing homes','diagnostic centres','pathology labs','maternity homes'],
    'Uttar Pradesh': ['pharmacies','hospitals','clinics','nursing homes','diagnostic centres']
  };
  const PROBLEMS = [['BAD_SSL','Bad SSL'],['DOMAIN_PARKED','Domain parked'],['HOSTING_EXPIRED','Hosting expired'],['WEBSITE_DOWN','Website down'],['NO_HTTPS','No HTTPS'],['NOT_MOBILE_FRIENDLY','Not mobile-friendly']];
  // Businesses with no real website at all (separate from broken-site problems; off by default).
  const NO_SITE = [['NO_WEBSITE','No website'],['SOCIAL_MEDIA_AS_WEBSITE','Social page only']];
  const ALL_PROBLEMS = [...PROBLEMS, ...NO_SITE];
  const MAX_PER_REQUEST_RUN = 5000, FREE_MONTHLY = 7000, RUN_LIMIT_MIN = 330, PACE_PER_HOUR = 150;
  const RUN_URL = 'https://github.com/yashvora75/lead-bot/actions/workflows/cloud-finder.yml';
  const KEY = 'leadDeskPlanner';
  const $ = id => document.getElementById(id);
  const make = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  let st;

  function load() {
    const first = Object.keys(DATA)[0] || 'IN';
    const base = {country: first, city: Object.keys((DATA[first] || {cities: {}}).cities)[0] || '', areas: null, extraAreas: [],
      cats: ['restaurants','dentists','clinics'], extraCats: '', probs: PROBLEMS.map(p => p[0]), pages: 3};
    // (no-website problems stay off until ticked)
    try { return Object.assign(base, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { return base; }
  }
  const country = () => DATA[st.country] || DATA[Object.keys(DATA)[0]];
  const cityInfo = () => (country().cities[st.city] || Object.values(country().cities)[0]);
  const allAreas = () => [...cityInfo().areas, ...st.extraAreas.filter(a => !cityInfo().areas.includes(a))];
  const chosenAreas = () => { const all = allAreas(); return st.areas ? all.filter(a => st.areas.includes(a)) : cityInfo().areas.slice(); };
  const chosenCats = () => [...st.cats, ...st.extraCats.split(',').map(s => s.trim()).filter(Boolean)].filter((c, i, a) => a.indexOf(c) === i);

  function offsetMinutes(tz, date) {
    const part = new Intl.DateTimeFormat('en-US', {timeZone: tz, timeZoneName: 'longOffset'}).formatToParts(date).find(p => p.type === 'timeZoneName').value;
    const m = part.match(/([+-])(\d\d):?(\d\d)?/);
    return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0)) : 0;
  }
  function clock(minutes) {
    const m = ((minutes % 1440) + 1440) % 1440, h = Math.floor(m / 60);
    return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  }
  function emailTimes() {
    if (st.country === 'IN') return 'Indian leads are emailed 9:00 AM – 7:00 PM IST, every day.';
    const now = new Date(), shift = offsetMinutes('Asia/Kolkata', now) - offsetMinutes(cityInfo().tz, now);
    return `International leads are emailed 9:00 AM – 12:00 PM ${st.city} time, Monday to Friday. Today that is ${clock(9 * 60 + shift)} – ${clock(12 * 60 + shift)} in India.`;
  }
  function chips(parent, items, isOn, toggle, cls) {
    parent.replaceChildren();
    items.forEach(([value, label]) => {
      const b = make('button', 'pl-chip' + (cls ? ' ' + cls : ''), label);
      b.type = 'button'; b.setAttribute('aria-pressed', String(isOn(value)));
      b.addEventListener('click', () => { toggle(value); save(); render(); });
      parent.append(b);
    });
  }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };

  function plan() {
    const areas = chosenAreas(), preset = cityInfo().areas;
    const auto = areas.length === preset.length && areas.every((a, i) => a === preset[i]);
    return {city: st.city, region: st.country, areas: auto ? 'auto' : areas, categories: chosenCats(), problems: st.probs, pages: st.pages, size: 20};
  }
  function render() {
    const countrySel = $('pl-country'), citySel = $('pl-city');
    countrySel.replaceChildren(...Object.entries(DATA).map(([code, c]) => { const o = make('option', '', c.name); o.value = code; return o; }));
    countrySel.value = st.country;
    const cityOption = c => { const o = make('option', '', c); o.value = c; return o; };
    const cityNames = Object.keys(country().cities), states = [...new Set(cityNames.map(c => country().cities[c].state).filter(Boolean))];
    if (states.length) {
      const groups = states.map(s => { const g = make('optgroup'); g.label = s; cityNames.filter(c => country().cities[c].state === s).forEach(c => g.append(cityOption(c))); return g; });
      const others = cityNames.filter(c => !country().cities[c].state), og = make('optgroup'); og.label = 'Other cities'; others.forEach(c => og.append(cityOption(c)));
      citySel.replaceChildren(...groups, ...(others.length ? [og] : []));
    } else citySel.replaceChildren(...cityNames.map(cityOption));
    if (!country().cities[st.city]) st.city = Object.keys(country().cities)[0];
    citySel.value = st.city;
    const areaOn = a => chosenAreas().includes(a);
    chips($('pl-areas'), allAreas().map(a => [a, a]), areaOn, a => {
      const cur = chosenAreas(); st.areas = cur.includes(a) ? cur.filter(x => x !== a) : [...cur, a];
    });
    let hint = $('pl-hint');
    if (!hint) { hint = make('div', 'pl-note'); hint.id = 'pl-hint'; $('pl-cats').before(hint); }
    const hintCats = STATE_HINTS[cityInfo().state] || [];
    hint.replaceChildren(); hint.hidden = !hintCats.length;
    if (hintCats.length) {
      const b = make('button', 'pl-mini', `Use suggested ${cityInfo().state} healthcare categories`); b.type = 'button';
      b.addEventListener('click', () => { st.cats = hintCats.slice(0, 15); save(); render(); });
      hint.append(make('span', '', `${cityInfo().state}: ${hintCats.join(', ')}. `), b);
    }
    chips($('pl-cats'), CATEGORIES.map(c => [c, c]), c => st.cats.includes(c), c => { st.cats = st.cats.includes(c) ? st.cats.filter(x => x !== c) : [...st.cats, c]; });
    chips($('pl-probs'), ALL_PROBLEMS, p => st.probs.includes(p), p => { st.probs = st.probs.includes(p) ? st.probs.filter(x => x !== p) : [...st.probs, p]; }, 'warn');
    let siteNote = $('pl-site-note');
    if (!siteNote) { siteNote = make('p', 'pl-note'); siteNote.id = 'pl-site-note'; $('pl-probs').after(siteNote); }
    siteNote.textContent = 'No website / Social page only find businesses that have no real website at all (no site on Google, or only a Facebook/Instagram page). They need a phone number and at least 5 Google reviews, so inactive listings are skipped. These leads have no email, so they are for calling and WhatsApp.';
    $('pl-pages').value = String(st.pages);
    $('pl-extra-cats').value = st.extraCats;

    const areas = chosenAreas(), cats = chosenCats(), requests = areas.length * cats.length * st.pages;
    const minutes = Math.round(requests / PACE_PER_HOUR * 60);
    const problems = [];
    if (!areas.length) problems.push('Pick at least one locality.');
    if (areas.length > 30) problems.push('Use 30 localities or fewer per run.');
    if (!cats.length) problems.push('Pick at least one category.');
    if (cats.length > 15) problems.push('Use 15 categories or fewer per run.');
    if (!st.probs.length) problems.push('Pick at least one website problem.');
    if (requests > MAX_PER_REQUEST_RUN) problems.push('Over the 5,000 requests per run cap.');
    const side = $('pl-summary'); side.replaceChildren();
    const stat = (label, value, badge) => { const r = make('div', 'pl-stat'); r.append(make('span', '', label)); const v = make('b', '', value); r.append(v);
      if (badge) { const x = make('span', 'pl-badge ' + badge[0], badge[1]); r.append(x); } side.append(r); };
    stat('Localities × categories × pages', `${areas.length} × ${cats.length} × ${st.pages}`);
    stat('Google requests', requests.toLocaleString());
    stat('Share of 7,000 free / month', Math.round(requests / FREE_MONTHLY * 100) + '%', requests > FREE_MONTHLY ? ['bad', 'Over'] : requests > FREE_MONTHLY * 0.5 ? ['warn', 'Big'] : ['ok', 'OK']);
    stat('Rough run time', minutes >= 60 ? `${(minutes / 60).toFixed(1)} h` : `${minutes} min`, minutes > RUN_LIMIT_MIN ? ['bad', 'Too long'] : minutes > RUN_LIMIT_MIN * 0.75 ? ['warn', 'Tight'] : ['ok', 'Fits']);
    const note = make('p', 'pl-note', `GitHub stops a run after 5.5 hours; anything found before that is kept. Time is a rough estimate (about ${PACE_PER_HOUR} requests an hour) and will be tuned after real runs. ` + emailTimes());
    side.append(note);
    problems.forEach(t => side.append(make('p', 'pl-note', '⚠ ' + t)));
    const per = cats.length * st.pages || 1, fitAreas = Math.max(1, Math.floor((PACE_PER_HOUR * RUN_LIMIT_MIN / 60 * 0.9) / per));
    $('pl-fit').hidden = !(minutes > RUN_LIMIT_MIN && areas.length > fitAreas);
    $('pl-fit').textContent = `Fit to one run (${fitAreas} localities)`;
    $('pl-fit').onclick = () => { st.areas = areas.slice(0, fitAreas); save(); render(); };
    const ok = !problems.length;
    $('pl-plan').value = ok ? JSON.stringify(plan()) : '';
    $('pl-copy').disabled = !ok;
  }

  function init() {
    st = load();
    $('open-planner').addEventListener('click', () => { render(); $('planner').showModal(); });
    $('close-planner').addEventListener('click', () => $('planner').close());
    $('pl-country').addEventListener('change', e => { st.country = e.target.value; st.city = Object.keys(country().cities)[0]; st.areas = null; st.extraAreas = []; save(); render(); });
    $('pl-city').addEventListener('change', e => { st.city = e.target.value; st.areas = null; st.extraAreas = []; save(); render(); });
    $('pl-pages').addEventListener('change', e => { st.pages = Number(e.target.value); save(); render(); });
    $('pl-extra-cats').addEventListener('input', e => { st.extraCats = e.target.value; save(); render(); });
    $('pl-all').addEventListener('click', () => { st.areas = allAreas(); save(); render(); });
    $('pl-none').addEventListener('click', () => { st.areas = []; save(); render(); });
    $('pl-quick').addEventListener('click', () => { st.areas = allAreas().slice(0, 1); st.cats = st.cats.slice(0, 2); st.pages = 1; save(); render(); });
    $('pl-add-area').addEventListener('click', () => {
      const v = $('pl-new-area').value.trim();
      if (v && v.length <= 120 && !allAreas().includes(v)) { const cur = chosenAreas(); st.extraAreas = [...st.extraAreas, v]; st.areas = [...cur, v]; $('pl-new-area').value = ''; save(); render(); }
    });
    $('pl-copy').addEventListener('click', async () => {
      const box = $('pl-plan'); box.select();
      try { await navigator.clipboard.writeText(box.value); } catch { document.execCommand('copy'); }
      $('pl-copy').textContent = 'Copied ✓'; setTimeout(() => { $('pl-copy').textContent = 'Copy plan'; }, 1800);
    });
    $('pl-open').href = RUN_URL;
  }
  document.addEventListener('DOMContentLoaded', init);
})();
