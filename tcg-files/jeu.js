// ORG-Central TCG — v2. Le navigateur affiche ; le serveur (fonctions tcg2_*, update-34) décide de tout.
"use strict";
(() => {
const SB = window.TCG_SB, UID = window.TCG_UID;
const $ = s => document.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const STO = "https://czfgpgvkpxhmxyepvgzs.supabase.co/storage/v1/object/public/images/";
const LAD = ["C", "PC", "R", "E", "L", "M", "S"], RI = r => LAD.indexOf(r);
const RAR = { C: "Commune", PC: "Peu commune", R: "Rare", E: "Épique", L: "Légendaire", M: "Mythique", S: "Secrète" };
const RECYCLE = { C: 2, PC: 5, R: 15, E: 60, L: 250, M: 1000, S: 1500 };
const TYPES = { J: "Joueur", O: "ORG", R: "Saison", P: "Parcours", X: "Spéciale" };
const PACKS = {
  free: { n: "Booster", s: "5 cartes du wiki", top: "ORG-CENTRAL" },
  gold: { n: "Booster doré", s: "Une épique ou mieux", top: "DORÉ" },
  sceau: { n: "Sceau mythique", s: "Une mythique garantie", top: "SCEAU" },
  mini: { n: "Mini-booster", s: "3 cartes, dont une rare ou mieux", top: "MINI", p: 100 },
  prestige: { n: "Prestige", s: "5 cartes, dont deux épiques ou mieux", top: "PRESTIGE", p: 575 }
};
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const nf = n => Number(n || 0).toLocaleString("fr-FR");
const plural = (n, w, ws) => `${nf(n)} ${n > 1 ? (ws || w + "s") : w}`;
const hue = t => { let h = 0; for (const c of String(t)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const ini = t => String(t || "?").replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase() || "?";
const placeTxt = p => p === 1 ? "1er" : p + "e";
const src = v => { if (!v) return ""; v = String(v); if (v.startsWith("/api/st?p=")) return STO + v.slice(10); return v; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const coinHTML = n => `<span class="coin"><i class="ic ic-shell"></i>${nf(n)}</span>`;
const SPX = {}; (window.TCG_SPECIAL || []).forEach(x => SPX[x.id] = x);

let CARDS = [], BY = {}, OWN = {}, ST = null, OFF = 0, CFG = {}, BUSY = false, HOLD = false, TQ = [];
let GROUPS = null;

/* ---------- Serveur ---------- */
async function rpc(fn, args) {
  let r; try { r = await SB.rpc(fn, args || {}); } catch (e) { throw new Error("Connexion perdue. Réessaie dans un instant."); }
  if (r.error) {
    const m = String(r.error.message || "");
    if (/Could not find the function|does not exist/i.test(m)) throw new Error("Le nouveau TCG n'est pas encore installé sur la base (fichier update-34).");
    throw new Error(m || "Erreur inconnue");
  }
  return r.data;
}
function apply(res, quiet) { if (!res) return; if (res.state) setState(res.state); if (res.events && !quiet) events(res.events); }
async function act(fn, args, after) {
  try { const res = await rpc(fn, args); apply(res); if (after) await after(res); return res; }
  catch (e) { toast(e.message, "err"); return null; }
}
async function loadOwned() { OWN = await rpc("tcg2_owned_of", {}) || {}; GROUPS = null; }

/* ---------- Partie et en-tête ---------- */
function setState(s) {
  const old = ST; ST = s; OFF = Date.parse(s.now) - Date.now();
  $("#hud-name").textContent = s.name;
  $("#hud-av").innerHTML = s.avatar ? `<img src="${esc(src(s.avatar))}" alt="" onerror="this.remove()">` : esc(ini(s.name));
  if (old && old.coins !== s.coins) bump("#hud-coins");
  $("#hud-coins").textContent = nf(s.coins);
  if (!$("#tab-adm") && s.admin) $("#tabs").insertAdjacentHTML("beforeend", `<a href="#admin" data-tab="admin" id="tab-adm"><i class="ic ic-gear"></i><span>Admin</span></a>`);
  tick();
}
function bump(sel) { const el = $(sel)?.closest(".chip"); if (!el) return; el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); }
function stock() {
  if (!ST) return { n: 0, next: 0 };
  const now = Date.now() + OFF, at = Date.parse(ST.stock_at); let n = ST.stock;
  if (n >= ST.max) return { n, next: 0 };
  const k = Math.floor((now - at) / 600000); n = Math.min(ST.max, n + k);
  return { n, next: n >= ST.max ? 0 : 600000 - ((now - at) % 600000) };
}
const mmss = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
let lastStock = null;
function tick() {
  if (!ST) return;
  const s = stock();
  $("#hud-stock").textContent = s.n;
  $("#hud-next").textContent = s.next ? mmss(s.next) : "";
  if (lastStock !== null && s.n !== lastStock && page() === "camp") renderCamp(true);
  lastStock = s.n;
  const nx = $("#st-next"); if (nx) nx.textContent = s.n >= ST.max ? "Réserve pleine" : `Prochain booster dans ${mmss(s.next)}`;
  $$("[data-end]").forEach(el => { const t = +el.dataset.end - (Date.now() + OFF); el.textContent = t > 0 ? left(t) : "Terminée"; });
}
setInterval(tick, 1000);
function left(ms) { const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return d ? `${d} j ${h} h` : h ? `${h} h ${String(m).padStart(2, "0")}` : `${m}:${String(s % 60).padStart(2, "0")}`; }
function ago(t) { const s = (Date.now() + OFF - Date.parse(t)) / 1000; if (s < 60) return "à l'instant"; if (s < 3600) return `il y a ${Math.floor(s / 60)} min`; if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`; return `il y a ${Math.floor(s / 86400)} j`; }

/* ---------- Toasts et événements ---------- */
function toast(m, kind) {
  if (HOLD && kind !== "err") { TQ.push([m, kind]); return; }
  const d = document.createElement("div"); d.className = "toast" + (kind ? " " + kind : "");
  d.innerHTML = (kind === "big" ? `<i class="ic ic-trophy"></i>` : "") + `<span>${esc(m)}</span>`;
  $("#toasts").appendChild(d); while ($("#toasts").children.length > 4) $("#toasts").firstChild.remove();
  setTimeout(() => { d.classList.add("out"); setTimeout(() => d.remove(), 260); }, kind === "big" ? 4200 : 3200);
}
function flushToasts() { HOLD = false; const q = TQ.splice(0); q.forEach(([m, k], i) => setTimeout(() => toast(m, k), i * 450)); }
function events(ev) {
  (ev || []).forEach(e => {
    if (e.t === "mission") { toast(`Mission réussie : ${e.name} · +${e.coins} coquillages`, "big"); SFX.coin(); }
    else if (e.t === "bonus") toast(`${e.name} : ${e.gold ? "un booster doré" : "un booster en plus"} !`, "big");
    else if (e.t === "ach") { toast(`Succès : ${e.name} · +${e.coins}${e.sceau ? " et un Sceau mythique" : ""}`, "big"); SFX.ach(); }
    else if (e.t === "daily") { toast(`Jour ${e.day}/7 : +${e.coins} coquillages${e.gold ? " et un booster doré" : ""}`); SFX.coin(); }
    else if (e.t === "recycle") { toast(`${plural(e.n, "doublon")} recyclé${e.n > 1 ? "s" : ""} : +${nf(e.coins)} coquillages`); SFX.coin(); }
    else if (e.t === "gift") { toast(`Cadeau d'ouverture : ${e.boosters} boosters et un Sceau mythique !`, "big"); SFX.ach(); }
    else if (e.t === "album") { toast(`Album complété : +${nf(e.coins)} coquillages${e.sceau ? " et un Sceau mythique" : ""}`, "big"); SFX.ach(); }
  });
}

/* ---------- Catalogue ---------- */
async function loadCatalogue() {
  let cfg = {}; try { const r = await SB.from("tcg2_config").select("open,cat").eq("id", 1).maybeSingle(); cfg = r.data || {}; } catch (e) {}
  CFG = cfg;
  const r = await fetch("/api/tcg?f=cat&v=" + encodeURIComponent(cfg.cat || "0"));
  if (!r.ok) throw new Error("Le catalogue n'a pas pu être chargé.");
  const j = await r.json();
  CARDS = j.cards.map(([k, r, t, pl, og, se, no, d, art]) => ({ k, r, t, pl, og, se, no, d: d || {}, art: art || "" }));
  const ord = { S: 0, M: 1, L: 2, E: 3, R: 4, PC: 5, C: 6 };
  CARDS.sort((a, b) => (a.r === "S") - (b.r === "S") || String(a.no).localeCompare(String(b.no)) || ord[a.r] - ord[b.r]);
  BY = {}; CARDS.forEach((c, i) => { c.i = i; c.s = norm([c.d.n, c.d.s, c.d.o, c.d.st, c.d.ty].filter(Boolean).join(" ")); BY[c.k] = c; });
  // Images choisies dans l'ancien jeu (table tcg_art) : utilisées tant que la carte n'a pas d'image choisie dans le nouveau jeu.
  try { const a = await SB.from("tcg_art").select("card,url"); (a.data || []).forEach(x => { const c = BY[x.card]; if (c && !c.art && /^https:\/\//.test(x.url)) c.art = x.url; }); } catch (e) {}
  GROUPS = null;
}
function groups() {
  if (GROUPS) return GROUPS;
  const g = { og: {}, se: {}, pl: {} };
  CARDS.forEach(c => { if (c.r === "S") return; if (c.og) (g.og[c.og] = g.og[c.og] || []).push(c.k); if (c.se) (g.se[c.se] = g.se[c.se] || []).push(c.k); if (c.pl) (g.pl[c.pl] = g.pl[c.pl] || []).push(c.k); });
  return GROUPS = g;
}
function albumInfo(kind, id) {
  const keys = groups()[kind][id] || [], have = keys.filter(k => OWN[k]).length;
  let title = id, logo = "", sub = "";
  if (kind === "og") { const o = BY["O:" + id]; const any = BY[keys[0]] || {}; title = o ? o.d.n : (any.d && any.d.o) || id; logo = o ? o.d.a : any.d && (any.d.l || any.d.a); }
  else if (kind === "se") { const s = BY["R:" + id]; title = s ? s.d.n : id; sub = s && s.d.n !== s.d.s ? s.d.s : (s ? s.d.o : ""); logo = s ? s.d.a : ""; }
  else { const p = BY["J:" + id]; const any = BY[keys[0]] || {}; title = p ? p.d.n : any.d && any.d.n; logo = p ? p.d.a : any.d && any.d.a; }
  const tot = keys.length, per = { se: 5, pl: 10, og: 4 }[kind], cap = { se: 400, pl: 600, og: 2000 }[kind];
  const reward = tot >= 5 ? Math.min(cap, Math.round(per * tot / 5) * 5) : 0;
  const claimed = !!(ST && ST.albums && ST.albums[kind + ":" + id]);
  const sceau = kind === "og" && tot >= 100;
  return { kind, id, keys, have, tot, title, logo, sub, reward, claimed, sceau, full: tot > 0 && have === tot };
}

/* ---------- Cartes ---------- */
// Rareté lisible d'un coup d'œil : 1 à 4 feuilles (commune → épique), puis 1 à 3 fleurs (légendaire → secrète).
function gem(r) { const n = { C: 1, PC: 2, R: 3, E: 4, L: 1, M: 2, S: 3 }[r] || 1, fl = RI(r) >= 4;
  return `<span class="gem${fl ? " fl" : ""}${r === "S" ? " sec" : ""}" title="${RAR[r]}" style="--c:var(--r-${r})">${"<i></i>".repeat(n)}</span>`; }
function pic(a, label, logo) {
  const s = src(a);
  return `<span class="ini" style="--h:${hue(label)}">${esc(ini(label))}</span>` + (s ? `<img src="${esc(s)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : "");
}
function nameCls(n) { const w = Math.max(...String(n).split(/\s+/).map(x => x.length)), t = String(n).length; return t > 22 || w > 14 ? " l3" : t > 17 || w > 11 ? " l2" : t > 13 || w > 9 ? " l1" : ""; }
function specialSvg(x) { return `<svg viewBox="0 0 100 100" aria-hidden="true">${x.svg.replace(/id="g"/g, `id="g-${x.id}"`).replace(/url\(#g\)/g, `url(#g-${x.id})`)}</svg>`; }
function cardHTML(c, o = {}) {
  if (!c) return "";
  const d = c.d || {}; let art = "", ty = TYPES[c.t], st = "", extra = "", logo = false, bg = "";
  const A = c.art || d.a;
  if (c.t === "J") { art = pic(A, d.n); st = [d.w ? plural(d.w, "victoire") : "", plural(d.p, "saison")].filter(Boolean).join(" · "); if (c.r === "S") ty = "Joueur · Secrète"; }
  else if (c.t === "O") { art = pic(A, d.n); logo = !c.art; st = plural(d.ns, "saison"); }
  else if (c.t === "R") { art = pic(A, d.o || d.n); logo = !c.art; ty = d.fun ? "Évènement fun · " + (d.o || "") : d.n !== d.s ? "Saison · " + d.s : "Saison · " + (d.o || ""); st = d.w && d.w.length ? "Gagnant : " + d.w.join(", ") : d.c ? plural(d.c, "joueur") : ""; }
  else if (c.t === "P") { art = pic(A, d.n); ty = d.s || "Parcours"; st = d.dq ? "Disqualifié" : d.pl ? `${placeTxt(d.pl)} sur ${d.c}` : "Participation";
    if (d.pl && !d.dq) extra = `<span class="place${d.pl <= 3 ? " p" + d.pl : ""}">${d.pl}</span>`; }
  else if (c.t === "X") { const x = SPX[c.k.slice(2)]; art = (x ? specialSvg(x) : "") + (c.art ? `<img src="${esc(src(c.art))}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ""); ty = d.ty || "Spéciale"; if (x) bg = ` style="background:radial-gradient(80% 70% at 50% 40%,${x.c[0]},${x.c[1]})"`; st = "Carte spéciale"; }
  const miss = o.miss ? " miss" : "";
  return `<div class="card r-${c.r}${miss}${o.tilt ? " tiltable" : ""}" data-k="${esc(c.k)}"><div class="cin">
    <div class="nm"><b class="${nameCls(d.n || "")}">${esc(d.n || "?")}</b>${gem(c.r)}</div>
    <div class="art${logo ? " logo" : ""}"${bg}>${art}${o.big ? extra : (c.t === "X" ? "" : extra)}</div>
    <div class="plate"><div class="ty">${esc(ty)}</div><div class="st">${esc(st)}</div><span class="no">${esc(c.no || "")}</span></div>
  </div><i class="holo"></i></div>`;
}
const BACK = `<div class="back"><svg viewBox="0 0 64 64" aria-hidden="true">${torchSvg()}</svg></div>`;
function torchSvg() { // emblème du jeu : une fleur de lotus entre deux feuilles
  return `<path d="M10 44c8-2 15 0 22 6-9 2-16 0-22-6zM54 44c-8-2-15 0-22 6 9 2 16 0 22-6z" fill="#6cc56f"/><path d="M8 40c10-12 20-10 24 4-10 4-18 2-24-4zM56 40c-10-12-20-10-24 4 10 4 18 2 24-4z" fill="#3f9a5c"/>
    <path d="M32 6c7 9 9 20 0 34-9-14-7-25 0-34z" fill="#ffb3cb"/><path d="M14 20c11 0 17 8 18 20-12 0-17-8-18-20zM50 20c-11 0-17 8-18 20 12 0 17-8 18-20z" fill="#ff8fb0"/>
    <path d="M32 14c3 6 4 14 0 24-4-10-3-18 0-24z" fill="#ffd3e1"/><circle cx="32" cy="38" r="4.5" fill="#ffe08a"/>`; }
function packHTML(kind, o = {}) { const p = PACKS[kind];
  return `<button type="button" class="pack ${kind}${o.cls ? " " + o.cls : ""}" data-pack="${kind}" ${o.dis ? "disabled" : ""} aria-label="Ouvrir : ${esc(p.n)}">
    <span class="body"><span class="leafpat"></span><span class="shine"></span><span class="top">${p.top}</span><span class="emb"><svg viewBox="0 0 64 64">${torchSvg()}</svg></span><span class="lbl">${esc(p.n)}</span></span>${o.badge ? `<span class="badge">${o.badge}</span>` : ""}</button>`; }

// Inclinaison qui suit le doigt / la souris
document.addEventListener("pointermove", e => {
  if (reduced()) return; const c = e.target.closest && e.target.closest(".card.tiltable"); if (!c) return;
  const r = c.getBoundingClientRect(), x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
  c.classList.add("tilt"); c.style.setProperty("--rx", ((.5 - y) * 16).toFixed(1) + "deg"); c.style.setProperty("--ry", ((x - .5) * 18).toFixed(1) + "deg");
  const h = c.querySelector(".holo"); if (h) { h.style.setProperty("--mx", (x * 100).toFixed(0) + "%"); h.style.setProperty("--my", (y * 100).toFixed(0) + "%"); }
  if (!c._lv) { c._lv = 1; c.addEventListener("pointerleave", () => { c._lv = 0; c.style.setProperty("--rx", "0deg"); c.style.setProperty("--ry", "0deg"); }, { once: true }); }
}, { passive: true });

/* ---------- Navigation ---------- */
const page = () => (location.hash.slice(1).split("/")[0] || "camp");
const V = () => $("#view");
const PAGES = { amis: renderFriends, camp: renderCamp, collection: renderCollection, encyclopedie: renderCollection, albums: renderAlbums, album: renderAlbum, echanges: renderTrades, marche: renderMarket,
  missions: renderMissions, succes: renderAch, classement: renderBoard, profil: renderProfile, joueur: renderProfile, admin: renderAdmin, boutique: renderShop };
const TABOF = { encyclopedie: "collection", album: "albums", missions: "camp", succes: "camp", classement: "camp", profil: "camp", joueur: "camp", boutique: "camp" };
async function route() {
  if (!ST) return;
  closeModal();
  const p = PAGES[page()] ? page() : "camp", t = TABOF[p] || p;
  $$("#tabs a").forEach(a => a.classList.toggle("on", a.dataset.tab === t));
  window.scrollTo(0, 0);
  try { await PAGES[p](); } catch (e) { console.error(e); V().innerHTML = `<div class="empty"><b>Oups</b>${esc(e.message)}</div>`; }
}
addEventListener("hashchange", route);

/* ---------- Le camp ---------- */
async function renderCamp(soft) {
  const s = stock(), d = ST, today = d.today, claimed = d.daily_date === today;
  const day = claimed ? d.daily_day : (d.daily_date && Date.parse(d.daily_date) === Date.parse(today) - 864e5 ? d.daily_day % 7 + 1 : 1);
  const misDone = (d.day_done || []).length, wkDone = (d.wk_done || []).length;
  const extra = [d.gold ? packHTML("gold", { cls: "small", badge: d.gold }) : "", d.sceau ? packHTML("sceau", { cls: "small", badge: d.sceau }) : ""].join("");
  const html = `<div class="camp">
    <section class="stage">
      <h2>Ta réserve de boosters</h2>
      <div class="count">${s.n}<small> / ${d.max}</small></div>
      <div class="next" id="st-next">${s.n >= d.max ? "Réserve pleine" : `Prochain booster dans ${mmss(s.next)}`}</div>
      <div class="packs">${packHTML("free", { cls: "main", dis: s.n < 1 })}${extra}</div>
      ${d.force_r ? `<p class="small"><span class="tag">Test admin : prochain booster avec une carte ${RAR[d.force_r].toLowerCase()}</span></p>` : ""}
      ${CARDS.length ? "" : `<p class="small">Le catalogue est vide.${d.admin ? ` Va dans <a href="#admin">Admin</a> pour le générer depuis le wiki.` : ""}</p>`}
      <div class="go row" style="justify-content:center">${s.n > 0 ? `<button class="btn" data-pack="free">Ouvrir un booster</button>${s.n > 1 ? `<button class="btn green" data-many="free">Tout ouvrir (${s.n})</button>` : ""}` : `<button class="btn wood" disabled>Reviens dans ${mmss(s.next)}</button>`}</div>
      ${d.gold > 1 || d.sceau > 1 ? `<div class="row small" style="justify-content:center;margin-top:10px">${d.gold > 1 ? `<button class="btn wood xs" data-many="gold">Ouvrir les ${d.gold} dorés</button>` : ""}${d.sceau > 1 ? `<button class="btn wood xs" data-many="sceau">Ouvrir les ${d.sceau} Sceaux</button>` : ""}</div>` : ""}
    </section>
    <div class="side">
      <section class="panel daily${claimed ? "" : " ready"}">
        <span class="chest"><i class="ic ic-chest"></i></span>
        <div class="grow"><b>Récompense du jour</b><div class="muted small">${claimed ? `Récupérée. Reviens demain pour le jour ${day % 7 + 1}.` : `Jour ${day} sur 7 : ${[20, 30, 40, 50, 60, 80, 100][day - 1]} coquillages${day === 7 ? " et un booster doré" : ""}`}</div>
          <div class="streak">${[1, 2, 3, 4, 5, 6, 7].map(i => `<i class="${i <= (claimed ? day : day - 1) ? "on" : ""}${i === 7 ? " seven" : ""}"></i>`).join("")}</div></div>
        ${claimed ? "" : `<button class="btn green sm" id="daily">Récupérer</button>`}
      </section>
      <nav class="tiles">
        <a class="tile" href="#missions"><i class="ic ic-target"></i>Missions<small>${misDone}/3 aujourd'hui</small></a>
        <a class="tile" href="#succes"><i class="ic ic-trophy"></i>Succès<small>${d.nach} débloqués</small></a>
        <a class="tile" href="#classement"><i class="ic ic-podium"></i>Classement<small>${plural(d.uniq, "carte")}</small></a>
        <a class="tile" href="#encyclopedie"><i class="ic ic-book"></i>Encyclopédie<small>${nf(CARDS.length)} cartes</small></a>
      </nav>
      <section class="panel"><div class="row"><h2 class="grow">Boutique</h2>${coinHTML(d.coins)}</div>
        <div class="shop">${["mini", "prestige"].map(k => `<div class="offer">${packHTML(k, { cls: "small" })}<div class="txt"><b>${PACKS[k].n}</b><small>${PACKS[k].s}</small></div>
          <button class="btn sm" data-buy="${k}" ${d.coins < PACKS[k].p ? "disabled" : ""}><i class="ic ic-shell"></i>${PACKS[k].p}</button></div>`).join("")}</div>
        <p class="small muted" style="margin:10px 0 0">On gagne des coquillages avec la récompense du jour, les missions, les succès, les albums et le recyclage des doublons. <a href="#boutique">Autres offres</a></p></section>
      <section class="panel"><h2>Derniers grands tirages</h2><ul class="drops" id="drops"><li class="muted">Chargement…</li></ul></section>
    </div></div>`;
  if (soft && page() === "camp" && $(".camp")) { const y = scrollY; V().innerHTML = html; scrollTo(0, y); } else V().innerHTML = html;
  bindCamp(); if (!soft || !$("#drops li:not(.muted)")) loadDrops();
}
function bindCamp() {
  $$("[data-pack]", V()).forEach(b => b.onclick = () => openPack(b.dataset.pack));
  $$("[data-many]", V()).forEach(b => b.onclick = () => { const k = b.dataset.many; openPack(k, k === "free" ? stock().n : k === "gold" ? ST.gold : ST.sceau); });
  $$("[data-buy]", V()).forEach(b => b.onclick = () => openPack(b.dataset.buy));
  const dl = $("#daily"); if (dl) dl.onclick = async () => { dl.disabled = true; if (await act("tcg2_daily")) renderCamp(true); else dl.disabled = false; };
}
let DROPS = null, DROPS_AT = 0;
async function loadDrops() {
  const box = $("#drops"); if (!box) return;
  if (!DROPS || Date.now() - DROPS_AT > 30000) { try { const r = await SB.from("tcg2_drops").select("name,k,r,created_at").order("created_at", { ascending: false }).limit(10); DROPS = r.data || []; DROPS_AT = Date.now(); } catch (e) { DROPS = []; } }
  const l = DROPS.filter(x => BY[x.k]);
  box.innerHTML = l.length ? l.map(x => `<li>${gem(x.r)}<span><b>${esc(x.name)}</b> a tiré <a href="#" data-card="${esc(x.k)}">${esc(BY[x.k].d.n)}</a></span><time>${ago(x.created_at)}</time></li>`).join("") : `<li class="muted">Personne n'a encore tiré de légendaire. À toi de cueillir la première.</li>`;
  $$("[data-card]", box).forEach(a => a.onclick = e => { e.preventDefault(); openCard(a.dataset.card); });
}

/* ---------- Ouverture d'un booster ---------- */
async function openPack(kind, count) {
  if (BUSY) return; BUSY = true; HOLD = true;
  const n = Math.max(1, Math.min(20, count || 1));
  const ov = $("#open"); ov.hidden = false; ov.className = "open"; document.body.style.overflow = "hidden";
  // Plusieurs boosters : ouverts l'un après l'autre par le serveur (chacun vérifié), puis révélés ensemble.
  const call = (async () => { const all = { cards: [], events: [] }; let last = null;
    for (let i = 0; i < n; i++) {
      try { last = await rpc("tcg2_open", { kind }); all.cards.push(...last.cards); all.events.push(...(last.events || [])); all.state = last.state; }
      catch (e) { if (!i) return { e }; break; }
    }
    all.n = all.cards.length ? Math.max(1, Math.round(all.cards.length / (last.cards.length || 1))) : 0; return { r: all }; })();
  ov.innerHTML = `<i class="aura"></i><i class="glow"></i><i class="flash"></i><div class="vine-drop"></div>${packHTML(kind, { cls: "hang", badge: n > 1 ? "×" + n : "" })}<p class="hint">Touche ${n > 1 ? `les ${n} boosters` : "le booster"} pour ${n > 1 ? "les" : "le"} cueillir</p>`;
  SFX.rumble();
  await new Promise(res => { ov.querySelector(".pack").onclick = res; setTimeout(res, reduced() ? 0 : 8000); });
  const pk = ov.querySelector(".pack"); pk.onclick = null; pk.classList.remove("hang"); pk.classList.add("held");
  const hint = ov.querySelector(".hint"); hint.textContent = "";
  const { r, e } = await call;
  if (e) { closeOpen(); toast(e.message, "err"); return; }
  apply(r, true); const evs = r.events || [];
  const cards = r.cards.map(x => ({ c: BY[x.k] || { k: x.k, r: "C", t: "J", d: { n: "Carte" } }, isNew: x.new }));
  cards.forEach(x => { OWN[x.c.k] = (OWN[x.c.k] || 0) + 1; }); GROUPS = null;
  const top = cards.reduce((m, x) => RI(x.c.r) > RI(m) ? x.c.r : m, "C");
  await escalate(ov, pk, top);
  pk.classList.add("tear"); SFX.tear();
  const fl = ov.querySelector(".flash"); fl.classList.remove("go"); void fl.offsetWidth; fl.classList.add("go");
  await wait(reduced() ? 0 : 330);
  await reveal(ov, cards, kind);
  events(evs);
}
// Comme dans Rocket League : le booster brille de la couleur de la rareté la plus basse, puis clignote de palier en palier
// jusqu'à la rareté la plus rare qu'il contient. Une carte secrète déclenche une séquence à part.
async function escalate(ov, pk, top) {
  if (reduced()) { ov.style.setProperty("--aura", `var(--r-${top})`); return; }
  const last = top === "S" ? RI("M") : RI(top), set = r => { ov.style.setProperty("--aura", `var(--r-${r})`); ov.dataset.lv = RI(r); };
  set("C"); ov.classList.add("lit"); SFX.step(0); await wait(320);
  for (let i = 1; i <= last; i++) {
    const prev = LAD[i - 1], next = LAD[i];
    // clignotement rapide entre l'ancienne et la nouvelle couleur
    for (let f = 0; f < 2; f++) { set(next); await wait(45); set(prev); await wait(45); }
    set(next); SFX.step(i);
    pk.classList.remove("bump"); void pk.offsetWidth; pk.classList.add("bump");
    ov.classList.remove("quake"); if (i >= 4) { void ov.offsetWidth; ov.classList.add("quake"); }
    await wait(i === last ? 380 : 200);
  }
  if (top === "S") {
    ov.classList.add("blackout"); SFX.hush(); await wait(650);
    ov.classList.remove("blackout"); ov.classList.add("secret"); ov.dataset.lv = 6; SFX.secret();
    const w = document.createElement("div"); w.className = "secret-word"; w.innerHTML = "<span>C</span><span>A</span><span>R</span><span>T</span><span>E</span> <span>S</span><span>E</span><span>C</span><span>R</span><span>È</span><span>T</span><span>E</span>";
    ov.appendChild(w); petals(ov, "S", 90); await wait(1500); w.remove();
  } else if (RI(top) >= 3) { petals(ov, top, RI(top) >= 5 ? 50 : RI(top) >= 4 ? 30 : 14); await wait(250); }
}
// Indices façon « walkout » (FUT) pour les légendaires et mieux : le type, puis une stat, puis une autre, puis l'image… et enfin la carte.
function walkoutClues(c) {
  const d = c.d || {};
  if (c.t === "J") return [c.r === "S" ? "Joueur · Secrète" : "Joueur", plural(d.p, "saison"), d.w ? plural(d.w, "victoire") : d.b ? `Meilleure place : ${placeTxt(d.b)}` : plural(d.o || 1, "ORG")];
  if (c.t === "O") return ["Carte ORG", plural(d.ns, "saison"), d.f === "speed" ? "Format speed" : "Format long"];
  if (c.t === "R") return [d.fun ? "Évènement fun" : "Carte saison", d.o || "", d.c ? plural(d.c, "joueur") : d.y || ""];
  if (c.t === "P") return [d.fun ? "Évènement fun" : "Parcours", d.s || "", d.dq ? "Disqualifié" : d.pl ? `${placeTxt(d.pl)} sur ${d.c}` : "Participation"];
  return ["Carte spéciale", d.ty || "", ""];
}
async function walkout(ov, x, isSkip) {
  const c = x.c, clues = walkoutClues(c).filter(Boolean), d = c.d || {};
  const art = c.art || d.a || (d.l || "");
  const w = document.createElement("div"); w.className = "wo"; w.style.setProperty("--wc", `var(--r-${c.r})`);
  w.innerHTML = `<div class="wo-r">${gem(c.r)} ${RAR[c.r]}</div><div class="wo-list"></div><div class="wo-pic">${art ? `<img src="${esc(src(art))}" alt="" onerror="this.remove()">` : c.t === "X" && SPX[c.k.slice(2)] ? specialSvg(SPX[c.k.slice(2)]) : ""}</div>`;
  ov.appendChild(w); ov.classList.add("walk");
  const list = $(".wo-list", w);
  const pause = ms => new Promise(r => { const t = setTimeout(r, ms); isSkip.fn = () => { clearTimeout(t); r(); }; });
  SFX.step(3); await pause(500);
  for (let i = 0; i < clues.length && !isSkip.on; i++) {
    const el = document.createElement("div"); el.className = "woc"; el.textContent = clues[i]; list.appendChild(el); SFX.step(3 + i); await pause(750);
  }
  if (!isSkip.on) { w.classList.add("pic"); SFX.step(6); await pause(800); }
  w.classList.add("out"); ov.classList.remove("walk"); setTimeout(() => w.remove(), 400); isSkip.fn = null;
}
async function reveal(ov, cards, kind) {
  // Les cartes sont posées face cachée ; on les retourne une à une, la plus rare en dernier.
  cards.sort((a, b) => RI(a.c.r) - RI(b.c.r));
  ov.classList.remove("lit", "secret", "quake"); ov.dataset.lv = "";
  const hasEpic = cards.some(x => RI(x.c.r) >= 3);
  ov.innerHTML = `<i class="aura"></i><i class="flash"></i><i class="glow"></i><div class="prog">${cards.length > 10 ? `<b class="pc">0 / ${cards.length}</b>` : cards.map(() => "<i></i>").join("")}</div><div class="rword"></div>
    <div class="stack">${cards.map((x, i) => `<div class="s r-${x.c.r}${i ? "" : " cur"}" style="z-index:${200 - i};--rg:var(--r-${x.c.r})"><div class="flip">${BACK}<div class="face">${cardHTML(x.c, { tilt: true })}${x.isNew ? `<span class="new">Nouvelle</span>` : ""}</div></div></div>`).join("")}</div>
    <div class="skips">${hasEpic ? `<button class="btn wood sm" type="button" data-skip="epic">Passer jusqu'à l'épique</button>` : ""}<button class="btn wood sm" type="button" data-skip="all">Tout voir</button></div>
    <p class="hint">Touche ou fais glisser la carte</p>`;
  const els = $$(".stack .s", ov), prog = $$(".prog i", ov), word = $(".rword", ov), glow = $(".glow", ov), hint = $(".hint", ov), stack = $(".stack", ov);
  let i = 0, flipped = false, done = false, busy = false; const wskip = { on: false, fn: null };
  const finish = () => { if (done) return; done = true; recap(ov, cards, kind); };
  const flip = async () => {
    const x = cards[i], el = els[i], lv = RI(x.c.r);
    if (lv >= 4 && !reduced()) { busy = true; wskip.on = false; await walkout(ov, x, wskip); busy = false; if (done) return; }
    flipped = true; el.querySelector(".flip").classList.add("on"); if (prog[i]) prog[i].classList.add("on"); const pc = $(".prog .pc", ov); if (pc) pc.textContent = `${i + 1} / ${cards.length}`; SFX.flip();
    setTimeout(() => SFX.reveal(x.c.r), 120);
    word.classList.remove("go"); glow.classList.remove("go");
    ov.style.setProperty("--aura", `var(--r-${x.c.r})`); ov.classList.toggle("lit", lv >= 2); ov.classList.toggle("secret", x.c.r === "S");
    if (lv >= 3) { ov.style.setProperty("--rc", `var(--r-${x.c.r})`); word.textContent = RAR[x.c.r].toUpperCase(); void word.offsetWidth; word.classList.add("go"); glow.classList.add("go"); }
    if (lv >= 3 && !reduced()) petals(ov, x.c.r, lv >= 5 ? 46 : lv >= 4 ? 30 : 16);
    if (lv >= 4) { const f = $(".flash", ov); f.classList.remove("go"); void f.offsetWidth; f.classList.add("go"); ov.classList.remove("quake"); void ov.offsetWidth; ov.classList.add("quake"); }
    hint.textContent = i < cards.length - 1 ? "Touche ou fais glisser pour la suivante" : "Touche pour voir le résumé";
    const ep = $('[data-skip="epic"]', ov); if (ep && !cards.slice(i + 1).some(y => RI(y.c.r) >= 3)) ep.remove();
  };
  const next = dir => {
    const el = els[i]; el.style.transition = ""; el.style.transform = `translateX(${dir < 0 ? -130 : 130}%) rotate(${dir < 0 ? -18 : 18}deg)`; el.style.opacity = "0"; el.style.pointerEvents = "none";
    el.classList.remove("cur"); SFX.swipe(); i++; flipped = false; if (els[i]) els[i].classList.add("cur"); word.classList.remove("go"); glow.classList.remove("go");
    if (i >= cards.length) { setTimeout(finish, 250); return; }
    hint.textContent = "Touche ou fais glisser la carte";
  };
  const step = dir => { if (done || busy) return; if (!flipped) flip(); else next(dir || 1); };
  // Passer : tout de suite au résumé, ou jusqu'à la prochaine épique (ou mieux)
  $$("[data-skip]", ov).forEach(b => b.onclick = e => { e.stopPropagation();
    if (b.dataset.skip === "all") { wskip.on = true; if (wskip.fn) wskip.fn(); finish(); return; }
    if (busy) return;
    while (i < cards.length && RI(cards[i].c.r) < 3) { const el = els[i]; el.querySelector(".flip").classList.add("on"); if (prog[i]) prog[i].classList.add("on"); el.classList.add("gone"); el.classList.remove("cur"); i++; }
    flipped = false; if (els[i]) els[i].classList.add("cur"); b.remove(); SFX.swipe();
    const pc = $(".prog .pc", ov); if (pc) pc.textContent = `${i} / ${cards.length}`;
    if (i >= cards.length) finish(); });
  // Glisser la carte de gauche à droite
  let sx = null, dx = 0, moved = false;
  stack.addEventListener("dragstart", e => e.preventDefault());
  stack.addEventListener("pointerdown", e => { if (busy || done) return; e.preventDefault(); sx = e.clientX; dx = 0; moved = false; const el = els[i]; if (el) el.style.transition = "none"; try { stack.setPointerCapture(e.pointerId); } catch (_) {} });
  stack.addEventListener("pointermove", e => { if (sx == null) return; dx = e.clientX - sx; if (Math.abs(dx) > 6) moved = true; const el = els[i]; if (el && moved) el.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`; });
  const up = () => { if (sx == null) return; const el = els[i]; sx = null; if (!el) return;
    if (moved && Math.abs(dx) > 70) { if (flipped) next(Math.sign(dx)); else { el.style.transition = ""; el.style.transform = ""; flip(); } }
    else { el.style.transition = ""; el.style.transform = ""; } };
  stack.addEventListener("pointerup", up); stack.addEventListener("pointercancel", up);
  ov.onclick = e => { if (e.target.closest(".skips")) return; if (busy) { wskip.on = true; if (wskip.fn) wskip.fn(); return; } if (moved) { moved = false; return; } step(1); };
}
function petals(ov, r, n) {
  const p = document.createElement("div"); p.className = "petals";
  p.innerHTML = Array.from({ length: n }, () => `<i style="--x:${(Math.random() * 100).toFixed(1)}%;--dx:${(Math.random() * 200 - 100).toFixed(0)}px;--t:${(2.4 + Math.random() * 2.4).toFixed(2)}s;--d:${(Math.random() * .8).toFixed(2)}s;--pc:${r === "S" ? `hsl(${Math.floor(Math.random() * 360)} 95% 70%)` : Math.random() < .5 ? `var(--r-${r})` : "var(--petal)"}"></i>`).join("");
  ov.appendChild(p); setTimeout(() => p.remove(), 6000);
}
function recap(ov, cards, kind) {
  ov.onclick = null; ov.classList.remove("quake", "lit", "secret");
  const s = stock(), again = kind === "free" ? s.n > 0 : kind === "gold" ? ST.gold > 0 : kind === "sceau" ? ST.sceau > 0 : ST.coins >= PACKS[kind].p;
  const nw = cards.filter(x => x.isNew).length;
  ov.innerHTML = `<div class="recap"><h2>${nw ? plural(nw, "nouvelle carte", "nouvelles cartes") + " !" : "Que des doublons…"}</h2>
    <div class="grid">${cards.map((x, i) => `<div class="cell" style="animation-delay:${i * 70}ms" data-k="${esc(x.c.k)}">${cardHTML(x.c)}${x.isNew ? `<span class="new">Nouvelle</span>` : `<span class="cnt">×${OWN[x.c.k] || 1}</span>`}</div>`).join("")}</div>
    <div class="row" style="justify-content:center">${again ? `<button class="btn" id="re">${kind === "free" ? `Ouvrir le suivant (${s.n})` : "Encore un"}</button>` : ""}${kind === "free" && s.n > 1 ? `<button class="btn green" id="reall">Tout ouvrir (${s.n})</button>` : ""}<button class="btn wood" id="cl">Continuer</button></div></div>`;
  $$(".recap .cell", ov).forEach(c => c.onclick = () => openCard(c.dataset.k));
  $("#cl").onclick = () => closeOpen();
  const re = $("#re"); if (re) re.onclick = () => { closeOpen(true); openPack(kind); };
  const ra = $("#reall"); if (ra) ra.onclick = () => { closeOpen(true); openPack(kind, stock().n); };
}
function closeOpen(chain) {
  const ov = $("#open"); ov.hidden = true; ov.className = "open"; ov.dataset.lv = ""; ov.innerHTML = ""; ov.onclick = null; document.body.style.overflow = ""; BUSY = false;
  if (!chain) { flushToasts(); if (page() === "camp") renderCamp(true); else if (page() === "collection") renderCollection(true); }
}

/* ---------- Fenêtre ---------- */
function modal(html, narrow) {
  const m = $("#modal"); $("#modal-in").className = "modal-in" + (narrow ? " narrow" : "");
  $("#modal-in").innerHTML = `<button class="x" type="button" data-close aria-label="Fermer">×</button>` + html; m.hidden = false;
  $$("[data-close]", m).forEach(b => b.onclick = closeModal);
  return $("#modal-in");
}
function closeModal() { $("#modal").hidden = true; $("#modal-in").innerHTML = ""; }
$("#modal").addEventListener("click", e => { if (e.target.id === "modal") closeModal(); });
addEventListener("keydown", e => { if (e.key === "Escape") { if (!$("#modal").hidden) closeModal(); else if (!$("#chat").hidden) toggleChat(false); } });

/* ---------- Détail d'une carte ---------- */
async function saveTags(patch) { return act("tcg2_tags", patch); }
function openCard(k, ctx = {}) {
  const c = BY[k]; if (!c) return; const d = c.d, n = OWN[k] || 0;
  const fav = ST.fav.includes(k), wish = ST.wish.includes(k), tr = ST.fortrade.includes(k), sh = ST.show.includes(k);
  const facts = [["Rareté", `${gem(c.r)} ${RAR[c.r]}`], ["Type", esc(TYPES[c.t])], ["Numéro", esc(c.no)]];
  if (c.t === "J") { facts.push(["Saisons jouées", nf(d.p)], ["Victoires", nf(d.w)]); if (d.b) facts.push(["Meilleur classement", placeTxt(d.b)]); if (d.rank) facts.push(["Rang du wiki", "n° " + nf(d.rank)]); }
  if (c.t === "P") { facts.push(["Saison", esc(d.s + (d.st ? " · " + d.st : ""))]); facts.push(["Résultat", esc(d.dq ? "Disqualifié" : d.pl ? `${placeTxt(d.pl)} sur ${d.c}` : "—")]); }
  if (c.t === "R") { facts.push(["ORG", esc(d.o)]); if (d.c) facts.push(["Joueurs", nf(d.c)]); if (d.w && d.w.length) facts.push(["Gagnant", esc(d.w.join(", "))]); }
  if (c.t === "O") facts.push(["Saisons", nf(d.ns)]);
  const wiki = c.t === "J" ? "/joueur/" + c.pl : c.t === "P" || c.t === "R" ? "/saison/" + c.se : c.t === "O" ? "/org/" + c.og : "";
  const owner = ctx.other;
  const box = modal(`<div class="detail"><div>${cardHTML(c, { big: true, tilt: true, miss: !n && !owner })}</div><div>
    <div class="row">${gem(c.r)}<span class="muted">${RAR[c.r]} · ${TYPES[c.t]}</span></div>
    <h2>${esc(d.n)}</h2>
    ${c.t === "X" ? `<p>${esc(d.txt)}</p>` : ""}
    <dl class="facts">${facts.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join("")}<dt>Tes exemplaires</dt><dd>${n ? "×" + n : "Aucun"}</dd></dl>
    ${wiki ? `<p class="small"><a href="${wiki}" target="_blank" rel="noopener">Voir sur ORG-Central ↗</a></p>` : ""}
    <div class="acts">
      <button class="btn wood sm" data-t="fav"><i class="ic ic-heart"></i>${fav ? "Retirer des favoris" : "Favori"}</button>
      ${n ? `<button class="btn wood sm" data-t="show">${sh ? "Retirer de la vitrine" : "Mettre en vitrine"}</button>
        <button class="btn wood sm" data-t="fortrade"><i class="ic ic-swap"></i>${tr ? "Plus à l'échange" : "Proposer à l'échange"}</button>`
        : `<button class="btn wood sm" data-t="wish"><i class="ic ic-star"></i>${wish ? "Je ne la cherche plus" : "Je la cherche"}</button>`}
    </div>
    ${n ? `<div class="acts">
      ${n > 1 ? `<button class="btn green sm" id="rc1"><i class="ic ic-recycle"></i>Recycler 1 doublon (+${RECYCLE[c.r]})</button>` : ""}
      ${n > 2 ? `<button class="btn green sm" id="rcall">Recycler ${n - 1} doublons (+${nf((n - 1) * RECYCLE[c.r])})</button>` : ""}
      <button class="btn blue sm" id="sell"><i class="ic ic-stall"></i>Vendre au marché</button></div>` : ""}
    ${ST.admin ? `<div class="admbox"><b>Admin</b>
      <label class="row small"><span>Rareté</span><select class="in" id="adm-r" style="width:auto;min-height:34px">${["", ...LAD].map(r => `<option value="${r}" ${r === "" ? "" : r === c.r ? "selected" : ""}>${r ? RAR[r] : "Automatique (calculée)"}</option>`).join("")}</select></label>
      <div class="row small"><span>Image</span><label class="btn wood xs">Envoyer une image<input type="file" accept="image/*" id="adm-file" hidden></label><button class="btn wood xs" id="adm-url">Coller un lien</button>${c.art ? `<button class="btn wood xs" id="adm-orig">Image d'origine</button>` : ""}</div>
      <button class="btn red xs" id="adm-rm">Retirer du jeu</button></div>` : ""}
  </div></div>`);
  $$("[data-t]", box).forEach(b => b.onclick = async () => {
    const t = b.dataset.t, list = ST[t].slice(), i = list.indexOf(k);
    if (i >= 0) list.splice(i, 1); else { if (t === "show" && list.length >= 6) { toast("La vitrine contient 6 cartes au maximum.", "err"); return; } list.push(k); }
    b.disabled = true; if (await saveTags({ [t]: list })) openCard(k, ctx); else b.disabled = false;
  });
  const rc = (cnt) => async () => { if (await act("tcg2_recycle", { items: { [k]: cnt } })) { OWN[k] -= cnt; openCard(k, ctx); refreshUnder(); } };
  if ($("#rc1")) $("#rc1").onclick = rc(1);
  if ($("#rcall")) $("#rcall").onclick = rc(n - 1);
  if ($("#sell")) $("#sell").onclick = () => sellForm(k);
  const rmb = $("#adm-rm"); if (rmb) rmb.onclick = async () => { if (!confirm(`Retirer « ${d.n} » du TCG ? Les joueurs qui l'ont sont remboursés.`)) return;
    if (await act("tcg2_admin_remove", { key: k, refuse: true })) { toast("Carte retirée du jeu."); closeModal(); await loadAll(); route(); } };
  const ar = $("#adm-r"); if (ar) ar.onchange = async () => { if (await act("tcg2_admin_rarity", { key: k, rarity: ar.value || null })) { await loadCatalogue(); toast("Rareté changée."); openCard(k, ctx); refreshUnder(); } };
  const setArt = async url => { if (await act("tcg2_admin_art", { key: k, url })) { await loadCatalogue(); toast(url ? "Image changée." : "Image d'origine remise."); openCard(k, ctx); refreshUnder(); } };
  if ($("#adm-url")) $("#adm-url").onclick = () => { const v = prompt("Lien de l'image (https://…)"); if (v) setArt(v.trim()); };
  if ($("#adm-orig")) $("#adm-orig").onclick = () => setArt(null);
  if ($("#adm-file")) $("#adm-file").onchange = async e => { const f = e.target.files[0]; if (!f) return; toast("Envoi de l'image…");
    try { setArt(await uploadArt(f, k)); } catch (err) { toast("L'image n'a pas pu être envoyée : " + err.message, "err"); } };
}
// Image redimensionnée (700 px, WebP) puis envoyée dans le stockage du site, dans le dossier de l'admin.
async function uploadArt(file, k) {
  const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error("image illisible")); i.src = URL.createObjectURL(file); });
  const s = Math.min(1, 700 / Math.max(img.width, img.height)), cv = document.createElement("canvas"); cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
  cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
  const blob = await new Promise(ok => cv.toBlob(ok, "image/webp", .86));
  const path = `${UID}/tcg-${k.replace(/[^a-zA-Z0-9]+/g, "-")}-${Date.now().toString(36)}.webp`;
  const { error } = await SB.storage.from("images").upload(path, blob, { contentType: "image/webp", upsert: false }); if (error) throw new Error(error.message);
  return SB.storage.from("images").getPublicUrl(path).data.publicUrl;
}
function refreshUnder() { const p = page(); if (p === "collection" || p === "encyclopedie") renderCollection(true); else if (p === "album") renderAlbum(); else if (p === "camp") renderCamp(true); }

/* ---------- Collection ---------- */
const CF = { q: "", t: "", r: "", own: "", n: 60 };
async function renderCollection(soft) {
  if (!soft) CF.n = 60;
  const total = CARDS.length, have = Object.keys(OWN).filter(k => BY[k]).length;
  const dupes = Object.entries(OWN).filter(([k, n]) => n > 1 && BY[k]).reduce((a, [, n]) => a + n - 1, 0);
  const keep = $(".filters") && soft ? [document.activeElement && document.activeElement.id, $("#cf-q") && $("#cf-q").selectionStart] : null;
  const enc = page() === "encyclopedie";
  V().innerHTML = `<div class="ptitle"><h1>${enc ? "Encyclopédie" : "Mes cartes"}</h1></div>
    <div class="seg" style="margin-top:-4px"><a class="btn ${enc ? "wood" : ""} sm" href="#collection">Ma collection</a><a class="btn ${enc ? "" : "wood"} sm" href="#encyclopedie"><i class="ic ic-book"></i>Encyclopédie</a></div>
    ${enc ? `<p class="muted" style="margin-top:-4px">Toutes les cartes du jeu, même celles que tu n'as pas encore. Touche une carte pour voir ses détails.</p>` : ""}
    <div class="stat"><span><b>${nf(have)}</b> / ${nf(total)} cartes</span><span><b>${nf(dupes)}</b> doublons</span>${LAD.map(r => { const t = CARDS.filter(c => c.r === r), h = t.filter(c => OWN[c.k]).length; return t.length ? `<span class="rs">${gem(r)} ${nf(h)}/${nf(t.length)}</span>` : ""; }).join("")}</div>
    <div class="filters">
      <div class="seg" id="cf-own">${[["", "Toutes"], ["have", "Possédées"], ["miss", "Manquantes"], ["dup", "Doublons"], ["fav", "Favoris"], ["wish", "Recherchées"]].map(([v, l]) => `<button data-v="${v}" class="${CF.own === v ? "on" : ""}">${l}</button>`).join("")}</div>
      <div class="row"><input class="in grow" id="cf-q" placeholder="Chercher un joueur, une ORG, une saison" value="${esc(CF.q)}" style="min-width:200px">
        <select class="in" id="cf-t" style="width:auto"><option value="">Tous les types</option>${Object.entries(TYPES).map(([k, v]) => `<option value="${k}" ${CF.t === k ? "selected" : ""}>${v}</option>`).join("")}</select>
        <select class="in" id="cf-r" style="width:auto"><option value="">Toutes les raretés</option>${LAD.map(r => `<option value="${r}" ${CF.r === r ? "selected" : ""}>${RAR[r]}</option>`).join("")}</select>
        ${dupes ? `<button class="btn green sm" id="cf-rec"><i class="ic ic-recycle"></i>Recycler les doublons</button>` : ""}</div>
    </div>
    <div class="grid" id="cf-grid"></div><div class="more"><button class="btn wood" id="cf-more" hidden>Voir plus</button></div>`;
  const draw = () => {
    const q = norm(CF.q).trim(), list = CARDS.filter(c => (!CF.t || c.t === CF.t) && (!CF.r || c.r === CF.r) && (!q || c.s.includes(q))
      && (CF.own === "" || (CF.own === "have" ? OWN[c.k] : CF.own === "miss" ? !OWN[c.k] : CF.own === "dup" ? OWN[c.k] > 1 : CF.own === "fav" ? ST.fav.includes(c.k) : ST.wish.includes(c.k))));
    const g = $("#cf-grid");
    g.innerHTML = list.length ? list.slice(0, CF.n).map(c => `<div class="cell${enc && !OWN[c.k] ? " notyet" : ""}" data-k="${esc(c.k)}">${cardHTML(c, { miss: !enc && !OWN[c.k] })}${OWN[c.k] > 1 ? `<span class="cnt">×${OWN[c.k]}</span>` : enc && OWN[c.k] ? `<span class="cnt">✓</span>` : ""}${ST.fav.includes(c.k) ? `<i class="ic ic-heart fav"></i>` : ""}</div>`).join("")
      : `<div class="empty" style="grid-column:1/-1"><b>Aucune carte</b>${CF.own === "have" && !have ? "Ouvre ton premier booster au camp !" : "Essaie d'autres filtres."}</div>`;
    $("#cf-more").hidden = list.length <= CF.n;
  };
  draw();
  $("#cf-grid").onclick = e => { const c = e.target.closest(".cell"); if (c) openCard(c.dataset.k, enc ? { other: true } : {}); };
  $("#cf-more").onclick = () => { CF.n += 90; draw(); };
  let t; $("#cf-q").oninput = e => { clearTimeout(t); t = setTimeout(() => { CF.q = e.target.value; CF.n = 60; draw(); }, 160); };
  $("#cf-t").onchange = e => { CF.t = e.target.value; CF.n = 60; draw(); };
  $("#cf-r").onchange = e => { CF.r = e.target.value; CF.n = 60; draw(); };
  $$("#cf-own button").forEach(b => b.onclick = () => { CF.own = b.dataset.v; $$("#cf-own button").forEach(x => x.classList.toggle("on", x === b)); CF.n = 60; draw(); });
  if ($("#cf-rec")) $("#cf-rec").onclick = recycleForm;
  if (keep && keep[0] === "cf-q") { const i = $("#cf-q"); i.focus(); try { i.setSelectionRange(keep[1], keep[1]); } catch (e) {} }
  if (!window._cfio && "IntersectionObserver" in window) { window._cfio = new IntersectionObserver(es => { const b = $("#cf-more"); if (es.some(x => x.isIntersecting) && b && !b.hidden) b.click(); }, { rootMargin: "500px" }); }
  if (window._cfio) { window._cfio.disconnect(); window._cfio.observe($("#cf-more").parentElement); }
}
function recycleForm() {
  const by = {}; Object.entries(OWN).forEach(([k, n]) => { const c = BY[k]; if (c && n > 1) { (by[c.r] = by[c.r] || { n: 0, keys: {} }); by[c.r].n += n - 1; by[c.r].keys[k] = n - 1; } });
  const rs = LAD.filter(r => by[r]);
  const box = modal(`<h2>Recycler les doublons</h2><p class="muted">On garde toujours un exemplaire de chaque carte. Tes favoris et tes cartes proposées à l'échange ne sont pas touchés.</p>
    <div class="list">${rs.map(r => `<label class="item"><input type="checkbox" data-r="${r}" ${RI(r) <= 2 ? "checked" : ""} style="width:22px;height:22px">${gem(r)}<span class="grow"><b>${RAR[r]}</b><small class="muted">${plural(by[r].n, "doublon")} · ${RECYCLE[r]} chacun</small></span>${coinHTML(by[r].n * RECYCLE[r])}</label>`).join("")}</div>
    <div class="row" style="margin-top:14px"><span class="grow">Total : <b id="rc-tot"></b></span><button class="btn green" id="rc-go">Recycler</button></div>`, true);
  const items = () => { const o = {}; $$("[data-r]", box).forEach(i => { if (i.checked) Object.entries(by[i.dataset.r].keys).forEach(([k, n]) => { if (!ST.fav.includes(k) && !ST.fortrade.includes(k)) o[k] = n; }); }); return o; };
  const upd = () => { const o = items(); const tot = Object.entries(o).reduce((a, [k, n]) => a + n * RECYCLE[BY[k].r], 0); $("#rc-tot").innerHTML = coinHTML(tot); $("#rc-go").disabled = !tot; };
  $$("[data-r]", box).forEach(i => i.onchange = upd); upd();
  $("#rc-go").onclick = async () => { const o = items(); $("#rc-go").disabled = true; if (await act("tcg2_recycle", { items: o })) { Object.entries(o).forEach(([k, n]) => OWN[k] -= n); closeModal(); renderCollection(true); } else $("#rc-go").disabled = false; };
}

/* ---------- Albums ---------- */
let AK = "og", AQ = "";
async function renderAlbums() {
  const g = groups()[AK], list = Object.keys(g).filter(id => g[id].length > 1).map(id => albumInfo(AK, id));
  const q = norm(AQ).trim();
  const l = list.filter(a => !q || norm(a.title + " " + a.sub).includes(q))
    .sort((a, b) => (b.full && !b.claimed && b.reward ? 1 : 0) - (a.full && !a.claimed && a.reward ? 1 : 0) || b.have / b.tot - a.have / a.tot || b.tot - a.tot);
  const done = list.filter(a => a.full).length;
  V().innerHTML = `<div class="ptitle"><h1>Albums</h1><span class="sub">${done} complété${done > 1 ? "s" : ""} sur ${list.length}</span></div>
    <p class="muted" style="margin-top:-6px">Complète un album d'au moins 5 cartes pour gagner des coquillages. Une ORG de 100 cartes ou plus rapporte aussi un Sceau mythique.</p>
    <div class="seg">${[["og", "ORGs"], ["se", "Saisons"], ["pl", "Joueurs"]].map(([k, v]) => `<button data-k="${k}" class="${AK === k ? "on" : ""}">${v}</button>`).join("")}</div>
    <input class="in" id="al-q" placeholder="Chercher un album" value="${esc(AQ)}" style="margin-bottom:14px">
    <div class="albums" id="al-list"></div><div class="more"><button class="btn wood" id="al-more" hidden>Voir plus</button></div>`;
  let n = 60; const draw = () => {
    $("#al-list").innerHTML = l.slice(0, n).map(a => { const claim = a.full && a.reward && !a.claimed, pct = a.have / a.tot * 100;
      return `<button class="alb${a.full ? " full" : ""}${claim ? " claim" : ""}${AK !== "pl" ? " lg" : ""}" data-id="${esc(a.id)}">
        <span class="sq" style="--h:${hue(a.title)}"><span class="ini">${esc(ini(a.title))}</span>${a.logo ? `<img src="${esc(src(a.logo))}" alt="" loading="lazy" onerror="this.remove()">` : ""}${a.full ? `<span class="done">${claim ? "À cueillir !" : "Complet"}</span>` : ""}</span>
        <b>${esc(a.title)}</b><small>${a.have} / ${a.tot} cartes</small>
        <span class="bar${a.full ? " ok" : ""}"><i style="width:${pct.toFixed(1)}%"></i></span>
        ${a.reward ? `<small class="rw">${a.claimed ? "Récompense récupérée" : coinHTML(a.reward) + (a.sceau ? " + un Sceau" : "")}</small>` : ""}</button>`; }).join("") || `<div class="empty"><b>Aucun album</b></div>`;
    $("#al-more").hidden = l.length <= n;
  };
  draw();
  $("#al-more").onclick = () => { n += 90; draw(); };
  $("#al-list").onclick = e => { const b = e.target.closest(".alb"); if (b) location.hash = `album/${AK}/${encodeURIComponent(b.dataset.id)}`; };
  $$(".seg button", V()).forEach(b => b.onclick = () => { AK = b.dataset.k; renderAlbums(); });
  let t; $("#al-q").oninput = e => { clearTimeout(t); t = setTimeout(() => { AQ = e.target.value; const y = e.target.selectionStart; renderAlbums().then(() => { const i = $("#al-q"); i.focus(); i.setSelectionRange(y, y); }); }, 200); };
}
async function renderAlbum() {
  const [, kind, id] = location.hash.slice(1).split("/"); const a = albumInfo(kind, decodeURIComponent(id || ""));
  if (!a.tot) { V().innerHTML = `<div class="empty"><b>Album introuvable</b><a href="#albums">Retour aux albums</a></div>`; return; }
  const claim = a.full && a.reward && !a.claimed;
  V().innerHTML = `<p><a href="#albums" class="small">← Albums</a></p><div class="prof"><span class="av">${a.logo ? `<img src="${esc(src(a.logo))}" alt="" onerror="this.remove()">` : esc(ini(a.title))}</span><div class="grow"><h1>${esc(a.title)}</h1><div class="muted">${esc(a.sub)} ${a.have} / ${a.tot} cartes</div>
    <div class="bar${a.full ? " ok" : ""}" style="margin-top:8px;max-width:380px"><i style="width:${(a.have / a.tot * 100).toFixed(1)}%"></i></div></div>
    ${claim ? `<button class="btn green" id="al-claim">Récupérer ${nf(a.reward)} coquillages${a.sceau ? " + un Sceau" : ""}</button>` : a.reward ? `<span class="tag">${a.claimed ? "Récompense récupérée" : `Récompense : ${nf(a.reward)} coquillages${a.sceau ? " + un Sceau" : ""}`}</span>` : ""}</div>
    <div class="grid" id="ab-grid">${a.keys.map(k => BY[k]).sort((x, y) => RI(y.r) - RI(x.r) || (x.t > y.t ? 1 : -1)).map(c => `<div class="cell" data-k="${esc(c.k)}">${cardHTML(c, { miss: !OWN[c.k] })}${OWN[c.k] > 1 ? `<span class="cnt">×${OWN[c.k]}</span>` : ""}</div>`).join("")}</div>`;
  $("#ab-grid").onclick = e => { const c = e.target.closest(".cell"); if (c) openCard(c.dataset.k); };
  const b = $("#al-claim"); if (b) b.onclick = async () => { b.disabled = true; if (await act("tcg2_album", { kind, id: a.id })) renderAlbum(); else b.disabled = false; };
}

/* ---------- Missions et succès ---------- */
const MIS = [["open", "Ouvrir 5 boosters", "day_open", 5, 30], ["recycle", "Recycler 10 doublons", "day_recycle", 10, 30], ["rare", "Tirer une carte rare ou mieux", "day_rare", 1, 30]];
const WK = [["wopen", "Ouvrir 30 boosters", "wk_open", 30, 150], ["wrec", "Recycler 50 doublons", "wk_recycle", 50, 150], ["wepic", "Tirer 3 épiques ou mieux", "wk_epic", 3, 200]];
function misItem([id, t, f, n, rw], done) { const cur = Math.min(n, ST[f] || 0), ok = done.includes(id);
  return `<div class="item${ok ? " done" : ""}"><span class="ico"><i class="ic ${ok ? "ic-star" : "ic-target"}"></i></span><div class="txt"><b>${t}</b><small>${ok ? "Réussie" : `${cur} / ${n}`}</small><div class="bar${ok ? " ok" : ""}"><i style="width:${cur / n * 100}%"></i></div></div>${coinHTML(rw)}</div>`; }
async function renderMissions() {
  const now = Date.now() + OFF, p = new Date(now), endDay = new Date(p.toLocaleString("en-US", { timeZone: "Europe/Paris" }));
  const msLeft = (24 * 3600 - (endDay.getHours() * 3600 + endDay.getMinutes() * 60 + endDay.getSeconds())) * 1000;
  const dow = (endDay.getDay() + 6) % 7, wkLeft = msLeft + (6 - dow) * 864e5;
  V().innerHTML = `<p><a href="#camp" class="small">← Jardin</a></p><div class="ptitle"><h1>Missions</h1></div><div class="cols">
    <section class="panel"><div class="row"><h2 class="grow">Aujourd'hui</h2><span class="muted small">encore <span data-end="${now + msLeft}"></span></span></div>
      <div class="list">${MIS.map(m => misItem(m, ST.day_done)).join("")}</div><p class="small muted">Les 3 réussies : un booster en plus dans ta réserve${ST.day_bonus ? " (gagné !)" : ""}.</p></section>
    <section class="panel"><div class="row"><h2 class="grow">Cette semaine</h2><span class="muted small">encore <span data-end="${now + wkLeft}"></span></span></div>
      <div class="list">${WK.map(m => misItem(m, ST.wk_done)).join("")}</div><p class="small muted">Les 3 réussies : un booster doré${ST.wk_bonus ? " (gagné !)" : ""}.</p></section></div>`;
  tick();
}
const ACH = [
  ["o1", "Premier booster", "Ouvrir 1 booster", "opened", 1, 20], ["o10", "Dix boosters", "Ouvrir 10 boosters", "opened", 10, 50], ["o100", "Cent boosters", "Ouvrir 100 boosters", "opened", 100, 200, 1],
  ["o500", "Cinq cents boosters", "Ouvrir 500 boosters", "opened", 500, 500, 1], ["o1000", "Mille boosters", "Ouvrir 1 000 boosters", "opened", 1000, 1000, 1],
  ["u100", "100 cartes différentes", "Avoir 100 cartes différentes", "uniq", 100, 150], ["u500", "500 cartes différentes", "Avoir 500 cartes différentes", "uniq", 500, 400],
  ["u1000", "1 000 cartes différentes", "Avoir 1 000 cartes différentes", "uniq", 1000, 800], ["u2500", "2 500 cartes différentes", "Avoir 2 500 cartes différentes", "uniq", 2500, 2000],
  ["u5000", "5 000 cartes différentes", "Avoir 5 000 cartes différentes", "uniq", 5000, 4000],
  ["fE", "Première épique", "Tirer une carte épique", "fE", 1, 40], ["fL", "Première légendaire", "Tirer une carte légendaire", "fL", 1, 150], ["fM", "Première mythique", "Tirer une carte mythique", "fM", 1, 600],
  ["fS", "Shiny !", "Tirer une carte secrète", "fS", 1, 1000, 0, 1],
  ["s1", "Saison complète", "Compléter l'album d'une saison", "se", 1, 100], ["s10", "Dix saisons complètes", "Compléter 10 albums de saison", "se", 10, 600, 1], ["s25", "Saisonnier", "Compléter 25 albums de saison", "se", 25, 1200, 1],
  ["p1", "Fan numéro un", "Compléter l'album d'un joueur", "pl", 1, 150], ["org1", "Toute une ORG", "Compléter l'album d'une ORG", "og", 1, 800],
  ["r100", "Recycleur", "Recycler 100 doublons", "recycled", 100, 100], ["r1000", "Grand ménage", "Recycler 1 000 doublons", "recycled", 1000, 500],
  ["x1", "Maudit", "Tirer la Malédiction du First Boot", "x1", 1, 150], ["xall", "Inventaire complet", "Obtenir toutes les cartes spéciales", "xall", 1, 800, 1],
  ["pigeon", "Victime du marketing", "Essayer d'acheter 5 fois dans la boutique", "troll", 5, 50, 0, 1], ["me1", "C'est moi !", "Obtenir une carte à ton nom", "me1", 1, 250],
  ["tr1", "Premier échange", "Réussir un échange", "trades", 1, 100], ["tr10", "Bon commerçant", "Réussir 10 échanges", "trades", 10, 400, 1],
  ["mk1", "Première affaire", "Acheter ou vendre une carte au marché", "deals", 1, 60], ["mk10", "Marchand", "Faire 10 affaires au marché", "deals", 10, 300],
  ["d7", "Une semaine d'affilée", "Se connecter 7 jours de suite", "streak", 7, 150, 1], ["buy1", "Premier achat", "Acheter un booster en boutique", "bought", 1, 20],
  ["leg25", "Chasseur de légendes", "Avoir 25 légendaires différentes", "leg", 25, 400], ["myth10", "Panthéon", "Avoir 10 mythiques différentes", "myth", 10, 800, 1],
  ["wk1", "Semaine parfaite", "Réussir les 3 missions d'une semaine", "wk1", 1, 250]];
function metrics() {
  const own = Object.keys(OWN).filter(k => BY[k]), g = groups(), cnt = k => Object.values(g[k]).filter(l => l.length >= 5 && l.every(x => OWN[x])).length;
  const xs = CARDS.filter(c => c.t === "X");
  return { opened: ST.opened, uniq: own.length, fE: +ST.firsts.includes("E"), fL: +ST.firsts.includes("L"), fM: +ST.firsts.includes("M"), fS: +ST.firsts.includes("S"),
    se: cnt("se"), pl: cnt("pl"), og: cnt("og"), recycled: ST.recycled, x1: +!!OWN["X:firstboot"], xall: +(xs.length > 0 && xs.every(c => OWN[c.k])), troll: ST.troll,
    me1: +!!ST.ach.me1, trades: ST.trades, deals: ST.deals, streak: ST.daily_day, bought: ST.bought, leg: own.filter(k => BY[k].r === "L").length, myth: own.filter(k => BY[k].r === "M").length, wk1: +ST.firsts.includes("W") };
}
async function renderAch() {
  const m = metrics(), list = ACH.map(([id, t, d, f, n, rw, sc, hid]) => ({ id, t, d, n, rw, sc, hid, cur: Math.min(n, m[f] || 0), done: !!ST.ach[id] }));
  const done = list.filter(a => a.done).length;
  list.sort((a, b) => a.done - b.done || b.cur / b.n - a.cur / a.n);
  V().innerHTML = `<p><a href="#camp" class="small">← Jardin</a></p><div class="ptitle"><h1>Succès</h1><span class="sub">${done} / ${list.length}</span></div>
    <div class="list">${list.map(a => { const hide = a.hid && !a.done; return `<div class="item${a.done ? " done" : ""}"><span class="ico"><i class="ic ${a.done ? "ic-trophy" : hide ? "ic-lock" : "ic-trophy"}"></i></span>
      <div class="txt"><b>${hide ? "Succès caché" : esc(a.t)}</b><small>${hide ? "À toi de le découvrir." : esc(a.d)}${a.done ? " · débloqué " + ago(ST.ach[a.id]) : ""}</small>${!a.done && !hide && a.n > 1 ? `<div class="bar"><i style="width:${a.cur / a.n * 100}%"></i></div>` : ""}</div>
      <div style="text-align:right">${coinHTML(a.rw)}${a.sc ? `<div class="small muted">+ un Sceau</div>` : ""}</div></div>`; }).join("")}</div>`;
}

/* ---------- Classement ---------- */
const BOARDS = [["uniq", "Cartes", "cartes différentes"], ["myth", "Mythiques", "mythiques"], ["albums", "Albums", "albums complétés"], ["ach", "Succès", "succès"], ["opened", "Boosters", "boosters ouverts"]];
let BK = "uniq";
async function renderBoard() {
  const B = BOARDS.find(b => b[0] === BK);
  V().innerHTML = `<p><a href="#camp" class="small">← Jardin</a></p><div class="ptitle"><h1>Classement</h1></div>
    <div class="seg">${BOARDS.map(b => `<button data-k="${b[0]}" class="${b[0] === BK ? "on" : ""}">${b[1]}</button>`).join("")}</div><div class="list" id="bd"><div class="empty">Chargement…</div></div>`;
  $$(".seg button", V()).forEach(b => b.onclick = () => { BK = b.dataset.k; renderBoard(); });
  let r; try { r = await rpc("tcg2_board", { kind: BK }); } catch (e) { $("#bd").innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  const row = (x, me) => `<a class="item${me ? " me" : ""}" href="#joueur/${x.id}" style="text-decoration:none;color:inherit"><span class="rank r${x.rank}">${x.rank}</span><span class="av">${x.avatar ? `<img src="${esc(src(x.avatar))}" alt="" loading="lazy" onerror="this.remove()">` : esc(ini(x.name))}</span>
    <span class="txt"><b>${esc(x.name)}</b></span><span class="val">${nf(x.v)}</span></a>`;
  const top = r.top || [], me = r.me, inTop = me && top.some(x => x.id === me.id);
  $("#bd").innerHTML = (top.length ? top.map(x => row(x, me && x.id === me.id)).join("") : `<div class="empty"><b>Personne pour l'instant</b>Ouvre des boosters pour entrer dans le classement.</div>`)
    + (me && !inTop && me.v > 0 ? `<p class="muted small" style="text-align:center">…</p>` + row(me, true) : "") + `<p class="small muted">${esc(B[2])}</p>`;
}

/* ---------- Profils ---------- */
// Profil comme sur ORG-Central (bannière, photo, bio de la fiche du wiki), mais avec les chiffres du jeu.
const PTAB = { t: "vitrine" };
function bioHTML(t) { return esc(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener nofollow">$1</a>').replace(/\n/g, "<br>"); }
async function renderProfile() {
  const id = page() === "joueur" ? location.hash.split("/")[1] : UID, mine = id === UID;
  V().innerHTML = `<div class="empty">Chargement…</div>`;
  let p = ST, own = OWN;
  if (!mine) {
    const r = await SB.from("tcg2_players").select("user_id,name,avatar,uniq,myth,nalb,nach,opened,show,fortrade,wish,ach,created_at,trades,deals").eq("user_id", id).maybeSingle();
    if (!r.data) { V().innerHTML = `<div class="empty"><b>Joueur introuvable</b></div>`; return; }
    p = r.data; own = await rpc("tcg2_owned_of", { uid: id }) || {};
  }
  let fiche = null; try { const f = await SB.from("players").select("id,data").eq("data->>ownerUid", id).limit(1).maybeSingle(); fiche = f.data; } catch (e) {}
  const fd = fiche ? fiche.data || {} : {}, banner = src(fd.banner), avatar = src(fd.avatar) || src(p.avatar);
  const show = (p.show || []).filter(k => BY[k] && own[k]);
  const ft = (p.fortrade || []).filter(k => BY[k] && own[k]), wi = (p.wish || []).filter(k => BY[k] && !own[k]);
  const best = Object.keys(own).filter(k => BY[k]).sort((x, y) => RI(BY[y].r) - RI(BY[x].r)).slice(0, 12);
  const achs = ACH.filter(x => p.ach && p.ach[x[0]]);
  const since = p.created_at ? new Date(p.created_at).toLocaleDateString("fr-FR", { month: "long", year: "numeric" }) : "";
  const tabs = [["vitrine", "Vitrine", show.length], ["best", "Plus rares", ""], ["trade", "À l'échange", ft.length], ["wish", "Recherche", wi.length], ["ach", "Succès", achs.length]];
  if (!tabs.some(t => t[0] === PTAB.t)) PTAB.t = "vitrine";
  const grid = keys => keys.length ? `<div class="grid">${keys.map(k => `<div class="cell" data-k="${esc(k)}">${cardHTML(BY[k], { tilt: true })}</div>`).join("")}</div>` : "";
  const pane = { vitrine: grid(show) || `<p class="muted">${mine ? "Ta vitrine est vide. Ouvre une carte de ta collection, puis « Mettre en vitrine » (6 cartes maximum)." : "Vitrine vide."}</p>`,
    best: grid(best) || `<p class="muted">Aucune carte pour l'instant.</p>`,
    trade: grid(ft) || `<p class="muted">${mine ? "Depuis une carte, « Proposer à l'échange » l'ajoute ici." : "Rien pour l'instant."}</p>`,
    wish: grid(wi) || `<p class="muted">${mine ? "Depuis une carte qui te manque, « Je la cherche » l'ajoute ici." : "Rien pour l'instant."}</p>`,
    ach: achs.length ? `<div class="list">${achs.map(a => `<div class="item done"><span class="ico"><i class="ic ic-trophy"></i></span><div class="txt"><b>${esc(a[1])}</b><small>${esc(a[2])}</small></div></div>`).join("")}</div>` : `<p class="muted">Aucun succès pour l'instant.</p>` };
  V().innerHTML = `<div class="pf">
    <div class="pf-cover${banner ? "" : " nobn"}">${banner ? `<img src="${esc(banner)}" alt="" onerror="this.remove()">` : ""}</div>
    <div class="pf-head">
      <div class="pf-av">${avatar ? `<img src="${esc(avatar)}" alt="" onerror="this.remove()">` : `<span>${esc(ini(p.name))}</span>`}</div>
      <div class="pf-main">
        <h1>${esc(fd.pseudo || p.name)}</h1>
        <p class="pf-facts">${mine ? `<span class="tag">C'est toi</span>` : ""}${since ? `<span>Joue depuis ${esc(since)}</span>` : ""}${p.trades ? `<span>${plural(p.trades, "échange")}</span>` : ""}${p.deals ? `<span>${plural(p.deals, "affaire")} au marché</span>` : ""}</p>
        ${fd.tagline ? `<p class="pf-tag">« ${esc(fd.tagline)} »</p>` : ""}
        ${fd.bio ? `<div class="pf-bio">${bioHTML(fd.bio)}</div>` : mine && !fiche ? `<p class="small muted">Relie ta fiche joueur sur ORG-Central pour afficher ta photo, ta bannière et ta bio ici.</p>` : ""}
        <div class="acts">${mine ? `<button class="btn wood sm" id="pf-snd"><i class="ic ic-sound"></i>Sons : ${SFX.on ? "activés" : "coupés"}</button>` : `<button class="btn sm" id="pf-trade"><i class="ic ic-swap"></i>Proposer un échange</button>`}
          ${fiche ? `<a class="btn wood sm" href="/joueur/${esc(fiche.id)}" target="_blank" rel="noopener">Fiche ORG-Central ↗</a>` : ""}${mine && ST.admin ? `<a class="btn wood sm" href="#admin"><i class="ic ic-gear"></i>Admin</a>` : ""}</div>
      </div>
      <dl class="pf-nums"><div><dd>${nf(p.uniq)}</dd><dt>cartes</dt></div><div><dd>${nf(p.myth)}</dd><dt>mythiques</dt></div><div><dd>${nf(p.nalb)}</dd><dt>albums</dt></div><div><dd>${nf(p.nach)}</dd><dt>succès</dt></div><div><dd>${nf(p.opened)}</dd><dt>boosters</dt></div></dl>
    </div>
    <nav class="pf-tabs">${tabs.map(([k, l, n]) => `<button type="button" data-pt="${k}" class="${PTAB.t === k ? "on" : ""}">${l}${n !== "" && n != null ? ` <span>${n}</span>` : ""}</button>`).join("")}</nav>
    <div class="pf-pane">${pane[PTAB.t]}</div></div>`;
  $$("[data-pt]").forEach(b => b.onclick = () => { PTAB.t = b.dataset.pt; renderProfile(); });
  $$(".pf-pane .cell").forEach(c => c.onclick = () => openCard(c.dataset.k, { other: !mine }));
  if ($("#pf-snd")) $("#pf-snd").onclick = () => { SFX.set(!SFX.on); renderProfile(); };
  if ($("#pf-trade")) $("#pf-trade").onclick = () => tradeForm({ user_id: id, name: p.name, avatar: p.avatar });
}

/* ---------- Amis (les amis du site ORG-Central) ---------- */
async function renderFriends() {
  V().innerHTML = `<div class="ptitle"><h1>Amis</h1></div><div id="fr"><div class="empty">Chargement…</div></div>`;
  let rows = [];
  try { const r = await SB.from("friendships").select("requester,addressee,status").or(`requester.eq.${UID},addressee.eq.${UID}`).eq("status", "accepted"); rows = r.data || []; } catch (e) {}
  const ids = [...new Set(rows.map(f => f.requester === UID ? f.addressee : f.requester))];
  let pl = [], pr = [];
  if (ids.length) {
    const [a, b] = await Promise.all([SB.from("tcg2_players").select("user_id,name,avatar,uniq,myth,nalb,opened,fortrade,wish,updated_at").in("user_id", ids),
      SB.from("profiles").select("id,discord_name,avatar_url").in("id", ids)]);
    pl = a.data || []; pr = b.data || [];
  }
  const byP = Object.fromEntries(pl.map(p => [p.user_id, p])), byR = Object.fromEntries(pr.map(p => [p.id, p]));
  const list = ids.map(id => ({ id, p: byP[id], r: byR[id] || {} })).sort((x, y) => (y.p ? y.p.uniq : -1) - (x.p ? x.p.uniq : -1));
  const av = (u, n) => `<span class="av">${u ? `<img src="${esc(src(u))}" alt="" loading="lazy" onerror="this.remove()">` : esc(ini(n))}</span>`;
  $("#fr").innerHTML = list.length ? `<div class="list">${list.map(({ id, p, r }) => { const n = p ? p.name : r.discord_name || "Ami";
      return `<div class="item">${av(p ? p.avatar : r.avatar_url, n)}<div class="txt"><b>${esc(n)}</b><small>${p ? `${plural(p.uniq, "carte")} · ${plural(p.myth, "mythique")} · ${plural(p.nalb, "album")}${p.fortrade.length ? ` · ${p.fortrade.length} à l'échange` : ""}` : "N'a pas encore ouvert le TCG"}</small></div>
        ${p ? `<a class="btn wood sm" href="#joueur/${id}">Profil</a><button class="btn sm" data-tr="${id}"><i class="ic ic-swap"></i>Échanger</button>` : ""}</div>`; }).join("")}</div>`
    : `<div class="empty"><b>Pas encore d'amis</b>Ajoute des amis sur ORG-Central : ils apparaîtront ici, avec leur collection, et tu pourras échanger avec eux.</div>`;
  $("#fr").insertAdjacentHTML("beforeend", `<p class="small muted" style="margin-top:14px">Ta liste d'amis est celle d'ORG-Central. <a href="/#social" target="_blank" rel="noopener">Gérer mes amis ↗</a></p>`);
  $$("[data-tr]").forEach(b => b.onclick = () => { const p = byP[b.dataset.tr]; tradeForm({ user_id: p.user_id, name: p.name, avatar: p.avatar }); });
}

/* ---------- Échanges ---------- */
let NAMES = {};
async function names(ids) { const miss = [...new Set(ids)].filter(i => i && !NAMES[i]); if (miss.length) { const r = await SB.from("tcg2_players").select("user_id,name,avatar").in("user_id", miss); (r.data || []).forEach(p => NAMES[p.user_id] = p); } }
function miniList(keys, coins) { const c = {}; keys.forEach(k => c[k] = (c[k] || 0) + 1);
  return `<div class="mini-cards">${Object.entries(c).map(([k, n]) => BY[k] ? `<span style="position:relative">${cardHTML(BY[k])}${n > 1 ? `<span class="cnt">×${n}</span>` : ""}</span>` : "").join("")}${coins ? `<span class="tag">${coinHTML(coins)}</span>` : ""}${!keys.length && !coins ? `<span class="muted small">Rien</span>` : ""}</div>`; }
async function renderTrades() {
  V().innerHTML = `<div class="ptitle"><h1 class="grow">Échanges</h1><button class="btn" id="tr-new"><i class="ic ic-swap"></i>Proposer</button></div><div id="tr-body"><div class="empty">Chargement…</div></div>`;
  $("#tr-new").onclick = () => tradeForm();
  const r = await SB.from("tcg2_trades").select("*").or(`sender.eq.${UID},recipient.eq.${UID}`).order("created_at", { ascending: false }).limit(60);
  const all = r.data || []; await names(all.flatMap(t => [t.sender, t.recipient]));
  const inc = all.filter(t => t.status === "pending" && t.recipient === UID), out = all.filter(t => t.status === "pending" && t.sender === UID), old = all.filter(t => t.status !== "pending").slice(0, 15);
  $("#tab-tr").hidden = !inc.length;
  const tr = t => { const meS = t.sender === UID, other = NAMES[meS ? t.recipient : t.sender] || { name: "?" };
    const st = { accepted: "Accepté", declined: "Refusé", cancelled: "Annulé" }[t.status];
    return `<div class="trade"><div class="row"><b class="grow">${meS ? "À" : "De"} <a href="#joueur/${meS ? t.recipient : t.sender}">${esc(other.name)}</a></b><span class="muted small">${ago(t.created_at)}</span>${st ? `<span class="tag">${st}</span>` : ""}</div>
      ${t.note ? `<p class="small" style="margin:6px 0">« ${esc(t.note)} »</p>` : ""}
      <div class="sides"><div><div class="small muted">${meS ? "Tu donnes" : "Tu reçois"}</div>${miniList(t.give, t.give_coins)}</div><i class="ic ic-swap"></i><div><div class="small muted">${meS ? "Tu reçois" : "Tu donnes"}</div>${miniList(t.want, t.want_coins)}</div></div>
      ${t.status === "pending" ? meS ? `<div class="acts"><button class="btn wood sm" data-cancel="${t.id}">Annuler</button></div>`
        : `<div class="acts"><button class="btn green sm" data-ok="${t.id}">Accepter</button><button class="btn red sm" data-no="${t.id}">Refuser</button></div>` : ""}</div>`; };
  let who = []; try { const q = await SB.from("tcg2_players").select("user_id,name,avatar,fortrade").neq("user_id", UID).neq("fortrade", "{}").order("updated_at", { ascending: false }).limit(30); who = q.data || []; } catch (e) {}
  $("#tr-body").innerHTML = `<div class="cols"><section class="panel"><h2>Reçus</h2><div class="list">${inc.map(tr).join("") || `<p class="muted">Aucune proposition en attente.</p>`}</div></section>
    <section class="panel"><h2>Envoyés</h2><div class="list">${out.map(tr).join("") || `<p class="muted">Aucun échange en cours. Les cartes et coquillages proposés sont mis de côté jusqu'à la réponse.</p>`}</div></section></div>
    <div class="sp"></div><section class="panel"><h2>Ils proposent des cartes</h2><div class="list">${who.map(p => `<a class="item" href="#joueur/${p.user_id}" style="text-decoration:none;color:inherit"><span class="av">${p.avatar ? `<img src="${esc(src(p.avatar))}" alt="" loading="lazy" onerror="this.remove()">` : esc(ini(p.name))}</span><span class="txt"><b>${esc(p.name)}</b><small>${plural(p.fortrade.length, "carte")} à l'échange</small></span></a>`).join("") || `<p class="muted">Personne pour l'instant. Depuis une carte, « Proposer à l'échange » l'ajoute à ta liste.</p>`}</div></section>
    ${old.length ? `<div class="sp"></div><section class="panel"><h2>Historique</h2><div class="list">${old.map(tr).join("")}</div></section>` : ""}`;
  $$(".mini-cards .card", V()).forEach(c => c.onclick = () => openCard(c.dataset.k, { other: true }));
  const go = (fn, args, msg) => async e => { e.target.disabled = true; if (await act(fn, args)) { toast(msg); await loadOwned(); renderTrades(); } else e.target.disabled = false; };
  $$("[data-ok]").forEach(b => b.onclick = go("tcg2_trade_answer", { trade_id: +b.dataset.ok, accept: true }, "Échange réussi !"));
  $$("[data-no]").forEach(b => b.onclick = go("tcg2_trade_answer", { trade_id: +b.dataset.no, accept: false }, "Échange refusé."));
  $$("[data-cancel]").forEach(b => b.onclick = go("tcg2_trade_cancel", { trade_id: +b.dataset.cancel }, "Échange annulé : tout t'est rendu."));
}
async function tradeForm(to, pre) {
  if (!to) {
    const box = modal(`<h2>Avec qui ?</h2><input class="in" id="tw-q" placeholder="Pseudo du joueur" autocomplete="off"><div class="sp"></div><div class="who-pick" id="tw-l"><p class="muted">Tape au moins 2 lettres.</p></div>`, true);
    let t; $("#tw-q").focus(); $("#tw-q").oninput = e => { clearTimeout(t); t = setTimeout(async () => { const q = e.target.value.trim(); if (q.length < 2) return;
      const r = await SB.from("tcg2_players").select("user_id,name,avatar,uniq").ilike("name", `%${q.replace(/[%_,()]/g, "")}%`).neq("user_id", UID).order("uniq", { ascending: false }).limit(12);
      $("#tw-l").innerHTML = (r.data || []).map(p => `<button type="button" data-u="${p.user_id}"><span class="av">${p.avatar ? `<img src="${esc(src(p.avatar))}" alt="" onerror="this.remove()">` : esc(ini(p.name))}</span><span class="grow"><b>${esc(p.name)}</b><br><small class="muted">${plural(p.uniq, "carte")}</small></span></button>`).join("") || `<p class="muted">Aucun joueur trouvé. Il doit avoir ouvert le jeu au moins une fois.</p>`;
      $$("#tw-l [data-u]").forEach(b => b.onclick = () => { const p = r.data.find(x => x.user_id === b.dataset.u); tradeForm(p); }); }, 250); };
    return;
  }
  const theirs = await rpc("tcg2_owned_of", { uid: to.user_id }).catch(() => ({})) || {};
  const pick = { give: {}, want: {} }; let side = "give", q = "";
  if (pre && pre.give && OWN[pre.give]) pick.give[pre.give] = 1;
  if (pre && pre.want && theirs[pre.want]) { pick.want[pre.want] = 1; side = "want"; }
  const box = modal(`<h2>Échange avec ${esc(to.name)}</h2>
    <div class="seg" id="tf-side"><button data-s="give" class="${side === "give" ? "on" : ""}">Je donne <span class="n" id="tf-ng"></span></button><button data-s="want" class="${side === "want" ? "on" : ""}">Je demande <span class="n" id="tf-nw"></span></button></div>
    <input class="in" id="tf-q" placeholder="Chercher une carte" autocomplete="off" style="margin-bottom:10px"><div class="picker"><div class="grid" id="tf-grid"></div></div>
    <div class="sp"></div><div class="row"><label class="field grow" style="margin:0"><span>Coquillages que je donne</span><input class="in" type="number" min="0" id="tf-gc" value="0"></label>
      <label class="field grow" style="margin:0"><span>Coquillages que je demande</span><input class="in" type="number" min="0" id="tf-wc" value="0"></label></div>
    <label class="field" style="margin-top:10px"><span>Petit mot (facultatif)</span><input class="in" id="tf-note" maxlength="200"></label>
    <p class="small muted">Ce que tu donnes est mis de côté dès l'envoi, et te revient si l'échange est refusé ou annulé.</p>
    <div class="row"><span class="grow"></span><button class="btn" id="tf-go">Envoyer la proposition</button></div>`);
  const draw = () => {
    const src_ = side === "give" ? OWN : theirs, nq = norm(q).trim();
    const list = Object.keys(src_).filter(k => BY[k] && (!nq || BY[k].s.includes(nq))).map(k => BY[k])
      .sort((a, b) => (side === "give" ? (src_[b.k] > 1) - (src_[a.k] > 1) : (!OWN[b.k]) - (!OWN[a.k])) || RI(b.r) - RI(a.r)).slice(0, 120);
    $("#tf-grid").innerHTML = list.map(c => { const n = pick[side][c.k] || 0;
      return `<div class="cell${n ? " pick" : ""}" data-k="${esc(c.k)}">${cardHTML(c)}<span class="cnt">${n ? n + "/" : "×"}${src_[c.k]}</span>${side === "want" && !OWN[c.k] ? `<i class="lack" title="Tu ne l'as pas"></i>` : ""}
        ${n ? `<span class="qty"><button type="button" data-m="-">−</button><button type="button" data-m="+">+</button></span>` : ""}</div>`; }).join("") || `<div class="empty" style="grid-column:1/-1">Aucune carte.</div>`;
    const cnt = o => Object.values(o).reduce((a, b) => a + b, 0);
    $("#tf-ng").textContent = cnt(pick.give) || ""; $("#tf-nw").textContent = cnt(pick.want) || "";
  };
  draw();
  $("#tf-grid").onclick = e => { const cell = e.target.closest(".cell"); if (!cell) return; const k = cell.dataset.k, src_ = side === "give" ? OWN : theirs, P = pick[side];
    const m = e.target.closest("[data-m]"); let n = P[k] || 0;
    if (m) n += m.dataset.m === "+" ? 1 : -1; else n = n ? 0 : 1;
    n = Math.max(0, Math.min(n, src_[k] || 0)); const tot = Object.values(P).reduce((a, b) => a + b, 0) - (P[k] || 0) + n;
    if (tot > 10) { toast("10 cartes maximum de chaque côté.", "err"); return; }
    if (n) P[k] = n; else delete P[k]; draw(); };
  $$("#tf-side button").forEach(b => b.onclick = () => { side = b.dataset.s; $$("#tf-side button").forEach(x => x.classList.toggle("on", x === b)); draw(); });
  let t; $("#tf-q").oninput = e => { clearTimeout(t); t = setTimeout(() => { q = e.target.value; draw(); }, 150); };
  $("#tf-go").onclick = async () => {
    const arr = o => Object.entries(o).flatMap(([k, n]) => Array(n).fill(k));
    const args = { recipient: to.user_id, give: arr(pick.give), want: arr(pick.want), give_coins: Math.max(0, parseInt($("#tf-gc").value, 10) || 0), want_coins: Math.max(0, parseInt($("#tf-wc").value, 10) || 0), note: $("#tf-note").value.trim() || null };
    $("#tf-go").disabled = true;
    if (await act("tcg2_trade_new", args)) { args.give.forEach(k => { OWN[k]--; if (OWN[k] <= 0) delete OWN[k]; }); toast(`Proposition envoyée à ${to.name}.`); closeModal(); location.hash = "echanges"; if (page() === "echanges") renderTrades(); }
    else $("#tf-go").disabled = false;
  };
}

/* ---------- Marché ---------- */
let MK = "daily", MKQ = "", TICK_AT = 0;
async function renderMarket() {
  V().innerHTML = `<div class="ptitle"><h1>Marché</h1></div>
    <div class="seg">${[["daily", "Mythiques du jour"], ["direct", "Ventes"], ["auction", "Enchères"], ["mine", "Mes annonces"]].map(([k, v]) => `<button data-k="${k}" class="${MK === k ? "on" : ""}">${v}</button>`).join("")}</div>
    ${MK === "direct" || MK === "auction" ? `<input class="in" id="mk-q" placeholder="Chercher une carte" value="${esc(MKQ)}" style="margin-bottom:14px">` : ""}
    ${MK === "daily" ? `<p class="muted" style="margin-top:-4px">Chaque jour, trois cartes mythiques sont mises aux enchères par ORG-Central. Départ à 500 coquillages.</p>` : ""}
    ${MK === "mine" ? `<p class="muted" style="margin-top:-4px">Pour vendre, ouvre une carte de ta collection puis « Vendre au marché ». 5 annonces maximum, 5 % de taxe sur les ventes.</p>` : ""}
    <div id="mk-body"><div class="empty">Chargement…</div></div>`;
  $$(".seg button", V()).forEach(b => b.onclick = () => { MK = b.dataset.k; renderMarket(); });
  if (Date.now() - TICK_AT > 60000) { TICK_AT = Date.now(); try { await rpc("tcg2_market_tick"); } catch (e) {} }
  let rows = [];
  if (MK === "mine") { const r = await SB.from("tcg2_market").select("*").or(`seller.eq.${UID},bid_user.eq.${UID},buyer.eq.${UID}`).order("created_at", { ascending: false }).limit(40); rows = r.data || []; }
  else { let q = SB.from("tcg2_market").select("*").eq("status", "open"); q = MK === "daily" ? q.not("daily", "is", null) : q.is("daily", null).eq("mode", MK);
    const r = await q.order("created_at", { ascending: false }).limit(300); rows = r.data || []; }
  rows = rows.filter(L => BY[L.k]);
  const draw = () => { const nq = norm(MKQ).trim(); const l = rows.filter(L => !nq || BY[L.k].s.includes(nq));
    $("#mk-body").innerHTML = l.length ? `<div class="mk">${l.map(lot).join("")}</div>` : `<div class="empty"><b>${MK === "mine" ? "Aucune annonce" : "Rien en vente"}</b>${MK === "daily" ? "Les mythiques du jour arrivent bientôt." : ""}</div>`;
    $$("#mk-body .card").forEach(c => c.onclick = () => openCard(c.dataset.k, { other: true }));
    $$("[data-buy]").forEach(b => b.onclick = () => buy(rows.find(L => L.id == b.dataset.buy)));
    $$("[data-bid]").forEach(b => b.onclick = () => bid(rows.find(L => L.id == b.dataset.bid)));
    $$("[data-rm]").forEach(b => b.onclick = async () => { b.disabled = true; if (await act("tcg2_market_cancel", { listing: +b.dataset.rm })) { await loadOwned(); toast("Annonce retirée : la carte revient dans ta collection."); renderMarket(); } else b.disabled = false; });
    tick(); };
  draw();
  const qi = $("#mk-q"); if (qi) { let t; qi.oninput = e => { clearTimeout(t); t = setTimeout(() => { MKQ = e.target.value; draw(); }, 150); }; }
}
function lot(L) {
  const c = BY[L.k], mine = L.seller === UID, end = L.end_at ? Date.parse(L.end_at) : 0, open = L.status === "open";
  const price = L.mode === "auction" ? (L.bid || L.price) : L.price;
  let foot = "";
  if (!open) foot = `<span class="tag">${L.status === "sold" ? (mine ? `Vendue ${coinHTML(Math.floor((L.bid || L.price) * .95))}` : L.buyer === UID ? "Achetée" : "Vendue") : L.status === "unsold" ? "Sans offre" : "Retirée"}</span>`;
  else if (mine) foot = !L.bid_user ? `<button class="btn wood xs" data-rm="${L.id}">Retirer</button>` : `<span class="small muted">${plural(L.nb, "offre")}</span>`;
  else if (L.mode === "direct") foot = `<button class="btn xs" data-buy="${L.id}" ${ST.coins < L.price ? "disabled" : ""}>Acheter</button>`;
  else foot = L.bid_user === UID ? `<span class="tag">Tu mènes</span>` : `<button class="btn blue xs" data-bid="${L.id}">Enchérir</button>`;
  return `<div class="lot${L.daily ? " daily" : ""}">${cardHTML(c)}<div class="who">${L.daily ? "ORG-Central" : esc(L.seller_name)}${L.mode === "auction" && L.bid_name ? ` · offre de ${esc(L.bid_name)}` : ""}</div>
    <div class="price">${coinHTML(price)}${L.mode === "auction" && open ? `<span class="time" data-end="${end}"></span>` : ""}</div><div class="row">${foot}</div></div>`;
}
function buy(L) {
  const c = BY[L.k]; const box = modal(`<h2>Acheter ${esc(c.d.n)} ?</h2><div class="row" style="margin:14px 0">${cardHTML(c)}<div class="grow">Prix : ${coinHTML(L.price)}<br><span class="muted small">Il te restera ${nf(ST.coins - L.price)} coquillages.</span></div></div>
    <div class="row"><span class="grow"></span><button class="btn wood" data-close>Annuler</button><button class="btn" id="by-go">Acheter</button></div>`, true);
  $$("[data-close]", box).forEach(b => b.onclick = closeModal);
  $("#by-go").onclick = async () => { $("#by-go").disabled = true; if (await act("tcg2_market_buy", { listing: L.id })) { OWN[L.k] = (OWN[L.k] || 0) + 1; GROUPS = null; toast(`${c.d.n} rejoint ta collection !`); closeModal(); renderMarket(); } else $("#by-go").disabled = false; };
}
function bid(L) {
  const c = BY[L.k], min = L.bid ? L.bid + Math.max(1, Math.ceil(L.bid * .05)) : L.price;
  const box = modal(`<h2>Enchérir sur ${esc(c.d.n)}</h2><div class="row" style="margin:14px 0">${cardHTML(c)}<div class="grow">${L.bid ? `Meilleure offre : ${coinHTML(L.bid)} (${esc(L.bid_name)})` : `Départ : ${coinHTML(L.price)}`}<br>
    <span class="muted small">Tes coquillages sont mis de côté. Si quelqu'un fait mieux, ils te sont rendus.</span></div></div>
    <label class="field"><span>Ton offre (minimum ${nf(min)})</span><input class="in" type="number" id="bd-v" min="${min}" value="${min}"></label>
    <div class="row"><span class="grow"></span><button class="btn wood" data-close>Annuler</button><button class="btn blue" id="bd-go">Enchérir</button></div>`, true);
  $$("[data-close]", box).forEach(b => b.onclick = closeModal);
  $("#bd-go").onclick = async () => { const v = parseInt($("#bd-v").value, 10); $("#bd-go").disabled = true; if (await act("tcg2_market_bid", { listing: L.id, amount: v })) { toast("Offre enregistrée !"); closeModal(); renderMarket(); } else $("#bd-go").disabled = false; };
}
function sellForm(k) {
  const c = BY[k], sug = { C: 10, PC: 20, R: 50, E: 200, L: 800, M: 3000, S: 5000 }[c.r];
  const box = modal(`<h2>Vendre ${esc(c.d.n)}</h2><div class="seg" id="sf-m"><button data-m="direct" class="on">Prix fixe</button><button data-m="auction">Enchère</button></div>
    <label class="field"><span id="sf-l">Prix</span><input class="in" type="number" id="sf-p" min="1" max="1000000" value="${sug}"></label>
    <label class="field" id="sf-dw" hidden><span>Durée</span><select class="in" id="sf-d"><option value="1">1 heure</option><option value="6">6 heures</option><option value="24" selected>24 heures</option><option value="72">3 jours</option></select></label>
    <p class="small muted">La carte quitte ta collection pendant la vente. Tu touches 95 % du prix (5 % de taxe). Tu peux retirer l'annonce tant que personne n'a fait d'offre.</p>
    <div class="row"><span class="grow"></span><button class="btn wood" data-close>Annuler</button><button class="btn blue" id="sf-go">Mettre en vente</button></div>`, true);
  $$("[data-close]", box).forEach(b => b.onclick = () => openCard(k)); let mode = "direct";
  $$("#sf-m button").forEach(b => b.onclick = () => { mode = b.dataset.m; $$("#sf-m button").forEach(x => x.classList.toggle("on", x === b)); $("#sf-dw").hidden = mode !== "auction"; $("#sf-l").textContent = mode === "auction" ? "Prix de départ" : "Prix"; });
  $("#sf-go").onclick = async () => { $("#sf-go").disabled = true;
    if (await act("tcg2_market_sell", { key: k, mode, amount: parseInt($("#sf-p").value, 10) || 0, hours: +$("#sf-d").value })) { OWN[k]--; if (OWN[k] <= 0) delete OWN[k]; GROUPS = null; toast("Carte mise en vente !"); closeModal(); refreshUnder(); }
    else $("#sf-go").disabled = false; };
}

/* ---------- Boutique (blague) ---------- */
async function renderShop() {
  V().innerHTML = `<p><a href="#camp" class="small">← Jardin</a></p><div class="ptitle"><h1>Offres spéciales</h1></div>
    <div class="cols">${[["Sac de 10 000 coquillages", "4,99 €"], ["Pass de saison Immunité", "9,99 €"], ["Idol garantie (vraie)", "19,99 €"], ["Pack « J'ai gagné ma saison »", "49,99 €"]].map(([t, p]) => `<section class="panel"><h2>${t}</h2><p class="muted">Une offre exceptionnelle, rien que pour toi.</p><button class="btn" data-troll>${p}</button></section>`).join("")}</div>`;
  $$("[data-troll]").forEach(b => b.onclick = async () => { const msg = ["Ici, rien ne s'achète avec de l'argent. Juste avec de la patience.", "Toujours non.", "On t'a dit non.", "Tu insistes vraiment ?", "Bon, tiens, un succès pour la peine."];
    const r = await act("tcg2_troll"); if (r) toast(msg[Math.min(msg.length - 1, (ST.troll || 1) - 1)]); });
}

/* ---------- Tchat ---------- */
// Photo et nom cliquables, messages regroupés, séparateurs de jour, mentions, et cartes jointes (« je propose » / « je cherche »).
let CH = [], CH_T = null, CH_SEEN = 0, CH_ATT = null, CH_LAST = "";
try { CH_SEEN = +localStorage.getItem("oc-tcg2-chat") || 0; } catch (e) {}
function toggleChat(on) { $("#chat").hidden = !on; if (on) { loadChat(true); clearInterval(CH_T); CH_T = setInterval(loadChat, 4000); setTimeout(() => $("#chat-in").focus(), 50); } else { clearInterval(CH_T); CH_T = setInterval(peekChat, 30000); } }
const dayLabel = t => { const d = new Date(t), now = new Date(Date.now() + OFF), k = x => x.toDateString(); if (k(d) === k(now)) return "Aujourd'hui"; const y = new Date(now); y.setDate(y.getDate() - 1); if (k(d) === k(y)) return "Hier"; return d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }); };
function msgBody(t) {
  let h = esc(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener nofollow">$1</a>');
  if (ST && ST.name) { const me = esc(ST.name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); h = h.replace(new RegExp("@" + me + "\\b", "gi"), m => `<mark>${m}</mark>`); }
  return h;
}
async function loadChat(force) {
  const r = await SB.from("tcg2_chat").select("*").order("id", { ascending: false }).limit(100); if (r.error) return;
  const rows = (r.data || []).reverse(), sig = rows.map(m => m.id).join(",");
  if (!force && sig === CH_LAST) return; CH_LAST = sig; CH = rows;
  await names(CH.map(m => m.user_id));
  const l = $("#chat-list"), atEnd = force || l.scrollHeight - l.scrollTop - l.clientHeight < 80;
  let html = "", prev = null, day = "";
  CH.forEach(m => {
    const dl = dayLabel(m.created_at); if (dl !== day) { day = dl; html += `<div class="ch-day"><span>${esc(dl)}</span></div>`; prev = null; }
    const grouped = prev && prev.user_id === m.user_id && Date.parse(m.created_at) - Date.parse(prev.created_at) < 5 * 60000 && !m.card && !prev.card;
    const who = NAMES[m.user_id] || { name: m.name }, mine = m.user_id === UID, c = m.card && BY[m.card];
    const mention = ST && ST.name && new RegExp("@" + ST.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "i").test(m.body);
    html += `<div class="msg${grouped ? " grp" : ""}${mine ? " mine" : ""}${mention && !mine ? " ment" : ""}">
      ${grouped ? `<span class="m-av"></span>` : `<a class="m-av" href="#joueur/${esc(m.user_id)}" data-go>${who.avatar ? `<img src="${esc(src(who.avatar))}" alt="" loading="lazy" onerror="this.remove()">` : ""}<span>${esc(ini(who.name || m.name))}</span></a>`}
      <div class="m-b">${grouped ? "" : `<div class="m-h"><a href="#joueur/${esc(m.user_id)}" data-go>${esc(who.name || m.name)}</a><time>${new Date(m.created_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</time>${mine || (ST && ST.admin) ? `<button class="del" data-del="${m.id}" title="Supprimer">×</button>` : ""}</div>`}
        <div class="m-t">${msgBody(m.body)}${grouped && (mine || (ST && ST.admin)) ? `<button class="del" data-del="${m.id}" title="Supprimer">×</button>` : ""}</div>
        ${c ? `<div class="m-card ${m.kind}"><span class="m-k">${m.kind === "offer" ? "Propose" : "Recherche"}</span><div class="m-c" data-k="${esc(c.k)}">${cardHTML(c)}</div>
          <div class="m-ca"><b>${esc(c.d.n)}</b><small>${gem(c.r)} ${RAR[c.r]}${OWN[c.k] ? ` · tu l'as ×${OWN[c.k]}` : " · tu ne l'as pas"}</small>
          ${mine ? "" : m.kind === "offer" ? `<button class="btn xs" data-trade="${esc(m.user_id)}" data-want="${esc(c.k)}">Proposer un échange</button>` : OWN[c.k] ? `<button class="btn green xs" data-trade="${esc(m.user_id)}" data-give="${esc(c.k)}">Je l'ai ! Proposer</button>` : ""}</div></div>` : ""}
      </div></div>`;
    prev = m;
  });
  l.innerHTML = html || `<p class="muted" style="padding:14px">Personne n'a encore écrit. Lance la discussion !</p>`;
  if (atEnd) l.scrollTop = l.scrollHeight;
  const last = CH.length ? CH[CH.length - 1].id : 0; if (last > CH_SEEN) { CH_SEEN = last; try { localStorage.setItem("oc-tcg2-chat", last); } catch (e) {} } $("#chat-dot").hidden = true;
  $$("[data-del]", l).forEach(b => b.onclick = async () => { try { await rpc("tcg2_chat_delete", { msg: +b.dataset.del }); loadChat(true); } catch (e) { toast(e.message, "err"); } });
  $$(".m-c", l).forEach(x => x.onclick = () => openCard(x.dataset.k, { other: true }));
  $$("[data-go]", l).forEach(a => a.onclick = () => { if (innerWidth < 700) toggleChat(false); });
  $$("[data-trade]", l).forEach(b => b.onclick = () => { const p = NAMES[b.dataset.trade] || {}; if (innerWidth < 700) toggleChat(false);
    tradeForm({ user_id: b.dataset.trade, name: p.name || "ce joueur", avatar: p.avatar }, { want: b.dataset.want, give: b.dataset.give }); });
  $$(".m-h a, .m-av", l).forEach(a => a.addEventListener("contextmenu", e => { e.preventDefault(); const i = $("#chat-in"); i.value = (i.value ? i.value + " " : "") + "@" + ((NAMES[a.getAttribute("href").split("/")[1]] || {}).name || "") + " "; i.focus(); }));
}
async function peekChat() { try { const r = await SB.from("tcg2_chat").select("id").gt("id", CH_SEEN).limit(99); const n = (r.data || []).length; const d = $("#chat-dot"); d.hidden = !n; d.textContent = n > 9 ? "9+" : n || ""; } catch (e) {} }
function drawAtt() { const box = $("#chat-att"); const c = CH_ATT && BY[CH_ATT.k];
  box.hidden = !c; if (!c) { box.innerHTML = ""; return; }
  box.innerHTML = `<span class="m-k ${CH_ATT.kind}">${CH_ATT.kind === "offer" ? "Je propose" : "Je cherche"}</span>${gem(c.r)}<b>${esc(c.d.n)}</b><button type="button" class="del" id="att-x" title="Retirer">×</button>`;
  $("#att-x").onclick = () => { CH_ATT = null; drawAtt(); }; }
function pickForChat(kind) {
  const pool = kind === "offer" ? Object.keys(OWN).filter(k => BY[k]).map(k => BY[k]) : CARDS.filter(c => !OWN[c.k]);
  const box = modal(`<h2>${kind === "offer" ? "Quelle carte proposes-tu ?" : "Quelle carte cherches-tu ?"}</h2>
    <p class="muted">${kind === "offer" ? "Parmi tes cartes (doublons en premier)." : "Parmi les cartes qui te manquent."}</p>
    <input class="in" id="pk-q" placeholder="Chercher une carte" autocomplete="off" style="margin-bottom:10px"><div class="picker"><div class="grid" id="pk-g"></div></div>`);
  const draw = q => { const nq = norm(q).trim();
    const l = pool.filter(c => !nq || c.s.includes(nq)).sort((a, b) => kind === "offer" ? (OWN[b.k] > 1) - (OWN[a.k] > 1) || RI(b.r) - RI(a.r) : (ST.wish.includes(b.k)) - (ST.wish.includes(a.k)) || RI(b.r) - RI(a.r)).slice(0, 90);
    $("#pk-g").innerHTML = l.map(c => `<div class="cell" data-k="${esc(c.k)}">${cardHTML(c)}${OWN[c.k] > 1 ? `<span class="cnt">×${OWN[c.k]}</span>` : ""}</div>`).join("") || `<div class="empty" style="grid-column:1/-1">Aucune carte.</div>`; };
  draw(""); let t; $("#pk-q").oninput = e => { clearTimeout(t); t = setTimeout(() => draw(e.target.value), 150); }; $("#pk-q").focus();
  $("#pk-g").onclick = e => { const c = e.target.closest(".cell"); if (!c) return; CH_ATT = { k: c.dataset.k, kind }; closeModal(); drawAtt(); $("#chat-in").focus(); };
}
$$("[data-attach]").forEach(b => b.onclick = () => pickForChat(b.dataset.attach));
$("#chat-btn").onclick = () => toggleChat($("#chat").hidden);
$("#chat-x").onclick = () => toggleChat(false);
$("#chat-form").onsubmit = async e => { e.preventDefault(); const i = $("#chat-in"), v = i.value.trim(); if (!v && !CH_ATT) return; i.disabled = true;
  try { await rpc("tcg2_chat_send", { body: v, card: CH_ATT ? CH_ATT.k : null, kind: CH_ATT ? CH_ATT.kind : null }); i.value = ""; CH_ATT = null; drawAtt(); await loadChat(true); }
  catch (err) { toast(err.message, "err"); } i.disabled = false; i.focus(); };

/* ---------- Admin ---------- */
async function renderAdmin() {
  if (!ST.admin) { location.hash = "camp"; return; }
  const cfg = (await SB.from("tcg2_config").select("*").eq("id", 1).maybeSingle()).data || {};
  V().innerHTML = `<div class="ptitle"><h1>Admin du TCG</h1></div><div class="cols adm">
    <section class="panel"><h2>Ouverture du jeu</h2><p>${cfg.open ? "<b>Le jeu est ouvert</b> à tous les joueurs connectés." : "<b>Le jeu est fermé.</b> Seuls les admins peuvent jouer (pour tester)."}</p>
      <div class="acts">${cfg.open ? `<button class="btn red" id="ad-close">Fermer le jeu</button>` : `<button class="btn green" id="ad-open">Ouvrir le jeu à tous</button>`}</div>
      <p class="small muted">Avant d'ouvrir : mets le catalogue à jour, puis efface les parties de test (en bas).</p></section>
    <section class="panel"><h2>Catalogue</h2><p>${nf(CARDS.length)} cartes en jeu. Le catalogue se calcule à partir du wiki actuel (joueurs, ORGs, saisons ; Survisland n'y est pas), avec les mêmes règles de rareté qu'avant. Les cartes que tu as retirées à la main restent retirées.</p>
      <div class="acts"><button class="btn blue" id="ad-cat">Mettre à jour depuis le wiki</button></div><p class="small" id="ad-cat-s"></p></section>
    <section class="panel"><h2>Demandes de retrait</h2><div id="ad-opt" class="list"><p class="muted">Chargement…</p></div></section>
    <section class="panel"><h2>Tests</h2>
      <div class="row"><span>Prochain booster : une carte</span><select class="in" id="ad-force" style="width:auto"><option value="">au hasard</option>${LAD.map(r => `<option value="${r}" ${ST.force_r === r ? "selected" : ""}>${RAR[r]}</option>`).join("")}</select><span class="small muted">garantie (pour toi seulement)</span></div>
      <div class="acts"><button class="btn wood sm" id="ad-boost">Me donner des boosters et 1 000 coquillages</button><button class="btn wood sm" id="ad-reset">Remettre ma partie à zéro</button></div>
      <div class="sp"></div><h2>Avant la réouverture</h2><div class="warnbox">Efface toutes les parties (cartes, coquillages, échanges, marché, tchat). Le catalogue est gardé. Irréversible.</div>
      <div class="row"><input class="in grow" id="ad-wipe-t" placeholder="Écris TOUT EFFACER"><button class="btn red" id="ad-wipe">Effacer</button></div></section></div>`;
  const re = async () => { await loadAll(); renderAdmin(); };
  if ($("#ad-open")) $("#ad-open").onclick = async () => { if (confirm("Ouvrir le TCG à tous les joueurs connectés ?") && await act("tcg2_admin_open", { on_off: true })) { toast("Le jeu est ouvert."); renderAdmin(); } };
  if ($("#ad-close")) $("#ad-close").onclick = async () => { if (await act("tcg2_admin_open", { on_off: false })) { toast("Le jeu est fermé aux joueurs."); renderAdmin(); } };
  $("#ad-force").onchange = async e => { if (await act("tcg2_admin_force", { rarity: e.target.value || null })) toast(e.target.value ? `Ton prochain booster contiendra une carte ${RAR[e.target.value].toLowerCase()}.` : "Garantie annulée."); };
  $("#ad-boost").onclick = async () => { if (await act("tcg2_admin_boost")) toast("C'est cadeau."); };
  $("#ad-reset").onclick = async () => { if (confirm("Remettre ta partie à zéro ?") && await act("tcg2_admin_reset", { uid: UID })) { toast("Partie remise à zéro."); await re(); } };
  $("#ad-wipe").onclick = async () => { const t = $("#ad-wipe-t").value.trim(); if (t !== "TOUT EFFACER") { toast("Écris exactement TOUT EFFACER.", "err"); return; }
    if (confirm("Effacer TOUTES les parties ? Irréversible.") && await act("tcg2_admin_wipe", { confirm: t })) { toast("Toutes les parties sont effacées."); await re(); } };
  $("#ad-cat").onclick = syncCatalogue;
  // Demandes de retrait (envoyées depuis la page du TCG fermé). Rien n'est retiré automatiquement : c'est l'admin qui décide, à la main.
  const [tk, rm] = await Promise.all([SB.from("tickets").select("id,data,status,created_at").eq("data->>tcgOptOut", "true").order("created_at", { ascending: false }).limit(200),
    SB.from("tcg2_cards").select("k,player_id,d").eq("removed", true).limit(1000)]);
  const gone = {}; (rm.data || []).forEach(c => { const id = c.player_id || c.k; (gone[id] = gone[id] || { n: 0, name: c.d && c.d.n, k: c.k }).n++; });
  const seen = new Set(), reqs = (tk.data || []).filter(t => t.data && t.data.playerId && !seen.has(t.data.playerId) && seen.add(t.data.playerId));
  const nm = id => { const c = BY["J:" + id] || BY["S:" + id]; return c ? c.d.n : (gone[id] && gone[id].name) || ((reqs.find(t => t.data.playerId === id) || {}).data?.message?.match(/« (.*?) »/)?.[1]) || id; };
  const todo = reqs.filter(t => !gone[t.data.playerId]);
  $("#ad-opt").innerHTML = `<p class="small muted" style="margin:0 0 8px">Rien n'est retiré automatiquement. Vérifie la demande (Discord), puis retire les cartes à la main. Les joueurs qui les avaient sont remboursés en coquillages. Pour retirer une seule carte : ouvre-la, bouton « Retirer du jeu ».</p>`
    + (todo.length ? todo.map(t => `<div class="item"><div class="txt"><b>${esc(nm(t.data.playerId))}</b><small>Discord : ${esc(t.data.discord || "?")} · ${ago(t.created_at)}${t.data.anonymous ? " · sans compte" : ""}</small></div><button class="btn red xs" data-opt="${esc(t.data.playerId)}">Retirer ses cartes</button></div>`).join("") : `<p class="muted">Aucune demande en attente.</p>`)
    + `<details style="margin-top:10px"><summary class="small">Cartes retirées (${Object.keys(gone).length})</summary><div class="list" style="margin-top:8px">${Object.entries(gone).map(([id, g]) => `<div class="item"><div class="txt"><b>${esc(nm(id))}</b><small>${plural(g.n, "carte")}</small></div><button class="btn wood xs" ${g.n === 1 && !BY["J:" + id] && g.k ? `data-unk="${esc(g.k)}"` : `data-unopt="${esc(id)}"`}>Remettre dans le jeu</button></div>`).join("")}</div></details>`;
  $$("[data-opt]").forEach(b => b.onclick = async () => { if (!confirm(`Retirer toutes les cartes de ${nm(b.dataset.opt)} du TCG ?`)) return; b.disabled = true; const r = await act("tcg2_admin_optout", { pid: b.dataset.opt, refuse: true }); if (r) { toast(`Cartes retirées (${r.cards}). Les joueurs qui les avaient sont remboursés.`); await re(); } else b.disabled = false; });
  $$("[data-unopt]").forEach(b => b.onclick = async () => { if (!confirm("Remettre ces cartes dans le TCG ?")) return; if (await act("tcg2_admin_optout", { pid: b.dataset.unopt, refuse: false })) { toast("Cartes remises dans le jeu."); await re(); } });
  $$("[data-unk]").forEach(b => b.onclick = async () => { if (await act("tcg2_admin_remove", { key: b.dataset.unk, refuse: false })) { toast("Carte remise dans le jeu."); await re(); } });
}
async function syncCatalogue() {
  const s = $("#ad-cat-s"), b = $("#ad-cat"); b.disabled = true;
  try {
    s.textContent = "Lecture du wiki…";
    if (!window.TCG_CATALOGUE) await new Promise((ok, ko) => { const sc = document.createElement("script"); sc.src = "/tcg-files/catalogue.js?v=2"; sc.onload = ok; sc.onerror = ko; document.head.appendChild(sc); });
    const get = async (t, from) => { const r = await fetch(`/api/data?t=${t}&from=${from}`); if (!r.ok) throw new Error("wiki " + t); return r.json(); };
    // Raretés choisies à la main dans l'ancien jeu (mêmes règles qu'avant). Aucun retrait automatique : les retraits se font à la main.
    const ovr = {}; try { const r = await SB.from("tcg_rarity").select("card,rarity,updated_at"); (r.data || []).forEach(x => { if (Date.parse(x.updated_at) >= Date.parse("2026-11-21T09:15:00Z")) ovr[x.card] = x.rarity; }); } catch (e) {}
    const rows = await window.TCG_CATALOGUE.build(get, new Set(), window.TCG_SPECIAL || [], ovr);
    // Images choisies dans l'ancien jeu (table tcg_art) : reprises, sauf si une image a été choisie depuis dans le nouveau jeu.
    try { const r = await SB.from("tcg_art").select("card,url"); const art = {}; (r.data || []).forEach(x => { if (/^https:\/\//.test(x.url)) art[x.card] = x.url; }); rows.forEach(c => { if (art[c.k]) c.art = art[c.k]; }); } catch (e) {}
    const sync = "c" + Date.now().toString(36);
    for (let i = 0; i < rows.length; i += 1500) { s.textContent = `Envoi : ${nf(Math.min(rows.length, i + 1500))} / ${nf(rows.length)} cartes…`; await rpc("tcg2_admin_cards", { rows: rows.slice(i, i + 1500), sync }); }
    const r = await rpc("tcg2_admin_cards_done", { sync });
    s.textContent = `Catalogue à jour : ${nf(r.active)} cartes en jeu${r.removed ? `, ${nf(r.removed)} retirées (remboursées)` : ""}.`;
    await loadAll();
  } catch (e) { s.textContent = "Échec : " + e.message; }
  b.disabled = false;
}

/* ---------- Sons (synthétisés, aucun fichier) ---------- */
const SFX = (() => { let ctx = null, out = null, on = true; try { on = localStorage.getItem("oc-tcg-sound") !== "0"; } catch (e) {}
  const ac = () => { if (!ctx && navigator.userActivation && !navigator.userActivation.hasBeenActive) return null; if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); out = ctx.createGain(); out.gain.value = .5; out.connect(ctx.destination); } catch (e) { return null; } } if (ctx.state === "suspended") ctx.resume(); return ctx; };
  const tone = (f, d, o = {}) => { if (!on) return; const c = ac(); if (!c) return; const t = c.currentTime + (o.at || 0), osc = c.createOscillator(), v = c.createGain();
    osc.type = o.type || "triangle"; osc.frequency.setValueAtTime(f, t); if (o.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, f * o.slide), t + d);
    v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(o.g || .06, t + .01); v.gain.exponentialRampToValueAtTime(.0001, t + d); osc.connect(v).connect(out); osc.start(t); osc.stop(t + d + .05); };
  let nb = null; const noise = (d, o = {}) => { if (!on) return; const c = ac(); if (!c) return; const t = c.currentTime + (o.at || 0);
    if (!nb) { nb = c.createBuffer(1, c.sampleRate, c.sampleRate); const a = nb.getChannelData(0); for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1; }
    const s = c.createBufferSource(); s.buffer = nb; const f = c.createBiquadFilter(); f.type = o.ft || "bandpass"; f.frequency.setValueAtTime(o.f0 || 1500, t); if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + d);
    const v = c.createGain(); v.gain.setValueAtTime(o.g || .1, t); v.gain.exponentialRampToValueAtTime(.0001, t + d); s.connect(f).connect(v).connect(out); s.start(t); s.stop(t + d + .05); };
  const chord = (fs, o = {}) => fs.forEach((f, i) => tone(f, o.d || .6, { g: o.g || .045, at: (o.at || 0) + i * (o.step || .07) }));
  return { get on() { return on; }, set(v) { on = v; try { localStorage.setItem("oc-tcg-sound", v ? "1" : "0"); } catch (e) {} },
    tear() { noise(.35, { g: .16, f0: 1000, f1: 6000 }); },
    step(i) { tone(262 * Math.pow(1.26, i), .35, { g: .05 + i * .01, type: "triangle" }); tone(524 * Math.pow(1.26, i), .25, { g: .02, type: "sine", at: .04 }); if (i >= 4) noise(.4, { g: .06, f0: 200, f1: 90, ft: "lowpass" }); },
    hush() { tone(110, 1, { g: .08, type: "sine", slide: .5 }); },
    secret() { [523, 659, 784, 988, 1175, 1319, 1568, 2093].forEach((f, i) => tone(f, .9, { g: .045, at: i * .08, type: i % 2 ? "sine" : "triangle" })); tone(65, 2, { g: .14, type: "sine" }); noise(1.2, { g: .05, f0: 3000, f1: 9000, ft: "highpass", at: .3 }); }, rumble() { noise(.7, { g: .05, f0: 150, f1: 300, ft: "lowpass" }); }, flip() { noise(.14, { g: .07, f0: 900, f1: 3500 }); }, swipe() { noise(.18, { g: .05, f0: 2500, f1: 600 }); },
    coin() { tone(1318, .09, { type: "square", g: .022 }); tone(1760, .16, { type: "square", g: .022, at: .07 }); }, ach() { chord([523, 659, 784, 1046], { step: .09 }); },
    reveal(r) { const i = RI(r); if (i <= 1) return tone(i ? 660 : 520, .12, { g: .03 }); if (i === 2) return chord([880, 1318], { step: .05 });
      if (i === 3) return chord([659, 784, 1046], { d: .8 }); if (i === 4) { chord([523, 784, 1046, 1318], { d: 1.2 }); tone(130, .9, { g: .08, type: "sine" }); return; }
      chord([440, 659, 880, 1046, 1318], { d: 1.6, step: .08, g: .05 }); tone(55, 1.4, { g: .12, type: "sine", slide: .6 }); } }; })();

/* ---------- Démarrage ---------- */
async function loadAll() { await loadCatalogue(); const h = await rpc("tcg2_hello"); apply(h, true); await loadOwned(); return h; }
async function pollTrades() { try { const r = await SB.from("tcg2_trades").select("id", { count: "exact", head: true }).eq("recipient", UID).eq("status", "pending"); $("#tab-tr").hidden = !r.count; } catch (e) {} }
async function start() {
  if (!SB) { V().innerHTML = `<div class="gate"><h1>Oups</h1><p>Le jeu n'a pas pu démarrer. <a href="/tcg">Recharger</a></p></div>`; return; }
  if (!UID) { V().innerHTML = `<div class="gate"><div class="boot-pack" style="margin:0 auto 20px"></div><h1>ORG-Central TCG</h1><p>Collectionne les joueurs, les ORGs et les saisons du wiki. Connecte-toi sur ORG-Central avec Discord pour jouer : ta partie est la même sur ordinateur et sur téléphone.</p><p><a class="btn" href="/">Se connecter sur ORG-Central</a></p></div>`; return; }
  let h; try { h = await loadAll(); }
  catch (e) { V().innerHTML = `<div class="gate"><h1>${/fermé/i.test(e.message) ? "Le TCG est fermé" : "Oups"}</h1><p>${esc(e.message)}</p><p><a class="btn wood" href="/">Retour sur ORG-Central</a></p></div>`; return; }
  $("#hud").hidden = false; $("#tabs").hidden = false; $("#chat-btn").hidden = false;
  if (!location.hash) location.hash = "camp";
  await route(); events(h.events);
  pollTrades(); setInterval(pollTrades, 60000); peekChat(); CH_T = setInterval(peekChat, 30000);
  // Si une autre fenêtre a joué entre-temps, on se remet à jour en revenant sur l'onglet.
  document.addEventListener("visibilitychange", async () => { if (document.hidden || BUSY) return; try { apply(await rpc("tcg2_hello"), true); await loadOwned(); if (["camp", "collection"].includes(page())) route(); } catch (e) {} });
}
start();
})();
