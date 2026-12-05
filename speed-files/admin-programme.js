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
