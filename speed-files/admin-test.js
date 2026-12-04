// Onglet « Tester » : jouer une épreuve comme un joueur, sans rien enregistrer.
function renderTestList() {
  const rows = tours().filter(t => t.block !== 'FTC').map(t => {
    const tr = t.trial_id && state.trials.find(x => x.id === t.trial_id);
    return h('div', { class: 'test-row' },
      h('span', { class: 'tour-f' }, t.label || `Tour ${t.n}`),
      h('span', {}, tr ? tr.title : h('span', { class: 'muted' }, 'pas encore d’épreuve')),
      tr ? h('span', { class: 'muted small' }, (TYPES[tr.type] || {}).label || tr.type) : h('span', {}),
      tr ? h('button', { class: 'accent', onclick: () => testTrial(tr) }, '▶ Tester') : h('button', { onclick: () => { showTab('epreuves'); newTrialFor(t); } }, '+ Créer'));
  });
  const others = state.trials.filter(x => !tours().some(t => t.trial_id === x.id));
  $('#test-list').replaceChildren(...rows, ...others.map(x => h('div', { class: 'test-row' },
    h('span', { class: 'tour-f' }, '—'), h('span', {}, x.title), h('span', { class: 'muted small' }, 'hors programme'),
    h('button', { onclick: () => testTrial(x) }, '▶ Tester'))));
}

function testTrial(t) {
  showTab('tester');
  const type = TYPES[t.type];
  const stage = $('#test-stage');
  const cfg = t.public_config || (type ? type.publicConfig(t.config || {}) : {});
  const panel = h('section', { class: 'panel test-panel' });
  stage.replaceChildren(h('div', { class: 'test-banner' }, h('span', {}, `Test · ${t.title} — rien n’est enregistré, les joueurs ne voient rien.`),
    h('button', { class: 'link', onclick: () => stage.replaceChildren() }, 'Fermer')),
    t.type === 'pedantix' && state.vocab != null && state.vocab < 60000 ? h('p', { class: 'error' }, 'Les mots proches ne s’afficheront pas : vocabulaire non installé (Réglages → « Installer le vocabulaire »).') : '', panel);
  stage.scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (!type) return panel.append(h('p', { class: 'error' }, 'Type d’épreuve inconnu.'));

  // 1. Écran d'accueil, comme chez les joueurs
  const intro = () => {
    const btn = h('button', { class: 'accent start-btn', onclick: async () => {
      btn.disabled = true;
      if (type.needsDict) { btn.textContent = 'Chargement…'; try { await window.SPEED_DICT.load(); } catch (e) { btn.disabled = false; btn.textContent = 'Débuter l’épreuve'; return showErr(e); } }
      play();
    } }, 'Débuter l’épreuve');
    if (type.needsDict) window.SPEED_DICT.load().catch(() => {});
    panel.replaceChildren(h('div', { class: 'intro' },
      h('h2', { class: 'panel-title' }, t.title),
      cfg.video ? videoEmbedAdmin(cfg.video) : null,
      cfg.rules ? h('p', { class: 'intro-rules' }, cfg.rules) : null,
      h('p', { class: 'muted small', style: 'text-align:center' }, cfg.minutes ? `Tu as ${cfg.minutes} minutes à partir de ton clic.` : 'Le chrono démarre quand tu cliques.'),
      h('div', { style: 'text-align:center' }, btn)));
  };
  // 2. L'épreuve elle-même
  const play = () => {
    const start = Date.now();
    const body = h('div', {});
    panel.replaceChildren(h('h2', { class: 'panel-title' }, t.title), body);
    type.render(body, cfg, async answer => done(answer, Date.now() - start), null, { startedAt: start, guess: words => t.type === 'pedantix' ? must(sb.rpc('speed_pedantix_test', { p_trial: t.id, p_words: words })) : Promise.resolve(type.localGuess ? type.localGuess(t.config || {}, words) : {}) });
  };
  // 3. Résultat calculé sur place
  const done = (answer, ms) => {
    const r = type.score(t.config || {}, answer);
    const m = type.mistakes ? type.mistakes(t.config || {}, answer) : null;
    panel.replaceChildren(...[h('h2', { class: 'panel-title' }, 'Résultat du test'),
      h('div', { class: 'myrank', style: 'justify-content:center' }, h('div', { class: 'big' }, r.detail || String(r.score)), h('div', { class: 'muted' }, 'Temps : ' + formatTime(ms))),
      Array.isArray(m) && m.length ? h('div', { class: 'mistakes' },
        h('p', { class: 'muted small' }, m[0].missed ? 'Les plus longs mots que tu aurais pu trouver :' : `Tes ${m.length} erreur${m.length > 1 ? 's' : ''} :`),
        m[0].missed ? h('div', { class: 'wg-list' }, m.map(x => h('span', { class: 'wg-word' }, x.missed, h('sup', {}, '+' + x.points))))
          : h('ul', {}, m.map(x => h('li', {}, h('span', { class: 'm-pair' }, `${x.a} / ${x.b}`), h('span', { class: 'm-ko' }, x.picked ? '✗ ' + x.picked : '✗ pas de réponse'), h('span', { class: 'm-ok' }, '✓ ' + x.good))))) : null,
      h('div', { class: 'actions', style: 'justify-content:center;margin-top:20px' }, h('button', { class: 'accent', onclick: intro }, 'Recommencer'))].filter(Boolean));
    return Promise.resolve();
  };
  intro();
}

