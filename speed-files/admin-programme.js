// Onglet « Programme » : les tours de cette speed ; chaque tour reçoit une épreuve de la bibliothèque (onglet Épreuves).
let progView = 'list';   // list | edit
let edit = null;         // tour ouvert : { n, status }

const TRIAL_STATE = { draft: ['prête', 'ok'], live: ['en cours', 'live'], closed: ['terminée', ''], published: ['jouée', ''] };

function showProgView(v) {
  progView = v;
  $('#prog-list').hidden = v !== 'list';
  $('#prog-edit').hidden = v !== 'edit';
  if (v === 'list') renderProgramme();
}
$('#prog-back').addEventListener('click', () => { showProgView('list'); window.scrollTo({ top: 0 }); });

const tourTrial = t => t && t.trial_id ? state.trials.find(x => x.id === t.trial_id) : null;

function renderProgramme() {
  // Tour ouvert : réaffiché seulement si son épreuve change d'état (ex. « Remettre à zéro »)
  if (progView === 'edit' && edit) {
    const tr = tourTrial(tours().find(x => x.n === edit.n));
    if ((tr ? tr.status : null) !== edit.status) openTour(edit.n);
    return;
  }
  if (progView !== 'list' || !eventId) return;
  const now = ev().tour || 0;
  const row = t => {
    const tr = tourTrial(t), type = tr && TYPES[tr.type], st = tr && TRIAL_STATE[tr.status], ftc = t.block === 'FTC';
    return h('div', { class: 'prog-row' + (t.n === now ? ' current' : '') },
      h('span', { class: 'tour-f' }, t.label || `Tour ${t.n}`),
      h('span', { class: 'prog-theme' }, t.theme || h('span', { class: 'muted' }, 'sans thème'),
        t.n === now ? h('span', { class: 'badge live', style: 'margin-left:8px' }, 'tour en cours') : null),
      h('span', { class: 'prog-trial' }, ftc ? h('span', { class: 'muted' }, 'FTC sur Discord')
        : tr ? [h('strong', {}, tr.title), h('span', { class: 'tag' }, type ? type.short || type.label : tr.type)]
        : h('span', { class: 'muted' }, 'pas d’épreuve choisie')),
      h('span', { class: 'prog-state' }, st ? h('span', { class: 'pill ' + st[1] }, (st[1] === 'ok' ? '✓ ' : '') + st[0]) : null),
      h('span', { class: 'prog-actions' },
        tr ? h('button', { class: 'small', onclick: () => testTrial(tr) }, '▶ Tester') : null,
        h('button', { class: 'small' + (tr || ftc ? '' : ' primary'), onclick: () => openTour(t.n) }, tr || ftc ? 'Modifier' : 'Choisir l’épreuve')));
  };
  $('#prog-list').replaceChildren(h('section', { class: 'card' },
    h('div', { class: 'card-title' }, h('span', {}, `Programme · ${ev().title || ''}`), h('span', { class: 'muted', style: 'text-transform:none;letter-spacing:0' }, 'Les joueurs ne voient ni le tour ni le thème')),
    h('div', { class: 'prog-table' }, tours().map(row)),
    h('div', { class: 'actions' }, h('button', { onclick: addTour }, '+ Ajouter un tour'), h('button', { class: 'link', onclick: () => showTab('epreuves') }, 'Gérer les épreuves →'))));
}

async function saveTours(rows) {
  await must(sb.from('speed_events').update({ tours: rows.map((t, i) => ({ n: i + 1, block: t.block || 'Merge', label: (t.label || '').trim(), theme: (t.theme || '').trim(), trial: (t.trial || '').trim(), trial_id: t.trial_id || null })) }).eq('id', eventId));
  await loadEvents();
}
async function addTour() {
  const rows = tours().map(t => ({ ...t }));
  const last = rows[rows.length - 1] || {};
  rows.push({ block: last.block === 'FTC' ? 'Merge' : (last.block || 'Merge'), label: '', theme: '', trial: '', trial_id: null });
  if (await act(() => saveTours(rows))) openTour(rows.length);
}

