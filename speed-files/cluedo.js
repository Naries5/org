// Épreuve « Le Détective » (Cluedo) : un meurtre commun. Le serveur (update-59) tire la solution et donne à chaque
// joueur un suspect, une arme et un lieu qui ne sont pas la solution. On parle (et on ment) sur Discord,
// on coche sa fiche d'enquête, on donne sa réponse avant la fin du temps. 3/3 = immunisé.
(function () {
  const SUSPECTS = ['Makoto Naegi', 'Kyoko Kirigiri', 'Byakuya Togami', 'Toko Fukawa', 'Aoi Asahina', 'Yasuhiro Hagakure',
    'Sakura Ogami', 'Mondo Owada', 'Kiyotaka Ishimaru', 'Chihiro Fujisaki', 'Leon Kuwata', 'Sayaka Maizono',
    'Celestia Ludenberg', 'Hifumi Yamada', 'Kazuichi Soda', 'Hajime Hinata', 'Nagito Komaeda', 'Chiaki Nanami'];
  const WEAPONS = ['Couteau de cuisine', 'Haltère', 'Marteau', 'Batte de baseball', 'Katana', 'Corde', 'Fiole de poison',
    'Pic à glace', 'Lance', 'Arbalète', 'Ciseaux', 'Chaîne', 'Pied-de-biche', 'Trophée', 'Boule de cristal', 'Hache',
    'Seringue', 'Fer à repasser'];
  const ROOMS = ['Gymnase', 'Bibliothèque', 'Salle de classe', 'Réfectoire', 'Cuisine', 'Piscine', 'Laverie', 'Infirmerie',
    'Salle de musculation', 'Dortoir', 'Vestiaires', 'Salle d’art', 'Laboratoire de chimie', 'Salle de jeux', 'Entrepôt',
    'Salle de musique', 'Salle de bain', 'Jardin botanique'];
  const CATS = [['s', 'Coupable', '🧑'], ['w', 'Arme', '🔪'], ['r', 'Lieu', '🚪']];
  const tsOf = iso => (iso ? Date.parse(String(iso).replace(/(\.\d{3})\d+/, '$1').replace(' ', 'T')) : NaN);
  const mmss = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  // Fiche d'enquête : cochée dans le navigateur (chaque joueur garde la sienne)
  function sheetKey(id) { return 'speed-cluedo-' + id; }
  function loadSheet(id) { try { return JSON.parse(localStorage.getItem(sheetKey(id)) || '{}'); } catch { return {}; } }
  function saveSheet(id, v) { try { localStorage.setItem(sheetKey(id), JSON.stringify(v)); } catch { /* stockage indisponible */ } }

  function render(root, cfg, submit, memo, ctx) {
    const test = !!(ctx && ctx.test);
    const box = h('div', { class: 'cl' }); root.append(box);
    const err = h('p', { class: 'error' });
    const timer = h('div', { class: 'cl-timer' });
    let s = null, alive = true, seen = false, sig = '', saving = false;
    let pick = { s: '', w: '', r: '' };

    // Mode test (admin) : une partie simulée à 7 joueurs (comme au F7), la solution peut être affichée
    if (test) {
      const full = (ctx && ctx.full) || {};
      const n = 7;
      const ss = shuffle(full.suspects || SUSPECTS).slice(0, n + 1), ww = shuffle(full.weapons || WEAPONS).slice(0, n + 1), rr = shuffle(full.rooms || ROOMS).slice(0, n + 1);
      s = { phase: 'running', test: true, deck: { s: ss.slice().sort(), w: ww.slice().sort(), r: rr.slice().sort() }, hand: { s: ss[1], w: ww[1], r: rr[1] },
        solution: { s: ss[0], w: ww[0], r: rr[0] }, others: Array.from({ length: n - 1 }, (_, i) => ({ s: ss[i + 2], w: ww[i + 2], r: rr[i + 2] })),
        ends: Date.now() + (Number(full.minutes) || 10) * 60000, players: n, answer: null };
    }
    const sheetId = test ? 'test' : (ctx && ctx.trial) || 'x';
    let sheet = loadSheet(sheetId);

    const left = () => s && s.ends != null ? s.ends - Date.now() : 0;
    const tick = () => {
      if (!s || s.phase !== 'running') { timer.textContent = ''; return; }
      const l = left();
      timer.textContent = `⏱ ${mmss(l)}`;
      timer.classList.toggle('low', l < 60000);
      if (l <= 0 && !test) poll();
    };

    const send = async () => {
      if (!pick.s || !pick.w || !pick.r) { err.textContent = 'Choisis un coupable, une arme et un lieu.'; return; }
      err.textContent = '';
      if (test) { s.answer = { ...pick }; return view(); }
      saving = true;
      try { await ctx.rpc('speed_cl_answer', { p_s: pick.s, p_w: pick.w, p_r: pick.r }); s.answer = { ...pick }; }
      catch (e) { err.textContent = e.message; }
      saving = false; view();
    };

    const cardEl = (k, label, icon, v) => h('div', { class: 'cl-card' }, h('div', { class: 'cl-card-k' }, icon + ' ' + label), h('div', { class: 'cl-card-v' }, v || '?'));

    const sheetEl = () => h('div', { class: 'cl-sheet' }, CATS.map(([k, label]) => h('div', { class: 'cl-col' },
      h('div', { class: 'stage-label' }, label === 'Coupable' ? 'Suspects' : label === 'Arme' ? 'Armes' : 'Lieux'),
      (s.deck[k] || []).map(v => {
        const mine = s.hand && s.hand[k] === v;
        const st = mine ? 'x' : sheet[k + ':' + v] || '';
        const chosen = pick[k] === v;
        return h('div', { class: 'cl-row' + (st === 'x' ? ' out' : st === '?' ? ' maybe' : '') + (chosen ? ' chosen' : '') },
          h('button', { class: 'cl-mark', title: mine ? 'Ta carte' : 'Cliquer : ✗ innocenté, ? doute, vide', disabled: mine || s.phase !== 'running',
            onclick: () => { const nx = st === '' ? 'x' : st === 'x' ? '?' : ''; if (nx) sheet[k + ':' + v] = nx; else delete sheet[k + ':' + v]; saveSheet(sheetId, sheet); view(); } },
            mine ? '★' : st === 'x' ? '✗' : st === '?' ? '?' : ''),
          h('button', { class: 'cl-name', disabled: s.phase !== 'running', onclick: () => { pick[k] = chosen ? '' : v; view(); } }, v));
      }))));

    const view = () => {
      if (!s) return;
      if (s.phase === 'lobby') return box.replaceChildren(h('div', { class: 'ch-turn' }, 'En attente : l’organisateur va distribuer les cartes.'), err);
      const a = s.answer;
      const parts = [timer];
      if (s.phase === 'done' && s.solution) {
        const good = a ? CATS.filter(([k]) => a[k] === s.solution[k]).length : 0;
        parts.push(h('div', { class: 'st-end' },
          h('div', { class: 'st-big' }, !a ? 'Tu n’as pas donné de réponse.' : good === 3 ? '🛡️ 3/3 : tu es immunisé(e) !' : `${good}/3`),
          h('p', {}, 'La vérité : ', h('strong', {}, s.solution.s), ' · ', h('strong', {}, s.solution.w), ' · ', h('strong', {}, s.solution.r)),
          a ? h('p', { class: 'muted small' }, `Ta réponse : ${a.s} · ${a.w} · ${a.r}`) : null));
      } else if (s.phase === 'done') parts.push(h('div', { class: 'ch-turn' }, 'Le temps est écoulé.'));
      parts.push(h('div', { class: 'stage-label' }, 'Tes cartes (innocentes)'),
        h('div', { class: 'cl-hand' }, CATS.map(([k, label, icon]) => cardEl(k, label, icon, s.hand && s.hand[k]))));
      if (s.phase === 'running') {
        parts.push(h('p', { class: 'muted small' }, `Chaque joueur a 3 cartes qui ne sont pas le crime. ${s.players ? `${s.players} enquêteurs, ` : ''}une seule carte de chaque colonne n’est chez personne.`),
          sheetEl(),
          h('div', { class: 'cl-answer' },
            h('div', { class: 'stage-label' }, 'Ton accusation'),
            h('div', { class: 'cl-pick' }, CATS.map(([k, label]) => h('span', { class: 'pill' + (pick[k] ? ' ok' : '') }, pick[k] || label + ' ?'))),
            h('div', { class: 'actions' }, h('button', { class: 'accent', disabled: saving, onclick: send }, a ? 'Changer ma réponse' : 'Valider ma réponse')),
            a ? h('p', { class: 'muted small' }, `Réponse enregistrée : ${a.s} · ${a.w} · ${a.r}. Tu peux la changer jusqu’à la fin du temps.`) : null,
            err));
        if (test) parts.push(h('details', { class: 'cl-test' }, h('summary', {}, 'Mode test : voir la solution et les autres mains'),
          h('p', {}, `Solution : ${s.solution.s} · ${s.solution.w} · ${s.solution.r}`),
          h('ul', { class: 'small' }, s.others.map((o, i) => h('li', {}, `Joueur ${i + 2} : ${o.s} · ${o.w} · ${o.r}`)))));
      }
      box.replaceChildren(...parts.filter(Boolean));
      tick();
    };

    if (test) { view(); const iv = setInterval(() => { if (!box.isConnected) return clearInterval(iv); tick(); }, 500); return; }

    const poll = async () => {
      try {
        const r = await ctx.rpc('speed_cl_state', {});
        const off = typeof ctx.offset === 'function' ? ctx.offset() : 0;
        r.ends = r.ends_at ? tsOf(r.ends_at) - off : null;
        const first = !s || s.phase !== r.phase;
        s = r;
        if (first && r.answer && !pick.s && !pick.w && !pick.r) pick = { ...r.answer };
        const k = JSON.stringify([r.phase, r.hand, r.answer, r.solution, saving]);
        if (k !== sig) { sig = k; view(); }
      } catch (e) { err.textContent = e.message; }
    };
    const loop = async () => {
      while (alive) {
        if (box.isConnected) seen = true; else if (seen) { alive = false; break; }
        await poll();
        await new Promise(r => setTimeout(r, s && s.phase === 'running' ? 4000 : 1500));
      }
    };
    const iv = setInterval(() => { if (seen && !box.isConnected) return clearInterval(iv); tick(); }, 500);
    box.append(h('p', { class: 'muted' }, 'Chargement…'), err);
    loop();
  }

  window.SPEED_CLUEDO = { SUSPECTS, WEAPONS, ROOMS, CATS };
  window.SPEED_TYPES.cluedo = {
    label: 'Le Détective (Cluedo à un meurtre commun : 3/3 = immunisé)',
    short: 'Cluedo',
    live: true,
    intro: 'Un meurtre a eu lieu. Tu reçois 3 cartes : un suspect, une arme et un lieu qui sont innocents. Chaque autre joueur en a 3 aussi : parlez-vous (vous avez le droit de mentir). Avant la fin du temps, accuse un coupable, une arme et un lieu. Ceux qui ont 3/3 sont immunisés.',
    fields: [
      { key: 'minutes', label: 'Durée de l’enquête', kind: 'select', options: [['10', '10 minutes'], ['5', '5 minutes'], ['15', '15 minutes']] },
    ],
    prepare(c) {
      c.minutes = c.minutes || '10';
      c.suspects = SUSPECTS.slice(); c.weapons = WEAPONS.slice(); c.rooms = ROOMS.slice();
    },
    needsUpgrade: c => !Array.isArray(c.suspects) || c.suspects.join() !== SUSPECTS.join() || !Array.isArray(c.rooms) || c.rooms.join() !== ROOMS.join(),
    publicConfig: c => ({ minutes: Number(c.minutes) || 10 }),
    score: () => ({ score: 0, detail: '' }),
    formatAnswer: (c, a) => (a && a.s ? `${a.s} · ${a.w} · ${a.r}` : '—'),
    render,
  };
  window.SPEED_FIXED = window.SPEED_FIXED || {};
  window.SPEED_FIXED.cluedo = ['minutes'];
})();