function videoEmbedAdmin(url) {
  const yt = /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/.exec(url);
  if (yt) return h('div', { class: 'video' }, h('iframe', { src: `https://www.youtube-nocookie.com/embed/${yt[1]}`, title: 'Vidéo d’explication', allow: 'accelerometer; autoplay; encrypted-media; picture-in-picture', allowfullscreen: true }));
  if (/^https:\/\//.test(url)) return h('div', { class: 'video' }, h('video', { src: url, controls: true, playsinline: true }));
  return null;
}

// Vocabulaire du Pédantix (mots proches) : 60 000 mots et leurs vecteurs, envoyés une fois dans la table speed_vectors.
const VOCAB_SIZE = 60000, VOCAB_DIM = 128;
async function vocabStatus() {
  const el = $('#vocab-status'); if (!el) return;
  const { count, error } = await sb.from('speed_vectors').select('word', { count: 'exact', head: true });
  if (error) { el.textContent = 'Lance d’abord update-50-speed-pedantix-proximite.sql.'; $('#vocab-install').disabled = true; return; }
  el.textContent = count >= VOCAB_SIZE ? `Installé (${count.toLocaleString('fr-FR')} mots) ✓` : `${(count || 0).toLocaleString('fr-FR')} / ${VOCAB_SIZE.toLocaleString('fr-FR')} mots installés`;
  $('#vocab-install').textContent = count >= VOCAB_SIZE ? 'Réinstaller' : 'Installer le vocabulaire';
  $('#vocab-install').disabled = false;
}
$('#vocab-install') && $('#vocab-install').addEventListener('click', async () => {
  const btn = $('#vocab-install'), el = $('#vocab-status');
  btn.disabled = true;
  try {
    el.textContent = 'Téléchargement…';
    const [txt, bin] = await Promise.all([
      fetch('/speed-files/proximite-fr.txt?v=1').then(r => r.text()),
      fetch('/speed-files/proximite-fr.bin?v=1').then(r => r.arrayBuffer()),
    ]);
    const words = txt.split('\n'), vecs = new Int8Array(bin);
    if (vecs.length !== words.length * VOCAB_DIM) throw new Error('Fichiers du vocabulaire incohérents.');
    const STEP = 1000;
    for (let i = 0; i < words.length; i += STEP) {
      const rows = words.slice(i, i + STEP).map((word, j) => ({ word, vec: Array.from(vecs.subarray((i + j) * VOCAB_DIM, (i + j + 1) * VOCAB_DIM)) }));
      await must(sb.from('speed_vectors').upsert(rows, { onConflict: 'word' }));
      el.textContent = `Envoi… ${Math.min(i + STEP, words.length).toLocaleString('fr-FR')} / ${words.length.toLocaleString('fr-FR')}`;
    }
    flash('Vocabulaire installé ✓'); load.vocab = null;
  } catch (e) { showErr(e); }
  await vocabStatus();
});