// ---------- Un tour ----------
function openTour(n) {
  const t = tours().find(x => x.n === n); if (!t) return;
  const tr = tourTrial(t);
  edit = { n, status: tr ? tr.status : null };
  $('#pe-head').textContent = `${t.label || 'Tour ' + t.n}${t.theme ? ' · ' + t.theme : ''}`;
  $('#pe-label').value = t.label || '';
  $('#pe-block').value = t.block || 'Merge';
  $('#pe-theme').value = t.theme || '';
  $('#pe-notes').value = t.trial || '';
  const played = tr && tr.status !== 'draft';
  // Choix de l'épreuve dans la bibliothèque (bloqué si elle a déjà été lancée dans cette speed)
  const lib = state.library || [];
  const sel = $('#pe-trial');
  sel.replaceChildren(h('option', { value: '' }, '— aucune —'),
    ...lib.map(l => h('option', { value: l.id }, `${l.title} · ${(TYPES[l.type] || {}).short || l.type}`)),
    tr && !lib.some(l => l.id === tr.library_id) ? h('option', { value: 'keep:' + tr.id }, `${tr.title} (copie de cette speed)`) : '');
  sel.value = tr ? (lib.some(l => l.id === tr.library_id) ? tr.library_id : 'keep:' + tr.id) : '';
  sel.disabled = !!played;
  $('#pe-trial-row').hidden = t.block === 'FTC';
  $('#pe-played').replaceChildren(played ? h('div', {},
    h('p', { class: 'note' }, 'L’épreuve de ce tour a déjà été lancée : son classement est ci-dessous. « Remettre à zéro » la rend à nouveau modifiable.'),
    trialCard(tr)) : '');
  showProgView('edit');
  window.scrollTo({ top: 0 });
}

$('#pe-save').addEventListener('click', async () => {
  const btn = $('#pe-save'); btn.disabled = true;
  try {
    const rows = tours().map(t => ({ ...t }));
    const t = rows.find(x => x.n === edit.n);
    const cur = tourTrial(t);
    const choice = $('#pe-trial').value;
    Object.assign(t, { label: $('#pe-label').value, block: $('#pe-block').value, theme: $('#pe-theme').value, trial: $('#pe-notes').value });
    const same = choice === '' ? !cur : cur && (choice === 'keep:' + cur.id || choice === cur.library_id);
    if (!$('#pe-trial').disabled && !same) {
      if (choice) {
        // Copie de l'épreuve de la bibliothèque dans cette speed
        const l = await must(sb.from('speed_library').select('*').eq('id', choice).single());
        const copy = await must(sb.from('speed_trials').insert({ event_id: eventId, title: l.title, type: l.type, config: l.config, public_config: l.public_config, library_id: l.id }).select().single());
        t.trial_id = copy.id;
      } else t.trial_id = null;
      // L'ancienne copie, jamais lancée, n'a plus d'usage
      if (cur && cur.status === 'draft' && cur.library_id && !rows.some(x => x.trial_id === cur.id)) await must(sb.from('speed_trials').delete().eq('id', cur.id));
    }
    await saveTours(rows);
    showErr(null); await load();
    flash('Tour enregistré ✓');
    showProgView('list');
  } catch (e) { showErr(e); }
  finally { btn.disabled = false; }
});

$('#pe-del-tour').addEventListener('click', async () => {
  const t = tours().find(x => x.n === edit.n); if (!t) return;
  const ok = await act(() => saveTours(tours().filter(x => x.n !== edit.n)), `Retirer le tour ${t.label || t.n} du programme ?`);
  if (ok) showProgView('list');
});

// ---------- Speed Danganronpa : ses épreuves attitrées, en un clic ----------
// Pour chaque tour : l'épreuve de la bibliothèque déjà existante de ce type (sinon elle est créée avec son contenu définitif).
const DR_PAIRS = [
  'Espoir ; Desespoir ; Desespoir', 'Pourquoi je suis con ? ; Pourquoi je suis moche ? ; Pourquoi je suis moche ?', 'Caca Bleu ; Caca Vert ; Caca Bleu',
  'Minecraft ; Fortnite ; Fortnite', 'Gauche ; Droite ; Droite', 'Lune ; Soleil ; Lune', 'Kebab ; Tacos ; Kebab', 'Été ; Hiver ; Hiver',
  'Comment se faire des amis ? ; Comment trouver l\'amour ? ; Comment trouver l\'amour ?', 'Comment faire du riz ? ; Comment faire des pâtes ? ; Comment faire des pâtes ?',
  'Squeezie ; Gabriel Attal ; Squeezie', 'Danganronpa ; Ace Attorney ; Ace Attorney', 'Noir ; Blanc ; Noir', 'Tinder ; Basic Fit ; Tinder', 'Argent ; Livre ; Argent',
];
const DR_PLAN = [
  { tour: 'F16 - F15', type: 'plus_recherche', title: 'La Recherche Ultime', config: { pairs: DR_PAIRS } },
  { tour: 'F14 - F13', type: 'clues', title: 'Le Juge Ultime', config: {} },
  { tour: 'F10', type: 'stratege', title: 'Le Stratège Ultime', config: {} },
  { tour: 'F9', type: 'pedantix', title: 'Le ??? Ultime', config: null },          // texte collé par Naries : on ne le crée pas ici
  { tour: 'F8', type: 'grille_mots', title: 'L’Encyclopédiste Ultime', config: {} },
  { tour: 'F7', type: 'cluedo', title: 'Le Détective Ultime', config: {} },
  { tour: 'F6', type: 'chrono', title: 'Le maître du temps Ultime', config: {} },
  { tour: 'F3', type: 'mastermind', title: 'Le Mastermind', config: {} },
];
const normLabel = l => String(l || '').replace(/\s+/g, '').replace(/[–—]/g, '-').toUpperCase();
const defaultsOf = type => Object.fromEntries([...type.fields, ...(window.SPEED_COMMON_FIELDS || [])].map(f =>
  [f.key, f.value !== undefined ? f.value : f.kind === 'select' ? f.options[0][0] : f.kind === 'check' ? false : f.kind === 'lines' ? [] : '']));

