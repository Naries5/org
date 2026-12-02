// Catalogue du TCG, calculé à partir des données publiques du wiki (/api/data).
// Utilisé par les admins (bouton « Mettre à jour le catalogue ») : le résultat est envoyé à la base (tcg2_admin_cards).
// Raretés : score de carrière (participations, classements, victoires, host), pondéré par le type et la taille des saisons.
"use strict";
(function (root) {
  const norm = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const N = t => norm(t).replace(/[^a-z0-9]/g, "");
  const hostNames = h => String(h || "").split(/\s*(?:,|&|\/|\+|\bet\b|\n)\s*/i).map(x => x.trim()).filter(Boolean);

  async function fetchAll(get) {
    const one = async t => { const rows = []; let from = 0; while (from != null) { const j = await get(t, from); rows.push(...(j.rows || [])); from = j.next; } return rows; };
    const [OR, SR, PR] = await Promise.all(["orgs", "seasons", "players"].map(one));
    return { OR, SR, PR };
  }

  // Même lecture du wiki que l'ancien jeu : participations, victoires, meilleur classement.
  function shape({ OR, SR, PR }) {
    const orgs = {}, players = {}; OR.forEach(o => orgs[o.id] = o.data || {}); PR.forEach(p => players[p.id] = p.data || {});
    const isTO = o => !!o && (o.concept === "taupe" || N(o.name) === "quiestlataupe");
    const tW = (s, o) => { if (!isTO(o)) return false; if (typeof s.taupeWins === "boolean") return s.taupeWins; return String(s.number) === "4" && N(o.name) === "quiestlataupe"; };
    const isTC = (o, c) => isTO(o) && (c.role === "taupe" || c.isMole === true || /^taupe\b/i.test(String(c.note || "").trim()));
    const winners = s => { const o = orgs[s.orgId], cast = s.cast || []; const l = tW(s, o) ? cast.filter(c => isTC(o, c)) : cast.filter(c => !isTC(o, c) && c.place === 1); return new Set(l.map(c => c.playerId).filter(Boolean)); };
    const DQ = /^\s*(disqualif|dq\b|exclu)|\(dq\)/i;
    const part = {}, wins = {};
    // Évènements fun (troll, bonus…) : des cartes, mais rien dans les stats des joueurs ni dans le calcul des raretés.
    const funP = {};
    SR.forEach(se => { const s = se.data || {}, w = winners(s); (s.cast || []).forEach(c => { const p = c.playerId; if (!players[p]) return; if (s.fun === true) { funP[p] = 1; return; } part[p] = (part[p] || 0) + 1; if (w.has(p)) wins[p] = (wins[p] || 0) + 1; }); });
    const hasS = new Set(SR.map(se => (se.data || {}).orgId));
    const oids = [...Object.keys(orgs).filter(o => hasS.has(o)), ...Object.keys(orgs).filter(o => !hasS.has(o))], oi = {}; oids.forEach((o, i) => oi[o] = i);
    const num = s => { const v = parseFloat(s.number); return isNaN(v) ? 0 : v; };
    const Ss = SR.slice().sort((a, b) => { const x = N((orgs[(a.data || {}).orgId] || {}).name || "zz"), y = N((orgs[(b.data || {}).orgId] || {}).name || "zz"); return x < y ? -1 : x > y ? 1 : num(a.data || {}) - num(b.data || {}); });
    const si = {}; Ss.forEach((se, i) => si[se.id] = i);
    const pids = Object.keys(players).filter(p => part[p] > 0 || funP[p]).sort((a, b) => { const x = N(players[a].pseudo), y = N(players[b].pseudo); return x < y ? -1 : x > y ? 1 : 0; }), pi = {}; pids.forEach((p, i) => pi[p] = i);
    const best = {}, top5 = {}, porgs = {}, parts = [];
    Ss.forEach(se => { const s = se.data || {}, fun = s.fun === true; (s.cast || []).forEach(c => { const p = c.playerId; if (!(p in pi)) return; const pl = c.place, dq = DQ.test(String(c.note || "")), ok = Number.isInteger(pl);
      if (fun) { parts.push([pi[p], si[se.id], ok ? pl : null, dq ? 1 : 0, c.sAvatar || "", 1]); return; }
      if (ok) { if (best[p] == null || pl < best[p]) best[p] = pl; if (pl <= 5 && !dq) top5[p] = (top5[p] || 0) + 1; }
      (porgs[p] = porgs[p] || new Set()).add(s.orgId); parts.push([pi[p], si[se.id], ok ? pl : null, dq ? 1 : 0, c.sAvatar || ""]); }); });
    const ns = {}; SR.forEach(se => { if ((se.data || {}).fun === true) return; const o = (se.data || {}).orgId; ns[o] = (ns[o] || 0) + 1; });
    return {
      orgs: oids.map(o => ({ id: o, n: orgs[o].name || "?", l: orgs[o].logo || "", f: orgs[o].format || "", pf: orgs[o].platform || "", ns: ns[o] || 0, h: orgs[o].hosts || "" })),
      seasons: Ss.map(se => { const s = se.data || {}; return { id: se.id, o: oi[s.orgId] ?? -1, n: s.number, t: s.title || "", l: s.logo || "", st: s.status,
        w: [...winners(s)].filter(x => x in pi).map(x => pi[x]).sort((a, b) => a - b), c: (s.cast || []).filter(c => c.playerId in pi).length,
        y: String(s.start || s.end || "").slice(0, 4), d: String(s.end || s.start || "").slice(0, 10), x: s.external ? 1 : 0, f: s.fun === true ? 1 : 0, cn: s.customName || "" }; }),
      players: pids.map(p => ({ id: p, n: players[p].pseudo || "?", a: players[p].avatar || "", p: part[p], w: wins[p] || 0, t: top5[p] || 0, b: best[p] ?? null, o: (porgs[p] || new Set()).size, g: players[p].ownerUid ? 1 : 0 })),
      parts
    };
  }

  // Raretés : score de carrière (voir l'ancien jeu, v4 du 21/11).
  const TIERS = ["C", "PC", "R", "E", "L", "M"], SCT = { M: 240, L: 100, E: 13 };
  const SC = { part: 10, place: 8, win: 25, host: 10, speed: .5, roblox: .6, orgM: 1.25, orgL: 1.12, recent: 1.15, rep: 3 };
  const partTier = pl => pl === 1 ? "L" : pl && pl <= 5 ? "R" : pl && pl <= 12 ? "PC" : "C";
  // ORG sans logo : on prend celui de sa saison en cours, sinon de sa dernière saison (comme l'ancien jeu).
  function orgFallback(d) {
    d.orgs.forEach((o, i) => { if (o.l) return; let best = null, sc = -1;
      d.seasons.forEach(se => { if (se.o !== i || !se.l) return; const v = (se.st === "en_cours" ? 1e6 : 0) + (+se.n || 0); if (v > sc) { sc = v; best = se.l; } });
      if (best) o.l = best; });
    return d;
  }
  function score(d) {
    const now = Date.now(), cut = now - 365 * 864e5, yr = new Date().getFullYear();
    const rk = d.orgs.map((o, i) => [o.ns || 0, i]).filter(x => x[0] > 0).sort((a, b) => b[0] - a[0]).map(x => x[1]);
    d.orgs.forEach((o, i) => { const j = rk.indexOf(i); o.r = j >= 0 && j < 10 ? "M" : j >= 10 && j < 25 ? "L" : "E"; });
    const recent = d.seasons.map(s => s.st === "en_cours" || (s.d ? Date.parse(s.d) >= cut : (s.y && +s.y >= yr)));
    const wt = d.seasons.map((s, si) => { const o = d.orgs[s.o] || {}; let w = o.f === "speed" ? SC.speed : 1; if (o.pf === "roblox") w *= SC.roblox;
      w *= o.r === "M" ? SC.orgM : o.r === "L" ? SC.orgL : 1; if (recent[si]) w *= SC.recent; return w; });
    const P = d.players; P.forEach(p => { p.det = { part: 0, place: 0, win: 0, host: 0 }; });
    const cnt = P.map(() => ({})), wc = P.map(() => ({})), hc = P.map(() => ({}));
    d.parts.forEach(x => { if (x[5]) return; const p = P[x[0]], s = d.seasons[x[1]], w = wt[x[1]];
      const k = cnt[x[0]][s.o] = (cnt[x[0]][s.o] || 0) + 1, rp = k <= SC.rep ? 1 : .5; p.det.part += SC.part * w * rp;
      const pl = x[2], n = s.c || 0; if (Number.isInteger(pl) && !x[3] && n > 1) p.det.place += SC.place * Math.max(0, 1 - (pl - 1) / (n - 1)) * w; });
    d.seasons.forEach((s, si) => (s.f ? [] : s.w || []).forEach(i => { if (!P[i]) return; const k = wc[i][s.o] = (wc[i][s.o] || 0) + 1;
      const size = Math.min(1.6, Math.max(.6, Math.sqrt((s.c || 14) / 14))); P[i].det.win += SC.win * size * wt[si] * (k === 1 ? 1 : .5); }));
    const byName = {}; P.forEach((p, i) => { byName[norm(p.n)] = i; });
    d.orgs.forEach((o, oi) => { const hs = hostNames(o.h).map(n => byName[norm(n)]).filter(i => i != null); if (!hs.length) return;
      d.seasons.forEach((s, si) => { if (s.o !== oi || s.f) return; hs.forEach(i => { const k = hc[i][oi] = (hc[i][oi] || 0) + 1; P[i].det.host += SC.host * wt[si] * (k <= SC.rep ? 1 : .5); }); }); });
    P.forEach(p => { p.sc = Math.round((p.det.part + p.det.place + p.det.win + p.det.host) * 10) / 10; });
    const ord = P.map((p, i) => i).filter(i => P[i].p > 0).sort((a, b) => P[b].sc - P[a].sc);
    P.forEach(p => { p.r = ""; p.rank = null; });
    ord.forEach((i, k) => { const p = P[i]; p.rank = k + 1; p.r = p.sc >= SCT.M ? "M" : p.sc >= SCT.L ? "L" : p.sc >= SCT.E ? "E" : "R"; });
    return d;
  }

  // Lignes envoyées à la base. opt : fiches à exclure (vide : les retraits se font à la main dans l'admin). ovr : raretés choisies à la main.
  function rows(d, opt, special, ovr) {
    const P = d.players, S = d.seasons, O = d.orgs, out = [];
    const sName = s => s.f ? `${(O[s.o] || {}).n || "?"} · ${s.cn || "Évènement fun"}` : `${(O[s.o] || {}).n || "?"} S${s.n}`;
    const pk = (a, b) => P[b].w - P[a].w || P[b].p - P[a].p || norm(P[a].n).localeCompare(norm(P[b].n));
    const byR = { M: [], L: [], E: [], R: [] };
    P.forEach((p, i) => { if (p.r && byR[p.r] && !opt.has(p.id)) byR[p.r].push(i); });
    const pj = (i, r) => { const p = P[i]; return { k: "J:" + p.id, r, t: "J", pl: p.id, d: { n: p.n, a: p.a, p: p.p, w: p.w, t: p.t, b: p.b, o: p.o, rank: p.rank } }; };
    const oj = (i, r) => { const o = O[i]; return { k: "O:" + o.id, r, t: "O", og: o.id, d: { n: o.n, a: o.l, ns: o.ns, f: o.f, pf: o.pf } }; };
    for (const r of ["M", "L", "E"]) { byR[r].sort(pk).forEach(i => out.push(pj(i, r))); O.forEach((o, i) => { if ((o.r || "E") === r) out.push(oj(i, r)); }); }
    byR.R.sort(pk).forEach(i => out.push(pj(i, "R")));
    S.forEach(s => { const o = O[s.o] || {}; out.push({ k: "R:" + s.id, r: "R", t: "R", og: o.id, se: s.id,
      d: { n: s.t || sName(s), s: sName(s), o: o.n, a: s.l || o.l, y: s.y, c: s.c, w: s.w.map(i => P[i] && P[i].n).filter(Boolean), st: s.st, fun: s.f } }); });
    d.parts.forEach(x => { const p = P[x[0]], s = S[x[1]], o = O[s.o] || {}; if (opt.has(p.id)) return;
      const pl = !x[3] && x[2] ? x[2] : 0; let t = TIERS.indexOf(partTier(pl)); if (o.f === "speed" || o.pf === "roblox") t = Math.max(0, t - 1); if (x[5]) t = Math.max(0, t - 1);
      out.push({ k: "P:" + s.id + ":" + p.id, r: TIERS[t], t: "P", pl: p.id, se: s.id, og: o.id,
        d: { n: p.n, a: x[4] || p.a, s: sName(s), st: s.t, o: o.n, l: s.l || o.l, pl: x[2], dq: x[3], c: s.c, x: s.x, win: s.w.includes(x[0]) ? 1 : 0, fun: x[5] ? 1 : 0 } }); });
    (special || []).forEach(x => out.push({ k: "X:" + x.id, r: "M", t: "X", d: { n: x.n, ty: x.ty, txt: x.txt } }));
    const ord = { M: 0, L: 1, E: 2, R: 3, PC: 4, C: 5 }; out.sort((a, b) => ord[a.r] - ord[b.r]);
    const total = out.length; out.forEach((c, k) => { c.no = `${String(k + 1).padStart(4, "0")}/${total}`; });
    // Cartes secrètes : les joueurs reliés à un compte du site, version brillante.
    const sec = []; ["M", "L", "E", "R"].forEach(r => byR[r].forEach(i => { if (P[i].g) { const c = pj(i, "S"); c.k = "S:" + P[i].id; c.d.base = r; sec.push(c); } }));
    sec.forEach((c, k) => { c.no = `SEC ${String(k + 1).padStart(3, "0")}/${sec.length}`; });
    out.push(...sec);
    (ovr ? Object.keys(ovr) : []).forEach(k => { const c = out.find(x => x.k === k); if (c && c.r !== "S" && ovr[k] !== c.r) { c.d.auto = c.r; c.r = ovr[k]; } });
    const seen = new Set(); return out.filter(c => !seen.has(c.k) && seen.add(c.k));
  }

  async function build(get, opt, special, ovr) { return rows(score(orgFallback(shape(await fetchAll(get)))), opt || new Set(), special, ovr); }
  root.TCG_CATALOGUE = { build, shape, score, rows };
  if (typeof module !== "undefined") module.exports = root.TCG_CATALOGUE;
})(typeof window !== "undefined" ? window : globalThis);
