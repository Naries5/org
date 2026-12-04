// Onglet « Programme » : la liste des tours, chacun avec son épreuve ; « Modifier » ouvre le tour en grand ; « Tester » joue l'épreuve.
let progView = 'list';   // list | edit | test
let edit = null;         // { n, trialId } du tour ouvert (n = null : épreuve hors programme)

const TRIAL_STATE = { draft: ['prête', 'ok'], live: ['en cours', 'live'], closed: ['terminée', ''], published: ['jouée', ''] };

function showProgView(v) {
  progView = v;
  if ($('[data-panel=programme]').hidden) showTab('programme');
  $('#prog-list').hidden = v !== 'list';
  $('#prog-edit').hidden = v !== 'edit';
  $('#prog-test').hidden = v !== 'test';
  if (v === 'list') renderProgramme();
}
document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => { showProgView('list'); window.scrollTo({ top: 0 }); }));

// ---------- Liste ----------
function renderProgramme() {
  // Tour ouvert : on le réaffiche seulement si son épreuve change d'état (ex. « Remettre à zéro »), pour ne pas effacer la saisie
  if (progView === 'edit' && edit && edit.trialId) {
    const tr = state.trials.find(x => x.id === edit.trialId);
    if (!tr) return showProgView('list');
    if (tr.status !== edit.status) openEditor(edit.n, edit.trialId);
    return;
  }
  if (progView !== 'list' || !eventId) return;
  const list = tours();
  const now = ev().tour || 0;
  const linked = new Set(list.map(t => t.trial_id).filter(Boolean));
  const row = (t, tr) => {
    const type = tr && TYPES[tr.type];
    const st = tr && TRIAL_STATE[tr.status];
    const ftc = t && t.block === 'FTC';
    return h('div', { class: 'prog-row' + (t && t.n === now ? ' current' : '') },
      h('span', { class: 'tour-f' }, t ? (t.label || `Tour ${t.n}`) : '—'),
      h('span', { class: 'prog-theme' }, t ? (t.theme || h('span', { class: 'muted' }, 'sans thème')) : h('span', { class: 'muted' }, 'hors programme'),
        t && t.n === now ? h('span', { class: 'badge live', style: 'margin-left:8px' }, 'tour en cours') : null),
      h('span', { class: 'prog-trial' }, ftc ? h('span', { class: 'muted' }, 'FTC sur Discord')
        : tr ? [h('strong', {}, tr.title), h('span', { class: 'tag' }, type ? type.short || type.label : tr.type)]
        : h('span', { class: 'muted' }, 'pas encore d’épreuve')),
      h('span', { class: 'prog-state' }, st ? h('span', { class: 'pill ' + st[1] }, (st[1] === 'ok' ? '✓ ' : '') + st[0]) : null),
      h('span', { class: 'prog-actions' },
        tr ? [h('button', { class: 'small', onclick: () => openEditor(t ? t.n : null, tr.id) }, 'Modifier'), h('button', { class: 'small', onclick: () => testTrial(tr) }, '▶ Tester')]
          : ftc ? h('button', { class: 'small', onclick: () => openEditor(t.n, null) }, 'Modifier')
          : h('button', { class: 'small primary', onclick: () => openEditor(t.n, null) }, '+ Créer l’épreuve')));
  };
  const orphans = state.trials.filter(x => !linked.has(x.id));
  $('#prog-list').replaceChildren(
    h('section', { class: 'card' },
      h('div', { class: 'card-title' }, h('span', {}, 'Programme de la speed'), h('span', { class: 'muted', style: 'text-transform:none;letter-spacing:0' }, 'Les joueurs ne voient ni le tour ni le thème')),
      h('div', { class: 'prog-table' }, list.map(t => row(t, t.trial_id && state.trials.find(x => x.id === t.trial_id)))),
      h('div', { class: 'actions' }, h('button', { onclick: addTour }, '+ Ajouter un tour'))),
    orphans.length ? h('section', { class: 'card' },
      h('div', { class: 'card-title' }, 'Épreuves rattachées à aucun tour'),
      h('div', { class: 'prog-table' }, orphans.map(x => row(null, x)))) : '');
}

// Enregistre le programme (liste des tours)
async function saveTours(rows) {
  await must(sb.from('speed_events').update({ tours: rows.map((t, i) => ({ n: i + 1, block: t.block || 'Merge', label: (t.label || '').trim(), theme: (t.theme || '').trim(), trial: (t.trial || '').trim(), trial_id: t.trial_id || null })) }).eq('id', eventId));
  await loadEvents();
}
async function addTour() {
  const rows = tours().map(t => ({ ...t }));
  const last = rows[rows.length - 1] || {};
  rows.push({ block: last.block === 'FTC' ? 'Merge' : (last.block || 'Merge'), label: '', theme: '', trial: '', trial_id: null });
  await act(() => saveTours(rows));
  openEditor(rows.length, null);
}

