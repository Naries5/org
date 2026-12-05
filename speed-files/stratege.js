// Épreuve « Le Stratège » : tribu contre tribu. 5 postes (casse-têtes) donnent 5 indices ; ensemble, ils donnent l'ordre des symboles du coffre.
// Le déroulé (camp, répartition, course, coffre) est tenu par le serveur (update-54) ; ce fichier dessine l'écran et les casse-têtes,
// et fabrique les grilles côté admin.
(function () {
  const STATIONS = [
    { key: 'fil', name: 'Le Fil', icon: '〰️', desc: 'Relie les numéros dans l’ordre en passant par toutes les cases, sans traverser les murs. 4 grilles.' },
    { key: 'sudoku', name: 'Sudoku', icon: '🔢', desc: 'Chaque ligne, colonne et carré contient 1 à 9 une seule fois. 2 grilles.' },
    { key: 'mot', name: 'Mot mystère', icon: '🟩', desc: 'Façon Motus : la première lettre est donnée, carré rouge = bien placée, rond jaune = mal placée. 6 essais par mot ; raté ? mot suivant. Il faut en trouver 3.' },
    { key: 'meles', name: 'Mots mêlés', icon: '🔤', desc: 'Retrouve tous les mots de la liste dans la grille (quelques-uns à l’envers). 2 grilles.' },
    { key: 'memory', name: 'Memory', icon: '🃏', desc: 'Retourne les cartes deux par deux et retrouve les 24 paires. 1 plateau.' },
  ];
  const ST = Object.fromEntries(STATIONS.map(s => [s.key, s]));
  const rnd = n => Math.floor(Math.random() * n);
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const plain = w => String(w || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/[^a-z]/g, '');
  const mmss = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const tsOf = iso => (iso ? Date.parse(String(iso).replace(/(\.\d{3})\d+/, '$1').replace(' ', 'T')) : NaN);

  // ================= Générateurs (admin) =================
  // Le Fil : chemin passant par toutes les cases (Warnsdorff + hasard), numéros le long du chemin, quelques murs
  function genFil(n, numbers, walls) {
    const N = n * n, nb = i => { const r = Math.floor(i / n), c = i % n, o = []; if (r > 0) o.push(i - n); if (r < n - 1) o.push(i + n); if (c > 0) o.push(i - 1); if (c < n - 1) o.push(i + 1); return o; };
    for (let attempt = 0; attempt < 500; attempt++) {
      const path = [rnd(N)], used = new Set(path);
      while (path.length < N) {
        const opts = nb(path[path.length - 1]).filter(x => !used.has(x));
        if (!opts.length) break;
        const deg = x => nb(x).filter(y => !used.has(y) && y !== x).length;
        const min = Math.min(...opts.map(deg));
        const next = shuffle(opts.filter(x => deg(x) === min))[0];
        path.push(next); used.add(next);
      }
      if (path.length < N) continue;
      const idx = new Set([0, N - 1]);
      while (idx.size < numbers) idx.add(1 + rnd(N - 2));
      const nums = {}; [...idx].sort((a, b) => a - b).forEach((pi, k) => { nums[path[pi]] = k + 1; });
      const consecutive = new Set(path.slice(1).map((x, i) => [Math.min(x, path[i]), Math.max(x, path[i])].join('-')));
      const cand = []; for (let i = 0; i < N; i++) for (const j of nb(i)) if (j > i && !consecutive.has(i + '-' + j)) cand.push([i, j]);
      return { n, nums, walls: shuffle(cand).slice(0, walls), path };
    }
    throw new Error('Impossible de générer une grille du Fil.');
  }
  // Sudoku : grille pleine au hasard, puis on retire des chiffres tant que la solution reste unique
  function sudokuSolve(g, limit) {
    const a = g.split('').map(Number); let count = 0;
    const ok = (i, v) => { const r = Math.floor(i / 9), c = i % 9, br = r - r % 3, bc = c - c % 3;
      for (let k = 0; k < 9; k++) if (a[r * 9 + k] === v || a[k * 9 + c] === v || a[(br + Math.floor(k / 3)) * 9 + bc + k % 3] === v) return false; return true; };
    let sol = null;
    const go = () => {
      const i = a.indexOf(0); if (i < 0) { count++; if (!sol) sol = a.join(''); return count >= limit; }
      for (const v of shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9])) if (ok(i, v)) { a[i] = v; if (go()) return true; a[i] = 0; }
      return false;
    };
    go(); return { count, sol };
  }
  function genSudoku(givens) {
    const full = sudokuSolve('0'.repeat(81), 1).sol;
    const p = full.split('');
    for (const i of shuffle([...Array(81).keys()])) {
      if (p.filter(x => x !== '0').length <= givens) break;
      const keep = p[i]; p[i] = '0';
      if (sudokuSolve(p.join(''), 2).count !== 1) p[i] = keep;
    }
    return { puzzle: p.join(''), solution: full };
  }
  // Mots mêlés : 8 directions, endroit ou envers ; le reste en lettres au hasard
  const LETTERS = 'EEEEEEEAAAAAIIIIISSSSSNNNNRRRRTTTTOOOOLLLUUUDDCCMMPGBVHF';
  // Mots mêlés : surtout à l'endroit (au plus 2 mots à l'envers par grille) ; chaque mot n'apparaît qu'une fois dans la grille
  const DIR_FWD = [[0, 1], [1, 0], [1, 1], [-1, 1]], DIR_REV = [[0, -1], [-1, 0], [-1, -1], [1, -1]];
  function countIn(g, n, w) {
    let k = 0;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) for (const [dr, dc] of [...DIR_FWD, ...DIR_REV]) {
      let ok = true;
      for (let i = 0; i < w.length && ok; i++) { const rr = r + dr * i, cc = c + dc * i; ok = rr >= 0 && rr < n && cc >= 0 && cc < n && g[rr * n + cc] === w[i]; }
      if (ok) k++;
    }
    return k;
  }
  function genMeles(words, n) {
    for (let attempt = 0; attempt < 300; attempt++) {
      const g = Array(n * n).fill(''), pos = [];
      let ok = true, reversed = 0;
      for (const w of shuffle([...words]).sort((a, b) => b.length - a.length)) {
        let placed = false;
        for (let k = 0; k < 400 && !placed; k++) {
          const useRev = reversed < 2 && Math.random() < 0.2;
          const [dr, dc] = (useRev ? DIR_REV : DIR_FWD)[rnd(4)], r0 = rnd(n), c0 = rnd(n), r1 = r0 + dr * (w.length - 1), c1 = c0 + dc * (w.length - 1);
          if (r1 < 0 || r1 >= n || c1 < 0 || c1 >= n) continue;
          const cells = [...w].map((_, i) => (r0 + dr * i) * n + c0 + dc * i);
          if (cells.every((ci, i) => !g[ci] || g[ci] === w[i])) { cells.forEach((ci, i) => { g[ci] = w[i]; }); pos.push({ w, cells }); placed = true; if (useRev) reversed++; }
        }
        if (!placed) { ok = false; break; }
      }
      if (!ok) continue;
      const grid = g.map(x => x || LETTERS[rnd(LETTERS.length)]).join('');
      if (words.some(w => countIn(grid, n, w) !== 1)) continue;   // pas de doublon créé par les lettres au hasard
      return { n, grid, words: [...words], pos };
    }
    throw new Error('Impossible de placer tous les mots mêlés : moins de mots ou plus courts.');
  }
  const MEMO_SYMBOLS = ['🐻', '🔪', '🎲', '🍩', '🎹', '📷', '🔬', '🎮', '🍙', '⚾', '🧪', '📚', '🗡️', '👑', '🌸', '🎤', '🧸', '💊', '🎨', '🔮', '🍀', '🎻', '🧩', '🕯️', '🦋', '🍓', '🎯', '🪐', '🐙', '🍄'];
  const genMemory = () => ({ cards: shuffle([...shuffle(MEMO_SYMBOLS).slice(0, 24)].flatMap(s => [s, s])) });

  // Coffre : 5 indices vrais, aucun suffisant seul, tous nécessaires, une seule solution ensemble
  const perms = a => a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map(p => [x, ...p]));
  const ALLP = perms([0, 1, 2, 3, 4]);
  const ORD = ['première', 'deuxième', 'troisième', 'quatrième', 'cinquième'];
  function genChest(symbols) {
    const S = symbols.slice(0, 5);
    for (let attempt = 0; attempt < 50; attempt++) {
      const pos = ALLP[rnd(120)]; // pos[i] = place du symbole i (0 = tout à gauche)
      const all = [];
      for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) if (x !== y) {
        if (pos[x] === pos[y] + 1) all.push({ text: `${S[x]} est juste à droite de ${S[y]}`, f: p => p[x] === p[y] + 1 });
        if (pos[x] < pos[y]) all.push({ text: `${S[x]} est quelque part à gauche de ${S[y]}`, f: p => p[x] < p[y] });
        if (x < y && Math.abs(pos[x] - pos[y]) > 1) all.push({ text: `${S[x]} et ${S[y]} ne sont pas côte à côte`, f: p => Math.abs(p[x] - p[y]) > 1 });
      }
      for (let x = 0; x < 5; x++) {
        for (let k = 0; k < 5; k++) if (pos[x] !== k) all.push({ text: `${S[x]} n’est pas en ${ORD[k]} position`, f: p => p[x] !== k });
        if (pos[x] === 0 || pos[x] === 4) all.push({ text: `${S[x]} est à une extrémité`, f: p => p[x] === 0 || p[x] === 4 });
        else all.push({ text: `${S[x]} n’est à aucune extrémité`, f: p => p[x] !== 0 && p[x] !== 4 });
      }
      const count = cs => ALLP.filter(p => cs.every(c => c.f(p))).length;
      for (let k = 0; k < 30000; k++) {
        const cs = shuffle(all).slice(0, 5);
        if (count(cs) !== 1) continue;
        if (!cs.every((_, i) => count(cs.filter((__, j) => j !== i)) > 1)) continue;
        const order = [...S].sort((a, b) => pos[S.indexOf(a)] - pos[S.indexOf(b)]);
        const stations = shuffle(STATIONS.map(s => s.key));
        return { symbols: S, display: shuffle(S), order, clues: Object.fromEntries(cs.map((c, i) => [stations[i], c.text])) };
      }
    }
    throw new Error('Impossible de générer les indices du coffre.');
  }
  // Mots du Mot mystère : mots courants (liste de fréquence) de 5 à 6 lettres, présents dans le dictionnaire
  async function randomWords(k) {
    const [freq, dict] = await Promise.all([fetch('/speed-files/proximite-fr.txt?v=1').then(r => r.text()), window.SPEED_DICT.load()]);
    const list = freq.split('\n').slice(600, 7000).filter(w => /^[a-z]{5,6}$/.test(w) && dict.has(w));
    return shuffle(list).slice(0, k);
  }
  const DEFAULT_MELES = 'MONOKUMA, VERITE, DESESPOIR, PROCES, COUPABLE, INDICE, ACADEMIE, ULTIME, VOTE, ENQUETE';
  const DEFAULT_MELES2 = 'MONOMI, TALENT, MOBILE, EXECUTION, VICTIME, TEMOIN, ALIBI, MOTIF, PREUVE, SUSPECT';
  async function generateAll(c, old) {
    const g = old || {};
    const motWords = String(c.mot_words || '').split(/[,;\s]+/).map(plain).filter(Boolean);
    // Un mot caché dans un autre (ESPOIR dans DESESPOIR, à l'endroit ou à l'envers) prête à confusion : on garde le plus long
    const melesList = (txt, def) => { const all = [...new Set(String(txt || def).split(/[,;]+/).map(w => plain(w).toUpperCase()).filter(Boolean))];
      return all.filter(w => !all.some(o => o !== w && (o.includes(w) || o.includes([...w].reverse().join(''))))); };
    // Ancienne liste par défaut : ESPOIR (contenu dans DESESPOIR) devient VERITE
    if (/\bESPOIR\b/i.test(c.meles_words || '') && /DESESPOIR/i.test(c.meles_words || '') && !/VERITE|VÉRITÉ/i.test(c.meles_words || '')) c.meles_words = c.meles_words.replace(/\bESPOIR\b/i, 'VERITE');
    const lists = [melesList(c.meles_words, DEFAULT_MELES), melesList(c.meles_words2, DEFAULT_MELES2)];
    const sameLists = m => m && m.grids && m.grids.length === 2 && m.grids.every((gr, i) => gr.words.join() === lists[i].join());
    const symbols = String(c.symbols || '🔥 🌊 🗿 🌙 ⚡').trim().split(/\s+/).filter(Boolean);
    if (symbols.length !== 5) throw new Error('Il faut exactement 5 symboles pour le coffre, séparés par des espaces.');
    if (motWords.length && motWords.length < 6) throw new Error('Mot mystère : donne au moins 6 mots (ou laisse vide pour 12 mots au hasard).');
    const st = g.stations || {};
    const out = {
      fil: st.fil && st.fil.grids.length >= 4 ? st.fil : { grids: [genFil(5, 6, 3), genFil(6, 7, 5), genFil(6, 6, 6), genFil(7, 8, 7)] },
      sudoku: st.sudoku && st.sudoku.easy ? st.sudoku : (() => { const a = genSudoku(40), b = genSudoku(37); return { puzzles: [a.puzzle, b.puzzle], solutions: [a.solution, b.solution], easy: true }; })(),
      // Réserve de mots : un mot raté passe au suivant ; il faut en trouver 3
      mot: st.mot && (motWords.length ? motWords.join() === st.mot.words.join() : st.mot.words.length >= 8) ? st.mot : { words: motWords.length ? motWords : await randomWords(12), tries: 6, need: 3 },
      meles: sameLists(st.meles) ? st.meles : { grids: lists.map(l => genMeles(l, 12)) },
      memory: st.memory && st.memory.cards.length >= 48 ? st.memory : genMemory(),
    };
    const chest = g.chest && g.chest.symbols.join() === symbols.join() ? g.chest : genChest(symbols);
    return { stations: out, chest };
  }

  // ================= Casse-têtes (joueur) =================
  // Chaque fabrique renvoie un élément et appelle done(réponse) quand le poste est terminé.
  function filStation(cfg, done) {
    const grids = cfg.grids || []; let gi = 0;
    const box = h('div', { class: 'st-puzzle' });
    const draw = () => {
      const g = grids[gi], n = g.n, N = n * n, nums = g.nums || {}, max = Math.max(...Object.values(nums));
      const wall = new Set((g.walls || []).map(([a, b]) => Math.min(a, b) + '-' + Math.max(a, b)));
      const blocked = (a, b) => wall.has(Math.min(a, b) + '-' + Math.max(a, b));
      const adj = (a, b) => (Math.abs(a - b) === n) || (Math.abs(a - b) === 1 && Math.floor(a / n) === Math.floor(b / n));
      let path = [], solved = false;
      const cells = [...Array(N).keys()].map(i => h('div', { class: 'fil-cell', 'data-i': String(i) }, nums[i] ? h('b', {}, String(nums[i])) : ''));
      cells.forEach((el, i) => { for (const [a, b] of g.walls || []) { const lo = Math.min(a, b), hi = Math.max(a, b); if (lo === i && hi === i + 1) el.classList.add('wr'); if (lo === i && hi === i + n) el.classList.add('wb'); } });
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', `0 0 ${n} ${n}`); svg.setAttribute('preserveAspectRatio', 'none'); svg.classList.add('fil-svg');
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline'); svg.append(line);
      const board = h('div', { class: 'fil-board', style: `grid-template-columns:repeat(${n},1fr);grid-template-rows:repeat(${n},1fr)` }, cells, svg);
      const nextNum = () => path.filter(i => nums[i]).length + 1;
      const paint = () => {
        line.setAttribute('points', path.map(i => `${i % n + 0.5},${Math.floor(i / n) + 0.5}`).join(' '));
        cells.forEach((c, i) => c.classList.toggle('on', path.includes(i)));
        status.textContent = `Grille ${gi + 1} / ${grids.length} · ${path.length} / ${N} cases`;
        // Gagné : toutes les cases, tous les numéros dans l'ordre (le chemin peut finir n'importe où après le dernier)
        if (!solved && path.length === N && nextNum() > max) { solved = true; setTimeout(() => { gi++; gi < grids.length ? draw() : done({}); }, 350); }
      };
      const tryAdd = i => {
        if (i == null || solved) return;
        const k = path.indexOf(i);
        if (k >= 0) { path = path.slice(0, k + 1); return paint(); }
        const last = path[path.length - 1];
        if (!adj(last, i) || blocked(last, i)) return;
        if (nums[i] && nums[i] !== nextNum()) return;
        path.push(i); paint();
      };
      let drag = false;
      const cellAt = e => { const el = document.elementFromPoint(e.clientX, e.clientY); const c = el && el.closest && el.closest('.fil-cell'); return c && board.contains(c) ? Number(c.dataset.i) : null; };
      board.addEventListener('pointerdown', e => { const i = cellAt(e); if (i == null) return; e.preventDefault(); drag = true;
        if (!path.length) { if (nums[i] === 1) { path = [i]; paint(); } } else tryAdd(i); });
      board.addEventListener('pointermove', e => { if (drag) { e.preventDefault(); tryAdd(cellAt(e)); } });
      window.addEventListener('pointerup', () => { drag = false; });
      const status = h('div', { class: 'st-status' });
      box.replaceChildren(status, board, h('p', { class: 'muted small' }, 'Pars du 1 et glisse. Reviens en arrière en repassant sur une case.'),
        h('div', { class: 'actions', style: 'justify-content:center' }, h('button', { type: 'button', class: 'small', onclick: () => { path = []; paint(); } }, 'Effacer')));
      paint();
    };
    draw();
    return box;
  }

  function sudokuStation(cfg, done) {
    const puzzles = cfg.puzzles || []; let pi = 0; const sols = [];
    const box = h('div', { class: 'st-puzzle' });
    const draw = () => {
      const given = puzzles[pi], val = given.split('').map(Number);
      let sel = -1, solvedS = false;
      const cells = val.map((v, i) => h('button', { type: 'button', class: 'sd-cell' + (v ? ' given' : '') + (i % 9 === 2 || i % 9 === 5 ? ' br' : '') + (Math.floor(i / 9) === 2 || Math.floor(i / 9) === 5 ? ' bb' : ''),
        onclick: () => { if (!Number(given[i])) { sel = i; paint(); } } }, v ? String(v) : ''));
      const conflict = i => { const v = val[i]; if (!v) return false; const r = Math.floor(i / 9), c = i % 9, br = r - r % 3, bc = c - c % 3;
        for (let k = 0; k < 9; k++) { const a = r * 9 + k, b = k * 9 + c, d = (br + Math.floor(k / 3)) * 9 + bc + k % 3; if ((a !== i && val[a] === v) || (b !== i && val[b] === v) || (d !== i && val[d] === v)) return true; } return false; };
      const paint = () => {
        // Aucune indication d'erreur pendant la saisie ; seulement quand la grille est pleine
        cells.forEach((el, i) => { el.textContent = val[i] ? String(val[i]) : ''; el.classList.toggle('sel', i === sel); });
        status.textContent = `Grille ${pi + 1} / ${puzzles.length}`;
        const full = val.every(Boolean), good = full && !val.some((_, i) => conflict(i));
        note.textContent = full && !good ? 'La grille est pleine mais pas juste : il y a une erreur quelque part.' : '\u00a0';
        if (good && !solvedS) { solvedS = true; sols.push(val.join('')); setTimeout(() => { pi++; pi < puzzles.length ? draw() : done({ grids: sols }); }, 350); }
      };
      const put = v => { if (sel < 0 || Number(given[sel])) return; val[sel] = v; paint(); };
      const pad = h('div', { class: 'sd-pad' }, [1, 2, 3, 4, 5, 6, 7, 8, 9].map(v => h('button', { type: 'button', onclick: () => put(v) }, String(v))), h('button', { type: 'button', onclick: () => put(0) }, '⌫'));
      box.onkeydown = e => { if (/^[1-9]$/.test(e.key)) put(Number(e.key)); else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') put(0);
        else if (e.key.startsWith('Arrow') && sel >= 0) { const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -9, ArrowDown: 9 }[e.key]; sel = Math.max(0, Math.min(80, sel + d)); paint(); e.preventDefault(); } };
      box.tabIndex = 0;
      const status = h('div', { class: 'st-status' });
      const note = h('p', { class: 'small muted' }, '\u00a0');
      box.replaceChildren(status, h('div', { class: 'sd-board' }, cells), pad, note);
      paint();
    };
    draw();
    return box;
  }

  // Mot mystère façon Motus : première lettre donnée, carré rouge = bien placée, rond jaune = mal placée, clavier à l'écran
  const KB = ['AZERTYUIOP', 'QSDFGHJKLM', 'WXCVBN'];
  function motStation(cfg, done, api) {
    const lens = cfg.lens || [], firsts = cfg.first || [], tries = cfg.tries || 6, need = Math.min(cfg.need || 3, lens.length);
    let wi = 0; const found = [];
    const box = h('div', { class: 'st-puzzle mt' });
    let onKey = null;
    const draw = () => {
      const L = lens[wi], first = (firsts[wi] || '').toUpperCase();
      let rows = [], cur = first, locked = false;
      const known = Array(L).fill(null); if (first) known[0] = first;
      const keyState = {};
      const grid = h('div', { class: 'mt-grid', style: `grid-template-columns:repeat(${L},1fr)` });
      const msg = h('div', { class: 'wg-msg' }, ' ');
      const keys = {};
      const kb = h('div', { class: 'mt-kb' }, KB.map((r, ri) => h('div', { class: 'mt-kr' },
        ri === 2 ? h('button', { type: 'button', class: 'mt-k wide', onclick: () => press('Backspace') }, '⌫') : null,
        [...r].map(ch => (keys[ch] = h('button', { type: 'button', class: 'mt-k', onclick: () => press(ch) }, ch))),
        ri === 2 ? h('button', { type: 'button', class: 'mt-k wide enter', onclick: () => press('Enter') }, '↵') : null)));
      const paint = () => {
        const cellsOut = [];
        for (let r = 0; r < tries; r++) {
          const row = rows[r];
          for (let k = 0; k < L; k++) {
            if (row) cellsOut.push(h('span', { class: 'mt-c ' + (row.c[k] === 'v' ? 'ok' : row.c[k] === 'j' ? 'mis' : 'no') }, h('i', {}, row.g[k].toUpperCase())));
            else if (r === rows.length) {
              const ch = cur[k];
              cellsOut.push(h('span', { class: 'mt-c cur' + (ch ? '' : ' hint') }, h('i', {}, ch || (known[k] || '·'))));
            } else cellsOut.push(h('span', { class: 'mt-c' }, h('i', {}, '')));
          }
        }
        grid.replaceChildren(...cellsOut);
        for (const ch of Object.keys(keys)) keys[ch].className = 'mt-k ' + (keyState[ch] || '');
      };
      const next = () => { wi = (wi + 1) % lens.length; draw(); };
      const submitGuess = async () => {
        const g = plain(cur);
        if (g.length !== L) return (msg.textContent = `Il faut ${L} lettres.`);
        if (first && g[0] !== first.toLowerCase()) return (msg.textContent = `Le mot commence par ${first}.`);
        if (window.SPEED_DICT.set && !window.SPEED_DICT.set.has(g)) return (msg.textContent = `${g.toUpperCase()} : pas dans le dictionnaire.`);
        locked = true;
        try {
          const c = await api.guess(wi, g);
          rows.push({ g, c }); msg.textContent = ' ';
          [...g.toUpperCase()].forEach((ch, k) => {
            const rank = { ok: 3, mis: 2, no: 1 }, st = c[k] === 'v' ? 'ok' : c[k] === 'j' ? 'mis' : 'no';
            if (!keyState[ch] || rank[st] > rank[keyState[ch]]) keyState[ch] = st;
            if (c[k] === 'v') known[k] = ch;
          });
          cur = first;
          paint();
          if (c === 'v'.repeat(L)) {
            if (!found.includes(g)) found.push(g);
            msg.textContent = 'Trouvé !';
            return setTimeout(() => { found.length >= need ? done({ words: found }) : next(); }, 900);
          }
          if (rows.length >= tries) { msg.textContent = 'Raté ! Nouveau mot…'; return setTimeout(next, 1500); }
        } catch (e) { msg.textContent = e.message; }
        locked = false;
      };
      const press = k => {
        if (locked) return;
        if (k === 'Enter') return submitGuess();
        if (k === 'Backspace') { if (cur.length > (first ? 1 : 0)) cur = cur.slice(0, -1); return paint(); }
        const ch = plain(k).toUpperCase();
        if (ch.length === 1 && cur.length < L) { cur += ch; paint(); }
      };
      onKey = e => { if (!box.isConnected || e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
        if (e.key === 'Enter' || e.key === 'Backspace' || /^[a-zA-ZÀ-ÿ]$/.test(e.key)) { e.preventDefault(); press(e.key); } };
      box.replaceChildren(h('div', { class: 'st-status' }, `Mots trouvés : ${found.length} / ${need}`), grid, msg, kb);
      paint();
    };
    document.addEventListener('keydown', e => onKey && onKey(e));
    window.SPEED_DICT.load().catch(() => {});
    draw();
    return box;
  }

  function melesStation(cfg, done) {
    const grids = cfg.grids || [cfg]; let gi = 0;
    const box = h('div', { class: 'st-puzzle' });
    const draw = () => {
      const { n, grid, words } = grids[gi];
      const found = new Set(), foundCells = new Set();
      const cells = [...grid].map((L, i) => h('div', { class: 'ml-cell', 'data-i': String(i) }, L));
      const list = h('div', { class: 'ml-words' });
      const board = h('div', { class: 'ml-board', style: `grid-template-columns:repeat(${n},1fr)` }, cells);
      const paintList = () => list.replaceChildren(...words.map(w => h('span', { class: found.has(w) ? 'done' : '' }, w)));
      let start = null, sel = [], solved = false;
      const line = (a, b) => {
        const r0 = Math.floor(a / n), c0 = a % n, r1 = Math.floor(b / n), c1 = b % n, dr = Math.sign(r1 - r0), dc = Math.sign(c1 - c0);
        const len = Math.max(Math.abs(r1 - r0), Math.abs(c1 - c0));
        if (!(r0 === r1 || c0 === c1 || Math.abs(r1 - r0) === Math.abs(c1 - c0))) return null;
        return [...Array(len + 1).keys()].map(k => (r0 + dr * k) * n + c0 + dc * k);
      };
      const paint = () => cells.forEach((c, i) => { c.classList.toggle('sel', sel.includes(i)); c.classList.toggle('found', foundCells.has(i)); });
      const cellAt = e => { const el = document.elementFromPoint(e.clientX, e.clientY); const c = el && el.closest && el.closest('.ml-cell'); return c && board.contains(c) ? Number(c.dataset.i) : null; };
      board.addEventListener('pointerdown', e => { const i = cellAt(e); if (i == null || solved) return; e.preventDefault(); start = i; sel = [i]; paint(); });
      board.addEventListener('pointermove', e => { if (start == null) return; e.preventDefault(); const i = cellAt(e); if (i == null) return; const l = line(start, i); if (l) { sel = l; paint(); } });
      const up = () => {
        if (start == null || !board.isConnected) return;
        const s1 = sel.map(i => grid[i]).join(''), r = [...s1].reverse().join('');
        const w = words.find(x => !found.has(x) && (x === s1 || x === r));
        if (w) { found.add(w); sel.forEach(i => foundCells.add(i)); paintList();
          if (found.size === words.length && !solved) { solved = true; setTimeout(() => { gi++; gi < grids.length ? draw() : done({}); }, 500); } }
        start = null; sel = []; paint();
      };
      window.addEventListener('pointerup', up);
      paintList();
      box.replaceChildren(h('div', { class: 'st-status' }, `Grille ${gi + 1} / ${grids.length} · ${words.length} mots à trouver`), h('div', { class: 'ml-wrap' }, board, list));
    };
    draw();
    return box;
  }

  function memoryStation(cfg, done) {
    const cards = cfg.cards || []; const open = new Set(), matched = new Set(); let first = null, busy = false, moves = 0;
    const box = h('div', { class: 'st-puzzle' });
    const els = cards.map((s, i) => h('button', { type: 'button', class: 'mem-card', onclick: () => flip(i) }, ''));
    const status = h('div', { class: 'st-status' });
    const paint = () => { els.forEach((el, i) => { const up = open.has(i) || matched.has(i); el.textContent = up ? cards[i] : ''; el.classList.toggle('up', up); el.classList.toggle('ok', matched.has(i)); });
      status.textContent = `${matched.size / 2} / ${cards.length / 2} paires · ${moves} coups`; };
    const flip = i => {
      if (busy || open.has(i) || matched.has(i)) return;
      open.add(i); paint();
      if (first == null) { first = i; return; }
      moves++;
      if (cards[first] === cards[i]) { matched.add(first); matched.add(i); open.clear(); first = null; paint(); if (matched.size === cards.length) setTimeout(() => done({}), 400); }
      else { busy = true; const a = first; first = null; setTimeout(() => { open.delete(a); open.delete(i); busy = false; paint(); }, 750); }
    };
    box.append(status, h('div', { class: 'mem-board' }, els));
    paint();
    return box;
  }
  const FACTORY = { fil: filStation, sudoku: sudokuStation, mot: motStation, meles: melesStation, memory: memoryStation };

  // ================= Écran du joueur =================
  function render(root, cfg, submit, memo, ctx) {
    const test = !!(ctx && ctx.test);
    const minutes = Number(cfg.minutes) || 20;
    let offset = 0, s = null, view = '', stationKey = null, stationEl = null, alive = true;
    const now = () => Date.now() + offset;
    // Mode test (admin) : tout est simulé ici, sans serveur
    const sim = test ? { phase: 'course', course_start: new Date().toISOString(), done: [], clues: [], lock: 0, me: { station: null } } : null;
    const full = test ? (ctx.full || {}) : null;
    const api = test ? {
      state: async () => ({ now: new Date().toISOString(), team: 'Test', phase: sim.phase, course_start: sim.course_start, lock_until: sim.lock ? new Date(sim.lock).toISOString() : null,
        opened_at: sim.opened_at, bonus: false, attempts: 0, me: sim.me, members: [{ id: 'me', name: 'Toi', ready: true, station: sim.me.station }], done: sim.done, clues: sim.clues, others: [] }),
      guess: async (i, g) => { const w = full.stations.mot.words[i], res = Array(w.length).fill('g'), left = [...w];
        [...g].forEach((ch, k) => { if (ch === w[k]) { res[k] = 'v'; left[k] = null; } });
        [...g].forEach((ch, k) => { if (res[k] === 'g') { const j = left.indexOf(ch); if (j >= 0) { res[k] = 'j'; left[j] = null; } } }); return res.join(''); },
      done: async st => { if (!sim.done.some(d => d.station === st)) { sim.done.push({ station: st, by: 'Toi', mine: true }); sim.clues.push({ station: st, text: full.chest.clues[st] }); } return full.chest.clues[st]; },
      chest: async order => { if (sim.lock > Date.now()) return { ok: false, lock_until: new Date(sim.lock).toISOString() };
        if (order.join() === full.chest.order.join()) { sim.phase = 'open'; sim.opened_at = new Date().toISOString(); return { ok: true }; }
        sim.lock = Date.now() + (Number(cfg.lock_s) || 10) * 1000; return { ok: false }; },
      ready: async () => {}, pick: async () => {},
    } : {
      state: () => ctx.rpc('speed_st_state', {}),
      ready: v => ctx.rpc('speed_st_ready', { p_ready: v }),
      pick: st => ctx.rpc('speed_st_pick', { p_station: st }),
      guess: (i, g) => ctx.rpc('speed_st_guess', { p_idx: i, p_guess: g }),
      done: (st, ans) => ctx.rpc('speed_st_done', { p_station: st, p_answer: ans }),
      chest: order => ctx.rpc('speed_st_chest', { p_order: order }),
    };
    const box = h('div', { class: 'st' }); root.append(box);
    const err = h('p', { class: 'error' });
    box.append(h('p', { class: 'muted' }, 'Chargement…'), err);
    const act = async fn => { err.textContent = ''; try { await fn(); await poll(); } catch (e) { err.textContent = e.message; } };

    // --- Camp de base ---
    const camp = () => {
      const me = s.members.find(m => m.id === s.me.id) || {};
      box.replaceChildren(h('h3', { class: 'st-h' }, `Camp de base${s.team ? ' · ' + s.team : ''}`),
        h('p', { class: 'muted' }, 'Quand toute la tribu est prête, la répartition des postes commence (2 minutes).'),
        h('div', { class: 'st-members' }, s.members.map(m => h('div', { class: 'st-member' + (m.ready ? ' ok' : '') }, h('span', {}, m.name), h('b', {}, m.ready ? '✓ prêt' : 'en attente')))),
        h('div', { class: 'actions', style: 'justify-content:center' },
          h('button', { class: me.ready ? '' : 'accent big', onclick: () => act(() => api.ready(!me.ready)) }, me.ready ? 'Finalement, pas prêt' : 'Je suis prêt(e)')), err);
    };
    // --- Répartition ---
    const repart = () => {
      const pickOf = k => s.members.find(m => m.pick === k);
      const mine = s.me.pick;
      box.replaceChildren(h('div', { class: 'st-top' }, h('h3', { class: 'st-h' }, 'Répartition des postes'), h('div', { class: 'wg-timer', 'data-end': s.rep_end }, '')),
        h('p', { class: 'muted' }, 'Un poste par joueur. Si toute la tribu choisit « Aléatoire », elle gagne ' + (Number(cfg.bonus_s) || 0) + ' secondes de bonus. À la fin du temps, ceux qui n’ont rien choisi sont placés au hasard.'),
        h('div', { class: 'st-posts' }, STATIONS.map(st => { const who = pickOf(st.key);
          return h('button', { class: 'st-post' + (mine === st.key ? ' mine' : '') + (who && mine !== st.key ? ' taken' : ''), disabled: !!(who && mine !== st.key),
            onclick: () => act(() => api.pick(mine === st.key ? null : st.key)) },
            h('span', { class: 'st-icon' }, st.icon), h('strong', {}, st.name), h('span', { class: 'small muted' }, st.desc), h('span', { class: 'small' }, who ? '→ ' + who.name : 'libre')); })),
        h('div', { class: 'actions', style: 'justify-content:center' }, h('button', { class: mine === 'random' ? 'accent' : '', onclick: () => act(() => api.pick(mine === 'random' ? null : 'random')) }, mine === 'random' ? '🎲 Aléatoire ✓' : '🎲 Aléatoire')),
        h('p', { class: 'small muted', style: 'text-align:center' }, 'Aléatoire : ' + (s.members.filter(m => m.pick === 'random').map(m => m.name).join(', ') || 'personne')), err);
    };
    // --- Course ---
    let ui = null;
    const course = () => {
      if (!ui) {
        ui = { timer: h('div', { class: 'wg-timer' }), info: h('div', { class: 'st-info' }), station: h('div', { class: 'st-station' }), clues: h('div', { class: 'st-clues' }), chest: chestBox() };
        box.replaceChildren(h('div', { class: 'st-top' }, ui.timer, ui.info),
          h('div', { class: 'st-main' }, ui.station, h('div', { class: 'st-side' }, h('div', { class: 'stage-label', style: 'margin-top:0' }, 'Tes indices'), ui.clues, deductionGrid(), ui.chest.el)), err);
      }
      const doneKeys = new Set(s.done.map(d => d.station));
      ui.info.textContent = `Indices de la tribu : ${doneKeys.size} / 5` + (s.others.length ? ' · ' + s.others.map(o => `${o.team || 'Autre tribu'} : ${o.phase === 'open' ? 'coffre ouvert !' : o.clues + ' indice' + (o.clues > 1 ? 's' : '')}`).join(' · ') : '');
      ui.clues.replaceChildren(...(s.clues.length ? s.clues.map(c => h('div', { class: 'st-clue' }, h('span', { class: 'small muted' }, ST[c.station].name), h('div', {}, c.text)))
        : [h('p', { class: 'muted small' }, 'Termine ton poste pour obtenir ton indice. Mets ensuite vos indices en commun au vocal.')]));
      ui.chest.update();
      // Poste : le mien s'il n'est pas fini, sinon on peut aider sur un poste restant
      const want = stationKey && !doneKeys.has(stationKey) ? stationKey : (s.me.station && !doneKeys.has(s.me.station) ? s.me.station : null);
      if (want && want !== (stationEl && stationEl.key)) openStation(want);
      if (!want && (!stationEl || stationEl.key !== '_help' || stationEl.sig !== [...doneKeys].join())) {
        const left = STATIONS.filter(x => !doneKeys.has(x.key));
        stationEl = { key: '_help', sig: [...doneKeys].join() }; stationKey = null;
        ui.station.replaceChildren(h('div', { class: 'st-free' },
          s.me.station ? h('p', {}, `✓ ${ST[s.me.station].name} : terminé` + (s.done.find(d => d.station === s.me.station && !d.mine) ? ` (par ${s.done.find(d => d.station === s.me.station).by})` : '')) : null,
          left.length ? [h('p', { class: 'muted' }, test ? 'Choisis un poste à tester :' : 'Tu peux aider un coéquipier : reprends un poste pas encore terminé.'),
            h('div', { class: 'st-posts small' }, left.map(x => h('button', { class: 'st-post', onclick: () => openStation(x.key) }, h('span', { class: 'st-icon' }, x.icon), h('strong', {}, x.name))))]
            : h('p', {}, 'Tous les postes sont terminés : à vous d’ouvrir le coffre !')));
      }
    };
    const openStation = key => {
      stationKey = key;
      const el = FACTORY[key](cfg.stations[key] || {}, async answer => {
        try { await api.done(key, answer); stationKey = null; await poll(); }
        catch (e) { err.textContent = e.message; }
      }, api);
      stationEl = { key };
      ui.station.replaceChildren(h('div', { class: 'st-head' }, h('span', { class: 'st-icon' }, ST[key].icon), h('strong', {}, ST[key].name), h('span', { class: 'small muted' }, ST[key].desc)), el);
    };
    // Grille de déduction (✗ / ✓), propre au joueur
    const deductionGrid = () => {
      const syms = cfg.chest.symbols, marks = {};
      const t = h('table', { class: 'st-ded' }, h('tr', {}, h('th', {}), [1, 2, 3, 4, 5].map(k => h('th', {}, String(k)))),
        syms.map(sy => h('tr', {}, h('th', {}, sy), [0, 1, 2, 3, 4].map(k => { const td = h('td', { onclick: () => { const v = marks[sy + k] = ((marks[sy + k] || 0) + 1) % 3; td.textContent = ['', '✗', '✓'][v]; td.className = ['', 'x', 'v'][v]; } }); return td; }))));
      return h('div', {}, h('div', { class: 'stage-label' }, 'Grille de déduction'), h('p', { class: 'small muted', style: 'margin:0 0 6px' }, 'Position 1 = tout à gauche. Clique : ✗ puis ✓.'), t);
    };
    // Le coffre
    function chestBox() {
      const order = [];
      const slots = h('div', { class: 'st-slots' });
      const pal = h('div', { class: 'st-pal' });
      const msg = h('div', { class: 'wg-msg' }, ' ');
      const btn = h('button', { class: 'accent', onclick: async () => {
        if (order.length < 5) return;
        btn.disabled = true;
        try { const r = await api.chest(order.slice()); if (r.ok) { await poll(); return; } msg.textContent = 'Mauvais code ! Coffre bloqué.'; msg.className = 'wg-msg ko'; await poll(); }
        catch (e) { msg.textContent = e.message; }
        btn.disabled = false;
      } }, 'Ouvrir le coffre');
      const paint = () => {
        slots.replaceChildren(...[0, 1, 2, 3, 4].map(k => h('button', { class: 'st-slot', onclick: () => { if (order[k]) { order.splice(k, 1); paint(); } } }, order[k] || String(k + 1))));
        pal.replaceChildren(...cfg.chest.symbols.map(sy => h('button', { class: 'st-sym', disabled: order.includes(sy), onclick: () => { if (order.length < 5) { order.push(sy); paint(); } } }, sy)));
      };
      paint();
      const el = h('div', { class: 'st-chest' }, h('div', { class: 'stage-label' }, '🔒 Le coffre'), pal, slots, btn, msg);
      return { el, update: () => {
        const lock = tsOf(s.lock_until) - now();
        btn.disabled = lock > 0 || order.length < 5;
        if (lock > 0) { msg.textContent = `Coffre bloqué encore ${Math.ceil(lock / 1000)} s`; msg.className = 'wg-msg ko'; }
        else if (msg.textContent.startsWith('Coffre bloqué') || msg.textContent.startsWith('Mauvais')) { msg.textContent = ' '; msg.className = 'wg-msg'; }
      } };
    }
    // --- Fin ---
    const finish = () => {
      const t = tsOf(s.opened_at) - tsOf(s.course_start) - (s.bonus ? (Number(cfg.bonus_s) || 0) * 1000 : 0);
      box.replaceChildren(h('div', { class: 'st-end' }, s.phase === 'open'
        ? [h('div', { class: 'st-big' }, '🔓 Coffre ouvert !'), h('p', {}, `Temps de la tribu : ${mmss(t)}${s.bonus ? ` (bonus de ${cfg.bonus_s} s déduit)` : ''}`), h('p', { class: 'muted' }, 'Attends les résultats de l’organisateur.')]
        : [h('div', { class: 'st-big' }, '⌛ Temps écoulé'), h('p', {}, `Votre tribu a gagné ${s.done.length} indice${s.done.length > 1 ? 's' : ''}.`), h('p', { class: 'muted' }, 'Attends les résultats de l’organisateur.')]));
    };

    const update = () => {
      const ph = s.phase === 'course' && now() < tsOf(s.course_start) ? 'countdown' : s.phase;
      if (ph !== view) { view = ph; ui = null; stationEl = null; }
      if (ph === 'camp') camp();
      else if (ph === 'repartition') repart();
      else if (ph === 'countdown') box.replaceChildren(h('div', { class: 'st-end' }, h('div', { class: 'st-big st-count' }, ''), s.me.station ? h('p', {}, `Ton poste : ${ST[s.me.station].icon} ${ST[s.me.station].name}`) : h('p', {}, 'Tu n’as pas de poste : aide tes coéquipiers.')));
      else if (ph === 'course') course();
      else finish();
    };
    const poll = async () => {
      try {
        s = await api.state();
        const o = tsOf(s.now) - Date.now(); if (Number.isFinite(o)) offset = o;
        update();
      } catch (e) { err.textContent = e.message; }
    };
    // Horloges (répartition, décompte, course) mises à jour 4 fois par seconde
    // La page insère l'épreuve après l'avoir construite : on s'arrête seulement une fois retirée de la page
    let seen = false;
    const gone = () => { if (box.isConnected) seen = true; return seen && !box.isConnected; };
    const tick = setInterval(() => {
      if (gone()) { alive = false; return clearInterval(tick); }
      box.querySelectorAll('[data-end]').forEach(el => { el.textContent = mmss(tsOf(el.dataset.end) - now()); });
      const cd = box.querySelector('.st-count'); if (cd && s) { const left = tsOf(s.course_start) - now(); cd.textContent = left > 0 ? String(Math.ceil(left / 1000)) : 'Go !'; if (left <= 0) update(); }
      if (ui && s) { ui.timer.textContent = mmss(tsOf(s.course_start) + minutes * 60000 - now()); ui.chest.update(); }
    }, 250);
    const loop = async () => { while (alive && !gone()) { await poll(); await new Promise(r => setTimeout(r, test ? 500 : 1200)); } };
    loop();
  }

  window.SPEED_TYPES.stratege = {
    label: 'Le Stratège (tribu contre tribu, 5 postes et un coffre)',
    short: 'Stratège (tribus)',
    team: true,
    needsDict: true,
    fields: [
      { key: 'minutes', label: 'Durée de la course', kind: 'select', options: [['20', '20 minutes'], ['15', '15 minutes'], ['25', '25 minutes'], ['30', '30 minutes']] },
      { key: 'lock_s', label: 'Blocage du coffre après un mauvais code', kind: 'select', options: [['10', '10 secondes'], ['15', '15 secondes'], ['20', '20 secondes'], ['5', '5 secondes']] },
      { key: 'bonus_s', label: 'Bonus si toute la tribu choisit « Aléatoire »', kind: 'select', options: [['30', '30 secondes'], ['60', '60 secondes'], ['0', 'pas de bonus']] },
      { key: 'symbols', label: 'Les 5 symboles du coffre (séparés par des espaces)', kind: 'text', value: '🔥 🌊 🗿 🌙 ⚡' },
      { key: 'mot_words', label: 'Mot mystère : réserve d’au moins 6 mots séparés par des virgules (vide = 12 mots au hasard). Il faut en trouver 3.', kind: 'text' },
      { key: 'meles_words', label: 'Mots mêlés, grille 1 : mots à cacher, séparés par des virgules (un mot contenu dans un autre est retiré)', kind: 'text', value: DEFAULT_MELES },
      { key: 'meles_words2', label: 'Mots mêlés, grille 2', kind: 'text', value: DEFAULT_MELES2 },
      { key: 'gen', label: '', kind: 'hidden' },
    ],
    async prepare(c) {
      let old = null; try { old = c.gen ? JSON.parse(c.gen) : null; } catch { old = null; }
      const g = await generateAll(c, old);
      c.stations = g.stations; c.chest = g.chest; c.gen = JSON.stringify(g);
    },
    validate(c) { if (!c.stations || !c.chest) return 'Grilles manquantes : clique sur « Générer les grilles ».'; },
    // Épreuves générées avant : 4 grilles du Fil, réserve de mots, memory de 15 paires
    needsUpgrade: c => !!(c.stations && ((/\bESPOIR\b/i.test(c.meles_words || '') && /DESESPOIR/i.test(c.meles_words || '')) || !c.stations.meles.grids || c.stations.fil.grids.length < 4 || c.stations.mot.words.length < 6 || c.stations.memory.cards.length < 48 || !c.stations.sudoku.easy)),
    publicConfig: c => ({
      minutes: Number(c.minutes) || 20, lock_s: Number(c.lock_s) || 10, bonus_s: Number(c.bonus_s) || 0,
      stations: {
        fil: { grids: c.stations.fil.grids.map(g => ({ n: g.n, nums: g.nums, walls: g.walls })) },
        sudoku: { puzzles: c.stations.sudoku.puzzles },
        mot: { lens: c.stations.mot.words.map(w => w.length), first: c.stations.mot.words.map(w => w[0]), tries: c.stations.mot.tries || 6, need: c.stations.mot.need || 3 },
        meles: { grids: c.stations.meles.grids.map(g => ({ n: g.n, grid: g.grid, words: g.words })) },
        memory: { cards: c.stations.memory.cards },
      },
      chest: { symbols: c.chest.display },
    }),
    score: () => ({ score: 0, detail: '' }),
    render,
    // Formulaire admin : génération et aperçu (ordre du coffre, indices, mots)
    adminForm(root) {
      const hidden = root.querySelector('[data-key=gen]');
      const prev = h('div', { class: 'st-admin' });
      const read = () => Object.fromEntries([...root.querySelectorAll('[data-key]')].map(el => [el.dataset.key, el.value]));
      const show = () => { let g = null; try { g = JSON.parse(hidden.value || 'null'); } catch { g = null; }
        prev.replaceChildren(g ? summary(g) : h('p', { class: 'note' }, 'Pas encore de grilles : clique sur « Générer les grilles ».')); };
      const btn = h('button', { type: 'button', class: 'accent', onclick: async () => {
        btn.disabled = true; btn.textContent = 'Génération…';
        try { const c = read(); c.gen = ''; const g = await generateAll(c, null); hidden.value = JSON.stringify(g); show(); }
        catch (e) { prev.replaceChildren(h('p', { class: 'error' }, e.message)); }
        finally { btn.disabled = false; btn.textContent = '🎲 Générer de nouvelles grilles'; }
      } }, '🎲 Générer de nouvelles grilles');
      root.append(h('div', { class: 'actions' }, btn), prev);
      show();
    },
    adminSummary: c => (c.stations && c.chest ? summary({ stations: c.stations, chest: c.chest }) : null),
  };
  function summary(g) {
    return h('div', { class: 'st-sum' },
      h('p', {}, h('b', {}, 'Code du coffre : '), g.chest.order.join(' ')),
      h('ul', {}, STATIONS.map(st => h('li', {}, `${st.icon} ${st.name} → `, h('i', {}, g.chest.clues[st.key])))),
      h('p', { class: 'small muted' }, `Mot mystère (3 à trouver) : ${g.stations.mot.words.join(', ')} · Mots mêlés : ${(g.stations.meles.grids || [g.stations.meles]).map(x => x.words.length).join(' + ')} mots · Sudoku : 2 grilles · Le Fil : ${g.stations.fil.grids.map(x => x.n + '×' + x.n).join(', ')} · Memory : ${g.stations.memory.cards.length} cartes`));
  }
  window.SPEED_STRATEGE = { STATIONS };
})();
