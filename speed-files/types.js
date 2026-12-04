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
  window.SPEED_COMMON_FIELDS = [
    { key: 'rules', label: 'Règles affichées avant de commencer (facultatif)', kind: 'textarea' },
    { key: 'video', label: 'Vidéo d’explication : lien YouTube ou fichier .mp4 (facultatif, ajoutable plus tard)', kind: 'text' },
  ];

  window.SPEED_TYPES = {
    // Deux recherches Google : laquelle a été la plus recherchée ?
    plus_recherche: {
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
    // Type de test, pour vérifier que tout fonctionne. Les vraies épreuves viendront s'ajouter ici.
    question: {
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
