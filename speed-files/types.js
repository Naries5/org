// Types d'épreuves des speeds. Chargé par la page joueur ET la page admin.
//
//   label            nom affiché dans l'admin
//   fields           champs du formulaire admin : kind = 'text' | 'textarea' | 'lines' (une valeur par ligne)
//   validate(c)      message d'erreur, ou rien si la config est bonne
//   publicConfig(c)  ce que reçoivent les joueurs (JAMAIS les solutions)
//   score(c, a)      correction, faite dans la page admin : { score, detail }
//   render(root, publicConfig, submit)   affichage côté joueur ; submit(reponse) renvoie une promesse

(function () {
  const norm = s => String(s ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  // Volume de recherche : « 1 200 000 », « 1.2M », « 450k »…
  const vol = v => {
    const m = /^([\d\s.,]+)\s*([kKmM]?)$/.exec(String(v || '').trim());
    if (!m) return NaN;
    const n = parseFloat(m[1].replace(/\s/g, '').replace(',', '.'));
    return n * (/k/i.test(m[2]) ? 1e3 : /m/i.test(m[2]) ? 1e6 : 1);
  };
  const same = (x, y) => String(x || '').trim().toLowerCase() === String(y || '').trim().toLowerCase();
  // Une paire par ligne. Deux formats :
  //   « Recherche A ; Recherche B ; bonne réponse »          (la bonne réponse = A ou B)
  //   « Recherche A ; volume A ; Recherche B ; volume B »    (la bonne réponse se déduit des volumes)
  const parsePairs = c => (c.pairs || []).map(line => {
    const parts = String(line).split(';').map(x => x.trim());
    if (parts.length === 3) {
      const [a, b, r] = parts;
      const answer = same(r, a) || /^(a|1|gauche)$/i.test(r) ? 'a' : same(r, b) || /^(b|2|droite)$/i.test(r) ? 'b' : null;
      return { a, b, answer, raw: line };
    }
    const [a, va, b, vb] = parts;
    const A = vol(va), B = vol(vb);
    const answer = !(A >= 0) || !(B >= 0) || A === B ? null : (c.goal === 'moins' ? (A < B ? 'a' : 'b') : (A > B ? 'a' : 'b'));
    return { a, b, va: A, vb: B, answer, raw: line };
  });
  const fmtVol = n => n >= 1e6 ? (n / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' M' : n >= 1e3 ? Math.round(n / 1e3).toLocaleString('fr-FR') + ' k' : String(n);

  // Champs communs à toutes les épreuves : affichés sur l'écran d'accueil, avant « Débuter l'épreuve ».
  // Réglages fixés pour la speed Danganronpa (cachés dans le formulaire, valeurs par défaut)
  window.SPEED_FIXED = {
    plus_recherche: ['question', 'goal', 'mode', 'reveal'],
    grille_mots: ['size', 'minutes'],
    pedantix: ['minutes', 'small'],
    stratege: ['minutes', 'lock_s', 'bonus_s', 'symbols', 'mot_words', 'meles_words', 'meles_words2'],
    mastermind: ['difficulty', 'length', 'colors', 'repeats', 'lock_s'],
  };
  window.SPEED_COMMON_FIELDS = [
    { key: 'rules', label: 'Règles affichées avant de commencer (facultatif)', kind: 'textarea' },
    { key: 'video', label: 'Vidéo d’explication : lien YouTube ou fichier .mp4 (facultatif, ajoutable plus tard)', kind: 'text' },
  ];

  // Dictionnaire français (mots sans accents, 3 à 16 lettres), chargé à la demande.
  let dictPromise = null;
  window.SPEED_DICT = {
    set: null,
    load() {
      if (!dictPromise) dictPromise = fetch('/speed-files/dict-fr.txt?v=1').then(r => { if (!r.ok) throw new Error('Dictionnaire introuvable.'); return r.text(); })
        .then(txt => (window.SPEED_DICT.set = new Set(txt.split('\n'))))
        .catch(e => { dictPromise = null; throw e; });
      return dictPromise;
    },
  };
  const plain = w => String(w || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/[^a-z]/g, '');
  // Grille : chaîne de n*n lettres. Chemin de cases voisines (diagonales comprises), chaque case une seule fois.
  const gridOf = c => String(c.grid || '').toUpperCase().replace(/[^A-Z]/g, '');
  function pathFor(grid, word) {
    const n = Math.round(Math.sqrt(grid.length)), W = word.toUpperCase();
    if (!n || n * n !== grid.length) return null;
    const used = new Array(grid.length).fill(false), path = [];
    const dfs = (i, k) => {
      if (grid[i] !== W[k]) return false;
      used[i] = true; path.push(i);
      if (k === W.length - 1) return true;
      const r = Math.floor(i / n), col = i % n;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr, cc = col + dc, j = rr * n + cc;
        if ((dr || dc) && rr >= 0 && rr < n && cc >= 0 && cc < n && !used[j] && dfs(j, k + 1)) return true;
      }
      used[i] = false; path.pop();
      return false;
    };
    for (let i = 0; i < grid.length; i++) if (dfs(i, 0)) return path.slice();
    return null;
  }
  const wordPoints = w => w.length <= 3 ? 1 : w.length === 4 ? 2 : w.length === 5 ? 3 : w.length === 6 ? 5 : 8;
  // Tirage au hasard, pondéré par la fréquence des lettres en français (sans Q, K, W)
  const FREQ = 'EEEEEEEEEEEEAAAAAAAAIIIIIIISSSSSSSNNNNNNNRRRRRRTTTTTTOOOOOOLLLLLUUUUUDDDCCCMMMPPGBVHFJXYZ';
  const randomGrid = n => { let g = ''; for (let i = 0; i < n * n; i++) g += FREQ[Math.floor(Math.random() * FREQ.length)]; return g; };
  // Tous les mots possibles d'une grille (pour choisir une bonne grille et pour l'admin)
  const wordsCache = new Map();
  function allWords(grid, dict) {
    if (wordsCache.has(grid)) return wordsCache.get(grid);
    const have = new Set(grid.toLowerCase());
    const out = [];
    outer: for (const w of dict) {
      if (w.length > grid.length) continue;
      for (const ch of w) if (!have.has(ch)) continue outer;
      if (pathFor(grid, w)) out.push(w);
    }
    wordsCache.set(grid, out);
    return out;
  }
  // Grille + tous les mots possibles, rangés du plus long au plus court
  function gridSummary(g, dict, open) {
    const n = Math.round(Math.sqrt(g.length)), words = allWords(g, dict).slice().sort((a, b) => b.length - a.length || a.localeCompare(b));
    const pts = words.reduce((a, w) => a + wordPoints(w), 0);
    const byLen = {}; words.forEach(w => (byLen[w.length] = byLen[w.length] || []).push(w));
    return h('div', { class: 'wg-sum' },
      h('div', { class: 'wg-mini', style: `grid-template-columns:repeat(${n},1fr)` }, [...g].map(L => h('span', {}, L))),
      h('details', { open: open || null },
        h('summary', {}, `${words.length} mots possibles · ${pts} points au total`),
        Object.keys(byLen).sort((a, b) => b - a).map(L => h('p', { class: 'small' }, h('b', {}, `${L} lettres (${byLen[L].length}) : `), byLen[L].join(', ')))));
  }
  const fmtGrid = g => { const n = Math.round(Math.sqrt(g.length)); return g.match(new RegExp(`.{1,${n}}`, 'g')).join(' '); };

  // ---- Pédantix ----
  const pxNorm = w => String(w || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/[^a-z0-9]/g, '');
  const SMALL = new Set('le la les l de des du d un une et a au aux en est il elle ils elles on ne n pas que qu qui se s sa son ses ce c cette ces par pour sur dans ou plus ont ete etre sont avec y'.split(' '));
  // Découpe en mots (lettres et chiffres) et séparateurs ; n = forme normalisée des mots à deviner
  function pxTokens(text, small) {
    const out = [];
    const src = String(text || '').replace(/\r/g, '').replace(/\[\d+\]/g, '').replace(/\n{2,}/g, '\n').trim();
    const re = /[\p{L}\p{N}]+/gu;
    let last = 0, m;
    const sep = str => { for (const part of str.split(/(\n)/)) if (part) out.push({ w: part }); };
    while ((m = re.exec(src))) {
      if (m.index > last) sep(src.slice(last, m.index));
      const n = pxNorm(m[0]);
      out.push(small && SMALL.has(n) ? { w: m[0] } : { w: m[0], n });
      last = m.index + m[0].length;
    }
    if (last < src.length) sep(src.slice(last));
    return out;
  }
  // Même règle que la fonction SQL speed_pedantix : mot identique, ou même mot au singulier/pluriel (s, x) au-delà de 3 lettres
  // Comme Pédantix, un mot révèle toutes les formes de son « lemme » : « manger » révèle « mangeait »,
  // « le » révèle « la », « les », « l' », « mort » révèle « morte », « morts »…
  // Chaque mot du texte reçoit des clés (m) ; config.forms[clé] = toutes les formes qui le révèlent.
  const GROUPS = [
    'le la les l', 'un une', 'de d du des', 'au aux', 'ce cet cette ces c', 'mon ma mes', 'ton ta tes', 'son sa ses',
    'notre nos', 'votre vos', 'leur leurs', 'il ils', 'elle elles', 'je j', 'me m moi', 'te t toi', 'se s soi', 'ne n',
    'que qu', 'lui eux', 'quel quelle quels quelles', 'lequel laquelle lesquels lesquelles', 'tout toute tous toutes',
    'aucun aucune', 'nul nulle', 'celui celle ceux celles', 'auquel auxquels auxquelles', 'duquel desquels desquelles',
  ].map(g => g.split(' '));
  const GROUP_OF = new Map(); GROUPS.forEach(g => g.forEach(w => GROUP_OF.set(w, 'g:' + g[0])));
  // Base d'un nom ou adjectif : singulier masculin approximatif
  function nounBase(w) {
    if (w.length <= 3) return w;
    if (/aux$/.test(w)) return w.slice(0, -3) + 'al';
    if (/euses?$/.test(w)) return w.replace(/euses?$/, 'eux');
    if (/ives?$/.test(w)) return w.replace(/ives?$/, 'if');
    if (/ifs$/.test(w)) return w.slice(0, -1);
    if (/eux$/.test(w)) return w;
    let b = w;
    if (/es$/.test(b) && b.length > 4) b = b.slice(0, -2);
    else if (/[sx]$/.test(b)) b = b.slice(0, -1);
    if (/e$/.test(b) && b.length > 3) b = b.slice(0, -1);
    return b;
  }
  function nounForms(b) {
    const f = [b, b + 's', b + 'e', b + 'es', b + 'x'];
    if (/al$/.test(b)) f.push(b.slice(0, -2) + 'aux');
    if (/eux$/.test(b)) f.push(b.slice(0, -3) + 'euse', b.slice(0, -3) + 'euses');
    if (/if$/.test(b)) f.push(b.slice(0, -2) + 'ive', b.slice(0, -2) + 'ives', b + 's');
    return f;
  }
  // Verbes : chargés seulement côté admin, au moment d'enregistrer l'épreuve
  let verbsPromise = null;
  const loadVerbs = () => verbsPromise || (verbsPromise = fetch('/speed-files/verbes-fr.txt?v=1').then(r => { if (!r.ok) throw new Error('Liste des verbes introuvable.'); return r.text(); }).then(txt => {
    const formsOf = new Map(), lemmasOf = new Map();
    for (const line of txt.split('\n')) {
      const [inf, rest] = line.split(':'); if (!inf) continue;
      const forms = [inf, ...(rest ? rest.split(',') : [])];
      formsOf.set(inf, forms);
      for (const f of forms) { const l = lemmasOf.get(f); if (l) l.push(inf); else lemmasOf.set(f, [inf]); }
    }
    return { formsOf, lemmasOf };
  }).catch(e => { verbsPromise = null; throw e; }));
  // Ajoute les clés m aux mots et remplit c.forms
  function pxLemmas(c, verbs) {
    const forms = {};
    const add = (k, list) => { const s = new Set(forms[k] || []); list.forEach(x => s.add(x)); forms[k] = [...s]; };
    for (const t of [...(c.tokens || []), ...(c.title_tokens || [])]) {
      if (!t.n) continue;
      const keys = [];
      const g = GROUP_OF.get(t.n);
      if (t.w.toLowerCase() === 'à') { keys.push('g:à'); add('g:à', ['a']); }  // « à » n'est pas une forme d'avoir
      else if (g) { keys.push(g); add(g, GROUPS.find(x => 'g:' + x[0] === g)); }
      else {
        for (const inf of (verbs.lemmasOf.get(t.n) || []).slice(0, 4)) { keys.push('v:' + inf); add('v:' + inf, verbs.formsOf.get(inf)); }
        if (!/^\d+$/.test(t.n)) { const b = nounBase(t.n); keys.push('n:' + b); add('n:' + b, [...nounForms(b), t.n]); }
      }
      if (keys.length) t.m = keys;
    }
    c.forms = forms;
  }
  // Même règle que la fonction SQL speed_pedantix : mot identique, ou une des formes de ses lemmes
  const pxMatch = (c, t, w) => t.n === w || (t.m || []).some(k => ((c.forms || {})[k] || []).includes(w));
  function pxGuess(c, words) {
    const res = {};
    for (const w of words.slice(0, 300)) {
      const hit = list => (list || []).map((t, i) => [i, t]).filter(([, t]) => t.n && pxMatch(c, t, w)).map(([i, t]) => [i, t.w]);
      res[w] = { text: hit(c.tokens), title: hit(c.title_tokens) };
    }
    return res;
  }
  function pxResult(c, answer) {
    const words = [...new Set((Array.isArray(answer) ? answer : []).map(pxNorm).filter(Boolean))];
    const hidden = (c.tokens || []).filter(t => t.n);
    const seen = hidden.filter(t => words.some(w => pxMatch(c, t, w))).length;
    const title = (c.title_tokens || []).filter(t => t.n);
    const found = title.length > 0 && title.every(t => words.some(w => pxMatch(c, t, w)));
    return { found, pct: hidden.length ? (seen * 100) / hidden.length : 0, guesses: words.length };
  }

  window.SPEED_TYPES = {
    // Deux recherches Google : laquelle a été la plus recherchée ?
    plus_recherche: {
      short: 'Duel Google',
      label: 'Duel de recherches Google (la plus / la moins populaire)',
      fields: [
        { key: 'question', label: 'Question affichée aux joueurs', kind: 'text', value: 'Quelle recherche est la MOINS populaire sur Google ?' },
        { key: 'pairs', label: 'Paires, une par ligne : « Recherche A ; Recherche B ; bonne réponse »   (ex. : Caca Bleu ; Caca Vert ; Caca Bleu)', kind: 'lines' },
        { key: 'goal', label: 'Si tu donnes des volumes à la place de la bonne réponse (« A ; 1.2M ; B ; 900k »), il faut trouver…', kind: 'select', options: [['moins', 'la MOINS recherchée'], ['plus', 'la PLUS recherchée']] },
        { key: 'mode', label: 'Score', kind: 'select', options: [['all', 'Nombre de bonnes réponses (le temps départage)'], ['streak', 'Série de bonnes réponses jusqu’à la première erreur']] },
        { key: 'reveal', label: 'Montrer la bonne réponse après chaque choix (attention : les réponses sont alors lisibles en fouillant la page)', kind: 'check' },
      ],
      validate(c) {
        if (!c.question) return 'La question est obligatoire.';
        const pairs = parsePairs(c);
        if (!pairs.length) return 'Ajoute au moins une paire.';
        const bad = pairs.findIndex(p => !p.a || !p.b || !p.answer);
        if (bad >= 0) return `Ligne ${bad + 1} incorrecte : « ${pairs[bad].raw} ». Format : Recherche A ; Recherche B ; bonne réponse (A ou B).`;
      },
      publicConfig: c => ({
        question: c.question, mode: c.mode, reveal: !!c.reveal,
        pairs: parsePairs(c).map(p => c.reveal ? { a: p.a, b: p.b, answer: p.answer, va: p.va, vb: p.vb } : { a: p.a, b: p.b }),
      }),
      score(c, answer) {
        const pairs = parsePairs(c);
        const picks = Array.isArray(answer) ? answer : [];
        let good = 0, streak = 0, broken = false;
        pairs.forEach((p, i) => {
          const ok = picks[i] === p.answer;
          if (ok) good++;
          if (ok && !broken) streak++; else broken = true;
        });
        const score = c.mode === 'streak' ? streak : good;
        return { score, detail: c.mode === 'streak' ? `série de ${streak} / ${pairs.length}` : `${good} / ${pairs.length}` };
      },
      // Erreurs montrées au joueur dans les résultats (seulement les siennes)
      mistakes(c, answer) {
        const picks = Array.isArray(answer) ? answer : [];
        return parsePairs(c).map((p, i) => ({ p, x: picks[i] })).filter(({ p, x }) => x !== p.answer).map(({ p, x }) => ({
          a: p.a, b: p.b, picked: x === 'a' ? p.a : x === 'b' ? p.b : null, good: p.answer === 'a' ? p.a : p.b }));
      },
      formatAnswer(c, answer) {
        const pairs = parsePairs(c);
        return (Array.isArray(answer) ? answer : []).map((x, i) => {
          const p = pairs[i]; if (!p) return '';
          return (x === p.answer ? '✓ ' : '✗ ') + (x === 'a' ? p.a : p.b);
        }).join(' · ');
      },
      // memo : garde les choix déjà faits si le joueur recharge la page en pleine épreuve.
      render(root, config, submit, memo) {
        const pairs = config.pairs || [];
        const picks = (memo && memo.get()) || [];
        let busy = false;
        const box = h('div', { class: 'duel' });
        root.append(box);
        const finish = () => {
          box.replaceChildren(h('p', { class: 'duel-q' }, 'Envoi de tes réponses…'));
          submit(picks).catch(() => box.replaceChildren(h('p', { class: 'duel-q' }, 'L’envoi a échoué.'),
            h('div', { class: 'actions', style: 'justify-content:center' }, h('button', { class: 'primary', onclick: finish }, 'Réessayer'))));
        };
        const show = () => {
          const i = picks.length;
          if (i >= pairs.length) return finish();
          const p = pairs[i];
          const choice = side => {
            if (busy) return;
            busy = true;
            picks.push(side);
            if (memo) memo.set(picks);
            const next = () => { busy = false; show(); };
            if (!config.reveal) return next();
            if (p.va >= 0) { btnA.append(h('span', { class: 'duel-vol' }, fmtVol(p.va) + ' recherches')); btnB.append(h('span', { class: 'duel-vol' }, fmtVol(p.vb) + ' recherches')); }
            (p.answer === 'a' ? btnA : btnB).classList.add('win');
            (side === 'a' ? btnA : btnB).classList.add(side === p.answer ? 'good' : 'bad');
            setTimeout(side !== p.answer && config.mode === 'streak' ? finish : next, 1400);
          };
          const btnA = h('button', { type: 'button', class: 'duel-btn', onclick: () => choice('a') }, h('span', { class: 'duel-term' }, p.a));
          const btnB = h('button', { type: 'button', class: 'duel-btn', onclick: () => choice('b') }, h('span', { class: 'duel-term' }, p.b));
          box.replaceChildren(
            h('div', { class: 'duel-progress' }, `Manche ${i + 1} / ${pairs.length}`, h('span', { class: 'duel-bar' }, h('i', { style: `width:${(i / pairs.length) * 100}%` }))),
            h('p', { class: 'duel-q' }, config.question),
            h('div', { class: 'duel-row' }, btnA, h('span', { class: 'duel-or' }, 'ou'), btnB));
        };
        if (!pairs.length) box.append(h('p', {}, 'Aucune paire.')); else show();
      },
    },
    // Grille de lettres : relier des lettres voisines pour former le plus de mots possible en un temps limité.
    grille_mots: {
      short: 'Boggle',
      label: 'Grille de mots (lettres voisines, façon Boggle)',
      needsDict: true,
      fields: [
        { key: 'size', label: 'Taille de la grille', kind: 'select', options: [['4', '4 × 4'], ['5', '5 × 5']] },
        { key: 'grid', label: 'Lettres de la grille, ligne par ligne (ex. : MAIS ORTE LUNA PIED), ou clique sur « Tirer une grille »', kind: 'text' },
        { key: 'minutes', label: 'Durée (compte à partir du clic sur « Débuter l’épreuve »)', kind: 'select', options: [['3', '3 minutes'], ['2', '2 minutes'], ['4', '4 minutes'], ['5', '5 minutes']] },
      ],
      // La grille est fixée à l'avance par l'admin (bouton « Tirer une grille » ou saisie) ; ici on la met juste en forme.
      prepare(c) { if (gridOf(c)) c.grid = fmtGrid(gridOf(c)); },
      // Tirage automatique d'une bonne grille (préparation de la speed en un clic)
      async autoGenerate(c) {
        if (gridOf(c)) return;
        const dict = await window.SPEED_DICT.load(), n = Number(c.size) || 4;
        let best = null, bestN = -1;
        for (let k = 0; k < 40; k++) { const g = randomGrid(n), f = allWords(g, dict).length; if (f > bestN) { best = g; bestN = f; } }
        c.grid = fmtGrid(best);
      },
      // Outils du formulaire admin : tirage d'une grille et liste de tous les mots possibles
      adminForm(root) {
        const gridIn = root.querySelector('#f-grid'), sizeIn = root.querySelector('#f-size');
        const preview = h('div', { class: 'wg-admin' });
        const draw = async () => {
          const g = gridOf({ grid: gridIn.value }), n = Number(sizeIn.value) || 4;
          if (g.length !== n * n) return preview.replaceChildren(h('p', { class: 'note' }, g.length ? `${g.length} lettres sur ${n * n}.` : 'Tire une grille ou écris-la.'));
          preview.replaceChildren(h('p', { class: 'note' }, 'Calcul des mots possibles…'));
          const dict = await window.SPEED_DICT.load();
          if (gridOf({ grid: gridIn.value }) !== g) return;
          preview.replaceChildren(gridSummary(g, dict, true));
        };
        const roll = h('button', { type: 'button', class: 'accent', onclick: async () => {
          roll.disabled = true; roll.textContent = 'Tirage…';
          try {
            const dict = await window.SPEED_DICT.load(), n = Number(sizeIn.value) || 4;
            let best = null, bestN = -1;
            for (let k = 0; k < 40; k++) { const g = randomGrid(n), found = allWords(g, dict).length; if (found > bestN) { best = g; bestN = found; } }
            gridIn.value = fmtGrid(best); await draw();
          } finally { roll.disabled = false; roll.textContent = '🎲 Tirer une grille'; }
        } }, '🎲 Tirer une grille');
        gridIn.addEventListener('input', draw); sizeIn.addEventListener('change', draw);
        gridIn.parentNode.append(h('div', { class: 'actions', style: 'margin-top:8px' }, roll), preview);
        draw();
      },
      // Résumé sur la carte de l'épreuve (admin)
      adminSummary(c) {
        const g = gridOf(c), box = h('div', { class: 'wg-admin' });
        if (!g) return null;
        window.SPEED_DICT.load().then(d => box.replaceChildren(gridSummary(g, d, false))).catch(() => {});
        return box;
      },
      validate(c) {
        const g = gridOf(c), n = Number(c.size) || 4;
        if (!g.length) return 'Tire une grille (🎲) ou écris-la avant d’enregistrer.';
        if (g.length !== n * n) return `La grille doit avoir ${n * n} lettres (${n} lignes de ${n}). Il y en a ${g.length}.`;
      },
      publicConfig: c => ({ grid: gridOf(c), minutes: Number(c.minutes) || 3 }),
      score(c, answer) {
        const g = gridOf(c), dict = window.SPEED_DICT.set;
        const words = [...new Set((Array.isArray(answer) ? answer : []).map(plain))].filter(w => w.length >= 3 && pathFor(g, w) && (!dict || dict.has(w)));
        const pts = words.reduce((a, w) => a + wordPoints(w), 0);
        return { score: pts, detail: `${pts} pts · ${words.length} mot${words.length > 1 ? 's' : ''}` };
      },
      formatAnswer(c, answer) {
        const g = gridOf(c), dict = window.SPEED_DICT.set;
        return [...new Set((Array.isArray(answer) ? answer : []).map(plain))]
          .map(w => (pathFor(g, w) && (!dict || dict.has(w)) ? '' : '✗ ') + w).join(' · ');
      },
      // Pas d'« erreurs » ici : on montre au joueur les plus longs mots qu'il a ratés.
      mistakes(c, answer) {
        const dict = window.SPEED_DICT.set; if (!dict) return null;
        const mine = new Set((Array.isArray(answer) ? answer : []).map(plain));
        const g = gridOf(c);
        return allWords(g, dict).filter(w => !mine.has(w)).sort((a, b) => b.length - a.length || a.localeCompare(b)).slice(0, 8)
          .map(w => ({ missed: w.toUpperCase(), points: wordPoints(w) }));
      },
      // ctx.startedAt : heure (locale) du clic « Débuter » ; le chrono en découle, même après un rechargement.
      render(root, config, submit, memo, ctx) {
        const grid = String(config.grid || ''), n = Math.round(Math.sqrt(grid.length));
        const limit = (Number(config.minutes) || 3) * 60000;
        const endAt = ((ctx && ctx.startedAt) || Date.now()) + limit;
        const found = (memo && memo.get()) || [];
        let sent = false, path = [], dragging = false;
        const box = h('div', { class: 'wg' });
        root.append(box);
        const dict = window.SPEED_DICT.set;
        const timer = h('div', { class: 'wg-timer' });
        const total = h('div', { class: 'wg-total' });
        const current = h('div', { class: 'wg-current' }, ' ');
        const msg = h('div', { class: 'wg-msg' }, ' ');
        const list = h('div', { class: 'wg-list' });
        const cells = [...grid].map((L, i) => h('button', { type: 'button', class: 'wg-cell', 'data-i': String(i) }, L));
        const board = h('div', { class: 'wg-board', style: `grid-template-columns:repeat(${n},1fr)` }, cells);
        const input = h('input', { type: 'text', class: 'wg-input', placeholder: 'ou tape un mot puis Entrée', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
        const refresh = () => {
          const pts = found.reduce((a, w) => a + wordPoints(w), 0);
          total.textContent = `${pts} pts · ${found.length} mot${found.length > 1 ? 's' : ''}`;
          list.replaceChildren(...found.slice().reverse().map(w => h('span', { class: 'wg-word' }, w.toUpperCase(), h('sup', {}, '+' + wordPoints(w)))));
        };
        const say = (text, cls) => { msg.textContent = text; msg.className = 'wg-msg ' + (cls || ''); };
        const highlight = () => {
          cells.forEach((c, i) => c.classList.toggle('on', path.includes(i)));
          current.textContent = path.map(i => grid[i]).join('') || ' ';
        };
        const tryWord = raw => {
          const w = plain(raw);
          if (sent) return;
          if (w.length < 3) return say('3 lettres minimum', 'ko');
          if (found.includes(w)) return say(`${w.toUpperCase()} : déjà trouvé`, 'ko');
          if (!pathFor(grid, w)) return say(`${w.toUpperCase()} : impossible dans la grille`, 'ko');
          if (dict && !dict.has(w)) return say(`${w.toUpperCase()} : pas dans le dictionnaire`, 'ko');
          found.push(w); if (memo) memo.set(found);
          say(`${w.toUpperCase()} +${wordPoints(w)}`, 'ok'); refresh();
        };
        // Tracé à la souris ou au doigt : case voisine suivante, retour en arrière en revenant sur l'avant-dernière
        const near = (a, b) => Math.abs(Math.floor(a / n) - Math.floor(b / n)) <= 1 && Math.abs(a % n - b % n) <= 1;
        const enter = i => {
          if (!dragging || i == null) return;
          if (path[path.length - 2] === i) { path.pop(); return highlight(); }
          if (path.includes(i) || (path.length && !near(path[path.length - 1], i))) return;
          path.push(i); highlight();
        };
        const cellAt = e => { const el = document.elementFromPoint(e.clientX, e.clientY); const c = el && el.closest && el.closest('.wg-cell'); return c ? Number(c.dataset.i) : null; };
        board.addEventListener('pointerdown', e => { const i = cellAt(e); if (i == null || sent) return; e.preventDefault(); dragging = true; path = []; enter(i); });
        board.addEventListener('pointermove', e => { if (dragging) { e.preventDefault(); enter(cellAt(e)); } });
        const up = () => { if (!dragging) return; dragging = false; const w = path.map(i => grid[i]).join(''); path = []; highlight(); if (w.length) tryWord(w); };
        window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); tryWord(input.value); input.value = ''; } });
        const finish = () => {
          if (sent) return; sent = true; clearInterval(tick);
          window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
          box.replaceChildren(h('p', { class: 'duel-q' }, 'Temps écoulé ! Envoi de tes mots…'));
          submit(found).catch(() => { sent = false; box.replaceChildren(h('p', { class: 'duel-q' }, 'L’envoi a échoué.'),
            h('div', { class: 'actions', style: 'justify-content:center' }, h('button', { class: 'primary', onclick: finish }, 'Réessayer'))); });
        };
        const tick = setInterval(() => {
          if (!box.isConnected) return clearInterval(tick);
          const left = endAt - Date.now();
          if (left <= 0) return finish();
          const s = Math.ceil(left / 1000);
          timer.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
          timer.classList.toggle('low', s <= 15);
        }, 200);
        box.append(
          h('div', { class: 'wg-top' }, timer, total),
          h('div', { class: 'wg-main' },
            h('div', { class: 'wg-left' }, current, board, input, msg,
              h('div', { class: 'actions', style: 'justify-content:center' }, h('button', { type: 'button', onclick: () => { if (confirm('Envoyer tes mots maintenant ? Tu ne pourras plus en ajouter.')) finish(); } }, 'J’ai fini, envoyer'))),
            h('div', { class: 'wg-right' }, h('div', { class: 'stage-label', style: 'margin-top:0' }, 'Tes mots'), list)));
        refresh();
        if (endAt - Date.now() <= 0) finish();
      },
    },
    // Pédantix : une page Wikipédia dont tous les mots sont cachés ; on propose des mots pour la révéler et trouver son titre.
    // Le texte reste côté serveur : chaque mot proposé est vérifié par speed_pedantix (aucune triche possible en fouillant la page).
    pedantix: {
      short: 'Pédantix',
      label: 'Pédantix (page cachée, trouver le titre)',
      fields: [
        { key: 'answer', label: 'Titre de la page à trouver (ex. : Peine de mort)', kind: 'text' },
        { key: 'text', label: 'Texte de la page : colle l’introduction de l’article (les paragraphes sont gardés)', kind: 'textarea' },
        { key: 'minutes', label: 'Durée (à partir du clic sur « Débuter l’épreuve »)', kind: 'select', options: [['15', '15 minutes'], ['10', '10 minutes'], ['20', '20 minutes'], ['30', '30 minutes'], ['0', 'Pas de limite']] },
        { key: 'small', label: 'Révéler d’office les petits mots (le, la, de, et…)', kind: 'check' },
      ],
      needsUpgrade: c => !!c.text && !c.forms,
      async prepare(c) {
        c.tokens = pxTokens(c.text, !!c.small);
        c.title_tokens = pxTokens(c.answer, false);
        pxLemmas(c, await loadVerbs());
      },
      validate(c) {
        if (!c.answer) return 'Indique le titre de la page à trouver.';
        if (!c.tokens || c.tokens.filter(t => t.n).length < 20) return 'Colle un texte d’au moins 20 mots.';
      },
      // Les joueurs ne reçoivent que la forme du texte : longueur des mots cachés, ponctuation, petits mots révélés.
      publicConfig: c => ({
        minutes: Number(c.minutes) || 0,
        tokens: (c.tokens || []).map(t => t.n ? { l: t.w.length } : { t: t.w }),
        title: (c.title_tokens || []).map(t => t.n ? { l: t.w.length } : { t: t.w }),
      }),
      localGuess: (c, words) => pxGuess(c, words),
      score(c, answer) {
        const r = pxResult(c, answer);
        return { score: r.found ? 1000 : Math.round(r.pct * 10), detail: r.found ? `Trouvé · ${r.guesses} essais` : `${r.pct.toFixed(0)} % révélé · ${r.guesses} essais` };
      },
      formatAnswer: (c, answer) => (Array.isArray(answer) ? answer : []).join(', '),
      adminSummary(c) {
        const n = (c.tokens || []).filter(t => t.n).length;
        return h('p', { class: 'note' }, `Page : « ${c.answer || '?'} » · ${n} mots cachés`);
      },
      render(root, config, submit, memo, ctx) {
        const toks = config.tokens || [], tit = config.title || [];
        const limit = (Number(config.minutes) || 0) * 60000;
        const endAt = limit ? ((ctx && ctx.startedAt) || Date.now()) + limit : 0;
        const guesses = (memo && memo.get()) || [];   // [mot normalisé, nombre]
        // Case cachée : largeur selon le nombre de lettres ; un clic affiche ce nombre
        const hidden = l => h('span', { class: 'px-h', 'data-len': String(l), style: `min-width:${l * 0.62 + 0.3}em` });
        const textEls = toks.map(t => t.l ? hidden(t.l) : t.t === '\n' ? h('br', {}) : h('span', { class: 'px-t' }, t.t));
        const titleEls = tit.map(t => t.l ? hidden(t.l) : h('span', { class: 'px-t' }, t.t));
        const titleRevealed = new Set();
        let sent = false, busy = false;
        const box = h('div', { class: 'px' });
        const timer = h('div', { class: 'wg-timer' });
        const count = h('div', { class: 'wg-total' });
        const msg = h('div', { class: 'wg-msg' }, ' ');
        const list = h('div', { class: 'px-list' });
        const input = h('input', { type: 'text', class: 'wg-input px-input', placeholder: 'Propose un mot puis Entrée', autocomplete: 'off', spellcheck: 'false' });
        const say = (text, cls) => { msg.textContent = text; msg.className = 'wg-msg ' + (cls || ''); };
        // Mots proches : le mot proposé s'affiche en gris dans la case, d'autant plus visible qu'il est proche
        const best = new Map();  // élément -> similarité affichée
        const near = (el, sim, label) => {
          if (!el || !el.classList.contains('px-h') || (best.get(el) || 0) >= sim) return;
          best.set(el, sim);
          el.replaceChildren(h('i', {}, label));  // la case s'élargit si le mot proche est plus long
          el.classList.add('px-near');
          const a = Math.max(0, Math.min(1, (sim - 0.35) / 0.45));
          el.style.color = `rgba(255,255,255,${(0.28 + a * 0.67).toFixed(2)})`;
        };
        const reveal = (el, w, fresh) => {
          if (!el) return;
          el.textContent = w; el.className = 'px-w' + (fresh ? ' px-new' : ''); el.style.minWidth = ''; el.style.color = ''; best.delete(el);
        };
        const labelOf = w => { const g = guesses.find(x => x[0] === w); return (g && g[2]) || w; };
        const show = (res, fresh) => {
          textEls.forEach(e => e.classList.remove('px-new'));
          for (const [w, hits] of Object.entries(res)) {
            (hits.text || []).forEach(([i, x]) => reveal(textEls[i], x, fresh));
            (hits.title || []).forEach(([i, x]) => { reveal(titleEls[i], x, false); titleRevealed.add(i); });
            // Pas de mots proches pour les mots d'une ou deux lettres (ni proposés, ni cachés)
            if (w.length <= 2) continue;
            (hits.near_text || []).forEach(([i, sim]) => (toks[i] && toks[i].l > 2) && near(textEls[i], sim, labelOf(w)));
            (hits.near_title || []).forEach(([i, sim]) => (tit[i] && tit[i].l > 2) && near(titleEls[i], sim, labelOf(w)));
          }
        };
        const drawList = () => {
          count.textContent = `${guesses.length} essai${guesses.length > 1 ? 's' : ''}`;
          list.replaceChildren(...guesses.slice().reverse().map(([w, n, raw]) => h('div', { class: 'px-g' + (n ? '' : ' px-zero') }, h('span', {}, raw || w), h('b', {}, String(n)))));
        };
        const won = () => tit.every((t, i) => !t.l || titleRevealed.has(i));
        const finish = why => {
          if (sent) return; sent = true; clearInterval(tick);
          box.replaceChildren(h('p', { class: 'duel-q' }, why), h('p', { class: 'muted', style: 'text-align:center' }, 'Envoi…'));
          submit(guesses.map(g => g[0])).catch(() => { sent = false; box.replaceChildren(h('p', { class: 'duel-q' }, 'L’envoi a échoué.'),
            h('div', { class: 'actions', style: 'justify-content:center' }, h('button', { class: 'primary', onclick: () => finish(why) }, 'Réessayer'))); });
        };
        const propose = async raw => {
          const w = pxNorm(raw);
          if (!w || busy || sent) return;
          if (guesses.some(g => g[0] === w)) return say(`« ${raw.trim()} » : déjà proposé`, 'ko');
          busy = true;
          try {
            const res = await ctx.guess([w]);
            const hits = res[w] || { text: [], title: [] };
            const n = (hits.text || []).length + (hits.title || []).length;
            guesses.push([w, n, raw.trim().toLowerCase()]); if (memo) memo.set(guesses);
            show(res, true); drawList();
            say(n ? `« ${raw.trim()} » : ${n} fois` : `« ${raw.trim()} » : absent`, n ? 'ok' : 'ko');
            if (won()) setTimeout(() => finish('Bravo, tu as trouvé la page !'), 1200);
          } catch (e) { say(e.message, 'ko'); }
          finally { busy = false; }
        };
        input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); const v = input.value; input.value = ''; propose(v); } });
        const tick = setInterval(() => {
          if (!box.isConnected) return clearInterval(tick);
          if (!endAt) return;
          const left = endAt - Date.now();
          if (left <= 0) return finish('Temps écoulé !');
          const sec = Math.ceil(left / 1000);
          timer.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
          timer.classList.toggle('low', sec <= 30);
        }, 250);
        box.append(
          h('div', { class: 'wg-top' }, timer, count),
          h('div', { class: 'px-main' },
            h('div', { class: 'px-page' }, h('h3', { class: 'px-title' }, titleEls), h('div', { class: 'px-text' }, textEls)),
            h('div', { class: 'px-side' }, input, msg, list,
              h('div', { class: 'actions', style: 'justify-content:center' }, h('button', { type: 'button', onclick: () => { if (confirm('Abandonner et envoyer ? Ton score sera la part du texte révélée.')) finish('Envoyé.'); } }, 'Abandonner')))));
        root.append(box);
        box.addEventListener('click', e => {
          const el = e.target.closest && e.target.closest('.px-h');
          if (!el) return;
          el.classList.add('px-show'); clearTimeout(el._t);
          el._t = setTimeout(() => el.classList.remove('px-show'), 1500);
        });
        drawList();
        if (guesses.length) ctx.guess(guesses.map(g => g[0])).then(res => { show(res, false); if (won()) finish('Bravo, tu as trouvé la page !'); }).catch(e => say(e.message, 'ko'));
        if (endAt && endAt - Date.now() <= 0) finish('Temps écoulé !');
        setTimeout(() => input.focus(), 50);
      },
    },
    // Type de test, pour vérifier que tout fonctionne. Les vraies épreuves viendront s'ajouter ici.
    question: {
      short: 'Question',
      label: 'Question simple (test)',
      fields: [
        { key: 'prompt', label: 'Énoncé', kind: 'textarea' },
        { key: 'answers', label: 'Réponses acceptées (une par ligne, accents et majuscules ignorés)', kind: 'lines' },
      ],
      validate(c) {
        if (!c.prompt) return 'L’énoncé est obligatoire.';
        if (!c.answers.length) return 'Ajoute au moins une réponse acceptée.';
      },
      publicConfig: c => ({ prompt: c.prompt }),
      score(c, answer) {
        const ok = (c.answers || []).map(norm).includes(norm(answer));
        return { score: ok ? 1 : 0, detail: ok ? 'Juste' : 'Faux' };
      },
      render(root, config, submit) {
        const input = h('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'Ta réponse' });
        const btn = h('button', { type: 'submit', class: 'primary' }, 'Valider');
        root.append(h('form', {
          class: 'trial-form',
          onsubmit: e => {
            e.preventDefault();
            if (!input.value.trim()) return input.focus();
            if (!confirm('Valider cette réponse ? Tu ne pourras plus la modifier.')) return;
            btn.disabled = true;
            submit(input.value.trim()).catch(() => { btn.disabled = false; });
          },
        }, h('p', { class: 'prompt' }, config.prompt), h('div', { class: 'row' }, input, btn)));
        input.focus();
      },
    },
  };
})();