async function setupDanganronpa() {
  const lib = await must(sb.from('speed_library').select('*').order('updated_at', { ascending: false }));
  const report = [];
  const rows = tours().map(t => ({ ...t }));
  // Thèmes de ta saison (sauf ceux que tu as écrits toi-même)
  for (const t of rows) {
    const d = DEFAULT_TOURS.find(x => normLabel(x.label) === normLabel(t.label));
    if (d && d.theme && (!t.theme || OLD_THEMES.includes(t.theme))) { t.theme = d.theme; if (!t.trial) t.trial = d.trial; }
  }
  for (const spec of DR_PLAN) {
    const type = TYPES[spec.type];
    // 1. L'épreuve de la bibliothèque : même titre de préférence, sinon la plus récente de ce type
    const same = lib.filter(l => l.type === spec.type);
    let l = same.find(x => x.title === spec.title) || same[0];
    if (!l && spec.config) {
      flash(`Création : ${spec.title}…`);
      const config = { ...defaultsOf(type), ...spec.config };
      if (type.autoGenerate) await type.autoGenerate(config);
      if (type.prepare) await type.prepare(config);
      const msg = type.validate ? type.validate(config) : null;
      if (msg) throw new Error(`${spec.title} : ${msg}`);
      l = await must(sb.from('speed_library').insert({ title: spec.title, type: spec.type, config, public_config: { ...type.publicConfig(config), rules: config.rules || '', video: config.video || '' } }).select().single());
    }
    const t = rows.find(x => normLabel(x.label) === normLabel(spec.tour));
    if (!l) { report.push(`${spec.tour} : pas d’épreuve « ${type.short} » dans la bibliothèque`); continue; }
    if (!t) { report.push(`${spec.tour} : tour introuvable dans le programme`); continue; }
    // 2. Sa copie dans cette speed, placée sur le tour (sauf si l'épreuve du tour a déjà été lancée)
    const cur = t.trial_id && state.trials.find(x => x.id === t.trial_id);
    if (cur && cur.library_id === l.id) { report.push(`${spec.tour} : ${l.title} ✓`); continue; }
    if (cur && cur.status !== 'draft') { report.push(`${spec.tour} : épreuve déjà lancée, pas touchée`); continue; }
    const copy = await must(sb.from('speed_trials').insert({ event_id: eventId, title: l.title, type: l.type, config: l.config, public_config: l.public_config, library_id: l.id }).select().single());
    t.trial_id = copy.id;
    if (cur && cur.status === 'draft' && cur.library_id) await must(sb.from('speed_trials').delete().eq('id', cur.id));
    report.push(`${spec.tour} : ${l.title} ✓`);
  }
  await saveTours(rows);
  await load();
  return report;
}

function drButton() {
  return h('button', { class: 'accent', onclick: async e => {
    const btn = e.currentTarget; btn.disabled = true; btn.textContent = 'Préparation…';
    try {
      const report = await setupDanganronpa();
      showErr(null);
      $('#prog-list').prepend(h('section', { class: 'card' }, h('div', { class: 'card-title' }, 'Speed Danganronpa préparée'), h('ul', {}, report.map(r => h('li', {}, r)))));
    } catch (err) { showErr(err); }
    finally { btn.disabled = false; btn.textContent = '🐻 Préparer les épreuves Danganronpa'; }
  } }, '🐻 Préparer les épreuves Danganronpa');
}

// Mise en place automatique : à l'ouverture d'une speed, chaque tour prévu reçoit son épreuve, sans rien cliquer
function drNeeded() {
  const lib = state.library || [];
  return DR_PLAN.some(spec => {
    const t = tours().find(x => normLabel(x.label) === normLabel(spec.tour));
    if (!t) return false;
    const cur = t.trial_id && state.trials.find(x => x.id === t.trial_id);
    if (cur && cur.status !== 'draft') return false;
    const want = lib.filter(l => l.type === spec.type);
    if (!want.length) return !!spec.config;                // à créer
    return !cur || !want.some(l => l.id === cur.library_id) || cur.type !== spec.type;
  }) || tours().some(t => OLD_THEMES.includes(t.theme));
}
async function drAuto() {
  if (!eventId || state.library == null) return;
  drAuto.done = drAuto.done || new Set();
  if (drAuto.done.has(eventId)) return;
  drAuto.done.add(eventId);
  if (!drNeeded()) return;
  try { await setupDanganronpa(); flash('Épreuves Danganronpa en place dans le programme ✓'); }
  catch (e) { showErr(e); }
}
