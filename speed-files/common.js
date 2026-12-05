// Outils partagés entre la page joueur et la page admin des speeds.
const $ = (sel, root = document) => root.querySelector(sel);

// Crée un élément. Le texte passe toujours par textContent (jamais de HTML injecté).
function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

// Client Supabase d'ORG-Central. Côté joueur, aucune session (persist: false).
function speedClient(persist) {
  const C = window.ORG_CENTRAL_CONFIG;
  // Toute requête abandonne au bout de 10 s.
  const tfetch = (u, o = {}) => {
    if (o.signal) return fetch(u, o);
    const c = new AbortController(), t = setTimeout(() => c.abort(), 10000);
    return fetch(u, { ...o, signal: c.signal }).finally(() => clearTimeout(t));
  };
  return supabase.createClient(C.supabaseUrl, C.supabaseAnonKey, {
    global: { fetch: tfetch },
    auth: persist
      ? { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce', storageKey: 'org-central-auth' }
      : { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

// Renvoie data, ou lève une erreur lisible.
async function must(promise) {
  const { data, error } = await promise;
  if (error) throw new Error(error.message || 'Erreur de connexion à la base');
  return data;
}

const store = {
  get(area, k) { try { return window[area].getItem(k); } catch { return null; } },
  set(area, k, v) { try { window[area].setItem(k, v); } catch {} },
  del(area, k) { try { window[area].removeItem(k); } catch {} },
};

function formatTime(ms) {
  if (ms == null) return '—';
  const s = ms / 1000;
  const m = Math.floor(s / 60);
  const r = (s % 60).toFixed(1);
  return m ? `${m} min ${r.padStart(4, '0')} s` : `${r} s`;
}

function initials(name) {
  return String(name || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
}

// Photos : chargées une fois puis gardées en mémoire (clé + version).
const photoCache = new Map();
let photoLoader = null; // (idJoueur) => Promise<dataURL|null>, défini par chaque page
let charLoader = null;  // (nomPersonnage) => Promise<dataURL|null>

function lazyImage(box, key, load) {
  if (!photoCache.has(key)) photoCache.set(key, load().catch(() => { photoCache.delete(key); return null; }));
  photoCache.get(key).then(src => { if (src) box.replaceChildren(framedImg(src)); });
}

// Cadrage d'une image en lien (AniList) : stocké dans l'adresse, ex. …png#x=50&y=15&z=1.4
// x, y : point gardé au centre du cadrage (en %) ; z : zoom.
function parseFrame(src) {
  const m = /#x=([\d.]+)&y=([\d.]+)&z=([\d.]+)$/.exec(String(src || ''));
  return m ? { x: +m[1], y: +m[2], z: +m[3] } : null;
}
function withFrame(src, f) {
  return String(src).replace(/#.*$/, '') + `#x=${f.x.toFixed(1)}&y=${f.y.toFixed(1)}&z=${f.z.toFixed(2)}`;
}
function applyFrame(img, f) {
  if (!f) return img;
  img.style.objectPosition = `${f.x}% ${f.y}%`;
  img.style.transformOrigin = `${f.x}% ${f.y}%`;
  img.style.transform = `scale(${f.z})`;
  return img;
}
function framedImg(src) {
  return applyFrame(h('img', { src, alt: '' }), parseFrame(src));
}

// Photo de profil du joueur (faite par l'organisateur) ; grisée et barrée si éliminé.
function portrait(p, cls = '') {
  const box = h('div', { class: `portrait ${cls} ${p.status === 'eliminated' ? 'out' : ''}` }, h('span', {}, initials(p.character || p.name)));
  if (p.photo_v > 0 && photoLoader) lazyImage(box, 'p:' + p.id + ':' + p.photo_v, () => photoLoader(p.id));
  return box;
}

// Image du personnage incarné.
function charPortrait(name, v, cls = '', out = false) {
  const box = h('div', { class: `portrait char ${cls} ${out ? 'out' : ''}`, title: name || '' }, h('span', {}, initials(name)));
  if (name && v > 0 && charLoader) lazyImage(box, 'c:' + name + ':' + v, () => charLoader(name));
  return box;
}

// Recadre l'image en carré et la réduit avant envoi.
// align 'top' : garde le haut de l'image (visages des personnages).
function resizeImage(file, size = 400, align = 'center') {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const s = Math.min(img.width, img.height);
      c.getContext('2d').drawImage(img, (img.width - s) / 2, align === 'top' ? 0 : (img.height - s) / 2, s, s, 0, 0, size, size);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Image illisible')); };
    img.src = url;
  });
}

// Couleur d'une équipe (toujours la même pour un même nom dans une speed).
const TEAM_COLORS = ['#d1006b', '#2f6fd1', '#d98a00', '#2a9d5c', '#7b4bd1', '#00939c'];
function teamColor(team, all) {
  const list = [...new Set(all.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  const i = Math.max(0, list.indexOf(team));
  return TEAM_COLORS[i % TEAM_COLORS.length];
}
function teamBadge(team, all) {
  if (!team) return null;
  return h('span', { class: 'badge team', style: `--team:${teamColor(team, all)}` }, team);
}

// Phases du déroulé, dans l'ordre d'un tour.
const PHASES = {
  pregame: { label: 'Avant le début' },
  cast: { label: 'Cast reveal' },
  shuffle: { label: 'Mélange des équipes' },
  trial: { label: 'Épreuve' },
  immunity: { label: 'Annonce des immunisés' },
  talk: { label: 'Temps de parole' },
  vote: { label: 'Conseil : vote' },
  reveal: { label: 'Dépouillement' },
  result: { label: 'Résultat' },
  ftc: { label: 'FTC' },
};
const PHASE_ORDER = Object.keys(PHASES);
window.PHASES = PHASES;

// Temps restant en mm:ss (ou h:mm:ss).
function formatLeft(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const hh = Math.floor(s / 3600), mm = Math.floor(s / 60) % 60, ss = s % 60;
  const p = n => String(n).padStart(2, '0');
  return hh ? `${hh}:${p(mm)}:${p(ss)}` : `${p(mm)}:${p(ss)}`;
}

// Programme par défaut (déroulé de la saison Danganronpa), modifiable dans l'admin.
const DEFAULT_TOURS = [
  { n: 1, block: 'V1', label: 'F16 - F15', theme: 'Le Chercheur Ultime', trial: 'Deviner ce qui est le MOINS recherché sur Google entre deux recherches.' },
  { n: 2, block: 'V1', label: 'F14 - F13', theme: 'Le Juge Ultime', trial: 'Clues by Sam : 20 élèves innocents ou criminels, une grille fixe, interdit de deviner.' },
  { n: 3, block: 'V2', label: 'F12 - F11', theme: '', trial: '' },
  { n: 4, block: 'V2', label: 'F10', theme: 'Le Stratège Ultime', trial: 'Tribu contre tribu : 5 postes, 5 indices, un coffre.' },
  { n: 5, block: 'Merge', label: 'F9', theme: 'Le ??? Ultime', trial: 'Pédantix, page « Peine de mort ».' },
  { n: 6, block: 'Merge', label: 'F8', theme: 'L’Encyclopédiste Ultime', trial: 'Boggle.' },
  { n: 7, block: 'Merge', label: 'F7', theme: 'Le Détective Ultime', trial: 'Cluedo : chaque joueur reçoit un perso, une arme et un lieu ; ceux qui ont 3/3 au bout de 10 minutes sont immunisés.' },
  { n: 8, block: 'Merge', label: 'F6', theme: 'Le maître du temps Ultime', trial: 'Chronomètre caché à tour de rôle : ne pas dépasser 10 secondes.' },
  { n: 9, block: 'Merge', label: 'F5', theme: '', trial: '' },
  { n: 10, block: 'Merge', label: 'F4', theme: '', trial: '' },
  { n: 11, block: 'Merge', label: 'F3', theme: 'Le Mastermind', trial: 'Mastermind avec des tentatives déjà faites ; le gagnant choisit avec qui il va en finale.' },
  { n: 12, block: 'FTC', label: 'F2 - F1', theme: 'FTC', trial: 'FTC sur Discord' },
];
// Anciens thèmes provisoires (remplacés automatiquement par ceux de DEFAULT_TOURS)
const OLD_THEMES = ['Le plus surprenant meurt', 'Un tueur en série s’est caché dans le groupe', 'Double Meurtre', 'Meurtre du Mastodonte', 'Le procès de classe', 'Le Mobile de Monokuma', 'La Salle Condamnée', 'Ultime ???', 'Un étudiant caché', 'La vérité sur l’Académie'];

// Étapes d'un tour : cast reveal et mélange au tour 1 ; mélange (swap) au premier tour d'un nouveau bloc d'équipes.
function tourSteps(tours, n) {
  if (!n) return ['pregame'];
  const t = tours.find(x => x.n === n), prev = tours.find(x => x.n === n - 1);
  if (t && t.block === 'FTC') return ['ftc'];
  const first = [];
  if (n === 1) first.push('cast', 'shuffle');
  else if (t && prev && prev.block !== t.block && t.block !== 'Merge') first.push('shuffle');
  return [...first, 'trial', 'immunity', 'talk', 'vote', 'reveal', 'result'];
}

// Heure envoyée par la base (« 2026-12-04T11:38:12.123456+00:00 ») -> millisecondes.
// Coupe les microsecondes : certains navigateurs (Safari) refusent plus de 3 décimales.
function ts(iso) {
  if (!iso) return NaN;
  return Date.parse(String(iso).replace(/(\.\d{3})\d+/, '$1').replace(' ', 'T'));
}

// Mise à jour du site : les pages ouvertes se rechargent d'elles-mêmes quand une nouvelle version est en ligne.
// (sauf pendant qu'un joueur écrit son bulletin ; côté admin, un bouton « Recharger » apparaît)
const SPEED_VERSION = '51';
setInterval(async () => {
  try {
    const v = (await (await fetch('/speed-files/version.txt?t=' + Date.now(), { cache: 'no-store' })).text()).trim();
    if (!v || v === SPEED_VERSION) return;
    if (document.body.classList.contains('admin')) {
      // Admin : pas de rechargement forcé (un formulaire peut être en cours), juste un bandeau
      if (!document.getElementById('new-version')) document.body.append(h('button', { id: 'new-version', class: 'accent', onclick: () => location.reload() }, 'Nouvelle version du site — Recharger'));
      return;
    }
    if (document.querySelector('canvas')) return;
    location.reload();
  } catch {}
}, 60000);
