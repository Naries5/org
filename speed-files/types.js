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
  // « Recherche A ; volume A ; Recherche B ; volume B » -> { a, va, b, vb }
  const parsePairs = lines => (lines || []).map(line => {
    const [a, va, b, vb] = String(line).split(';').map(x => x.trim());
    return { a, va: vol(va), b, vb: vol(vb), raw: line };
  });
  const fmtVol = n => n >= 1e6 ? (n / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' M' : n >= 1e3 ? Math.round(n / 1e3).toLocaleString('fr-FR') + ' k' : String(n);

  window.SPEED_TYPES = {
    // Deux recherches Google : laquelle a été la plus recherchée ?
    plus_recherche: {
      label: 'Lequel est le plus recherché ? (Google)',
      fields: [
        { key: 'question', label: 'Question affichée aux joueurs', kind: 'text', value: 'Lequel a été le plus recherché sur Google en 2026 ?' },
        { key: 'pairs', label: 'Paires, une par ligne : Recherche A ; volume A ; Recherche B ; volume B   (ex. : Pokémon ; 1.2M ; Minecraft ; 900k)', kind: 'lines' },
        { key: 'mode', label: 'Fin de partie', kind: 'select', options: [['all', 'Toutes les paires : score = nombre de bonnes réponses'], ['streak', 'Score = série de bonnes réponses jusqu’à la première erreur']] },
        { key: 'reveal', label: 'Montrer les volumes et la bonne réponse après chaque choix (attention : les réponses sont alors lisibles en fouillant la page)', kind: 'check' },
      ],
      validate(c) {
        if (!c.question) return 'La question est obligatoire.';
        const pairs = parsePairs(c.pairs);
        if (!pairs.length) return 'Ajoute au moins une paire.';
        const bad = pairs.findIndex(p => !p.a || !p.b || !(p.va >= 0) || !(p.vb >= 0));
        if (bad >= 0) return `Ligne ${bad + 1} incorrecte : « ${pairs[bad].raw} ». Format : Recherche A ; volume A ; Recherche B ; volume B`;
        const tie = pairs.findIndex(p => p.va === p.vb);
        if (tie >= 0) return `Ligne ${tie + 1} : les deux volumes sont égaux, il faut un gagnant.`;
      },
      publicConfig: c => ({
        question: c.question, mode: c.mode, reveal: !!c.reveal,
        pairs: parsePairs(c.pairs).map(p => c.reveal ? { a: p.a, b: p.b, va: p.va, vb: p.vb } : { a: p.a, b: p.b }),
      }),
      score(c, answer) {
        const pairs = parsePairs(c.pairs);
        const picks = Array.isArray(answer) ? answer : [];
        let good = 0, streak = 0, broken = false;
        pairs.forEach((p, i) => {
          const ok = picks[i] === (p.va > p.vb ? 'a' : 'b');
          if (ok) good++;
          if (ok && !broken) streak++; else broken = true;
        });
        const score = c.mode === 'streak' ? streak : good;
        return { score, detail: c.mode === 'streak' ? `série de ${streak} / ${pairs.length}` : `${good} / ${pairs.length}` };
      },
      formatAnswer(c, answer) {
        const pairs = parsePairs(c.pairs);
        return (Array.isArray(answer) ? answer : []).map((x, i) => {
          const p = pairs[i]; if (!p) return '';
          return (x === (p.va > p.vb ? 'a' : 'b') ? '✓ ' : '✗ ') + (x === 'a' ? p.a : p.b);
        }).join(' · ');
      },
      render(root, config, submit) {
        const pairs = config.pairs || [];
        const picks = [];
        let i = 0, busy = false;
        const box = h('div', { class: 'duel' });
        root.append(box);
        const finish = () => {
          box.replaceChildren(h('p', { class: 'duel-q' }, 'Envoi de tes réponses…'));
          submit(picks).catch(() => box.replaceChildren(h('p', { class: 'duel-q' }, 'L’envoi a échoué.'),
            h('div', { class: 'actions', style: 'justify-content:center' }, h('button', { class: 'primary', onclick: finish }, 'Réessayer'))));
        };
        const show = () => {
          const p = pairs[i];
          const choice = side => {
            if (busy) return;
            busy = true;
            picks.push(side);
            const next = () => { busy = false; i++; i >= pairs.length ? finish() : show(); };
            if (!config.reveal) return next();
            const win = p.va > p.vb ? 'a' : 'b';
            btnA.append(h('span', { class: 'duel-vol' }, fmtVol(p.va) + ' recherches'));
            btnB.append(h('span', { class: 'duel-vol' }, fmtVol(p.vb) + ' recherches'));
            (win === 'a' ? btnA : btnB).classList.add('win');
            (side === 'a' ? btnA : btnB).classList.add(side === win ? 'good' : 'bad');
            // En mode série, la partie s'arrête à la première erreur.
            setTimeout(side !== win && config.mode === 'streak' ? finish : next, 1600);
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
