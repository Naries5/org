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

  window.SPEED_TYPES = {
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
