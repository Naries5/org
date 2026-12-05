// Épreuve « Le maître du temps » : un chrono caché, à tour de rôle. Ne pas lui faire dépasser 10 secondes.
// La partie est tenue par le serveur (update-58) ; ce fichier dessine l'écran du joueur.
(function () {
  const sec = ms => (ms / 1000).toFixed(1).replace('.', ',') + ' s';
  const tsOf = iso => (iso ? Date.parse(String(iso).replace(/(\.\d{3})\d+/, '$1').replace(' ', 'T')) : NaN);

  function render(root, cfg, submit, memo, ctx) {
    const test = !!(ctx && ctx.test);
    const box = h('div', { class: 'ch' }); root.append(box);
    const err = h('p', { class: 'error' });
    let s = null, busy = false, seen = false, alive = true;

    // Mode test (admin) : seul, pour sentir le temps ; on te montre le chrono après chaque arrêt
    const sim = { total: 0, start: null, log: [] };
    const testView = () => {
      const running = sim.start != null;
      box.replaceChildren(h('div', { class: 'ch-turn' }, running ? 'Le chrono tourne… arrête-le avant 10 secondes au total.' : 'À toi : lance le chrono.'),
        h('button', { class: 'ch-big' + (running ? ' stop' : ''), onclick: testPress }, running ? '⏹ Arrêter' : '▶ Lancer'),
        h('p', { class: 'muted small', style: 'text-align:center' }, 'Mode test : le temps s’affiche ici pour t’aider à régler ; les joueurs ne le voient jamais.'),
        h('div', { class: 'ch-log' }, sim.log.map(l => h('div', {}, l))));
    };
    const testPress = () => {
      if (sim.start == null) { sim.start = Date.now(); return testView(); }
      const add = Date.now() - sim.start; sim.start = null; sim.total += add;
      if (sim.total > 10000) { sim.log.unshift(`💥 +${sec(add)} → ${sec(sim.total)} : dépassé ! On repart à 0.`); sim.total = 0; }
      else sim.log.unshift(`+${sec(add)} → total ${sec(sim.total)}`);
      testView();
    };
    if (test) { testView(); document.addEventListener('keydown', e => { if (e.code === 'Space' && box.isConnected) { e.preventDefault(); testPress(); } }); return; }

    const press = async () => {
      if (busy || !s || s.turn !== s.me) return;
      busy = true;
      try { await ctx.rpc('speed_ch_go', {}); await poll(); }
      catch (e) { err.textContent = e.message; }
      busy = false;
    };
    document.addEventListener('keydown', e => { if (e.code === 'Space' && box.isConnected && s && s.turn === s.me) { e.preventDefault(); press(); } });

    const lastText = l => !l ? '' : l.type === 'stop' ? `${l.name} a arrêté le chrono.`
      : l.type === 'bust' ? `💥 ${l.name} a dépassé 10 secondes (${sec(l.ms)}) et quitte l’épreuve. Le chrono repart à 0.`
      : l.type === 'skip' ? `${l.name} a passé son tour.` : l.type === 'out' ? `${l.name} a été retiré(e) de l’épreuve par l’organisateur.` : '';
    const view = () => {
      if (s.phase === 'lobby') return box.replaceChildren(h('div', { class: 'ch-turn' }, 'En attente : l’organisateur va lancer la partie.'), err);
      const meOut = s.out.some(o => o.id === s.me);
      if (s.phase === 'done') return box.replaceChildren(...[
        h('div', { class: 'st-end' }, h('div', { class: 'st-big' }, s.winner && s.winner.id === s.me ? '🏆 Tu gagnes l’épreuve !' : `🏆 ${s.winner ? s.winner.name : '?'} gagne l’épreuve`),
          h('p', { class: 'muted' }, lastText(s.last))), outList()].filter(Boolean));
      const cur = s.order.find(o => o.id === s.turn) || {};
      const mine = s.turn === s.me;
      box.replaceChildren(...[
        h('div', { class: 'ch-round' }, `Manche ${s.round}`),
        h('div', { class: 'ch-order' }, s.order.map(o => h('span', { class: 'ch-p' + (o.id === s.turn ? ' cur' : '') + (o.id === s.me ? ' me' : '') }, o.name))),
        s.last ? h('p', { class: 'ch-last' + (s.last.type === 'bust' ? ' bust' : '') }, lastText(s.last)) : null,
        meOut ? h('div', { class: 'ch-turn' }, 'Tu es éliminé(e) de l’épreuve. Tu peux suivre la suite.')
          : mine ? [h('div', { class: 'ch-turn' }, s.phase === 'running' ? 'Le chrono tourne…' : 'C’est ton tour !'),
              h('button', { class: 'ch-big' + (s.phase === 'running' ? ' stop' : ''), disabled: busy, onclick: press }, s.phase === 'running' ? '⏹ Arrêter le chrono' : '▶ Lancer le chrono'),
              h('p', { class: 'muted small', style: 'text-align:center' }, 'Tu peux aussi appuyer sur la barre d’espace.')]
          : h('div', { class: 'ch-turn' }, s.phase === 'running' ? `Le chrono de ${cur.name} tourne…` : `Au tour de ${cur.name || '…'}`),
        err, outList()].flat().filter(Boolean));
    };
    const outList = () => s.out.length ? h('div', { class: 'ch-out' }, h('div', { class: 'stage-label' }, 'Éliminés de l’épreuve'),
      s.out.map(o => h('div', {}, `${o.name}${o.ms ? ' · ' + sec(o.ms) : ''}`))) : '';
    let sig = '';
    const poll = async () => {
      try {
        s = await ctx.rpc('speed_ch_state', {});
        s.order = s.order || []; s.out = s.out || [];
        const k = JSON.stringify([s.phase, s.round, s.turn, s.order.length, s.out.length, s.last && s.last.at, busy]);
        if (k !== sig) { sig = k; view(); }
      } catch (e) { err.textContent = e.message; }
    };
    const loop = async () => {
      while (alive) {
        if (box.isConnected) seen = true; else if (seen) { alive = false; break; }
        await poll();
        await new Promise(r => setTimeout(r, 700));
      }
    };
    box.append(h('p', { class: 'muted' }, 'Chargement…'), err);
    loop();
  }

  window.SPEED_TYPES.chrono = {
    label: 'Le maître du temps (chrono caché à tour de rôle, ne pas dépasser 10 s)',
    short: 'Chrono caché',
    live: true,
    intro: 'Un chrono que personne ne voit : à ton tour, lance-le puis arrête-le. Le suivant repart du temps atteint. Celui qui fait passer le chrono au-delà de 10 secondes est éliminé de l’épreuve, et le chrono repart à 0. Le dernier en jeu gagne.',
    fields: [],
    publicConfig: () => ({}),
    score: () => ({ score: 0, detail: '' }),
    render,
  };
})();