// ---------- Un tour ouvert ----------
function openEditor(n, trialId) {
  const t = n ? tours().find(x => x.n === n) : null;
  const tr = trialId ? state.trials.find(x => x.id === trialId) : null;
  edit = { n, trialId: tr ? tr.id : null, status: tr ? tr.status : null };
  $('#pe-head').textContent = t ? `${t.label || 'Tour ' + t.n}${t.theme ? ' · ' + t.theme : ''}` : (tr ? tr.title : 'Épreuve');
  // Le tour
  $('#pe-label').value = t ? t.label || '' : '';
  $('#pe-block').value = t ? t.block || 'Merge' : 'Merge';
  $('#pe-theme').value = t ? t.theme || '' : '';
  $('#pe-notes').value = t ? t.trial || '' : '';
  $('#pe-label').closest('.card').hidden = !t;
  $('#pe-del-tour').hidden = !t;
  // L'épreuve : formulaire si elle n'a pas encore été jouée, sinon son résultat
  const ftc = t && t.block === 'FTC';
  $('#pe-trial').hidden = ftc;
  const played = tr && tr.status !== 'draft';
  $('#pe-played').replaceChildren(played ? h('div', {},
    h('p', { class: 'note' }, 'Cette épreuve a déjà été lancée : elle ne se modifie plus. « Remettre à zéro » efface les réponses et la rend modifiable.'),
    trialCard(tr)) : '');
  $('#trial-form').hidden = played;
  if (!played) {
    $('#t-type').value = tr ? tr.type : $('#t-type').value;
    $('#t-title').value = tr ? tr.title : (t && t.theme) || '';
    renderTypeFields(tr ? tr.config : undefined);
  }
  $('#pe-test').hidden = !tr;
  $('#pe-del-trial').hidden = !tr;
  $('#pe-save').textContent = tr || !t ? 'Enregistrer' : 'Enregistrer le tour et l’épreuve';
  showProgView('edit');
  window.scrollTo({ top: 0 });
}
$('#t-type').addEventListener('change', () => renderTypeFields());

// Lit le formulaire de l'épreuve ; null si on ne crée pas d'épreuve (titre vide)
async function readTrialForm() {
  if ($('#trial-form').hidden || $('#pe-trial').hidden) return null;
  const title = $('#t-title').value.trim().slice(0, 120);
  if (!title && !edit.trialId) return null;
  if (!title) throw new Error('Donne un titre à l’épreuve.');
  const key = $('#t-type').value, type = TYPES[key];
  const config = {};
  for (const el of $('#t-fields').querySelectorAll('[data-key]')) {
    config[el.dataset.key] = el.dataset.kind === 'lines' ? el.value.split('\n').map(x => x.trim()).filter(Boolean)
      : el.dataset.kind === 'check' ? el.checked : el.value.trim();
  }
  if (type.prepare) { flash('Préparation de l’épreuve…'); await type.prepare(config); }
  const msg = type.validate ? type.validate(config) : null;
  if (msg) throw new Error(msg);
  // Les joueurs reçoivent la version publique + les règles et la vidéo
  return { title, type: key, config, public_config: { ...type.publicConfig(config), rules: config.rules || '', video: config.video || '' } };
}

$('#pe-save').addEventListener('click', async () => {
  const btn = $('#pe-save'); btn.disabled = true;
  try {
    const row = await readTrialForm();
    let trialId = edit.trialId;
    if (row && trialId) await must(sb.from('speed_trials').update(row).eq('id', trialId));
    if (row && !trialId) trialId = (await must(sb.from('speed_trials').insert({ event_id: eventId, ...row }).select().single())).id;
    if (edit.n) {
      const rows = tours().map(t => ({ ...t, trial_id: t.trial_id === trialId && t.n !== edit.n ? null : t.trial_id }));
      const t = rows.find(x => x.n === edit.n);
      Object.assign(t, { label: $('#pe-label').value, block: $('#pe-block').value, theme: $('#pe-theme').value, trial: $('#pe-notes').value, trial_id: trialId || t.trial_id || null });
      await saveTours(rows);
    }
    showErr(null); await load();
    flash('Enregistré ✓');
    showProgView('list');
  } catch (e) { showErr(e); }
  finally { btn.disabled = false; }
});

$('#pe-test').addEventListener('click', () => { const tr = state.trials.find(x => x.id === edit.trialId); if (tr) testTrial(tr); });

$('#pe-del-trial').addEventListener('click', async () => {
  const tr = state.trials.find(x => x.id === edit.trialId); if (!tr) return;
  const ok = await act(async () => {
    await must(sb.from('speed_trials').delete().eq('id', tr.id));
    if (tours().some(t => t.trial_id === tr.id)) await saveTours(tours().map(t => ({ ...t, trial_id: t.trial_id === tr.id ? null : t.trial_id })));
  }, `Supprimer l’épreuve « ${tr.title} » et ses réponses ?`);
  if (ok) showProgView('list');
});

$('#pe-del-tour').addEventListener('click', async () => {
  const t = tours().find(x => x.n === edit.n); if (!t) return;
  const ok = await act(() => saveTours(tours().filter(x => x.n !== edit.n)),
    `Retirer le tour ${t.label || t.n} du programme ?${t.trial_id ? ' Son épreuve est gardée (« rattachée à aucun tour »).' : ''}`);
  if (ok) showProgView('list');
});
