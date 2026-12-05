// Épreuve « Le Juge » (dans l'esprit de Clues by Sam) : 20 élèves sur une grille 4 × 5, innocents ou coupables.
// Chaque élève identifié révèle un indice (tous disent la vérité). Interdit de deviner : on ne peut marquer
// quelqu'un que si c'est déjà démontrable. La grille est fixe (générée une fois, voir PUZZLE plus bas).
(function () {
  const W = 4, H = 5, N = W * H, ALL = (1 << N) - 1;
  const COLS = 'ABCD';
  const pc = x => { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0F0F0F0F) * 0x01010101) >>> 24; };
  const bit = i => 1 << i;
  const at = (r, c) => r * W + c;
  const ROW = [], COL = [], NB = [], DIR = { above: [], below: [], left: [], right: [] };
  for (let r = 0; r < H; r++) { let m = 0; for (let c = 0; c < W; c++) m |= bit(at(r, c)); ROW.push(m); }
  for (let c = 0; c < W; c++) { let m = 0; for (let r = 0; r < H; r++) m |= bit(at(r, c)); COL.push(m); }
  for (let i = 0; i < N; i++) {
    const r = Math.floor(i / W), c = i % W; let m = 0;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue; const rr = r + dr, cc = c + dc;
      if (rr >= 0 && rr < H && cc >= 0 && cc < W) m |= bit(at(rr, cc));
    }
    NB.push(m);
    let a = 0, b = 0, l = 0, rt = 0;
    for (let k = 0; k < r; k++) a |= bit(at(k, c));
    for (let k = r + 1; k < H; k++) b |= bit(at(k, c));
    for (let k = 0; k < c; k++) l |= bit(at(r, k));
    for (let k = c + 1; k < W; k++) rt |= bit(at(r, k));
    DIR.above.push(a); DIR.below.push(b); DIR.left.push(l); DIR.right.push(rt);
  }
  const CORNERS = bit(at(0, 0)) | bit(at(0, W - 1)) | bit(at(H - 1, 0)) | bit(at(H - 1, W - 1));
  let EDGES = 0; for (let i = 0; i < N; i++) { const r = Math.floor(i / W), c = i % W; if (!r || !c || r === H - 1 || c === W - 1) EDGES |= bit(i); }
  const REG = name => name === 'corners' ? CORNERS : name === 'edges' ? EDGES : name[0] === 'r' ? ROW[+name.slice(1) - 1] : COL[COLS.indexOf(name.slice(1))];
  // Nombre de criminels (v = 'c') ou d'innocents (v = 'i') dans une zone
  const cnt = (m, R, v) => v === 'c' ? pc(m & R) : pc(R) - pc(m & R);
  // Les marqués v d'une rangée ou colonne sont-ils tous côte à côte (en un seul bloc) ?
  const contiguous = (m, name, v) => {
    const cells = [];
    if (name[0] === 'r') { const r = +name.slice(1) - 1; for (let c = 0; c < W; c++) cells.push(at(r, c)); }
    else { const c = COLS.indexOf(name.slice(1)); for (let r = 0; r < H; r++) cells.push(at(r, c)); }
    const on = cells.map(i => ((m >>> i) & 1) === (v === 'c' ? 1 : 0));
    const first = on.indexOf(true), last = on.lastIndexOf(true);
    if (first < 0) return true;
    for (let k = first; k <= last; k++) if (!on[k]) return false;
    return true;
  };

  function test(cl) {
    switch (cl.t) {
      case 'nb': return m => cnt(m, NB[cl.p], cl.v) === cl.k;
      case 'reg': { const R = REG(cl.reg); return m => cnt(m, R, cl.v) === cl.k; }
      case 'dir': { const R = DIR[cl.d][cl.p]; return m => cnt(m, R, cl.v) === cl.k; }
      case 'is': return m => ((m >>> cl.p) & 1) === (cl.v === 'c' ? 1 : 0);
      case 'one': return m => (((m >>> cl.p) ^ (m >>> cl.q)) & 1) === 1;
      case 'both': { const want = cl.v === 'c' ? 1 : 0; return m => ((m >>> cl.p) & 1) === want && ((m >>> cl.q) & 1) === want; }
      case 'more': { const A = REG(cl.a), B = REG(cl.b); return m => cnt(m, A, cl.v) > cnt(m, B, cl.v); }
      case 'odd': { const R = REG(cl.reg); return m => (cnt(m, R, cl.v) & 1) === (cl.odd ? 1 : 0); }
      case 'conn': { const R = REG(cl.reg); return m => cnt(m, R, cl.v) >= 2 && contiguous(m, cl.reg, cl.v); }
      case 'common': { const R = NB[cl.p] & NB[cl.q]; return m => cnt(m, R, cl.v) === cl.k; }
    }
    return () => true;
  }

  // Texte d'un indice, dit par l'élève `who` (« je » quand il parle de lui)
  function text(cl, who, names) {
    const nm = p => (p === who ? 'moi' : names[p]);
    const subj = p => (p === who ? 'J’ai' : `${names[p]} a`);
    const word = (v, k) => (v === 'c' ? (k > 1 ? 'criminels' : 'criminel') : (k > 1 ? 'innocents' : 'innocent'));
    const regName = r => r === 'corners' ? 'dans les coins' : r === 'edges' ? 'sur les bords' : r[0] === 'r' ? `dans la rangée ${r.slice(1)}` : `dans la colonne ${r.slice(1)}`;
    const D = { above: 'au-dessus de', below: 'en dessous de', left: 'à gauche de', right: 'à droite de' };
    const num = k => (k === 0 ? 'aucun' : `exactement ${k}`);
    switch (cl.t) {
      case 'nb': return cl.k === 0 ? `${subj(cl.p)} aucun voisin ${word(cl.v, 1)}.` : `${subj(cl.p)} exactement ${cl.k} voisin${cl.k > 1 ? 's' : ''} ${word(cl.v, cl.k)}.`;
      case 'reg': return cl.k === 0 ? `Il n’y a aucun ${word(cl.v, 1)} ${regName(cl.reg)}.` : `Il y a exactement ${cl.k} ${word(cl.v, cl.k)} ${regName(cl.reg)}.`;
      case 'dir': return cl.k === 0 ? `Il n’y a aucun ${word(cl.v, 1)} ${D[cl.d]} ${nm(cl.p)}.` : `Il y a ${num(cl.k)} ${word(cl.v, cl.k)} ${D[cl.d]} ${nm(cl.p)}.`;
      case 'is': return `${names[cl.p]} est ${cl.v === 'c' ? 'criminel(le)' : 'innocent(e)'}.`;
      case 'one': return `Un seul de ${names[cl.p]} et ${names[cl.q]} est criminel(le).`;
      case 'both': return `${names[cl.p]} et ${names[cl.q]} sont tous les deux ${cl.v === 'c' ? 'criminels' : 'innocents'}.`;
      case 'more': return `Il y a plus de ${word(cl.v, 2)} ${regName(cl.a)} que ${regName(cl.b)}.`;
      case 'odd': return `Il y a un nombre ${cl.odd ? 'impair' : 'pair'} de ${word(cl.v, 2)} ${regName(cl.reg)}.`;
      case 'conn': return `Tous les ${word(cl.v, 2)} ${regName(cl.reg)} sont côte à côte.`;
      case 'common': {
        const me = cl.p === who || cl.q === who, other = names[cl.p === who ? cl.q : cl.p];
        const pair = me ? `${other} et moi` : `${names[cl.p]} et ${names[cl.q]}`;
        return cl.k === 0 ? `${pair} n’${me ? 'avons' : 'ont'} aucun voisin ${word(cl.v, 1)} en commun.`
          : `${pair} ${me ? 'avons' : 'ont'} exactement ${cl.k} voisin${cl.k > 1 ? 's' : ''} ${word(cl.v, cl.k)} en commun.`;
      }
    }
    return '';
  }

  // Toutes les grilles possibles qui respectent les indices connus (2^20 au départ, filtrées à chaque indice)
  function Solver() {
    let set = null;
    const self = {
      reset() { set = new Int32Array(ALL + 1); for (let i = 0; i <= ALL; i++) set[i] = i; return self; },
      add(fn) { let n = 0; for (let i = 0; i < set.length; i++) { const m = set[i]; if (fn(m)) set[n++] = m; } set = set.subarray(0, n); return self; },
      fix(p, crim) { const b = bit(p), want = crim ? b : 0; return self.add(m => (m & b) === want); },
      // Cases démontrables : même valeur dans toutes les grilles restantes
      known() { let and = ALL, or = 0; for (let i = 0; i < set.length; i++) { and &= set[i]; or |= set[i]; } return { crim: and, inno: ~or & ALL }; },
      size: () => set.length,
      first: () => set[0],
    };
    return self.reset();
  }

  const core = { W, H, N, ALL, COLS, pc, bit, NB, DIR, REG, cnt, contiguous, test, text, Solver };
  if (typeof module !== 'undefined' && module.exports) { module.exports = core; return; }

  // ---------- La grille du jour (générée une fois) ----------
  const PUZZLE = window.SPEED_CLUES_PUZZLE;

  function render(root, cfg, submit, memo, ctx) {
    const P = PUZZLE;
    const names = P.people.map(x => x[0]);
    const box = h('div', { class: 'cs' }); root.append(box);
    const msg = h('p', { class: 'cs-msg' });
    const saved = (memo && memo.get && memo.get()) || {};
    const lab = saved.lab || Array(N).fill(null);        // 'c' | 'i' | null
    let mistakes = saved.mistakes || 0, refused = saved.refused || 0;
    lab[P.start] = P.startV;
    const solver = Solver();
    const reveal = p => solver.add(test(P.clues[p]));
    for (let p = 0; p < N; p++) if (lab[p]) { solver.fix(p, lab[p] === 'c'); reveal(p); }
    let sel = null, done = false;
    const save = () => memo && memo.set && memo.set({ lab, mistakes, refused });

    const choose = v => {
      if (sel == null || lab[sel]) return;
      const k = solver.known();
      const isC = (k.crim >>> sel) & 1, isI = (k.inno >>> sel) & 1;
      if (!isC && !isI) { refused++; msg.textContent = `Pas encore démontrable : tu ne peux pas savoir si ${names[sel]} est innocent(e) ou criminel(le). (+${P.refusedS} s)`; msg.className = 'cs-msg ko'; save(); return draw(); }
      if ((v === 'c' && !isC) || (v === 'i' && !isI)) { mistakes++; msg.textContent = `Erreur : ce n’est pas ce que disent les indices. (+${P.mistakeS} s)`; msg.className = 'cs-msg ko'; save(); return draw(); }
      lab[sel] = v; solver.fix(sel, v === 'c'); reveal(sel);
      msg.textContent = ''; msg.className = 'cs-msg';
      sel = null; save();
      if (lab.every(Boolean) && !done) { done = true; draw(); submit({ lab: lab.join(''), mistakes, refused }); return; }
      draw();
    };

    const draw = () => {
      const left = lab.filter(x => !x).length;
      const grid = h('div', { class: 'cs-grid' },
        h('div', {}), ...[...COLS].map(c => h('div', { class: 'cs-ax' }, c)),
        ...Array.from({ length: H }, (_, r) => [h('div', { class: 'cs-ax' }, String(r + 1)),
          ...Array.from({ length: W }, (_, c) => {
            const i = at(r, c), v = lab[i];
            return h('button', { class: 'cs-cell' + (v === 'c' ? ' crim' : v === 'i' ? ' inno' : '') + (sel === i ? ' sel' : ''), disabled: done,
              onclick: () => { sel = sel === i ? null : i; msg.textContent = ''; draw(); } },
              h('div', { class: 'cs-name' }, names[i]), h('div', { class: 'cs-job' }, P.people[i][1]),
              v ? h('div', { class: 'cs-clue' }, text(P.clues[i], i, names)) : h('div', { class: 'cs-q' }, '?'));
          })]).flat());
      const bar = sel != null && !lab[sel] ? h('div', { class: 'cs-bar' },
        h('span', {}, names[sel] + ' est…'),
        h('button', { class: 'cs-b inno', onclick: () => choose('i') }, 'Innocent(e)'),
        h('button', { class: 'cs-b crim', onclick: () => choose('c') }, 'Criminel(le)'))
        : h('div', { class: 'cs-bar muted small' }, done ? 'Grille terminée !' : `Clique sur un élève pour le marquer. Reste ${left}.`);
      box.replaceChildren(grid, bar, msg,
        (mistakes || refused) ? h('p', { class: 'muted small', style: 'text-align:center' }, [mistakes ? `${mistakes} erreur${mistakes > 1 ? 's' : ''}` : '', refused ? `${refused} essai${refused > 1 ? 's' : ''} refusé${refused > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ')) : null);
    };
    draw();
  }

  const penaltyMs = (c, a) => a ? ((a.mistakes || 0) * PUZZLE.mistakeS + (a.refused || 0) * PUZZLE.refusedS) * 1000 : 0;
  const solved = a => {
    if (!a || typeof a.lab !== 'string' || a.lab.length !== N) return false;
    let m = 0; for (let i = 0; i < N; i++) { if (a.lab[i] === 'c') m |= bit(i); else if (a.lab[i] !== 'i') return false; }
    return PUZZLE.clues.every(cl => test(cl)(m));
  };
  window.SPEED_TYPES.clues = {
    label: 'Le Juge (20 élèves, innocents ou criminels, à la Clues by Sam)',
    short: 'Clues by Sam',
    intro: 'Vingt élèves : chacun est innocent ou criminel. Chaque élève que tu identifies te donne un indice, et tous disent la vérité. Interdit de deviner : on ne peut marquer quelqu’un que si les indices le démontrent déjà. Chaque erreur ajoute 1 minute, chaque essai refusé 10 secondes.',
    fields: [],
    publicConfig: () => ({}),
    score(c, a) {
      const ok = solved(a);
      const extra = [a && a.mistakes ? `${a.mistakes} erreur${a.mistakes > 1 ? 's' : ''}` : '', a && a.refused ? `${a.refused} refusé${a.refused > 1 ? 's' : ''}` : ''].filter(Boolean).join(', ');
      return { score: ok ? 1 : 0, detail: ok ? `Grille résolue${extra ? ` (${extra}, pénalité comprise)` : ' sans faute'}` : 'Pas terminée' };
    },
    penaltyMs,
    formatAnswer: (c, a) => (a ? `${a.mistakes || 0} erreur(s), ${a.refused || 0} refusé(s)` : '—'),
    render,
  };
})();
