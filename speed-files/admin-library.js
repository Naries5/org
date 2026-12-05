// Onglet « Épreuves » : la bibliothèque, commune à toutes les speeds.
// Chaque speed garde sa propre copie de l'épreuve (réponses, classement) ; tant que la copie n'a pas été lancée,
// elle suit les modifications faites ici.
let libView = 'list';
let libEditId = null;

function showLibView(v) {
  libView = v;
  $('#lib-list').hidden = v !== 'list';
  $('#lib-edit').hidden = v !== 'edit';
  if (v === 'list') renderLibrary();
}
$('#lib-back').addEventListener('click', () => { showLibView('list'); window.scrollTo({ top: 0 }); });

// Lit une épreuve de la bibliothèque ; la met à jour si elle date d'une ancienne version (ex. Pédantix sans les formes des mots)
async function fetchLib(id) {
  const l = await must(sb.from('speed_library').select('*').eq('id', id).single());
  const type = TYPES[l.type];
  if (type && type.needsUpgrade && type.needsUpgrade(l.config || {})) {
    const config = { ...l.config }; await type.prepare(config);
    const public_config = { ...type.publicConfig(config), rules: config.rules || '', video: config.video || '' };
    await must(sb.from('speed_library').update({ config, public_config }).eq('id', id));
    l.config = config; l.public_config = public_config;
    // Les copies pas encore lancées suivent
    await Promise.all(state.usage.filter(u => u.library_id === id && u.status === 'draft').map(u => must(sb.from('speed_trials').update({ config, public_config }).eq('id', u.id))));
  }
  return l;
}

function renderLibrary() {
  if (libView !== 'list') return;
  const lib = state.library;
  if (lib == null) return $('#lib-list').replaceChildren(h('section', { class: 'card' },
    h('p', { class: 'error' }, 'Lance update-53-speed-bibliotheque.sql dans Supabase pour activer la bibliothèque d’épreuves.')));
  const evTitle = id => (events.find(e => e.id === id) || {}).title || 'une speed supprimée';
  const usedIn = l => {
    const out = [];
    for (const u of state.usage.filter(x => x.library_id === l.id)) {
      const e = events.find(x => x.id === u.event_id);
      const tr = e && (e.tours || []).find(t => t.trial_id === u.id);
      out.push(`${evTitle(u.event_id)}${tr ? ' (' + (tr.label || 'tour ' + tr.n) + ')' : ''}`);
    }
    return out;
  };
  $('#lib-list').replaceChildren(h('section', { class: 'card' },
    h('div', { class: 'card-title' }, h('span', {}, 'Toutes les épreuves'),
      h('span', { class: 'muted', style: 'text-transform:none;letter-spacing:0' }, 'Communes à toutes les speeds · à placer dans le Programme')),
    lib.length ? h('div', { class: 'prog-table' }, lib.map(l => {
      const type = TYPES[l.type], used = usedIn(l);
      return h('div', { class: 'lib-row' },
        h('span', { class: 'prog-trial' }, h('strong', {}, l.title), h('span', { class: 'tag' }, type ? type.short || type.label : l.type)),
        h('span', { class: 'muted small' }, used.length ? 'Utilisée : ' + used.join(', ') : 'Pas encore dans un programme'),
        h('span', { class: 'prog-actions' },
          h('button', { class: 'small', onclick: () => openLibEditor(l.id) }, 'Modifier'),
          h('button', { class: 'small', onclick: async () => { try { testTrial(await fetchLib(l.id)); } catch (e) { showErr(e); } } }, '▶ Tester')));
    })) : h('p', { class: 'muted' }, 'Aucune épreuve pour l’instant.'),
    h('div', { class: 'actions' }, h('button', { class: 'primary', onclick: () => openLibEditor(null) }, '+ Nouvelle épreuve'))));
}

async function openLibEditor(id) {
  let l = null;
  if (id) { try { l = await fetchLib(id); } catch (e) { return showErr(e); } }
  libEditId = id;
  $('#lib-head').textContent = l ? l.title : 'Nouvelle épreuve';
  $('#t-type').value = l ? l.type : $('#t-type').value;
  $('#t-title').value = l ? l.title : '';
  renderTypeFields(l ? l.config : undefined);
  $('#lib-test').hidden = !l;
  $('#lib-del').hidden = !l;
  showLibView('edit');
  window.scrollTo({ top: 0 });
}
$('#t-type').addEventListener('change', () => renderTypeFields());

// Lit le formulaire et prépare la version publique
async function readTrialForm() {
  const title = $('#t-title').value.trim().slice(0, 120);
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

$('#lib-save').addEventListener('click', async () => {
  const btn = $('#lib-save'); btn.disabled = true;
  try {
    const row = await readTrialForm();
    if (libEditId) {
      await must(sb.from('speed_library').update({ ...row, updated_at: new Date().toISOString() }).eq('id', libEditId));
      // Les copies pas encore lancées, dans toutes les speeds, suivent la modification
      const drafts = state.usage.filter(u => u.library_id === libEditId && u.status === 'draft');
      await Promise.all(drafts.map(u => must(sb.from('speed_trials').update(row).eq('id', u.id))));
    } else {
      await must(sb.from('speed_library').insert(row));
    }
    if (typeof drAuto === 'function' && drAuto.done) drAuto.done.clear();   // une nouvelle épreuve peut aller directement sur son tour
    showErr(null); await load();
    flash('Épreuve enregistrée ✓');
    showLibView('list');
  } catch (e) { showErr(e); }
  finally { btn.disabled = false; }
});

$('#lib-test').addEventListener('click', async () => { try { testTrial(await fetchLib(libEditId)); } catch (e) { showErr(e); } });

$('#lib-del').addEventListener('click', async () => {
  const l = (state.library || []).find(x => x.id === libEditId); if (!l) return;
  const used = state.usage.filter(u => u.library_id === l.id).length;
  const ok = await act(() => must(sb.from('speed_library').delete().eq('id', l.id)),
    `Supprimer « ${l.title} » de la bibliothèque ?${used ? ` Les ${used} speed(s) qui l’utilisent gardent leur copie.` : ''}`);
  if (ok) showLibView('list');
});
