(function(){
"use strict";
const STATUS={
  annoncee:{l:"Annoncée",c:"st-ann"},
  inscriptions:{l:"Inscriptions ouvertes",c:"st-ins"},
  en_cours:{l:"En cours",c:"st-live"},
  terminee:{l:"Terminée",c:"st-done"}
};
const FORMATS={long:"Format long",speed:"Speed"};
const CONCEPTS={survivor:"Survivor / Koh-Lanta",diable:"À l'épreuve du Diable",traitres:"Les Traîtres",sequester:"Sequester",cinquante:"Les Cinquante",taupe:"Qui est la Taupe ?",autre:"Autre jeu"};
const CONCEPT_NOVOTES=new Set(["taupe","cinquante"]);
function conceptLabel(o){return o&&o.concept?(o.concept==="autre"&&o.conceptOther?o.conceptOther:CONCEPTS[o.concept]||""):"";}
function orgHasVotes(o){return !(o&&o.noVotes);}
function isTaupeOrg(o){return !!o&&(o.concept==="taupe"||norm(o.name||"").replace(/[?!]/g,"").trim()==="qui est la taupe");}
function isTaupeCast(s,c){return isTaupeOrg(org(s.orgId))&&!!c&&(c.role==="taupe"||c.isMole===true||/^taupe\b/i.test(String(c.note||"").trim()));}
function hasVoteMechanic(s){const o=org(s.orgId)||{};return !isTaupeOrg(o)&&orgHasVotes(o);}
function rankedContestants(s){return (s.cast||[]).filter(c=>!isTaupeCast(s,c));}
// Une taupe peut remporter la saison sans figurer dans le classement des enquêteurs.
function taupeWins(s){
 const o=s&&org(s.orgId);
 if(!isTaupeOrg(o))return false;
 if(typeof s.taupeWins==="boolean")return s.taupeWins;
 return Number(s.number)===4&&norm(o.name||"").replace(/[?!]/g,"").trim()==="qui est la taupe";
}
function isSeasonWinner(s,c){return !!c&&winnersOf(s).includes(c.playerId);}
const PLATFORMS={discord:"Discord",minecraft:"Minecraft",roblox:"Roblox",autre:"Autre plateforme"};
const AWARD_IDEAS=["Meilleur joueur","Fan favori","Meilleur stratège","Meilleur confessionnal","Meilleur move","Meilleure épreuve","Révélation de la saison","Meilleur duo","Meilleur jury"];
const PATHMODE=/^https?:$/.test(location.protocol);
/* ---------- mouvement : transitions de page, défilement mémorisé ---------- */
const reduceMotion=window.matchMedia("(prefers-reduced-motion: reduce)");
const scrollPos={};
if("scrollRestoration" in history)history.scrollRestoration="manual";
/* Profondeur des pages : aller plus loin glisse depuis la droite, revenir glisse depuis la gauche */
const DEPTH={accueil:0,org:2,saison:3,joueur:3};
function pageOf(r){r=String(r||"accueil");const i=r.indexOf("-");return i<0?r:r.slice(0,i);}
function depthOf(r){const p=pageOf(r);return p in DEPTH?DEPTH[p]:1;}
function withTransition(fn,from,to){
  if(document.startViewTransition&&!reduceMotion.matches&&!document.hidden){
    const a=depthOf(from),b=depthOf(to);document.documentElement.dataset.vt=b>a?"fwd":b<a?"back":"";
    try{const t=document.startViewTransition(fn);t.finished.finally(()=>{document.documentElement.dataset.vt="";});return;}catch(e){}}
  fn();
}
const ROUTE_PAGES=new Set(["presence","clics","accueil","orgs","saisons","org","saison","joueurs","joueur","annonces","admin","journal","tickets","calendrier","contribuer","social","moi","merci","guide","legal","qualite","comptes","palmares"]);
function isRoute(r){r=String(r||"");const i=r.indexOf("-");return ROUTE_PAGES.has(i<0?r:r.slice(0,i));}
function routePath(r){r=String(r||"");if(!r||r==="accueil")return "/";const i=r.indexOf("-");return i<0?"/"+r:"/"+r.slice(0,i)+"/"+encodeURIComponent(r.slice(i+1));}
function routeStr(){const h=decodeURIComponent(location.hash.slice(1));if(h&&!/access_token=/.test(h))return h;
  if(PATHMODE){const p=location.pathname.replace(/^\/+|\/+$/g,"");if(p&&p!=="index.html"){const parts=p.split("/");return decodeURIComponent(parts[0]+(parts.length>1?"-"+parts.slice(1).join("/"):""));}}
  return "accueil";}
function normalizeUrl(){if(!PATHMODE)return;const h=decodeURIComponent(location.hash.slice(1));if(h&&isRoute(h))history.replaceState(history.state,"",routePath(h)+location.search);}
function goRoute(r){if(PATHMODE){withTransition(()=>{history.pushState(null,"",routePath(r));render();window.scrollTo(0,0);},routeStr(),r);}else location.hash=r;}
function linkify(root){if(!PATHMODE||!root||!root.querySelectorAll)return;root.querySelectorAll('a[href^="#"]').forEach(a=>{const r=decodeURIComponent(a.getAttribute("href").slice(1));if(r&&isRoute(r)){a.setAttribute("href",routePath(r));a.dataset.r=r;}});}
// Liens d'invitation Discord (où qu'ils soient : inscriptions, annonces, sites) : réservés aux comptes connectés et non bannis.
const DISCORD_INV=/^https?:\/\/(www\.)?(discord\.gg|discord\.me|dsc\.gg|discord(app)?\.com\/invite)\//i;
function gateDiscord(root){if(!root||!root.querySelectorAll)return;const ok=typeof S!=="undefined"&&S.me&&!S.banned;if(ok)return;
  const list=root.matches&&root.matches("a[href]")?[root]:root.querySelectorAll("a[href]");
  list.forEach(a=>{const h=a.getAttribute("href")||"";if(!DISCORD_INV.test(h))return;a.removeAttribute("href");a.removeAttribute("target");a.dataset.dgate="1";a.setAttribute("role","button");a.tabIndex=0;
    a.title=S.banned?"Indisponible pour ton compte":"Connecte-toi avec Discord pour rejoindre";
    if(/^https?:\/\//i.test((a.textContent||"").trim()))a.textContent=S.banned?"Lien Discord indisponible":"Lien Discord (connecte-toi pour le voir)";});}
new MutationObserver(ms=>{for(const m of ms)for(const n of m.addedNodes){if(n.nodeType===1)gateDiscord(n);}}).observe(document.documentElement,{childList:true,subtree:true});
document.addEventListener("click",e=>{const a=e.target.closest&&e.target.closest("[data-dgate]");if(!a)return;e.preventDefault();e.stopPropagation();if(S.banned)toast("Ton compte ne peut pas rejoindre de Discord.",true);else login();},true);
if(PATHMODE){new MutationObserver(ms=>{for(const m of ms)for(const n of m.addedNodes){if(n.nodeType!==1)continue;if(n.matches&&n.matches('a[href^="#"]'))linkify(n.parentNode);else linkify(n);}}).observe(document.documentElement,{childList:true,subtree:true});
  document.addEventListener("click",e=>{if(e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;const a=e.target.closest&&e.target.closest("a[data-r]");if(!a||a.target==="_blank")return;e.preventDefault();goRoute(a.dataset.r);});
  window.addEventListener("popstate",()=>{const to=routeStr(),y=scrollPos[to]||0;withTransition(()=>{render();window.scrollTo(0,y);},lastPage,to);});linkify(document);}
const COLS=["orgs","seasons","players","news"];
const S={orgs:[],seasons:[],players:[],news:[],loaded:new Set(),canEdit:false,q:{orgs:"",joueurs:""},f:{format:"",platform:"",org:"",status:"",sort:"date",orgSort:"recent"}};
let db=null, assets=null, user=null;
const app=document.getElementById("app");
const modalRoot=document.getElementById("modal");

function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function uid(p){return p+Date.now().toString(36)+Math.random().toString(36).slice(2,7);}
function nowIso(){return new Date().toISOString();}
function today(){const d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");}
function strip(o){const r=Object.assign({},o||{});delete r.id;return r;}
const _idx=new WeakMap();const byId=(arr,id)=>{if(!arr)return undefined;let m=_idx.get(arr);if(!m){m=new Map();for(const x of arr)m.set(x.id,x);_idx.set(arr,m);}return m.get(id);};
const org=id=>byId(S.orgs,id), player=id=>byId(S.players,id), season=id=>byId(S.seasons,id), newsItem=id=>byId(S.news,id);
const pName=id=>{if(S.hiddenIds&&S.hiddenIds.has(id)&&!seeAll())return "Joueur anonyme";const p=player(id);return p?(p.pseudo||"Sans pseudo"):"Joueur supprimé";};
function initials(n){n=String(n||"?").trim();const parts=n.split(/\s+/).filter(Boolean);return ((parts[0]||"?")[0]+(parts[1]?parts[1][0]:(parts[0]||"")[1]||"")).toUpperCase();}
function imgSrc(v){if(!v)return "";v=String(v);
  // images du stockage : chargées directement chez Supabase (CDN) au lieu de passer par une fonction Vercel
  if(v.startsWith("/api/st?p="))return "https://czfgpgvkpxhmxyepvgzs.supabase.co/storage/v1/object/public/images/"+v.slice(10);
  if(v.startsWith("data:image/")||/^https:\/\//.test(v)||v.startsWith("/api/blob?"))return v;if(/^[A-Za-z0-9_-]{8,64}$/.test(v))return "/_blob/"+v;return "";}
function pic(v,name,cls,st){const s=imgSrc(v);return s?`<img class="${cls}" src="${esc(s)}" alt=""${st?` style="${st}"`:""}>`:`<span class="${cls}" aria-hidden="true">${esc(initials(name))}</span>`;}
function latestSeasonWithLogo(o){if(!o||!o.id)return null;const ss=seasonsOf(o.id).filter(s=>s.logo);return ss[ss.length-1]||null;}
function orgLogoVal(o){const s=latestSeasonWithLogo(o);return s?s.logo:(o&&o.logo);}
const logo=(o,size)=>pic(orgLogoVal(o),o&&(o.tag||o.name),"logo "+size);
function slogo(s,size){const o=org(s.orgId)||{};return pic(s.logo||o.logo,o.tag||o.name,"logo "+size);}
let _sav={src:null,map:{}};
function seasonAvatarMap(){if(_sav.src===S.seasons)return _sav.map;const m={};const cr={terminee:0,en_cours:1,inscriptions:2,annoncee:2};
  const k=s=>String(s.end||s.start||"")+"|"+(cr[s.status]??0)+"|"+String(Number(s.number)||0).padStart(4,"0");
  [...(S.seasons||[])].sort((a,b)=>k(a).localeCompare(k(b))).forEach(s=>(s.cast||[]).forEach(c=>{if(c.sAvatar)m[c.playerId]=c.sAvatar;}));
  _sav={src:S.seasons,map:m};return m;}
/* Survisland retiré du site pour le moment : ORG, saisons et annonces masquées (sauf pour les admins).
   Joueurs passés par Survisland sans compte relié : photo masquée ; fiche retirée s'ils n'ont fait que Survisland. */
const NOPIC_ORGS=new Set(["osurvisland"]),HIDDEN_ORGS=new Set(["osurvisland"]);let _np={src:null,pl:null,set:null,only:null};
function svSets(){const ss=S.allSeasons||S.seasons||[],pl=S.allPlayers||S.players||[];
  if(_np.src===ss&&_np.pl===pl&&_np.set)return _np;const orgsOf={};
  ss.forEach(se=>(se.cast||[]).forEach(c=>{(orgsOf[c.playerId]=orgsOf[c.playerId]||new Set()).add(se.orgId);}));
  const owner=new Set(pl.filter(p=>p.ownerUid).map(p=>p.id));
  const only=new Set(),set=new Set();
  Object.entries(orgsOf).forEach(([pid,os])=>{const l=[...os];
    if(!l.some(o=>NOPIC_ORGS.has(o))||owner.has(pid))return;
    set.add(pid);if(l.every(o=>NOPIC_ORGS.has(o)))only.add(pid);});
  /* Fiches sans aucune ORG (ni casting, ni award, ni host) et non reliées à un compte : retirées de l'affichage */
  const active=new Set(Object.keys(orgsOf));ss.forEach(se=>(se.awards||[]).forEach(a=>{if(a.playerId)active.add(a.playerId);}));
  const hn=new Set();const addH=t=>splitNames(t).forEach(n=>{const k=normName(n);if(k)hn.add(k);});
  (S.allOrgs||S.orgs||[]).forEach(o=>addH(o.hosts));ss.forEach(se=>{addH(se.hosts);const m=String(se.description||"").match(/Organis[ée]e? par\s*([^.]*)/);if(m)addH(m[1]);});
  const noOrg=new Set(pl.filter(p=>!p.ownerUid&&!active.has(p.id)&&![p.pseudo,...aliasesOf(p)].some(n=>hn.has(normName(n)))).map(p=>p.id));
  _np={src:ss,pl,set,only,noOrg};return _np;}
function noPicSet(){return svSets().set;}
const noPic=id=>!!id&&!seeAll()&&noPicSet().has(id);
/* Fiches masquées : seulement Survisland, ou retirées par le joueur lui-même (« Me retirer du wiki »). Les admins voient tout (pour ne rien casser en modifiant une saison). */
/* Les admins voient le site comme les visiteurs ; le « mode admin » (Administration) affiche aussi ce qui est masqué. Valable pour l'onglet en cours. */
S.adminView=(()=>{try{return sessionStorage.getItem("oc-admin-view")==="1";}catch(e){return false;}})();
function seeAll(){return !!(S.isAdmin&&S.adminView);}
function setAdminView(on){S.adminView=!!on;try{on?sessionStorage.setItem("oc-admin-view","1"):sessionStorage.removeItem("oc-admin-view");}catch(e){}applyHidden();render();}
function adminBadge(){let b=document.getElementById("adm-view");
  if(!seeAll()){if(b)b.remove();return;}
  if(!b){b=document.createElement("div");b.id="adm-view";b.className="adm-view";b.innerHTML='Mode admin : les contenus masqués sont visibles <button type="button" class="btn sm">Revenir à la vue normale</button>';b.querySelector("button").onclick=()=>setAdminView(false);document.body.appendChild(b);}}
function applyHidden(){const all=S.allPlayers||S.players||[];const h=svSets().only;
  S.hiddenIds=new Set(all.filter(p=>h.has(p.id)||p.hidden).map(p=>p.id));
  const adm=seeAll();adminBadge();
  if(S.allOrgs)S.orgs=adm?S.allOrgs:S.allOrgs.filter(o=>!HIDDEN_ORGS.has(o.id));
  if(S.allSeasons)S.seasons=adm?S.allSeasons:S.allSeasons.filter(x=>!HIDDEN_ORGS.has(x.orgId));
  if(S.allNews)S.news=adm?S.allNews:S.allNews.filter(x=>!HIDDEN_ORGS.has(x.orgId));
  if(adm){S.players=all;return;}const no=svSets().noOrg||new Set();S.players=all.filter(p=>(!S.hiddenIds.has(p.id)&&!no.has(p.id))||(S.me&&p.ownerUid===S.me));}
function avatarOf(p){return p?(noPic(p.id)||(p.hidden&&!seeAll()&&p.ownerUid!==S.me)?"":(p.avatar||seasonAvatarMap()[p.id]||"")):"";}
function framing(f){if(!f||typeof f!=="object")return "";const x=Math.max(0,Math.min(100,+f.x||50)),y=Math.max(0,Math.min(100,+f.y||50)),z=Math.max(1,Math.min(4,+f.z||1));return `object-position:${x}% ${y}%;${z>1?`transform:scale(${z});transform-origin:${x}% ${y}%;`:""}`;}
const ava=(p,size)=>pic(avatarOf(p),p&&p.pseudo,"avatar "+size,p&&p.avatar&&avatarOf(p)===p.avatar?framing(p.avatarPos):"");
function safeUrl(u){u=String(u||"").trim();return /^https?:\/\//i.test(u)?u:"";}
function fmtDate(d){if(!d)return "";const t=new Date(d+"T12:00:00");if(isNaN(t))return esc(d);return t.toLocaleDateString("fr-FR",{day:"numeric",month:"short",year:"numeric"});}
function dateRange(s){if(s.start&&s.end&&s.start===s.end)return fmtDate(s.start)+(s.period?", "+esc(s.period):"");if(s.start&&s.end)return fmtDate(s.start)+" → "+fmtDate(s.end);if(s.start)return fmtDate(s.start);if(s.period)return esc(s.period);return "";}
function tags(o){return [o&&FORMATS[o.format]?`<span class="tag ${o.format==="speed"?"tag-speed":""}">${FORMATS[o.format]}</span>`:"",o&&PLATFORMS[o.platform]?`<span class="tag">${PLATFORMS[o.platform]}</span>`:""].join("");}
function norm(x){return String(x||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase();}
function teamById(s,id){return id?(s.teams||[]).find(t=>t.id===id):null;}
function teamByName(s,name){const n=norm(name);return n?(s.teams||[]).find(t=>norm(t.name)===n):null;}
function teamFor(s,c,ph){ph=Number(ph);if(!c||!ph)return null;const k=ph===3?"team3":ph===2?"team2":"team";return teamById(s,c[k])||null;}
function teamStyle(s,name){const t=teamByName(s,name);return t?` style="--tc:${esc(t.color)}"`:"";}
function resolveName(s,v){if(!v||v==="_none")return null;const cast=s.cast||[];if(cast.some(c=>c.playerId===v))return v;const n=norm(v);if(!n)return null;const c=cast.find(c=>norm(pName(c.playerId))===n||aliasesOf(player(c.playerId)).some(a=>norm(a)===n));if(c)return c.playerId;if(n.length>=4){const m=cast.filter(c=>norm(pName(c.playerId)).startsWith(n));if(m.length===1)return m[0].playerId;}return null;}
function voteWeights(s,v){if(!v||v==="_none")return [];if(/\|.*\(barr[ée]\)\s*$/i.test(String(v)))return [];const id=resolveName(s,v);if(id)return [{id,w:1}];const out=[];let t=String(v);
  t=t.replace(/\(\s*\+\s*(\d+(?:[.,]\d+)?)\s+([^)]+)\)/g,(m,n,name)=>{const r=resolveName(s,name.trim());if(r)out.push({id:r,w:Number(n.replace(",","."))||1});return "";});
  t.split(/\s*[\/|]\s*/).forEach(x=>{x=x.trim();if(!x||/barr[ée]/i.test(x))return;let w=1;const m=x.match(/^(.*\S)\s*x\s*(\d+(?:[.,]\d+)?)$/i);if(m){x=m[1];w=Number(m[2].replace(",","."));if(!(w>=0))w=1;w=Math.min(w,9);}const r=resolveName(s,x.trim());if(r)out.push({id:r,w});});
  return out;}
function targetsOf(s,v){const o=[];voteWeights(s,v).forEach(x=>{const n=Math.max(1,Math.round(x.w));for(let i=0;i<n;i++)o.push(x.id);});return o;}
const BARRE=/\s*\(barr[ée]e?\)\s*/gi;
function voteHtml(t){t=String(t||"");if(!/barr[ée]/i.test(t))return esc(t);
  const strike=x=>`<s class="vstruck" title="Vote annulé">${esc(x.replace(BARRE," ").trim())}</s>`;
  if(/\|.*\(barr[ée]\)\s*$/i.test(t))return strike(t);
  return t.split(/(\s*[\/|]\s*)/).map(x=>/^\s*[\/|]\s*$/.test(x)?" / ":/barr[ée]/i.test(x)?strike(x):esc(x)).join("");}
function cellText(v){if(!v)return "";if(v==="_none")return "Pas de vote";return player(v)?pName(v):String(v);}
function elimText(r){if(r.eliminated!=null)return String(r.eliminated);if(Array.isArray(r.eliminatedIds))return r.eliminatedIds.map(pName).join(" & ");return r.eliminatedId?pName(r.eliminatedId):"";}
function elimIds(s,r){const ids=new Set();if(r.eliminatedId)ids.add(r.eliminatedId);(r.eliminatedIds||[]).forEach(x=>ids.add(x));String(r.eliminated||"").split(/\s*(?:&|,|\+|\/|\bet\b)\s*/i).forEach(n=>{const id=resolveName(s,n);if(id)ids.add(id);});return [...ids];}
function elimHtml(s,r){const t=elimText(r);if(!t)return "—";return t.split(/(\s*(?:&|,|\+|\bet\b)\s*)/i).map(part=>{const id=resolveName(s,part);if(!id)return esc(part);const c=(s.cast||[]).find(c=>c.playerId===id);const tm=teamFor(s,c,r.phase==null?1:r.phase);return `<b${tm?` style="color:color-mix(in srgb,${esc(tm.color)} 72%,var(--ink))"`:""}>${esc(part)}</b>`;}).join("");}
function colorize(s,txt){let h=esc(txt||"");(s.teams||[]).filter(t=>t.name&&t.name.trim()).forEach(t=>{const re=new RegExp("(?<![\\p{L}\\p{N}])("+esc(t.name.trim()).replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+")(?![\\p{L}\\p{N}])","giu");h=h.replace(re,`<b style="color:color-mix(in srgb,${esc(t.color)} 72%,var(--ink))">$1</b>`);});return h;}
function isFinal(r){return /finale|ftc/.test(norm(r.label)+" "+norm(r.challenge));}
function votesAgainst(pid,s){if(!hasVoteMechanic(s))return 0;let n=0;(s.rounds||[]).filter(r=>!isFinal(r)).forEach(r=>Object.values(r.votes||{}).forEach(v=>{voteWeights(s,v).forEach(t=>{if(t.id===pid)n+=t.w;});}));return Math.round(n*100)/100;}
function fmtN(n){return String(n).replace(".",",");}
const AWARD_CANON=[[/^(meilleur |best )?h[ée]ros?$/,"Héros"],[/^(meilleur |best )?vill?ain$/,"Vilain"],[/^(meilleur |best )?strat[èe]ge$/,"Stratège"],[/^(meilleur |best )?social$/,"Social"],[/^(meilleur |best )?confess$/,"Meilleur confess"],[/^(meilleur |best )duo$/,"Meilleur duo"],[/^(meilleur |best )trio$/,"Meilleur trio"],[/^(meilleur |best )(joueur )?pr[ée][- ]?merge$/,"Meilleur pré-merge"],[/^(meilleur |best )(joueur )?(post[- ]?)?merge$/,"Meilleur joueur merge"],[/^(meilleur |best )pr[ée][- ]?jury$/,"Meilleur pré-jury"],[/^(meilleur |best )(move|mouv|moove)$/,"Meilleur move"],[/^pire (move|mouv|moove)$/,"Pire move"],[/^(meilleure |best )rivalit[ée]$/,"Meilleure rivalité"],[/^(meilleure |best )alliance$/,"Meilleure alliance"],[/^(meilleur |best )(buildeur|builder)$/,"Meilleur buildeur"],[/^surprise$/,"Surprise"],[/^robbed$/,"Robbed"],[/^ovni$/,"OVNI"],[/^parcou?rs? wtf$/,"Parcours WTF"],[/^m[ée]rite (un retour|de revenir)$/,"Mérite un retour"],[/^immu(nity)? runner$/,"Immu runner"],[/^relou$/,"Relou"],[/^comique$/,"Comique"],[/^target$/,"Target"],[/^mvp$/,"MVP"],[/^dans nos c(œ|oe)urs?$/,"Dans nos cœurs"],[/^fan favou?rite$/,"Fan favorite"],[/^(le )?suicidaire$/,"Le suicidaire"],[/^(meilleur |best )(spec|spectateur)$/,"Meilleur spec"],[/^(meilleur |best )(host|hosts)$/,"Meilleur host"]];
function awardLabel(n){n=String(n||"").trim();const m=n.match(/^(.*?)\s*(\((?:joueurs|hosts|p|h|p\/h)\))?$/i);let base=m[1],suf=m[2]||"";
  const k=base.toLowerCase().replace(/\s+de la saison$/,"").replace(/\s+/g," ").trim();for(const [re,l] of AWARD_CANON)if(re.test(k)){base=l;break;}
  return base+(suf?" "+suf:"");}
let _awi={src:null,map:null};function awardsOf(pid){if(_awi.src!==S.seasons){const m=new Map();S.seasons.forEach(se=>(isFun(se)?[]:se.awards||[]).forEach(a=>{if(!a.playerId)return;let l=m.get(a.playerId);if(!l)m.set(a.playerId,l=[]);l.push({a,s:se});}));m.forEach(l=>l.sort((x,y)=>String(y.s.start||"").localeCompare(String(x.s.start||""))));_awi={src:S.seasons,map:m};}return (_awi.map.get(pid)||[]).slice();}
function placeLabel(p){p=Number(p);if(!p)return "—";return p===1?"1er":p+"e";}
function chip(st){const x=STATUS[st]||STATUS.annoncee;return `<span class="chip ${x.c}">${x.l}</span>`;}
function roman(n){n=Math.floor(Number(n));if(!n||n<1||n>3999)return String(n||"?");const m=[[1000,"M"],[900,"CM"],[500,"D"],[400,"CD"],[100,"C"],[90,"XC"],[50,"L"],[40,"XL"],[10,"X"],[9,"IX"],[5,"V"],[4,"IV"],[1,"I"]];let r="";m.forEach(([v,l])=>{while(n>=v){r+=l;n-=v;}});return r;}
function autoShort(s){const o=org(s.orgId)||{};const word=(o.seasonWord==null?"Saison":String(o.seasonWord)).trim();const num=o.numbering==="roman"?roman(s.number):(s.number||"?");return (word?word+" ":"")+num;}
function seasonShort(s){return (s.customName&&String(s.customName).trim())||(isFun(s)?"Évènement fun":autoShort(s));}
function seasonName(s){return seasonShort(s)+(s.title?" : "+s.title:"");}
function fullSeasonName(s){const o=org(s.orgId)||{};return (o.name?o.name+" ":"")+seasonName(s);}
// Ordre d'ancienneté : "order" (fixé par glisser-déposer sur la page de l'ORG) sinon le numéro.
const sOrd=s=>s.order!=null&&s.order!==""?Number(s.order):(Number(s.number)||0);
function startReorder(orgId){const g=document.getElementById("org-stiles");if(!g||g.classList.contains("reorder"))return;
  g.classList.add("reorder");
  const bar=document.createElement("div");bar.className="reorder-bar";bar.innerHTML=`<span>Fais glisser les saisons pour les remettre dans l'ordre, <b>de la plus récente à la plus ancienne</b>. Les flèches déplacent une saison d'un cran.</span><span class="actions"><button type="button" class="btn sm ghost" data-ro="cancel">Annuler</button><button type="button" class="btn sm primary" data-ro="save">Enregistrer l'ordre</button></span>`;
  g.parentNode.insertBefore(bar,g);
  g.querySelectorAll(".stile").forEach(t=>{t.setAttribute("draggable","false");t.insertAdjacentHTML("beforeend",`<span class="ro-btns"><button type="button" data-mv="-1" aria-label="Plus récente">←</button><button type="button" data-mv="1" aria-label="Plus ancienne">→</button></span>`);});
  const block=e=>{if(g.classList.contains("reorder"))e.preventDefault();};g.addEventListener("click",block,true);
  g.addEventListener("click",e=>{const b=e.target.closest("[data-mv]");if(!b)return;const t=b.closest(".stile");if(b.dataset.mv==="-1"&&t.previousElementSibling)g.insertBefore(t,t.previousElementSibling);else if(b.dataset.mv==="1"&&t.nextElementSibling)g.insertBefore(t.nextElementSibling,t);b.focus();});
  let drag=null,ox=0,oy=0;
  const place=e=>{drag.style.translate="";const r=drag.getBoundingClientRect();drag.style.translate=`${e.clientX-ox-r.left}px ${e.clientY-oy-r.top}px`;};
  const move=e=>{if(!drag)return;e.preventDefault();const el=document.elementFromPoint(e.clientX,e.clientY);const over=el&&el.closest(".stile");
    if(over&&over!==drag&&over.parentNode===g){const r=over.getBoundingClientRect();const after=e.clientX>r.left+r.width/2;g.insertBefore(drag,after?over.nextElementSibling:over);}place(e);};
  const up=()=>{if(!drag)return;drag.style.translate="";drag.classList.remove("dragging");drag=null;window.removeEventListener("pointermove",move);window.removeEventListener("pointerup",up);window.removeEventListener("pointercancel",up);};
  g.addEventListener("pointerdown",e=>{if(!g.classList.contains("reorder")||e.button>0||e.target.closest(".ro-btns"))return;const t=e.target.closest(".stile");if(!t)return;e.preventDefault();
    const r=t.getBoundingClientRect();ox=e.clientX-r.left;oy=e.clientY-r.top;drag=t;t.classList.add("dragging");
    window.addEventListener("pointermove",move,{passive:false});window.addEventListener("pointerup",up);window.addEventListener("pointercancel",up);});
  bar.addEventListener("click",async e=>{const b=e.target.closest("[data-ro]");if(!b)return;
    if(b.dataset.ro==="cancel"){render();return;}
    b.disabled=true;b.textContent="Enregistrement…";
    const ids=[...g.querySelectorAll(".stile")].map(t=>t.dataset.sid);
    try{for(let i=0;i<ids.length;i++){const v=ids.length-i;const x=season(ids[i]);if(x&&Number(x.order)!==v)await db.doc("seasons/"+ids[i]).update({order:v});}
      toast("Ordre des saisons enregistré");render();}catch(err){b.disabled=false;b.textContent="Enregistrer l'ordre";toast(errMsg(err),true);}});
}
// Évènements fun (troll, bonus…) : affichés sur les profils et dans le TCG, mais ne comptent dans aucune statistique.
function isFun(s){return !!(s&&s.fun);}
function funEventsOf(orgId){return seasonsOf(orgId,"only");}
function seasonsOf(orgId,fun){return S.seasons.filter(s=>s.orgId===orgId&&(fun==="only"?isFun(s):fun==="all"||!isFun(s))).sort((a,b)=>sOrd(a)-sOrd(b)||(Number(a.number)||0)-(Number(b.number)||0));}
function shownWinner(s){return s&&s.external?null:winnerOf(s);}
// Tous les vainqueurs d'une saison (plusieurs en cas de co-victoire : plusieurs joueurs classés 1er)
function winnersOf(s){if(!s)return [];
  const l=taupeWins(s)?(s.cast||[]).filter(c=>isTaupeCast(s,c)):rankedContestants(s).filter(c=>Number(c.place)===1);
  return [...new Set(l.map(c=>c.playerId).filter(Boolean))];}
function winnersLabel(s){return winnersOf(s).map(pName).join(" & ");}
function winnerOf(s){
 if(!s)return null;
 const c=taupeWins(s)?(s.cast||[]).find(c=>isTaupeCast(s,c)):rankedContestants(s).find(c=>Number(c.place)===1);
 return c?c.playerId:null;
}
function sortedCast(s){return [...(s.cast||[])].sort((a,b)=>(Number(a.place)||999)-(Number(b.place)||999));}
function byDateDesc(a,b){return String(b.date||b.start||"").localeCompare(String(a.date||a.start||""));}
let _hist={src:null,map:null};function histIndex(){if(_hist.src===S.seasons)return _hist.map;const m=new Map(),f=new Map();S.seasons.forEach(se=>(se.cast||[]).forEach(c=>{if(isFun(se)){if(c.playerId){let a=f.get(c.playerId);if(!a)f.set(c.playerId,a=[]);if(!a.some(x=>x.s===se))a.push({s:se,c});}return;}if(!c.playerId)return;let a=m.get(c.playerId);if(!a)m.set(c.playerId,a=[]);if(!a.some(x=>x.s===se))a.push({s:se,c});}));m.forEach(a=>a.sort((x,y)=>byRecent(x.s,y.s)));f.forEach(a=>a.sort((x,y)=>byRecent(x.s,y.s)));_hist={src:S.seasons,map:m,fun:f};return m;}
function historyOf(pid){return (histIndex().get(pid)||[]).slice();}
function funOf(pid){histIndex();return ((_hist.fun&&_hist.fun.get(pid))||[]).slice();}
let CUR_ORG=null;
const edit=html=>(CUR_ORG===null?S.canEdit:canOrg(CUR_ORG))?html:"";

function toast(msg,err){const t=document.createElement("div");t.className="t enter"+(err?" err":"");t.textContent=msg;document.getElementById("toast").appendChild(t);
  requestAnimationFrame(()=>requestAnimationFrame(()=>t.classList.remove("enter")));
  setTimeout(()=>{t.classList.add("leave");setTimeout(()=>t.remove(),220);},err?5000:2600);}
function errMsg(e){const c=e&&e.code;if(c==="invalid_argument")return "Modification refusée : ce compte n'a pas le droit de modifier le wiki.";if(c==="quota_exceeded")return "L'espace de stockage du wiki est plein.";if(c==="too_large")return "Image trop lourde (20 Mo maximum).";if(c==="unsupported_type")return "Format d'image non pris en charge (PNG, JPG, WebP ou GIF).";if(c==="resource_exhausted"||c==="rate_limited")return "Trop de modifications d'un coup, réessaie dans quelques secondes.";return (e&&e.message)||String(e);}

const P_MONTHS={janv:"01",fev:"02",fév:"02",mars:"03",avr:"04",mai:"05",juin:"06",juil:"07",aout:"08",août:"08",sept:"09",oct:"10",nov:"11",dec:"12",déc:"12",hiver:"01",printemps:"04",ete:"07",été:"07",automne:"10",debut:"02",début:"02",mi:"06",fin:"11"};
function periodKey(p){p=String(p||"").toLowerCase();const y=p.match(/(19|20)\d\d/);if(!y)return "";let m="06";for(const k in P_MONTHS){if(new RegExp("(^|[^\\p{L}])"+k,"u").test(p)){m=P_MONTHS[k];break;}}return y[0]+"-"+m+"-15";}
function dateKey(s){return String(s.end||s.start||"")||periodKey(s.period);}
function recKey(s){return dateKey(s)+"|"+String(Number(s.number)||0).padStart(4,"0");}
function byRecent(a,b){return recKey(b).localeCompare(recKey(a));}
function bgVar(v){const u=imgSrc(v);return u?` style="--bgimg:url('${esc(u)}')"`:"";}
function cover(v,label){const u=imgSrc(v);return u?`<img src="${esc(u)}" alt="" loading="lazy">`:`<span class="ph">${esc(initials(label))}</span>`;}
function seasonTile(s,showOrg){
  const o=org(s.orgId)||{};const w=winnerOf(s);
  return `<a class="stile" data-sid="${esc(s.id)}" href="#saison-${esc(s.id)}"><span class="num">${esc(seasonShort(s))}</span><div class="cover">${cover(s.logo||o.logo,o.name)}</div><div class="body"><span class="st-t">${showOrg?esc(o.name)+" : ":""}${esc(s.title||seasonShort(s))}</span>${w&&s.status==="terminee"&&!s.external?`<span class="w">${winnersOf(s).length>1?"Vainqueurs":"Vainqueur"} : <b>${esc(winnersLabel(s))}</b></span>`:`<span class="w">${chip(s.status)}</span>`}</div></a>`;
}
function allStats(){
  const m={};const g=id=>m[id]||(m[id]={id,part:0,wins:0,top3:0,awards:0,best:null});
  S.seasons.forEach(s=>{if(isFun(s))return;(s.cast||[]).forEach(c=>{const x=g(c.playerId);x.part++;const p=Number(c.place);if(p){if(isSeasonWinner(s,c))x.wins++;if(p<=3)x.top3++;if(!x.best||p<x.best)x.best=p;}});(s.awards||[]).forEach(a=>{g(a.playerId).awards++;});});
  return Object.values(m).filter(x=>player(x.id));
}
function leaderboard(title,list,key,unit){
  return `<div class="board"><h3>${title}</h3>${list.map((x,i)=>`<a class="lb" href="#joueur-${esc(x.id)}"><span class="r">${i+1}</span><span class="who">${ava(player(x.id),"sm-img")}${esc(pName(x.id))}</span><span class="v">${x[key]}<small>${unit}</small></span></a>`).join("")}</div>`;
}
function podium(s){
  const cast=sortedCast(s);const by=n=>cast.find(c=>Number(c.place)===n);
  const a=by(1),b=by(2),c=by(3);if(!a||!b)return "";
  const pod=(x,n)=>x?`<a class="pod p${n}" href="#joueur-${esc(x.playerId)}">${ava(player(x.playerId),"lg")}<span class="nm">${esc(pName(x.playerId))}</span><span class="step">${n}</span></a>`:"<span></span>";
  return `<div class="podium">${pod(b,2)}${pod(a,1)}${pod(c,3)}</div>`;
}
function searchAll(q){
  q=norm(q);if(q.length<2)return [];
  const out=[];
  S.players.forEach(p=>{const n=norm([p.pseudo,...aliasesOf(p)].join(" "));if(n.includes(q))out.push({k:"Joueur",href:"#joueur-"+p.id,label:pLabel(p),img:ava(p,"xs"),sc:n.startsWith(q)?0:2});});
  S.orgs.forEach(o=>{const n=norm(o.name+" "+(o.tag||""));if(n.includes(q))out.push({k:"ORG",href:"#org-"+o.id,label:o.name,img:logo(o,"xs"),sc:n.startsWith(q)?0:1});});
  S.seasons.forEach(s=>{const n=norm(fullSeasonName(s));if(n.includes(q))out.push({k:"Saison",href:"#saison-"+s.id,label:fullSeasonName(s),img:slogo(s,"xs"),sc:norm(s.title).startsWith(q)?1:3});});
  return out.sort((a,b)=>a.sc-b.sc||a.label.localeCompare(b.label,"fr")).slice(0,10);
}
function bindSearchBox(input){
  if(!input||input._b)return;input._b=1;const box=input.parentElement.querySelector(".gres");let idx=0,res=[];
  const draw=()=>{if(!input.value.trim()){box.hidden=true;return;}res=searchAll(input.value);box.hidden=false;
    box.innerHTML=res.length?res.map((r,i)=>`<a href="${esc(r.href)}" class="${i===idx?"on":""}">${r.img}<span>${esc(r.label)}</span><small>${r.k}</small></a>`).join(""):`<p>Aucun résultat pour « ${esc(input.value)} »</p>`;};
  input.addEventListener("input",()=>{idx=0;draw();});
  input.addEventListener("focus",draw);
  input.addEventListener("keydown",e=>{
    if(e.key==="ArrowDown"){idx=Math.min(idx+1,res.length-1);draw();e.preventDefault();}
    else if(e.key==="ArrowUp"){idx=Math.max(idx-1,0);draw();e.preventDefault();}
    else if(e.key==="Enter"&&res[idx]){location.hash=res[idx].href.slice(1);input.value="";box.hidden=true;input.blur();}
    else if(e.key==="Escape"){box.hidden=true;input.blur();}
  });
  box.addEventListener("click",()=>{input.value="";box.hidden=true;});
  document.addEventListener("click",e=>{if(!input.parentElement.contains(e.target))box.hidden=true;});
}


const themeCache={};
function hueColors(src,cb){
  if(themeCache[src]!==undefined){cb(themeCache[src]);return;}
  const im=new Image();im.onload=()=>{let r=null;try{
    const c=document.createElement("canvas");c.width=c.height=48;const x=c.getContext("2d");x.drawImage(im,0,0,48,48);const d=x.getImageData(0,0,48,48).data;
    const bins=new Array(24).fill(0);
    for(let i=0;i<d.length;i+=4){const R=d[i]/255,G=d[i+1]/255,B=d[i+2]/255,A=d[i+3];if(A<128)continue;const mx=Math.max(R,G,B),mn=Math.min(R,G,B),l=(mx+mn)/2,ch=mx-mn;if(ch<.12||l<.12||l>.92)continue;
      let h;if(mx===R)h=((G-B)/ch)%6;else if(mx===G)h=(B-R)/ch+2;else h=(R-G)/ch+4;h=(h*60+360)%360;bins[Math.floor(h/15)]+=ch*ch;}
    const order=bins.map((v,i)=>[v,i]).sort((a,b)=>b[0]-a[0]);
    if(order[0][0]>0){const h1=order[0][1]*15+7;const o2=order.find(([v,i])=>v>order[0][0]*.15&&Math.min(Math.abs(i-order[0][1]),24-Math.abs(i-order[0][1]))>=4);const h2=o2?o2[1]*15+7:(h1+150)%360;
      r={t1:`hsl(${h1} 88% 64%)`,t2:`hsl(${h2} 85% 62%)`};}
  }catch(e){r=null;}themeCache[src]=r;cb(r);};
  im.onerror=()=>{themeCache[src]=null;cb(null);};if(/^https?:/.test(src)){im.crossOrigin="anonymous";im.src=src+(src.includes("?")?"&":"?")+"cors=1";}else im.src=src;
}
function setTheme(v){
  const root=document.documentElement.style;const u=imgSrc(v);
  const reset=()=>{root.removeProperty("--t1");root.removeProperty("--t2");};
  if(!u){reset();return;}
  const token=u;setTheme._cur=token;
  hueColors(u,r=>{if(setTheme._cur!==token)return;if(!r){reset();return;}root.setProperty("--t1",r.t1);root.setProperty("--t2",r.t2);});
}
function themeFor(page,id){
  setTheme._cur=null;document.documentElement.dataset.page=page||"";
  if(page==="saison"){const s=season(id);if(s){const o=org(s.orgId)||{};setTheme(s.logo||o.logo);return;}}
  if(page==="org"){const o=org(id);if(o){setTheme(orgLogoVal(o));return;}}
  if(page==="joueur"){const p=player(id);if(p){if(/^#[0-9a-f]{6}$/i.test(p.accent||"")){const r=document.documentElement.style;r.setProperty("--t1",p.accent);r.setProperty("--t2",p.accent);return;}setTheme(p.banner||avatarOf(p));return;}}
  setTheme("");
}
function myPlayer(){return S.me?S.players.find(p=>p.ownerUid===S.me):null;}
function pronounsOf(p){return p&&p.pronouns?String(p.pronouns):"";}
function updateRole(){const el=document.getElementById("role");if(!el)return;
  if(!S.me){el.innerHTML=`<a class="tcgbtn" href="/tcg" title="Le TCG d'ORG-Central">TCG</a><button class="btn sm primary" data-act="login">Se connecter</button>`;return;}
  const mp=myPlayer();const pr=S.profile||{};const name=mp?mp.pseudo:(pr.discord_name||"Mon profil");
  const av=mp&&avatarOf(mp)?ava(mp,"xs"):pr.avatar_url?`<img class="avatar xs" src="${esc(pr.avatar_url)}" alt="">`:`<span class="avatar xs">${esc(initials(name))}</span>`;
  const msgN=(S.unread||0)+socialPending();const tkN=S.isAdmin?(S.tkOpen||0):0;
  const bd=n=>n?` <b class="badge">${n}</b>`:"";
  const item=(href,label,n,act)=>act?`<button type="button" role="menuitem" data-act="${act}">${label}</button>`:`<a role="menuitem" href="${href}">${label}${bd(n)}</a>`;
  el.innerHTML=`<a class="tcgbtn" href="/tcg" title="Le TCG d'ORG-Central">TCG</a><a class="hicon" href="#social" title="Messages" aria-label="Messages${msgN?" ("+msgN+" non lus)":""}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.2 3.6c-.5.4-1.3.1-1.3-.6V16A2.5 2.5 0 0 1 4 13.5z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>${msgN?`<b class="badge">${msgN}</b>`:""}</a>
  <div class="umenu"><button type="button" class="ubtn" aria-haspopup="menu" aria-expanded="false">${av}<span class="uname">${esc(name)}</span>${tkN?`<i class="udot" aria-label="${tkN} demande(s) ou message(s) en attente"></i>`:""}<svg class="caret" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
  <div class="udrop" role="menu" hidden>${item(mp?"#joueur-"+mp.id:"#moi","Mon profil")}${item("#social","Messages",msgN)}${item("#contribuer",S.isAdmin?"Demandes reçues":"Mes demandes",tkN)}${S.isOwner?item("/speed/admin","Speeds")+item("#journal","Journal")+item("#presence","Qui est en ligne")+item("#clics","Clics sur les liens"):""}${S.isAdmin?item("#qualite","Qualité des données")+item("#comptes","Comptes inscrits"):""}${S.isAdmin?item("#admin","Administration"):S.isHost?`<span class="umuted">Compte host</span>`:""}<hr>${item("","Déconnexion",0,"logout")}</div></div>`;}
document.addEventListener("click",e=>{const b=e.target.closest&&e.target.closest(".ubtn");const open=document.querySelector(".udrop:not([hidden])");
  if(b){const d=b.parentNode.querySelector(".udrop");const show=d.hidden;d.hidden=!show;b.setAttribute("aria-expanded",show);return;}
  if(open&&(!e.target.closest(".udrop")||e.target.closest("a,button"))){open.hidden=true;const bb=document.querySelector(".ubtn");if(bb)bb.setAttribute("aria-expanded","false");}});
document.addEventListener("keydown",e=>{if(e.key==="Escape"){const d=document.querySelector(".udrop:not([hidden])");if(d){d.hidden=true;const bb=document.querySelector(".ubtn");if(bb){bb.setAttribute("aria-expanded","false");bb.focus();}}}});
const CFG=window.ORG_CENTRAL_CONFIG||{};
const sb=(window.supabase&&CFG.supabaseUrl&&!/XXXX/.test(CFG.supabaseUrl))?window.supabase.createClient(CFG.supabaseUrl,CFG.supabaseAnonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:"pkce",storageKey:"org-central-auth",storage:(()=>{try{localStorage.setItem("__t","1");localStorage.removeItem("__t");return localStorage;}catch(e){return undefined;}})()}}):null;
S.isAdmin=false;S.hostOrgs=new Set();S.isHost=false;S.profile=null;S.myClaims=[];
/* Passerelle vers edit.js (mode édition des admins) */
window.OC={isAdmin:()=>!!S.isAdmin,sb,toast:(m,e)=>toast(m,e)};
function sbErr(e){const m=(e&&e.message)||String(e);const x=new Error(/row-level security|permission|42501/i.test(m)?"Tu n'as pas le droit de faire ça (réservé aux hosts de cette ORG ou à l'admin).":m);x.code=e&&e.code;return x;}
let DIRECT=false;const ST_PUB="/storage/v1/object/public/images/";
function bust(){try{const b=Number(localStorage.getItem("oc-bust")||0);return Date.now()-b<15*60e3?b:0;}catch(e){return 0;}}
function markBust(){try{localStorage.setItem("oc-bust",String(Date.now()));}catch(e){}}
async function fetchPublic(table){let out=[],from=0;const b=bust();
  for(let n=0;n<200;n++){const r=await fetch("/api/data?t="+table+"&from="+from+(b?"&b="+b:""));if(!r.ok)throw new Error("Données indisponibles ("+r.status+")");const j=await r.json();out=out.concat(j.rows||[]);if(j.next==null)break;from=j.next;}return out;}
async function fetchAll(table){if(!DIRECT&&PATHMODE){
    // Les visiteurs ne lisent JAMAIS la base directement : si le cache ne répond pas, on réessaie plus tard.
    // (Avant, chaque visiteur se rabattait sur une lecture complète de la base, ce qui l'achevait quand elle ramait.)
    let last;for(const w of [0,4000,12000,30000]){if(w)await new Promise(r=>setTimeout(r,w));try{return await fetchPublic(table);}catch(e){last=e;console.warn("cache indisponible, nouvel essai",e);}}
    throw last;}let out=[],from=0;for(;;){const {data,error}=await sb.from(table).select("id,data").range(from,from+999);if(error)throw sbErr(error);out=out.concat(data);if(data.length<1000)break;from+=1000;}return out;}
// En mode public, les images arrivent sous forme de liens courts (/api/blob, /api/st).
// Avant d'écrire, on remet les vraies valeurs pour ne jamais enregistrer ces liens dans la base.
async function restoreRefs(d){const refs=new Map();
  const scan=v=>{if(Array.isArray(v))v.forEach(scan);else if(v&&typeof v==="object")Object.values(v).forEach(scan);else if(typeof v==="string"&&v.startsWith("/api/blob?")){const q=new URLSearchParams(v.slice(10));refs.set(q.get("t")+"|"+q.get("id"),null);}};scan(d);
  for(const k of refs.keys()){const [t,id]=k.split("|");const {data}=await sb.from(t).select("data").eq("id",id).maybeSingle();refs.set(k,data?data.data:null);}
  const at=(o,p)=>p.split(".").reduce((x,s)=>x==null?x:x[s],o);
  const fix=v=>{if(Array.isArray(v))return v.map(fix);if(v&&typeof v==="object"){const o={};for(const k of Object.keys(v))o[k]=fix(v[k]);return o;}
    if(typeof v==="string"&&v.startsWith("/api/blob?")){const q=new URLSearchParams(v.slice(10));const r=refs.get(q.get("t")+"|"+q.get("id"));const x=r?at(r,q.get("p")||""):"";return typeof x==="string"&&x.startsWith("data:image/")?x:"";}
    if(typeof v==="string"&&v.startsWith("/api/st?p="))return String(CFG.supabaseUrl||"").replace(/\/$/,"")+ST_PUB+v.slice(10);return v;};
  return fix(d);}
async function loadInvites(){if(!S.me||S.banned){S.invites=null;return;}try{const {data,error}=await sb.from("org_invites").select("org_id,url");S.invites=error?null:Object.fromEntries((data||[]).map(r=>[r.org_id,r.url]));}catch(e){S.invites=null;}}
function inviteOf(o){return (S.invites&&S.invites[o.id])||o.discord||"";}
function discordCell(o){if(!(o.hasDiscord||o.discord||(S.invites&&S.invites[o.id])))return "";
  if(!S.me)return `<button type="button" class="linkbtn" data-act="login">Connecte-toi avec Discord</button> pour rejoindre`;
  if(S.banned)return `<span class="muted">Indisponible pour ton compte</span>`;
  const u=safeUrl(inviteOf(o));return u?`<a href="${esc(u)}" target="_blank" rel="noopener">Rejoindre</a>`:"";}
function goDirect(){if(DIRECT||!PATHMODE)return;DIRECT=true;(makeDb._subs||[]).forEach(f=>f());makeDb._subs=[];Object.values(makeDb._reload||{}).forEach(f=>f());}
function makeDb(){
  const cache={};
  return {
    collection(c){return {onSnapshot(next,err){
      let t=null;const load=async()=>{try{const rows=await fetchAll(c);cache[c]=rows;next({docs:rows.map(r=>({id:r.id,exists:true,data:()=>r.data||{}}))});}catch(e){err&&err(e);}};
      load();const emit=()=>{const rows=cache[c]||[];next({docs:rows.map(r=>({id:r.id,exists:true,data:()=>r.data||{}}))});};
      const sub=()=>sb.channel("rt-"+c).on("postgres_changes",{event:"*",schema:"public",table:c},pl=>{const rows=cache[c];
        if(!rows){clearTimeout(t);t=setTimeout(load,600);return;}
        const nw=pl&&pl.new,od=pl&&pl.old;
        if(pl&&pl.eventType==="DELETE"&&od&&od.id){cache[c]=rows.filter(r=>r.id!==od.id);}
        else if(nw&&nw.id&&nw.data){const i=rows.findIndex(r=>r.id===nw.id);const copy=rows.slice();if(i<0)copy.push({id:nw.id,data:nw.data});else copy[i]={id:nw.id,data:nw.data};cache[c]=copy;}
        else{clearTimeout(t);t=setTimeout(load,600);return;}
        clearTimeout(t);t=setTimeout(emit,150);}).subscribe();
      if(DIRECT||!PATHMODE)sub();else{makeDb._subs=makeDb._subs||[];makeDb._subs.push(sub);}
      makeDb._reload=makeDb._reload||{};makeDb._reload[c]=load;
      makeDb._patch=makeDb._patch||{};makeDb._patch[c]=async id=>{const {data}=await sb.from(c).select("id,data").eq("id",id).maybeSingle();const rows=(cache[c]||[]).filter(r=>r.id!==id);if(data)rows.push({id:data.id,data:data.data});cache[c]=rows;emit();};
      return ()=>{};}};},
    doc(path){const [c,id]=path.split("/");const reload=()=>{if(!DIRECT&&PATHMODE){markBust();return makeDb._patch&&makeDb._patch[c]&&makeDb._patch[c](id);}return makeDb._reload&&makeDb._reload[c]&&makeDb._reload[c]();};
      return {
        async get(){const {data,error}=await sb.from(c).select("data").eq("id",id).maybeSingle();if(error)throw sbErr(error);return {id,exists:!!data,data:()=>data&&data.data};},
        async set(d){d=await restoreRefs(d);const now=new Date().toISOString();const u=await sb.from(c).update({data:d,updated_at:now}).eq("id",id).select("id");if(u.error)throw sbErr(u.error);if(!u.data.length){const {error}=await sb.from(c).insert({id,data:d,updated_at:now});if(error)throw sbErr(error);}reload();},
        async update(d){d=await restoreRefs(d);const {data:cur,error:e1}=await sb.from(c).select("data").eq("id",id).maybeSingle();if(e1)throw sbErr(e1);if(!cur)throw new Error("Élément introuvable.");
          const {error}=await sb.from(c).update({data:Object.assign({},cur.data,d),updated_at:new Date().toISOString()}).eq("id",id);if(error)throw sbErr(error);reload();},
        async delete(){const {error}=await sb.from(c).delete().eq("id",id);if(error)throw sbErr(error);reload();}
      };}
  };
}

const PRES={last:0,route:"",vid:""};
function presVid(){if(PRES.vid)return PRES.vid;try{PRES.vid=localStorage.getItem("oc-vid")||"";if(!PRES.vid){PRES.vid="v"+Math.random().toString(36).slice(2,12)+Date.now().toString(36);localStorage.setItem("oc-vid",PRES.vid);}}catch(e){PRES.vid="v"+Math.random().toString(36).slice(2,12);}return PRES.vid;}
function presStart(){presTrack(PRES.route,true);}
function presTrack(route,force){const changed=route&&route!==PRES.route;if(route)PRES.route=route;
  if(!force&&!changed&&Date.now()-PRES.last<110000)return;if(!force&&changed&&Date.now()-PRES.last<20000)return;
  PRES.last=Date.now();const pg=PRES.route||"accueil";
  try{(S.me?sb.rpc("touch_seen",{p:pg}):sb.rpc("touch_visitor",{vid:presVid(),p:pg})).then(()=>{},()=>{});}catch(e){}}
setInterval(()=>{if(!document.hidden)presTrack(PRES.route,true);},120000); // une écriture toutes les 2 min (avant 30 s) : ménage les disques de la base
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")presTrack(PRES.route,true);});
function presPageLabel(r){r=String(r||"accueil");const i=r.indexOf("-");const pg=i<0?r:r.slice(0,i),id=i<0?"":r.slice(i+1);
  if(pg==="tcg")return "TCG"+(id?" · "+(({boosters:"Boosters",collection:"Collection",albums:"Albums",marche:"Marché",boutique:"Boutique",amis:"Amis",classement:"Classement",profil:"Profil",succes:"Succès",missions:"Missions",catalogue:"Toutes les cartes",decompte:"Décompte"})[id]||id):"");
  if(pg==="saison"){const x=season(id);return x?fullSeasonName(x):"une saison";}if(pg==="joueur"){const x=player(id);return x?"Profil de "+x.pseudo:"un profil";}if(pg==="org"){const x=org(id);return x?x.name:"une ORG";}
  return ({accueil:"Accueil",orgs:"ORGs",saisons:"Saisons",joueurs:"Joueurs",calendrier:"Calendrier",annonces:"Annonces",contribuer:"Contribuer",social:"Messages",tickets:"Contribuer",admin:"Administration",merci:"Remerciements",guide:"Comment ça marche",qualite:"Qualité des données",comptes:"Comptes inscrits",journal:"Journal",presence:"Qui est en ligne"})[pg]||pg;}
function relTime(t){const d=(Date.now()-new Date(t))/1000;if(d<60)return "à l'instant";if(d<3600)return "il y a "+Math.floor(d/60)+" min";if(d<86400)return "il y a "+Math.floor(d/3600)+" h";if(d<86400*7)return "il y a "+Math.floor(d/86400)+" j";return new Date(t).toLocaleDateString("fr-FR",{day:"numeric",month:"short",year:"numeric"});}
function pageWho(uid,name){const pl=uid&&linkedPlayer(uid);const p=uid&&ADM_PROFS.find(x=>x.id===uid);const nm=pl?pl.pseudo:(p&&p.discord_name)||name||"Compte inconnu";
  const av=pl&&avatarOf(pl)?ava(pl,"xs"):p&&p.avatar_url?`<img class="avatar xs" src="${esc(p.avatar_url)}" alt="">`:`<span class="avatar xs">${esc(initials(nm))}</span>`;
  return `<span class="who">${av}${pl?`<a href="#joueur-${esc(pl.id)}">${esc(nm)}</a>`:esc(nm)}</span>`;}
let PRES_SEEN=null,PRES_VIS=[],PRES_TIMER=null;
const ONLINE_MS=300000;
async function loadPresence(){if(!ADM_PROFS.length){const {data}=await sb.from("profiles").select("*");ADM_PROFS=data||[];}
  const [a,b]=await Promise.all([sb.from("last_seen").select("*").order("at",{ascending:false}).limit(300),sb.from("visitors").select("*").order("at",{ascending:false}).limit(200)]);
  PRES_SEEN=a.error?{error:a.error}:a.data||[];PRES_VIS=b.error?null:(b.data||[]);drawPresence();}
// Historique des clics vers l'extérieur (réservé au propriétaire)
document.addEventListener("click",e=>{const a=e.target.closest&&e.target.closest("a[href]");if(!a||!sb)return;const h=a.getAttribute("href")||"";
  if(!/^https?:\/\//i.test(h))return;try{if(new URL(h).host===location.host)return;}catch(err){return;}
  const row={url:h.slice(0,600),label:(a.innerText||a.textContent||"").replace(/[↗]/g,"").replace(/\s+/g," ").trim().slice(0,120),page:routeStr().slice(0,120),vid:S.me?"":presVid()};
  // clics vers les serveurs des ORGs gardés 30 jours : sécurité, pour retrouver l'origine d'un raid
  try{sb.from("link_clicks").insert(row).then(()=>{},()=>{});}catch(err){}},true);
const CLK={f:"all"};
function pageClicks(){
  if(!S.isOwner)return `<div class="empty"><h2>Page privée</h2></div>`;
  setTimeout(loadClicks,0);
  return `<section class="block"><div class="block-head"><h1>Clics sur les liens</h1><span class="actions"><select id="clk-f" class="search" style="max-width:200px" aria-label="Filtrer"><option value="all">Tous les liens</option><option value="discord"${CLK.f==="discord"?" selected":""}>Discord seulement</option><option value="other"${CLK.f==="other"?" selected":""}>Autres liens</option></select><button class="btn sm ghost" id="clk-r">Actualiser</button></span></div>
  <p class="hint">Chaque clic vers un site extérieur : Discord des ORGs, sites officiels, inscriptions, liens dans les annonces. Les 400 derniers.</p>
  <div id="clk-top"></div><div id="clk-list"><p class="muted">Chargement…</p></div></section>`;}
async function loadClicks(){const box=document.getElementById("clk-list");if(!box)return;
  const f=document.getElementById("clk-f"),r=document.getElementById("clk-r");if(f&&!f._b){f._b=1;f.addEventListener("change",()=>{CLK.f=f.value;loadClicks();});r.addEventListener("click",loadClicks);}
  if(!ADM_PROFS.length){const {data}=await sb.from("profiles").select("*");ADM_PROFS=data||[];}
  let q=sb.from("link_clicks").select("*").order("at",{ascending:false}).limit(400);
  if(CLK.f==="discord")q=q.or("url.ilike.%discord.gg%,url.ilike.%discord.com%");if(CLK.f==="other")q=q.not("url","ilike","%discord.gg%").not("url","ilike","%discord.com%");
  const {data,error}=await q;
  if(error){box.innerHTML=`<p class="muted">Lance <b>update-17-clics-liens.sql</b> dans Supabase. (${esc(error.message)})</p>`;return;}
  if(!data.length){box.innerHTML=`<p class="muted">Aucun clic enregistré pour l'instant.</p>`;document.getElementById("clk-top").innerHTML="";return;}
  const who=r=>{if(!r.user_id)return `<span class="muted">Visiteur non connecté</span>`;const pl=linkedPlayer(r.user_id);const pr=ADM_PROFS.find(x=>x.id===r.user_id);const nm=pl?pl.pseudo:(pr&&pr.discord_name)||"Compte inconnu";
    return `<span class="who">${pl&&avatarOf(pl)?ava(pl,"xs"):pr&&pr.avatar_url?`<img class="avatar xs" src="${esc(pr.avatar_url)}" alt="">`:""}${pl?`<a href="#joueur-${esc(pl.id)}">${esc(nm)}</a>`:esc(nm)}</span>`;};
  const host=u=>{try{return new URL(u).host.replace(/^www\./,"");}catch(e){return u;}};
  const from=pg=>{const m=/^(org|saison|joueur)-(.+)$/.exec(pg||"");if(m&&m[1]==="org"&&org(m[2]))return `<a href="#org-${esc(m[2])}">${esc(org(m[2]).name)}</a>`;if(m&&m[1]==="saison"&&season(m[2]))return `<a href="#saison-${esc(m[2])}">${esc(fullSeasonName(season(m[2])))}</a>`;if(m&&m[1]==="joueur"&&player(m[2]))return `<a href="#joueur-${esc(m[2])}">${esc(player(m[2]).pseudo)}</a>`;return esc(presPageLabel(pg));};
  const fmt=t=>{const d=new Date(t);return `<span title="${esc(d.toLocaleString("fr-FR"))}">${d.toLocaleDateString("fr-FR",{day:"numeric",month:"short"})} ${d.toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit"})}</span>`;};
  const cnt={};data.forEach(r=>{const k=r.url;cnt[k]=cnt[k]||{n:0,users:new Set(),r};cnt[k].n++;cnt[k].users.add(r.user_id||r.vid);});
  const top=Object.values(cnt).sort((a,b)=>b.n-a.n).slice(0,8);
  document.getElementById("clk-top").innerHTML=`<h2 class="clk-h">Les plus cliqués</h2><div class="table-wrap"><table><thead><tr><th>Lien</th><th>Depuis</th><th>Clics</th><th>Personnes</th></tr></thead><tbody>${top.map(x=>`<tr><td><a href="${esc(x.r.url)}" target="_blank" rel="noopener">${esc(host(x.r.url))}</a> <span class="muted">${esc(x.r.label)}</span></td><td>${from(x.r.page)}</td><td>${x.n}</td><td>${x.users.size}</td></tr>`).join("")}</tbody></table></div><h2 class="clk-h">Historique</h2>`;
  box.innerHTML=`<div class="table-wrap"><table><thead><tr><th>Quand</th><th>Qui</th><th>Lien</th><th>Depuis</th></tr></thead><tbody>${data.map(r=>`<tr><td>${fmt(r.at)}</td><td>${who(r)}</td><td><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(host(r.url))}</a>${r.label?` <span class="muted">${esc(r.label)}</span>`:""}</td><td>${from(r.page)}</td></tr>`).join("")}</tbody></table></div>`;}
function pagePresence(){
  if(!S.isOwner)return `<div class="empty"><h2>Page privée</h2></div>`;
  setTimeout(()=>{presTrack(PRES.route,true);loadPresence();clearInterval(PRES_TIMER);PRES_TIMER=setInterval(()=>{if(curRoute().page!=="presence"){clearInterval(PRES_TIMER);return;}loadPresence();},15000);},300);
  return `<section class="block"><div class="block-head"><h1>Qui est en ligne</h1></div><div id="pres-now"><p class="muted">Chargement…</p></div></section>
  <section class="block"><div class="block-head"><h2>Dernières connexions</h2></div><div id="pres-last"><p class="muted">Chargement…</p></div></section>`;}
function drawPresence(){const a=document.getElementById("pres-now"),b=document.getElementById("pres-last");if(!a||PRES_SEEN==null)return;
  if(PRES_SEEN.error){a.innerHTML=`<p class="muted">Lance <b>update-11-presence.sql</b> puis <b>update-12-en-ligne.sql</b> dans Supabase.</p>`;b.innerHTML="";return;}
  const now=Date.now();const on=r=>now-new Date(r.at).getTime()<ONLINE_MS;
  const users=PRES_SEEN.filter(on),anon=(PRES_VIS||[]).filter(on);
  const n=users.length+anon.length;const inTcg=r=>/^tcg(-|$)/.test(String(r.page||""));const tU=users.filter(inTcg),tA=anon.filter(inTcg);
  a.innerHTML=`<p class="pres-sum"><b>${n}</b> personne${n>1?"s":""} sur le site en ce moment : ${users.length} connectée${users.length>1?"s":""}, ${anon.length} visiteur${anon.length>1?"s":""} non connecté${anon.length>1?"s":""}.</p>
  ${PRES_VIS==null?`<p class="hint">Pour compter aussi les visiteurs non connectés, lance <b>update-12-en-ligne.sql</b> dans Supabase.</p>`:""}
  <div class="pres-tcg"><h3>Dans le TCG <span class="muted">(${tU.length+tA.length})</span></h3>${tU.length+tA.length?`<p class="muted">${tU.length} connecté${tU.length>1?"s":""}${tA.length?`, ${tA.length} non connecté${tA.length>1?"s":""}`:""}</p>${tU.length?`<div class="table-wrap"><table><thead><tr><th>Joueur</th><th>Dans le TCG</th></tr></thead><tbody>${tU.map(r=>`<tr><td>${pageWho(r.user_id)}</td><td>${esc(presPageLabel(r.page).replace(/^TCG · /,""))}</td></tr>`).join("")}</tbody></table></div>`:""}`:`<p class="muted">Personne dans le TCG en ce moment.</p>`}</div>
  ${users.length?`<h3 class="pres-all">Tout le site</h3><div class="table-wrap"><table><thead><tr><th>Joueur</th><th>Page ouverte</th></tr></thead><tbody>${users.map(r=>`<tr><td>${pageWho(r.user_id)}</td><td>${esc(presPageLabel(r.page))}</td></tr>`).join("")}</tbody></table></div>`:""}
  ${anon.length?`<details class="pres-anon"><summary>Visiteurs non connectés (${anon.length})</summary><ul>${anon.map(r=>`<li>${esc(presPageLabel(r.page))}</li>`).join("")}</ul></details>`:""}
  <p class="hint">Mis à jour toutes les 15 secondes. Une personne compte comme en ligne tant qu'une page du site est ouverte chez elle.</p>`;
  const seen=new Set(PRES_SEEN.map(r=>r.user_id));const never=ADM_PROFS.filter(p=>!seen.has(p.id));
  b.innerHTML=PRES_SEEN.length?`<div class="table-wrap"><table><thead><tr><th>Joueur</th><th>Dernière visite</th><th>Dernière page</th></tr></thead><tbody>${PRES_SEEN.map(r=>`<tr><td>${pageWho(r.user_id)}</td><td>${on(r)?`<b class="pres-on">En ligne</b>`:`<span title="${esc(new Date(r.at).toLocaleString("fr-FR"))}">${relTime(r.at)}</span>`}</td><td class="muted">${esc(presPageLabel(r.page))}</td></tr>`).join("")}</tbody></table></div>
  ${never.length?`<p class="hint">${never.length} compte${never.length>1?"s":""} sans visite enregistrée depuis la mise en place du suivi.</p>`:""}`:`<p class="muted">Aucune visite enregistrée pour l'instant.</p>`;}
async function loadAuth(){
  S.me=null;S.isAdmin=false;S.isHost=false;S.hostOrgs=new Set();S.profile=null;S.myClaims=[];S.banned=false;S.invites=null;applyHidden();
  const {data:{session}}=await sb.auth.getSession();
  if(session){S.me=session.user.id;
    const {data:prof}=await sb.from("profiles").select("*").eq("id",S.me).maybeSingle();S.profile=prof||{discord_name:session.user.user_metadata.full_name,avatar_url:session.user.user_metadata.avatar_url,role:"player"};
    S.isAdmin=S.profile.role==="admin";S.isHost=S.isAdmin||S.profile.role==="host";applyHidden();try{window.OCEdit&&OCEdit.resume();}catch(e){}
    const {data:h}=await sb.from("org_hosts").select("org_id").eq("user_id",S.me);(h||[]).forEach(x=>S.hostOrgs.add(x.org_id));
    const {data:cl}=await sb.from("claims").select("player_id,status").eq("user_id",S.me);S.myClaims=cl||[];
    try{const {data:bn,error:be}=await sb.from("bans").select("reason").eq("user_id",S.me).maybeSingle();S.banned=!be&&!!bn;}catch(e){}
    await loadInvites();
  }
  tkCount();
  if(S.me)setTimeout(thanks100,900);
  S.isOwner=false;if(S.me){try{const {data:own}=await sb.rpc("is_owner");S.isOwner=own===true;}catch(e){}}
  S.canEdit=S.isHost;
  if(S.isHost||S.hostOrgs.size)goDirect();
  try{await loadSocial();}catch(e){console.warn(e);}
  presStart();
}
function canOrg(orgId){return S.isAdmin||(!!orgId&&S.hostOrgs.has(orgId));}
async function login(){try{sessionStorage.setItem("oc-after-login",routeStr());}catch(e){}await sb.auth.signInWithOAuth({provider:"discord",options:{redirectTo:location.origin+(PATHMODE?"/":location.pathname)}});}
async function logout(){await sb.auth.signOut();await loadAuth();render();}

async function init(){
  if(!sb){app.innerHTML=`<div class="unavailable"><h2>Configuration manquante</h2><p>Renseigne l'adresse et la clé Supabase dans <code>config.js</code>.</p></div>`;return;}
  db=makeDb();
  try{const {data}=await sb.auth.getSession();if(data&&data.session){try{const back=sessionStorage.getItem("oc-after-login");if(back){sessionStorage.removeItem("oc-after-login");if(back!=="accueil"&&(!location.hash||/access_token/.test(location.hash))&&(location.pathname==="/"||!PATHMODE))history.replaceState(null,"",PATHMODE?routePath(back):location.pathname+"#"+back.replace(/^#/,""));}}catch(e){}}}catch(e){}
  try{await loadAuth();}catch(e){console.warn(e);}
  let lastUid=S.me;
  sb.auth.onAuthStateChange((ev,session)=>{
    const uid=session&&session.user?session.user.id:null;
    if(uid===lastUid&&ev!=="SIGNED_OUT")return;
    lastUid=uid;
    setTimeout(async()=>{try{await loadAuth();}catch(e){console.warn(e);}render();},0);
  });
  if(/[?&]code=/.test(location.search)||/access_token=/.test(location.hash)){const h=/access_token=/.test(location.hash)?"":location.hash;history.replaceState(null,"",location.pathname+h);}
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")sb.auth.getSession();});
  updateRole();
  COLS.forEach(c=>{
    db.collection(c).onSnapshot(snap=>{
      S[c]=snap.docs.map(d=>Object.assign({id:d.id},d.data()));
      S["all"+c[0].toUpperCase()+c.slice(1)]=S[c];applyHidden();
      S.loaded.add(c);scheduleRender();
    },err=>{S.loaded.add(c);toast("Chargement impossible ("+c+") : "+errMsg(err),true);render();});
  });
  setTimeout(infoNotice,1500);
}
function unavailable(){app.innerHTML=`<div class="unavailable"><h2>Données indisponibles ici</h2><p>Ouvre cette page sur claude.ai en étant connecté pour voir et modifier le wiki.</p></div>`;}

let lastPage="";
window.addEventListener("scroll",()=>{if(lastPage)scrollPos[lastPage]=window.scrollY;},{passive:true});
/* Entrée d'une page : cartes en cascade (seulement quand on arrive sur la page) */
let freshTimer=null;
let revealIO=null;
function playEntrance(){
  moveNavInd();
  return; // animations d'entrée en cascade désactivées (sobriété) : même rendu qu'avec « réduire les animations »
  if(reduceMotion.matches)return;
  app.querySelectorAll(".og-grid,.crowns,.classement,.stiles,.grid,.nw-grid,.ins-grid,.pc-grid,.cal-l").forEach(g=>{[...g.children].forEach((c,i)=>c.style.setProperty("--i",Math.min(i,18)));});
  app.querySelectorAll("table.votes tr").forEach(tr=>{[...tr.children].forEach((c,i)=>c.style.setProperty("--c",Math.min(i,24)));});
  /* Chaque bloc s'anime quand il arrive à l'écran, pas avant */
  if(revealIO)revealIO.disconnect();
  const targets=[...app.querySelectorAll(":scope > *, .wiki-main > *, .infobox")].filter(el=>!el.classList.contains("wiki")&&!el.classList.contains("wiki-main"));
  const vh=window.innerHeight;
  const go=el=>{const was=el.classList.contains("pending");el.classList.remove("pending");el.classList.add("fresh");if(was)el.classList.add("rev");onReveal(el);setTimeout(()=>el.classList.remove("fresh","rev"),3200);};
  revealIO=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){revealIO.unobserve(e.target);go(e.target);}}),{rootMargin:"0px 0px -8% 0px"});
  targets.forEach(el=>{const r=el.getBoundingClientRect();if(r.top<vh*.92)go(el);else{el.classList.add("pending");revealIO.observe(el);}});
  if(pageOf(lastPage)==="accueil")heroLetters();
}
/* Titre de l'accueil : les lettres tombent une à une, puis un reflet passe (une fois par visite) */
function heroLetters(){
  return; // désactivé : effet décoratif retiré (sobriété)
  const t=app.querySelector(".hx-t");if(!t)return;
  try{if(sessionStorage.getItem("oc-hero"))return;sessionStorage.setItem("oc-hero","1");}catch(e){}
  const txt=t.textContent;t.setAttribute("aria-label",txt);
  t.innerHTML=[...txt].map((ch,i)=>`<span class="hx-ch" aria-hidden="true" style="--i:${i}">${ch===" "?"&nbsp;":esc(ch)}</span>`).join("");
  t.classList.add("lettering");
  setTimeout(()=>{if(!document.body.contains(t))return;t.textContent=txt;t.classList.remove("lettering");t.classList.add("shine");setTimeout(()=>t.classList.remove("shine"),1400);},40*txt.length+700);
}
function onReveal(el){}
/* Barre sous l'onglet actif : elle glisse d'un onglet à l'autre */
function moveNavInd(){
  const nav=document.querySelector("nav.main");if(!nav)return;
  let ind=nav.querySelector(".nav-ind");if(!ind){ind=document.createElement("span");ind.className="nav-ind";ind.setAttribute("aria-hidden","true");nav.appendChild(ind);}
  const a=nav.querySelector("a[aria-current]");
  if(!a){ind.style.opacity="0";return;}
  const first=!ind.dataset.on;ind.dataset.on="1";if(first)ind.classList.add("instant");
  ind.style.opacity="1";ind.style.width=a.offsetWidth+"px";ind.style.transform=`translateX(${a.offsetLeft}px)`;ind.style.top=(a.offsetTop+a.offsetHeight-2)+"px";
  if(first)requestAnimationFrame(()=>ind.classList.remove("instant"));
}
window.addEventListener("resize",()=>{const i=document.querySelector(".nav-ind");if(i){i.classList.add("instant");moveNavInd();requestAnimationFrame(()=>i.classList.remove("instant"));}});
/* Images : elles apparaissent en fondu une fois chargées, au lieu de surgir */
document.addEventListener("load",e=>{if(e.target.tagName==="IMG")e.target.classList.remove("ld");},true);
document.addEventListener("error",e=>{if(e.target.tagName==="IMG")e.target.classList.remove("ld");},true);
/* Les cartes s'inclinent légèrement vers le curseur */
if(window.matchMedia("(hover:hover) and (pointer:fine)").matches){
  let tiltEl=null;const TILT=".og,.stile,.ccard,.pc,.pin-card";
  const reset=()=>{if(!tiltEl)return;tiltEl.classList.remove("tilting");tiltEl.style.removeProperty("--rx");tiltEl.style.removeProperty("--ry");tiltEl=null;};
  document.addEventListener("pointermove",e=>{
    if(reduceMotion.matches||e.pointerType!=="mouse")return;
    const el=e.target.closest&&e.target.closest(TILT);
    if(tiltEl&&tiltEl!==el)reset();
    if(!el)return;tiltEl=el;el.classList.add("tilting");
    const r=el.getBoundingClientRect();const x=(e.clientX-r.left)/r.width-.5,y=(e.clientY-r.top)/r.height-.5;
    const k=r.width>260?.55:1;
    el.style.setProperty("--rx",(-y*8*k).toFixed(2)+"deg");el.style.setProperty("--ry",(x*10*k).toFixed(2)+"deg");
    el.style.setProperty("--mx",((x+.5)*100).toFixed(1)+"%");el.style.setProperty("--my",((y+.5)*100).toFixed(1)+"%");
  },{passive:true});
  document.addEventListener("pointerleave",reset);
}
bindSearchBox(document.getElementById("gsearch"));
let _rt=null;function scheduleRender(){if(_rt)return;_rt=requestAnimationFrame(()=>{_rt=null;if(isTyping())return setTimeout(scheduleRender,400);render();});}
function isTyping(){const a=document.activeElement;return !!(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)&&a.closest("main")&&a.id!=="search"&&a.id!=="hsearch");}
function render(){
  normalizeUrl();
  try{presTrack(routeStr());}catch(e){}
  if(S.loaded.size<COLS.length){app.innerHTML='<p class="loading">Chargement…</p>';return;}
  const h=routeStr();
  const i=h.indexOf("-");const page=i<0?h:h.slice(0,i);const id=i<0?"":h.slice(i+1);
  const navKey={org:"orgs",saison:"saisons",joueur:"joueurs"}[page]||page;
  document.querySelectorAll("[data-nav]").forEach(a=>{if(a.dataset.nav===navKey)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current");});
  let html;
  CUR_ORG=null;
  if(page==="org")CUR_ORG=id;
  if(page==="saison"){const ss=season(id);CUR_ORG=ss?ss.orgId:null;}
  switch(page){
    case "orgs":html=pageOrgs();break;
    case "saisons":html=pageSeasons();break;
    case "org":html=pageOrg(id);break;
    case "saison":html=pageSeason(id);break;
    case "joueurs":html=pagePlayers();break;
    case "joueur":html=pagePlayer(id);break;
    case "moi":{const mp=myPlayer();if(mp){location.replace("#joueur-"+mp.id);return;}location.replace("#joueurs");return;}
    case "annonces":html=pageNews();break;
    case "admin":html=pageAdmin();break;
    case "journal":html=pageJournal();break;
    case "tickets":location.replace("#contribuer");return;
    case "calendrier":html=pageCalendar(id);break;
    case "contribuer":html=pageContrib();break;
    case "merci":html=pageThanks();break;
    case "legal":html=pageLegal();break;
    case "guide":html=pageGuide();break;
    case "qualite":html=pageQuality();break;
    case "comptes":html=pageAccounts();break;
    case "presence":html=pagePresence();break;
    case "clics":html=pageClicks();break;
    case "social":html=pageSocial(id);break;
    default:html=pageHome();
  }
  const keepFocus=document.activeElement&&document.activeElement.id==="search";
  app.innerHTML=html;
  bindSearch(page);bindSearchBox(document.getElementById("hsearch"));
  themeFor(page,id);updateRole();if(page==="social")bindSocial();
  if(keepFocus){const s=document.getElementById("search");if(s){s.focus();s.setSelectionRange(s.value.length,s.value.length);}}
  const title={guide:"Comment ça marche",presence:"Qui est en ligne",clics:"Clics sur les liens",comptes:"Comptes inscrits",qualite:"Qualité des données",merci:"Remerciements",contribuer:"Contribuer",calendrier:"Calendrier",tickets:"Contribuer",social:"Messages",orgs:"ORGs",saisons:"Saisons",joueurs:"Joueurs",annonces:"Annonces",palmares:"Palmarès"}[page];
  document.title=title?title+" | ORG-Central":"ORG-Central";
  const arrived=h!==lastPage;
  lastPage=h;
  if(!reduceMotion.matches)app.querySelectorAll("img").forEach(i=>{if(!i.complete)i.classList.add("ld");});
  if(arrived)playEntrance();else moveNavInd();
}
window.addEventListener("hashchange",()=>{withTransition(()=>{render();window.scrollTo(0,0);},lastPage,routeStr());});
const ICO={"lock": "<rect x=\"4\" y=\"11\" width=\"16\" height=\"10\" rx=\"2\"/><path d=\"M8 11V7a4 4 0 0 1 8 0v4\"/>", "trophy": "<path d=\"M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z\"/><path d=\"M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3\"/>", "link": "<path d=\"M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1\"/><path d=\"M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1\"/>", "eye": "<path d=\"M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>", "pin": "<path d=\"M12 17v5M9 3h6l-1 6 4 4H6l4-4-1-6z\"/>", "cal": "<rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M3 10h18M8 3v4M16 3v4\"/>", "mail": "<rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"2\"/><path d=\"m3 7 9 6 9-6\"/>"};
function ico(n,sz){return `<svg class="ico" width="${sz||14}" height="${sz||14}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICO[n]||""}</svg>`;}
function shareBtn(k,id){return `<button type="button" class="share-btn" data-act="share" data-k="${k}" data-id="${esc(id)}" title="Copier un lien qui affiche un aperçu sur Discord">${ico("link")} Partager</button>`;}
async function shareLink(k,id){const u=location.origin+routePath(({s:"saison",o:"org",j:"joueur"}[k])+"-"+id);
  try{await navigator.clipboard.writeText(u);toast("Lien copié : colle-le sur Discord pour afficher l'aperçu");}catch(_){window.prompt("Copie ce lien :",u);}}
function notFound(what){return `<div class="empty"><h2>${what} introuvable</h2><p class="muted">Cette page a peut-être été supprimée.</p><a class="btn" href="#accueil">Retour à l'accueil</a></div>`;}

function seasonCard(s){
  const o=org(s.orgId)||{};const n=(s.cast||[]).length;
  const meta=[dateRange(s),n?`${n} joueurs`:(s.slots?`${esc(s.slots)} places`:"")].filter(Boolean).join(", ");
  return `<a class="card" href="#saison-${esc(s.id)}">${slogo(s,"md")}<div class="card-body"><div class="top-line">${chip(s.status)} ${tags(o)}</div><h3>${esc(o.name||"ORG inconnue")}</h3><p class="sub">${esc(seasonName(s))}</p>${meta?`<p class="meta">${meta}</p>`:""}</div></a>`;
}
function orgCard(o){
  const ss=seasonsOf(o.id);const last=ss[ss.length-1];
  return `<a class="card" href="#org-${esc(o.id)}">${logo(o,"md")}<div class="card-body"><div class="top-line">${last?chip(last.status):""} ${tags(o)}</div><h3>${esc(o.name)}</h3><p class="meta">${o.tag?esc(o.tag)+", ":""}${ss.length} saison${ss.length>1?"s":""}${o.hosts?", Host : "+esc(o.hosts):""}</p></div></a>`;
}
function playerCard(p){
  const h=historyOf(p.id);const wins=h.filter(x=>isSeasonWinner(x.s,x.c)).length;const aw=awardsOf(p.id).length;
  const av=avatarOf(p);
  const card=`<a class="ptile" href="#joueur-${esc(p.id)}"><span class="ptile-pic">${av?`<img src="${esc(imgSrc(av))}" alt="" loading="lazy" style="${p.avatar&&av===p.avatar?framing(p.avatarPos):""}">`:`<i>${esc(initials(p.pseudo))}</i>`}</span><b>${esc(p.pseudo)}${p.ownerUid?` <span class="pl-ok" title="Compte relié sur le site">✓</span>`:""}</b>${p.precision?`<small>${esc(p.precision)}</small>`:""}<small>${h.length} saison${h.length>1?"s":""}${wins?` · ${wins} victoire${wins>1?"s":""}`:""}${aw?` · ${aw} award${aw>1?"s":""}`:""}</small></a>`;
  const c=claimChip(p);return c?`<div class="pcard">${card}${c}</div>`:card;
}
function canClaim(){return !!S.me&&!myPlayer();}
function claimPending(id){return S.myClaims.some(c=>c.player_id===id&&c.status==="pending");}
function claimChip(p){
  if(p.ownerUid){return S.me&&p.ownerUid===S.me?`<span class="claim-mini mine">Toi</span>`:"";}
  if(!canClaim())return "";
  if(claimPending(p.id))return `<span class="claim-mini sent">Demande envoyée</span>`;
  if(S.myClaims.some(c=>c.status==="pending"))return "";
  return false?`<span class="claim-mini sent">Demande envoyée</span>`:`<button type="button" class="claim-mini" data-act="claim" data-id="${esc(p.id)}">C'est moi</button>`;
}
function claimBanner(){
  if(!S.me){return `<div class="claim-banner"><div><b>Tu as joué dans une ORG ?</b><p>Connecte-toi avec Discord, cherche ton pseudo et clique « C'est moi » pour récupérer ta fiche.</p></div><button class="btn primary" data-act="login">Se connecter</button></div>`;}
  if(myPlayer())return "";
  const pend=S.myClaims.filter(c=>c.status==="pending").map(c=>player(c.player_id)).filter(Boolean);
  return `<div class="claim-banner"><div><b>Ton compte n'est relié à aucune fiche</b><p>${pend.length?`Demande en attente pour <a href="#joueur-${esc(pend[0].id)}">${esc(pend[0].pseudo)}</a>, un admin va la valider.`:`Cherche ton pseudo ci-dessous et clique « C'est moi ». Tu n'as jamais été casté ? Crée ta fiche.`}</p></div>${pend.length?"":`<button class="btn" data-act="new-mine">Créer ma fiche</button>`}</div>`;
}
function newsHtml(n,showOrg){
  const o=n.orgId?org(n.orgId):null;
  return `<article class="news"><div class="news-top">${showOrg?(o?`${logo(o,"xs")}<a href="#org-${esc(o.id)}">${esc(o.name)}</a> ·`:"<span>Annonce générale</span> ·"):""}<span>${fmtDate(n.date)}</span>${edit(`<span class="actions"><button class="btn sm ghost" data-act="edit-news" data-id="${esc(n.id)}">Modifier</button><button class="btn sm ghost danger" data-act="del-news" data-id="${esc(n.id)}">Supprimer</button></span>`)}</div><h3>${esc(n.title)}</h3>${n.body?`<p>${richText(n.body)}</p>`:""}</article>`;
}
function seasonBlock(title,list,empty){
  return `<section class="block"><div class="block-head"><h2>${title}</h2><span class="count">${list.length}</span></div>${list.length?`<div class="grid">${list.map(seasonCard).join("")}</div>`:`<p class="muted">${empty}</p>`}</section>`;
}

function infobox(img,title,rows,picAct,picId,canPic){
  const im=picAct&&(S.canEdit||canPic)?`<button type="button" class="ib-img picbtn" data-act="${picAct}" data-id="${esc(picId)}" aria-label="Changer l'image">${img}<span class="pb-l">Changer l'image</span></button>`:`<div class="ib-img">${img}</div>`;
  return `<aside class="infobox"><div class="ib-title">${esc(title)}</div>${im}<dl>${rows.filter(r=>r&&r[1]!==""&&r[1]!=null).map(([k,v])=>`<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl></aside>`;
}
function bigImg(v,label){const u=imgSrc(v);return u?`<img src="${esc(u)}" alt="">`:`<span class="ib-ph">${esc(initials(label))}</span>`;}
function castEntry(s,id){return s&&(s.cast||[]).find(c=>c.playerId===id)||null;}
function sName(s,id){if(S.hiddenIds&&S.hiddenIds.has(id)&&!seeAll())return "Joueur anonyme";const c=castEntry(s,id);return c&&c.sPseudo?c.sPseudo:pName(id);}
function sAvatar(s,id){if(noPic(id)||(S.hiddenIds&&S.hiddenIds.has(id)&&!seeAll()))return "";const c=castEntry(s,id);const p=player(id);return (c&&c.sAvatar)||avatarOf(p);}
function sAva(s,id,size){return pic(sAvatar(s,id),sName(s,id),"avatar "+size);}
function splink(s,id){return id?`<a href="#joueur-${esc(id)}">${esc(sName(s,id))}</a>`:"";}
function plink(id){return id?`<a href="#joueur-${esc(id)}">${esc(pName(id))}</a>`:"";}
function orgStats(orgId){
  const m={};const g=id=>m[id]||(m[id]={id,part:0,wins:0,top3:0,awards:0,best:null});
  seasonsOf(orgId).forEach(s=>{(s.cast||[]).forEach(c=>{const x=g(c.playerId);x.part++;const p=Number(c.place);if(p){if(isSeasonWinner(s,c))x.wins++;if(p<=3)x.top3++;if(!x.best||p<x.best)x.best=p;}});(s.awards||[]).forEach(a=>{g(a.playerId).awards++;});});
  return Object.values(m).filter(x=>player(x.id));
}

function pageHome(){
  const live=S.seasons.filter(s=>s.status==="en_cours").sort(byRecent);
  const ins=S.seasons.filter(s=>s.status==="inscriptions").sort(byRecent);
  const ann=S.seasons.filter(s=>s.status==="annoncee").sort(byRecent);
  const done=S.seasons.filter(s=>s.status==="terminee").sort(byRecent);
  const news=[...S.news].sort(byDateDesc).slice(0,3);
  const castN=S.seasons.reduce((n,s)=>n+(isFun(s)?0:(s.cast||[]).length),0);const nSea=S.seasons.filter(s=>!isFun(s)).length;
  const counts=[[S.orgs.length,"ORGs"],[nSea,"saisons"],[S.players.length,"joueurs"],[castN,"participations"]];
  const nf=n=>n.toLocaleString("fr-FR");
  let h=`<section class="hx2"><div><h1 class="hx-t">ORG-Central</h1>
  <p class="lede">Le wiki des ORGs et speeds françaises : ${nf(nSea)} saisons de ${nf(S.orgs.length)} ORGs, ${nf(S.players.length)} joueurs, avec les classements, les votes et les awards. <a href="#guide">Comment ça marche</a></p></div>
  <div class="hero-search"><input id="hsearch" type="search" placeholder="Chercher un joueur, une ORG, une saison" autocomplete="off" aria-label="Rechercher"><div class="gres" hidden></div></div></section>`;
  if(!S.orgs.length){h+=`<div class="empty"><h2>Le wiki est vide</h2>${edit(`<button class="btn primary" data-act="new-org">+ Créer une ORG</button>`)}</div>`;return h;}
  if(live.length){
    const many=live.length>1;
    h+=`<section class="block"><div class="block-head"><h2 class="og-h on" style="margin:0"><span>À l'antenne</span></h2><span class="count">${live.length}</span>${many?`<span class="actions car-nav"><button type="button" class="car-b" data-car="-1" aria-label="Précédent">‹</button><button type="button" class="car-b" data-car="1" aria-label="Suivant">›</button></span>`:""}</div>
    <div class="car" role="region" aria-roledescription="carrousel" aria-label="Saisons à l'antenne"><div class="car-track">${live.map(s=>`<div class="car-s">${spotlight(s)}</div>`).join("")}</div>
    ${many?`<div class="car-dots">${live.map((s,i)=>`<button type="button" data-cdot="${i}" aria-label="${esc(fullSeasonName(s))}"${i===0?' aria-current="true"':""}></button>`).join("")}</div>`:""}</div></section>`;
    setTimeout(bindCarousel,0);
  }
  if(ins.length){const byStart=(a,b)=>(a.start?0:1)-(b.start?0:1)||String(a.start||"").localeCompare(String(b.start||""));
    const grp=[["Format long",ins.filter(x=>(org(x.orgId)||{}).format!=="speed")],["Speed",ins.filter(x=>(org(x.orgId)||{}).format==="speed")]].filter(g=>g[1].length);
    h+=`<section class="block"><div class="block-head"><h2>Inscriptions ouvertes</h2><span class="count">${ins.length}</span></div>${grp.map(([l,list])=>`<h3 class="ins2-h">${l} <span class="muted">${list.length}</span></h3><div class="ins2-grid">${[...list].sort(byStart).map(insCard).join("")}</div>`).join("")}</section>`;}
  if(news.length||S.canEdit)h+=`<section class="block"><div class="block-head"><h2>Dernières annonces</h2><span class="actions"><a class="btn sm ghost" href="#annonces">Tout voir</a>${edit(`<button class="btn sm" data-act="new-news">+ Annonce</button>`)}</span></div>${news.length?`<div class="nw-grid">${news.map(n=>newsCard(n)).join("")}</div>`:`<p class="muted">Aucune annonce pour l'instant.</p>`}</section>`;
  // Prochainement : les saisons annoncées, et celles en inscriptions dont la date de début est connue
  const soon=[...ann,...ins.filter(s=>s.start)];
  if(soon.length)h+=`<section class="block"><div class="block-head"><h2>Prochainement</h2><span class="count">${soon.length}</span></div>${calendarHtml(soon)}</section>`;
  const crowns=done.filter(s=>shownWinner(s)).slice(0,10);
  if(crowns.length)h+=`<section class="block"><div class="block-head"><h2>Derniers sacres</h2><span class="actions"><a class="btn sm ghost" href="#saisons">Toutes les saisons</a></span></div><ol class="wins">${crowns.map(winRow).join("")}</ol></section>`;
  h+=`<section class="block"><div class="block-head"><h2>ORGs</h2><span class="count">${S.orgs.length}</span><span class="actions"><a class="btn sm ghost" href="#orgs">Toutes les ORGs</a></span></div><div class="otiles">${[...S.orgs].sort(byOrgActivity).slice(0,12).map(orgTile).join("")}</div></section>`;
  setTimeout(paintOrgPosters,0);
  return h;
}
function insCard(s){
  const o=org(s.orgId)||{};const a=appsOf(s);const ext=safeUrl(s.signup);
  const meta=[s.slots?`${esc(s.slots)} places`:"",s.start?`Début le ${fmtDate(s.start)}`:"",FORMATS[o.format]||"",PLATFORMS[o.platform]||""].filter(Boolean).join(" · ");
  const join=a.open?`<a class="btn" href="#saison-${esc(s.id)}">Candidater</a>`:ext?`<a class="btn" href="${esc(ext)}" target="_blank" rel="noopener">S'inscrire ↗</a>`:"";
  return `<article class="ins2">
  <a class="ins2-logo" href="#saison-${esc(s.id)}" aria-label="${esc(fullSeasonName(s))}">${pic(s.logo||o.logo||orgLogoVal(o),o.tag||o.name,"logo")}</a>
  <div class="ins2-txt">
    <a class="ins2-org" href="#org-${esc(o.id||"")}">${pic(orgLogoVal(o),o.tag||o.name,"logo xs")}<span>${esc(o.name||"")} · ${esc(seasonShort(s))}</span></a>
    <h3><a href="#saison-${esc(s.id)}">${esc(s.title||seasonShort(s))}</a></h3>
    ${meta?`<p class="ins2-meta">${meta}</p>`:""}
    ${(()=>{const hs=s.hosts||o.hosts||"";return hs?`<p class="ins2-meta">Host${splitNames(hs).length>1?"s":""} : ${hostLinks(hs)}</p>`:"";})()}
    ${a.intro?`<p class="ins2-intro">${esc(a.intro)}</p>`:""}
    <div class="ins2-act"><a class="btn primary" href="#saison-${esc(s.id)}">Voir la saison</a><a class="btn ghost" href="#org-${esc(o.id||"")}">Voir l'ORG</a>${join}</div>
  </div></article>`;
}
function calendarHtml(list){
  const dated=list.filter(s=>s.start).sort((a,b)=>String(a.start).localeCompare(String(b.start))),undated=list.filter(s=>!s.start);
  const today=new Date();today.setHours(0,0,0,0);
  const months={};dated.forEach(s=>{const k=String(s.start).slice(0,7);(months[k]=months[k]||[]).push(s);});
  const row=s=>{const o=org(s.orgId)||{};const d=s.start?new Date(s.start+"T12:00:00"):null;
    const d0=s.start?new Date(s.start+"T00:00:00"):null;const diff=d0?Math.round((d0-today)/864e5):null;const rel=diff==null?"":diff<0?"Date passée":diff===0?"Aujourd'hui":diff===1?"Demain":`Dans ${diff} jours`;
    return `<a class="cal-i" href="#saison-${esc(s.id)}"><div class="cal-d">${d?`<small>${d.toLocaleDateString("fr-FR",{weekday:"short"})}</small><b>${d.getDate()}</b><small>${d.toLocaleDateString("fr-FR",{month:"short"})}</small>`:`<b>?</b><small>à venir</small>`}</div>
    ${pic(s.logo||o.logo,o.tag||o.name,"logo")}<div class="cal-t"><b>${esc(o.name||"")} ${esc(seasonShort(s))}</b><span>${esc(s.title||"")}</span><small>${[s.status==="inscriptions"?`<span class="tag">Inscriptions ouvertes</span>`:"",tags(o),s.slots?`<span class="tag">${esc(s.slots)} places</span>`:"",s.end?`<span class="tag">jusqu'au ${fmtDate(s.end)}</span>`:""].join("")}</small></div>${rel?`<span class="cal-rel${diff!=null&&diff<=7&&diff>=0?" soon":""}">${rel}</span>`:""}</a>`;};
  let h=`<div class="cal">`;
  Object.keys(months).sort().forEach(k=>{const d=new Date(k+"-15T12:00:00");h+=`<div class="cal-m"><h3>${d.toLocaleDateString("fr-FR",{month:"long",year:"numeric"})}</h3><div class="cal-l">${months[k].map(row).join("")}</div></div>`;});
  if(undated.length)h+=`<div class="cal-m"><h3>Date à venir</h3><div class="cal-l">${undated.map(row).join("")}</div></div>`;
  return h+`</div>`;
}
function newsCard(n){
  const o=n.orgId?org(n.orgId):null;const u=o?imgSrc(orgLogoVal(o)):"";const d=n.date?new Date(n.date+"T12:00:00"):null;
  return `<article class="nw"${u?` style="--nwbg:url('${esc(u)}')"`:""}><div class="nw-bg"></div><div class="nw-in">
  <div class="nw-top">${o?`<a class="nw-org" href="#org-${esc(o.id)}">${pic(orgLogoVal(o),o.tag||o.name,"logo")}<span><small>Annonce de</small><b>${esc(o.name)}</b></span></a>`:`<span class="nw-org"><span class="logo nw-gen">★</span><span><small>Annonce</small><b>ORG-Central</b></span></span>`}${d?`<span class="nw-date"><b>${d.getDate()}</b>${d.toLocaleDateString("fr-FR",{month:"short"})}</span>`:""}</div>
  <h3>${esc(n.title)}</h3>${n.body?`<p>${richText(n.body)}</p>`:""}
  ${edit(`<div class="actions"><button class="btn sm ghost" data-act="edit-news" data-id="${esc(n.id)}">Modifier</button><button class="btn sm ghost danger" data-act="del-news" data-id="${esc(n.id)}">Supprimer</button></div>`)}</div></article>`;
}
function sLogoUrl(s){const o=org(s.orgId)||{};return imgSrc(s.logo||o.logo);}

let CAR_T=null;
function bindCarousel(){const car=document.querySelector(".car");if(!car||car._b)return;car._b=1;const tr=car.querySelector(".car-track");const n=tr.children.length;if(n<2)return;
  const cur=()=>Math.round(tr.scrollLeft/tr.clientWidth);
  const go=i=>{i=(i+n)%n;tr.scrollTo({left:i*tr.clientWidth,behavior:"smooth"});};
  const mark=()=>{const i=cur();car.querySelectorAll("[data-cdot]").forEach((d,k)=>d.toggleAttribute("aria-current",k===i));};
  tr.addEventListener("scroll",()=>{clearTimeout(tr._t);tr._t=setTimeout(mark,80);});
  car.closest(".block").querySelectorAll("[data-car]").forEach(b=>b.addEventListener("click",()=>{go(cur()+Number(b.dataset.car));restart();}));
  car.querySelectorAll("[data-cdot]").forEach(d=>d.addEventListener("click",()=>{go(Number(d.dataset.cdot));restart();}));
  let paused=false;car.addEventListener("mouseenter",()=>paused=true);car.addEventListener("mouseleave",()=>paused=false);car.addEventListener("focusin",()=>paused=true);car.addEventListener("focusout",()=>paused=false);
  const restart=()=>{clearInterval(CAR_T);if(matchMedia("(prefers-reduced-motion: reduce)").matches)return;CAR_T=setInterval(()=>{if(!document.body.contains(tr)){clearInterval(CAR_T);return;}if(!paused&&!document.hidden)go(cur()+1);},6500);};
  restart();}
document.addEventListener("click",e=>{const b=e.target.closest&&e.target.closest("[data-spoil]");if(!b)return;e.preventDefault();e.stopPropagation();const w=b.closest(".spoil-wrap");w.classList.add("open");},true);
document.addEventListener("keydown",e=>{const b=e.target.closest&&e.target.closest("[data-spoil]");if(b&&(e.key==="Enter"||e.key===" ")){e.preventDefault();b.closest(".spoil-wrap").classList.add("open");}});
function spotlight(s){
  const o=org(s.orgId)||{};const u=sLogoUrl(s);const n=(s.cast||[]).length;
  let live="";
  if(s.status==="en_cours"&&n){const out=new Set();let last=null,lastR=null;(s.rounds||[]).forEach(r=>{const ids=elimIds(s,r).filter(id=>(s.cast||[]).some(c=>c.playerId===id));ids.forEach(id=>out.add(id));if(ids.length){last=ids;lastR=r;}});
    (s.cast||[]).forEach(c=>{if(Number(c.place)>1&&!out.has(c.playerId))out.add(c.playerId);});
    if(!last){const pl=(s.cast||[]).filter(c=>Number(c.place)>1).sort((a,b)=>Number(a.place)-Number(b.place));if(pl.length){const mn=Number(pl[0].place);last=pl.filter(c=>Number(c.place)===mn).map(c=>c.playerId);}}
    const left=Math.max(0,n-out.size);
    live=`<div class="spot-live"><div class="spot-left"><b>${left}</b><span>/ ${n} encore en jeu</span><i class="spot-bar"><i style="width:${Math.round(left/n*100)}%"></i></i></div>${last&&last.length?`<div class="spot-last"><span class="spot-last-l">Dernier${last.length>1?"s":""} éliminé${last.length>1?"s":""}${lastR&&lastR.label?`, ${esc(lastR.label)}`:""}</span><span class="spoil-wrap"><span class="spoil-btn" role="button" tabindex="0" data-spoil="1">${ico("eye")} Révéler le dernier éliminé</span><span class="spot-last-p spoil-hid">${last.map(id=>{const pp=player(id);const c=(s.cast||[]).find(x=>x.playerId===id)||{};return pp?`<span class="spot-out">${pp.avatar||c.sAvatar?pic(c.sAvatar||avatarOf(pp),pp.pseudo,"avatar xs"):`<span class="avatar xs">${esc(initials(pp.pseudo))}</span>`}<b>${esc(sName(s,id))}</b>${c.place?`<small>${c.place}<sup>e</sup></small>`:""}</span>`:"";}).join("")}</span></span></div>`:""}</div>`;}
  const info=s.status==="en_cours"?(live?"":`${n?`<b>${n}</b> joueur${n>1?"s":""} en jeu`:""}`):s.status==="inscriptions"?`Candidatures ouvertes${s.slots?`, <b>${esc(s.slots)}</b> places`:""}`:`${s.start?`Début le <b>${fmtDate(s.start)}</b>`:"Bientôt"}${s.slots?`, ${esc(s.slots)} places`:""}`;
  return `<a class="spot og" href="#saison-${esc(s.id)}"${u?` data-paint="${esc(u)}"`:""}><div class="og-bg"${u?` style="background-image:url('${esc(u)}')"`:""}></div>
  <div class="spot-in"><div class="spot-logo">${pic(s.logo||o.logo,o.tag||o.name,"logo")}</div><div class="spot-txt">${chip(s.status)}<p class="spot-org">${esc(o.name||"")} ${esc(seasonShort(s))}</p><h3>${esc(s.title||seasonShort(s))}</h3>${info?`<p class="spot-info">${info}</p>`:""}${live}${s.status==="inscriptions"?`<span class="btn primary sm">Candidater →</span>`:`<span class="btn sm">Voir la saison →</span>`}</div></div></a>`;
}
function airItem(s){const o=org(s.orgId)||{};return `<a class="air-i" href="#saison-${esc(s.id)}">${pic(s.logo||o.logo,o.tag||o.name,"logo")}<span><b>${esc(o.name||"")} ${esc(seasonShort(s))}</b><small>${esc(s.title||"")}</small></span>${chip(s.status)}</a>`;}
function winRow(s){const o=org(s.orgId)||{};const ws=winnersOf(s);const w=winnerOf(s);
  return `<li><a class="win-s" href="#saison-${esc(s.id)}">${pic(s.logo||o.logo||orgLogoVal(o),o.tag||o.name,"logo")}<span><small>${esc(o.name||"")}${s.title?" · "+esc(seasonShort(s)):""}${o.format==="speed"?" · Speed":""}</small><b>${esc(s.title||seasonShort(s))}</b></span></a>
  <span class="win-w" aria-label="Gagnant${ws.length>1?"s":""}">${(ws.length?ws:[w]).filter(Boolean).map(x=>{const pl=player(x);return pl?`<a href="#joueur-${esc(pl.id)}">${ava(pl,"xs")}<b>${esc(sName(s,x))}</b></a>`:`<span><b>${esc(sName(s,x))}</b></span>`;}).join("")}</span>
  <span class="win-d">${s.end?fmtDate(s.end):s.start?fmtDate(s.start):""}</span></li>`;}
function crownCard(s){const o=org(s.orgId)||{};const w=winnerOf(s);const u=imgSrc(sAvatar(s,w));
  return `<a class="crown" href="#saison-${esc(s.id)}"><span class="crown-pic">${u?`<img src="${esc(u)}" alt="" loading="lazy">`:`<i>${esc(initials(sName(s,w)))}</i>`}<span class="crown-badge">${pic(s.logo||o.logo,o.tag||o.name,"logo")}</span></span><b>${esc(winnersOf(s).map(x=>sName(s,x)).join(" & ")||sName(s,w))}</b><small>${esc(o.name||"")} ${esc(seasonShort(s))}</small>${s.title?`<small class="crown-t">${esc(s.title)}</small>`:""}</a>`;}
function pickOfDay(){
  const pool=S.seasons.filter(s=>!isFun(s)&&s.status==="terminee"&&(s.cast||[]).length&&shownWinner(s));if(!pool.length)return "";
  const d=new Date();const k=d.getFullYear()*400+d.getMonth()*31+d.getDate();const s=pool[(k*2654435761>>>0)%pool.length];
  const o=org(s.orgId)||{};const cast=sortedCast(s);const pod=cast.filter(c=>Number(c.place)&&Number(c.place)<=3).slice(0,3);const aw=(s.awards||[]).length,rd=(s.rounds||[]).length;
  return `<a class="pod" href="#saison-${esc(s.id)}"><div class="pod-l">${pic(s.logo||o.logo,o.tag||o.name,"logo")}<div><p class="spot-org">${esc(o.name||"")} ${esc(seasonShort(s))}</p><h3>${esc(s.title||seasonShort(s))}</h3><p class="muted">${cast.length} joueurs${rd?`, ${rd} tours de votes`:""}${aw?`, ${aw} awards`:""}${dateRange(s)?`, ${dateRange(s)}`:""}</p></div></div>
  <div class="pod-r">${[1,0,2].map(i=>pod[i]).filter(Boolean).map(c=>`<div class="pod-p p${c.place}">${sAva(s,c.playerId,"md")}<b>${esc(sName(s,c.playerId))}</b><span class="pod-step">${c.place}</span></div>`).join("")}</div></a>`;
}

function filtered(list,q,key){q=q.trim().toLowerCase();return q?list.filter(x=>String(x[key]||"").toLowerCase().includes(q)||String(x.tag||"").toLowerCase().includes(q)):list;}
const ST_RANK={en_cours:0,inscriptions:1,annoncee:2,terminee:3};
function orgActivity(o){
  const ss=seasonsOf(o.id);
  if(!ss.length)return {rank:4,key:"",season:null};
  let best=null;
  ss.forEach(s=>{
    const rank=ST_RANK[s.status]??3;
    const key=rank===3?String(s.end||s.start||"")||periodKey(s.period):String(s.start||s.end||"")||periodKey(s.period);
    const number=Number(s.number)||0;
    if(!best||rank<best.rank||(rank===best.rank&&(key>best.key||(key===best.key&&number>best.number))))best={rank,key,number,season:s};
  });
  return best;
}
function byOrgActivity(a,b){
  const x=orgActivity(a),y=orgActivity(b);
  return x.rank-y.rank||y.key.localeCompare(x.key)||String(a.name).localeCompare(String(b.name),"fr");
}
function orgListHtml(){
  const list=filtered([...S.orgs],S.q.orgs,"name")
    .filter(o=>(!S.f.format||o.format===S.f.format)&&(!S.f.platform||o.platform===S.f.platform)&&(!S.f.concept||o.concept===S.f.concept));
  if(!list.length)return `<p class="muted og-directory-empty">Aucune ORG ne correspond aux filtres actuels.</p>`;
  const entries=list.map(o=>({o,activity:orgActivity(o)}));
  const byName=(a,b)=>String(a.o.name||"").localeCompare(String(b.o.name||""),"fr");
  const byRecent=(a,b)=>b.activity.key.localeCompare(a.activity.key)||byName(a,b);
  const sort=S.f.orgSort==="alpha"?byName:byRecent;
  const groups=[
    {rank:0,key:"live",title:"En cours",subtitle:"Une saison se joue actuellement"},
    {rank:1,key:"recruiting",title:"Recrutement",subtitle:"Les candidatures sont ouvertes"},
    {rank:2,key:"upcoming",title:"Prochainement",subtitle:"Une saison est annoncée, sans recrutement ouvert"},
    {rank:3,key:"archives",title:"Archives",subtitle:"Toutes les saisons renseignées sont terminées"},
    {rank:4,key:"unlisted",title:"Sans saison",subtitle:"Ces ORG n'ont pas encore de saison renseignée"}
  ];
  const sections=groups.map(g=>({...g,items:entries.filter(x=>x.activity.rank===g.rank).sort(sort)})).filter(g=>g.items.length);
  setTimeout(paintOrgPosters,0);
  return `<div class="og-directory">
    <p class="og-directory-meta">${list.length} ORG${list.length>1?"s":""} affichée${list.length>1?"s":""} · Tri ${S.f.orgSort==="alpha"?"alphabétique":"par activité récente"} dans chaque catégorie</p>
    ${sections.map(g=>`<section class="og-section og-section--${g.key}" aria-labelledby="og-section-${g.key}">
      <header class="og-section-head">
        
        <div class="og-section-title"><h2 id="og-section-${g.key}">${g.title}</h2><p>${g.subtitle}</p></div>
        <span class="og-section-count">${g.items.length} ORG${g.items.length>1?"s":""}</span>
      </header>
      <div class="otiles">${g.items.map(x=>orgTile(x.o)).join("")}</div>
    </section>`).join("")}
  </div>`;
}
function orgTile(o){const ss=seasonsOf(o.id);const last=orgActivity(o).season;
  const st={en_cours:"Saison en cours",inscriptions:"Inscriptions ouvertes",annoncee:"Saison annoncée"};
  return `<a class="otile" href="#org-${esc(o.id)}"><span class="otile-pic">${pic(orgLogoVal(o),o.tag||o.name,"logo")}</span><b>${esc(o.name)}</b><small>${last&&st[last.status]?`<span class="otile-st st-${esc(last.status)}">${st[last.status]}</span> · `:""}${ss.length} saison${ss.length>1?"s":""}${o.format==="speed"?" · Speed":""}</small></a>`;}
function orgPoster(o){
  const ss=seasonsOf(o.id);const last=orgActivity(o).season;const lg=orgLogoVal(o);const u=imgSrc(lg);
  const fin=[...ss].reverse().find(s=>s.status==="terminee"&&shownWinner(s));const w=fin?winnerOf(fin):null;
  const hosts=String(o.hosts||"").split(/\s*[,&]\s*|\s+et\s+/).filter(Boolean);const uniq=[...new Set(hosts)];
  const rot=((o.name||"").length%5-2)*0.6;
  return `<a class="og" href="#org-${esc(o.id)}" style="--rot:${rot}deg"${u?` data-paint="${esc(u)}"`:""}>
  <div class="og-bg"${u?` style="background-image:url('${esc(u)}')"`:""}></div>
  <div class="og-top">${last?chip(last.status):""}<span class="og-tags">${tags(o)}</span></div>
  <div class="og-logo">${pic(lg,o.tag||o.name,"logo")}</div>
  <div class="og-body"><h3>${esc(o.name)}</h3>
  ${last?`<p class="og-last">${({en_cours:"Saison en cours",inscriptions:"Inscriptions",annoncee:"Prochaine saison",terminee:"Dernière saison"})[last.status]||"Saison"} : <b>${esc(seasonName(last))}</b></p>`:""}
  <div class="og-stats"><span><b>${ss.length}</b> saison${ss.length>1?"s":""}</span>${w?`<span class="og-win">${ava(player(w),"xs")}<span><small>${winnersOf(fin).length>1?"Derniers vainqueurs":"Dernier vainqueur"}</small>${esc(winnersOf(fin).map(x=>sName(fin,x)).join(" & "))}</span></span>`:""}</div>
  ${uniq.length?`<p class="og-hosts">Host${uniq.length>1?"s":""} : ${uniq.slice(0,4).map(esc).join(", ")}${uniq.length>4?` +${uniq.length-4}`:""}</p>`:""}</div></a>`;
}
function paintOrgPosters(){document.querySelectorAll(".og[data-paint]").forEach(el=>{const u=el.dataset.paint;el.removeAttribute("data-paint");hueColors(u,r=>{if(r){el.style.setProperty("--c1",r.t1);el.style.setProperty("--c2",r.t2);}});});}
S.psort=S.psort||"seasons";S.plink=S.plink||"all";
function playerListHtml(){const st={};const g=id=>st[id]||(st[id]={n:0,w:0,a:0});
  S.seasons.forEach(se=>{if(isFun(se))return;(se.cast||[]).forEach(c=>{const x=g(c.playerId);x.n++;if(isSeasonWinner(se,c))x.w++;});(se.awards||[]).forEach(a=>{if(a.playerId)g(a.playerId).a++;});});
  const k={seasons:"n",wins:"w",awards:"a"}[S.psort];const nm=(a,b)=>String(a.pseudo).localeCompare(String(b.pseudo),"fr");
  let arr=[...S.players];if(S.plink==="linked")arr=arr.filter(p=>p.ownerUid);if(S.plink==="free")arr=arr.filter(p=>!p.ownerUid);
  arr.sort(k?(a,b)=>(g(b.id)[k]-g(a.id)[k])||(g(b.id).n-g(a.id).n)||nm(a,b):nm);
  const list=filtered(arr,S.q.joueurs,"pseudo");
  const lim=S.plim||120;return `<p class="muted pl-count">${list.length} joueur${list.length>1?"s":""}</p>`+(list.length?`<div class="ptiles">${list.slice(0,lim).map(playerCard).join("")}</div>${list.length>lim?`<p style="text-align:center;margin-top:16px"><button type="button" class="btn" data-pmore="1">Afficher plus (${list.length-lim} restants)</button></p>`:""}`:`<p class="muted">Aucun joueur ne correspond.</p>`);}
document.addEventListener("click",e=>{if(e.target.closest&&e.target.closest("[data-pmore]")){S.plim=(S.plim||120)+240;const l=document.getElementById("list");if(l)l.innerHTML=playerListHtml();}});
function playerTools(){const seg=(key,opts)=>`<span class="seg pl-seg">${opts.map(([v,l])=>`<button type="button" data-${key}="${v}" aria-pressed="${S[key]===v}">${l}</button>`).join("")}</span>`;
  const linked=S.players.filter(p=>p.ownerUid).length;
  return `<div class="pl-tools"><label class="pl-l">Trier par</label>${seg("psort",[["seasons","Saisons"],["wins","Victoires"],["awards","Awards"],["name","A → Z"]])}<label class="pl-l">Afficher</label>${seg("plink",[["all","Tous"],["linked",`Inscrits sur le site (${linked})`],["free","Pas encore liés"]])}</div>`;}
document.addEventListener("click",e=>{const b=e.target.closest&&e.target.closest("[data-psort],[data-plink]");if(!b)return;const key=b.dataset.psort!==undefined?"psort":"plink";S[key]=b.dataset[key];S.plim=120;
  b.parentNode.querySelectorAll("button").forEach(x=>x.setAttribute("aria-pressed",x===b));const l=document.getElementById("list");if(l)l.innerHTML=playerListHtml();});
function bindSearch(page){
  const s=document.getElementById("search");if(!s)return;
  s.addEventListener("input",()=>{S.q[page]=s.value;S.plim=120;document.getElementById("list").innerHTML=page==="orgs"?orgListHtml():playerListHtml();});
}

function filterGroup(k,label,map,all){
  const used=new Set(S.orgs.map(o=>o[k]));
  const entries=Object.entries(map).filter(([v])=>used.has(v)||S.f[k]===v);
  if(!entries.length)return "";
  return `<div class="seg" role="group" aria-label="${label}">${[["",all],...entries].map(([v,l])=>`<button type="button" class="seg-b" data-act="filter" data-k="${k}" data-v="${v}" aria-pressed="${S.f[k]===v}">${esc(l)}</button>`).join("")}</div>`;
}
function pageSeasons(){
  const f=S.f;
  let list=S.seasons.filter(s=>{const o=org(s.orgId)||{};return (!f.org||s.orgId===f.org)&&(!f.status||s.status===f.status)&&(!f.format||o.format===f.format)&&(!f.concept||o.concept===f.concept);});
  const oname=s=>String((org(s.orgId)||{}).name||"");
  const dkey=s=>String(s.start||s.end||"");
  if(f.sort==="org")list.sort((a,b)=>oname(a).localeCompare(oname(b),"fr")||(Number(a.number)||0)-(Number(b.number)||0));
  else list.sort((a,b)=>dkey(b).localeCompare(dkey(a))||oname(a).localeCompare(oname(b),"fr")||(Number(b.number)||0)-(Number(a.number)||0));
  const orgSel=`<select id="f-orgfilter" class="search" style="max-width:260px" aria-label="Filtrer par ORG"><option value="">Toutes les ORGs</option>${orgOpts().map(([v,l])=>`<option value="${esc(v)}"${v===f.org?" selected":""}>${esc(l)}</option>`).join("")}</select>`;
  const statusSeg=`<div class="seg" role="group" aria-label="Statut">${[["","Tous"],...Object.entries(STATUS).map(([k,v])=>[k,v.l])].map(([v,l])=>`<button type="button" class="seg-b" data-act="filter" data-k="status" data-v="${v}" aria-pressed="${f.status===v}">${esc(l)}</button>`).join("")}</div>`;
  const sortSeg=`<div class="seg" role="group" aria-label="Trier"><button type="button" class="seg-b" data-act="filter" data-k="sort" data-v="date" aria-pressed="${f.sort==="date"}">Plus récentes</button><button type="button" class="seg-b" data-act="filter" data-k="sort" data-v="org" aria-pressed="${f.sort==="org"}">Par ORG</button></div>`;
  let body;
  if(!list.length)body=`<p class="muted">Aucune saison ne correspond.</p>`;
  else if(f.sort==="org"&&!f.org){
    const groups=[];list.forEach(s=>{const g=groups[groups.length-1];if(g&&g.id===s.orgId)g.items.push(s);else groups.push({id:s.orgId,items:[s]});});
    body=groups.map(g=>{const o=org(g.id)||{name:"ORG inconnue"};return `<div class="block"><div class="block-head">${logo(o,"sm-img")}<h2><a href="#org-${esc(g.id)}" style="text-decoration:none">${esc(o.name)}</a></h2>${tags(o)}<span class="count">${g.items.length}</span></div>${seasonTable(g.items,false)}</div>`;}).join("");
  } else body=seasonTable(list,true);
  return `<section class="block"><div class="block-head"><h1>Saisons</h1><span class="count">${S.seasons.length}</span>${edit(`<span class="actions"><button class="btn primary" data-act="new-season" data-org="${esc(f.org)}">+ Nouvelle saison</button></span>`)}</div>
  <div class="toolbar">${orgSel}${sortSeg}</div><div class="toolbar">${statusSeg}${filterGroup("concept","Jeu",Object.fromEntries(Object.entries(CONCEPTS).filter(([k])=>S.orgs.some(o=>o.concept===k))),"Tous")}${filterGroup("format","Format",FORMATS,"Tous")}</div>
  ${body}</section>`;
}
function seasonTable(list,showOrg){
  return `<div class="table-wrap"><table><thead><tr>${showOrg?"<th>ORG</th>":""}<th>Saison</th><th>Dates</th><th>Statut</th><th class="num">Joueurs</th><th>Vainqueur</th></tr></thead><tbody>${list.map(s=>{const o=org(s.orgId)||{};const w=shownWinner(s);return `<tr class="link" data-href="#saison-${esc(s.id)}">${showOrg?`<td><span class="who">${logo(o,"xs")}${esc(o.name||"ORG inconnue")}</span></td>`:""}<td><a class="who" href="#saison-${esc(s.id)}">${slogo(s,"xs")}${esc(seasonName(s))}</a></td><td>${dateRange(s)||'<span class="muted">—</span>'}</td><td>${chip(s.status)}</td><td class="num">${(s.cast||[]).length||"—"}</td><td>${w?winnersOf(s).map(x=>`<span class="who">${ava(player(x),"xs")}${esc(pName(x))}</span>`).join(" "):"—"}</td></tr>`;}).join("")}</tbody></table></div>`;
}
document.addEventListener("change",e=>{if(e.target.id==="f-orgfilter"){S.f.org=e.target.value;render();}if(e.target.id==="f-concept"){const c=document.getElementById("f-noVotes");if(c)c.checked=CONCEPT_NOVOTES.has(e.target.value);}});
function pageOrgs(){
  return `<section class="block"><div class="block-head"><h1>ORGs</h1><span class="count">${S.orgs.length}</span>${(S.isAdmin?`<span class="actions"><button class="btn primary" data-act="new-org">+ Nouvelle ORG</button></span>`:"")}</div>
  <p class="og-directory-intro">Explore les ORG selon leur activité : saisons en cours, candidatures, annonces et archives. Chaque ORG apparaît une seule fois, dans sa catégorie prioritaire.</p>
  <div class="toolbar"><input id="search" class="search" type="search" placeholder="Rechercher une ORG" aria-label="Rechercher une ORG" value="${esc(S.q.orgs)}">
  ${filterGroup("concept","Jeu",CONCEPTS,"Tous")}${filterGroup("format","Format",FORMATS,"Tous")}${filterGroup("platform","Plateforme",PLATFORMS,"Toutes")}</div>
  <div class="og-directory-controls"><span>Trier dans chaque catégorie</span>
    <div class="seg" role="group" aria-label="Ordre des ORG">
      <button type="button" class="seg-b" data-act="filter" data-k="orgSort" data-v="recent" aria-pressed="${S.f.orgSort!=="alpha"}">Activité récente</button>
      <button type="button" class="seg-b" data-act="filter" data-k="orgSort" data-v="alpha" aria-pressed="${S.f.orgSort==="alpha"}">A → Z</button>
    </div>
  </div>
  <div id="list">${S.orgs.length?orgListHtml():`<div class="empty"><p class="muted">Aucune ORG pour l'instant.</p>${edit(`<button class="btn primary" data-act="new-org">+ Créer une ORG</button>`)}</div>`}</div></section>`;
}

function orgNumbers(o,ss,st){
  if(!ss.length)return "";
  const days=s=>{if(!s.start||!s.end)return null;const d=(new Date(s.end+"T12:00:00")-new Date(s.start+"T12:00:00"))/864e5;return isNaN(d)||d<0?null:Math.round(d)+1;};
  const withD=ss.map(s=>({s,d:days(s)})).filter(x=>x.d);const withC=ss.filter(s=>(s.cast||[]).length);
  const avg=a=>a.length?Math.round(a.reduce((x,y)=>x+y,0)/a.length):0;
  const longest=withD.sort((a,b)=>b.d-a.d)[0];const biggest=[...withC].sort((a,b)=>b.cast.length-a.cast.length)[0];
  const done=ss.filter(s=>s.status==="terminee");const winners=new Set(done.map(shownWinner).filter(Boolean));
  const multi=ss.every(x=>x.external)?[]:st.filter(x=>x.wins>1).sort((a,b)=>b.wins-a.wins);
  const loyal=st.filter(x=>x.part>=3).length;
  const first=ss.map(s=>s.start||periodKey(s.period)).filter(Boolean).sort()[0];
  const sl=s=>`<a href="#saison-${esc(s.id)}">${esc(seasonShort(s))}</a>`;
  const tiles=[
    ["Saisons",ss.length,done.length<ss.length?`${done.length} terminée${done.length>1?"s":""}`:""],
    ["Joueurs différents",st.length,loyal?`${loyal} fidèle${loyal>1?"s":""} (3 saisons ou +)`:""],
    ["Casting moyen",withC.length?avg(withC.map(s=>s.cast.length))+" joueurs":"—",biggest?`Record : ${biggest.cast.length} (${sl(biggest)})`:""],
    ["Durée moyenne",withD.length?avg(withD.map(x=>x.d))+" jours":"—",longest?`Plus longue : ${longest.d} j (${sl(longest.s)})`:""],
    ["Vainqueurs différents",winners.size||"—",multi.length?"Multi-titrés : "+multi.slice(0,4).map(x=>`${plink(x.id)} (${x.wins})`).join(", "):""],
    ["Depuis",first?String(first).slice(0,4):"—",first&&ss.length>1?`${ss.length} saisons en ${Math.max(1,new Date().getFullYear()-Number(String(first).slice(0,4))+1)} an${new Date().getFullYear()-Number(String(first).slice(0,4))>0?"s":""}`:""]];
  if(ss.every(x=>x.external))tiles.splice(4,1);
  const shm=seasonHostMap(o.id);const hosts=[...new Set([...[...shm.values()].map(x=>x.name),...splitNames(o.hosts||"").filter(h=>!shm.has(normName(h)))])];
  const hostRows=hosts.map(h=>{const sr=shm.get(normName(h));const p=S.players.find(p=>normName(p.pseudo)===normName(h)||aliasesOf(p).some(a=>normName(a)===normName(h)));const x=p&&st.find(y=>y.id===p.id);
    return `<span class="on-host">${p?`<a class="who" href="#joueur-${esc(p.id)}">${ava(p,"xs")}${esc(p.pseudo)}</a>`:`<b>${esc(h)}</b>`}<small>${sr?esc(rangeLabel(sr.ss))+(x?" · ":""):""}${x?`a aussi joué ${x.part} saison${x.part>1?"s":""}${x.wins?`, ${x.wins} victoire${x.wins>1?"s":""}`:""}`:sr?"":"host"}</small></span>`;}).join("");
  return `<section class="block"><div class="block-head"><h2>En chiffres</h2></div>
  <div class="on-grid">${tiles.map(([l,v,sub])=>`<div class="on-tile"><span class="on-l">${l}</span><b class="on-v">${v}</b>${sub?`<small>${sub}</small>`:""}</div>`).join("")}</div>
  ${hosts.length?`<div class="on-hosts"><span class="on-l">Hosts</span>${hostRows}</div>`:""}</section>`;}
function pageOrg(id){
  const o=org(id);if(!o)return notFound("ORG");
  const ss=seasonsOf(o.id);const news=S.news.filter(n=>n.orgId===o.id).sort(byDateDesc);
  const st=orgStats(o.id);
  const k=S.f.opal||"wins";const labels={wins:"Victoires",top3:"Top 3",part:"Participations",awards:"Awards"};
  const list=[...st].sort((a,b)=>b[k]-a[k]||b.wins-a.wins||b.top3-a.top3||b.part-a.part).filter(x=>x[k]>0).slice(0,15);
  const extOrg=ss.length&&ss.every(x=>x.external);
  const champ=extOrg?null:[...st].sort((a,b)=>b.wins-a.wins||b.top3-a.top3)[0];
  const box=infobox(bigImg(orgLogoVal(o),o.name),o.name,[
    ["Sigle",esc(o.tag||"")],["Jeu",esc(conceptLabel(o))],["Host(s)",orgHostsHtml(o)],["Format",FORMATS[o.format]||""],["Plateforme",PLATFORMS[o.platform]||""],
    ["Création",o.founded?fmtDate(o.founded):""],["Saisons",String(ss.length)],["Joueurs",String(st.length)],
    ["Plus titré",champ&&champ.wins?`${plink(champ.id)} (${champ.wins})`:""],["Discord",discordCell(o)],["Site officiel",safeUrl(o.website)?`<a href="${esc(safeUrl(o.website))}" target="_blank" rel="noopener">${esc(safeUrl(o.website).replace(/^https?:\/\/(www\.)?/,"").replace(/\/$/,""))} ↗</a>`:""]],"pic-org",o.id);
  const web=safeUrl(o.website);
  const webCard=web?`<a class="ext-site" href="${esc(web)}" target="_blank" rel="noopener"><span class="ext-ic">↗</span><span><b>${ss.length?"Voir aussi le site officiel":"Tout est sur leur site officiel"}</b><small>${esc(web.replace(/^https?:\/\/(www\.)?/,"").replace(/\/$/,""))}</small></span></a>`:"";
  return `<div class="crumbs"><a href="#orgs">ORGs</a><span>/</span><span>${esc(o.name)}</span>${shareBtn("o",o.id)}</div>
  <div class="page-head"><h1>${esc(o.name)}</h1>${edit(`<div class="actions"><button class="btn" data-act="edit-org" data-id="${esc(o.id)}">Modifier</button>${ss.length?`<button class="btn" data-act="season-hosts" data-id="${esc(o.id)}">Hosts par saison</button>`:""}${S.isAdmin?`<button class="btn danger" data-act="del-org" data-id="${esc(o.id)}">Supprimer</button>`:""}</div>`)}</div>
  <div class="wiki"><div class="wiki-main">
  ${o.description?`<p class="desc">${richText(o.description)}</p>`:""}
  ${webCard}
  ${!ss.length&&web?edit(`<p><button class="btn sm" data-act="new-season" data-org="${esc(o.id)}">+ Nouvelle saison</button></p>`):`<section class="block"><div class="block-head"><h2>Saisons</h2><span class="count">${ss.length}</span>${edit(`<span class="actions">${ss.length>1?`<button class="btn sm ghost" data-act="reorder-seasons" data-id="${esc(o.id)}">Réorganiser</button>`:""}<button class="btn primary sm" data-act="new-season" data-org="${esc(o.id)}">+ Nouvelle saison</button></span>`)}</div>
  ${ss.length?`<div class="stiles" id="org-stiles">${[...ss].reverse().map(x=>seasonTile(x,false)).join("")}</div>`:`<p class="muted">Aucune saison renseignée.</p>`}</section>`}
  ${(()=>{const fe=funEventsOf(o.id);return fe.length?`<section class="block"><div class="block-head"><h2>Évènements fun</h2><span class="count">${fe.length}</span></div><p class="hint">Troll, bonus, spéciaux : ils ne comptent pas dans les statistiques des joueurs.</p><div class="stiles">${[...fe].reverse().map(x=>seasonTile(x,false)).join("")}</div></section>`:"";})()}
  ${orgNumbers(o,ss,st)}
  ${st.length&&!extOrg?`<section class="block"><div class="block-head"><h2>Palmarès ${esc(o.name)}</h2></div>
  <div class="tabs" role="group" aria-label="Trier le palmarès">${Object.entries(labels).map(([v,l])=>`<button type="button" data-act="opal" data-v="${v}" aria-pressed="${k===v}">${l}</button>`).join("")}</div>
  <div class="table-wrap"><table class="pal"><thead><tr><th class="num">#</th><th>Joueur</th>${Object.values(labels).map(l=>`<th class="num">${l}</th>`).join("")}<th>Meilleur</th></tr></thead><tbody>
  ${list.map((x,i)=>`<tr class="link" data-href="#joueur-${esc(x.id)}"><td class="num">${i+1}</td><td><a class="who" href="#joueur-${esc(x.id)}">${ava(player(x.id),"xs")}${esc(pName(x.id))}</a></td>${Object.keys(labels).map(v=>`<td class="num${v===k?" hl":""}">${x[v]}</td>`).join("")}<td>${x.best?placeLabel(x.best):"—"}</td></tr>`).join("")}
  </tbody></table></div></section>`:""}
  <section class="block"><div class="block-head"><h2>Annonces</h2><span class="count">${news.length}</span>${edit(`<span class="actions"><button class="btn sm" data-act="new-news" data-org="${esc(o.id)}">+ Annonce</button></span>`)}</div>
  ${news.length?`<div class="news-list">${news.map(n=>newsHtml(n,false)).join("")}</div>`:`<p class="muted">Aucune annonce pour cette ORG.</p>`}
  ${canOrg(o.id)?"":`<p class="org-claim">Tu organises ${esc(o.name)} ? <button type="button" class="linkbtn" data-act="claim-org" data-id="${esc(o.id)}">Réclame l'ORG</button> pour publier ses annonces et tenir sa page à jour.</p>`}</section>
  </div>${box}</div>`;
}

function extSeasonCard(s,o,url){const host=url.replace(/^https?:\/\/(www\.)?/,"").split("/")[0];const n=(s.cast||[]).length;
  return `<a class="ext-site big" href="${esc(url)}" target="_blank" rel="noopener"><span class="ext-ic">↗</span><span><b>Classement, votes et awards sur le site officiel</b><small>${esc(host)}${n?`, ${n} joueurs`:""}</small></span></a>
  <p class="hint">Les résultats de ${esc(o.name)} sont hébergés par l'ORG elle-même. Ils comptent dans les statistiques des profils, mais ne sont pas affichés ici.</p>`;}
function pageSeason(id){
  const s=season(id);if(!s)return notFound("Saison");
  const o=org(s.orgId)||{name:"ORG inconnue"};
  const cast=sortedCast(s);const taupes=cast.filter(c=>isTaupeCast(s,c));const ranked=cast.filter(c=>!isTaupeCast(s,c));const signup=safeUrl(s.signup);const awards=s.awards||[];
  const hasVotes=(s.rounds||[]).length>0;const ext=safeUrl(s.external);
  const by=n=>cast.filter(c=>Number(c.place)===n).map(c=>splink(s,c.playerId)).join(", ");
  const tw=isTaupeOrg(o)&&taupeWins(s);
  const ranking=cast.length?`${taupes.length?`<div class="taupe-panels">${taupes.map(c=>tw
    ?`<a class="taupe-panel won" href="#joueur-${esc(c.playerId)}"><span class="taupe-emblem">?</span><span class="taupe-portrait"><span class="tp-face tp-q">?</span><span class="tp-face tp-av">${sAva(s,c.playerId,"lg")}</span><i class="tp-crown" aria-hidden="true">👑</i></span><span class="taupe-identity"><small>VAINQUEUR DE LA SAISON</small><strong>La taupe a gagné</strong><span>${esc(sName(s,c.playerId))}</span><em>Personne ne l'a démasquée : elle remporte la saison devant tous les enquêteurs.</em></span></a>`
    :`<a class="taupe-panel" href="#joueur-${esc(c.playerId)}"><span class="taupe-emblem">?</span><span class="taupe-portrait">${sAva(s,c.playerId,"lg")}</span><span class="taupe-identity"><small>RÔLE SECRET RÉVÉLÉ</small><strong>LA TAUPE</strong><span>${esc(sName(s,c.playerId))}</span><em>Hors classement des questionnaires</em></span></a>`).join("")}</div>`:""}${tw?`<p class="taupe-note">Ci-dessous, le classement des enquêteurs. Aucun d'eux n'a gagné : la taupe les a tous dupés.</p>`:""}<div class="classement${tw?" taupe-won":""}">${ranked.map((c,i)=>{const pl=Number(c.place);const u=imgSrc(sAvatar(s,c.playerId));const real=c.sPseudo?pName(c.playerId):"";
    const tms=[teamById(s,c.team),teamById(s,c.team2),teamById(s,c.team3)].filter((t,j,arr)=>t&&arr.indexOf(t)===j);
    const sub=[tms.map(t=>`<span class="tdot" style="--tc:${esc(t.color)}">${esc(t.name)}</span>`).join(""),c.note?`<span>${esc(c.note)}</span>`:"",isTaupeOrg(o)&&pl===1?`<span>${taupeWins(s)?"Meilleur enquêteur":"Vainqueur · meilleur enquêteur"}</span>`:"",hasVoteMechanic(s)&&hasVotes&&pl!==1?`<span>${fmtN(votesAgainst(c.playerId,s))} vote${votesAgainst(c.playerId,s)>1?"s":""}</span>`:""].filter(Boolean).join("");
    const rot=(((i*37)%5)-2)*0.7;
    const dq=!pl&&s.status==="terminee";
    return `<a class="ccard${pl&&pl<=3&&!tw?" p"+pl:""}${dq?" dq":""}" style="--rot:${rot}deg" href="#joueur-${esc(c.playerId)}"><span class="cpic">${u?`<img src="${esc(u)}" alt="" loading="lazy">`:esc(initials(sName(s,c.playerId)))}</span>${pl||dq?`<span class="cnum">${pl?String(pl).padStart(2,"0"):"DQ"}</span>`:""}<span class="cname">${esc(sName(s,c.playerId))}</span>${real&&real!==c.sPseudo?`<span class="creal">${esc(real)}</span>`:""}${sub?`<span class="csub">${sub}</span>`:""}</a>`;}).join("")}</div>`:`<p class="muted">${secretOf(s).n?"Le casting est encore secret : les joueurs apparaîtront ici au fur et à mesure qu'ils sont révélés.":"Le casting n'a pas encore été renseigné."}</p>`;
  const sib=seasonsOf(s.orgId,isFun(s)?"only":false);const ix=sib.indexOf(s);const prv=sib[ix-1],nxt=sib[ix+1];
  const box=infobox(bigImg(s.logo||o.logo,o.name),fullSeasonName(s),[
    ["ORG",o.id?`<a href="#org-${esc(o.id)}">${esc(o.name)}</a>`:esc(o.name)],["Saison",esc(seasonShort(s))],["Thème",esc(s.title||"")],["Host(s)",hostLinks(s.hosts||"")],["La taupe",taupes.length?taupes.map(c=>splink(s,c.playerId)).join(", "):""],["Résultat",isTaupeOrg(o)?(taupeWins(s)?"Victoire de la taupe":"Victoire des enquêteurs"):""],
    ["Statut",chip(s.status)],["Dates",dateRange(s)],["Format",FORMATS[o.format]||""],["Joueurs",(cast.length+secretOf(s).n)?String(cast.length+secretOf(s).n):(s.slots?esc(s.slots)+" places":"")],
    ...(ext?[]:[[winnersOf(s).length>1?"Vainqueurs":"Vainqueur",winnersOf(s).map(x=>splink(s,x)).join(" & ")],...(isTaupeOrg(o)?[["Meilleur enquêteur",by(1)],["2e enquêteur",by(2)],["3e enquêteur",by(3)]]:[["2e",by(2)],["3e",by(3)]])]),["Précédente",prv?`<a href="#saison-${esc(prv.id)}">${esc(seasonShort(prv))}</a>`:""],["Suivante",nxt?`<a href="#saison-${esc(nxt.id)}">${esc(seasonShort(nxt))}</a>`:""]],"pic-season",s.id);
  return `<div class="crumbs"><a href="#orgs">ORGs</a><span>/</span><a href="#org-${esc(o.id||"")}">${esc(o.name)}</a><span>/</span><span>${esc(seasonShort(s))}</span>${shareBtn("s",s.id)}</div>
  <div class="page-head"><div><p class="eyebrow">${esc(o.name)} ${esc(seasonShort(s))}${isFun(s)?` <span class="fun-tag">Évènement fun</span>`:""}</p><h1>${esc(s.title||seasonShort(s))}</h1>${isFun(s)?`<p class="hint">Évènement troll, bonus ou spécial : il apparaît sur les profils des joueurs mais ne compte pas dans leurs statistiques.</p>`:""}</div>${edit(`<div class="actions">${appsOf(s).open?"":`<button class="btn" data-act="apptoggle" data-id="${esc(s.id)}">Ouvrir les candidatures</button>`}${secretOf(s).n||!scHost(s.orgId)?"":`<button class="btn" data-act="sc-edit" data-id="${esc(s.id)}">${ico("lock")} Casting secret</button>`}<button class="btn" data-act="edit-season" data-id="${esc(s.id)}">Modifier</button><button class="btn danger" data-act="del-season" data-id="${esc(s.id)}">Supprimer</button></div>`)}</div>
  <div class="wiki"><div class="wiki-main">
  ${s.description?`<p class="desc">${descHtml(s.description)}</p>`:""}
  ${s.status==="inscriptions"&&signup?`<a class="btn cta" href="${esc(signup)}" target="_blank" rel="noopener">Lien d'inscription externe ↗</a>`:""}${signupBlock(s)}${secretBlock(s)}
  ${ext?extSeasonCard(s,o,ext):`
  <section class="block"><div class="block-head"><h2>Classement</h2><span class="count">${cast.length}</span>${cast.length>1?`<button class="btn sm primary tl-open" data-act="tierlist" data-id="${esc(s.id)}">${ico("trophy")} Tier list</button>`:""}${edit(`<span class="actions"><button class="btn sm" data-act="cast" data-id="${esc(s.id)}">Modifier le casting</button>${cast.length?`<button class="btn sm" data-act="slooks" data-id="${esc(s.id)}">Pseudos & photos de saison</button>`:""}</span>`)}</div>${ranking}</section>
  <section class="block"><div class="block-head"><h2>Awards</h2><span class="count">${awards.length}</span>${edit(`<span class="actions"><button class="btn sm" data-act="awards" data-id="${esc(s.id)}">${awards.length?"Modifier les awards":"Ajouter des awards"}</button></span>`)}</div>
  ${awards.length?`<div class="table-wrap"><table class="aw"><tbody>${awards.map(a=>`<tr class="link" data-href="#joueur-${esc(a.playerId)}"><th>${esc(awardLabel(a.name))}</th><td><a class="who" href="#joueur-${esc(a.playerId)}">${sAva(s,a.playerId,"xs")}${esc(sName(s,a.playerId))}</a></td></tr>`).join("")}</tbody></table></div>`:`<p class="muted">Aucun award renseigné.</p>`}</section>
`}
  </div>${box}</div>
  ${ext||(!orgHasVotes(o)&&!hasVotes)?"":`  <section class="block"><div class="block-head"><h2>${isTaupeOrg(o)?"Résultats des questionnaires":"Tableau des votes"}</h2>${edit(`<span class="actions"><button class="btn sm" data-act="votes" data-id="${esc(s.id)}">${isTaupeOrg(o)?"Modifier les scores":hasVotes?"Modifier les votes":"Renseigner les votes"}</button></span>`)}</div>${isTaupeOrg(o)?quizTable(s):votesTable(s)}</section>`}`;
}

function quizTable(s){
  const rounds=s.rounds||[],cast=rankedContestants(s);
  if(!rounds.length||!cast.length)return '<p class="muted">Aucun score de questionnaire renseigné.</p>';
  const eliminated={};
  rounds.forEach((r,i)=>elimIds(s,r).forEach(id=>{if(eliminated[id]===undefined)eliminated[id]=i;}));
  const any=k=>rounds.some(r=>String(r[k]||"").trim());
  const head='<tr><th>Candidat</th>'+rounds.map((r,i)=>'<th>'+esc(r.label||"Questionnaire "+(i+1))+'</th>').join("")+'</tr>';
  const rows=cast.map(c=>'<tr><th><a href="#joueur-'+esc(c.playerId)+'">'+esc(sName(s,c.playerId))+'</a></th>'+
    rounds.map((r,i)=>{const raw=(r.votes||{})[c.playerId];const val=raw==null?"":String(raw).trim();const out=eliminated[c.playerId];
      const cls=out===i?"q-elim":/\(I\)/i.test(val)?"q-immune":/\(T\)/i.test(val)?"q-tie":out!==undefined&&i>out?"out":"";
      return '<td class="'+cls+'">'+esc(val)+'</td>';}).join("")+'</tr>').join("");
  const foot='<tr class="vfoot"><th>Éliminé·e(s)</th>'+rounds.map(r=>'<td class="elim">'+elimHtml(s,r)+'</td>').join("")+'</tr>'+
    (any("recap")?'<tr class="vfoot"><th>Récapitulatif</th>'+rounds.map(r=>'<td class="recap">'+esc(r.recap||"")+'</td>').join("")+'</tr>':"");
  return '<p class="muted" style="margin-bottom:12px">Scores aux questionnaires · (T) égalité · (I) immunité. Il n’y a pas de votes entre candidats.</p><div class="table-wrap"><table class="votes quiz-results"><thead>'+head+'</thead><tbody>'+rows+foot+'</tbody></table></div>';
}
function votesTable(s){
  const rounds=s.rounds||[];const cast=sortedCast(s);
  if(!rounds.length||!cast.length)return `<p class="muted">Les votes n'ont pas été renseignés par le host.</p>`;
  const teams=s.teams||[];
  const elimAt={};rounds.forEach((r,i)=>elimIds(s,r).forEach(id=>{if(elimAt[id]===undefined)elimAt[id]=i;}));
  const any=k=>rounds.some(r=>String(r[k]||"").trim());
  const row=(label,cells,cls)=>`<tr class="${cls||""}"><th>${label}</th>${cells}</tr>`;
  let head="";
  if(any("challenge"))head+=row("Épreuve",rounds.map(r=>`<th class="ep">${esc(r.challenge||"")}</th>`).join(""),"hrow");
  if(any("winner"))head+=row("Gagnée par",rounds.map(r=>`<th class="won"${teamStyle(s,r.winner)}>${esc(r.winner||"")}</th>`).join(""),"hrow");
  head+=row("Tour",rounds.map((r,i)=>`<th>${esc(r.label||"Tour "+(i+1))}</th>`).join(""));
  const body=cast.map(c=>{
    const has3=cast.some(x=>x.team3),has2=cast.some(x=>x.team2);
    const sw=t=>`<i style="background:${esc(t?t.color:"var(--out)")}"></i>`;
    const stripes=teams.length?`<span class="tstripes" aria-hidden="true">${sw(teamById(s,c.team))}${has2?sw(teamById(s,c.team2)):""}${has3?sw(teamById(s,c.team3)):""}</span>`:"";
    return `<tr><th><span class="who">${stripes}<a href="#joueur-${esc(c.playerId)}">${esc(sName(s,c.playerId))}</a></span></th>${rounds.map((r,i)=>{
      const raw=(r.votes||{})[c.playerId];const txt=cellText(raw);
      const e=elimAt[c.playerId];if(!txt)return (e!==undefined&&i>e)?`<td class="out" aria-label="Éliminé·e"></td>`:"<td></td>";
      const tm=teamFor(s,c,r.phase==null?1:r.phase);const el=elimIds(s,r);
      const hit=targetsOf(s,raw).some(t=>el.includes(t));
      return `<td class="${tm?"tc":""}${hit?" hit":""}"${tm?` style="--tc:${esc(tm.color)}"`:""}>${voteHtml(txt)}</td>`;}).join("")}</tr>`;}).join("");
  let foot=row("Éliminé·e(s)",rounds.map(r=>`<td class="elim">${elimHtml(s,r)}</td>`).join(""),"vfoot");
  if(any("recap"))foot+=row("Récapitulatif",rounds.map(r=>`<td class="recap">${colorize(s,r.recap)}</td>`).join(""),"vfoot");
  const legend=teams.length?`<div class="legend">${teams.map(t=>`<span><i class="sw" style="background:${esc(t.color)}"></i>${esc(t.name)}</span>`).join("")}<span><i class="sw" style="background:var(--out)"></i>Éliminé·e</span></div>`:`<div class="legend"><span><i class="sw" style="background:var(--out)"></i>Déjà éliminé·e</span></div>`;
  return `${legend}<div class="table-wrap"><table class="votes"><thead>${head}</thead><tbody>${body}${foot}</tbody></table></div>`;
}

function pagePlayers(){
  return `<section class="block"><div class="block-head"><h1>Joueurs</h1><span class="count">${S.players.length}</span>${edit(`<span class="actions"><button class="btn primary" data-act="new-player">+ Nouveau joueur</button></span>`)}</div>
  ${claimBanner()}
  <div class="toolbar"><input id="search" class="search" type="search" placeholder="${canClaim()?"Cherche ton pseudo":"Rechercher un pseudo"}" aria-label="Rechercher un joueur" value="${esc(S.q.joueurs)}"></div>
  ${playerTools()}
  <div id="list">${S.players.length?playerListHtml():`<div class="empty"><p class="muted">Aucun joueur pour l'instant.</p>${edit(`<button class="btn primary" data-act="new-player">+ Ajouter un joueur</button>`)}</div>`}</div></section>`;
}

function playerByName(n){const k=normName(n);if(!k)return null;let r=null;for(const p of S.players){if(normName(p.pseudo)===k)return p;if(!r&&aliasesOf(p).some(a=>normName(a)===k))r=p;}return r;}
function splitNames(t){return String(t||"").split(/\s*(?:,|&|\/|\bet\b|\(|\)|assist[ée]e?s? par|avec l'aide de)\s*/).map(x=>x.trim()).filter(Boolean);}
/* Hosts par saison : champ « hosts » de chaque saison (pseudos séparés par des virgules) */
function rangeLabel(ss){const nums=[],other=[];ss.forEach(x=>{const n=Number(x.number);if(Number.isFinite(n)&&!(x.customName&&String(x.customName).trim()))nums.push(n);else other.push(seasonShort(x));});
  const u=[...new Set(nums)].sort((a,b)=>a-b),parts=[];for(let i=0;i<u.length;){let j=i;while(j+1<u.length&&u[j+1]===u[j]+1)j++;parts.push(j>i?u[i]+" à "+u[j]:String(u[i]));i=j+1;}
  const n=u.length;let t=n?(n>1?"saisons ":"saison ")+parts.join(", "):"";if(other.length)t+=(t?", ":"")+other.join(", ");return t;}
function seasonHostMap(orgId){const m=new Map();seasonsOf(orgId).forEach(x=>splitNames(x.hosts).forEach(h=>{const k=normName(h);if(!m.has(k))m.set(k,{name:h,ss:[]});m.get(k).ss.push(x);}));return m;}
function orgHostsHtml(o){const m=seasonHostMap(o.id);if(!m.size)return hostLinks(o.hosts||"");
  const extra=splitNames(o.hosts).filter(h=>!m.has(normName(h)));
  return [...[...m.values()].map(x=>hostLinks(x.name)+` <span class="muted">(${esc(rangeLabel(x.ss))})</span>`),...extra.map(h=>hostLinks(h))].join("<br>");}
function hostLinks(t){if(!t)return "";return String(t).split(/(\s*(?:,|&|\/|\bet\b|\(|\)|assist[ée]e?s? par|avec l'aide de)\s*)/).map(part=>{const q=part.trim();if(!q||/^(,|&|\/|et|\(|\)|assist[ée]e?s? par|avec l'aide de)$/.test(q))return esc(part);const pl=playerByName(q);return pl?`<a href="#joueur-${esc(pl.id)}">${esc(part)}</a>`:esc(part);}).join("");}
function richText(t){let h=esc(String(t||""));const links=[];
  h=h.replace(/\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]+|#[\w\-]+)\)/g,(m,a,u)=>{links.push(`<a href="${u}"${u[0]==="#"?"":' target="_blank" rel="noopener noreferrer"'}>${a}</a>`);return "\u0000"+(links.length-1)+"\u0000";});
  h=h.replace(/(^|[\s(])(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g,(m,pre,u)=>`${pre}<a href="${u}" target="_blank" rel="noopener noreferrer">${u.replace(/^https?:\/\//,"").slice(0,60)}</a>`);
  h=h.replace(/(^|[^\w@])@(?:\{([^}\n]{1,40})\}|([^\s@<>{}()\[\],;:!?.'’]+(?:[.'’-][^\s@<>{}()\[\],;:!?.'’]+)*))/g,(m,pre,br,w)=>{const n=br||w;const p=playerByName(n.replace(/&#39;|&amp;/g,x=>x==="&amp;"?"&":"'"));if(!p)return m;links.push(`<a class="mention" href="#joueur-${esc(p.id)}">${esc(br?n:p.pseudo.length&&normName(p.pseudo)===normName(n)?p.pseudo:n)}</a>`);return pre+"\u0000"+(links.length-1)+"\u0000";});
  h=h.replace(/\*\*([^*\n]+)\*\*/g,"<b>$1</b>");
  h=h.replace(/\u0000(\d+)\u0000/g,(m,i)=>links[+i]);
  return h.replace(/\n/g,"<br>");}

function mentionCtx(ta){const v=ta.value.slice(0,ta.selectionStart);const m=v.match(/(?:^|[^\w@])@(\{[^}\n]*|[^\s@{}]*)$/);return m?{q:m[1].replace(/^\{/,""),start:ta.selectionStart-m[1].length-1}:null;}
function mentionHide(box){box.hidden=true;box.innerHTML="";box._i=-1;}
function mentionShow(ta){const box=ta.parentNode.querySelector(".msug");if(!box)return;const c=mentionCtx(ta);if(!c||!c.q&&c.q!==""){mentionHide(box);return;}
  const v=normName(c.q);const list=S.players.map(p=>{const ns=[p.pseudo,...aliasesOf(p)].map(normName);let b=99;ns.forEach((n,i)=>{if(!v)b=Math.min(b,5);else if(n.startsWith(v))b=Math.min(b,i?2:0);else if(n.includes(v))b=Math.min(b,i?4:3);});return [p,b];}).filter(x=>x[1]<99&&(v||historyOf(x[0].id).length)).sort((a,b)=>a[1]-b[1]||historyOf(b[0].id).length-historyOf(a[0].id).length).slice(0,6).map(x=>x[0]);
  if(!list.length){mentionHide(box);return;}
  box._list=list;box._i=0;box._ctx=c;
  box.innerHTML=`<p class="msug-h">Mentionner un joueur</p>`+list.map((p,i)=>`<button type="button" class="psug-i${i===0?" on":""}" data-i="${i}">${ava(p,"sm")}<span class="psug-t"><b>${esc(p.pseudo)}</b>${p.precision?` <span class="muted">(${esc(p.precision)})</span>`:""}<small>${historyOf(p.id).length} saison(s)</small></span></button>`).join("");box.hidden=false;try{box.scrollIntoView({block:"nearest"});}catch(_){}}
function mentionPick(ta,i){const box=ta.parentNode.querySelector(".msug");const p=box._list&&box._list[i];if(!p)return;const c=box._ctx;
  const tag=/^[^\s@<>{}()\[\],;:!?]+$/.test(p.pseudo)&&playerByName(p.pseudo)===p?"@"+p.pseudo:"@{"+p.pseudo+"}";
  const before=ta.value.slice(0,c.start),after=ta.value.slice(ta.selectionStart).replace(/^\}/,"");ta.value=before+tag+" "+after;const pos=(before+tag+" ").length;ta.focus();ta.setSelectionRange(pos,pos);mentionHide(box);}
document.addEventListener("input",e=>{if(e.target.dataset&&e.target.dataset.mention)mentionShow(e.target);if(e.target.id==="f-accent"&&e.target.form&&e.target.form.accentAuto)e.target.form.accentAuto.checked=false;});
document.addEventListener("keydown",e=>{const ta=e.target;if(!(ta.dataset&&ta.dataset.mention))return;const box=ta.parentNode.querySelector(".msug");if(!box||box.hidden)return;const n=(box._list||[]).length;
  if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();box._i=(box._i+(e.key==="ArrowDown"?1:n-1))%n;box.querySelectorAll(".psug-i").forEach((b,i)=>b.classList.toggle("on",i===box._i));}
  else if(e.key==="Enter"||e.key==="Tab"){e.preventDefault();mentionPick(ta,box._i);}else if(e.key==="Escape"){e.preventDefault();e.stopPropagation();mentionHide(box);}},true);
document.addEventListener("mousedown",e=>{const b=e.target.closest&&e.target.closest(".msug .psug-i");if(b){e.preventDefault();mentionPick(b.closest(".msug-wrap").querySelector("textarea"),Number(b.dataset.i));}});
document.addEventListener("focusout",e=>{if(e.target.dataset&&e.target.dataset.mention){const box=e.target.parentNode.querySelector(".msug");setTimeout(()=>{if(box&&document.activeElement!==e.target)mentionHide(box);},150);}});
function descHtml(t){const e=String(t||"");const m=e.match(/^(.*?(?:Organis[ée]e? par|Affiche par)\s*)([^.\n]*)(\..*)?$/s);if(!m)return richText(e);
  return richText(m[1])+hostLinks(m[2])+descHtml(m[3]||"");}
function hostedBy(p){const keys=new Set([p.pseudo,...aliasesOf(p)].map(normName));const orgs=S.orgs.filter(o=>splitNames(o.hosts).some(n=>keys.has(normName(n))));
  const seas=S.seasons.filter(s=>{if(splitNames(s.hosts).some(n=>keys.has(normName(n))))return true;const m=String(s.description||"").match(/Organis[ée]e? par\s*([^.]*)/);return m&&splitNames(m[1]).some(n=>keys.has(normName(n)));});
  const ids=new Set(orgs.map(o=>o.id));seas.forEach(x=>ids.add(x.orgId));return {orgs:[...ids].map(org).filter(Boolean),seasons:seas.sort(byRecent)};}
function statBlock(h,pid){
  const grp=f=>h.filter(x=>f((org(x.s.orgId)||{}).format));
  const st=arr=>{const pl=arr.map(x=>Number(x.c.place)).filter(Boolean);const n=arr.length;const sz=arr.map(x=>(x.s.cast||[]).length).filter(Boolean);
    const rel=arr.filter(x=>Number(x.c.place)&&rankedContestants(x.s).length>1).map(x=>1-(Number(x.c.place)-1)/(rankedContestants(x.s).length-1));
    return {n,w:arr.filter(x=>isSeasonWinner(x.s,x.c)).length,t3:pl.filter(x=>x<=3).length,best:pl.length?Math.min(...pl):null,avg:pl.length?(pl.reduce((a,b)=>a+b,0)/pl.length):null,
      perf:rel.length?Math.round(rel.reduce((a,b)=>a+b,0)/rel.length*100):null,v:arr.some(x=>hasVoteMechanic(x.s))?Math.round(arr.reduce((a,x)=>a+votesAgainst(pid,x.s),0)*100)/100:null,
      aw:arr.reduce((a,x)=>a+(x.s.awards||[]).filter(y=>y.playerId===pid).length,0)};};
  const cols=[["Global",st(h)],["Speed",st(grp(f=>f==="speed"))],["Format long",st(grp(f=>f!=="speed"))]];
  const rows=[["Saisons",x=>x.n],["Victoires",x=>x.w],["Top 3",x=>x.t3],["Meilleure place",x=>x.best?placeLabel(x.best):"—"],["Performance",x=>x.perf==null?"—":x.perf+" %"],...(h.some(x=>hasVoteMechanic(x.s))?[["Votes reçus",x=>x.v==null?"—":fmtN(x.v)]]:[]),["Awards",x=>x.aw]];
  return `<section class="block"><div class="block-head"><h2>Statistiques</h2></div><div class="pstats"><span></span>${cols.map(([t])=>`<span class="ph">${t}</span>`).join("")}${rows.map(([l,f])=>`<span class="pl">${l}</span>${cols.map(([,x],i)=>`<span class="pv${i===0?" g":""}">${x.n?f(x):"—"}</span>`).join("")}`).join("")}</div><p class="muted" style="font-size:.8rem;margin-top:6px">Performance : 100 % = premier du classement, 0 % = dernier du classement, en moyenne sur les saisons.</p></section>`;
}
function pStatsData(h,pid){
  const grp=f=>h.filter(x=>f((org(x.s.orgId)||{}).format));
  const st=arr=>{const pl=arr.map(x=>Number(x.c.place)).filter(Boolean);
    const rel=arr.filter(x=>Number(x.c.place)&&rankedContestants(x.s).length>1).map(x=>1-(Number(x.c.place)-1)/(rankedContestants(x.s).length-1));
    return {n:arr.length,w:arr.filter(x=>isSeasonWinner(x.s,x.c)).length,t3:pl.filter(x=>x<=3).length,best:pl.length?Math.min(...pl):null,avg:pl.length?(pl.reduce((a,b)=>a+b,0)/pl.length):null,
      perf:rel.length?Math.round(rel.reduce((a,b)=>a+b,0)/rel.length*100):null,v:arr.some(x=>hasVoteMechanic(x.s))?Math.round(arr.reduce((a,x)=>a+votesAgainst(pid,x.s),0)*100)/100:null,
      fb:arr.filter(x=>{const n=rankedContestants(x.s).length;return n>1&&Number(x.c.place)===n;}).length,aw:arr.reduce((a,x)=>a+(x.s.awards||[]).filter(y=>y.playerId===pid).length,0)};};
  return {all:st(h),speed:st(grp(f=>f==="speed")),long:st(grp(f=>f!=="speed"))};}
function pStatsHtml(h,pid){const D=pStatsData(h,pid);const showVotes=h.some(({s})=>hasVoteMechanic(s));
  const modes=[["all","Tout"],["speed","Speed"],["long","Format long"]].filter(([k])=>k==="all"||D[k].n);
  const cell=(v,l,cls)=>`<div class="sb-c${cls?" "+cls:""}"><b>${v}</b><span>${l}</span></div>`;
  const board=x=>`<div class="sb${showVotes?"":" sb-no-votes"}">${cell(x.n,"saison"+(x.n>1?"s":""))}${cell(x.w,"victoire"+(x.w>1?"s":""),"gold")}${cell(x.t3,"top 3")}${cell(x.best?x.best+"<sup>"+(x.best===1?"er":"e")+"</sup>":"—","meilleure place")}${cell(x.perf==null?"—":x.perf+" %","performance")}${showVotes?cell(x.v==null?"—":fmtN(x.v),"votes reçus"):""}${cell(x.fb,"first boot"+(x.fb>1?"s":""),x.fb?"red":"")}${cell(x.aw,"award"+(x.aw>1?"s":""))}</div>`;
  return `<section class="block pstat-b"><div class="sb-head"><span class="sb-live">Stats</span>${modes.length>1?`<span class="pk-tabs" role="tablist">${modes.map(([k,l])=>`<button type="button" role="tab" data-pm="${k}" aria-selected="${k==="all"}">${l}</button>`).join("")}</span>`:""}</div>
  ${modes.map(([k])=>`<div class="pk-pane" data-pane="${k}"${k==="all"?"":" hidden"}>${board(D[k])}</div>`).join("")}
  <p class="muted" style="font-size:.8rem;margin:8px 0 0">Performance : 100 % = premier du classement, 0 % = dernier, en moyenne sur les saisons (10<sup>e</sup> sur 20 ≈ 53 %).</p></section>`;}
document.addEventListener("click",e=>{const b=e.target.closest&&e.target.closest("[data-pm]");if(!b)return;const sec=b.closest(".pstat-b");
  sec.querySelectorAll("[data-pm]").forEach(x=>x.setAttribute("aria-selected",x===b));sec.querySelectorAll(".pk-pane").forEach(x=>x.hidden=x.dataset.pane!==b.dataset.pm);
  const m=b.dataset.pm;document.querySelectorAll(".pc-grid .pc[data-fmt]").forEach(x=>x.hidden=m!=="all"&&x.dataset.fmt!==m);
  document.querySelectorAll(".trophy[data-fmt],.tr-i[data-fmt]").forEach(x=>x.hidden=m!=="all"&&x.dataset.fmt!==m);});
function medal(pl,n){pl=Number(pl);if(!pl)return `<span class="pp-place">—</span>`;const cls=pl===1?"m1":pl===2?"m2":pl===3?"m3":"";return `<span class="pp-place ${cls}">${pl===1?ico("trophy")+" Vainqueur":pl+"<small>e</small>"}${n&&pl!==1?`<em>/ ${n}</em>`:""}</span>`;}

function frameEditor(p,kind){if(!p)return;const key=kind==="banner"?"banner":"avatar";const src=imgSrc(p[key]);if(!src)return;
  const f=Object.assign({x:50,y:50,z:1},p[key+"Pos"]||{});
  openModal({title:kind==="banner"?"Recadrer la bannière":"Recadrer la photo",body:`<p class="hint">Fais glisser l'image pour choisir la partie visible, et zoome avec le curseur.</p>
    <div class="fr-box ${kind}"><img id="fr-img" src="${esc(src)}" alt="" draggable="false"></div>
    <label class="fr-zoom"><span>Zoom</span><input type="range" id="fr-z" min="1" max="3" step="0.01" value="${f.z}"></label>
    <p><button type="button" class="btn sm ghost" id="fr-reset">Recentrer</button></p>`,
    onMount:form=>{const img=form.querySelector("#fr-img"),box=form.querySelector(".fr-box"),z=form.querySelector("#fr-z");
      const apply=()=>{img.setAttribute("style",framing(f));};apply();
      let drag=null;
      box.addEventListener("pointerdown",e=>{drag={x:e.clientX,y:e.clientY,fx:f.x,fy:f.y};box.setPointerCapture(e.pointerId);box.classList.add("on");});
      box.addEventListener("pointermove",e=>{if(!drag)return;const r=box.getBoundingClientRect();const k=100/f.z;f.x=Math.max(0,Math.min(100,drag.fx-(e.clientX-drag.x)/r.width*k*1.6));f.y=Math.max(0,Math.min(100,drag.fy-(e.clientY-drag.y)/r.height*k*1.6));apply();});
      const end=()=>{drag=null;box.classList.remove("on");};box.addEventListener("pointerup",end);box.addEventListener("pointercancel",end);
      z.addEventListener("input",()=>{f.z=Number(z.value);apply();});
      form.querySelector("#fr-reset").addEventListener("click",()=>{f.x=50;f.y=50;f.z=1;z.value=1;apply();});},
    onSave:async()=>{await db.doc("players/"+p.id).update({[key+"Pos"]:{x:Math.round(f.x*10)/10,y:Math.round(f.y*10)/10,z:Math.round(f.z*100)/100},updatedAt:nowIso()});toast("Cadrage enregistré");}});}
function pagePlayer(id){
  const p=player(id);if(!p)return notFound("Joueur");
  const h=historyOf(p.id);
  const aw=awardsOf(p.id);
  const orgsPlayed=sortMyOrgs(p,[...new Set(h.map(x=>x.s.orgId))].map(org).filter(Boolean));const notes=(p.orgNotes&&typeof p.orgNotes==="object")?p.orgNotes:{};
  const mine=!!(S.me&&p.ownerUid===S.me);const canPic=S.canEdit||mine;
  const awc={};aw.forEach(({a})=>{const k=awardLabel(a.name);awc[k]=(awc[k]||0)+1;});
  const trophies=Object.keys(awc).length?`<section class="block"><div class="block-head"><h2>Awards</h2><span class="count">${aw.length}</span></div><div class="pp-aw">${Object.entries(awc).sort((x,y)=>y[1]-x[1]||x[0].localeCompare(y[0],"fr")).map(([n,c])=>`<span class="pp-awc">${esc(n)}${c>1?` <b>×${c}</b>`:""}</span>`).join("")}</div></section>`:"";
  const hb=hostedBy(p);
  const host=hb.orgs.length?`<section class="block"><div class="block-head"><h2>Host</h2><span class="count">${hb.orgs.length}</span></div><div class="pp-hosts">${hb.orgs.map(o=>{const ss=hb.seasons.filter(x=>x.orgId===o.id);return `<a class="pp-host" href="#org-${esc(o.id)}">${pic(orgLogoVal(o),o.name,"pp-hl")}<span><b>${esc(o.name)}</b><small>${ss.length?esc(rangeLabel(ss)):(FORMATS[o.format]||"ORG")}</small></span></a>`;}).join("")}</div></section>`:"";
  const rOrd=Array.isArray(p.runOrder)?p.runOrder:[];const rNotes=(p.runNotes&&typeof p.runNotes==="object")?p.runNotes:{};
  if(rOrd.length){const ri=x=>{const i=rOrd.indexOf(x.s.id);return i<0?1e6:i;};h.sort((a,b)=>ri(a)-ri(b));}
  const canArrange=mine||S.isAdmin;
  const runs=h.map(({s,c})=>{const o=org(s.orgId)||{};const n=rankedContestants(s).length;const pl=Number(c.place);const mole=isTaupeCast(s,c);const sa=(s.awards||[]).filter(a=>a.playerId===p.id);
    const lg=imgSrc(s.logo||o.logo||orgLogoVal(o));const won=isSeasonWinner(s,c);const med=won?" m1":pl===1?" q1":pl===2?" m2":pl===3?" m3":"";const fb=!mole&&n>1&&pl===n;
    return `<a class="pc${med}${fb?" fb":""}${mole?" taupe":""}${won?" season-winner":""}" data-sid="${esc(s.id)}" data-fmt="${o.format==="speed"?"speed":"long"}" href="#saison-${esc(s.id)}" title="${esc(fullSeasonName(s))}"${lg&&!med?` data-pc-src="${esc(lg)}"`:""}>
      <div class="pc-art">${lg?`<img src="${esc(lg)}" alt="" loading="lazy">`:`<span class="pc-ph">${esc(initials(o.name||"?"))}</span>`}
        <div class="pc-rank">${mole?`<b>TAUPE</b>`:pl?`<b>${pl}<sup>${pl===1?"er":"e"}</sup></b>${n?`<i>/ ${n}</i>`:""}`:`<b>—</b>`}</div>${fb?`<span class="pc-tag">First boot</span>`:""}${o.format==="speed"?`<span class="pc-fmt">Speed</span>`:""}</div>
      <p class="pc-org">${esc(o.name||"ORG")} ${esc(seasonShort(s))}</p><p class="pc-t">${esc(s.title||"")}</p>
      ${mole&&won?`<p class="pc-note">Taupe victorieuse</p>`:mole?`<p class="pc-note">La taupe</p>`:isTaupeOrg(o)&&pl===1&&!won?`<p class="pc-note">Meilleur enquêteur</p>`:c.note?`<p class="pc-note">${esc(c.note)}</p>`:""}${sa.length?`<p class="pc-aw">${sa.map(a=>`<span>${esc(awardLabel(a.name))}</span>`).join("")}</p>`:""}${rNotes[s.id]?`<p class="pc-my">« ${esc(rNotes[s.id])} »</p>`:""}</a>`;}).join("");
  setTimeout(()=>document.querySelectorAll(".pc[data-pc-src],.pin-card[data-pc-src]").forEach(a=>hueColors(a.dataset.pcSrc,r=>{if(r)a.style.setProperty("--pc",r.t1);})),0);
  const bn=imgSrc(p.banner);const av=avatarOf(p);
  const facts=[pronounsOf(p)&&`<span>${esc(pronounsOf(p))}</span>`,p.discord&&`<span>Discord : <b>${esc(p.discord)}</b></span>`,aliasesOf(p).length&&`<span>aussi « ${aliasesOf(p).map(esc).join(" », « ")} »</span>`,gamesOf(p).length&&`<span>Joue sur : <b>${gamesOf(p).map(g=>GAMES[g]).join(", ")}</b></span>`].filter(Boolean);
  const wins=h.filter(x=>isSeasonWinner(x.s,x.c)).length,top3=h.filter(x=>{const n=Number(x.c.place);return n&&n<=3;}).length;
  const pins=sortMyOrgs(p,(Array.isArray(p.pinnedOrgs)?p.pinnedOrgs:[]).map(org).filter(Boolean));
  const avIm=av?`<img src="${esc(imgSrc(av))}" alt="" style="${p.avatar&&av===p.avatar?framing(p.avatarPos):""}">`:`<span class="pf-ini">${esc(initials(p.pseudo))}</span>`;
  const orgRow=o=>{const hs=h.filter(x=>x.s.orgId===o.id);const w=hs.filter(x=>isSeasonWinner(x.s,x.c)).length;const best=Math.min(...hs.map(x=>Number(x.c.place)).filter(Boolean),999);const host=hb.orgs.some(x=>x.id===o.id);
    return [hs.length?hs.length+" saison"+(hs.length>1?"s":""):"",w?w+" victoire"+(w>1?"s":""):best<999?"meilleure place : "+best+"e":"",host?"host":""].filter(Boolean).join(" · ");};
  const fun=funOf(p.id);
  const tabs=[["parcours","Parcours",h.length],["orgs","ORGs",orgsPlayed.length],["stats","Stats",""],trophies?["awards","Awards",aw.length]:null,host?["host","Host",hb.orgs.length]:null,fun.length?["fun","Fun",fun.length]:null].filter(Boolean);
  return `<div class="crumbs"><a href="#joueurs">Joueurs</a><span>/</span><span>${esc(p.pseudo)}</span>${shareBtn("j",p.id)}</div>
  <div class="pf">
    <div class="pf-cover${bn?"":" nobn"}">${bn?`<img src="${esc(bn)}" alt="" style="${framing(p.bannerPos)}">`:""}${canPic?`<span class="pf-cover-b">${bn?`<button type="button" class="btn sm" data-act="frame-banner" data-id="${esc(p.id)}">Recadrer</button>`:""}<button type="button" class="btn sm" data-act="edit-banner" data-id="${esc(p.id)}">${bn?"Changer la bannière":"Ajouter une bannière"}</button></span>`:""}</div>
    <div class="pf-head${bn?"":" nobn"}">
      <div class="pf-avw">${canPic?`<button type="button" class="pf-av picbtn" data-act="pic-player" data-id="${esc(p.id)}" aria-label="Changer la photo">${avIm}<span class="pb-l">Changer</span></button>${p.avatar?`<button type="button" class="pf-fr" data-act="frame-avatar" data-id="${esc(p.id)}" aria-label="Recadrer la photo">Recadrer</button>`:""}`:`<div class="pf-av">${avIm}</div>`}</div>
      <div class="pf-main">
        <h1>${esc(p.pseudo)}${p.precision?` <small>(${esc(p.precision)})</small>`:""}${p.ownerUid?` <span class="pl-ok" title="Compte relié sur le site">✓</span>`:""}</h1>
        ${facts.length||mine?`<p class="pf-facts">${mine?`<span class="pf-me">C'est ton profil</span>`:""}${facts.join("")}</p>`:""}
        ${p.tagline?`<p class="pf-tag">« ${esc(p.tagline)} »</p>`:""}
        ${p.bio?`<div class="pf-bio">${richText(p.bio)}</div>`:""}
        <div class="pf-act">${playerActions(p)}</div>
      </div>
      <dl class="pf-nums">
        <div><dd>${h.length}</dd><dt>saison${h.length>1?"s":""}</dt></div><div><dd>${wins}</dd><dt>victoire${wins>1?"s":""}</dt></div><div><dd>${top3}</dd><dt>top 3</dt></div><div><dd>${aw.length}</dd><dt>award${aw.length>1?"s":""}</dt></div>${hb.orgs.length?`<div><dd>${hb.orgs.length}</dd><dt>host</dt></div>`:""}
      </dl>
    </div>
    ${pins.length?`<section class="pf-fav"><h2 class="pf-h">ORGs favorites</h2><div class="pf-fav-row">${pins.map(o=>`<a class="pf-fo" href="#org-${esc(o.id)}"><span class="pf-fo-pic">${pic(orgLogoVal(o),o.tag||o.name,"logo")}</span><b>${esc(o.name)}</b><small>${esc(orgRow(o))}</small>${notes[o.id]?`<small class="pf-note">« ${esc(notes[o.id])} »</small>`:""}</a>`).join("")}</div></section>`:""}
    <nav class="pf-tabs" role="tablist" aria-label="Sections du profil">${tabs.map(([k,l,n],i)=>`<button type="button" role="tab" data-pftab="${k}" aria-selected="${i===0}">${l}${n!==""&&n!=null?` <span>${n}</span>`:""}</button>`).join("")}</nav>
    <div class="pf-pane" data-pfpane="parcours">
      ${canArrange&&h.length>1?`<p class="pf-tools"><button type="button" class="btn sm" data-act="arrange-runs" data-id="${esc(p.id)}">Organiser mes saisons</button></p>`:""}
      ${h.length?`<div class="pc-grid">${runs}</div>`:`<p class="muted">Ce joueur n'apparaît encore dans aucun casting.</p>`}
    </div>
    <div class="pf-pane" data-pfpane="orgs" hidden>${orgsPlayed.length?`<ul class="pf-orgs">${orgsPlayed.map(o=>`<li><a href="#org-${esc(o.id)}">${pic(orgLogoVal(o),o.tag||o.name,"logo")}<span><b>${esc(o.name)}</b><small>${esc(orgRow(o))}</small></span></a>${notes[o.id]?`<p class="pf-note">« ${esc(notes[o.id])} »</p>`:""}</li>`).join("")}</ul>`:`<p class="muted">Aucune ORG pour l'instant.</p>`}</div>
    <div class="pf-pane" data-pfpane="stats" hidden>${h.length?pStatsHtml(h,p.id):`<p class="muted">Pas encore de statistiques.</p>`}</div>
    ${trophies?`<div class="pf-pane" data-pfpane="awards" hidden>${trophies}</div>`:""}
    ${host?`<div class="pf-pane" data-pfpane="host" hidden>${host}</div>`:""}
    ${fun.length?`<div class="pf-pane" data-pfpane="fun" hidden><p class="hint">Évènements troll, bonus ou spéciaux : ils ne comptent pas dans les statistiques.</p><div class="pc-grid">${fun.map(({s,c})=>{const o=org(s.orgId)||{};const pl=Number(c.place);const n=(s.cast||[]).filter(x=>Number(x.place)).length;const lg=imgSrc(s.logo||o.logo||orgLogoVal(o));
      return `<a class="pc pc-fun" href="#saison-${esc(s.id)}" title="${esc(fullSeasonName(s))}"><div class="pc-art">${lg?`<img src="${esc(lg)}" alt="" loading="lazy">`:`<span class="pc-ph">${esc(initials(o.name||"?"))}</span>`}<div class="pc-rank">${pl?`<b>${pl}<sup>${pl===1?"er":"e"}</sup></b>${n?`<i>/ ${n}</i>`:""}`:`<b>—</b>`}</div><span class="pc-fmt">Fun</span></div>
        <p class="pc-org">${esc(o.name||"ORG")} ${esc(seasonShort(s))}</p><p class="pc-t">${esc(s.title||"")}</p>${c.note?`<p class="pc-note">${esc(c.note)}</p>`:""}</a>`;}).join("")}</div></div>`:""}
  </div>`;
}
document.addEventListener("click",e=>{const b=e.target.closest&&e.target.closest("[data-pftab]");if(!b)return;const root=b.closest(".pf");
  root.querySelectorAll("[data-pftab]").forEach(x=>x.setAttribute("aria-selected",x===b));root.querySelectorAll("[data-pfpane]").forEach(x=>x.hidden=x.dataset.pfpane!==b.dataset.pftab);});

function pageNews(){
  const list=[...S.news].sort(byDateDesc);
  return `<section class="block"><div class="block-head"><h1>Annonces</h1><span class="count">${list.length}</span>${edit(`<span class="actions"><button class="btn primary" data-act="new-news">+ Nouvelle annonce</button></span>`)}</div>
  ${list.length?`<div class="nw-grid">${list.map(n=>newsCard(n)).join("")}</div>`:`<p class="muted">Aucune annonce pour l'instant.</p>`}</section>`;
}

let downOnOverlay=false;
modalRoot.addEventListener("mousedown",e=>{downOnOverlay=e.target.classList&&e.target.classList.contains("overlay");});
modalRoot.addEventListener("click",e=>{
  const t=e.target;
  if(t.classList&&t.classList.contains("overlay")){if(downOnOverlay)closeModal();return;}
  if(t.closest&&t.closest("[data-close]"))closeModal();
});
let modalTrigger=null,closeTimer=null,lastPress=null,lastPressAt=0;
/* Safari ne donne pas le focus aux boutons cliqués : on retient le dernier élément appuyé */
document.addEventListener("pointerdown",e=>{lastPress=e.target.closest&&e.target.closest("button,a,label,[data-act]");lastPressAt=Date.now();},true);
document.addEventListener("keydown",e=>{
  if(modalRoot.hidden)return;
  if(e.key==="Escape"){closeModal();return;}
  if(e.key==="Tab"){ /* le focus reste dans la fenêtre */
    const f=[...modalRoot.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter(x=>!x.disabled&&x.offsetParent!==null);
    if(!f.length)return;const first=f[0],last=f[f.length-1];
    if(e.shiftKey&&document.activeElement===first){last.focus();e.preventDefault();}
    else if(!e.shiftKey&&document.activeElement===last){first.focus();e.preventDefault();}
  }
});
function closeModal(){
  if(modalRoot.hidden)return;
  const ov=modalRoot.querySelector(".overlay");const t=modalTrigger;modalTrigger=null;
  const done=()=>{clearTimeout(closeTimer);closeTimer=null;modalRoot.hidden=true;modalRoot.innerHTML="";document.body.classList.remove("noscroll");
    if(t&&document.body.contains(t))t.focus({preventScroll:true});};
  if(!ov||reduceMotion.matches){done();return;}
  ov.classList.add("is-closing");ov.classList.remove("is-open");
  closeTimer=setTimeout(done,200);
}
function anchorDialog(ov,trigger){
  const d=ov&&ov.querySelector(".dialog");if(!d||!trigger||!document.body.contains(trigger))return;
  const r=trigger.getBoundingClientRect();if(!r.width&&!r.height)return;
  const b=d.getBoundingClientRect();
  d.style.transformOrigin=`${Math.round(r.left+r.width/2-b.left)}px ${Math.round(r.top+r.height/2-b.top)}px`;
}
// Remerciement pour les 100 comptes inscrits : affiché une seule fois par compte, jusqu'au 14 novembre 2026 à 10 h 58 (heure de Paris).
const THANKS100_END=Date.parse("2026-11-14T09:58:00Z");
async function contribCount(){const [rp,cr]=await Promise.all([sb.rpc("contributors").then(r=>r,e=>({})),sb.from("credits").select("id,data").then(r=>r,e=>({}))]);
  const keys=new Set();const keyOf=n=>normName(n)||String(n||"").toLowerCase();
  (rp.data||[]).forEach(r=>{const pl=linkedPlayer(r.user_id);keys.add(pl?"p:"+pl.id:keyOf(r.name||r.user_id));});
  (cr.data||[]).map(r=>r.data||{}).filter(c=>c.kind!=="source").forEach(c=>{let pl=c.playerId?player(c.playerId):null;if(!pl&&!c.playerId){const m=S.players.filter(p=>normName(p.pseudo)===normName(c.name));if(m.length===1)pl=m[0];}keys.add(pl?"p:"+pl.id:keyOf(c.name));});
  return keys.size;}
async function thanks100(){if(!S.me||Date.now()>THANKS100_END)return;const k="oc-merci100b-"+S.me;
  try{if(localStorage.getItem(k))return;}catch(e){return;}
  if(!modalRoot.hidden||!S.loaded.has("seasons")||!S.loaded.has("orgs")){setTimeout(thanks100,2000);return;}
  try{localStorage.setItem(k,"1");}catch(e){}
  const nf=n=>Number(n).toLocaleString("fr-FR");
  const [acc,contrib]=await Promise.all([sb.from("profiles").select("id",{count:"exact",head:true}).then(r=>r.count,()=>null),contribCount().catch(()=>null)]);
  const nOrg=S.orgs.length,nSpeed=S.orgs.filter(o=>o.format==="speed").length;
  const parts=S.seasons.reduce((t,x)=>t+(Array.isArray(x.cast)?x.cast.length:0),0);
  const nm=(linkedPlayer(S.me)||{}).pseudo||(S.profile&&S.profile.discord_name)||"";
  const tile=(v,l,sub)=>`<div class="m100-t"><b>${v==null?"—":nf(v)}</b><span>${l}</span>${sub?`<small>${sub}</small>`:""}</div>`;
  openModal({title:"Merci pour les 100 comptes",saveLabel:"Continuer",body:`<div class="merci100">
    <p>${nm?`Merci ${esc(nm)} !`:"Merci !"} ORG-Central vient de passer les <b>100 comptes inscrits</b>. Chaque saison ajoutée, chaque erreur signalée, chaque fiche complétée rend le site plus juste pour toute la communauté.</p>
    <div class="m100-grid">${tile(Math.max(acc||0,100),"comptes inscrits")}${tile(nOrg,"ORGs et speeds renseignées",`dont ${nf(nSpeed)} speed${nSpeed>1?"s":""}`)}${tile(parts,"participations")}${tile(contrib,"contributeurs")}</div>
    <p>S'il manque une saison, une ORG ou un détail, passe par <a href="#contribuer" data-close="1">Contribuer</a>.</p></div>`,
    onSave:async()=>{}});
  const c=modalRoot.querySelector('.dfoot .btn.ghost');if(c)c.remove();}
// Information sur les données et appel à contributeurs : 3 affichages maximum par navigateur, jusqu'au 24 novembre 2026 à 17 h (heure de Paris).
const NOTICE_END=Date.parse("2026-11-24T16:00:00Z"),NOTICE_KEY="oc-info-legal-1122",NOTICE_MAX=3;
function infoNotice(){if(Date.now()>NOTICE_END)return;let n=0;
  try{n=parseInt(localStorage.getItem(NOTICE_KEY)||"0",10)||0;}catch(e){return;}
  if(n>=NOTICE_MAX)return;
  if(!modalRoot.hidden||!S.loaded.has("players")){setTimeout(infoNotice,2000);return;}
  const set=v=>{try{localStorage.setItem(NOTICE_KEY,String(v));}catch(e){}};set(n+1);
  openModal({title:"Information : protection des données et retrait des fiches",saveLabel:"Fermer",wide:true,body:`<div class="infonote">
    <p>Depuis le 22 novembre 2026, les dispositions suivantes s'appliquent sur ORG-Central.</p>
    <ol>
    <li>Une page « Mentions légales et confidentialité » est disponible en bas de chaque page. Elle indique l'éditeur du site, les hébergeurs, les données conservées, leur finalité et leur durée de conservation.</li>
    <li>Un joueur dont la fiche est reliée à son compte peut la retirer du wiki depuis sa fiche (bouton « Me retirer du wiki »). Le profil et la photo ne sont alors plus affichés, et le nom est remplacé par « Joueur anonyme » dans les castings et les classements. Les résultats des saisons sont conservés. La fiche peut être réaffichée à tout moment.</li>
    <li>Toute personne, connectée ou non, peut demander le retrait d'une fiche depuis celle-ci (bouton « Demander le retrait »). L'indication d'un pseudo Discord est facultative. Les demandes sont traitées par les administrateurs.</li>
    <li>Les clics vers les liens extérieurs (serveurs Discord et sites des ORGs) sont enregistrés à des fins de sécurité, afin de pouvoir identifier l'origine d'un raid ou d'un abus. Ces données, ainsi que les données de présence, ne sont consultables que par les administrateurs et sont supprimées après 30 jours.</li>
    </ol>
    <p>Pour toute question : Naries ou Layte, sur Discord.</p>
    <h3>Appel à contributeurs : conception et développement du site</h3>
    <p>Une partie du site a été réalisée à l'aide d'outils d'intelligence artificielle. Nous souhaitons réduire puis arrêter cet usage, et confier la conception et l'évolution du site à des membres de la communauté.</p>
    <p>Nous recherchons des personnes ayant des compétences en webdesign, en développement web (HTML, CSS, JavaScript) ou en gestion de bases de données. Toute aide, même ponctuelle, sera utile.</p>
    <p>Les personnes intéressées peuvent contacter Naries ou Layte sur Discord.</p></div>`,
    onSave:async()=>{set(NOTICE_MAX);},
    onMount:()=>{const c=modalRoot.querySelector('.dfoot .btn.ghost');if(c){c.removeAttribute("data-close");c.textContent="Consulter la page";c.addEventListener("click",()=>{set(NOTICE_MAX);closeModal();location.hash="legal";});}}});
}
function openModal(o){
  if(closeTimer){clearTimeout(closeTimer);closeTimer=null;}
  const active=(lastPress&&Date.now()-lastPressAt<1500&&!modalRoot.contains(lastPress))?lastPress:document.activeElement;
  if(!modalTrigger&&active&&active!==document.body&&!modalRoot.contains(active))modalTrigger=active;
  const saveLabel=o.saveLabel||"Enregistrer";
  modalRoot.innerHTML=`<div class="overlay"><div class="dialog${o.wide?" wide":""}" role="dialog" aria-modal="true" aria-labelledby="mtitle"><form id="mform" novalidate>
  <header class="dhead"><h2 id="mtitle">${esc(o.title)}</h2><button type="button" class="icon-btn" data-close="1" aria-label="Fermer">×</button></header>
  <div class="dbody">${o.body}</div>
  <footer class="dfoot"><span class="ferr" id="ferr" role="alert"></span><button type="button" class="btn ghost" data-close="1">Annuler</button><button type="submit" class="btn ${o.danger?"danger solid":"primary"}" id="msave">${esc(saveLabel)}</button></footer></form></div></div>`;
  modalRoot.hidden=false;document.body.classList.add("noscroll");
  {const ov=modalRoot.querySelector(".overlay");anchorDialog(ov,modalTrigger);if(reduceMotion.matches)ov.classList.add("is-open");else requestAnimationFrame(()=>requestAnimationFrame(()=>ov.classList.add("is-open")));}
  const form=document.getElementById("mform");form._img={};
  form.addEventListener("submit",async ev=>{
    ev.preventDefault();
    const btn=document.getElementById("msave"),ferr=document.getElementById("ferr");ferr.textContent="";
    const bad=[...form.querySelectorAll("[required]")].find(i=>!String(i.value).trim());
    if(bad){ferr.textContent="Remplis le champ « "+(bad.dataset.label||"obligatoire")+" ».";bad.focus();return;}
    btn.disabled=true;btn.textContent="Enregistrement…";
    try{await o.onSave(form);closeModal();}
    catch(err){if(err&&err.keep){btn.disabled=false;btn.textContent=saveLabel;return;}console.error(err);ferr.textContent=errMsg(err);btn.disabled=false;btn.textContent=saveLabel;}
  });
  bindImages(form);
  if(o.onMount)o.onMount(form);
  const first=form.querySelector(".dbody input:not([type=file]),.dbody select,.dbody textarea");if(first)first.focus({preventScroll:true});
}
function confirmModal(title,text,label,fn){openModal({title,body:`<p>${text}</p>`,saveLabel:label,danger:true,onSave:fn});}

function field(label,input,hint){return `<label class="field"><span class="flabel">${label}</span>${input}${hint?`<span class="hint">${hint}</span>`:""}</label>`;}
function frDay(d){const m=String(d||"").match(/^(\d{4})-(\d{2})-(\d{2})/);return m?m[3]+"/"+m[2]+"/"+m[1]:(d||"");}
function isoDay(v,lbl){v=String(v||"").trim();if(!v)return "";let m=v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);let y,mo,d;
  if(m){y=+m[1];mo=+m[2];d=+m[3];}else{m=v.match(/^(\d{1,2})[\/.\- ](\d{1,2})[\/.\- ](\d{2}|\d{4})$/);if(!m)throw new Error("Date "+lbl+" invalide : écris-la comme 15/03/2024.");d=+m[1];mo=+m[2];y=+m[3];if(y<100)y+=2000;}
  const dt=new Date(Date.UTC(y,mo-1,d));if(dt.getUTCMonth()!==mo-1||dt.getUTCDate()!==d)throw new Error("Date "+lbl+" invalide : "+v+" n'existe pas.");
  return y+"-"+String(mo).padStart(2,"0")+"-"+String(d).padStart(2,"0");}
function dayInp(name,val){return `<div class="dayin">${inp(name,frDay(val),'placeholder="jj/mm/aaaa" maxlength="10" autocomplete="off" inputmode="numeric" data-day="1"')}<button type="button" class="daybtn" data-daypick="${name}" title="Choisir dans le calendrier" aria-label="Choisir dans le calendrier">${ico("cal")}</button><input type="date" class="daynat" tabindex="-1" aria-hidden="true" data-dayfor="${name}" value="${esc(/^\d{4}-\d{2}-\d{2}$/.test(val||"")?val:"")}"></div>`;}
document.addEventListener("input",e=>{const t=e.target;
  if(t.dataset&&t.dataset.day&&!(e.inputType||"").startsWith("delete")&&/^[\d\/]*$/.test(t.value)&&(/^\d+$/.test(t.value)||t.dataset.auto==="1")){if(t.value.split("/").some((x,i,a)=>i<a.length-1&&x.length!==2)){t.dataset.auto="";return;}t.dataset.auto="1";let d=t.value.replace(/[^\d]/g,"").slice(0,8);t.value=d.length>4?d.slice(0,2)+"/"+d.slice(2,4)+"/"+d.slice(4):d.length>2?d.slice(0,2)+"/"+d.slice(2):d;}
  if(t.dataset&&t.dataset.dayfor){const x=document.getElementById("f-"+t.dataset.dayfor);if(x&&t.value)x.value=frDay(t.value);}});
document.addEventListener("change",e=>{if(e.target.name==="pin"&&e.target.checked&&e.target.form&&e.target.form.querySelectorAll("[name=pin]:checked").length>3){e.target.checked=false;toast("3 ORGs épinglées maximum.",true);}});
document.addEventListener("change",e=>{const t=e.target;if(t.dataset&&t.dataset.dayfor){const x=document.getElementById("f-"+t.dataset.dayfor);if(x&&t.value)x.value=frDay(t.value);}});
document.addEventListener("click",e=>{const b=e.target.closest&&e.target.closest("[data-daypick]");if(!b)return;const n=b.parentNode.querySelector(".daynat");const x=document.getElementById("f-"+b.dataset.daypick);
  try{const iso=isoDay(x.value,"");if(iso)n.value=iso;}catch(_){}
  try{n.showPicker();}catch(_){n.focus();n.click();}});
function inp(name,val,attrs){return `<input id="f-${name}" name="${name}" value="${esc(val==null?"":val)}" ${attrs||""}>`;}
function area(name,val,attrs){return `<div class="msug-wrap"><textarea id="f-${name}" name="${name}" data-mention="1" ${attrs||""}>${esc(val||"")}</textarea><div class="psug msug" hidden></div></div>`;}
function sel(name,opts,cur,attrs){return `<select id="f-${name}" name="${name}" ${attrs||""}>${opts.map(([v,l])=>`<option value="${esc(v)}"${String(v)===String(cur==null?"":cur)?" selected":""}>${esc(l)}</option>`).join("")}</select>`;}
function imageField(name,current,label,round,frame,pos){
  const cls=(round?"avatar":"logo")+" lg";
  const fr=frame?`<div class="crop-wrap" data-cropw="${name}"${imgSrc(current)?"":" hidden"}><p class="hint">Fais glisser l'image pour la cadrer, zoome avec le curseur.${frame==="banner"?" Taille conseillée : 1500 × 300 px (format 5:1).":""}</p><div class="fr-box ${frame}" data-crop="${name}" data-pos="${esc(JSON.stringify(pos||{}))}">${imgSrc(current)?`<img src="${esc(imgSrc(current))}" alt="" draggable="false">`:""}</div><label class="fr-zoom"><span>Zoom</span><input type="range" min="1" max="3" step="0.01" data-cropz="${name}"></label><button type="button" class="btn sm ghost" data-cropreset="${name}">Recentrer</button></div>`:"";
  return `<div class="field"><span class="flabel">${label}</span><div class="imgpick drop" data-drop="${name}" tabindex="-1"><span data-prev="${name}">${pic(current,"+",cls)}</span><div><span class="drop-hint"><b>Colle une image (Ctrl+V)</b>, glisse-la ici, ou choisis un fichier :</span><input type="file" id="f-${name}" accept="image/png,image/jpeg,image/webp,image/gif" data-img="${name}" data-cls="${cls}" aria-label="${esc(label)}"><button type="button" class="btn sm ghost" data-clearimg="${name}" style="align-self:flex-start">Retirer l'image</button></div></div>${fr}</div>`;
}
function cropBind(form,box){const name=box.dataset.crop;let f;try{f=Object.assign({x:50,y:50,z:1},JSON.parse(box.dataset.pos||"{}"));}catch(_){f={x:50,y:50,z:1};}form._pos[name]=f;
  const z=form.querySelector(`[data-cropz="${name}"]`);z.value=f.z;
  const apply=()=>{const im=box.querySelector("img");if(im)im.setAttribute("style",framing(f));};apply();box._apply=apply;
  let drag=null;
  box.addEventListener("pointerdown",e=>{if(!box.querySelector("img"))return;drag={x:e.clientX,y:e.clientY,fx:f.x,fy:f.y};box.setPointerCapture(e.pointerId);box.classList.add("on");});
  box.addEventListener("pointermove",e=>{if(!drag)return;const r=box.getBoundingClientRect();const k=100/f.z;f.x=Math.max(0,Math.min(100,drag.fx-(e.clientX-drag.x)/r.width*k*1.6));f.y=Math.max(0,Math.min(100,drag.fy-(e.clientY-drag.y)/r.height*k*1.6));apply();});
  const end=()=>{drag=null;box.classList.remove("on");};box.addEventListener("pointerup",end);box.addEventListener("pointercancel",end);
  z.addEventListener("input",()=>{f.z=Number(z.value);apply();});
  form.querySelector(`[data-cropreset="${name}"]`).addEventListener("click",()=>{f.x=50;f.y=50;f.z=1;z.value=1;apply();});}
function cropSet(form,name,url){const box=form.querySelector(`[data-crop="${name}"]`);if(!box)return;const w=form.querySelector(`[data-cropw="${name}"]`);const f=form._pos[name];
  f.x=50;f.y=50;f.z=1;const z=form.querySelector(`[data-cropz="${name}"]`);if(z)z.value=1;
  if(!url){box.innerHTML="";w.hidden=true;return;}box.innerHTML=`<img src="${url}" alt="" draggable="false">`;w.hidden=false;box._apply();try{w.scrollIntoView({block:"nearest",behavior:"smooth"});}catch(_){}}
function bindImages(form){
  const setImg=(name,f)=>{if(!f||!/^image\//.test(f.type)){toast("Ce n'est pas une image.",true);return;}const i=form.querySelector(`[data-img="${name}"]`);form._img[name]=f;const u=URL.createObjectURL(f);form.querySelector(`[data-prev="${name}"]`).innerHTML=`<img class="${i.dataset.cls}" src="${u}" alt="">`;cropSet(form,name,u);const z=form.querySelector(`[data-drop="${name}"]`);if(z){z.classList.add("ok");setTimeout(()=>z.classList.remove("ok"),900);}};
  form._pos=form._pos||{};form.querySelectorAll("[data-crop]").forEach(b=>cropBind(form,b));
  const fields=[...form.querySelectorAll("[data-img]")].map(i=>i.dataset.img);
  if(!fields.length)return;
  form.querySelectorAll("[data-img]").forEach(i=>{i.addEventListener("change",()=>{const f=i.files&&i.files[0];if(f)setImg(i.dataset.img,f);});});
  form.querySelectorAll("[data-clearimg]").forEach(b=>{
    b.addEventListener("click",()=>{const n=b.dataset.clearimg;form._img[n]="clear";const i=form.querySelector(`[data-img="${n}"]`);i.value="";form.querySelector(`[data-prev="${n}"]`).innerHTML=pic("","+",i.dataset.cls);cropSet(form,n,"");});
  });
  form.querySelectorAll("[data-drop]").forEach(z=>{
    z.addEventListener("dragover",e=>{e.preventDefault();z.classList.add("over");});
    z.addEventListener("dragleave",()=>z.classList.remove("over"));
    z.addEventListener("drop",e=>{e.preventDefault();z.classList.remove("over");const f=e.dataTransfer&&e.dataTransfer.files&&e.dataTransfer.files[0];if(f)setImg(z.dataset.drop,f);});
  });
  const onPaste=e=>{
    if(!document.body.contains(form)){document.removeEventListener("paste",onPaste);return;}
    const items=[...((e.clipboardData&&e.clipboardData.items)||[])];const it=items.find(x=>x.kind==="file"&&/^image\//.test(x.type));
    if(!it)return;e.preventDefault();
    const z=document.activeElement&&document.activeElement.closest&&document.activeElement.closest("[data-drop]");
    setImg(z?z.dataset.drop:fields[0],it.getAsFile());
  };
  document.addEventListener("paste",onPaste);
}
function picForm(kind,obj){
  if(!obj)return;
  if(kind==="org"){const ss=seasonsOf(obj.id);if(ss.length){kind="season";obj=ss[ss.length-1];}}
  const C={org:{k:"logo",col:"orgs/",title:"Changer le logo par défaut",label:"Logo de "+obj.name,round:false,ok:"Logo mis à jour"},
    season:{k:"logo",col:"seasons/",title:"Changer le logo de la saison",label:"Logo de "+fullSeasonName(obj),round:false,ok:"Logo de la saison mis à jour"},
    player:{k:"avatar",col:"players/",title:"Changer la photo de profil",label:"Photo de "+obj.pseudo,round:true,ok:"Photo mise à jour"}}[kind];
  const cur=kind==="season"?(obj.logo||""):obj[C.k];
  openModal({title:C.title,body:imageField(C.k,cur,C.label,C.round)+(kind==="season"?(()=>{const ss=seasonsOf(obj.orgId);return ss[ss.length-1]===obj?`<p class="hint">C'est la saison la plus récente : son logo est aussi celui affiché pour l'ORG.</p>`:"";})():""),
    onSave:async f=>{const v=await resolveImage(f,C.k,cur);await db.doc(C.col+obj.id).update({[C.k]:v,updatedAt:nowIso()});toast(C.ok);}});
}
function vals(form){const o={};new FormData(form).forEach((v,k)=>{if(typeof v==="string")o[k]=v.trim();});return o;}

function resizeImage(file,max){
  return new Promise((res,rej)=>{
    const url=URL.createObjectURL(file);const im=new Image();
    im.onload=()=>{const r=Math.min(1,max/Math.max(im.naturalWidth,im.naturalHeight));const w=Math.max(1,Math.round(im.naturalWidth*r)),h=Math.max(1,Math.round(im.naturalHeight*r));
      const c=document.createElement("canvas");c.width=w;c.height=h;c.getContext("2d").drawImage(im,0,0,w,h);URL.revokeObjectURL(url);
      c.toBlob(b=>b?res(b):rej(new Error("Impossible de traiter cette image.")),"image/webp",.86);};
    im.onerror=()=>{URL.revokeObjectURL(url);rej(new Error("Ce fichier n'est pas une image lisible."));};
    im.src=url;
  });
}
function blobToDataURL(b){return new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=()=>rej(r.error);r.readAsDataURL(b);});}
async function optimizeImages(){
  const isData=v=>typeof v==="string"&&v.startsWith("data:image/");
  const todo=[];S.orgs.forEach(o=>{if(isData(o.logo))todo.push(["orgs",o]);});S.players.forEach(p=>{if(isData(p.avatar)||isData(p.banner))todo.push(["players",p]);});
  S.seasons.forEach(se=>{if(isData(se.logo)||(se.cast||[]).some(c=>isData(c.sAvatar)))todo.push(["seasons",se]);});
  if(!todo.length){toast("Rien à alléger : toutes les images sont déjà optimisées.");return;}
  if(!confirm(todo.length+" fiches contiennent des images intégrées. Les transférer vers le stockage d'images ? (une sauvegarde est téléchargée avant)"))return;
  try{await exportAll();}catch(e){}
  const up=async u=>{const r=await fetch(u);const b=await r.blob();const f=new File([b],"img."+((b.type.split("/")[1]||"png").replace("jpeg","jpg")),{type:b.type||"image/png"});return await storeImage(f);};
  let n=0,ko=0;
  for(const [col,x] of todo){try{const upd={};
      for(const k of ["logo","avatar","banner"])if(isData(x[k]))upd[k]=await up(x[k]);
      if(col==="seasons"&&(x.cast||[]).some(c=>isData(c.sAvatar))){upd.cast=[];for(const c of x.cast)upd.cast.push(isData(c.sAvatar)?Object.assign({},c,{sAvatar:await up(c.sAvatar)}):c);}
      await db.doc(col+"/"+x.id).update(upd);n++;toast("Images allégées : "+n+" / "+todo.length);
    }catch(e){ko++;console.warn(e);}}
  toast(ko?`Terminé : ${n} fiches allégées, ${ko} en erreur.`:`Terminé : ${n} fiches allégées. Le site se charge plus vite.`,!!ko);}
async function storeImage(file,max){
  const b=await resizeImage(file,max||512);const ext=(b.type.split("/")[1]||"png").replace("jpeg","jpg");
  const path=(S.me||"anon")+"/"+uid("i")+"."+ext;
  const {error}=await sb.storage.from("images").upload(path,b,{contentType:b.type,upsert:false});
  if(error)throw sbErr(error);
  return sb.storage.from("images").getPublicUrl(path).data.publicUrl;
}

async function resolveImage(form,name,current){const p=form._img[name];if(p==="clear")return "";if(p instanceof File)return await storeImage(p,name==="banner"?1920:name==="logo"?800:512);return current||"";}

const statusOpts=Object.entries(STATUS).map(([k,v])=>[k,v.l]);
const orgOpts=()=>[...S.orgs].sort((a,b)=>String(a.name).localeCompare(String(b.name),"fr")).map(o=>[o.id,o.name]);

function orgForm(o){
  const isNew=!o;o=o||{};
  openModal({title:isNew?"Nouvelle ORG":"Modifier l'ORG",body:`
    <div class="frow">${field("Nom de l'ORG *",inp("name",o.name,'required data-label="Nom" maxlength="80" placeholder="ex : Koh-Lanta Online"'))}${field("Sigle",inp("tag",o.tag,'maxlength="12" placeholder="ex : KLO"'))}</div>
    <div class="frow">${field("Jeu d'origine",sel("concept",[["","Non précisé"],...Object.entries(CONCEPTS)],o.concept))}${field("Si autre jeu, lequel ?",inp("conceptOther",o.conceptOther,'maxlength="60" placeholder="ex : Fort Boyard"'))}</div>
    <label class="chk"><input type="checkbox" name="noVotes" id="f-noVotes"${o.noVotes?" checked":""}> Ce jeu n'a pas de votes (pas de tableau des votes sur les saisons)</label>
    <div class="frow">${field("Format",sel("format",[["","Non précisé"],...Object.entries(FORMATS)],o.format))}${field("Plateforme",sel("platform",[["","Non précisée"],...Object.entries(PLATFORMS)],o.platform))}</div>
    <div class="frow">${field("Nom des saisons",inp("seasonWord",o.seasonWord==null?"Saison":o.seasonWord,'maxlength="20" placeholder="ex : Speed, Saison, Édition"'))}${field("Numérotation",sel("numbering",[["arabic","Chiffres (1, 2, 3)"],["roman","Chiffres romains (I, II, III)"]],o.numbering||"arabic"))}</div>
    <p class="hint" id="namepreview"></p>
    ${imageField("logo",o.logo,"Logo par défaut")}
    <p class="hint" style="margin-top:-6px">Utilisé tant qu'aucune saison n'a de logo. Ensuite, l'ORG affiche le logo de sa saison la plus récente.</p>
    ${field("Host(s)",inp("hosts",o.hosts,'maxlength="160" placeholder="Pseudos séparés par des virgules"'))}
    <div class="frow">${field("Lien du Discord",inp("discord",inviteOf(o),'type="url" placeholder="https://discord.gg/…"'))}${field("Date de création",inp("founded",o.founded,'type="date"'))}</div>
    ${field("Site officiel",inp("website",o.website,'type="url" placeholder="https://…"'),"Si l'ORG a son propre site (classements, votes…), un lien direct s'affiche sur sa page.")}
    ${field("Description",area("description",o.description,'rows="5" maxlength="4000" placeholder="Concept, format, règles particulières…"'),"Tape @ pour mentionner un joueur. Liens : [texte](https://…) ou colle l'adresse. Gras : **texte**.")}`,
    onMount:form=>{
      const pv=form.querySelector("#namepreview");
      const up=()=>{const n=form.querySelector("#f-name").value.trim()||"Nom de l'ORG";const w=form.querySelector("#f-seasonWord").value.trim();const r=form.querySelector("#f-numbering").value==="roman";
        pv.textContent="Aperçu : "+[1,2].map(i=>`${n} ${w?w+" ":""}${r?roman(i):i}`).join(", ")+"…";};
      form.addEventListener("input",up);form.addEventListener("change",up);up();
    },
    onSave:async f=>{
      const v=vals(f);const id=o.id||uid("o");const t=nowIso();
      const data=Object.assign(strip(o),{name:v.name,tag:v.tag,seasonWord:v.seasonWord,numbering:v.numbering,format:v.format,platform:v.platform,hosts:v.hosts,discord:v.discord,website:v.website,concept:v.concept||"",conceptOther:v.concept==="autre"?(v.conceptOther||""):"",noVotes:!!f.querySelector("#f-noVotes").checked,founded:v.founded,description:v.description,logo:await resolveImage(f,"logo",o.logo),updatedAt:t});
      if(isNew)data.createdAt=t;
      await db.doc("orgs/"+id).set(data);await loadInvites();
      toast(isNew?"ORG créée":"ORG mise à jour");
      if(isNew)location.hash="org-"+id;
    }});
}

function seasonHostsForm(orgId){const o=org(orgId);if(!o)return;const ss=seasonsOf(orgId);
  openModal({title:"Hosts par saison : "+o.name,wide:true,saveLabel:"Enregistrer",body:`
    <p class="hint">Indique qui a hosté chaque saison. Une case vide signifie : les hosts habituels de l'ORG (${esc(o.hosts||"non renseignés")}).</p>
    <fieldset class="sh-fill" style="border:1px solid var(--line);border-radius:10px;padding:12px 14px;margin:0 0 16px"><legend>Remplir plusieurs saisons d'un coup</legend>
      <div class="frow">${field("Pseudo du host",inp("sh_name","",'maxlength="40" placeholder="ex : Layte"'))}${field("De la saison",inp("sh_from","",'type="number" min="0"'))}${field("À la saison",inp("sh_to","",'type="number" min="0"'))}</div>
      <button type="button" class="btn sm" id="sh-apply">Ajouter ce host à ces saisons</button></fieldset>
    <div class="sh-list" style="display:grid;gap:8px">${ss.map(x=>`<label style="display:grid;grid-template-columns:minmax(120px,220px) 1fr;gap:10px;align-items:center"><span>${esc(seasonName(x))}</span><input name="h_${esc(x.id)}" data-n="${esc(x.number)}" value="${esc(x.hosts||"")}" maxlength="160" placeholder="Hosts habituels"></label>`).join("")}</div>`,
    onMount:()=>{const b=modalRoot.querySelector("#sh-apply");if(b)b.onclick=()=>{const f=modalRoot.querySelector("form")||modalRoot;const name=(f.querySelector('[name="sh_name"]').value||"").trim();const a=Number(f.querySelector('[name="sh_from"]').value),z=Number(f.querySelector('[name="sh_to"]').value||a);
      if(!name||!Number.isFinite(a)||!f.querySelector('[name="sh_from"]').value){toast("Indique un pseudo et une saison de départ.",true);return;}
      let n=0;f.querySelectorAll('.sh-list input').forEach(i=>{const k=Number(i.dataset.n);if(k>=Math.min(a,z)&&k<=Math.max(a,z)){const cur=splitNames(i.value);if(!cur.some(c=>normName(c)===normName(name))){i.value=[...cur,name].join(", ");n++;}}});
      toast(n?n+" saison"+(n>1?"s":"")+" complétée"+(n>1?"s":"")+". Pense à enregistrer.":"Aucune saison modifiée.");};},
    onSave:async(f)=>{const v=vals(f);const t=nowIso();let n=0;
      for(const x of ss){const nv=v["h_"+x.id]||"";if(nv!==(x.hosts||"")){await db.doc("seasons/"+x.id).update({hosts:nv,updatedAt:t});n++;}}
      toast(n?n+" saison"+(n>1?"s":"")+" mise"+(n>1?"s":"")+" à jour.":"Rien à enregistrer.");}});}
function seasonForm(s,orgId){
  if(!S.orgs.length){toast("Crée d'abord une ORG.",true);return;}
  const isNew=!s;s=s||{orgId:orgId||"",status:"annoncee",number:orgId?seasonsOf(orgId).length+1:1};
  openModal({title:isNew?"Nouvelle saison":"Modifier la saison",body:`
    <div class="frow">${field("ORG *",sel("orgId",[["","Choisir…"],...orgOpts()],s.orgId,'required data-label="ORG"'))}${field("Numéro de saison *",inp("number",s.number,'type="number" min="0" required data-label="Numéro"'))}</div>
    ${field("Type",sel("kind",[["saison","Saison officielle"],["fun","Évènement fun (troll, bonus, spécial…)"]],isFun(s)?"fun":"saison"),"Un évènement fun apparaît sur les profils des joueurs et dans le TCG, mais ne compte pas dans leurs statistiques (saisons, victoires, awards, palmarès).")}
    ${imageField("logo",s.logo,"Logo de la saison")}
    <p class="hint" style="margin-top:-6px">Le logo de l'ORG affiche automatiquement celui de la saison la plus récente.</p>
    ${field("Nom affiché (facultatif)",inp("customName",s.customName,'maxlength="30" placeholder="Automatique"'),"Laisse vide pour le nom automatique. Remplis seulement pour une exception, par exemple « Speed AS » ou « All Stars 2 ».")}
    ${field("Titre ou thème",inp("title",s.title,'maxlength="100" placeholder="ex : Les chasseurs de références"'),"Le nom complet s'affiche comme « LaytORG Speed I : Les chasseurs de références », selon les réglages de l'ORG.")}
    ${field("Host(s) de cette saison",inp("hosts",s.hosts,'maxlength="160" placeholder="Pseudos séparés par des virgules"'),"Laisse vide si ce sont les hosts habituels de l'ORG.")}
    ${isTaupeOrg(org(s.orgId))?field("Qui a remporté la saison ?",sel("taupeWins",[["false","Les enquêteurs (1er du classement)"],["true","La Taupe"]],String(taupeWins(s))),"Le vainqueur peut être différent du premier enquêteur."):""}
    <div class="frow">${field("Statut",sel("status",statusOpts,s.status))}${field("Nombre de places",inp("slots",s.slots,'type="number" min="0" placeholder="ex : 18"'))}</div>
    <div class="frow">${field("Date de début",dayInp("start",s.start))}${field("Date de fin",dayInp("end",s.end))}</div>
    ${field("Période approximative",inp("period",s.period,'maxlength="40" placeholder="ex : Été 2023, Fin 2021…"'),"Toutes les dates sont facultatives. La période s'affiche si tu ne mets pas de date exacte.")}
    ${field("Lien d'inscription",inp("signup",s.signup,'type="url" placeholder="https://… (formulaire, salon Discord)"'),"Affiché comme bouton « S'inscrire » quand le statut est « Inscriptions ouvertes ».")}
    ${field("Résultats sur un autre site",inp("external",s.external,'type="url" placeholder="https://… (laisser vide en temps normal)"'),"Si l'ORG héberge elle-même ses résultats : le classement, les votes et les awards ne sont pas affichés ici, seulement un lien vers cette page. Les places comptent quand même dans les profils.")}
    ${field("Description",area("description",s.description,'rows="4" maxlength="4000" placeholder="Format, twists, infos pratiques…"'),"Tape @ pour mentionner un joueur. Liens : [texte](https://…) ou colle l'adresse. Gras : **texte**.")}`,
    onSave:async f=>{
      const v=vals(f);v.start=isoDay(v.start,"de début");v.end=isoDay(v.end,"de fin");const id=s.id||uid("s");const t=nowIso();
      const data=Object.assign(strip(s),{external:v.external||"",orgId:v.orgId,number:Number(v.number),title:v.title,status:v.status,slots:v.slots?Number(v.slots):null,customName:v.customName,hosts:v.hosts||"",start:v.start,end:v.end,period:v.period,logo:await resolveImage(f,"logo",s.logo),signup:v.signup,description:v.description,cast:s.cast||[],rounds:s.rounds||[],awards:s.awards||[],updatedAt:t});
      data.fun=v.kind==="fun";
      if(isTaupeOrg(org(v.orgId))&&f.querySelector("#f-taupeWins"))data.taupeWins=v.taupeWins==="true";
      if(isNew)data.createdAt=t;
      await db.doc("seasons/"+id).set(data);
      const chk=await db.doc("seasons/"+id).get();const got=chk.exists?chk.data()||{}:null;
      const bad=!got?"la saison n'a pas été retrouvée":["start","end","period","title","status",...(data.taupeWins!==undefined?["taupeWins"]:[])].filter(k=>String(got[k]??"")!==String(data[k]??"")).join(", ");
      if(bad)throw new Error("La base n'a pas gardé la modification ("+bad+"). Envoie une capture de ce message à l'admin.");
      toast((isNew?"Saison créée":"Saison mise à jour")+(data.start||data.end?", "+dateRange(data):""));
      if(isNew)location.hash="saison-"+id;
    }});
}

const GAMES={minecraft:"Minecraft",roblox:"Roblox"};
function gamesOf(p){return (Array.isArray(p&&p.games)?p.games:[]).filter(g=>GAMES[g]);}
function sortMyOrgs(p,list){const ord=Array.isArray(p&&p.orgOrder)?p.orgOrder:[];if(!ord.length)return list;const r=id=>{const i=ord.indexOf(id);return i<0?1e6:i;};return [...list].sort((a,b)=>r(a.id)-r(b.id));}
/* Profil : réorganiser ses saisons (glisser-déposer ou flèches) et ajouter un commentaire sur chacune */
function arrangeRuns(id){const p=player(id)||(S.allPlayers||[]).find(x=>x.id===id);const grid=document.querySelector(".pc-grid");if(!p||!grid||grid.classList.contains("arranging"))return;
  const notes=(p.runNotes&&typeof p.runNotes==="object")?p.runNotes:{};
  grid.classList.add("arranging");
  [...grid.querySelectorAll(":scope > a.pc")].forEach(a=>{a.hidden=false;const w=document.createElement("div");w.className="pc-w";w.draggable=true;w.dataset.sid=a.dataset.sid;a.replaceWith(w);w.appendChild(a);a.setAttribute("tabindex","-1");
    const note=a.querySelector(".pc-my");if(note)note.remove();
    const c=document.createElement("div");c.className="pc-ctl";
    c.innerHTML=`<span class="pc-mv"><button type="button" class="btn sm" data-mv="-1" aria-label="Déplacer vers la gauche">←</button><button type="button" class="btn sm" data-mv="1" aria-label="Déplacer vers la droite">→</button></span><textarea rows="2" maxlength="160" placeholder="Ton commentaire (facultatif)" aria-label="Commentaire sur cette saison">${esc(notes[w.dataset.sid]||"")}</textarea>`;
    w.appendChild(c);});
  const bar=document.createElement("div");bar.className="pc-bar";
  bar.innerHTML=`<span>Glisse les cartes pour changer l'ordre, ou utilise les flèches. Tu peux ajouter un commentaire sous chaque saison.</span><span class="pc-bar-b"><button type="button" class="btn" data-ra="reset">Ordre d'origine</button><button type="button" class="btn" data-ra="cancel">Annuler</button><button type="button" class="btn primary" data-ra="save">Enregistrer</button></span>`;
  grid.before(bar);
  let drag=null;
  const stop=e=>{if(e.target.closest("a.pc")){e.preventDefault();}};
  grid.addEventListener("click",e=>{stop(e);const b=e.target.closest("[data-mv]");if(!b)return;const w=b.closest(".pc-w");
    if(b.dataset.mv==="-1"&&w.previousElementSibling)grid.insertBefore(w,w.previousElementSibling);
    if(b.dataset.mv==="1"&&w.nextElementSibling)grid.insertBefore(w.nextElementSibling,w);b.focus();});
  grid.addEventListener("dragstart",e=>{const w=e.target.closest(".pc-w");if(!w||e.target.closest("textarea"))return;drag=w;w.classList.add("dragging");e.dataTransfer.effectAllowed="move";try{e.dataTransfer.setData("text/plain",w.dataset.sid);}catch(x){}});
  grid.addEventListener("dragend",()=>{if(drag)drag.classList.remove("dragging");drag=null;});
  grid.addEventListener("dragover",e=>{if(!drag)return;e.preventDefault();const w=e.target.closest(".pc-w");if(!w||w===drag)return;const r=w.getBoundingClientRect();const after=(e.clientX-r.left)>r.width/2;grid.insertBefore(drag,after?w.nextSibling:w);});
  const done=()=>render();
  bar.addEventListener("click",async e=>{const b=e.target.closest("[data-ra]");if(!b)return;
    if(b.dataset.ra==="cancel")return done();
    if(b.dataset.ra==="reset"){if(!confirm("Revenir à l'ordre d'origine (les commentaires sont gardés) ?"))return;await db.doc("players/"+id).update({runOrder:[],updatedAt:nowIso()});toast("Ordre d'origine rétabli.");return done();}
    const order=[...grid.querySelectorAll(".pc-w")].map(w=>w.dataset.sid);
    const rn={};grid.querySelectorAll(".pc-w").forEach(w=>{const v=w.querySelector("textarea").value.replace(/\s+/g," ").trim().slice(0,160);if(v)rn[w.dataset.sid]=v;});
    b.disabled=true;try{await db.doc("players/"+id).update({runOrder:order,runNotes:rn,updatedAt:nowIso()});toast("Parcours enregistré.");done();}catch(err){b.disabled=false;toast("Enregistrement impossible : "+errMsg(err),true);}});
}
function playerForm(p,own){
  const isNew=!p;p=p||{};
  if(isNew&&own){const pr=S.profile||{};p={pseudo:pr.discord_name||"",discord:pr.discord_name||"",ownerUid:S.me};}
  const mineF=!!(S.me&&p.ownerUid===S.me);
  openModal({title:isNew?(own?"Créer ma fiche":"Nouveau joueur"):(mineF?"Modifier mon profil":"Modifier le joueur"),body:`
    <div class="frow">${field("Pseudo *",inp("pseudo",p.pseudo,'required data-label="Pseudo" maxlength="40"'))}${field("Précision",inp("precision",p.precision,'maxlength="30" placeholder="Si homonyme"'))}</div>
    ${field("Pronoms",`<input id="f-pronouns" name="pronouns" list="pron-list" maxlength="30" value="${esc(p.pronouns||"")}" placeholder="Choisis ou écris les tiens"><datalist id="pron-list"><option value="il/lui"></option><option value="elle/elle"></option><option value="iel/iel"></option><option value="il/elle"></option><option value="elle/il"></option><option value="tous pronoms"></option></datalist>`)}
    ${field("Autres pseudos",inp("aliases",aliasesOf(p).join(", "),'maxlength="300" placeholder="Séparés par des virgules"'),"Les anciens pseudos sont reconnus dans la recherche et les tableaux de votes.")}
    ${imageField("avatar",p.avatar,"Photo de profil",true,"avatar",p.avatarPos)}
    ${imageField("banner",p.banner,"Bannière (en haut du profil)",false,"banner",p.bannerPos)}
    ${(()=>{if(isNew)return "";const ids=new Set([...historyOf(p.id).map(x=>x.s.orgId),...hostedBy(p).orgs.map(o=>o.id)]);const list=[...ids].map(org).filter(Boolean).sort((a,b)=>String(a.name).localeCompare(String(b.name),"fr"));if(!list.length)return "";const cur=Array.isArray(p.pinnedOrgs)?p.pinnedOrgs:[];
      const ord=sortMyOrgs(p,list);const nt=(p.orgNotes&&typeof p.orgNotes==="object")?p.orgNotes:{};
      return field("Mes ORGs : ordre et commentaires",`<ol class="myorgs">${ord.map(o=>`<li data-oid="${esc(o.id)}"><span class="mo-n">${pic(orgLogoVal(o),o.name,"pp-hl")}<b>${esc(o.name)}</b></span><span class="mo-b"><button type="button" class="btn sm" data-mo="up" aria-label="Monter ${esc(o.name)}">↑</button><button type="button" class="btn sm" data-mo="down" aria-label="Descendre ${esc(o.name)}">↓</button></span><input name="onote_${esc(o.id)}" maxlength="160" value="${esc(nt[o.id]||"")}" placeholder="Un commentaire (facultatif)" aria-label="Commentaire pour ${esc(o.name)}"></li>`).join("")}</ol>`,"L'ordre choisi est celui de ton profil. Les commentaires s'affichent à côté de l'ORG.")+field("ORGs épinglées (3 maximum)",`<div class="checks pin-checks">${list.map(o=>`<label class="chk"><input type="checkbox" name="pin" value="${esc(o.id)}"${cur.includes(o.id)?" checked":""}> ${esc(o.name)}</label>`).join("")}</div>`,"Elles sont mises en avant en haut de ton profil.");})()}
    <div class="frow">${field("Devise",inp("tagline",p.tagline,'maxlength="80" placeholder="ex : Je ne joue pas, je survis."'))}${field("Couleur du profil",`<span class="acc-in"><input type="color" id="f-accent" name="accent" value="${esc(/^#[0-9a-f]{6}$/i.test(p.accent||"")?p.accent:"#ffc23d")}"><label class="chk"><input type="checkbox" name="accentAuto" ${p.accent?"":"checked"}> Automatique (d'après la bannière ou la photo)</label></span>`)}</div>
    ${field("Pseudo Discord",inp("discord",p.discord,'maxlength="40" placeholder="ex : pseudo#0000 ou @pseudo"'))}
    ${field("Jeux que je possède",`<div class="checks">${Object.entries(GAMES).map(([k,l])=>`<label class="chk"><input type="checkbox" name="game" value="${k}"${gamesOf(p).includes(k)?" checked":""}> ${l}</label>`).join("")}</div>`,"Utile pour savoir à quelles ORGs tu peux participer.")}
    ${field("Bio",area("bio",p.bio,'rows="4" maxlength="2000" placeholder="Style de jeu, faits marquants…"'))}`,
    onMount:form=>{form.addEventListener("click",e=>{const b=e.target.closest("[data-mo]");if(!b)return;e.preventDefault();const li=b.closest("li");const ol=li.parentNode;
      if(b.dataset.mo==="up"&&li.previousElementSibling)ol.insertBefore(li,li.previousElementSibling);
      if(b.dataset.mo==="down"&&li.nextElementSibling)ol.insertBefore(li.nextElementSibling,li);b.focus();});},
    onSave:async f=>{
      const v=vals(f);const id=p.id||uid("p");const t=nowIso();
      const data=Object.assign(strip(p),{pseudo:v.pseudo,precision:v.precision,pronouns:v.pronouns,aliases:(v.aliases||"").split(",").map(x=>x.trim()).filter(Boolean),discord:v.discord,bio:v.bio,tagline:v.tagline||"",games:[...f.querySelectorAll("[name=game]:checked")].map(x=>x.value),
        orgOrder:f.querySelector(".myorgs")?[...f.querySelectorAll(".myorgs li")].map(li=>li.dataset.oid):(p.orgOrder||[]),
        orgNotes:f.querySelector(".myorgs")?Object.fromEntries([...f.querySelectorAll(".myorgs li")].map(li=>[li.dataset.oid,(f.querySelector(`[name="onote_${CSS.escape(li.dataset.oid)}"]`)||{}).value||""]).filter(x=>x[1].trim()).map(x=>[x[0],x[1].trim().slice(0,160)])):(p.orgNotes||{}),
        pinnedOrgs:f.querySelector("[name=pin]")?[...f.querySelectorAll("[name=pin]:checked")].map(x=>x.value).slice(0,3):(p.pinnedOrgs||[]),accent:f.querySelector("[name=accentAuto]").checked?"":(v.accent||""),avatar:await resolveImage(f,"avatar",p.avatar),banner:await resolveImage(f,"banner",p.banner),avatarPos:(f._pos||{}).avatar||p.avatarPos||null,bannerPos:(f._pos||{}).banner||p.bannerPos||null,updatedAt:t});
      if(isNew)data.createdAt=t;
      await db.doc("players/"+id).set(data);
      toast(isNew?(own?"Ta fiche est créée":"Joueur ajouté"):"Profil mis à jour");
      if(isNew)location.hash="joueur-"+id;
    }});
}

function newsForm(n,orgId){
  const isNew=!n;n=n||{orgId:orgId||"",date:today()};
  openModal({title:isNew?"Nouvelle annonce":"Modifier l'annonce",body:`
    <div class="frow">${field("ORG",sel("orgId",S.isAdmin?[["","Annonce générale"],...orgOpts()]:orgOpts().filter(([i])=>canOrg(i)),n.orgId))}${field("Date",inp("date",n.date,'type="date"'))}</div>
    ${field("Titre *",inp("title",n.title,'required data-label="Titre" maxlength="120" placeholder="ex : Casting de la saison 3 dévoilé"'))}
    ${field("Texte",area("body",n.body,'rows="6" maxlength="5000"'),"Tape @ pour mentionner un joueur. Liens : [texte](https://…) ou colle l'adresse. Gras : **texte**.")}`,
    onSave:async f=>{
      const v=vals(f);const id=n.id||uid("n");const t=nowIso();
      const data=Object.assign(strip(n),{orgId:v.orgId,date:v.date||today(),title:v.title,body:v.body,updatedAt:t});
      if(isNew)data.createdAt=t;
      await db.doc("news/"+id).set(data);
      toast(isNew?"Annonce publiée":"Annonce mise à jour");
    }});
}

const TEAM_COLORS=["#E8722C","#4CAF50","#3EC6E0","#C77DBA","#E5B532","#5B7FE0","#D9534F","#8D6E63"];
function seasonLooksEditor(s){
  if(!s)return;const cast=sortedCast(s);
  const rows=cast.map((c,i)=>{const p=player(c.playerId)||{};const n="sl"+i;const cls="avatar lg";
    return `<div class="slrow"><div class="imgpick drop" data-drop="${n}" tabindex="-1" title="Clique ici puis Ctrl+V pour coller"><span data-prev="${n}">${pic(c.sAvatar||"","+",cls)}</span></div>
    <div class="slmain"><div class="slwho">${ava(p,"xs")}<b>${esc(p.pseudo||"Joueur supprimé")}</b>${c.sAvatar?"":`<span class="muted">· photo normale</span>`}</div>
    <input name="sp_${i}" maxlength="40" value="${esc(c.sPseudo||"")}" placeholder="Pseudo pendant la saison (vide = pseudo normal)" aria-label="Pseudo de saison de ${esc(p.pseudo||"")}">
    <div class="slbtns"><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-img="${n}" data-cls="${cls}" aria-label="Photo de saison de ${esc(p.pseudo||"")}"><button type="button" class="btn sm ghost" data-clearimg="${n}">Photo normale</button></div></div></div>`;}).join("");
  openModal({title:"Pseudos & photos de saison",wide:true,body:`<p class="muted" style="margin-top:0">Pour cette saison uniquement : le classement, les awards et le tableau des votes afficheront ce pseudo et cette photo. Le profil du joueur garde les siens. Astuce : clique sur une case photo puis Ctrl+V pour coller une image.</p><div class="sllist">${rows}</div>`,
    onSave:async f=>{
      const v=vals(f);const cur=season(s.id)||s;const byId={};
      for(let i=0;i<cast.length;i++){const c=cast[i];byId[c.playerId]={sPseudo:(v["sp_"+i]||"").trim(),sAvatar:await resolveImage(f,"sl"+i,c.sAvatar)};}
      const nc=(cur.cast||[]).map(c=>{const l=byId[c.playerId];if(!l)return c;const x=Object.assign({},c,l);if(!x.sPseudo)delete x.sPseudo;if(!x.sAvatar)delete x.sAvatar;return x;});
      await db.doc("seasons/"+s.id).update({cast:nc,updatedAt:nowIso()});
      toast("Pseudos et photos de saison enregistrés");
    }});
}
function castEditor(s){
  if(!s)return;
  const teams=(s.teams||[]).map(t=>({id:t.id,name:t.name||"",color:t.color||"#888888"}));
  const draft=(s.cast||[]).map(c=>({playerId:c.playerId||"",place:c.place==null?"":c.place,note:c.note||"",team:c.team||"",team2:c.team2||"",team3:c.team3||""}));
  const extra=[];
  const plist=()=>{const all=[...((S.isAdmin||S.isHost)&&S.allPlayers?S.allPlayers:S.players)];extra.forEach(x=>{if(!all.some(p=>p.id===x.id))all.push(x);});return all.sort((a,b)=>String(a.pseudo).localeCompare(String(b.pseudo),"fr"));};
  const tOpts=cur=>`<option value="">—</option>`+teams.map(t=>`<option value="${esc(t.id)}"${t.id===cur?" selected":""}>${esc(t.name||"Équipe sans nom")}</option>`).join("");
  const teamRows=()=>teams.length?teams.map((t,i)=>`<div class="trow" data-i="${i}"><input type="color" data-k="color" id="t-c-${i}" value="${esc(t.color)}" aria-label="Couleur de l'équipe ${i+1}"><input data-k="name" id="t-n-${i}" value="${esc(t.name)}" maxlength="30" placeholder="Nom de l'équipe" aria-label="Nom de l'équipe ${i+1}"><button type="button" class="icon-btn" data-rmt="${i}" aria-label="Retirer cette équipe">×</button></div>`).join(""):`<p class="muted">Pas d'équipes. Ajoutes-en si ta saison a des tribus ou des camps.</p>`;
  const rows=()=>draft.length?`<div class="crow head" aria-hidden="true"><span>Joueur</span><span>Place</span>${teams.length?"<span>Équipe 1</span><span>Équipe 2</span><span>Équipe 3</span>":""}<span>Mention</span><span></span></div>`+draft.map((c,i)=>`<div class="crow${teams.length?" wt":""}" data-i="${i}">
    <select data-k="playerId" id="c-p-${i}" aria-label="Joueur ${i+1}"><option value="">Choisir un joueur…</option>${plist().map(p=>`<option value="${esc(p.id)}"${p.id===c.playerId?" selected":""}>${esc(p.pseudo)}</option>`).join("")}</select>
    <input data-k="place" id="c-r-${i}" type="number" min="1" value="${esc(c.place)}" placeholder="Place" aria-label="Placement ${i+1}">
    ${teams.length?`<select data-k="team" id="c-t-${i}" aria-label="Équipe de départ ${i+1}">${tOpts(c.team)}</select><select data-k="team2" id="c-t2-${i}" aria-label="Équipe 2, ligne ${i+1}">${tOpts(c.team2)}</select><select data-k="team3" id="c-t3-${i}" aria-label="Équipe 3, ligne ${i+1}">${tOpts(c.team3)}</select>`:""}
    <input data-k="note" id="c-n-${i}" value="${esc(c.note)}" maxlength="60" placeholder="Mention (jury, abandon…)" aria-label="Mention ${i+1}">
    <button type="button" class="icon-btn" data-rm="${i}" aria-label="Retirer cette ligne">×</button></div>`).join(""):`<p class="muted">Aucun joueur dans le casting.</p>`;
  openModal({title:"Casting : "+seasonName(s),wide:true,body:`
    <div class="sub-block"><div class="block-head"><h3>Équipes</h3><span class="hint">Tribus, camps, jury… Chaque joueur peut avoir jusqu'à 3 équipes successives (départ, swap, réunification). Dans le tableau des votes, chaque colonne choisit laquelle colore les cases.</span></div><div id="trows">${teamRows()}</div><div><button type="button" class="btn sm" id="taddrow">+ Ajouter une équipe</button></div></div>
    <div class="sub-block"><div class="block-head"><h3>Joueurs</h3><span class="hint">Place 1 = vainqueur. Laisse vide tant que la saison est en cours.</span></div>
    <div id="crows">${rows()}</div>
    <div class="cadd"><button type="button" class="btn sm" id="caddrow">+ Ajouter une ligne</button>
    <div class="quick psug-wrap"><input id="f-quick" placeholder="Ajouter un joueur : tape son pseudo…" aria-label="Rechercher ou créer un joueur" maxlength="40" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="psug"><button type="button" class="btn sm" id="cquick">Ajouter</button><div class="psug" id="psug" role="listbox" hidden></div></div></div></div>`,
    onMount:form=>{
      const box=form.querySelector("#crows"),tbox=form.querySelector("#trows");
      const redraw=()=>{box.innerHTML=rows();};const tredraw=()=>{tbox.innerHTML=teamRows();};
      const upd=e=>{const r=e.target.closest(".crow");if(!r||!e.target.dataset.k)return;draft[Number(r.dataset.i)][e.target.dataset.k]=e.target.value;};
      box.addEventListener("input",upd);box.addEventListener("change",upd);
      box.addEventListener("click",e=>{const b=e.target.closest("[data-rm]");if(b){draft.splice(Number(b.dataset.rm),1);redraw();}});
      tbox.addEventListener("input",e=>{const r=e.target.closest(".trow");if(!r||!e.target.dataset.k)return;teams[Number(r.dataset.i)][e.target.dataset.k]=e.target.value;});
      tbox.addEventListener("change",e=>{if(e.target.closest(".trow"))redraw();});
      tbox.addEventListener("click",e=>{const b=e.target.closest("[data-rmt]");if(b){const t=teams.splice(Number(b.dataset.rmt),1)[0];draft.forEach(c=>["team","team2","team3"].forEach(k=>{if(c[k]===t.id)c[k]="";}));tredraw();redraw();}});
      form.querySelector("#taddrow").addEventListener("click",()=>{teams.push({id:uid("t"),name:"",color:TEAM_COLORS[teams.length%TEAM_COLORS.length]});tredraw();redraw();const l=tbox.querySelector(".trow:last-child input[data-k=name]");if(l)l.focus();});
      form.querySelector("#caddrow").addEventListener("click",()=>{draft.push({playerId:"",place:"",note:"",team:"",team2:""});redraw();const l=box.querySelector(".crow:last-child select");if(l)l.focus();});
      const q=form.querySelector("#f-quick");const qb=form.querySelector("#cquick");const sg=form.querySelector("#psug");let sgI=-1,sgL=[];
      const addId=id=>{if(!draft.some(c=>c.playerId===id))draft.push({playerId:id,place:"",note:"",team:"",team2:""});else toast("Ce joueur est déjà dans le casting.");q.value="";hideSg();redraw();q.focus();};
      const hideSg=()=>{sg.hidden=true;sg.innerHTML="";sgI=-1;sgL=[];q.setAttribute("aria-expanded","false");};
      const showSg=()=>{const v=normName(q.value);if(!v){hideSg();return;}
        const inCast=new Set(draft.map(c=>c.playerId));
        const sc=p=>{const names=[p.pseudo,...aliasesOf(p)].map(normName);let b=99;names.forEach((n,i)=>{if(n===v)b=Math.min(b,i?1:0);else if(n.startsWith(v))b=Math.min(b,i?3:2);else if(n.includes(v))b=Math.min(b,i?5:4);});return b;};
        sgL=plist().map(p=>[p,sc(p)]).filter(x=>x[1]<99).sort((a,b)=>a[1]-b[1]||historyOf(b[0].id).length-historyOf(a[0].id).length||String(a[0].pseudo).localeCompare(String(b[0].pseudo),"fr")).slice(0,8).map(x=>x[0]);
        const exact=sgL.some(p=>normName(p.pseudo)===v);
        sg.innerHTML=sgL.map((p,i)=>{const h=historyOf(p.id);const al=aliasesOf(p).find(a=>normName(a).includes(v)&&!normName(p.pseudo).includes(v));const last=h.length?h[h.length-1].s:null;
          return `<button type="button" role="option" class="psug-i${inCast.has(p.id)?" in":""}" data-pid="${esc(p.id)}" data-i="${i}">${ava(p,"sm")}<span class="psug-t"><b>${esc(p.pseudo)}</b>${p.precision?` <span class="muted">(${esc(p.precision)})</span>`:""}${al?` <span class="muted">· aussi « ${esc(al)} »</span>`:""}<small>${h.length?h.length+" saison"+(h.length>1?"s":"")+(last?", dernière : "+esc(fullSeasonName(last)):""):"Aucune saison"}</small></span>${inCast.has(p.id)?`<em>déjà dans le casting</em>`:""}</button>`;}).join("")
          +(exact?"":`<button type="button" role="option" class="psug-i psug-new" data-new="1" data-i="${sgL.length}"><span class="avatar sm">+</span><span class="psug-t"><b>Créer « ${esc(q.value.trim())} »</b><small>Nouvelle fiche joueur</small></span></button>`);
        sg.hidden=false;q.setAttribute("aria-expanded","true");sgI=-1;};
      const mark=()=>sg.querySelectorAll(".psug-i").forEach((b,i)=>b.classList.toggle("on",i===sgI));
      q.addEventListener("input",showSg);q.addEventListener("focus",showSg);
      q.addEventListener("keydown",e=>{const n=sg.querySelectorAll(".psug-i").length;
        if(e.key==="ArrowDown"&&n){e.preventDefault();sgI=(sgI+1)%n;mark();}
        else if(e.key==="ArrowUp"&&n){e.preventDefault();sgI=(sgI-1+n)%n;mark();}
        else if(e.key==="Escape"&&!sg.hidden){e.preventDefault();e.stopPropagation();hideSg();}
        else if(e.key==="Enter"){e.preventDefault();const b=sgI>=0?sg.querySelectorAll(".psug-i")[sgI]:null;if(b)b.click();else qb.click();}});
      sg.addEventListener("mousedown",e=>e.preventDefault());
      sg.addEventListener("click",e=>{const b=e.target.closest(".psug-i");if(!b)return;if(b.dataset.pid)addId(b.dataset.pid);else qb.click();});
      q.addEventListener("blur",()=>setTimeout(hideSg,150));
      qb.addEventListener("click",async()=>{
        const name=q.value.trim();if(!name){q.focus();return;}
        const ferr=document.getElementById("ferr");ferr.textContent="";qb.disabled=true;
        try{
          let p=S.players.find(x=>norm(x.pseudo)===norm(name))||extra.find(x=>norm(x.pseudo)===norm(name));
          if(!p&&sgL.length===1&&!sg.querySelector("[data-new]"))p=sgL[0];
          if(!p){const id=uid("p");const t=nowIso();await db.doc("players/"+id).set({pseudo:name,createdAt:t,updatedAt:t});p={id,pseudo:name};extra.push(p);}
          if(!draft.some(c=>c.playerId===p.id))draft.push({playerId:p.id,place:"",note:"",team:"",team2:""});
          q.value="";hideSg();redraw();q.focus();
        }catch(err){ferr.textContent=errMsg(err);}
        qb.disabled=false;
      });
    },
    onSave:async()=>{
      const seen=new Set();
      const prevLook={};(season(s.id)||s).cast&&(season(s.id)||s).cast.forEach(c=>{if(c.sPseudo||c.sAvatar)prevLook[c.playerId]={sPseudo:c.sPseudo||"",sAvatar:c.sAvatar||""};});
      const cast=draft.filter(c=>c.playerId&&!seen.has(c.playerId)&&seen.add(c.playerId)).map(c=>Object.assign({playerId:c.playerId,place:c.place===""?null:Number(c.place),note:String(c.note||"").trim(),team:c.team||"",team2:c.team2||"",team3:c.team3||""},prevLook[c.playerId]||{}));
      const tms=teams.map(t=>({id:t.id,name:t.name.trim()||"Équipe",color:t.color}));
      await db.doc("seasons/"+s.id).update({cast,teams:tms,updatedAt:nowIso()});
      toast("Casting enregistré");
    }});
}

function votesEditor(s){
  if(!s)return;
  const cast=sortedCast(s);
  if(!cast.length){toast("Ajoute d'abord le casting de la saison.",true);return;}
  const hasTeams=(s.teams||[]).length>0;
  const rounds=(s.rounds||[]).map(r=>{const v={};Object.entries(r.votes||{}).forEach(([k,x])=>{const t=cellText(x);if(t)v[k]=t;});return {challenge:r.challenge||"",winner:r.winner||"",label:r.label||"",phase:r.phase==null?1:Number(r.phase),eliminated:elimText(r),recap:r.recap||"",votes:v};});
  const newRound=i=>({challenge:"",winner:"",label:"Tour "+(i+1),phase:i&&rounds[i-1]?rounds[i-1].phase:1,eliminated:"",recap:"",votes:{}});
  if(!rounds.length)rounds.push(newRound(0));
  const names=cast.map(c=>pName(c.playerId));
  const tdraft={};cast.forEach(c=>{tdraft[c.playerId]={team:c.team||"",team2:c.team2||"",team3:c.team3||""};});let tChanged=false;
  const tcol=id=>{const t=(s.teams||[]).find(x=>x.id===id);return t?t.color:"transparent";};
  const tsel=(pid,k,lbl)=>`<select class="vt-sel" data-tp="${esc(pid)}" data-tk="${k}" style="--tc:${esc(tcol(tdraft[pid][k]))}" title="${lbl}" aria-label="${lbl} de ${esc(pName(pid))}"><option value="">${lbl.replace("Équipe ","É")} —</option>${(s.teams||[]).map(t=>`<option value="${esc(t.id)}"${t.id===tdraft[pid][k]?" selected":""}>${esc(t.name||"Équipe")}</option>`).join("")}</select>`;
  const dl=`<datalist id="dl-names">${names.map(n=>`<option value="${esc(n)}"></option>`).join("")}<option value="Pas de vote"></option></datalist><datalist id="dl-win">${(s.teams||[]).map(t=>`<option value="${esc(t.name)}"></option>`).join("")}${names.map(n=>`<option value="${esc(n)}"></option>`).join("")}</datalist>`;
  const cell=(i,k,val,ph,list)=>`<input id="v-${k}-${i}" data-r="${i}" data-k="${k}" value="${esc(val)}" placeholder="${ph}"${list?` list="${list}"`:""} aria-label="${ph}, colonne ${i+1}">`;
  const grid=()=>`<div class="scroll vscroll"><table class="vedit"><thead>
    <tr><th></th>${rounds.map((r,i)=>`<th><div class="vh"><span class="hint">Colonne ${i+1}</span><button type="button" class="icon-btn" data-mv="${i}" data-d="-1" aria-label="Déplacer à gauche"${i?"":" disabled"}>‹</button><button type="button" class="icon-btn" data-mv="${i}" data-d="1" aria-label="Déplacer à droite"${i<rounds.length-1?"":" disabled"}>›</button><button type="button" class="icon-btn" data-rmr="${i}" aria-label="Supprimer la colonne ${i+1}">×</button></div></th>`).join("")}</tr>
    <tr><th>Épreuve</th>${rounds.map((r,i)=>`<th>${cell(i,"challenge",r.challenge,"Nom de l'épreuve")}</th>`).join("")}</tr>
    <tr><th>Gagnée par</th>${rounds.map((r,i)=>`<th>${cell(i,"winner",r.winner,"Équipe ou joueur","dl-win")}</th>`).join("")}</tr>
    <tr><th>Tour</th>${rounds.map((r,i)=>`<th>${cell(i,"label",r.label,"ex : F12, Finale")}</th>`).join("")}</tr>
    ${hasTeams?`<tr><th>Couleurs</th>${rounds.map((r,i)=>`<th><select id="v-phase-${i}" data-r="${i}" data-k="phase" aria-label="Couleurs d'équipe, colonne ${i+1}"><option value="0"${r.phase===0?" selected":""}>Aucune couleur</option><option value="1"${r.phase===1?" selected":""}>Équipe 1</option><option value="2"${r.phase===2?" selected":""}>Équipe 2</option><option value="3"${r.phase===3?" selected":""}>Équipe 3</option></select></th>`).join("")}</tr>`:""}
    </thead><tbody>
    ${cast.map((c,ci)=>`<tr><th>${hasTeams?`<div class="vt-name"><span>${esc(pName(c.playerId))}</span><span class="vt-row">${tsel(c.playerId,"team","Équipe 1")}${tsel(c.playerId,"team2","Équipe 2")}${tsel(c.playerId,"team3","Équipe 3")}</span></div>`:esc(pName(c.playerId))}</th>${rounds.map((r,i)=>`<td><input id="v-${ci}-${i}" data-r="${i}" data-v="${esc(c.playerId)}" value="${esc(r.votes[c.playerId]||"")}" list="dl-names" aria-label="${esc(pName(c.playerId))}, colonne ${i+1}"></td>`).join("")}</tr>`).join("")}
    <tr><th>Éliminé·e(s)</th>${rounds.map((r,i)=>`<td>${cell(i,"eliminated",r.eliminated,"ex : Trisugo & Iron","dl-names")}</td>`).join("")}</tr>
    <tr><th>Récapitulatif</th>${rounds.map((r,i)=>`<td><textarea id="v-recap-${i}" data-r="${i}" data-k="recap" rows="7" placeholder="Points, décompte des votes, revote…" aria-label="Récapitulatif, colonne ${i+1}">${esc(r.recap)}</textarea></td>`).join("")}</tr>
    </tbody></table></div>`;
  openModal({title:"Tableau des votes : "+seasonName(s),wide:true,body:`
    <p class="hint">Une colonne par tour. Dans chaque case, écris contre qui le joueur a voté (le pseudo est reconnu et compté dans ses votes reçus) ou n'importe quel texte : un classement (« 3eme »), un score… Laisse vide si rien à afficher. Les joueurs éliminés sont grisés automatiquement dans les colonnes suivantes.</p>
    ${hasTeams?`<p class="hint">Les menus sous chaque pseudo changent ses équipes (départ, swap, réunification). Pour créer ou renommer les équipes : « Modifier le casting ».</p>`:""}${dl}<div id="vgrid">${grid()}</div>
    <div><button type="button" class="btn sm" id="vadd">+ Ajouter une colonne</button></div>`,
    onMount:form=>{
      const box=form.querySelector("#vgrid");const redraw=()=>{box.innerHTML=grid();};
      const upd=e=>{const t=e.target;if(t.dataset.tp){tdraft[t.dataset.tp][t.dataset.tk]=t.value;t.style.setProperty("--tc",tcol(t.value));tChanged=true;return;}if(t.dataset.r===undefined)return;const r=rounds[Number(t.dataset.r)];
        if(t.dataset.v){if(t.value.trim())r.votes[t.dataset.v]=t.value;else delete r.votes[t.dataset.v];}
        else if(t.dataset.k==="phase")r.phase=Number(t.value);
        else if(t.dataset.k)r[t.dataset.k]=t.value;};
      box.addEventListener("input",upd);box.addEventListener("change",upd);
      box.addEventListener("keydown",e=>{if(e.key==="Enter"&&e.target.tagName==="INPUT")e.preventDefault();});
      box.addEventListener("click",e=>{
        const b=e.target.closest("[data-rmr]");if(b){rounds.splice(Number(b.dataset.rmr),1);redraw();return;}
        const m=e.target.closest("[data-mv]");if(m){const i=Number(m.dataset.mv),j=i+Number(m.dataset.d);if(j<0||j>=rounds.length)return;[rounds[i],rounds[j]]=[rounds[j],rounds[i]];redraw();}
      });
      form.querySelector("#vadd").addEventListener("click",()=>{rounds.push(newRound(rounds.length));redraw();const sc=box.querySelector(".scroll");if(sc)sc.scrollLeft=sc.scrollWidth;});
    },
    onSave:async()=>{
      const out=rounds.map(r=>{const v={};Object.entries(r.votes).forEach(([k,x])=>{x=String(x).trim();if(!x)return;const id=resolveName(s,x);v[k]=x;});
        return {challenge:r.challenge.trim(),winner:r.winner.trim(),label:r.label.trim(),phase:r.phase,eliminated:r.eliminated.trim(),recap:r.recap.replace(/\s+$/,""),votes:v};});
      const upd={rounds:out,updatedAt:nowIso()};
      if(tChanged){const cur=season(s.id)||s;upd.cast=(cur.cast||[]).map(c=>tdraft[c.playerId]?Object.assign({},c,tdraft[c.playerId]):c);}
      await db.doc("seasons/"+s.id).update(upd);
      toast(tChanged?"Votes et équipes enregistrés":"Tableau des votes enregistré");
    }});
}

function awardsEditor(s){
  if(!s)return;
  const cast=sortedCast(s);
  if(!cast.length){toast("Ajoute d'abord le casting de la saison.",true);return;}
  const draft=(s.awards||[]).map(a=>({name:a.name||"",playerId:a.playerId||""}));
  if(!draft.length)draft.push({name:"",playerId:""});
  const rows=()=>draft.length?draft.map((a,i)=>`<div class="arow" data-i="${i}">
    <input data-k="name" id="a-n-${i}" list="award-ideas" value="${esc(a.name)}" maxlength="60" placeholder="Nom de l'award" aria-label="Nom de l'award ${i+1}">
    <select data-k="playerId" id="a-p-${i}" aria-label="Gagnant de l'award ${i+1}"><option value="">Gagnant…</option>${cast.map(c=>`<option value="${esc(c.playerId)}"${c.playerId===a.playerId?" selected":""}>${esc(pName(c.playerId))}</option>`).join("")}</select>
    <button type="button" class="icon-btn" data-rm="${i}" aria-label="Retirer cet award">×</button></div>`).join(""):`<p class="muted">Aucun award.</p>`;
  openModal({title:"Awards : "+seasonName(s),body:`
    <p class="hint">Écris le nom de l'award (des suggestions s'affichent) et choisis le joueur qui l'a reçu.</p>
    <datalist id="award-ideas">${AWARD_IDEAS.map(x=>`<option value="${esc(x)}"></option>`).join("")}</datalist>
    <div id="arows">${rows()}</div>
    <div><button type="button" class="btn sm" id="aadd">+ Ajouter un award</button></div>`,
    onMount:form=>{
      const box=form.querySelector("#arows");const redraw=()=>{box.innerHTML=rows();};
      const upd=e=>{const r=e.target.closest(".arow");if(!r||!e.target.dataset.k)return;draft[Number(r.dataset.i)][e.target.dataset.k]=e.target.value;};
      box.addEventListener("input",upd);box.addEventListener("change",upd);
      box.addEventListener("click",e=>{const b=e.target.closest("[data-rm]");if(b){draft.splice(Number(b.dataset.rm),1);redraw();}});
      form.querySelector("#aadd").addEventListener("click",()=>{draft.push({name:"",playerId:""});redraw();const l=box.querySelector(".arow:last-child input");if(l)l.focus();});
    },
    onSave:async()=>{
      const awards=draft.map(a=>({name:a.name.trim(),playerId:a.playerId})).filter(a=>a.name&&a.playerId);
      await db.doc("seasons/"+s.id).update({awards,updatedAt:nowIso()});
      toast("Awards enregistrés");
    }});
}

function aliasesOf(p){return (p&&Array.isArray(p.aliases))?p.aliases:[];}
function pLabel(p){return p?(p.pseudo+(p.precision?" ("+p.precision+")":"")):"";}
function swapRefs(s,from,to){
  let hit=false;const sw=x=>{if(x===from){hit=true;return to;}return x;};
  const seen=new Set();const cast=[];
  (s.cast||[]).forEach(c=>{const n=Object.assign({},c,{playerId:sw(c.playerId)});if(seen.has(n.playerId))return;seen.add(n.playerId);cast.push(n);});
  const awards=(s.awards||[]).map(a=>Object.assign({},a,{playerId:sw(a.playerId)}));
  const rounds=(s.rounds||[]).map(r=>{const v={};Object.entries(r.votes||{}).forEach(([k,x])=>{v[sw(k)]=sw(x);});const o=Object.assign({},r,{votes:v});if(r.eliminatedId)o.eliminatedId=sw(r.eliminatedId);if(Array.isArray(r.eliminatedIds))o.eliminatedIds=r.eliminatedIds.map(sw);return o;});
  return hit?{cast,awards,rounds,updatedAt:nowIso()}:null;
}
function moveSeasonsForm(p){
  if(!S.isAdmin){toast("Réservé à l'admin.",true);return;}if(!p)return;const h=historyOf(p.id);
  if(!h.length){toast("Ce joueur n'a aucune participation.",true);return;}
  const lbl=x=>x.pseudo+(x.precision?" ("+x.precision+")":"");
  openModal({title:"Associer des saisons de "+p.pseudo+" à un autre joueur",saveLabel:"Déplacer les saisons",body:`
    <p class="hint">Coche les saisons jouées en réalité par un autre joueur. Elles seront retirées de cette fiche et associées à celle que tu choisis, avec les votes et les awards.</p>
    ${field("Joueur qui reçoit les saisons *",`<input id="f-mvto" list="mv-pl" placeholder="Pseudo du joueur" autocomplete="off"><datalist id="mv-pl">${S.players.filter(x=>x.id!==p.id).map(x=>`<option value="${esc(lbl(x))}"></option>`).join("")}</datalist>`,"Le joueur doit déjà avoir une fiche. Sinon, utilise « Séparer… » pour en créer une.")}
    <div class="checks">${h.map(({s,c})=>`<label class="chk"><input type="checkbox" name="mv" value="${esc(s.id)}"> ${esc(fullSeasonName(s))} <span class="muted">· ${placeLabel(c.place)}</span></label>`).join("")}</div>`,
    onSave:async f=>{const ids=[...f.querySelectorAll('input[name=mv]:checked')].map(x=>x.value);if(!ids.length)throw new Error("Coche au moins une saison.");
      const v=f.querySelector("#f-mvto").value.trim();const t=S.players.find(x=>x.id!==p.id&&(lbl(x)===v))||S.players.find(x=>x.id!==p.id&&norm(x.pseudo)===norm(v));
      if(!t)throw new Error("Joueur introuvable : choisis un pseudo dans la liste.");
      const clash=ids.map(season).filter(se=>se&&(se.cast||[]).some(c=>c.playerId===t.id));
      if(clash.length)throw new Error(t.pseudo+" est déjà dans le casting de : "+clash.map(fullSeasonName).join(", ")+". Décoche ces saisons.");
      for(const sid of ids){const se=season(sid);const u=se&&swapRefs(se,p.id,t.id);if(u)await db.doc("seasons/"+sid).update(u);}
      toast(ids.length+" saison"+(ids.length>1?"s associées":" associée")+" à "+t.pseudo);location.hash="joueur-"+t.id;}});}
function mergeForm(keep,preId){
  if(!S.isAdmin){toast("Seul l'admin peut fusionner des fiches.",true);return;}
  if(!keep)return;
  const others=()=>[...S.players].filter(p=>p.id!==keep.id).sort((a,b)=>String(a.pseudo).localeCompare(String(b.pseudo),"fr"));
  const opt=p=>{const n=historyOf(p.id).length;return `<option value="${esc(p.id)}">${esc(pLabel(p))}, ${n} saison${n>1?"s":""}</option>`;};
  openModal({title:"Fusionner avec "+keep.pseudo,saveLabel:"Fusionner",body:`
    <p class="hint">Choisis le compte à fusionner dans <b>${esc(pLabel(keep))}</b>. Ses participations, votes et awards passent sur cette fiche, son pseudo devient un « autre pseudo », puis sa fiche est supprimée.</p>
    ${field("Rechercher",`<input id="f-mq" placeholder="Tape un pseudo…" autocomplete="off">`)}
    ${field("Compte à fusionner *",`<select id="f-other" name="other" size="8" required data-label="Compte à fusionner">${others().map(opt).join("")}</select>`)}
    <p class="hint" id="mprev"></p>`,
    onMount:form=>{
      const q=form.querySelector("#f-mq"),sel=form.querySelector("#f-other"),pv=form.querySelector("#mprev");
      q.addEventListener("input",()=>{const n=norm(q.value);sel.innerHTML=others().filter(p=>!n||norm(pLabel(p)).includes(n)||aliasesOf(p).some(a=>norm(a).includes(n))).map(opt).join("");});
      q.addEventListener("keydown",e=>{if(e.key==="Enter")e.preventDefault();});
      if(preId)setTimeout(()=>{sel.value=preId;sel.dispatchEvent(new Event("change"));},0);
      sel.addEventListener("change",()=>{const o=player(sel.value);if(!o){pv.textContent="";return;}const both=historyOf(o.id).filter(x=>(x.s.cast||[]).some(c=>c.playerId===keep.id));
        pv.innerHTML=`Saisons de ${esc(o.pseudo)} : ${historyOf(o.id).map(x=>esc(fullSeasonName(x.s).split(" : ")[0])).join(", ")||"aucune"}.`+(both.length?` <b>Attention</b> : les deux comptes ont joué ensemble ${both.length} saison(s), seule la ligne de ${esc(keep.pseudo)} sera gardée.`:"");});
    },
    onSave:async f=>{
      const o=player(f.querySelector("#f-other").value);if(!o)throw new Error("Choisis un compte à fusionner.");
      for(const s of S.seasons){const u=swapRefs(s,o.id,keep.id);if(u)await db.doc("seasons/"+s.id).update(u);}
      const al=[...new Set([...aliasesOf(keep),o.pseudo,...aliasesOf(o)].filter(a=>a&&norm(a)!==norm(keep.pseudo)))];
      const upd={aliases:al,updatedAt:nowIso()};
      ["avatar","bio","discord"].forEach(k=>{if(!keep[k]&&o[k])upd[k]=o[k];});
      await db.doc("players/"+keep.id).update(upd);
      await db.doc("players/"+o.id).delete();
      toast(o.pseudo+" fusionné dans "+keep.pseudo);if(typeof qaInvalidate==="function")qaInvalidate();
    }});
}
function splitForm(p){
  if(!S.isAdmin){toast("Seul l'admin peut séparer des fiches.",true);return;}
  if(!p)return;const h=historyOf(p.id);
  if(h.length<2){toast("Ce joueur n'a qu'une participation, rien à séparer.",true);return;}
  openModal({title:"Séparer "+p.pseudo,saveLabel:"Créer la nouvelle fiche",body:`
    <p class="hint">Plusieurs personnes ont le même pseudo ? Coche les saisons jouées par <b>l'autre personne</b> : elles seront déplacées sur une nouvelle fiche.</p>
    <div class="frow">${field("Pseudo de la nouvelle fiche *",inp("npseudo",p.pseudo,'required data-label="Pseudo" maxlength="40"'))}${field("Précision",inp("nprec","",'maxlength="30" placeholder="ex : SSWSORG, le 2e"'),"Affichée à côté du pseudo pour les différencier.")}</div>
    ${field("Précision pour la fiche actuelle",inp("oprec",p.precision||"",'maxlength="30" placeholder="ex : LaytORG"'))}
    <div class="checks">${h.map(({s,c})=>`<label class="chk"><input type="checkbox" name="sp" value="${esc(s.id)}"> ${esc(fullSeasonName(s))} <span class="muted">· ${placeLabel(c.place)}</span></label>`).join("")}</div>`,
    onSave:async f=>{
      const ids=[...f.querySelectorAll('input[name=sp]:checked')].map(x=>x.value);
      if(!ids.length)throw new Error("Coche au moins une saison.");
      if(ids.length===h.length)throw new Error("Laisse au moins une saison sur la fiche actuelle.");
      const v=vals(f);const nid=uid("p");const t=nowIso();
      await db.doc("players/"+nid).set({pseudo:v.npseudo,precision:v.nprec,bio:"",discord:"",avatar:"",createdAt:t,updatedAt:t});
      for(const sid of ids){const s=season(sid);const u=s&&swapRefs(s,p.id,nid);if(u)await db.doc("seasons/"+sid).update(u);}
      {const al=aliasesOf(p),keep=al.filter(a=>normName(a)!==normName(v.npseudo));const pu={};if((v.oprec||"")!==(p.precision||""))pu.precision=v.oprec;if(keep.length!==al.length)pu.aliases=keep;if(Object.keys(pu).length){pu.updatedAt=nowIso();await db.doc("players/"+p.id).update(pu);}}
      toast("Nouvelle fiche créée");location.hash="joueur-"+nid;
    }});
}

const CAL_MONTHS=["Janvier","Février","Mars","Avril","Mai","Juin","Juillet","Août","Septembre","Octobre","Novembre","Décembre"];
const CAL_PAL=["#8FB8FF","#FF8A9B","#FFC23D","#C9B6FF","#7BE495","#FFA45C","#6FE3E0","#F78FE0"];
function calD(iso){const m=String(iso||"").match(/^(\d{4})-(\d{2})-(\d{2})/);return m?Date.UTC(+m[1],+m[2]-1,+m[3]):null;}
const CAL_DAY=86400000;
function calIso(t){return new Date(t).toISOString().slice(0,10);}
function calToday(){const n=new Date();return Date.UTC(n.getFullYear(),n.getMonth(),n.getDate());}
function calColor(s){const k=String(s.orgId||s.id);let h=0;for(const ch of k)h=(h*31+ch.charCodeAt(0))>>>0;return CAL_PAL[h%CAL_PAL.length];}
function calEvents(){const today=calToday();const out=[];
  S.seasons.forEach(s=>{const st=calD(s.start);let en=calD(s.end);const is=calD(s.signupStart);let ie=calD(s.signupEnd);
    if(st!=null&&en==null)en=s.status==="en_cours"?Math.max(st,today):st;
    if(is!=null&&ie==null)ie=st!=null?st-CAL_DAY:(s.status==="inscriptions"?Math.max(is,today):is);
    if(st!=null&&ie!=null&&ie>=st)ie=st-CAL_DAY;
    if(st==null&&is==null)return;
    const from=Math.min(...[is,st].filter(x=>x!=null)),to=Math.max(...[ie,en].filter(x=>x!=null));
    out.push({s,st,en,is:is!=null&&ie!=null&&ie>=is?is:null,ie,from,to});});
  return out.sort((a,b)=>a.from-b.from||(b.to-b.from)-(a.to-a.from));}
function calLabel(s){const o=org(s.orgId)||{};return (o.name?o.name+" ":"")+seasonShort(s);}
function pageCalendar(id){
  const now=new Date();let y=now.getFullYear(),m=now.getMonth();const mm=String(id||"").match(/^(\d{4})-(\d{1,2})$/);if(mm){y=+mm[1];m=+mm[2]-1;}
  const first=Date.UTC(y,m,1),last=Date.UTC(y,m+1,0);const dow=(new Date(first).getUTCDay()+6)%7;const gStart=first-dow*CAL_DAY;
  const weeks=Math.ceil((dow+(last-first)/CAL_DAY+1)/7);const today=calToday();
  const byDay={};S.seasons.forEach(s=>{const t=calD(s.start);if(t==null)return;(byDay[t]=byDay[t]||[]).push(s);});
  const pm=m===0?`${y-1}-12`:`${y}-${m}`,nm=m===11?`${y+1}-1`:`${y}-${m+2}`;
  let h=`<section class="block cal"><div class="cal-top"><a class="btn ghost" href="#calendrier-${pm}" aria-label="Mois précédent">‹</a><h1 class="cal-title">${CAL_MONTHS[m]} ${y}</h1><a class="btn ghost" href="#calendrier-${nm}" aria-label="Mois suivant">›</a></div>
  <p class="cal-today"><a class="btn sm ghost" href="#calendrier-${now.getFullYear()}-${now.getMonth()+1}">Aujourd'hui</a></p>
  <div class="cal-scroll"><div class="cal-grid"><div class="cal-head">${["Lun","Mar","Mer","Jeu","Ven","Sam","Dim"].map((d,i)=>`<span class="${i>4?"we":""}">${d}</span>`).join("")}</div><div class="cal-days">`;
  for(let i=0;i<weeks*7;i++){const t=gStart+i*CAL_DAY;const d=i%7;const out=t<first||t>last;const list=(byDay[t]||[]).sort((a,b)=>calLabel(a).localeCompare(calLabel(b),"fr"));
    h+=`<div class="cal-day${d>4?" we":""}${out?" out":""}${t===today?" now":""}"><b>${new Date(t).getUTCDate()}</b>${list.map(s=>{const o=org(s.orgId)||{};const lg=s.logo||o.logo||orgLogoVal(o);return `<a class="cal-ev" href="#saison-${esc(s.id)}" title="${esc(fullSeasonName(s))}">${pic(lg,o.name||"?","cal-logo")}<span>${esc(calLabel(s))}</span></a>`;}).join("")}</div>`;}
  h+=`</div></div></div>`;
  const undated=S.seasons.filter(s=>["inscriptions","annoncee","en_cours"].includes(s.status)&&!s.start);
  h+=`<p class="hint cal-hint">Une saison apparaît le jour de son début dès qu'elle a une date de début dans « Modifier ».</p>`;
  if(undated.length)h+=`<div class="cal-undated"><h2>Sans date pour l'instant</h2><div class="cal-chips">${undated.map(s=>`<a href="#saison-${esc(s.id)}" class="cal-chip">${esc(calLabel(s))} ${chip(s.status)}</a>`).join("")}</div></div>`;
  return h+`</section>`;}
const TL_DEF=[["S","#ff6b6b"],["A","#ff9f5a"],["B","#ffd166"],["C","#c6e377"],["D","#6fd3a8"],["E","#6aa9ff"]];
// Couleurs de ligne calculées ici (html2canvas ne sait pas lire color-mix)
function tlRgb(hex){const m=/^#?([0-9a-f]{6})$/i.exec(String(hex||"").trim());const n=m?parseInt(m[1],16):0xb39cff;return [n>>16&255,n>>8&255,n&255];}
function tlMix(hex,to,a){const c=tlRgb(hex);return "rgb("+c.map((v,i)=>Math.round(v+(to[i]-v)*a)).join(",")+")";}
function tlRowStyle(hex){const [r,g,b]=tlRgb(hex);return {lab:`background:rgb(${r},${g},${b})`,drop:`background:rgba(${r},${g},${b},.06)`};}
const tlHue=t=>{let h=0;for(const c of String(t))h=(h*31+c.charCodeAt(0))%360;return h;};
function tlKey(sid){return "oc-tier-"+sid;}
function tlLoad(s){let st=null;try{st=JSON.parse(localStorage.getItem(tlKey(s.id))||"null");}catch(_){}
  const ids=sortedCast(s).map(c=>c.playerId);
  if(!st||!Array.isArray(st.rows))st={rows:TL_DEF.map(([n,c])=>({name:n,color:c,items:[]}))};
  const placed=new Set();st.rows.forEach(r=>{r.items=r.items.filter(id=>ids.includes(id)&&!placed.has(id)&&placed.add(id));});
  st.pool=ids.filter(id=>!placed.has(id));return st;}
function tierList(s){if(!s)return;let st=tlLoad(s);const o=org(s.orgId)||{};
  const save=()=>{try{localStorage.setItem(tlKey(s.id),JSON.stringify({rows:st.rows}));}catch(_){}};
  const tile=id=>{const src=imgSrc(sAvatar(s,id));const nm=sName(s,id);const h=tlHue(nm);return `<div class="tl-it" draggable="true" data-pid="${esc(id)}" title="${esc(nm)}">${src?`<img src="${esc(src)}" alt="" draggable="false" crossorigin="anonymous">`:`<span style="--h:${h}">${esc(initials(nm))}</span>`}<b>${esc(nm)}</b></div>`;};
  const me=S.me&&linkedPlayer(S.me);const who=me?me.pseudo:"";
  const body=()=>`<div class="tl" id="tl-cap"><div class="tl-head">${pic(s.logo||o.logo||orgLogoVal(o),o.name,"tl-logo")}<div class="tl-ttl"><b>${esc(fullSeasonName(s))}</b><span>${who?`Tier list de ${esc(who)}`:"Tier list"}</span></div><div class="tl-mark">orgcentral.fr</div></div>
    <div class="tl-rows">${st.rows.map((r,i)=>{const rs=tlRowStyle(r.color);return `<div class="tl-row"><div class="tl-lab" style="${rs.lab}"><span contenteditable="true" spellcheck="false" data-rn="${i}">${esc(r.name)}</span></div><div class="tl-drop" data-row="${i}" style="${rs.drop}">${r.items.map(tile).join("")}</div><div class="tl-ctl"><button type="button" data-tlup="${i}" title="Monter" aria-label="Monter la ligne">▲</button><button type="button" data-tldn="${i}" title="Descendre" aria-label="Descendre la ligne">▼</button><label class="tl-sw" title="Couleur" style="background:${esc(r.color)}"><input type="color" value="${esc(r.color)}" data-tlc="${i}" aria-label="Couleur de la ligne"></label><button type="button" data-tlrm="${i}" title="Supprimer la ligne" aria-label="Supprimer la ligne">✕</button></div></div>`;}).join("")}</div></div>
    <p class="hint">Glisse les joueurs dans les lignes (sur téléphone : touche un joueur puis une ligne). Clique sur une lettre pour la renommer.</p>
    <div class="tl-poolwrap"><div class="tl-poolh">À classer <span>${st.pool.length}</span></div><div class="tl-pool tl-drop" data-row="pool">${st.pool.map(tile).join("")||`<span class="muted">Tous les joueurs sont classés.</span>`}</div></div>`;
  openModal({title:"Tier list : "+fullSeasonName(s),wide:true,saveLabel:"Télécharger l'image",body:`<div id="tl-root">${body()}</div><p class="tl-bar"><button type="button" class="btn sm" id="tl-add">+ Ajouter une ligne</button><button type="button" class="btn sm ghost" id="tl-reset">Tout remettre en bas</button></p>`,
    onMount:form=>{const root=form.querySelector("#tl-root");let sel=null,drag=null;
      const redraw=()=>{root.innerHTML=body();save();};
      const move=(id,to,before)=>{st.rows.forEach(r=>r.items=r.items.filter(x=>x!==id));st.pool=st.pool.filter(x=>x!==id);
        const list=to==="pool"?st.pool:st.rows[Number(to)].items;let i=before?list.indexOf(before):-1;if(i<0)list.push(id);else list.splice(i,0,id);redraw();};
      root.addEventListener("dragstart",e=>{const t=e.target.closest(".tl-it");if(!t)return;drag=t.dataset.pid;e.dataTransfer.effectAllowed="move";try{e.dataTransfer.setData("text/plain",drag);}catch(_){}t.classList.add("drag");});
      root.addEventListener("dragend",()=>{drag=null;root.querySelectorAll(".over").forEach(x=>x.classList.remove("over"));});
      root.addEventListener("dragover",e=>{const z=e.target.closest(".tl-drop");if(!z||!drag)return;e.preventDefault();root.querySelectorAll(".over").forEach(x=>x!==z&&x.classList.remove("over"));z.classList.add("over");});
      root.addEventListener("drop",e=>{const z=e.target.closest(".tl-drop");if(!z||!drag)return;e.preventDefault();const b=e.target.closest(".tl-it");move(drag,z.dataset.row,b&&b.dataset.pid!==drag?b.dataset.pid:null);});
      root.addEventListener("click",e=>{const it=e.target.closest(".tl-it");
        if(it){if(sel===it.dataset.pid){sel=null;it.classList.remove("sel");return;}if(sel){move(sel,(it.closest(".tl-drop")).dataset.row,it.dataset.pid);sel=null;return;}sel=it.dataset.pid;root.querySelectorAll(".sel").forEach(x=>x.classList.remove("sel"));it.classList.add("sel");return;}
        const z=e.target.closest(".tl-drop");if(z&&sel){move(sel,z.dataset.row);sel=null;return;}
        const b=e.target.closest("button");if(!b)return;
        if(b.dataset.tlup){const i=+b.dataset.tlup;if(i>0){[st.rows[i-1],st.rows[i]]=[st.rows[i],st.rows[i-1]];redraw();}}
        if(b.dataset.tldn){const i=+b.dataset.tldn;if(i<st.rows.length-1){[st.rows[i+1],st.rows[i]]=[st.rows[i],st.rows[i+1]];redraw();}}
        if(b.dataset.tlrm){const i=+b.dataset.tlrm;st.pool.push(...st.rows[i].items);st.rows.splice(i,1);redraw();}});
      root.addEventListener("input",e=>{if(e.target.dataset.tlc){st.rows[+e.target.dataset.tlc].color=e.target.value;{const row=e.target.closest(".tl-row"),rs=tlRowStyle(e.target.value);row.querySelector(".tl-lab").setAttribute("style",rs.lab);row.querySelector(".tl-drop").setAttribute("style",rs.drop);e.target.closest(".tl-sw").style.background=e.target.value;}save();}
        if(e.target.dataset.rn!==undefined){st.rows[+e.target.dataset.rn].name=e.target.textContent.slice(0,20);save();}});
      root.addEventListener("keydown",e=>{if(e.target.dataset.rn!==undefined&&e.key==="Enter"){e.preventDefault();e.target.blur();}});
      form.querySelector("#tl-add").addEventListener("click",()=>{st.rows.push({name:"?",color:"#b39cff",items:[]});redraw();});
      form.querySelector("#tl-reset").addEventListener("click",()=>{st=tlLoad({id:"__none",cast:s.cast});st.rows=TL_DEF.map(([n,c])=>({name:n,color:c,items:[]}));st.pool=sortedCast(s).map(c=>c.playerId);redraw();});},
    onSave:async()=>{await loadScript("https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js");const el=document.getElementById("tl-cap");el.classList.add("snap");
      try{const cv=await html2canvas(el,{backgroundColor:"#140a11",scale:2,useCORS:true});const a=document.createElement("a");a.href=cv.toDataURL("image/png");a.download="tierlist-"+(fullSeasonName(s).replace(/[^\wÀ-ÿ]+/g,"-"))+".png";document.body.appendChild(a);a.click();a.remove();toast("Image téléchargée");}
      finally{el.classList.remove("snap");}throw Object.assign(new Error(""),{keep:true});}});}
const QA={tab:"dups",miss:"",org:"",lim:15};
function pageQuality(){
  QA_RUN++;setTimeout(bindQuality,0);
  if(!S.isAdmin)return `<div class="empty"><h2>Réservé à l'admin</h2></div>`;
  const T=[["dups","","Doublons","Deux fiches pour une même personne ?","Fusionne-les, ou clique « Pas la même personne »."],
    ["todo","","Infos manquantes","Saisons sans dates, logo, votes…","Complète-les, ou indique que l'info n'existe pas (votes perdus, pas d'awards…)."],
    ["votes","","Votes bizarres","Incohérences dans les tableaux de votes.","Corrige le tableau, ou « C'est normal » si c'est un twist."]];
  let body="";
  try{body=QA.tab==="dups"?qaDupsHtml():QA.tab==="todo"?qaTodoHtml():qaVotesHtml();}catch(e){console.error(e);body=`<p class="ferr">${esc(errMsg(e))}</p>`;}
  return `<div class="crumbs"><a href="#admin">Administration</a><span>/</span><span>Qualité des données</span></div>
  <section class="block"><div class="block-head"><h1>Qualité des données</h1></div>
  <div class="qa-cards">${T.map(([k,ic,t,d,todo])=>{const n=qaCount(k);return `<button type="button" class="qa-card${QA.tab===k?" on":""}" data-act="qa-tab" data-v="${k}"><b class="qa-big">${n}</b><span class="qa-t">${t}</span><small>${d}</small></button>`;}).join("")}</div>
  <div id="qa-body">${body}</div></section>`;}
function qaMore(total,shown){return total>shown?`<p class="qa-morep"><button type="button" class="btn sm" data-act="qa-more">Afficher plus (${total-shown} restants)</button></p>`:"";}
let QA_CACHE={};
function qaCount(k){try{return k==="dups"?qaDups().length:k==="todo"?qaTodo().seasons.length:qaVotesAll().length;}catch(_){return "?";}}
let QA_RUN=0;function qaKey(){return QA_RUN;}
function memo(name,fn){const k=qaKey();if(QA_CACHE[name]&&QA_CACHE[name].k===k)return QA_CACHE[name].v;const v=fn();QA_CACHE[name]={k,v};return v;}
function qaInvalidate(){QA_CACHE={};}

function qaDups(){return memo("dups",()=>{
  const seasonsOfP=new Map(),orgsOfP=new Map();
  S.seasons.forEach(s=>(s.cast||[]).forEach(c=>{if(!c.playerId)return;(seasonsOfP.get(c.playerId)||seasonsOfP.set(c.playerId,new Set()).get(c.playerId)).add(s.id);(orgsOfP.get(c.playerId)||orgsOfP.set(c.playerId,new Set()).get(c.playerId)).add(s.orgId);}));
  const buckets=new Map(),nameOf=new Map();const put=(k,pid,nm)=>{let b=buckets.get(k);if(!b)buckets.set(k,b=new Set());b.add(pid);if(!nameOf.has(k+"|"+pid))nameOf.set(k+"|"+pid,nm);};
  const names=[];
  S.players.forEach(p=>{const raw=new Map();[p.pseudo,...aliasesOf(p)].forEach(x=>{const n=normName(x);if(n&&n.length>=2&&!raw.has(n))raw.set(n,x);});
    raw.forEach((orig,n)=>{put("e:"+n,p.id,orig);const d=n.replace(/\d+/g,"");if(d.length>=3)put("d:"+d,p.id,orig);
      if(n.length>=5){put("v:"+n,p.id,orig);for(let i=0;i<n.length;i++)put("v:"+n.slice(0,i)+n.slice(i+1),p.id,orig);}
      if(n.length>=4)names.push([n,p.id,orig]);});});
  const pairs=new Map();const R={e:["Même pseudo",3],d:["Même pseudo sans les chiffres",2],v:["Pseudos presque identiques",1],x:["L'un commence comme l'autre",1]};
  const add=(a,b,kind,na,nb)=>{if(a===b)return;const sw=a>b;const k=sw?b+"|"+a:a+"|"+b;const cur=pairs.get(k);if(!cur||R[kind][1]>R[cur.kind][1])pairs.set(k,{a:sw?b:a,b:sw?a:b,kind,na:sw?nb:na,nb:sw?na:nb});};
  buckets.forEach((set,k)=>{if(set.size<2||set.size>12)return;const arr=[...set];const kind=k[0];for(let i=0;i<arr.length;i++)for(let j=i+1;j<arr.length;j++)add(arr[i],arr[j],kind,nameOf.get(k+"|"+arr[i]),nameOf.get(k+"|"+arr[j]));});
  names.sort((x,y)=>x[0]<y[0]?-1:x[0]>y[0]?1:0);
  for(let i=0;i<names.length;i++){for(let j=i+1;j<names.length&&j<i+30;j++){if(!names[j][0].startsWith(names[i][0]))break;add(names[i][1],names[j][1],"x",names[i][2],names[j][2]);}}
  const out=[];
  pairs.forEach(x=>{const A=player(x.a),B=player(x.b);if(!A||!B)return;
    if((A.notSame||[]).includes(B.id)||(B.notSame||[]).includes(A.id))return;
    if(A.precision||B.precision)return;
    const sa=seasonsOfP.get(A.id)||new Set(),sb_=seasonsOfP.get(B.id)||new Set();
    if([...sa].some(id=>sb_.has(id)))return;
    const oa=orgsOfP.get(A.id)||new Set(),ob=orgsOfP.get(B.id)||new Set();const shared=[...oa].filter(o=>ob.has(o));
    if(R[x.kind][1]<2&&!shared.length&&sa.size&&sb_.size)return;
    if(x.kind==="x"&&!shared.length)return;
    out.push({a:A,b:B,kind:x.kind,reason:R[x.kind][0],ma:x.na,mb:x.nb,score:R[x.kind][1]+(shared.length?1:0)+(!sa.size||!sb_.size?1:0),shared,na:sa.size,nb:sb_.size});});
  return out.sort((x,y)=>y.score-x.score||String(x.a.pseudo).localeCompare(String(y.a.pseudo),"fr"));});}
function qaWho(p,n){const orgs=[...new Set(historyOf(p.id).map(h=>h.s.orgId))].map(o=>(org(o)||{}).name).filter(Boolean);
  return `<a class="qa-who" href="#joueur-${esc(p.id)}" target="_blank">${ava(p,"xs")}<span><b>${esc(pLabel(p))}</b><small>${n} saison${n>1?"s":""}${orgs.length?", "+esc(orgs.slice(0,3).join(", "))+(orgs.length>3?"…":""):""}${p.ownerUid?", ✓ compte relié":""}</small></span></a>`;}
function qaDupsHtml(){const all=qaDups();const list=all.slice(0,QA.lim);
  if(!all.length)return `<p class="qa-empty">Aucun doublon probable</p>`;
  return `<div class="qa-rows">${list.map(x=>{const keep=x.na>=x.nb?x.a:x.b,drop=keep===x.a?x.b:x.a;
    return `<div class="qa-row"><div class="qa-pair2">${qaWho(x.a,x.na)}<span class="qa-vs">↔</span>${qaWho(x.b,x.nb)}</div>
    <div class="qa-acts"><span class="qa-why" title="${esc(x.reason)}">${x.ma&&x.mb?`« ${esc(x.ma)} » / « ${esc(x.mb)} »`:esc(x.reason)}${x.shared.length?", même ORG":""}</span>
    <button type="button" class="btn sm primary" data-act="qa-merge" data-id="${esc(keep.id)}" data-o="${esc(drop.id)}" title="Garde ${esc(keep.pseudo)} et y fusionne ${esc(drop.pseudo)}">Fusionner</button>
    <button type="button" class="btn sm ghost" data-act="qa-notsame" data-id="${esc(x.a.id)}" data-o="${esc(x.b.id)}">Pas la même personne</button></div></div>`;}).join("")}</div>${qaMore(all.length,list.length)}
  <p class="hint">« Fusionner » garde la fiche qui a le plus de saisons.</p>`;}
async function qaNotSame(a,b){const A=player(a);if(!A)return;await db.doc("players/"+a).update({notSame:[...new Set([...(A.notSame||[]),b])],updatedAt:nowIso()});qaInvalidate();toast("C'est noté, cette paire ne sera plus proposée");render();}

const MISS={dates:"Dates",logo:"Logo",cast:"Casting",winner:"Gagnant",votes:"Votes",awards:"Awards",title:"Titre/thème"};
function seasonMissing(s){const o=org(s.orgId)||{};const m=[];const fut=s.status==="annoncee"||s.status==="inscriptions";
  if(!s.start&&!s.end&&!s.period)m.push("dates");else if(s.status==="terminee"&&!s.end&&!s.period)m.push("dates");
  if(s.external){if(!s.start&&!s.end&&!s.period&&!m.includes("dates"))m.push("dates");return m;}
  if(!s.logo&&!o.logo)m.push("logo");
  if(!fut&&!(s.cast||[]).length)m.push("cast");
  if(s.status==="terminee"){if((s.cast||[]).length&&!winnerOf(s))m.push("winner");
    if(orgHasVotes(o)&&!(s.rounds||[]).some(r=>Object.keys(r.votes||{}).length))m.push("votes");
    if(!(s.awards||[]).length)m.push("awards");}
  const no=new Set(s.qaNone||[]);return m.filter(k=>!no.has(k));}
function qaTodo(){return memo("todo",()=>{
  const seasons=S.seasons.map(s=>({s,m:seasonMissing(s)})).filter(x=>x.m.length);
  const orgs=S.orgs.map(o=>{const m=[];if(!String(o.hosts||"").trim())m.push("Host(s)");if(!orgLogoVal(o))m.push("Logo");if(!String(o.description||"").trim())m.push("Description");if(!o.format)m.push("Format");return {o,m};}).filter(x=>x.m.length);
  return {seasons,orgs};});}
const NONE_LBL={votes:"Votes perdus",awards:"Pas d'awards",dates:"Dates inconnues",logo:"Pas de logo"};
function qaTodoHtml(){const {seasons,orgs}=qaTodo();
  const cnt={};seasons.forEach(x=>x.m.forEach(k=>cnt[k]=(cnt[k]||0)+1));
  const all=seasons.filter(x=>(!QA.miss||x.m.includes(QA.miss))&&(!QA.org||x.s.orgId===QA.org)).sort((a,b)=>String((org(a.s.orgId)||{}).name).localeCompare(String((org(b.s.orgId)||{}).name),"fr")||(Number(a.s.number)||0)-(Number(b.s.number)||0));
  const list=all.slice(0,QA.lim);
  const orgOpts=[...new Set(seasons.map(x=>x.s.orgId))].map(id=>org(id)).filter(Boolean).sort((a,b)=>String(a.name).localeCompare(String(b.name),"fr"));
  if(!seasons.length&&!orgs.length)return `<p class="qa-empty">Tout est complet</p>`;
  return `<div class="qa-filters"><span class="muted">Il manque :</span><button type="button" class="qa-chip${!QA.miss?" on":""}" data-act="qa-miss" data-v="">Tout</button>${Object.entries(MISS).filter(([k])=>cnt[k]).map(([k,l])=>`<button type="button" class="qa-chip${QA.miss===k?" on":""}" data-act="qa-miss" data-v="${k}">${l} (${cnt[k]})</button>`).join("")}
    <select id="qa-org" class="search" style="max-width:220px" aria-label="Filtrer par ORG"><option value="">Toutes les ORGs</option>${orgOpts.map(o=>`<option value="${esc(o.id)}"${QA.org===o.id?" selected":""}>${esc(o.name)}</option>`).join("")}</select></div>
  <div class="qa-rows">${list.map(x=>`<div class="qa-row"><a class="qa-who" href="#saison-${esc(x.s.id)}" target="_blank">${logo(org(x.s.orgId)||{},"sm")}<span><b>${esc(fullSeasonName(x.s))}</b><small>Il manque : ${x.m.map(k=>MISS[k].toLowerCase()).join(", ")}</small></span></a>
    <div class="qa-acts"><button type="button" class="btn sm primary" data-act="edit-season" data-id="${esc(x.s.id)}">Compléter</button>${x.m.filter(k=>NONE_LBL[k]).map(k=>`<button type="button" class="btn sm ghost" data-act="qa-none" data-id="${esc(x.s.id)}" data-k="${k}" title="L'info n'existe pas : ne plus la demander">${NONE_LBL[k]}</button>`).join("")}</div></div>`).join("")||`<p class="qa-empty">Rien avec ce filtre.</p>`}</div>${qaMore(all.length,list.length)}
  ${orgs.length?`<details class="qa-det"><summary>ORGs à compléter (${orgs.length})</summary><div class="qa-rows">${orgs.map(x=>`<div class="qa-row"><a class="qa-who" href="#org-${esc(x.o.id)}" target="_blank">${logo(x.o,"sm")}<span><b>${esc(x.o.name)}</b><small>Il manque : ${x.m.join(", ").toLowerCase()}</small></span></a><div class="qa-acts"><button class="btn sm" data-act="edit-org" data-id="${esc(x.o.id)}">Compléter</button></div></div>`).join("")}</div></details>`:""}`;}
async function qaNone(sid,k){const s=season(sid);if(!s)return;await db.doc("seasons/"+sid).update({qaNone:[...new Set([...(s.qaNone||[]),k])]});qaInvalidate();toast("Noté : on ne le demandera plus pour cette saison");render();}
function qaVotesFor(s){if(s.external)return [];
  const cast=(s.cast||[]).filter(c=>c.playerId);const ids=new Set(cast.map(c=>c.playerId));
  const nm=new Map();cast.forEach(c=>{const p=player(c.playerId);if(!p)return;[p.pseudo,...aliasesOf(p)].forEach(n=>{const k=normName(n);if(k&&!nm.has(k))nm.set(k,p.id);});});
  const res=t=>{t=String(t||"").trim();if(!t)return null;if(ids.has(t))return t;return nm.get(normName(t))||null;};
  const parse=v=>{if(v==null)return [];v=String(v).trim();if(!v||v==="_none")return [];if(ids.has(v))return [{pid:v,w:1}];
    const one=part=>{part=part.trim();if(!part||/barr[ée]/i.test(part))return [];let w=1;const m=part.match(/\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*$/i);if(m){w=parseFloat(m[1].replace(",","."))||1;part=part.slice(0,m.index);}const pid=res(part);return pid?[{pid,w}]:[];};
    let out=v.split(/\s*\|\s*|\s+\/\s+/).flatMap(one);if(!out.length&&v.includes("/"))out=v.split("/").flatMap(one);return out;};
  const elimOf=r=>{if(Array.isArray(r.eliminatedIds)&&r.eliminatedIds.length)return r.eliminatedIds.filter(i=>ids.has(i));if(r.eliminatedId)return ids.has(r.eliminatedId)?[r.eliminatedId]:[];
    const t=String(r.eliminated||"").trim();if(!t||/^[—–-]$|aucun|personne|^\/$/i.test(t))return [];const w=res(t);if(w)return [w];return t.split(/\s*(?:&|,|\/|\+|\bet\b)\s*/).map(res).filter(Boolean);};
  const items=[];const ign=new Set(s.qaIgnore||[]);const push=(key,round,msg)=>{if(!ign.has(key))items.push({key,round,msg});};
  const out=new Map();const rounds=s.rounds||[];
  const isFin=(r,i)=>/final|jury|ftc/i.test((r.label||"")+" "+(r.challenge||""))||(i===rounds.length-1&&r.winner&&!elimOf(r).length);
  const voteR=new Map(),elimR=new Map();
  rounds.forEach((r,i)=>{if(isFin(r,i))return;Object.entries(r.votes||{}).forEach(([v,x])=>{if(parse(x).length)(voteR.get(v)||voteR.set(v,[]).get(v)).push(i);});elimOf(r).forEach(e=>(elimR.get(e)||elimR.set(e,[]).get(e)).push(i));});
  const back=(pid,i)=>(elimR.get(pid)||[]).some(j=>j>=i)||(voteR.get(pid)||[]).filter(j=>j>i).length>=1;
  const pl=(l,n)=>l.length>1||/ & /.test(n)?"en ont":"en a";const plc=n=>n===1?"1er":n+"e";
  rounds.forEach((r,i)=>{const lab=r.label||("Épisode "+(i+1));const fin=isFin(r,i);
    if(!fin){Object.keys(r.votes||{}).forEach(v=>{if(out.has(v)&&back(v,i))out.delete(v);});}
    const cnt=new Map();let total=0;
    Object.entries(r.votes||{}).forEach(([voter,v])=>{const vs=parse(v);
      if(!fin&&vs.length&&out.has(voter)&&out.get(voter)<i)push("ve:"+i+":"+voter,lab,`${pName(voter)} vote alors qu'il/elle est déjà éliminé(e) (${(rounds[out.get(voter)]||{}).label||"épisode "+(out.get(voter)+1)}).`);
      vs.forEach(x=>{cnt.set(x.pid,(cnt.get(x.pid)||0)+x.w);total+=x.w;
        if(!fin&&out.has(x.pid)&&out.get(x.pid)<i&&back(x.pid,i))out.delete(x.pid);
        if(!fin&&out.has(x.pid)&&out.get(x.pid)<i)push("vt:"+i+":"+voter+":"+x.pid,lab,`${pName(voter)} vote contre ${pName(x.pid)}, déjà éliminé(e).`);});});
    if(fin){const w=res(r.winner)||winnerOf(s);if(w&&total>=3){const top=Math.max(...cnt.values());if((cnt.get(w)||0)<top){const lead=[...cnt].filter(([,n])=>n===top).map(([p])=>pName(p)).join(" & ");push("fw:"+i,lab,`Le vainqueur ${pName(w)} a ${cnt.get(w)||0} voix mais ${lead} ${pl([],lead)} ${top}.`);}}return;}
    const el=elimOf(r);
    if(String(r.eliminated||"").trim()&&!el.length&&!/^[—–-]$|aucun|personne|^\/$/i.test(String(r.eliminated).trim()))push("en:"+i,lab,`Éliminé « ${r.eliminated} » introuvable dans le casting.`);
    el.forEach(e=>{if(out.has(e))push("e2:"+i+":"+e,lab,`${pName(e)} est éliminé(e) une deuxième fois.`);});
    if(el.length===1&&total>=3&&cnt.size){const top=Math.max(...cnt.values());const n=cnt.get(el[0])||0;if(n<top){const lead=[...cnt].filter(([,x])=>x===top).map(([p])=>pName(p)).join(" & ");push("nt:"+i,lab,`${pName(el[0])} est éliminé(e) avec ${n} voix, mais ${lead} ${pl([],lead)} ${top}${/2nd|second|moins/i.test(lab+" "+(r.recap||""))?" (twist ?)":""}.`);}}
    el.forEach(e=>{if(!out.has(e))out.set(e,i);});});
  const placeOf=new Map(cast.map(c=>[c.playerId,Number(c.place)||0]));
  const ord=[...out].filter(([p])=>placeOf.get(p)).sort((a,b)=>a[1]-b[1]);
  for(let i=0;i<ord.length;i++)for(let j=i+1;j<ord.length;j++){const [a,ra]=ord[i],[b,rb]=ord[j];if(ra<rb&&placeOf.get(a)<placeOf.get(b)){push("pl:"+a+":"+b,"Classement",`${pName(a)} est sorti(e) avant ${pName(b)} mais est classé(e) ${plc(placeOf.get(a))} contre ${plc(placeOf.get(b))}.`);break;}}
  const byPlace=new Map();cast.forEach(c=>{const pl=Number(c.place);if(pl)(byPlace.get(pl)||byPlace.set(pl,[]).get(pl)).push(c.playerId);});
  byPlace.forEach((l,pl)=>{if(l.length>1)push("dp:"+pl,"Classement",`Place ${pl} en double : ${l.map(pName).join(", ")}.`);});
  return items;}
function qaVotesAll(){return memo("votes",()=>S.seasons.map(s=>({s,items:qaVotesFor(s)})).filter(x=>x.items.length).sort((a,b)=>fullSeasonName(a.s).localeCompare(fullSeasonName(b.s),"fr")));}
function qaVotesHtml(){const all=qaVotesAll();const list=all.slice(0,QA.lim);
  if(!all.length)return `<p class="qa-empty">Aucune incohérence détectée</p>`;
  return `<div class="qa-rows">${list.map(x=>`<div class="qa-row col"><div class="qa-rh"><a class="qa-who" href="#saison-${esc(x.s.id)}" target="_blank">${logo(org(x.s.orgId)||{},"sm")}<span><b>${esc(fullSeasonName(x.s))}</b><small>${x.items.length} point${x.items.length>1?"s":""} à vérifier</small></span></a>
    <div class="qa-acts"><button class="btn sm primary" data-act="votes" data-id="${esc(x.s.id)}">Ouvrir le tableau</button><button class="btn sm ghost" data-act="qa-ignall" data-id="${esc(x.s.id)}">Tout est normal</button></div></div>
    <ul class="qa-items">${x.items.map(it=>`<li><b>${esc(it.round)}</b>, ${esc(it.msg)} <button type="button" class="qa-ign" data-act="qa-ignore" data-id="${esc(x.s.id)}" data-k="${esc(it.key)}">C'est normal</button></li>`).join("")}</ul></div>`).join("")}</div>${qaMore(all.length,list.length)}`;}
async function qaIgnAll(sid){const s=season(sid);if(!s)return;const keys=qaVotesFor(s).map(i=>i.key);await db.doc("seasons/"+sid).update({qaIgnore:[...new Set([...(s.qaIgnore||[]),...keys])]});qaInvalidate();render();}
async function qaIgnore(sid,key){const s=season(sid);if(!s)return;await db.doc("seasons/"+sid).update({qaIgnore:[...new Set([...(s.qaIgnore||[]),key])]});qaInvalidate();render();}
function bindQuality(){const o=document.getElementById("qa-org");if(o&&!o._b){o._b=1;o.addEventListener("change",()=>{QA.org=o.value;render();});}}
const TH={credits:[],people:null};
function pageLegal(){
  return `<section class="block legal"><div class="block-head"><h1>Mentions légales et confidentialité</h1></div>
  <h2>Qui édite le site</h2>
  <p>ORG-Central (orgcentral.fr) est un wiki communautaire et gratuit, édité à titre personnel et non professionnel par <b>Naries</b> (directeur de la publication) et <b>Layte</b>. Pour toute demande : envoie un ticket depuis <a href="#contribuer">Contribuer</a>, ou contacte Naries ou Layte sur Discord.</p>
  <h2>Hébergement</h2>
  <p>Le site est hébergé par <b>Vercel Inc.</b>, 440 N Barranca Ave #4133, Covina, CA 91723, États-Unis (vercel.com). Les données (fiches, comptes, messages) sont stockées chez <b>Supabase</b> (supabase.com), sur des serveurs situés en Irlande (Union européenne).</p>
  <h2>Ce que le site garde, et pourquoi</h2>
  <ul>
    <li><b>Fiches des joueurs</b> : pseudo, photo éventuelle, participations, classements, votes et awards des ORGs. But : garder une mémoire des ORGs de la communauté. Ces informations viennent des hosts, des contributeurs et des wikis cités sur chaque page.</li>
    <li><b>Compte</b> (si tu te connectes) : identifiant, pseudo et photo Discord. But : te permettre de contribuer, de relier ta fiche, d'ajouter des amis et d'envoyer des messages privés. Tes messages privés et ta liste d'amis ne sont visibles que de toi et des personnes concernées.</li>
    <li><b>Présence</b> (« qui est en ligne ») : la dernière page ouverte et l'heure. But : modération et statistiques de fréquentation. Ces données sont supprimées après 30 jours.</li>
    <li><b>Clics vers les liens extérieurs</b> (invitations aux serveurs Discord des ORGs, sites des ORGs) : le lien, la date et, si tu es connecté, ton compte. But : sécurité, pour pouvoir retrouver l'origine d'un raid ou d'un abus sur le serveur d'une ORG. Ces données ne sont consultables que par les administrateurs et sont supprimées après 30 jours.</li>
  </ul>
  <p>Le site n'affiche pas de publicité et ne vend ni ne partage tes données. Il n'utilise pas de cookies publicitaires ; seul le stockage du navigateur sert à garder ta connexion et tes préférences.</p>
  <h2>Tes droits</h2>
  <p>Tu peux à tout moment demander à <b>consulter, corriger ou supprimer</b> les informations qui te concernent, ou t'opposer à leur affichage :</p>
  <ul>
    <li>si ta fiche est reliée à ton compte, clique sur <b>« Me retirer du wiki »</b> sur ta fiche : elle disparaît tout de suite (ton nom devient « Joueur anonyme ») ;</li>
    <li>sinon, clique sur <b>« C'est toi ? Demander le retrait »</b> sur la fiche, ou envoie un ticket depuis <a href="#contribuer">Contribuer</a> ;</li>
    <li>pour un mineur de moins de 15 ans, un parent peut faire la demande.</li>
  </ul>
  <p>Les demandes sont traitées au plus vite. Si tu estimes que tes droits ne sont pas respectés, tu peux saisir la CNIL (cnil.fr).</p>
  <h2>Contenus</h2>
  <p>Les logos, images et textes appartiennent à leurs auteurs. Si un contenu te pose problème (image, award, information fausse ou blessante), signale-le par un ticket : il sera corrigé ou retiré.</p>
  </section>`;}
function pageThanks(){
  setTimeout(loadThanks,0);
  return `<section class="block"><div class="block-head"><h1>Remerciements</h1>${S.isAdmin?`<span class="actions"><button class="btn primary" data-act="new-credit">+ Ajouter un remerciement</button></span>`:""}</div>
  <p class="muted th-intro">Les personnes qui ont envoyé des infos, des captures ou des corrections.</p>
  <div id="th-people"><p class="muted">Chargement…</p></div></section>
  <p class="muted" style="text-align:center"><a class="btn" href="#contribuer">Toi aussi, contribue →</a></p>`;}
function pageGuide(){
  const nf=n=>Number(n).toLocaleString("fr-FR");const nO=S.orgs.length,nS=S.seasons.length,nP=S.players.length;
  const hostBtn=S.me?`<button class="btn primary" data-act="claim-org" data-id="">Réclamer mon ORG</button>`:`<button class="btn primary" data-act="login">Se connecter avec Discord</button>`;
  return `<article class="guide">
  <h1>Comment ça marche</h1>
  <p class="lede">ORG-Central est un wiki communautaire des ORGs et des speeds francophones. On y retrouve chaque saison avec son classement, ses votes, ses tribus et ses awards, et chaque joueur avec tout son parcours. Aujourd'hui : ${nf(nS)} saisons, ${nf(nO)} ORGs et ${nf(nP)} joueurs.</p>

  <section><h2>Ce qu'on trouve sur le site</h2>
  <dl class="g-list">
    <div><dt><a href="#orgs">ORGs</a></dt><dd>La page de chaque ORG : son jeu d'origine, ses hosts, toutes ses saisons et son palmarès. Le lien de son Discord s'affiche une fois connecté avec Discord.</dd></div>
    <div><dt><a href="#saisons">Saisons</a></dt><dd>Le classement complet, le détail des votes épisode par épisode, les tribus et les awards.</dd></div>
    <div><dt><a href="#joueurs">Joueurs</a></dt><dd>Une fiche par joueur avec ses placements, ses victoires, ses awards et les votes reçus, en speed comme en format long.</dd></div>
    <div><dt><a href="#calendrier">Calendrier</a> et <a href="#annonces">Annonces</a></dt><dd>Les saisons en cours et à venir, les castings ouverts et les nouvelles publiées par les ORGs.</dd></div>
  </dl></section>

  <section><h2>Pour les joueurs</h2>
  <p>Connecte-toi avec Discord, cherche ton pseudo et clique sur « C'est moi ». Un admin vérifie, puis la fiche est reliée à ton compte. Tu peux alors changer ta photo, ta bannière et ta description, ajouter des amis, envoyer des messages et candidater aux saisons qui ouvrent leur casting.</p>
  <p>Tu n'as jamais été casté ? Tu peux créer ta fiche toi-même.</p></section>

  <section id="hosts" class="g-host"><h2>Pour les hosts</h2>
  <p>Si tu organises une ORG, tu peux réclamer ses droits sur le site. Va sur la page de ton ORG et clique sur « Réclame l'ORG », ou choisis « Réclamer mon ORG » dans <a href="#contribuer">Contribuer</a>. Un admin vérifie que tu en es bien host, puis il active ton accès.</p>
  <p>Une fois validé, tu peux :</p>
  <ul>
    <li>publier les annonces de ton ORG (casting, date de lancement, résultats…), qui apparaissent sur sa page et sur l'accueil ;</li>
    <li>modifier la page de l'ORG : logo, description, Discord, site officiel, hosts ;</li>
    <li>ajouter et compléter tes saisons : casting, classement, votes, tribus, awards ;</li>
    <li>ouvrir les candidatures d'une saison et les trier directement sur le site.</li>
  </ul>
  <p>Plusieurs hosts peuvent avoir les droits sur la même ORG. Les droits ne concernent que ton ORG, pas les autres.</p>
  <p class="g-cta">${hostBtn}</p></section>

  <section><h2>Contribuer</h2>
  <p>Le site se remplit grâce à la communauté. Il manque une saison ou une ORG ? Envoie les infos et les captures depuis <a href="#contribuer">Contribuer</a>. Tu vois une erreur, un doublon de fiche ou deux joueurs mélangés ? Fais une demande au même endroit. Tu peux discuter avec l'admin qui s'en occupe directement dans ta demande.</p>
  <p>Tous ceux qui ont aidé sont cités dans les <a href="#merci">remerciements</a>.</p></section>
  </article>`;}
async function loadThanks(){
  const [rp,cr]=await Promise.all([sb.rpc("contributors").then(r=>r,e=>({error:e})),sb.from("credits").select("id,data").then(r=>r,e=>({error:e}))]);
  TH.credits=(cr.data||[]).map(r=>Object.assign({id:r.id},r.data||{}));
  const people=new Map();
  const keyOf=n=>normName(n)||String(n||"").toLowerCase();
  (rp.data||[]).forEach(r=>{const pl=linkedPlayer(r.user_id);const name=pl?pLabel(pl):(r.name||"Joueur");
    const k=pl?"p:"+pl.id:keyOf(name);
    people.set(k,{name,pl,avatar:r.avatar_url||"",infos:r.n_infos||0,fix:r.n_fix||0,orgs:new Set(r.orgs||[]),what:[],credits:[],last:r.last_at||""});});
  TH.credits.filter(c=>c.kind!=="source").forEach(c=>{
    let pl=c.playerId?player(c.playerId):null;if(!pl&&!c.playerId){const m=S.players.filter(p=>normName(p.pseudo)===normName(c.name));if(m.length===1)pl=m[0];}
    const k=pl?"p:"+pl.id:keyOf(c.name);
    let e=people.get(k)||[...people.values()].find(x=>keyOf(x.name)===keyOf(c.name));
    if(!e){e={name:pl?pLabel(pl):c.name,pl,avatar:"",infos:0,fix:0,orgs:new Set(),what:[],credits:[],last:""};people.set(k,e);}
    if(c.what)e.what.push(c.what);(c.orgs||[]).forEach(o=>e.orgs.add(o));e.credits.push(c);e.extra=(e.extra||0)+(Number(c.count)||0);});
  const list=[...people.values()].sort((a,b)=>String(a.name).localeCompare(String(b.name),"fr",{sensitivity:"base"}));
  const box=document.getElementById("th-people");if(!box)return;
  const miss=rp.error&&/contributors|function|schema/i.test(String((rp.error&&rp.error.message)||""));
  box.innerHTML=(miss&&S.isAdmin?`<p class="ferr">La liste automatique n'est pas encore active : lance le fichier <b>update-9-remerciements.sql</b> dans Supabase.</p>`:"")+
    (list.length?`<div class="th-names">${list.map(thCard).join("")}</div>`:`<p class="muted">Aucun contributeur pour le moment.</p>`);
}
function thAdm(c){return S.isAdmin?`<span class="th-adm"><button class="btn sm ghost" data-act="edit-credit" data-id="${esc(c.id)}" title="Modifier">✎</button><button class="btn sm ghost danger" data-act="del-credit" data-id="${esc(c.id)}" title="Supprimer">×</button></span>`:"";}
function thCard(e){
  const av=e.pl&&avatarOf(e.pl)?ava(e.pl,"xs"):e.avatar?`<img class="avatar xs" src="${esc(e.avatar)}" alt="">`:`<span class="avatar xs">${esc(initials(e.name))}</span>`;
  const adm=S.isAdmin&&e.credits.length===1?`<button class="th-x" data-act="edit-credit" data-id="${esc(e.credits[0].id)}" title="Modifier">✎</button><button class="th-x" data-act="del-credit" data-id="${esc(e.credits[0].id)}" title="Retirer">×</button>`:"";
  const inner=`${av}<span>${esc(e.name)}</span>`;
  return `<span class="th-chip"${e.what.length?` title="${esc(e.what.join(", "))}"`:""}>${e.pl?`<a href="#joueur-${esc(e.pl.id)}">${inner}</a>`:inner}${adm}</span>`;}
function creditAc(f){const q=f.querySelector("#f-name"),box=f.querySelector("#cr-sug"),hid=f.querySelector("#f-playerId");let list=[],on=0;
  const info=p=>{const ss=S.seasons.filter(s=>(s.cast||[]).some(c=>c.playerId===p.id));const os=[...new Set(ss.map(s=>(org(s.orgId)||{}).name).filter(Boolean))];return ss.length?ss.length+" saison"+(ss.length>1?"s":"")+", "+os.slice(0,3).join(", ")+(os.length>3?"…":""):"Aucune saison";};
  const close=()=>{box.hidden=true;q.setAttribute("aria-expanded","false");};
  const show=()=>{const t=normName(q.value);if(!t){close();return;}
    list=S.players.filter(p=>normName(p.pseudo).includes(t)||aliasesOf(p).some(a=>normName(a).includes(t))).sort((a,b)=>(normName(b.pseudo).startsWith(t)-normName(a.pseudo).startsWith(t))||String(a.pseudo).localeCompare(String(b.pseudo),"fr")).slice(0,8);
    if(!list.length){close();return;}on=0;
    box.innerHTML=list.map((p,i)=>`<button type="button" class="psug-i${i===0?" on":""}" data-i="${i}">${ava(p,"sm")}<span class="psug-t"><b>${esc(pLabel(p))}</b><small>${esc(info(p))}</small></span></button>`).join("");
    box.hidden=false;q.setAttribute("aria-expanded","true");};
  const pick=i=>{const p=list[i];if(!p)return;q.value=p.pseudo;hid.value=p.id;close();};
  q.addEventListener("input",()=>{hid.value="";show();});
  q.addEventListener("keydown",e=>{if(box.hidden)return;const its=box.querySelectorAll(".psug-i");
    if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();on=(on+(e.key==="ArrowDown"?1:its.length-1))%its.length;its.forEach((b,i)=>b.classList.toggle("on",i===on));}
    else if(e.key==="Enter"){e.preventDefault();pick(on);}else if(e.key==="Escape"){e.stopPropagation();close();}});
  box.addEventListener("mousedown",e=>{const b=e.target.closest(".psug-i");if(b){e.preventDefault();pick(Number(b.dataset.i));}});
  q.addEventListener("blur",()=>setTimeout(close,150));}
function creditForm(c){
  const isNew=!c;c=c||{kind:"personne"};
  openModal({title:isNew?"Ajouter un remerciement":"Modifier le remerciement",body:`
    <div class="frow">${field("Joueur *",`<div class="psug-wrap">${inp("name",c.name,'required data-label="Joueur" maxlength="80" placeholder="Tape un pseudo…" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="cr-sug"')}<div class="psug" id="cr-sug" role="listbox" hidden></div></div><input type="hidden" name="playerId" id="f-playerId" value="${esc(c.playerId||"")}">`,"Choisis dans la liste pour relier la bonne fiche (utile pour les homonymes). Tu peux aussi écrire un nom qui n'a pas de fiche.")}</div>
    ${field("Pour quoi ?",area("what",c.what,'rows="3" maxlength="500" placeholder="ex : Captures des votes de Wsequester S1 à S4"'),"Optionnel, affiché au survol du nom. Les personnes qui passent par l'onglet Contribuer apparaissent déjà toutes seules : ajoute ici celles qui ont aidé autrement (Discord, archives…).")}
    <div class="frow"></div>`,
    onMount:f=>creditAc(f),
    onSave:async f=>{const v=vals(f);const id=c.id||uid("cr");
      const data=Object.assign({},c,{kind:"personne",name:v.name,what:v.what,updatedAt:nowIso()});delete data.id;
      let pl=v.playerId?player(v.playerId):null;if(!pl){const m=S.players.filter(p=>normName(p.pseudo)===normName(v.name));if(m.length===1)pl=m[0];}if(pl){data.playerId=pl.id;data.name=pl.pseudo;}else delete data.playerId;
      const {error}=await sb.from("credits").upsert({id,data,updated_at:nowIso()});if(error)throw sbErr(error);
      toast(isNew?"Remerciement ajouté":"Remerciement mis à jour");loadThanks();}});
}
async function delCredit(id){const c=TH.credits.find(x=>x.id===id);if(!c||!confirmDel("Retirer « "+c.name+" » des remerciements ?"))return;
  const {error}=await sb.from("credits").delete().eq("id",id);if(error){toast(sbErr(error).message,true);return;}toast("Retiré");loadThanks();}
const CT_KINDS=[["votes","Tableau des votes","Une ou plusieurs captures du tableau."],["awards","Awards","La liste ou l'image des awards."],["logo","Logo de la saison","L'image officielle de la saison."],["autres","Autres captures","Classement, casting, tribus…"]];
let CT={files:{votes:[],awards:[],logo:[],autres:[]}};
async function storeRaw(file){if(file.size>15*1024*1024)throw new Error("« "+file.name+" » est trop lourde (15 Mo maximum).");
  let b=file;if(file.size>3*1024*1024&&/^image\/(png|jpeg|webp)$/.test(file.type)){try{b=await resizeImage(file,2600);}catch(_){b=file;}}
  const ext=((b.type||"image/png").split("/")[1]||"png").replace("jpeg","jpg");const path=(S.me||"anon")+"/contrib/"+uid("c")+"."+ext;
  const {error}=await sb.storage.from("images").upload(path,b,{contentType:b.type||"image/png",upsert:false});if(error)throw sbErr(error);
  return sb.storage.from("images").getPublicUrl(path).data.publicUrl;}
function wantedHtml(){
  const W={votes:"votes",dates:"dates",logo:"logo",awards:"awards",winner:"gagnant"};
  const by=new Map();S.seasons.forEach(s=>{const m=seasonMissing(s).filter(k=>W[k]);if(!m.length)return;(by.get(s.orgId)||by.set(s.orgId,[]).get(s.orgId)).push({s,m});});
  const orgs=[...by].map(([id,l])=>({o:org(id),l:l.sort((a,b)=>(Number(a.s.number)||0)-(Number(b.s.number)||0))})).filter(x=>x.o).sort((a,b)=>String(a.o.name).localeCompare(String(b.o.name),"fr"));
  if(!orgs.length)return "";const n=orgs.reduce((a,x)=>a+x.l.length,0);
  return `<section class="block"><div class="block-head"><h2>Il nous manque des infos</h2><span class="count">${n}</span></div>
  <p class="muted">Ces saisons sont incomplètes. Tu as des captures ou tu te souviens des dates ? Clique sur une saison pour la préremplir dans le formulaire.</p>
  <div class="wt-list">${orgs.map(x=>`<details class="wt-org"><summary>${logo(x.o,"xs")}<b>${esc(x.o.name)}</b><span class="count">${x.l.length}</span></summary><div class="wt-ss">${x.l.map(y=>`<button type="button" class="wt-s" data-act="ct-fill" data-o="${esc(x.o.name)}" data-n="${esc(y.s.number)}" title="Il manque : ${esc(y.m.filter(k=>W[k]).map(k=>W[k]).join(", "))}"><b>${esc(seasonShort(y.s))}</b><small>${y.m.filter(k=>W[k]).map(k=>W[k]).join(", ")}</small></button>`).join("")}</div></details>`).join("")}</div></section>`;}
function ctFill(o,n){if(!S.me){login();return;}const a=document.getElementById("ct-org"),b=document.getElementById("ct-num");if(!a||!b)return;a.value=o;b.value=n;[a,b].forEach(x=>x.dispatchEvent(new Event("input")));const sg=document.getElementById("ct-sug");if(sg)sg.hidden=true;document.getElementById("ct-form").scrollIntoView({behavior:"smooth",block:"start"});toast("Saison préremplie : ajoute tes captures");}
function ctFormHtml(){return `<form id="ct-form" class="ct-form" novalidate>
    <div class="ct-step"><span class="ct-n">1</span><div><h3>La saison</h3>
      <div class="frow">${field("ORG *",`<div class="ct-ac"><input id="ct-org" placeholder="Commence à écrire le nom de l'ORG…" autocomplete="off" maxlength="60" role="combobox" aria-expanded="false" aria-controls="ct-sug"><div class="psug" id="ct-sug" role="listbox" hidden></div></div>`,"Choisis dans la liste, ou écris le nom si l'ORG n'est pas encore sur le site.")}${field("Numéro de saison *",`<input id="ct-num" placeholder="ex : 3, V2, All Stars" maxlength="20">`)}</div>
      <div class="frow">${field("Nom / thème de la saison",`<input id="ct-title" placeholder="ex : Wizarding World" maxlength="100">`)}${field("Date de début",dayInp("ctstart",""))}${field("Date de fin",dayInp("ctend",""))}</div>
      <p class="hint" id="ct-exists"></p></div></div>
    <div class="ct-step"><span class="ct-n">2</span><div><h3>Les captures</h3><p class="hint">Colle (Ctrl+V), glisse ou choisis tes images dans chaque case. Plusieurs images possibles par case.</p>
      <div class="ct-drops">${CT_KINDS.map(([k,l,d])=>`<div class="ct-drop" data-ct="${k}" tabindex="0"><b>${l}</b><small>${d}</small><div class="ct-thumbs" id="ct-t-${k}"></div><label class="btn sm">+ Ajouter<input type="file" accept="image/*" multiple hidden data-ctin="${k}"></label></div>`).join("")}</div></div></div>
    <div class="ct-step"><span class="ct-n">3</span><div><h3>Autre chose à préciser ?</h3>${field("Message",`<textarea id="ct-msg" rows="3" maxlength="2000" placeholder="Hosts, règles spéciales, pseudos à corriger…"></textarea>`)}</div></div>
    <p class="ferr" id="ct-err" role="alert"></p><p><button type="submit" class="btn primary" id="ct-send">Envoyer</button></p>
  </form>`;}
function cxFormHtml(){const k=TK.kind;if(!k)return `<p class="hint cx-pick">Choisis ci-dessus ce que tu veux faire.</p>`;if(k==="infos")return ctFormHtml();return `<form id="tk-form" class="tk-form" novalidate>${tkFormBody()}</form>`;}
function pageContrib(){
  setTimeout(cxBind,0);
  const intro=`<p class="muted">Le site se remplit grâce à la communauté. Ajoute une saison qui manque, signale une erreur ou réclame les droits sur ton ORG : un admin s'en occupe et tu peux discuter avec lui dans ta demande. <a href="#guide">Comment ça marche</a></p>`;
  if(!S.me)return `<section class="block"><div class="block-head"><h1>Contribuer</h1></div>${intro}<p><button class="btn primary" data-act="login">Se connecter avec Discord pour contribuer</button></p></section>`;
  return `<section class="block"><div class="block-head"><h1>Contribuer</h1></div>${intro}
    <div class="tk-kinds cx-kinds" role="radiogroup" aria-label="Que veux-tu faire ?">${Object.entries(TK_KINDS).map(([k,[t,d]])=>`<button type="button" class="tk-kind${TK.kind===k?" on":""}" data-tk="${k}" role="radio" aria-checked="${TK.kind===k}"><b>${esc(t)}</b><span>${esc(d)}</span></button>`).join("")}</div>
    <div id="cx-form">${cxFormHtml()}</div></section>
  <section class="block"><div class="block-head"><h2>${S.isAdmin?"Demandes reçues":"Mes demandes"}</h2>${S.isAdmin?`<span class="actions"><select id="tk-filter" class="search" style="max-width:180px" aria-label="Filtrer"><option value="open"${TK.filter==="open"?" selected":""}>Ouvertes</option><option value="all"${TK.filter==="all"?" selected":""}>Toutes</option></select><button type="button" class="btn sm" id="ct-zip">Télécharger les ajouts de saisons (.zip)</button></span>`:""}</div><div id="tk-list"><p class="muted">Chargement…</p></div></section>`;}
function cxBind(){
  document.querySelectorAll(".cx-kinds .tk-kind").forEach(b=>{if(b._b)return;b._b=1;b.addEventListener("click",()=>{const prev=TK.kind;TK.kind=b.dataset.tk;TK.err="";
    document.querySelectorAll(".cx-kinds .tk-kind").forEach(x=>{const on=x.dataset.tk===TK.kind;x.classList.toggle("on",on);x.setAttribute("aria-checked",on);});
    const box=document.getElementById("cx-form");if(prev!==TK.kind||!box.firstElementChild||box.firstElementChild.tagName!=="FORM"){box.innerHTML=cxFormHtml();}
    bindContrib();bindTickets();});});
  bindContrib();bindTickets();loadTickets();
}
function ctRender(k){const box=document.getElementById("ct-t-"+k);if(!box)return;box.innerHTML=CT.files[k].map((f,i)=>`<span class="ct-th"><img src="${f._u||(f._u=URL.createObjectURL(f))}" alt=""><button type="button" data-ctrm="${k}:${i}" aria-label="Retirer">×</button></span>`).join("");}
function ctAdd(k,files){[...files].filter(f=>/^image\//.test(f.type)).forEach(f=>CT.files[k].push(f));ctRender(k);}
function bindContrib(){const f=document.getElementById("ct-form");const zb=document.getElementById("ct-zip");if(zb&&!zb._b){zb._b=1;zb.addEventListener("click",async()=>{zb.disabled=true;try{await exportContribs(TK.filter==="open",zb);}catch(e){toast(errMsg(e),true);}zb.disabled=false;zb.textContent="Télécharger les ajouts de saisons (.zip)";});}if(!f||f._b)return;f._b=1;
  let last="votes";
  f.querySelectorAll("[data-ct]").forEach(z=>{const k=z.dataset.ct;z.addEventListener("focus",()=>last=k);z.addEventListener("click",()=>last=k);
    z.addEventListener("dragover",e=>{e.preventDefault();z.classList.add("over");});z.addEventListener("dragleave",()=>z.classList.remove("over"));
    z.addEventListener("drop",e=>{e.preventDefault();z.classList.remove("over");ctAdd(k,e.dataTransfer.files);});});
  f.querySelectorAll("[data-ctin]").forEach(i=>i.addEventListener("change",()=>{ctAdd(i.dataset.ctin,i.files);i.value="";}));
  f.addEventListener("click",e=>{const b=e.target.closest("[data-ctrm]");if(!b)return;const [k,i]=b.dataset.ctrm.split(":");CT.files[k].splice(Number(i),1);ctRender(k);});
  const onPaste=e=>{if(!document.body.contains(f)){document.removeEventListener("paste",onPaste);return;}if(document.querySelector("#modal:not([hidden])"))return;const fs=[...(e.clipboardData&&e.clipboardData.files||[])];if(fs.length){e.preventDefault();ctAdd(last,fs);toast("Image ajoutée dans « "+CT_KINDS.find(x=>x[0]===last)[1]+" »");}};
  document.addEventListener("paste",onPaste);
  const chk=()=>{const o=S.orgs.find(x=>norm(x.name)===norm(document.getElementById("ct-org").value));const n=document.getElementById("ct-num").value.trim();const ex=o&&S.seasons.find(x=>x.orgId===o.id&&String(x.number)===n.replace(/^\D+/,""));
    document.getElementById("ct-exists").innerHTML=ex?`Cette saison existe déjà sur le site : <a href="#saison-${esc(ex.id)}">${esc(fullSeasonName(ex))}</a>. Tes captures serviront à la compléter.`:o?"":document.getElementById("ct-org").value.trim()?"Nouvelle ORG : elle sera créée.":"";};
  ["ct-org","ct-num"].forEach(id=>document.getElementById(id).addEventListener("input",chk));
  const oi=document.getElementById("ct-org"),sg=document.getElementById("ct-sug");let si=-1,sl=[];
  const hide=()=>{sg.hidden=true;sg.innerHTML="";si=-1;oi.setAttribute("aria-expanded","false");};
  const pick=o=>{oi.value=o.name;hide();chk();const n=document.getElementById("ct-num");n.focus();};
  const show=()=>{const v=normName(oi.value);if(!v){hide();return;}
    sl=S.orgs.map(o=>{const n=normName(o.name),t=normName(o.tag);const sc=n===v||t===v?0:n.startsWith(v)?1:t.startsWith(v)?2:n.includes(v)?3:99;return [o,sc];}).filter(x=>x[1]<99).sort((a,b)=>a[1]-b[1]||seasonsOf(b[0].id).length-seasonsOf(a[0].id).length).slice(0,6).map(x=>x[0]);
    if(!sl.length||(sl.length===1&&sl[0].name===oi.value)){hide();return;}
    sg.innerHTML=sl.map((o,i)=>{const ss=seasonsOf(o.id);return `<button type="button" role="option" class="psug-i" data-i="${i}">${pic(orgLogoVal(o),o.name,"pp-hl")}<span class="psug-t"><b>${esc(o.name)}</b><small>${ss.length} saison${ss.length>1?"s":""}${o.hosts?", "+esc(o.hosts):""}</small></span></button>`;}).join("");
    sg.hidden=false;si=-1;oi.setAttribute("aria-expanded","true");};
  const mark=()=>sg.querySelectorAll(".psug-i").forEach((b,i)=>b.classList.toggle("on",i===si));
  oi.addEventListener("input",show);oi.addEventListener("focus",show);oi.addEventListener("blur",()=>setTimeout(hide,150));
  oi.addEventListener("keydown",e=>{if(sg.hidden)return;const n=sl.length;
    if(e.key==="ArrowDown"){e.preventDefault();si=(si+1)%n;mark();}else if(e.key==="ArrowUp"){e.preventDefault();si=(si-1+n)%n;mark();}
    else if(e.key==="Enter"||e.key==="Tab"){if(si<0&&e.key==="Tab")si=0;if(si>=0){e.preventDefault();pick(sl[si]);}}else if(e.key==="Escape"){hide();}});
  sg.addEventListener("mousedown",e=>e.preventDefault());sg.addEventListener("click",e=>{const b=e.target.closest(".psug-i");if(b)pick(sl[Number(b.dataset.i)]);});
  f.addEventListener("submit",async e=>{e.preventDefault();const err=m=>{document.getElementById("ct-err").textContent=m;};err("");
    const orgName=document.getElementById("ct-org").value.trim(),num=document.getElementById("ct-num").value.trim();
    if(!orgName)return err("Indique le nom de l'ORG.");if(!num)return err("Indique le numéro de la saison.");
    let st,en;try{st=isoDay(document.getElementById("f-ctstart").value,"de début");en=isoDay(document.getElementById("f-ctend").value,"de fin");}catch(x){return err(x.message);}
    const total=Object.values(CT.files).reduce((a,x)=>a+x.length,0);const msg=document.getElementById("ct-msg").value.trim();
    if(!total&&!msg&&!document.getElementById("ct-title").value.trim()&&!st)return err("Ajoute au moins une capture ou une info.");
    const btn=document.getElementById("ct-send");btn.disabled=true;
    try{const imgs={};let n=0;for(const [k] of CT_KINDS){imgs[k]=[];for(const file of CT.files[k]){btn.textContent=`Envoi des images… ${++n}/${total}`;imgs[k].push(await storeRaw(file));}}
      const o=S.orgs.find(x=>norm(x.name)===norm(orgName));
      const {error}=await sb.from("tickets").insert({kind:"infos",status:"open",data:{orgId:o?o.id:"",orgName,number:num,title:document.getElementById("ct-title").value.trim(),start:st,end:en,images:imgs,message:msg}});
      if(error)throw /check constraint|tickets_kind/i.test(error.message)?new Error("Les contributions ne sont pas encore activées : l'admin doit lancer update-8-contributions.sql dans Supabase."):/relation|does not exist/i.test(error.message)?new Error("Lance d'abord update-6-tickets.sql dans Supabase."):sbErr(error);
      CT={files:{votes:[],awards:[],logo:[],autres:[]}};TK.kind="";toast("Contribution envoyée");render();tkCount();
    }catch(x){err(errMsg(x));btn.disabled=false;btn.textContent="Envoyer";}});}
function loadScript(u){return new Promise((ok,ko)=>{if(document.querySelector(`script[src="${u}"]`)){ok();return;}const sc=document.createElement("script");sc.src=u;sc.onload=ok;sc.onerror=()=>ko(new Error("Impossible de charger "+u));document.head.appendChild(sc);});}
async function exportContribs(onlyOpen,btn){
  let q=sb.from("tickets").select("*").eq("kind","infos").order("created_at",{ascending:true});if(onlyOpen)q=q.eq("status","open");
  const {data,error}=await q;if(error)throw sbErr(error);if(!data.length){toast("Aucune contribution à exporter.");return;}
  await loadScript("https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js");
  if(!ADM_PROFS.length){const r=await sb.from("profiles").select("*");ADM_PROFS=r.data||[];}
  const zip=new JSZip();const out=[];const slug=t=>String(t||"").normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/[^a-zA-Z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,40)||"x";
  let n=0,tot=data.reduce((a,t)=>a+Object.values((t.data||{}).images||{}).reduce((b,l)=>b+l.length,0),0),ok=0,miss=0;
  for(const [i,t] of data.entries()){const d=t.data||{};const o=org(d.orgId);const dir=String(i+1).padStart(3,"0")+"-"+slug(o?o.name:d.orgName)+"-saison-"+slug(d.number);
    const lp=linkedPlayer(t.user_id);const pr=ADM_PROFS.find(x=>x.id===t.user_id);
    const rec={n:i+1,id:t.id,dossier:dir,statut:t.status,envoye_le:t.created_at,par:lp?lp.pseudo:(pr&&pr.discord_name)||"",org:o?o.name:d.orgName,org_existante:!!o,org_id:o?o.id:"",saison:d.number,theme:d.title||"",debut:d.start||"",fin:d.end||"",message:d.message||"",images:{}};
    for(const [k] of CT_KINDS){const l=(d.images||{})[k]||[];rec.images[k]=[];for(const [j,u] of l.entries()){n++;if(btn)btn.textContent=`Préparation… ${n}/${tot}`;
      try{const r=await fetch(u);if(!r.ok)throw 0;const b=await r.blob();const ext=((b.type.split("/")[1]||"png").replace("jpeg","jpg"));const nm=`${k}-${j+1}.${ext}`;zip.file(dir+"/"+nm,b);rec.images[k].push(dir+"/"+nm);ok++;}catch(_){rec.images[k].push(u);miss++;}}}
    zip.file(dir+"/infos.txt",`ORG : ${rec.org}${rec.org_existante?"":" (nouvelle)"}\nSaison : ${rec.saison}\nThème : ${rec.theme}\nDates : ${rec.debut||"?"} → ${rec.fin||"?"}\nEnvoyé par : ${rec.par}\n\n${rec.message}`);
    out.push(rec);}
  zip.file("contributions.json",JSON.stringify(out,null,1));
  const blob=await zip.generateAsync({type:"blob"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="contributions-org-central-"+today()+".zip";document.body.appendChild(a);a.click();a.remove();
  toast(`${out.length} contributions exportées (${ok} images)`+(miss?`, ${miss} image(s) introuvable(s)`:""));}
async function loadContribs(){const box=document.getElementById("ct-list");if(!box)return;
  if(S.isAdmin&&!ADM_PROFS.length){const {data}=await sb.from("profiles").select("*");ADM_PROFS=data||[];}
  let q=sb.from("tickets").select("*").eq("kind","infos").order("created_at",{ascending:false}).limit(100);if(!S.isAdmin)q=q.eq("user_id",S.me);
  const {data,error}=await q;if(error){box.innerHTML=`<p class="muted">${esc(error.message)}</p>`;return;}
  box.innerHTML=data.length?data.map(tkCard).join(""):`<p class="muted">Aucune contribution pour l'instant.</p>`;tkThreads(box);
  box.querySelectorAll("[data-tkact]").forEach(b=>b.addEventListener("click",async()=>{await tkAction(b.dataset.tkact,Number(b.dataset.id),data.find(x=>x.id===Number(b.dataset.id)));loadContribs();}));}
const TK_KINDS={infos:["Ajouter une saison","Une saison ou une ORG manque, ou elle est incomplète : envoie les infos et les captures."],erreur:["Corriger une erreur","Un classement, un vote, un award, une date… est faux."],fusion:["Fusionner des fiches","La même personne a plusieurs fiches avec des pseudos différents."],separation:["Séparer une fiche","Des personnes différentes ont été réunies sur une seule fiche."],host:["Réclamer mon ORG","Tu organises une ORG : demande les droits pour publier ses annonces et tenir sa page à jour."],autre:["Autre demande","Une suggestion, un bug du site, autre chose…"]};
const TK_ST={open:["Ouverte","t-open"],done:["Résolue","t-done"],refused:["Refusée","t-ref"]};
let TK={kind:"",list:null,err:"",filter:"open",players:[],split:"",org:""};
function tkLabelMap(){const m=new Map();const dup={};S.players.forEach(p=>{const k=norm(p.pseudo);dup[k]=(dup[k]||0)+1;});
  S.players.forEach(p=>{const l=p.pseudo+(dup[norm(p.pseudo)]>1?" ("+(p.precision||historyOf(p.id).map(x=>org(x.s.orgId)?org(x.s.orgId).name:"").filter(Boolean)[0]||p.id)+")":"");m.set(l,p.id);});return m;}
function tkFindPlayer(v){v=String(v||"").trim();if(!v)return null;const m=tkLabelMap();if(m.has(v))return m.get(v);const p=playerByName(v);return p?p.id:null;}
function tkFormBody(){
  const k=TK.kind;if(!k)return `<p class="hint">Choisis ci-dessus ce que tu veux faire.</p>`;
  const dl=`<datalist id="tk-players">${[...tkLabelMap().keys()].sort((a,b)=>a.localeCompare(b,"fr")).map(l=>`<option value="${esc(l)}"></option>`).join("")}</datalist>`;
  const msg=(req,ph)=>field("Explique"+(req?" *":" (facultatif)"),area("message","",`rows="4" maxlength="2000" placeholder="${esc(ph)}"`));
  let b="";
  if(k==="erreur"){const orgs=[...S.orgs].sort((a,b)=>String(a.name).localeCompare(String(b.name),"fr"));
    b=`<div class="frow">${field("ORG *",`<select id="tk-org" name="org"><option value="">Choisir…</option>${orgs.map(o=>`<option value="${esc(o.id)}">${esc(o.name)}</option>`).join("")}</select>`)}${field("Saison",`<select id="tk-season" name="season"><option value="">Toute l'ORG / je ne sais pas</option></select>`)}</div>${msg(true,"ex : en saison 3, c'est Lisa qui a gagné l'award Héros, pas Even.")}`;}
  if(k==="fusion"){b=`${dl}<p class="hint">Ajoute toutes les fiches qui sont en réalité la même personne (au moins 2).</p>
    <div class="tk-chips">${TK.players.map((id,i)=>`<span class="tk-chip">${esc(pName(id))}<button type="button" data-tkrm="${i}" aria-label="Retirer">×</button></span>`).join("")}</div>
    <div class="dayin"><input id="tk-padd" list="tk-players" placeholder="Pseudo d'une fiche…" autocomplete="off"><button type="button" class="btn" id="tk-add">Ajouter</button></div>${msg(false,"ex : c'est la même personne, elle a changé de pseudo.")}`;}
  if(k==="separation"){const p=TK.split&&player(TK.split);const h=p?historyOf(p.id):[];
    b=`${dl}${field("Fiche concernée *",`<div class="dayin"><input id="tk-psplit" list="tk-players" value="${esc(p?p.pseudo:"")}" placeholder="Pseudo de la fiche…" autocomplete="off"><button type="button" class="btn" id="tk-pick">Choisir</button></div>`)}
    ${p?(h.length?`<p class="hint">Coche les ORGs jouées par <b>l'autre personne</b> :</p><div class="checks">${h.map(({s,c})=>`<label class="chk"><input type="checkbox" name="sp" value="${esc(s.id)}"> ${esc(fullSeasonName(s))} <span class="muted">· ${placeLabel(c.place)}</span></label>`).join("")}</div>`:`<p class="muted">Cette fiche n'a aucune participation.</p>`)+field("Pseudo de l'autre personne",inp("other","",'maxlength="40" placeholder="si tu le connais"')):""}
    ${msg(false,"ex : le Panda d'Axioma n'est pas le même que celui de LaytORG.")}`;}
  if(k==="host"){const orgs=[...S.orgs].filter(o=>!S.hostOrgs.has(o.id)).sort((a,b)=>String(a.name).localeCompare(String(b.name),"fr"));
    b=`<p class="hint">Une fois la demande validée par un admin, tu pourras publier les annonces de ton ORG, modifier sa page et gérer ses saisons et candidatures. <a href="#guide">En savoir plus</a></p>${field("Ton ORG *",`<select id="tk-horg" name="horg"><option value="">Choisir…</option>${orgs.map(o=>`<option value="${esc(o.id)}"${TK.org===o.id?" selected":""}>${esc(o.name)}</option>`).join("")}</select>`,"Ton ORG n'est pas encore sur le site ? Ajoute-la d'abord avec « Ajouter une saison », ou précise son nom ci-dessous.")}${msg(false,"ex : j'organise cette ORG depuis la saison 2, tu peux vérifier sur notre Discord.")}`;}
  if(k==="autre")b=msg(true,"Décris ta demande.");
  return b+`<p class="ferr" id="tk-err" role="alert">${esc(TK.err||"")}</p><p><button type="submit" class="btn primary">Envoyer</button></p>`;
}
function tkRefreshForm(){const f=document.getElementById("tk-form");if(!f)return;const m=f.querySelector("#f-message");const keep=m?m.value:"";f.innerHTML=tkFormBody();const m2=f.querySelector("#f-message");if(m2)m2.value=keep;document.querySelectorAll(".tk-kind").forEach(b=>{const on=b.dataset.tk===TK.kind;b.classList.toggle("on",on);b.setAttribute("aria-checked",on);});tkBindForm();}
function tkBindForm(){const f=document.getElementById("tk-form");if(!f)return;
  const o=f.querySelector("#tk-org");if(o)o.addEventListener("change",()=>{const se=f.querySelector("#tk-season");se.innerHTML=`<option value="">Toute l'ORG / je ne sais pas</option>`+seasonsOf(o.value).map(s=>`<option value="${esc(s.id)}">${esc(seasonName(s))}</option>`).join("");});
  const add=f.querySelector("#tk-add"),pi=f.querySelector("#tk-padd");
  const doAdd=()=>{const id=tkFindPlayer(pi.value);if(!id){TK.err="Fiche introuvable : choisis un pseudo dans la liste.";}else if(TK.players.includes(id)){TK.err="Cette fiche est déjà dans la liste.";}else{TK.players.push(id);TK.err="";}tkRefreshForm();const n=document.getElementById("tk-padd");if(n)n.focus();};
  if(add){add.addEventListener("click",doAdd);pi.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();doAdd();}});}
  f.querySelectorAll("[data-tkrm]").forEach(b=>b.addEventListener("click",()=>{TK.players.splice(Number(b.dataset.tkrm),1);tkRefreshForm();}));
  const pk=f.querySelector("#tk-pick"),ps=f.querySelector("#tk-psplit");
  const doPick=()=>{const id=tkFindPlayer(ps.value);TK.split=id||"";TK.err=id?"":"Fiche introuvable : choisis un pseudo dans la liste.";tkRefreshForm();};
  if(pk){pk.addEventListener("click",doPick);ps.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();doPick();}});ps.addEventListener("change",doPick);}
}
function bindTickets(){
  const f=document.getElementById("tk-form");
  if(f&&!f._b){f._b=1;tkBindForm();f.addEventListener("submit",async e=>{e.preventDefault();const err=m=>{TK.err=m;const x=document.getElementById("tk-err");if(x)x.textContent=m;};
    const msg=((f.querySelector("#f-message")||{}).value||"").trim();const k=TK.kind;const d={message:msg};
    if(k==="erreur"){d.orgId=f.querySelector("#tk-org").value;d.seasonId=f.querySelector("#tk-season").value;if(!d.orgId)return err("Choisis l'ORG concernée.");if(!msg)return err("Explique ce qui est faux.");}
    if(k==="fusion"){d.players=TK.players.slice();if(d.players.length<2)return err("Ajoute au moins 2 fiches.");}
    if(k==="separation"){if(!TK.split)return err("Choisis la fiche concernée.");d.playerId=TK.split;d.seasons=[...f.querySelectorAll('input[name=sp]:checked')].map(x=>x.value);d.other=((f.querySelector("#f-other")||{}).value||"").trim();if(!d.seasons.length&&!msg)return err("Coche les ORGs de l'autre personne ou explique la situation.");}
    if(k==="host"){d.orgId=f.querySelector("#tk-horg").value;if(!d.orgId)return err("Choisis ton ORG.");}
    if(k==="autre"&&!msg)return err("Décris ta demande.");
    const btn=f.querySelector("button[type=submit]");btn.disabled=true;btn.textContent="Envoi…";
    const {error}=await sb.from("tickets").insert({kind:k,data:d,status:"open"});
    if(error){btn.disabled=false;btn.textContent="Envoyer";return err(k==="host"&&/check constraint|tickets_kind/i.test(error.message)?"Les demandes de host ne sont pas encore activées : l'admin doit lancer update-14-hosts.sql dans Supabase.":/relation|does not exist|schema cache/i.test(error.message)?"Les tickets ne sont pas encore activés : l'admin doit lancer update-6-tickets.sql dans Supabase.":errMsg(sbErr(error)));}
    TK={kind:"",list:null,err:"",filter:TK.filter,players:[],split:"",org:""};toast("Demande envoyée");render();tkCount();});}
  const fl=document.getElementById("tk-filter");if(fl&&!fl._b){fl._b=1;fl.addEventListener("change",()=>{TK.filter=fl.value;loadTickets();});}
}
async function loadTickets(){const box=document.getElementById("tk-list");if(!box)return;
  if(S.isAdmin&&!ADM_PROFS.length){const {data}=await sb.from("profiles").select("*");ADM_PROFS=data||[];}
  let q=sb.from("tickets").select("*").order("created_at",{ascending:false}).limit(200);if(!S.isAdmin)q=q.eq("user_id",S.me);else if(TK.filter==="open")q=q.eq("status","open");
  const {data,error}=await q;
  if(error){box.innerHTML=`<p class="muted">${/relation|does not exist|schema cache/i.test(error.message)?"Les tickets ne sont pas encore activés : lance <b>update-6-tickets.sql</b> dans Supabase.":esc(error.message)}</p>`;return;}
  if(!data.length){box.innerHTML=`<p class="muted">${S.isAdmin&&TK.filter==="open"?"Aucune demande ouverte.":"Aucune demande pour l'instant."}</p>`;return;}
  box.innerHTML=data.map(tkCard).join("");tkThreads(box);
  box.querySelectorAll("[data-tkact]").forEach(b=>b.addEventListener("click",()=>tkAction(b.dataset.tkact,Number(b.dataset.id),data.find(x=>x.id===Number(b.dataset.id)))));
}
function tkCard(t){const d=t.data||{};const st=TK_ST[t.status]||TK_ST.open;const pl=id=>{const p=player(id);return p?`<a href="#joueur-${esc(id)}">${esc(p.pseudo)}</a>`:`<span class="muted">fiche supprimée</span>`;};
  let det="";
  if(t.kind==="erreur"){const o=org(d.orgId),se=season(d.seasonId);det=`<p>${se?`<a href="#saison-${esc(se.id)}">${esc(fullSeasonName(se))}</a>`:o?`<a href="#org-${esc(o.id)}">${esc(o.name)}</a>`:"ORG supprimée"}</p>`;}
  if(t.kind==="infos"){const o=org(d.orgId);const im=d.images||{};det=`<p><b>${o?`<a href="#org-${esc(o.id)}">${esc(o.name)}</a>`:esc(d.orgName||"?")+(d.orgId?"":` <span class="tag">nouvelle ORG</span>`)}</b>, saison ${esc(d.number||"?")}${d.title?`, ${esc(d.title)}`:""}${d.start||d.end?`, ${d.start?fmtDate(d.start):"?"} → ${d.end?fmtDate(d.end):"?"}`:""}</p>${CT_KINDS.filter(([k])=>(im[k]||[]).length).map(([k,l])=>`<div class="ct-shots"><span class="msg-lbl" style="margin:6px 0 4px">${l}</span><div>${im[k].map(u=>`<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="${esc(l)}" loading="lazy"></a>`).join("")}</div></div>`).join("")}`;}
  if(t.kind==="host"){const o=org(d.orgId);det=`<p>ORG : ${o?`<a href="#org-${esc(o.id)}">${esc(o.name)}</a>`:"ORG supprimée"}</p>`;}
  if(t.kind==="fusion")det=`<p>Fiches : ${(d.players||[]).map(pl).join(" + ")}</p>`;
  if(t.kind==="separation")det=`<p>Fiche : ${pl(d.playerId)}${d.other?`, autre personne : <b>${esc(d.other)}</b>`:""}</p>${(d.seasons||[]).length?`<p class="muted">ORGs de l'autre personne : ${(d.seasons||[]).map(id=>{const se=season(id);return se?`<a href="#saison-${esc(id)}">${esc(fullSeasonName(se))}</a>`:"?";}).join(", ")}</p>`:""}`;
  const author=S.isAdmin?(()=>{const lp=linkedPlayer(t.user_id);const p=ADM_PROFS.find(x=>x.id===t.user_id);return `, par ${lp?`<a href="#joueur-${esc(lp.id)}">${esc(lp.pseudo)}</a>`:esc((p&&p.discord_name)||"compte inconnu")}`;})():"";
  const when=new Date(t.created_at).toLocaleString("fr-FR",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});
  let acts="";
  if(S.isAdmin){if(t.kind==="fusion"&&(d.players||[]).length&&player(d.players[0]))acts+=`<button class="btn sm" data-tkact="merge" data-id="${t.id}">Fusionner…</button>`;
    if(t.kind==="host"&&t.status==="open"&&org(d.orgId))acts+=`<button class="btn sm" data-tkact="grant" data-id="${t.id}">Donner les droits</button>`;
    if(t.kind==="separation"&&player(d.playerId))acts+=`<button class="btn sm" data-tkact="split" data-id="${t.id}">Séparer…</button>`;
    if(t.status==="open")acts+=`<button class="btn sm primary" data-tkact="done" data-id="${t.id}">Résolu</button><button class="btn sm ghost" data-tkact="refused" data-id="${t.id}">Refuser</button>`;else acts+=`<button class="btn sm ghost" data-tkact="open" data-id="${t.id}">Rouvrir</button>`;
    acts+=`<button class="btn sm danger" data-tkact="del" data-id="${t.id}">Supprimer</button>`;}
  else if(t.status==="open")acts=`<button class="btn sm ghost" data-tkact="del" data-id="${t.id}">Annuler</button>`;
  return `<article class="tk-card"><header><span class="tk-st ${st[1]}">${st[0]}</span><b>${esc(TK_KINDS[t.kind]?TK_KINDS[t.kind][0]:t.kind)}</b><span class="muted">${esc(when)}${author}</span></header>${det}${d.message?`<p class="tk-msg">${esc(d.message)}</p>`:""}${acts?`<div class="actions">${acts}</div>`:""}<div class="tk-thread" data-tid="${t.id}" data-note="${esc(t.admin_note||"")}" data-owner="${esc(t.user_id)}"></div></article>`;}

const TM={profs:{},rt:null,poll:null};
function tmName(uid){const lp=linkedPlayer(uid);const p=TM.profs[uid]||ADM_PROFS.find(x=>x.id===uid)||(uid===S.me?S.profile:null);return {name:lp?lp.pseudo:(p&&p.discord_name)||"Joueur",admin:!!(p&&p.role==="admin"),pl:lp,av:p&&p.avatar_url};}
function tmMsg(m){const a=tmName(m.user_id);const mine=m.user_id===S.me;
  const av=a.pl&&avatarOf(a.pl)?ava(a.pl,"xs"):a.av?`<img class="avatar xs" src="${esc(a.av)}" alt="">`:`<span class="avatar xs">${esc(initials(a.name))}</span>`;
  const when=new Date(m.created_at).toLocaleString("fr-FR",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});
  return `<div class="tm${mine?" me":""}${a.admin?" adm":""}" data-mid="${esc(m.id)}">${av}<div class="tm-b"><div class="tm-h"><b>${a.pl?`<a href="#joueur-${esc(a.pl.id)}">${esc(a.name)}</a>`:esc(a.name)}</b>${a.admin?`<span class="tm-role">admin</span>`:""}<span class="tm-t">${esc(when)}</span></div><p>${richText(m.body)}</p></div></div>`;}
async function tkThreads(box){if(!box)return;if(S.me&&!S.isAdmin){try{localStorage.setItem("oc-tk-seen-"+S.me,new Date().toISOString());}catch(e){}if(S.tkOpen){S.tkOpen=0;updateRole();}}const els=[...box.querySelectorAll(".tk-thread[data-tid]")];if(!els.length)return;
  const ids=els.map(e=>Number(e.dataset.tid));
  const {data,error}=await sb.from("ticket_messages").select("*").in("ticket_id",ids).order("created_at",{ascending:true});
  const missing=!!error;const msgs=data||[];
  const uids=[...new Set(msgs.map(m=>m.user_id))].filter(u=>!TM.profs[u]);
  if(uids.length){const {data:pr}=await sb.from("profiles").select("id,discord_name,avatar_url,role").in("id",uids);(pr||[]).forEach(p=>TM.profs[p.id]=p);}
  els.forEach(el=>{const tid=Number(el.dataset.tid);const list=msgs.filter(m=>m.ticket_id===tid);
    const legacy=el.dataset.note?`<div class="tm adm"><span class="avatar xs">AD</span><div class="tm-b"><div class="tm-h"><b>Admin</b><span class="tm-role">admin</span></div><p>${esc(el.dataset.note)}</p></div></div>`:"";
    const can=S.me&&(S.isAdmin||el.dataset.owner===S.me);
    el.innerHTML=`<div class="tm-list">${legacy}${list.map(tmMsg).join("")}</div>`+(missing?(S.isAdmin?`<p class="hint">Pour discuter dans les tickets, lance <b>update-13-discussion-tickets.sql</b> dans Supabase.</p>`:""):can?`<form class="tm-form"><label class="sr" for="tm-${tid}">Message</label><textarea id="tm-${tid}" rows="1" maxlength="2000" placeholder="${S.isAdmin&&el.dataset.owner!==S.me?"Répondre au joueur…":"Écrire à l'équipe…"}"></textarea><button type="submit" class="btn sm primary">Envoyer</button></form>`:"");
    if(!list.length&&!legacy)el.querySelector(".tm-list").remove();
    const f=el.querySelector(".tm-form");if(!f)return;const ta=f.querySelector("textarea");
    ta.addEventListener("input",()=>{ta.style.height="auto";ta.style.height=Math.min(ta.scrollHeight,160)+"px";});
    ta.addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();f.requestSubmit();}});
    f.addEventListener("submit",async e=>{e.preventDefault();const body=ta.value.trim();if(!body)return;ta.disabled=true;
      const {data:m,error}=await sb.from("ticket_messages").insert({ticket_id:tid,body}).select().maybeSingle();ta.disabled=false;
      if(error){toast(errMsg(sbErr(error)),true);return;}ta.value="";ta.style.height="auto";ta.focus();
      if(m)tmAppend(m);sb.from("tickets").update({updated_at:new Date().toISOString()}).eq("id",tid).then(()=>{},()=>{});});});
  tmLive();}
function tmAppend(m){const el=document.querySelector(`.tk-thread[data-tid="${m.ticket_id}"]`);if(!el||el.querySelector(`[data-mid="${m.id}"]`))return;
  let list=el.querySelector(".tm-list");if(!list){list=document.createElement("div");list.className="tm-list";el.prepend(list);}
  list.insertAdjacentHTML("beforeend",tmMsg(m));}
function tmLive(){if(!TM.rt){try{TM.rt=sb.channel("oc-tickets-msg");if(TM.rt.on)TM.rt.on("postgres_changes",{event:"INSERT",schema:"public",table:"ticket_messages"},async p=>{const m=p.new;if(!m)return;
      if(!TM.profs[m.user_id]){const {data}=await sb.from("profiles").select("id,discord_name,avatar_url,role").eq("id",m.user_id).maybeSingle();if(data)TM.profs[data.id]=data;}
      tmAppend(m);if(m.user_id!==S.me&&!document.querySelector(`.tk-thread[data-tid="${m.ticket_id}"]`))toast("Nouveau message sur une de tes demandes");});
    TM.rt.subscribe();}catch(e){}}
  clearInterval(TM.poll);TM.poll=setInterval(async()=>{const els=[...document.querySelectorAll(".tk-thread[data-tid]")];if(!els.length){clearInterval(TM.poll);return;}
    const ids=els.map(e=>Number(e.dataset.tid));const {data}=await sb.from("ticket_messages").select("*").in("ticket_id",ids).order("created_at",{ascending:true});
    const uids=[...new Set((data||[]).map(m=>m.user_id))].filter(u=>!TM.profs[u]);if(uids.length){const {data:pr}=await sb.from("profiles").select("id,discord_name,avatar_url,role").in("id",uids);(pr||[]).forEach(p=>TM.profs[p.id]=p);}
    (data||[]).forEach(tmAppend);},15000);}
async function tkAction(a,id,t){const d=(t&&t.data)||{};
  if(a==="merge"){mergeForm(player(d.players[0]));return;}
  if(a==="split"){splitForm(player(d.playerId));return;}
  if(a==="grant"){const o=org(d.orgId);if(!o)return;const u=ADM_PROFS.find(x=>x.id===t.user_id);const nm=(linkedPlayer(t.user_id)||{}).pseudo||(u&&u.discord_name)||"ce compte";
    confirmModal("Donner les droits",`${nm} pourra publier les annonces de ${o.name}, modifier sa page et gérer ses saisons et candidatures.`,"Donner les droits",async()=>{
      if(!u||u.role==="player"){const {error}=await sb.from("profiles").update({role:"host"}).eq("id",t.user_id);if(error)throw sbErr(error);}
      const {error:e2}=await sb.from("org_hosts").insert({org_id:o.id,user_id:t.user_id});if(e2&&e2.code!=="23505")throw sbErr(e2);
      await sb.from("tickets").update({status:"done",updated_at:new Date().toISOString()}).eq("id",id);
      await sb.from("ticket_messages").insert({ticket_id:id,body:`C'est validé : tu es maintenant host de ${o.name} sur le site. Recharge la page, tu verras les boutons « + Annonce » et « Modifier » sur la page de l'ORG.`});
      ADM_PROFS=[];toast("Droits donnés pour "+o.name);loadTickets();tkCount();});return;}
  if(a==="note"){openModal({title:"Réponse au ticket",body:field("Message visible par l'auteur du ticket",area("note",t.admin_note||"",'rows="4" maxlength="1000"')),onSave:async f=>{const {error}=await sb.from("tickets").update({admin_note:vals(f).note||"",updated_at:new Date().toISOString()}).eq("id",id);if(error)throw sbErr(error);toast("Réponse enregistrée");loadTickets();}});return;}
  if(a==="del"){confirmModal(S.isAdmin?"Supprimer la demande":"Annuler la demande","Cette demande sera supprimée définitivement.",S.isAdmin?"Supprimer":"Annuler la demande",async()=>{const {error}=await sb.from("tickets").delete().eq("id",id);if(error)throw sbErr(error);toast("Demande supprimée");loadTickets();tkCount();});return;}
  const {error}=await sb.from("tickets").update({status:a,updated_at:new Date().toISOString()}).eq("id",id);if(error){toast(errMsg(sbErr(error)),true);return;}
  toast(a==="done"?"Demande résolue":a==="refused"?"Demande refusée":"Demande rouverte");loadTickets();tkCount();}
async function tkCount(){if(!sb){S.tkOpen=0;return;}
  if(!S.isAdmin){if(!S.me){S.tkOpen=0;return;}let seen="1970-01-01";try{seen=localStorage.getItem("oc-tk-seen-"+S.me)||seen;}catch(e){}
    const {count,error}=await sb.from("ticket_messages").select("id",{count:"exact",head:true}).neq("user_id",S.me).gt("created_at",seen);S.tkOpen=error?0:(count||0);updateRole();return;}const {count,error}=await sb.from("tickets").select("id",{count:"exact",head:true}).eq("status","open");S.tkOpen=error?0:(count||0);updateRole();}
function playerActions(p){
  const mine=S.me&&p.ownerUid===S.me;const pend=S.myClaims.some(c=>c.player_id===p.id&&c.status==="pending");
  const b=[];
  if(p.ownerUid&&S.me&&p.ownerUid!==S.me)b.push(friendButtons(p.ownerUid));
  if(S.isHost||mine)b.push(`<button class="btn${mine?" primary":""}" data-act="edit-player" data-id="${esc(p.id)}">${mine?"Modifier mon profil":"Modifier"}</button>`);
  if(S.me&&!p.ownerUid&&!myPlayer())b.push(pend?`<span class="btn ghost" aria-disabled="true">Demande envoyée</span>`:`<button class="btn primary" data-act="claim" data-id="${esc(p.id)}">C'est moi</button>`);
  if(!S.me&&!p.ownerUid)b.push(`<button class="btn ghost" data-act="login">C'est moi ? Connecte-toi</button>`);
  if(mine)b.push(`<button class="btn ghost" data-act="unclaim" data-id="${esc(p.id)}">Ce n'est pas moi</button>`);
  if(mine)b.push(p.hidden?`<button class="btn primary" data-act="unhide-me" data-id="${esc(p.id)}">Réafficher ma fiche</button>`:`<button class="btn ghost" data-act="hide-me" data-id="${esc(p.id)}">Me retirer du wiki</button>`);
  if(!mine&&!S.isAdmin)b.push(`<button class="btn ghost" data-act="ask-removal" data-id="${esc(p.id)}">C'est toi ? Demander le retrait</button>`);
  if(S.isAdmin)b.push(`<details class="pp-more"><summary class="btn" aria-label="Plus d'actions">⋯</summary><div class="pp-more-m"><button type="button" data-act="merge-player" data-id="${esc(p.id)}">Fusionner avec…</button><button type="button" data-act="split-player" data-id="${esc(p.id)}">Séparer…</button><button type="button" data-act="move-seasons" data-id="${esc(p.id)}">Associer des saisons à un autre joueur…</button><button type="button" class="dg" data-act="del-player" data-id="${esc(p.id)}">Supprimer la fiche</button></div></details>`);
  return b.length?`<div class="actions">${b.join("")}</div>`:"";
}
/* Retrait du wiki : le joueur masque sa fiche (profil, photo, nom remplacé par « Joueur anonyme » dans les castings) */
function hideMe(id,on){const p=player(id);if(!p||!S.me||p.ownerUid!==S.me)return;
  const go=async()=>{try{await db.doc("players/"+id).update({hidden:on});toast(on?"Ta fiche est retirée du wiki":"Ta fiche est de nouveau visible");}catch(e){toast(errMsg(e),true);}};
  if(!on)return go();
  confirmModal("Me retirer du wiki","Ta fiche ne sera plus visible : ton profil et ta photo disparaissent, et ton nom est remplacé par « Joueur anonyme » dans les castings et les classements. Les résultats des saisons restent justes. Tu pourras la réafficher quand tu veux depuis ta fiche (toi seul la vois).","Retirer ma fiche",go);}
function askRemoval(id){const p=player(id);if(!p)return;
  openModal({title:"Demander le retrait d'une fiche",body:`<p>Tu demandes le retrait de la fiche <b>${esc(p.pseudo)}</b> (profil, photo et nom). Les admins la masqueront ; les résultats des saisons resteront justes mais anonymes.</p>
    ${S.me?"":`<label class="field"><span>Ton pseudo Discord (facultatif)</span><input id="rm-dc" maxlength="60" autocomplete="off" placeholder="Pour qu'on puisse te répondre"></label>`}
    <label class="field"><span>Précision (facultatif)</span><textarea id="rm-msg" rows="3" maxlength="800" placeholder="Ex. : c'est moi, c'est un membre de ma famille, ou seulement la photo…"></textarea></label>
    ${S.me?"":`<p class="muted">Pas besoin de compte. Si tu te connectes avec Discord et que c'est ta fiche, tu peux aussi la retirer toi-même en un clic.</p>`}`,saveLabel:"Envoyer la demande",
    onSave:async()=>{const m=((document.getElementById("rm-msg")||{}).value||"").trim(),dc=((document.getElementById("rm-dc")||{}).value||"").trim();
      const text="Demande de retrait du wiki : fiche « "+p.pseudo+" » (id "+p.id+")."+(dc?"\nDiscord : "+dc:"")+(m?"\n\n"+m:"");
      const {error}=await sb.from("tickets").insert({kind:"autre",status:"open",data:{message:text,playerId:p.id,removal:true,discord:dc||null,anonymous:!S.me}});
      if(error){if(S.me)throw sbErr(error);
        // la base n'accepte pas encore les demandes sans compte : on donne le texte à envoyer à la main
        setTimeout(()=>openModal({title:"Envoie ta demande sur Discord",body:`<p>Les demandes sans compte ne sont pas encore activées. Copie ce message et envoie-le à <b>Naries</b> ou <b>Layte</b> sur Discord :</p><textarea readonly rows="5" style="width:100%">${esc(text)}</textarea>`,saveLabel:"Copier",onSave:async()=>{try{await navigator.clipboard.writeText(text);toast("Message copié");}catch(e){}}}),50);return;}
      toast("Demande envoyée aux admins");}});}
async function claimPlayer(id,on){
  const p=player(id);if(!p||!S.me)return;
  try{
    if(on){
      if(myPlayer()){toast("Ton compte est déjà relié à une fiche.",true);return;}
      if(p.ownerUid){toast("Cette fiche est déjà reliée à un compte.",true);return;}
      if(S.isAdmin){await db.doc("players/"+id).update({ownerUid:S.me,updatedAt:nowIso()});toast("Fiche reliée à ton compte");}
      else{const {error}=await sb.from("claims").upsert({player_id:id,user_id:S.me,status:"pending"});if(error)throw sbErr(error);S.myClaims.push({player_id:id,status:"pending"});toast("Demande envoyée, un admin va la valider");render();}
    }else{await db.doc("players/"+id).update({ownerUid:"",updatedAt:nowIso()});toast("Fiche déliée");}
  }catch(e){toast(errMsg(e),true);}
}
async function dataUrlToBlob(u){const r=await fetch(u);return await r.blob();}
function normName(x){return String(x||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");}
async function impWrite(se,upd,failed,log){for(let k=0;k<4;k++){try{await db.doc("seasons/"+se.id).update(upd);return true;}catch(e){console.warn(e);if(k===3){failed.push(fullSeasonName(se)+" ("+errMsg(e)+")");log("Erreur sur "+fullSeasonName(se)+" : "+errMsg(e));return false;}await new Promise(r=>setTimeout(r,1500*(k+1)));}}}
async function importRankings(j,log){
  const idx=new Map();S.players.forEach(p=>{[p.pseudo,...aliasesOf(p)].forEach(n=>{const k=normName(n);if(k&&!idx.has(k))idx.set(k,p.id);});});
  const created=[],missing=[],newRows=[],linked=new Set(),setDone=[],failed=[],unknownVotes=[];let done=0;const t=nowIso();
  let orgAlias=null;
  if(Array.isArray(j.orgs))for(const o2 of j.orgs){if(o2&&o2.data&&!o2.set&&!String(o2.data.name||"").trim()){missing.push("ORG sans nom ignorée ("+o2.id+") : indique le nom de l'ORG dans le fichier");continue;}if(o2&&o2.id&&o2.set&&typeof o2.set==="object"&&org(o2.id)){await db.doc("orgs/"+o2.id).update(Object.assign({},o2.set,{updatedAt:t}));log("ORG mise à jour : "+org(o2.id).name);continue;}if(!o2||!o2.id||org(o2.id))continue;const same=S.orgs.find(o=>normName(o.name)===normName((o2.data||{}).name));
    if(same){(j.seasons||[]).forEach(it=>{if(it.create&&it.create.orgId===o2.id)it.create.orgId=same.id;});log("ORG existante utilisée : "+same.name);continue;}
    await db.doc("orgs/"+o2.id).set(Object.assign({createdAt:t,updatedAt:t},o2.data||{}));S.orgs=S.orgs.concat([Object.assign({id:o2.id},o2.data||{})]);log("ORG créée : "+((o2.data||{}).name||o2.id));}
  if(j.org&&j.org.id&&!org(j.org.id)){const same=S.orgs.find(o=>normName(o.name)===normName((j.org.data||{}).name));if(same){orgAlias=same.id;log("ORG existante utilisée : "+same.name);}}
  if(j.org&&j.org.id&&!orgAlias&&!org(j.org.id)){await db.doc("orgs/"+j.org.id).set(Object.assign({createdAt:t,updatedAt:t},j.org.data||{}));log("ORG créée : "+((j.org.data||{}).name||j.org.id));}
  const fresh={};
  j.seasons=(j.seasons||[]).filter(it=>{if(it&&it.match&&!String(it.match.org||"").trim()){missing.push("saison "+(it.match.number||"?")+" sans nom d'ORG ignorée");return false;}return true;});
  for(const it of j.seasons||[]){if(!season(it.id)&&it.match&&it.match.org!=null){const o=S.orgs.find(x=>normName(x.name)===normName(it.match.org)||x.id===it.match.org);const ex=o&&S.seasons.find(x=>x.orgId===o.id&&Number(x.number)===Number(it.match.number));if(ex)it.id=ex.id;else if(!it.create)missing.push(it.match.org+" saison "+it.match.number);}}
  for(const it of j.seasons||[]){if(orgAlias&&it.create){it.create.orgId=orgAlias;const ex=S.seasons.find(x=>x.orgId===orgAlias&&Number(x.number)===Number(it.create.number));if(ex){it.id=ex.id;continue;}}
    if(!season(it.id)&&it.create&&!S.orgs.some(o=>o.id===it.create.orgId)){missing.push((it.match&&it.match.org||"ORG sans nom")+" saison "+(it.create.number||"?")+" (ORG introuvable, saison non créée)");continue;}
    if(!season(it.id)&&it.create){const d=Object.assign({cast:[],rounds:[],awards:[],teams:[],createdAt:t,updatedAt:t},it.create);await db.doc("seasons/"+it.id).set(d);fresh[it.id]=Object.assign({id:it.id},d);}}
  const getSe=id=>season(id)||fresh[id];
  const newIds=new Set();
  const preIdx=new Map();
  const resolve=c=>{if(c.playerId&&player(c.playerId))return c.playerId;if(!String(c.pseudo||"").trim())return null;
    if(c.precision){const pk=normName(c.pseudo)+"|"+norm(c.precision);if(preIdx.has(pk))return preIdx.get(pk);const ex=S.players.find(p=>normName(p.pseudo)===normName(c.pseudo)&&norm(p.precision||"")===norm(c.precision));if(ex){preIdx.set(pk,ex.id);linked.add(c.pseudo+" ("+c.precision+")");return ex.id;}
      const pid=uid("p");preIdx.set(pk,pid);newIds.add(pid);created.push(c.pseudo+" ("+c.precision+")");newRows.push({id:pid,data:{pseudo:c.pseudo,precision:c.precision,bio:"",discord:"",avatar:"",createdAt:t,updatedAt:t},updated_at:t});return pid;}
    if(!normName(c.pseudo)){const k="~"+String(c.pseudo).trim().toLowerCase();const ex=S.players.find(p=>String(p.pseudo).trim().toLowerCase()===k.slice(1));if(ex)return ex.id;if(idx.has(k))return idx.get(k);const pid=uid("p");idx.set(k,pid);newIds.add(pid);created.push(c.pseudo);newRows.push({id:pid,data:{pseudo:c.pseudo,bio:"",discord:"",avatar:"",createdAt:t,updatedAt:t},updated_at:t});return pid;}
    for(const n of [c.pseudo,...(c.also||[])]){const k=normName(n);if(idx.has(k)){const id=idx.get(k);if(!newIds.has(id))linked.add(c.pseudo+(player(id)&&normName(player(id).pseudo)!==normName(c.pseudo)?" → "+player(id).pseudo:""));return id;}}const pid=uid("p");idx.set(normName(c.pseudo),pid);newIds.add(pid);created.push(c.pseudo);newRows.push({id:pid,data:{pseudo:c.pseudo,bio:"",discord:"",avatar:"",createdAt:t,updatedAt:t},updated_at:t});return pid;};
  const plan=(j.seasons||[]).map(it=>{const se=getSe(it.id);if(!se)return {it,se,ids:[],aw:[]};
    const ids=(it.cast||[]).map(resolve);
    const castIdx=new Map();(it.cast?ids:(se.cast||[]).map(c=>c.playerId)).forEach(pid=>{const p=player(pid);const c=(it.cast||[])[ids.indexOf(pid)];[p&&p.pseudo,...(p?aliasesOf(p):[]),c&&c.pseudo,...((c&&c.also)||[])].forEach(n=>{const k=normName(n);if(k&&!castIdx.has(k))castIdx.set(k,pid);});});
    const aw=(it.awards||[]).map(a=>{let pid=null;for(const n of [a.pseudo,...(a.also||[])]){const k=normName(n);if(castIdx.has(k)){pid=castIdx.get(k);break;}}if(!pid)pid=resolve({pseudo:a.pseudo,also:a.also||[]});return {name:a.name,playerId:pid};});
    return {it,se,ids,aw};});
  const addAlias={};plan.forEach(({it,se,ids})=>{if(!se)return;(it.cast||[]).forEach((c,k)=>{const p=player(ids[k]);if(!p)return;const known=[p.pseudo,...aliasesOf(p)].map(norm);[c.pseudo,...(c.also||[])].forEach(n=>{if(n&&!known.includes(norm(n))){(addAlias[p.id]=addAlias[p.id]||new Set()).add(n);known.push(norm(n));}});});});
  for(const [pid,set] of Object.entries(addAlias)){const p=player(pid);await db.doc("players/"+pid).update({aliases:[...aliasesOf(p),...set],updatedAt:t});}
  for(let i=0;i<newRows.length;i+=200){const {error}=await sb.from("players").insert(newRows.slice(i,i+200));if(error)throw sbErr(error);log("Nouveaux joueurs : "+Math.min(i+200,newRows.length)+" / "+newRows.length);}
  for(const {it,se,ids,aw} of plan){
    if(!se){missing.push(it.id);continue;}
    if(Array.isArray(it.cast)&&!it.cast.length&&(se.cast||[]).length){missing.push(it.id+" (casting vide ignoré)");continue;}
    const setF={};if(it.set&&typeof it.set==="object")["start","end","signupStart","signupEnd","period","title","status","description","customName","external","logo"].forEach(k=>{if(it.set[k]!=null)setF[k]=String(it.set[k]);});
    if(Object.keys(setF).length)setDone.push(fullSeasonName(se)+" ("+Object.entries(setF).map(([k,v])=>k+" = "+(k==="logo"?(v?"(image)":"(vide)"):v.length>60?v.slice(0,57)+"…":v)).join(", ")+")");
    if(!it.cast){const upd=Object.assign({updatedAt:t},setF);if(it.awards)upd.awards=aw;if(Array.isArray(it.teams))upd.teams=it.teams;
      if(Array.isArray(it.rounds)){const nm=impNameIdx((se.cast||[]).map(c=>c.playerId));upd.rounds=impRounds(it.rounds,n=>nm.get(normName(n)),fullSeasonName(se),unknownVotes);}if(!await impWrite(se,upd,failed,log))continue;done++;log("Saisons mises à jour : "+done+" / "+(j.seasons||[]).length);continue;}
    const old={};(se.cast||[]).forEach(c=>old[c.playerId]=c);
    const cast=[];
    for(let k=0;k<(it.cast||[]).length;k++){const c=it.cast[k];const pid=ids[k];if(!pid)continue;
      if(cast.some(x=>x.playerId===pid))continue;
      const o=old[pid]||{};
      const tm={};["team","team2","team3"].forEach(f=>tm[f]=o[f]||c[f]||"");
      cast.push(Object.assign({team:"",team2:"",team3:""},o,tm,{playerId:pid,place:c.place==null?null:Number(c.place),note:c.note!=null?c.note:(o.note||"")}));
    }
    const upd=Object.assign({cast,updatedAt:t},setF);if(it.awards)upd.awards=aw;if(Array.isArray(it.teams))upd.teams=it.teams;
    if(Array.isArray(it.rounds)){const byName={};(it.cast||[]).forEach((c,k)=>{byName[c.pseudo]=ids[k];});const nm=impNameIdx(cast.map(c=>c.playerId));
      upd.rounds=impRounds(it.rounds,n=>byName[n]||nm.get(normName(n)),fullSeasonName(se),unknownVotes);}
    if(!await impWrite(se,upd,failed,log))continue;done++;
    log("Saisons mises à jour : "+done+" / "+(j.seasons||[]).length);
  }
  Object.values(makeDb._reload||{}).forEach(f=>f());
  if(unknownVotes.length)log("ATTENTION, votants introuvables dans le casting (leurs votes n'ont pas été importés) : "+unknownVotes.join(" ; "));
  return {done,created,missing,linked:[...linked],setDone,failed,unknownVotes};
}
// Index pseudo/alias -> joueur, limité au casting d'une saison
function impNameIdx(pids){const m=new Map();pids.forEach(pid=>{const p=player(pid);if(!p)return;[p.pseudo,...aliasesOf(p)].forEach(n=>{const k=normName(n);if(k&&!m.has(k))m.set(k,pid);});});return m;}
function impRounds(rounds,find,label,unknown){const miss=new Set();
  const out=rounds.map(r=>{const v={};Object.entries(r.votes||{}).forEach(([n,x])=>{if(x==null||String(x).trim()==="")return;const pid=player(n)?n:find(n);if(pid)v[pid]=String(x);else miss.add(n);});return Object.assign({phase:1,label:"",eliminated:"",recap:"",winner:"",challenge:""},r,{votes:v});});
  if(miss.size)unknown.push(label+" : "+[...miss].join(", "));return out;}
async function exportAll(){
  const out={type:"org-central-sauvegarde",date:new Date().toISOString()};
  for(const c of ["orgs","seasons","players","news"]){out[c]={};(await fetchAll(c)).forEach(r=>{out[c][r.id]=r.data;});}
  await loadInvites();if(S.invites)Object.entries(S.invites).forEach(([id,u])=>{if(out.orgs[id])out.orgs[id].discord=u;});
  const b=new Blob([JSON.stringify(out)],{type:"application/json"});const a=document.createElement("a");a.href=URL.createObjectURL(b);
  a.download="org-central-sauvegarde-"+new Date().toISOString().slice(0,16).replace(/[:T]/g,"-")+".json";document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},2000);
}
async function importExport(file,log){
  const j=JSON.parse(await file.text());
  log("Sauvegarde automatique avant import…");try{await exportAll();}catch(e){throw new Error("Sauvegarde impossible, import annulé : "+errMsg(e));}
  if(j&&j.type==="org-central-classements"){const r=await importRankings(j,log);log(`Classements importés : ${r.done} saison(s).`+(r.failed&&r.failed.length?` ÉCHEC pour ${r.failed.length} saison(s) : ${r.failed.join(", ")}. Réimporte le même fichier pour les compléter.`:"")+(r.setDone&&r.setDone.length?` Dates/infos mises à jour : ${r.setDone.join(" ; ")}.`:"")+(r.created.length?` Nouveaux joueurs (${r.created.length}) : ${r.created.join(", ")}.`:" Aucun nouveau joueur.")+(r.missing.length?` Ignoré : ${r.missing.join(" ; ")}.`:"")+(r.unknownVotes&&r.unknownVotes.length?` ATTENTION, votants introuvables dans le casting (votes non importés) : ${r.unknownVotes.join(" ; ")}.`:"")+(r.linked&&r.linked.length?` Reliés à des fiches existantes (${r.linked.length}) : ${r.linked.join(", ")}. Si l'un d'eux n'est pas la même personne, utilise « Séparer… » sur sa fiche.`:""));return -1;}
  if(!j||!j.orgs||!j.seasons||!j.players)throw new Error("Ce fichier n'est pas un export ORG-Central.");
  const up=async v=>{if(typeof v!=="string"||!v.startsWith("data:image/"))return v||"";const b=await dataUrlToBlob(v);const ext=(b.type.split("/")[1]||"png").replace("jpeg","jpg");const path="import/"+uid("i")+"."+ext;
    const {error}=await sb.storage.from("images").upload(path,b,{contentType:b.type});if(error)throw sbErr(error);return sb.storage.from("images").getPublicUrl(path).data.publicUrl;};
  let imgs=0;
  for(const [k,f] of [["orgs","logo"],["seasons","logo"],["players","avatar"]]){
    for(const id of Object.keys(j[k])){const d=j[k][id];if(typeof d[f]==="string"&&d[f].startsWith("data:")){d[f]=await up(d[f]);imgs++;log("Images envoyées : "+imgs);}}
  }
  const now=new Date().toISOString();
  for(const c of ["orgs","players","seasons","news"]){
    const rows=Object.entries(j[c]||{}).map(([id,data])=>({id,data,updated_at:now}));
    for(let i=0;i<rows.length;i+=200){const {error}=await sb.from(c).upsert(rows.slice(i,i+200));if(error)throw sbErr(error);log(c+" : "+Math.min(i+200,rows.length)+" / "+rows.length);}
  }
  Object.values(makeDb._reload||{}).forEach(f=>f());
  return imgs;
}
function pageAccounts(){
  if(!S.isAdmin)return `<div class="empty"><h2>Réservé à l'admin</h2></div>`;
  setTimeout(loadAdmin,0);
  return `<div class="crumbs"><a href="#admin">Administration</a><span>/</span><span>Comptes inscrits</span></div>
  <section class="block"><div class="block-head"><h1>Comptes inscrits</h1></div>  <p class="hint">Un <b>host</b> peut créer des joueurs et modifier uniquement les ORGs cochées. Un <b>admin</b> peut tout faire.</p><div id="adm-users"><p class="muted">Chargement…</p></div></section>`;}
function tcgOptOutBlock(){
  setTimeout(async()=>{const el=document.getElementById("adm-tcgout");if(!el)return;
    const {data,error}=await sb.from("tickets").select("*").eq("data->>tcgOptOut","true").order("created_at",{ascending:false});
    if(error){el.innerHTML=`<p class="muted">Chargement impossible : ${esc(errMsg(error))}</p>`;return;}
    const seen=new Set(),l=(data||[]).filter(t=>{const k=(t.data||{}).playerId;if(seen.has(k))return false;seen.add(k);return true;});
    const h=document.getElementById("adm-tcgout-n");if(h)h.textContent="("+l.length+")";
    const d=x=>{const t=new Date(x);return isNaN(t)?"":t.toLocaleDateString("fr-FR",{day:"numeric",month:"short",year:"numeric"});};
    el.innerHTML=l.length?`<div class="table-wrap"><table><thead><tr><th>Fiche</th><th>Discord indiqué</th><th>Demande du</th></tr></thead><tbody>${l.map(t=>{const x=t.data||{};const p=(S.allPlayers||S.players).find(q=>q.id===x.playerId);return `<tr><td>${p?`<a href="#joueur-${esc(p.id)}">${esc(p.pseudo||"Sans pseudo")}</a>`:esc(x.playerId||"?")}</td><td>${esc(x.discord||"—")}${x.anonymous?` <span class="muted">(sans compte)</span>`:""}</td><td>${esc(d(t.created_at))}</td></tr>`;}).join("")}</tbody></table></div>`:`<p class="muted">Aucune demande pour le moment.</p>`;},0);
  return `<section class="block"><div class="block-head"><h2>Refus d'apparaître dans le TCG <span class="muted" id="adm-tcgout-n"></span></h2></div><p class="hint">Joueurs qui ont demandé, depuis la page du TCG, à ne pas y apparaître s'il rouvre. Le pseudo Discord sert à vérifier que la demande vient bien du joueur.</p><div id="adm-tcgout"><p class="muted">Chargement…</p></div></section>`;}
function pageAdmin(){
  if(!S.isAdmin)return `<div class="empty"><h2>Réservé à l'admin</h2><p class="muted">Connecte-toi avec le compte admin.</p></div>`;
  setTimeout(loadAdmin,0);
  return `<section class="block"><div class="block-head"><h1>Administration</h1><span class="actions"><a class="btn" href="#comptes">Comptes inscrits</a><a class="btn primary" href="#qualite">Qualité des données</a></span></div>
  <section class="block"><div class="block-head"><h2>Affichage du site</h2></div><p class="hint">${S.adminView?"Mode admin activé : tu vois aussi Survisland, les fiches retirées et les photos masquées.":"Tu vois le site comme les visiteurs : Survisland, les fiches retirées et les photos masquées n'apparaissent pas."} Le réglage ne vaut que pour cet onglet.</p><p><button class="btn${S.adminView?"":" primary"}" data-act="admin-view">${S.adminView?"Revenir à la vue normale":"Voir le site en mode admin"}</button></p></section>
  <section class="block"><div class="block-head"><h2>Modifier le site</h2></div><p class="hint">Change n'importe quel texte en cliquant dessus, et règle l'apparence du site (couleurs, polices, arrondis, CSS). Les changements sont enregistrés pour tout le monde.</p><p><button class="btn primary" data-act="site-edit">Passer en mode édition</button></p></section>
  ${tcgOptOutBlock()}
  <section class="block"><div class="block-head"><h2>Demandes « C'est moi »</h2></div><div id="adm-claims"><p class="muted">Chargement…</p></div></section>

  <section class="block"><div class="block-head"><h2>Importer des données</h2></div><p class="hint">Choisis le fichier <b>org-central-export.json</b> téléchargé depuis l'ancien site. Les éléments déjà présents avec le même identifiant sont remplacés. Tu peux aussi y mettre un fichier de <b>classements</b> (JSON) : il remplit les castings et crée seulement les joueurs qui n'existent pas encore.</p><p><button class="btn" data-act="export-all">Télécharger une sauvegarde complète</button> <button class="btn" data-act="optimize-images">Alléger les images (accélère le site)</button></p><input type="file" id="f-import" accept="application/json,.json"><p id="imp-log" class="muted">${esc(S.impLog||"")}</p></section></section>`;
}
let ADM_PROFS=[];
const LOG_FIELDS={cast:"casting / classement",secretCast:"casting secret",rounds:"tableau des votes",awards:"awards",teams:"tribus",logo:"logo",title:"thème",status:"statut",start:"date de début",signupStart:"début des inscriptions",signupEnd:"fin des inscriptions",end:"date de fin",number:"numéro",customName:"nom affiché",description:"description",applications:"candidatures",signup:"lien d'inscription",slots:"places",period:"période",
  pseudo:"pseudo",avatar:"photo",bio:"bio",pronouns:"pronoms",aliases:"autres pseudos",discord:"Discord",ownerUid:"compte relié",precision:"précision",name:"nom",hosts:"hosts",format:"format",platform:"plateforme",tag:"sigle",seasonWord:"nom des saisons",numbering:"numérotation",founded:"création",
  body:"texte",date:"date",orgId:"ORG",role:"rôle",discord_name:"pseudo Discord",avatar_url:"avatar",answers:"réponses",message:"message"};
function pageJournal(){
  if(!S.isOwner)return `<div class="empty"><h2>Page privée</h2><p class="muted">Cette page est réservée au propriétaire du site.</p></div>`;
  setTimeout(async()=>{if(!ADM_PROFS.length){const {data}=await sb.from("profiles").select("*");ADM_PROFS=data||[];}
    loadLog();const lf=document.getElementById("log-f"),lr=document.getElementById("log-r");if(lf&&!lf._b){lf._b=1;lf.addEventListener("change",loadLog);lr.addEventListener("click",loadLog);}},0);
  return `<section class="block"><div class="block-head"><h1>Journal</h1><span class="actions"><select id="log-f" class="search" style="max-width:200px" aria-label="Filtrer le journal"><option value="">Tout</option><option value="seasons">Saisons</option><option value="players">Joueurs</option><option value="orgs">ORGs</option><option value="news">Annonces</option><option value="claims">Demandes « C'est moi »</option><option value="signups">Candidatures</option><option value="profiles,org_hosts">Comptes et hosts</option></select><button class="btn sm ghost" id="log-r">Actualiser</button></span></div><div id="adm-log"><p class="muted">Chargement…</p></div></section>`;
}
async function loadLog(){
  const box=document.getElementById("adm-log");if(!box)return;const f=(document.getElementById("log-f")||{}).value||"";
  const mk=cols=>{let q=sb.from("audit_log").select(cols).order("at",{ascending:false}).limit(250);if(f)q=q.in("tbl",f.split(","));return q;};
  let {data,error}=await mk("id,at,user_id,action,tbl,row_id,label,extra,changes,has_before");let noRestore=false;
  if(error&&/has_before/.test(error.message||"")){noRestore=true;({data,error}=await mk("id,at,user_id,action,tbl,row_id,label,extra,changes"));}
  if(error){box.innerHTML=`<p class="muted">Journal indisponible : lance les fichiers <b>update-4-journal.sql</b> puis <b>update-5-journal-prive.sql</b> dans Supabase. (${esc(error.message)})</p>`;return;}
  if(!data.length){box.innerHTML=`<p class="muted">Aucune modification enregistrée pour l'instant.</p>`;return;}
  const who=u=>{if(!u)return `<span class="muted">Système</span>`;const p=ADM_PROFS.find(x=>x.id===u);const pl=linkedPlayer(u);const nm=pl?pl.pseudo:(p&&p.discord_name)||"Compte inconnu";
    return `<span class="who">${pl&&avatarOf(pl)?ava(pl,"xs"):p&&p.avatar_url?`<img class="avatar xs" src="${esc(p.avatar_url)}" alt="">`:""}${pl?`<a href="#joueur-${esc(pl.id)}">${esc(nm)}</a>`:esc(nm)}</span>`;};
  const VERB={INSERT:["a créé","jr-add"],UPDATE:["a modifié","jr-upd"],DELETE:["a supprimé","jr-del"]};
  const NOUN={orgs:"l'ORG",seasons:"la saison",players:"la fiche joueur",news:"l'annonce",claims:"une demande « C'est moi »",signups:"une candidature",profiles:"le compte",org_hosts:"un accès host"};
  const target=r=>{const id=r.row_id;
    if(r.tbl==="seasons"){const se=season(id);const o=org(r.extra);return se&&r.action!=="DELETE"?`<a href="#saison-${esc(id)}">${esc(fullSeasonName(se))}</a>`:`<b>${esc((o?o.name+" ":"")+(r.label||id))}</b>`;}
    if(r.tbl==="orgs"){const o=org(id);return o&&r.action!=="DELETE"?`<a href="#org-${esc(id)}">${esc(o.name)}</a>`:`<b>${esc(r.label||id)}</b>`;}
    if(r.tbl==="players"){const pl=player(id);return pl&&r.action!=="DELETE"?`<a href="#joueur-${esc(id)}">${esc(pl.pseudo)}</a>`:`<b>${esc(r.label||id)}</b>`;}
    if(r.tbl==="news")return `<b>${esc(r.label||"")}</b>`;
    if(r.tbl==="claims"){const pl=player(r.extra);return pl?`pour <a href="#joueur-${esc(pl.id)}">${esc(pl.pseudo)}</a>${r.label?` (${esc({pending:"en attente",accepted:"acceptée",refused:"refusée"}[r.label]||r.label)})`:""}`:"";}
    if(r.tbl==="signups"){const parts=String(id).split(":");const se=season(parts[0]);return se?`pour <a href="#saison-${esc(se.id)}">${esc(fullSeasonName(se))}</a>${r.label?` (${esc({pending:"en attente",accepted:"acceptée",refused:"refusée"}[r.label]||r.label)})`:""}`:"";}
    if(r.tbl==="org_hosts"){const parts=String(id).split(":");const o=org(parts[0]);return `${o?`sur <a href="#org-${esc(o.id)}">${esc(o.name)}</a>`:""} pour ${who(parts[1])}`;}
    if(r.tbl==="profiles")return who(id);
    return esc(r.label||id||"");};
  const fmt=t=>{const d=new Date(t);const diff=(Date.now()-d)/1000;const rel=diff<60?"à l'instant":diff<3600?`il y a ${Math.floor(diff/60)} min`:diff<86400?`il y a ${Math.floor(diff/3600)} h`:d.toLocaleDateString("fr-FR",{day:"numeric",month:"short"});
    return `<span title="${esc(d.toLocaleString("fr-FR"))}">${rel}</span>`;};
  let lastDay="";
  box.innerHTML=`<div class="jr">${data.map(r=>{const d=new Date(r.at).toLocaleDateString("fr-FR",{weekday:"long",day:"numeric",month:"long"});const head=d!==lastDay?`<div class="jr-day">${esc(d)}</div>`:"";lastDay=d;
    const v=VERB[r.action]||[r.action,""];const ch=(r.changes||[]).filter(k=>!["updated_at","created_at"].includes(k));
    return head+`<div class="jr-i ${v[1]}"><span class="jr-dot"></span><div class="jr-t">${who(r.user_id)} ${v[0]} ${NOUN[r.tbl]||r.tbl} ${target(r)}${ch.length&&r.action==="UPDATE"?`<div class="jr-ch">${ch.map(k=>`<span class="tag">${esc(LOG_FIELDS[k]||k)}</span>`).join("")}</div>`:""}</div><span class="jr-at">${fmt(r.at)}${r.has_before?`<button type="button" class="jr-rs" data-act="restore" data-id="${esc(r.id)}" title="Remettre ${r.action==="DELETE"?"l'élément supprimé":"l'état d'avant cette modification"}">↺ Restaurer</button>`:""}</span></div>`;}).join("")}</div>`+(noRestore?`<p class="hint">Pour pouvoir annuler une modification, lance <b>update-10-restauration.sql</b> dans Supabase.</p>`:"");
}
function confirmDel(m){return window.confirm(m);}
async function restoreLog(logId){
  const {data,error}=await sb.from("audit_log").select("id,action,tbl,row_id,label,before,at").eq("id",Number(logId)).maybeSingle();
  if(error||!data||!data.before){toast(error?sbErr(error).message:"Rien à restaurer pour cette ligne.",true);return;}
  const noun={orgs:"l'ORG",seasons:"la saison",players:"la fiche",news:"l'annonce"}[data.tbl]||data.tbl;
  const when=new Date(data.at).toLocaleString("fr-FR");
  const msg=data.action==="DELETE"?`Recréer ${noun} « ${data.label||data.row_id} » supprimée le ${when} ?`:`Remettre ${noun} « ${data.label||data.row_id} » dans l'état où elle était juste avant la modification du ${when} ?\n\nAttention : les modifications faites depuis seront aussi annulées.`;
  if(!window.confirm(msg))return;
  try{await db.doc(data.tbl+"/"+data.row_id).set(data.before);toast("Restauré");loadLog();}catch(e){toast(errMsg(e),true);}
}
async function loadAdmin(){
  const box1=document.getElementById("adm-claims"),box2=document.getElementById("adm-users");if(!box1&&!box2)return;
  const fi=document.getElementById("f-import");if(fi&&!fi._b){fi._b=1;fi.addEventListener("change",async()=>{const f=fi.files[0];if(!f)return;const lg={set textContent(m){S.impLog=m;const e=document.getElementById("imp-log");if(e)e.textContent=m;}};fi.disabled=true;
    try{const n=await importExport(f,m=>{lg.textContent=m;});if(n>=0)lg.textContent="Import terminé ("+n+" images).";toast("Import terminé");}catch(e){lg.textContent="Erreur : "+errMsg(e);}fi.disabled=false;});}
  const [{data:claims},{data:profs},{data:hosts},bansR]=await Promise.all([sb.from("claims").select("*").eq("status","pending"),sb.from("profiles").select("*").order("created_at"),sb.from("org_hosts").select("*"),box2?sb.from("bans").select("*"):Promise.resolve({data:[]})]);
  const bans=bansR.error?null:(bansR.data||[]);
  const pn=id=>{const p=(profs||[]).find(x=>x.id===id);return p?(p.discord_name||"?"):"?";};
  ADM_PROFS=profs||[];
  if(box1)box1.innerHTML=(claims||[]).length?`<div class="table-wrap"><table><thead><tr><th>Compte Discord</th><th>Fiche demandée</th><th></th></tr></thead><tbody>${claims.map(c=>`<tr><td>${esc(pn(c.user_id))}</td><td><a href="#joueur-${esc(c.player_id)}">${esc(pName(c.player_id))}</a></td><td><span class="actions"><button class="btn sm primary" data-act="claim-ok" data-p="${esc(c.player_id)}" data-u="${esc(c.user_id)}">Valider</button><button class="btn sm ghost" data-act="claim-no" data-p="${esc(c.player_id)}" data-u="${esc(c.user_id)}">Refuser</button></span></td></tr>`).join("")}</tbody></table></div>`:`<p class="muted">Aucune demande en attente.</p>`;
  if(!box2)return;
  const orgsSorted=[...S.orgs].sort((a,b)=>String(a.name).localeCompare(String(b.name),"fr"));
  const nLinked=(profs||[]).filter(u=>linkedPlayer(u.id)).length;
  const free=S.players.filter(p=>!p.ownerUid).sort((a,b)=>String(a.pseudo).localeCompare(String(b.pseudo),"fr"));
  const linkCell=u=>{const pl=linkedPlayer(u.id);if(pl)return `<span style="display:inline-flex;align-items:center;gap:8px;white-space:nowrap"><a class="who" href="#joueur-${esc(pl.id)}">${ava(pl,"xs")}<b>${esc(pl.pseudo)}</b></a><button class="btn sm ghost" data-unlink="${esc(pl.id)}" title="Délier la fiche" style="padding:2px 8px">✕</button></span>`;
    const pend=(claims||[]).find(c=>c.user_id===u.id);const pp=pend&&player(pend.player_id);
    return `<span class="muted">Non relié</span>${pp?` <span class="tag">demande : ${esc(pp.pseudo)}</span>`:""}<span class="adm-link"><input list="adm-free" data-linkfor="${esc(u.id)}" placeholder="Relier à…" aria-label="Relier ${esc(u.discord_name||"")} à une fiche"></span>`;};
  box2.innerHTML=`<p class="muted" style="margin:0 0 10px"><b>${(profs||[]).length}</b> comptes inscrits, <b>${nLinked}</b> reliés à une fiche joueur, <b>${(profs||[]).length-nLinked}</b> non reliés</p><datalist id="adm-free">${free.map(p=>`<option value="${esc(p.pseudo)}${p.precision?` (${esc(p.precision)})`:""}"></option>`).join("")}</datalist>
  <div class="table-wrap"><table><thead><tr><th>Compte</th><th>Fiche joueur</th><th>Rôle</th><th>ORGs hostées</th><th>Accès</th></tr></thead><tbody>${[...(profs||[])].sort((a,b)=>(linkedPlayer(a.id)?1:0)-(linkedPlayer(b.id)?1:0)).map(u=>`<tr><td><span class="who">${u.avatar_url?`<img class="avatar xs" src="${esc(u.avatar_url)}" alt="">`:""}${esc(u.discord_name||"?")}</span></td><td>${linkCell(u)}</td>
    <td><select data-role="${esc(u.id)}" aria-label="Rôle de ${esc(u.discord_name||"")}" ${u.id===S.me?"disabled":""}>${["player","host","admin"].map(r=>`<option value="${r}"${u.role===r?" selected":""}>${{player:"Joueur",host:"Host",admin:"Admin"}[r]}</option>`).join("")}</select></td>
    <td>${u.role==="host"?orgsSorted.map(o=>`<label class="chk" style="display:inline-flex;margin-right:12px"><input type="checkbox" data-host="${esc(u.id)}" value="${esc(o.id)}"${(hosts||[]).some(h=>h.user_id===u.id&&h.org_id===o.id)?" checked":""}> ${esc(o.name)}</label>`).join(""):u.role==="admin"?'<span class="muted">Toutes</span>':'<span class="muted">—</span>'}</td>
    <td>${bans==null?'<span class="muted" title="Lance update-16-discord-bannissement.sql">—</span>':u.id===S.me||u.role==="admin"?'<span class="muted">—</span>':(()=>{const b=bans.find(x=>x.user_id===u.id);return b?`<span class="tag t-ref" title="${esc(b.reason||"")}">Banni</span> <button class="btn sm ghost" data-unban="${esc(u.id)}">Débannir</button>`:`<button class="btn sm ghost" data-ban="${esc(u.id)}">Bannir</button>`;})()}</td></tr>`).join("")}</tbody></table></div>`;
  box2.querySelectorAll("[data-ban]").forEach(b=>b.addEventListener("click",()=>{const u=(profs||[]).find(x=>x.id===b.dataset.ban);const nm=(linkedPlayer(u.id)||{}).pseudo||u.discord_name||"ce compte";
    openModal({title:"Bannir "+nm,saveLabel:"Bannir",danger:true,body:`<p class="hint">Il pourra toujours consulter le site, mais ne pourra plus envoyer de messages privés ni voir les liens des Discords des ORGs.</p>${field("Raison (visible seulement par les admins)",'<input id="ban-r" maxlength="200" placeholder="facultatif">')}`,
      onSave:async f=>{const {error}=await sb.from("bans").insert({user_id:u.id,reason:f.querySelector("#ban-r").value.trim()});if(error)throw sbErr(error);toast(nm+" est banni");loadAdmin();}});}));
  box2.querySelectorAll("[data-unban]").forEach(b=>b.addEventListener("click",async()=>{const {error}=await sb.from("bans").delete().eq("user_id",b.dataset.unban);if(error){toast(errMsg(sbErr(error)),true);return;}toast("Compte débanni");loadAdmin();}));
  box2.querySelectorAll("[data-linkfor]").forEach(inp=>inp.addEventListener("change",async()=>{const v=inp.value.trim();if(!v)return;
    const pl=free.find(p=>(p.pseudo+(p.precision?` (${p.precision})`:""))===v)||playerByName(v);
    if(!pl||pl.ownerUid){toast("Fiche introuvable ou déjà reliée.",true);return;}
    try{await db.doc("players/"+pl.id).update({ownerUid:inp.dataset.linkfor,updatedAt:nowIso()});await sb.from("claims").update({status:"accepted"}).eq("player_id",pl.id).eq("user_id",inp.dataset.linkfor);toast("Compte relié à "+pl.pseudo);setTimeout(loadAdmin,400);}catch(e){toast(errMsg(e),true);}}));
  box2.querySelectorAll("[data-unlink]").forEach(b=>b.addEventListener("click",async()=>{const pl=player(b.dataset.unlink);if(!pl||!confirmDel("Délier la fiche "+pl.pseudo+" de ce compte ?"))return;
    try{await db.doc("players/"+pl.id).update({ownerUid:"",updatedAt:nowIso()});toast("Fiche déliée");setTimeout(loadAdmin,400);}catch(e){toast(errMsg(e),true);}}));
  box2.querySelectorAll("[data-role]").forEach(sel=>sel.addEventListener("change",async()=>{const {error}=await sb.from("profiles").update({role:sel.value}).eq("id",sel.dataset.role);if(error)toast(sbErr(error).message,true);else{toast("Rôle mis à jour");loadAdmin();}}));
  box2.querySelectorAll("[data-host]").forEach(cb=>cb.addEventListener("change",async()=>{const q=cb.checked?sb.from("org_hosts").insert({org_id:cb.value,user_id:cb.dataset.host}):sb.from("org_hosts").delete().eq("org_id",cb.value).eq("user_id",cb.dataset.host);const {error}=await q;if(error)toast(sbErr(error).message,true);else toast("Hosts mis à jour");}));
}
async function claimDecision(pid,u,ok){
  try{
    if(ok){if(S.players.some(p=>p.ownerUid===u)){toast("Ce compte est déjà relié à une autre fiche.",true);return;}
      const cur=await db.doc("players/"+pid).get();const ow=cur.exists&&(cur.data()||{}).ownerUid;
      if(ow&&ow!==u){await sb.from("claims").update({status:"refused"}).eq("player_id",pid).eq("user_id",u);toast("Cette fiche est déjà reliée à un autre compte : demande refusée.",true);loadAdmin();return;}
      await db.doc("players/"+pid).update({ownerUid:u,updatedAt:nowIso()});
      await sb.from("claims").update({status:"refused"}).eq("player_id",pid).eq("status","pending").neq("user_id",u);}
    const {error}=await sb.from("claims").update({status:ok?"accepted":"refused"}).eq("player_id",pid).eq("user_id",u);if(error)throw sbErr(error);
    toast(ok?"Demande validée":"Demande refusée");loadAdmin();
  }catch(e){toast(errMsg(e),true);}
}

S.friends=[];S.profiles={};S.unread=0;let MSG_CH=null;
function curRoute(){const h=routeStr();const i=h.indexOf("-");return {page:i<0?h:h.slice(0,i),id:i<0?"":h.slice(i+1)};}
function linkedPlayer(uid){return S.players.find(p=>p.ownerUid&&p.ownerUid===uid);}
function userName(uid){const p=linkedPlayer(uid);if(p)return p.pseudo;const pr=S.profiles[uid];return pr?(pr.discord_name||"Joueur"):"Joueur";}
function userAva(uid,size){const p=linkedPlayer(uid);if(avatarOf(p))return ava(p,size);const pr=S.profiles[uid];return pr&&pr.avatar_url?`<img class="avatar ${size}" src="${esc(pr.avatar_url)}" alt="">`:`<span class="avatar ${size}" aria-hidden="true">${esc(initials(userName(uid)))}</span>`;}
function friendState(uid){const r=S.friends.find(f=>(f.requester===S.me&&f.addressee===uid)||(f.requester===uid&&f.addressee===S.me));
  if(!r)return "none";if(r.status==="accepted")return "friends";return r.requester===S.me?"sent":"received";}
async function loadSocial(){
  S.friends=[];S.unread=0;if(!S.me)return;
  // la liste de tous les comptes n'est rechargée qu'une fois toutes les 10 minutes (avant : à chaque ami ajouté n'importe où sur le site)
  const needProfiles=!S.profilesAt||Date.now()-S.profilesAt>600000||!Object.keys(S.profiles).length;
  const [fr,pr,un]=await Promise.all([
    sb.from("friendships").select("*").or(`requester.eq.${S.me},addressee.eq.${S.me}`),
    needProfiles?sb.from("profiles").select("id,discord_name,avatar_url"):Promise.resolve(null),
    sb.from("messages").select("id",{count:"exact",head:true}).eq("recipient",S.me).is("read_at",null)]);
  S.friends=fr.data||[];if(pr&&pr.data){S.profiles={};pr.data.forEach(p=>S.profiles[p.id]=p);S.profilesAt=Date.now();}S.unread=un.count||0;
  const missing=[...new Set(S.friends.flatMap(f=>[f.requester,f.addressee]))].filter(u=>u&&!S.profiles[u]);
  if(missing.length){const {data}=await sb.from("profiles").select("id,discord_name,avatar_url").in("id",missing);(data||[]).forEach(p=>S.profiles[p.id]=p);}
  if(!MSG_CH){MSG_CH=sb.channel("social-"+S.me)
    .on("postgres_changes",{event:"INSERT",schema:"public",table:"messages",filter:"recipient=eq."+S.me},m=>onIncoming(m.new))
    // seulement les demandes d'ami qui me concernent (avant : chaque changement sur tout le site rechargeait tout chez tout le monde)
    .on("postgres_changes",{event:"*",schema:"public",table:"friendships",filter:"requester=eq."+S.me},async()=>{await loadSocial();updateRole();if(curRoute().page==="social")render();})
    .on("postgres_changes",{event:"*",schema:"public",table:"friendships",filter:"addressee=eq."+S.me},async()=>{await loadSocial();updateRole();if(curRoute().page==="social")render();})
    .subscribe();}
}
function socialPending(){return S.friends.filter(f=>f.addressee===S.me&&f.status==="pending").length;}
async function onIncoming(m){
  const r=curRoute();
  if(!S.profiles[m.sender]){const {data}=await sb.from("profiles").select("id,discord_name,avatar_url").eq("id",m.sender).maybeSingle();if(data)S.profiles[data.id]=data;}
  if(r.page==="social"&&r.id===m.sender){loadThread(m.sender);loadConvos();}
  else{S.unread++;msgToast(m);updateRole();if(r.page==="social")loadConvos();}
}
async function friendAction(act,uid){
  let res;
  if(act==="add"){res=await sb.from("friendships").insert({requester:S.me,addressee:uid});
    // Une ligne existe déjà entre vous deux (demande refusée, demande de l'autre pas encore vue…) : on la reprend au lieu d'échouer
    if(res.error&&(res.error.code==="23505"||/duplicate key|friendships_pair/i.test(res.error.message||""))){
      const {data:ex}=await sb.from("friendships").select("*").or(`and(requester.eq.${S.me},addressee.eq.${uid}),and(requester.eq.${uid},addressee.eq.${S.me})`).maybeSingle();
      if(ex&&ex.status==="accepted"){toast("Vous êtes déjà amis");await loadSocial();updateRole();render();return;}
      if(ex&&ex.status==="pending"&&ex.requester===uid){act="accept";res=await sb.from("friendships").update({status:"accepted"}).eq("requester",uid).eq("addressee",S.me);}
      else if(ex&&ex.status==="pending"){toast("Demande d'ami déjà envoyée");await loadSocial();updateRole();render();return;}
      else{await sb.from("friendships").delete().or(`and(requester.eq.${S.me},addressee.eq.${uid}),and(requester.eq.${uid},addressee.eq.${S.me})`);
        res=await sb.from("friendships").insert({requester:S.me,addressee:uid});}}}
  if(act==="accept")res=await sb.from("friendships").update({status:"accepted"}).eq("requester",uid).eq("addressee",S.me);
  if(act==="remove")res=await sb.from("friendships").delete().or(`and(requester.eq.${S.me},addressee.eq.${uid}),and(requester.eq.${uid},addressee.eq.${S.me})`);
  if(res&&res.error){toast(sbErr(res.error).message,true);return;}
  toast({add:"Demande d'ami envoyée",accept:"Vous êtes maintenant amis",remove:"C'est fait"}[act]);
  await loadSocial();updateRole();render();
}
function friendButtons(uid){
  if(!S.me||!uid||uid===S.me)return "";
  const st=friendState(uid);
  const msg=`<a class="btn primary" href="#social-${esc(uid)}">Message</a>`;
  if(st==="friends")return msg+`<button class="btn ghost" data-act="fr-remove" data-u="${esc(uid)}">Retirer des amis</button>`;
  if(st==="sent")return msg+`<button class="btn ghost" data-act="fr-remove" data-u="${esc(uid)}">Annuler la demande d'ami</button>`;
  if(st==="received")return msg+`<button class="btn" data-act="fr-accept" data-u="${esc(uid)}">Accepter en ami</button>`;
  return msg+`<button class="btn" data-act="fr-add" data-u="${esc(uid)}">Ajouter en ami</button>`;
}
function userRow(uid,extra){return `<div class="urow">${userAva(uid,"sm-img")}<div class="urow-main">${linkedPlayer(uid)?`<a href="#joueur-${esc(linkedPlayer(uid).id)}"><b>${esc(userName(uid))}</b></a>`:`<b>${esc(userName(uid))}</b>`}${S.profiles[uid]&&linkedPlayer(uid)?`<small class="muted">${esc(S.profiles[uid].discord_name||"")}</small>`:""}</div><span class="actions">${extra}</span></div>`;}
function msgToast(m){const t=document.createElement("a");t.className="t mt";t.href="#social-"+m.sender;t.innerHTML=`${userAva(m.sender,"sm-img")}<span><b>${esc(userName(m.sender))}</b><small>${esc(String(m.body||"").slice(0,80))}</small></span>`;document.getElementById("toast").appendChild(t);setTimeout(()=>t.remove(),6000);}
S.convos=[];S.blocks=[];
async function loadConvos(){if(!S.me)return;
  const [{data},bl]=await Promise.all([sb.from("messages").select("sender,recipient,body,created_at,read_at").or(`sender.eq.${S.me},recipient.eq.${S.me}`).order("created_at",{ascending:false}).limit(600),sb.from("blocks").select("blocked")]);
  S.blocks=bl&&!bl.error?(bl.data||[]).map(x=>x.blocked):[];
  const map=new Map();(data||[]).forEach(m=>{const o=m.sender===S.me?m.recipient:m.sender;if(!map.has(o))map.set(o,{uid:o,last:m,unread:0});if(m.recipient===S.me&&!m.read_at)map.get(o).unread++;});
  S.convos=[...map.values()];const box=document.getElementById("convos");if(box)box.innerHTML=convosHtml();}
function relTimeShort(d){const t=new Date(d),n=new Date();const s=(n-t)/1000;if(s<60)return "à l'instant";if(s<3600)return Math.floor(s/60)+" min";if(t.toDateString()===n.toDateString())return t.toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit"});if(s<7*86400)return t.toLocaleDateString("fr-FR",{weekday:"short"});return t.toLocaleDateString("fr-FR",{day:"numeric",month:"short"});}
function convosHtml(){const open=curRoute().id;if(!S.convos.length)return `<p class="muted cv-empty">Aucune conversation. Cherche un joueur ci-dessus pour lui écrire.</p>`;
  return S.convos.map(c=>`<a class="cv${c.uid===open?" on":""}${c.unread?" un":""}" href="#social-${esc(c.uid)}">${userAva(c.uid,"sm-img")}<span class="cv-m"><span class="cv-top"><b>${esc(userName(c.uid))}</b><time>${relTimeShort(c.last.created_at)}</time></span><small>${c.last.sender===S.me?"Toi : ":""}${esc(String(c.last.body).slice(0,60))}</small></span>${c.unread?`<i class="cv-n">${c.unread}</i>`:""}</a>`).join("");}
function pageSocial(id){
  if(!S.me)return `<div class="empty"><h2>Messages</h2><p class="muted">Connecte-toi avec Discord pour discuter avec les autres joueurs.</p><button class="btn primary" data-act="login">Se connecter avec Discord</button></div>`;
  const other=f=>f.requester===S.me?f.addressee:f.requester;
  const friends=S.friends.filter(f=>f.status==="accepted").map(other).sort((a,b)=>userName(a).localeCompare(userName(b),"fr"));
  const rec=S.friends.filter(f=>f.status==="pending"&&f.addressee===S.me).map(f=>f.requester);
  const sent=S.friends.filter(f=>f.status==="pending"&&f.requester===S.me).map(f=>f.addressee);
  const open=id&&id!==S.me?id:"";
  setTimeout(()=>{loadConvos();if(open)loadThread(open);},0);
  const lp=open&&linkedPlayer(open);const st=open?friendState(open):"";
  return `<div class="msg-app${open?" has-open":""}">
    <aside class="msg-side">
      <div class="msg-search"><input id="f-usearch" placeholder="Rechercher un joueur" autocomplete="off" aria-label="Chercher un joueur"><div id="ures"></div></div>
      ${rec.length?`<div class="msg-req"><p class="msg-lbl">Demandes d'ami (${rec.length})</p>${rec.map(u=>userRow(u,`<button class="btn sm primary" data-act="fr-accept" data-u="${esc(u)}">Accepter</button><button class="btn sm ghost" data-act="fr-remove" data-u="${esc(u)}">Refuser</button>`)).join("")}</div>`:""}
      <p class="msg-lbl">Messages privés</p><div id="convos" class="cvs">${convosHtml()}</div>
      <details class="msg-friends"${friends.length?"":" open"}><summary class="msg-lbl">Amis (${friends.length})</summary>
        ${friends.length?friends.map(u=>`<a class="cv sm" href="#social-${esc(u)}">${userAva(u,"sm-img")}<span class="cv-m"><b>${esc(userName(u))}</b></span></a>`).join(""):`<p class="muted cv-empty">Pas encore d'amis. « Ajouter en ami » depuis une fiche joueur ou la recherche.</p>`}
        ${sent.length?`<p class="msg-lbl">Demandes envoyées</p>${sent.map(u=>userRow(u,`<button class="btn sm ghost" data-act="fr-remove" data-u="${esc(u)}">Annuler</button>`)).join("")}`:""}
      </details>
    </aside>
    <section class="msg-main">${open?`<div class="msg-head"><a class="msg-back" href="#social" aria-label="Retour aux conversations">‹</a><div class="msg-head-n"><b>${esc(userName(open))}</b><small>${lp?`<a href="#joueur-${esc(lp.id)}">Voir la fiche joueur</a>`:esc((S.profiles[open]||{}).discord_name||"")}${st==="friends"?", ami":""}</small></div>
        <span class="actions">${st==="none"?`<button class="btn sm" data-act="fr-add" data-u="${esc(open)}">Ajouter en ami</button>`:st==="received"?`<button class="btn sm primary" data-act="fr-accept" data-u="${esc(open)}">Accepter en ami</button>`:""}<button class="btn sm ghost" data-act="${S.blocks.includes(open)?"unblock":"block"}" data-u="${esc(open)}">${S.blocks.includes(open)?"Débloquer":"Bloquer"}</button></span></div>
      <div id="thread" class="msg-thread"><p class="muted">Chargement…</p></div>
      ${S.banned?`<p class="msg-banned">Ton compte est restreint : tu ne peux plus envoyer de messages privés.</p>`:`<form id="msgform" class="msg-form"><div class="dc-input"><textarea id="f-msg" rows="1" maxlength="2000" placeholder="Écrire à ${esc(userName(open))}" aria-label="Message"></textarea><button class="btn primary dc-send" type="submit">Envoyer</button></div></form>`}`
      :`<div class="msg-empty"><p class="muted">Choisis une conversation à gauche, ou cherche un joueur pour lui écrire, même s'il n'est pas ton ami.</p></div>`}</section>
  </div>`;
}
function bindSocial(){
  const q=document.getElementById("f-usearch");
  if(q&&!q._b){q._b=1;q.addEventListener("input",()=>{const n=norm(q.value);const box=document.getElementById("ures");
    if(n.length<2){box.innerHTML="";return;}
    const list=Object.keys(S.profiles).filter(u=>u!==S.me&&(norm(userName(u)).includes(n)||norm((S.profiles[u]||{}).discord_name).includes(n))).slice(0,8);
    box.innerHTML=list.length?list.map(u=>`<a class="cv sm" href="#social-${esc(u)}">${userAva(u,"sm-img")}<span class="cv-m"><b>${esc(userName(u))}</b><small>${esc((S.profiles[u]||{}).discord_name||"")}</small></span></a>`).join(""):`<p class="muted cv-empty">Personne trouvé. La personne doit s'être connectée au moins une fois au site.</p>`;});}
  const f=document.getElementById("msgform");
  if(f&&!f._b){f._b=1;const inp=document.getElementById("f-msg");
    const grow=()=>{inp.style.height="auto";inp.style.height=Math.min(inp.scrollHeight,160)+"px";};inp.addEventListener("input",grow);
    inp.addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();f.requestSubmit();}});
    f.addEventListener("submit",async e=>{e.preventDefault();const body=inp.value.trim();if(!body)return;
    const to=curRoute().id;inp.value="";grow();const {error}=await sb.from("messages").insert({sender:S.me,recipient:to,body});
    if(error){toast(/row-level|42501|permission/i.test(error.message)?"Message impossible : cette personne t'a bloqué, ton compte est restreint, ou les messages ouverts ne sont pas encore activés (update-7-messages-ouverts.sql).":sbErr(error).message,true);inp.value=body;return;}loadThread(to);loadConvos();});
    setTimeout(()=>inp.focus(),50);}
}
async function blockAction(uid,on){const {error}=on?await sb.from("blocks").insert({blocker:S.me,blocked:uid}):await sb.from("blocks").delete().eq("blocker",S.me).eq("blocked",uid);
  if(error){toast(/relation|does not exist|schema cache/i.test(error.message)?"Lance d'abord update-7-messages-ouverts.sql dans Supabase.":sbErr(error).message,true);return;}
  toast(on?"Joueur bloqué : il ne peut plus t'écrire":"Joueur débloqué");await loadConvos();render();}
async function loadThread(uid){
  const box=document.getElementById("thread");if(!box)return;
  const {data,error}=await sb.from("messages").select("*").or(`and(sender.eq.${S.me},recipient.eq.${uid}),and(sender.eq.${uid},recipient.eq.${S.me})`).order("created_at",{ascending:true}).limit(500);
  if(error){box.innerHTML=`<p class="muted">${esc(sbErr(error).message)}</p>`;return;}
  let lastDay="",lastS="",lastT=0;box.innerHTML=(data||[]).length?data.map(m=>{const d=new Date(m.created_at);const day=d.toLocaleDateString("fr-FR",{weekday:"long",day:"numeric",month:"long",year:"numeric"});const me=m.sender===S.me;
    const sep=day!==lastDay?`<div class="dc-day"><span>${day}</span></div>`:"";const head=sep||m.sender!==lastS||d-lastT>7*60000;lastDay=day;lastS=m.sender;lastT=d;
    const hh=d.toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit"});const lp=linkedPlayer(m.sender);
    return sep+(head?`<div class="dc-msg head"><div class="dc-body"><p class="dc-meta">${lp?`<a class="dc-name${me?" me":""}" href="#joueur-${esc(lp.id)}">${esc(userName(m.sender))}</a>`:`<b class="dc-name${me?" me":""}">${esc(userName(m.sender))}</b>`}<time>${d.toDateString()===new Date().toDateString()?"Aujourd'hui à "+hh:d.toLocaleDateString("fr-FR")+" "+hh}</time></p><p class="dc-txt">${richText(m.body)}</p></div></div>`
      :`<div class="dc-msg"><time class="dc-side">${hh}</time><div class="dc-body"><p class="dc-txt">${richText(m.body)}</p></div></div>`);}).join(""):`<div class="dc-start">${userAva(uid,"sm-img")}<h2>${esc(userName(uid))}</h2><p>C'est le début de ta conversation avec <b>${esc(userName(uid))}</b>.</p></div>`;
  box.scrollTop=box.scrollHeight;
  if((data||[]).some(m=>m.recipient===S.me&&!m.read_at)){
    await sb.from("messages").update({read_at:new Date().toISOString()}).eq("sender",uid).eq("recipient",S.me).is("read_at",null);
    const {count}=await sb.from("messages").select("id",{count:"exact",head:true}).eq("recipient",S.me).is("read_at",null);S.unread=count||0;updateRole();
  }
}

function appsOf(s){const a=(s&&s.applications)||{};return {open:!!a.open,intro:a.intro||"",questions:Array.isArray(a.questions)?a.questions:[]};}
async function toggleApps(s){
  const a=appsOf(s);a.open=!a.open;
  if(a.open&&!a.questions.length)a.questions=defaultQuestions();
  const upd={applications:a,updatedAt:nowIso()};if(a.open&&s.status==="annoncee")upd.status="inscriptions";
  try{await db.doc("seasons/"+s.id).update(upd);toast(a.open?"Candidatures ouvertes":"Candidatures fermées");}catch(e){toast(errMsg(e),true);}
}
function defaultQuestions(){return [{id:uid("q"),label:"Pseudo Discord",type:"text",required:true,options:""},{id:uid("q"),label:"Pourquoi veux-tu participer ?",type:"long",required:false,options:""},{id:uid("q"),label:"Tes disponibilités",type:"text",required:false,options:""}];}
function appFormEditor(s){
  if(!s)return;const a=appsOf(s);const qs=(a.questions.length?a.questions:defaultQuestions()).map(q=>Object.assign({},q));
  const rows=()=>qs.length?qs.map((q,i)=>`<div class="qrow" data-i="${i}">
    <input data-k="label" id="q-l-${i}" value="${esc(q.label)}" maxlength="120" placeholder="Question" aria-label="Question ${i+1}">
    <select data-k="type" id="q-t-${i}" aria-label="Type de réponse ${i+1}">${[["text","Réponse courte"],["long","Réponse longue"],["choice","Choix dans une liste"]].map(([v,l])=>`<option value="${v}"${q.type===v?" selected":""}>${l}</option>`).join("")}</select>
    <label class="chk"><input type="checkbox" data-k="required"${q.required?" checked":""}> Obligatoire</label>
    <button type="button" class="icon-btn" data-rm="${i}" aria-label="Supprimer la question">×</button>
    ${q.type==="choice"?`<input data-k="options" id="q-o-${i}" class="qopts" value="${esc(q.options||"")}" placeholder="Choix séparés par des virgules (ex : Oui, Non, Peut-être)" aria-label="Choix possibles ${i+1}">`:""}
  </div>`).join(""):`<p class="muted">Aucune question.</p>`;
  openModal({title:"Formulaire de candidature : "+seasonName(s),wide:true,body:`
    ${field("Texte d'introduction",area("intro",a.intro,'rows="3" maxlength="1500" placeholder="Règles, dates, ce qu\'on attend des joueurs…"'))}
    <div id="qrows">${rows()}</div>
    <div><button type="button" class="btn sm" id="qadd">+ Ajouter une question</button></div>
    <p class="hint">Les candidatures ne sont visibles que par les hosts de l'ORG. Ouvre-les ou ferme-les avec le bouton sur la page de la saison.</p>`,
    onMount:form=>{
      const box=form.querySelector("#qrows");const redraw=()=>{box.innerHTML=rows();};
      const upd=e=>{const r=e.target.closest(".qrow");if(!r||!e.target.dataset.k)return;const q=qs[Number(r.dataset.i)];const k=e.target.dataset.k;
        q[k]=e.target.type==="checkbox"?e.target.checked:e.target.value;if(k==="type")redraw();};
      box.addEventListener("input",e=>{if(e.target.dataset.k!=="type")upd(e);});box.addEventListener("change",upd);
      box.addEventListener("click",e=>{const b=e.target.closest("[data-rm]");if(b){qs.splice(Number(b.dataset.rm),1);redraw();}});
      form.querySelector("#qadd").addEventListener("click",()=>{qs.push({id:uid("q"),label:"",type:"text",required:false,options:""});redraw();const l=box.querySelector(".qrow:last-child input");if(l)l.focus();});
    },
    onSave:async f=>{
      const clean=qs.filter(q=>q.label.trim()).map(q=>({id:q.id||uid("q"),label:q.label.trim(),type:q.type,required:!!q.required,options:q.type==="choice"?String(q.options||""):""}));
      const cur=appsOf(season(s.id)||s);
      await db.doc("seasons/"+s.id).update({applications:{open:cur.open,intro:vals(f).intro||"",questions:clean},updatedAt:nowIso()});
      toast("Formulaire enregistré");
    }});
}
function signupBlock(s){
  const a=appsOf(s);const host=canOrg(s.orgId);
  if(!a.open)return "";
  setTimeout(()=>loadSignups(s),0);
  return `<section class="block"><div class="block-head"><h2>Candidatures</h2>${a.open?'<span class="chip st-ins">Ouvertes</span>':'<span class="chip st-done">Fermées</span>'}${host?`<span class="actions"><button class="btn sm" data-act="appform" data-id="${esc(s.id)}">Modifier le formulaire</button><button class="btn sm ${a.open?"ghost":"primary"}" data-act="apptoggle" data-id="${esc(s.id)}">${a.open?"Fermer les candidatures":"Ouvrir les candidatures"}</button></span>`:""}</div><div id="signups"><p class="muted">Chargement…</p></div></section>`;
}
function answerHtml(qs,ans){return qs.map(q=>`<div class="ans"><span class="muted">${esc(q.label)}</span><p>${esc((ans||{})[q.id]||"—")}</p></div>`).join("");}
async function loadSignups(s){
  const box=document.getElementById("signups");if(!box)return;
  const a=appsOf(s);const host=canOrg(s.orgId);let h="";
  if(a.intro&&a.open)h+=`<p class="desc">${esc(a.intro)}</p>`;
  if(!S.me){if(a.open)h+=`<p>Connecte-toi avec Discord pour candidater.</p><button class="btn primary" data-act="login">Se connecter avec Discord</button>`;box.innerHTML=h;return;}
  const {data:rows}=await sb.from("signups").select("*").eq("season_id",s.id).order("created_at");
  const mine=(rows||[]).find(r=>r.user_id===S.me);
  if(mine)h+=`<div class="notice"><p>Ta candidature : <b>${{pending:"en attente",accepted:"acceptée",refused:"refusée"}[mine.status]}</b></p><button class="btn sm ghost" data-act="unsign" data-id="${esc(s.id)}">Retirer ma candidature</button></div>`;
  else if(a.open){
    h+=`<form id="appform" class="appform">${a.questions.map(q=>{const idq="ans-"+q.id;const lab=`<label class="flabel" for="${idq}">${esc(q.label)}${q.required?" *":""}</label>`;
      const inpt=q.type==="long"?`<textarea id="${idq}" data-q="${esc(q.id)}" rows="4" maxlength="2000"${q.required?" data-req=\"1\"":""}></textarea>`
        :q.type==="choice"?`<select id="${idq}" data-q="${esc(q.id)}"${q.required?" data-req=\"1\"":""}><option value="">—</option>${String(q.options||"").split(",").map(x=>x.trim()).filter(Boolean).map(o=>`<option>${esc(o)}</option>`).join("")}</select>`
        :`<input id="${idq}" data-q="${esc(q.id)}" maxlength="300"${q.required?" data-req=\"1\"":""}>`;
      return `<div class="field">${lab}${inpt}</div>`;}).join("")}<p class="ferr" id="apperr"></p><button class="btn primary" type="submit">Envoyer ma candidature</button></form>`;
  }
  if(host){
    h+=`<h3 style="margin-top:18px">Candidatures reçues (${(rows||[]).length}${s.slots?", "+esc(s.slots)+" places":""})</h3>`+((rows||[]).length?rows.map(r=>`<div class="appcard"><div class="urow">${userAva(r.user_id,"sm-img")}<div class="urow-main"><b>${esc(userName(r.user_id))}</b><small class="muted">${{pending:"En attente",accepted:"Acceptée",refused:"Refusée"}[r.status]}, ${new Date(r.created_at).toLocaleDateString("fr-FR")}</small></div><span class="actions"><button class="btn sm primary" data-act="su-ok" data-s="${esc(s.id)}" data-u="${esc(r.user_id)}">Accepter</button><button class="btn sm ghost" data-act="su-no" data-s="${esc(s.id)}" data-u="${esc(r.user_id)}">Refuser</button></span></div>${answerHtml(a.questions,r.answers)}${r.message?`<div class="ans"><span class="muted">Message</span><p>${esc(r.message)}</p></div>`:""}</div>`).join(""):`<p class="muted">Aucune candidature pour l'instant.</p>`);
  }
  box.innerHTML=h||`<p class="muted">Les candidatures sont fermées.</p>`;
  const f=document.getElementById("appform");
  if(f)f.addEventListener("submit",async e=>{e.preventDefault();const ans={};let miss=null;
    f.querySelectorAll("[data-q]").forEach(el=>{const v=el.value.trim();ans[el.dataset.q]=v;if(el.dataset.req&&!v&&!miss)miss=el;});
    if(miss){document.getElementById("apperr").textContent="Réponds aux questions obligatoires (*).";miss.focus();return;}
    const {error}=await sb.from("signups").insert({season_id:s.id,user_id:S.me,answers:ans});
    if(error){document.getElementById("apperr").textContent=sbErr(error).message;return;}
    toast("Candidature envoyée");loadSignups(season(s.id)||s);});
}
async function signAction(sid,act,u){
  let r;
  if(act==="unsign")r=await sb.from("signups").delete().eq("season_id",sid).eq("user_id",S.me);
  if(act==="ok"||act==="no")r=await sb.from("signups").update({status:act==="ok"?"accepted":"refused"}).eq("season_id",sid).eq("user_id",u);
  if(r&&r.error)toast(sbErr(r.error).message,true);else toast("C'est noté");
  const s=season(sid);if(s)loadSignups(s);
}

/* ---------- Casting secret : renseigné par les hosts, révélé quand ils veulent ---------- */
// Seuls les vrais hosts de l'ORG gèrent et voient le casting secret : être admin du site ne suffit pas.
function scHost(orgId){return !!(S.me&&S.hostOrgs.has(orgId));}
function secretOf(s){const x=(s&&s.secretCast)||{};return {n:Number(x.n)||0,requests:!!x.requests};}
function scName(e){const p=e.playerId&&player(e.playerId);return p?p.pseudo:(e.name||"Joueur");}
function scCard(e,host,sid){const p=e.playerId&&player(e.playerId);const u=p?imgSrc(avatarOf(p)):"";const nm=scName(e);
  const inner=`<span class="cpic">${u?`<img src="${esc(u)}" alt="" loading="lazy">`:esc(initials(nm))}</span><span class="cname">${esc(nm)}</span>${p?"":`<span class="csub"><span>pas encore de fiche</span></span>`}${e.note?`<span class="csub"><span>${esc(e.note)}</span></span>`:""}`;
  return `<div class="ccard sc-card">${p?`<a class="sc-link" href="#joueur-${esc(p.id)}">${inner}</a>`:inner}${host?`<button type="button" class="btn sm sc-rev" data-act="sc-reveal" data-id="${esc(sid)}" data-e="${esc(e.id)}">Révéler</button>`:""}</div>`;}
function scMystery(n){return Array.from({length:Math.min(n,40)},(_,i)=>`<div class="ccard sc-mystery" style="--rot:${(((i*37)%5)-2)*0.7}deg" aria-hidden="true"><span class="cpic">?</span><span class="cname">Secret</span></div>`).join("");}
function secretBlock(s){
  if(!sb)return "";const pub=secretOf(s);const host=scHost(s.orgId);
  if(!pub.n&&!host)return "";
  if(!pub.n&&host){setTimeout(()=>loadSecret(s),0);return `<div id="secretcast" data-s="${esc(s.id)}" hidden></div>`;}
  setTimeout(()=>loadSecret(s),0);
  return `<section class="block sc-block"><div class="block-head"><h2>${ico("lock")} Casting secret</h2><span class="count">${pub.n}</span>${host?`<span class="actions"><button class="btn sm" data-act="sc-edit" data-id="${esc(s.id)}">Modifier</button><button class="btn sm" data-act="sc-viewers" data-id="${esc(s.id)}">Qui peut voir</button><button class="btn sm primary" data-act="sc-reveal-all" data-id="${esc(s.id)}">Tout révéler</button></span>`:""}</div><div id="secretcast" data-s="${esc(s.id)}"><div class="classement">${scMystery(pub.n)}</div></div></section>`;
}
async function loadSecret(s){
  let box=document.getElementById("secretcast");if(!box||box.dataset.s!==s.id)return;
  const host=scHost(s.orgId);const pub=secretOf(s);
  let row=null,viewers=[],err=null;
  if(S.me){const [a,b]=await Promise.all([sb.from("secret_casts").select("*").eq("season_id",s.id).maybeSingle(),sb.from("cast_viewers").select("*").eq("season_id",s.id)]);
    err=a.error||b.error;row=a.data||null;viewers=b.data||[];}
  box=document.getElementById("secretcast");if(!box||box.dataset.s!==s.id)return;
  if(err&&host){box.hidden=false;box.innerHTML=`<p class="muted">Pour utiliser le casting secret, lance <b>update-14-casting-secret.sql</b> dans Supabase.</p>`;return;}
  if(box.hidden)return; // host sans casting secret : rien à afficher, le bouton est dans l'en-tête
  const entries=(row&&row.entries)||[];const mine=viewers.find(v=>v.user_id===S.me);
  const reqs=host?viewers.filter(v=>v.status==="pending").length:0;
  if(host){const vb=box.closest(".sc-block")&&box.closest(".sc-block").querySelector('[data-act="sc-viewers"]');if(vb)vb.innerHTML=`Qui peut voir${reqs?` <b class="badge">${reqs}</b>`:""}`;}
  let h="";
  if(row&&(host||mine&&mine.status==="accepted")){
    h+=host?`<p class="hint sc-hint">Visible seulement par les hosts de l'ORG et les ${viewers.filter(v=>v.status==="accepted").length} compte(s) autorisé(s). Révèle les joueurs un par un, ou tous d'un coup.</p>`
      :`<p class="notice sc-notice">Tu vois ce casting en avant-première. Ne le spoile pas !</p>`;
    h+=entries.length?`<div class="classement">${entries.map(e=>scCard(e,host,s.id)).join("")}</div>`:`<p class="muted">Tous les joueurs ont été révélés.</p>`;
  }else{
    h+=`<div class="classement">${scMystery(pub.n)}</div><p class="muted sc-hint">${pub.n} joueur${pub.n>1?"s":""} encore secret${pub.n>1?"s":""}. Les hosts les dévoileront bientôt.</p>`;
    if(pub.requests){
      if(!S.me)h+=`<div class="notice"><p>Connecte-toi pour demander à voir le casting en avant-première.</p><button class="btn sm primary" data-act="login">Se connecter avec Discord</button></div>`;
      else if(mine)h+=`<div class="notice"><p>Ta demande pour voir le casting est <b>en attente</b> de réponse des hosts.</p><button class="btn sm ghost" data-act="sc-unask" data-id="${esc(s.id)}">Annuler ma demande</button></div>`;
      else h+=`<div class="notice"><p>Tu veux voir le casting avant tout le monde ?</p><button class="btn sm primary" data-act="sc-ask" data-id="${esc(s.id)}">Demander à voir le casting</button></div>`;
    }
  }
  box.innerHTML=h;
}
function scReload(sid){const s=season(sid);if(s)loadSecret(s);}
async function scFetch(sid){const {data,error}=await sb.from("secret_casts").select("*").eq("season_id",sid).maybeSingle();if(error)throw sbErr(error);return data;}
async function scPublish(sid,n,requests){const cur=season(sid);const pub=secretOf(cur);if(pub.n===n&&pub.requests===requests)return;
  await db.doc("seasons/"+sid).update({secretCast:{n,requests},updatedAt:nowIso()});}
function scMatch(name){const n=normName(name);if(!n)return null;return S.players.find(p=>normName(p.pseudo)===n)||S.players.find(p=>aliasesOf(p).some(a=>normName(a)===n))||null;}
async function secretEditor(s){
  if(!s)return;let row;try{row=await scFetch(s.id);}catch(e){toast(/secret_casts|relation|schema/i.test(e.message)?"Lance d'abord update-14-casting-secret.sql dans Supabase.":errMsg(e),true);return;}
  const draft=((row&&row.entries)||[]).map(e=>Object.assign({},e));const requests=!!(row&&row.allow_requests);
  const inCast=new Set((s.cast||[]).map(c=>c.playerId));
  const rows=()=>draft.length?draft.map((e,i)=>{const p=e.playerId&&player(e.playerId);return `<div class="sc-row" data-i="${i}">${p?ava(p,"sm"):`<span class="avatar sm" aria-hidden="true">${esc(initials(e.name))}</span>`}
    <span class="sc-who"><b>${esc(scName(e))}</b><small class="muted">${p?"Fiche existante":"Nouvelle fiche, créée seulement au reveal"}${p&&inCast.has(p.id)?", déjà dans le classement public":""}</small></span>
    <input data-k="note" value="${esc(e.note||"")}" maxlength="60" placeholder="Mention (affichée au reveal)" aria-label="Mention pour ${esc(scName(e))}">
    <button type="button" class="icon-btn" data-rm="${i}" aria-label="Retirer ${esc(scName(e))}">×</button></div>`;}).join(""):`<p class="muted">Aucun joueur dans le casting secret.</p>`;
  const opts=S.players.map(p=>`<option value="${esc(p.pseudo)}">`).join("");
  openModal({title:"Casting secret : "+seasonName(s),wide:true,body:`
    <p class="muted" style="margin-top:0">Ces joueurs ne sont visibles que par les hosts de l'ORG, les admins et les comptes que tu autorises (« Qui peut voir »). Quand tu les révèles, ils passent dans le classement public. Un joueur sans fiche n'apparaît nulle part avant son reveal.</p>
    <div id="scrows">${rows()}</div>
    <div class="cadd"><div class="quick"><input id="sc-add" list="sc-pl" placeholder="Ajouter un joueur : tape son pseudo…" maxlength="40" autocomplete="off" aria-label="Ajouter un joueur au casting secret"><datalist id="sc-pl">${opts}</datalist><button type="button" class="btn sm" id="sc-addb">Ajouter</button></div>
    <button type="button" class="btn sm ghost" id="sc-fromapps">+ Candidatures acceptées</button></div>`,
    saveLabel:"Enregistrer le casting secret",
    onMount:form=>{
      const box=form.querySelector("#scrows");const redraw=()=>{box.innerHTML=rows();};
      box.addEventListener("input",e=>{const r=e.target.closest(".sc-row");if(r&&e.target.dataset.k)draft[Number(r.dataset.i)][e.target.dataset.k]=e.target.value;});
      box.addEventListener("click",e=>{const b=e.target.closest("[data-rm]");if(b){draft.splice(Number(b.dataset.rm),1);redraw();}});
      const has=(pid,name)=>draft.some(e=>(pid&&e.playerId===pid)||(!pid&&!e.playerId&&normName(e.name)===normName(name)));
      const add=name=>{name=String(name||"").trim();if(!name)return false;const p=scMatch(name);
        if(p&&inCast.has(p.id)){toast(p.pseudo+" est déjà dans le classement public.");return null;}if(has(p&&p.id,name))return false;draft.push(p?{id:uid("e"),playerId:p.id,note:""}:{id:uid("e"),name,note:""});return true;};
      const q=form.querySelector("#sc-add");
      form.querySelector("#sc-addb").addEventListener("click",()=>{if(!q.value.trim()){q.focus();return;}if(add(q.value)===false)toast("Ce joueur est déjà dans le casting secret.");q.value="";redraw();q.focus();});
      q.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();form.querySelector("#sc-addb").click();}});
      form.querySelector("#sc-fromapps").addEventListener("click",async ev=>{ev.target.disabled=true;
        const {data,error}=await sb.from("signups").select("user_id,status").eq("season_id",s.id).eq("status","accepted");ev.target.disabled=false;
        if(error){toast(sbErr(error).message,true);return;}let k=0;
        (data||[]).forEach(r=>{const lp=linkedPlayer(r.user_id);if(lp?(!inCast.has(lp.id)&&!has(lp.id)&&draft.push({id:uid("e"),playerId:lp.id,note:""})):add(userName(r.user_id)))k++;});
        toast(k?k+" joueur(s) ajouté(s)":"Aucune nouvelle candidature acceptée.");redraw();});
    },
    onSave:async()=>{
      const entries=draft.map(e=>{const x={id:e.id||uid("e"),note:String(e.note||"").trim()};if(e.playerId)x.playerId=e.playerId;else x.name=String(e.name||"").trim();return x;}).filter(e=>e.playerId||e.name);
      const {error}=await sb.from("secret_casts").upsert({season_id:s.id,entries,allow_requests:requests,updated_at:nowIso(),updated_by:S.me});
      if(error)throw sbErr(error);
      await scPublish(s.id,entries.length,requests);
      toast("Casting secret enregistré");scReload(s.id);
    }});
}
function scReveal(sid,eid){const s=season(sid);if(!s)return;
  scFetch(sid).then(row=>{const entries=(row&&row.entries)||[];const pick=eid?entries.filter(e=>e.id===eid):entries;
    if(!pick.length){toast("Rien à révéler.");scReload(sid);return;}
    const who=pick.length===1?`<b>${esc(scName(pick[0]))}</b>`:`les <b>${pick.length}</b> joueurs du casting secret`;
    confirmModal(pick.length===1?"Révéler un joueur":"Tout révéler",`Révéler ${who} ? ${pick.length===1?"Il ou elle apparaîtra":"Ils apparaîtront"} tout de suite dans le classement public de la saison, pour tout le monde.`,"Révéler",async()=>{
      const cur=season(sid)||s;const cast=[...(cur.cast||[])];const t=nowIso();
      for(const e of pick){let pid=e.playerId&&player(e.playerId)?e.playerId:"";
        if(!pid){const ex=scMatch(e.name);if(ex)pid=ex.id;else{pid=uid("p");await db.doc("players/"+pid).set({pseudo:e.name||"Joueur",createdAt:t,updatedAt:t});}}
        if(!cast.some(c=>c.playerId===pid))cast.push({playerId:pid,place:null,note:e.note||"",team:"",team2:"",team3:""});}
      const ids=new Set(pick.map(e=>e.id));const rest=entries.filter(e=>!ids.has(e.id));
      const {error}=await sb.from("secret_casts").update({entries:rest,updated_at:t,updated_by:S.me}).eq("season_id",sid);if(error)throw sbErr(error);
      try{await db.doc("seasons/"+sid).update({cast,secretCast:{n:rest.length,requests:!!row.allow_requests},updatedAt:t});}
      catch(err){await sb.from("secret_casts").update({entries}).eq("season_id",sid);throw err;}
      toast(pick.length===1?scName(pick[0])+" est révélé·e !":"Casting révélé !");
    });}).catch(e=>toast(errMsg(e),true));}
async function scAsk(sid,on){const r=on?await sb.from("cast_viewers").insert({season_id:sid,user_id:S.me,status:"pending"}):await sb.from("cast_viewers").delete().eq("season_id",sid).eq("user_id",S.me);
  if(r.error)toast(sbErr(r.error).message,true);else toast(on?"Demande envoyée aux hosts":"Demande annulée");scReload(sid);}
async function scViewers(s){
  if(!s)return;let row,list=[];
  try{row=await scFetch(s.id);const {data,error}=await sb.from("cast_viewers").select("*").eq("season_id",s.id).order("created_at");if(error)throw sbErr(error);list=data||[];}
  catch(e){toast(/secret_casts|cast_viewers|relation|schema/i.test(e.message)?"Lance d'abord update-14-casting-secret.sql dans Supabase.":errMsg(e),true);return;}
  const accLabel=id=>{const pr=S.profiles[id];const n=userName(id);return pr&&pr.discord_name&&pr.discord_name!==n?n+" ("+pr.discord_name+")":n;};
  const accounts=Object.keys(S.profiles).map(id=>({id,label:accLabel(id)})).sort((a,b)=>a.label.localeCompare(b.label,"fr"));
  const line=(v,btns)=>`<div class="urow sc-vrow">${userAva(v.user_id,"sm-img")}<div class="urow-main"><b>${esc(userName(v.user_id))}</b><small class="muted">${v.status==="pending"?"Demandé le ":"Ajouté le "}${new Date(v.created_at).toLocaleDateString("fr-FR")}</small></div><span class="actions">${btns}</span></div>`;
  const draw=()=>{const pend=list.filter(v=>v.status==="pending"),acc=list.filter(v=>v.status==="accepted");
    return `${pend.length?`<h3>Demandes en attente (${pend.length})</h3>${pend.map(v=>line(v,`<button type="button" class="btn sm primary" data-v-ok="${esc(v.user_id)}">Accepter</button><button type="button" class="btn sm ghost" data-v-rm="${esc(v.user_id)}">Refuser</button>`)).join("")}`:""}
    <h3>Peuvent voir le casting (${acc.length})</h3>${acc.length?acc.map(v=>line(v,`<button type="button" class="btn sm ghost" data-v-rm="${esc(v.user_id)}">Retirer</button>`)).join(""):`<p class="muted">Personne en dehors des hosts et des admins.</p>`}`;};
  openModal({title:"Qui peut voir le casting secret",body:`
    <p class="muted" style="margin-top:0">Les hosts de l'ORG et les admins le voient toujours. Ajoute d'autres comptes inscrits sur le site ici.</p>
    <label class="chk"><input type="checkbox" name="requests"${row&&row.allow_requests?" checked":""}> Les joueurs inscrits sur le site peuvent demander à voir le casting (tu acceptes ou refuses chaque demande)</label>
    <div class="cadd" style="margin-top:12px"><div class="quick"><input id="sc-acc" list="sc-accl" placeholder="Ajouter un compte : tape son pseudo…" autocomplete="off" aria-label="Ajouter un compte"><datalist id="sc-accl">${accounts.map(a=>`<option value="${esc(a.label)}">`).join("")}</datalist><button type="button" class="btn sm" id="sc-accb">Ajouter</button></div>
    <button type="button" class="btn sm ghost" id="sc-accapps">+ Tous les candidats de la saison</button></div>
    <div id="sc-vlist">${draw()}</div>`,
    saveLabel:"Terminé",
    onMount:form=>{
      const box=form.querySelector("#sc-vlist");const redraw=()=>{box.innerHTML=draw();};
      const refresh=async()=>{const {data}=await sb.from("cast_viewers").select("*").eq("season_id",s.id).order("created_at");list=data||[];redraw();};
      const grant=async ids=>{ids=ids.filter(id=>!list.some(v=>v.user_id===id&&v.status==="accepted"));if(!ids.length)return 0;
        const {error}=await sb.from("cast_viewers").upsert(ids.map(id=>({season_id:s.id,user_id:id,status:"accepted",added_by:S.me})));if(error){toast(sbErr(error).message,true);return 0;}return ids.length;};
      box.addEventListener("click",async e=>{const ok=e.target.closest("[data-v-ok]"),rm=e.target.closest("[data-v-rm]");
        if(ok){const {error}=await sb.from("cast_viewers").update({status:"accepted",added_by:S.me}).eq("season_id",s.id).eq("user_id",ok.dataset.vOk);if(error)toast(sbErr(error).message,true);await refresh();}
        if(rm){const {error}=await sb.from("cast_viewers").delete().eq("season_id",s.id).eq("user_id",rm.dataset.vRm);if(error)toast(sbErr(error).message,true);await refresh();}});
      const q=form.querySelector("#sc-acc");
      form.querySelector("#sc-accb").addEventListener("click",async()=>{const v=q.value.trim();if(!v){q.focus();return;}
        const a=accounts.find(x=>x.label===v)||accounts.find(x=>norm(x.label)===norm(v))||accounts.find(x=>norm(userName(x.id))===norm(v));
        if(!a){toast("Aucun compte inscrit avec ce pseudo.",true);return;}
        if(await grant([a.id]))toast(userName(a.id)+" peut voir le casting");else toast("Ce compte a déjà accès.");q.value="";await refresh();q.focus();});
      q.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();form.querySelector("#sc-accb").click();}});
      form.querySelector("#sc-accapps").addEventListener("click",async ev=>{ev.target.disabled=true;
        const {data,error}=await sb.from("signups").select("user_id").eq("season_id",s.id);
        if(error)toast(sbErr(error).message,true);else{const k=await grant((data||[]).map(r=>r.user_id));toast(k?k+" candidat(s) ajouté(s)":"Aucun nouveau candidat.");}
        ev.target.disabled=false;await refresh();});
    },
    onSave:async f=>{
      const want=f.querySelector("[name=requests]").checked;
      if(!row||!!row.allow_requests!==want){
        const {error}=await sb.from("secret_casts").upsert({season_id:s.id,entries:(row&&row.entries)||[],allow_requests:want,updated_at:nowIso(),updated_by:S.me});if(error)throw sbErr(error);
        await scPublish(s.id,((row&&row.entries)||[]).length,want);}
      scReload(s.id);
    }});
}

function delOrg(id){const o=org(id);if(!o)return;const ss=seasonsOf(id);const ns=S.news.filter(n=>n.orgId===id);
  confirmModal("Supprimer l'ORG",`Supprimer <b>${esc(o.name)}</b>, ses ${ss.length} saison(s) et ses ${ns.length} annonce(s) ? Les joueurs restent dans le wiki. C'est définitif.`,"Supprimer",async()=>{
    for(const s of ss)await db.doc("seasons/"+s.id).delete();
    for(const n of ns)await db.doc("news/"+n.id).delete();
    await db.doc("orgs/"+id).delete();location.hash="orgs";toast("ORG supprimée");});}
function delSeason(id){const s=season(id);if(!s)return;
  confirmModal("Supprimer la saison",`Supprimer <b>${esc(seasonName(s))}</b> avec son casting et ses votes ? C'est définitif.`,"Supprimer",async()=>{
    await db.doc("seasons/"+id).delete();location.hash=s.orgId?"org-"+s.orgId:"orgs";toast("Saison supprimée");});}
function delPlayer(id){const p=player(id);if(!p)return;
  confirmModal("Supprimer le joueur",`Supprimer <b>${esc(p.pseudo)}</b> ? Il apparaîtra comme « Joueur supprimé » dans les castings où il figure.`,"Supprimer",async()=>{
    await db.doc("players/"+id).delete();location.hash="joueurs";toast("Joueur supprimé");});}
function delNews(id){const n=newsItem(id);if(!n)return;
  confirmModal("Supprimer l'annonce",`Supprimer l'annonce <b>${esc(n.title)}</b> ?`,"Supprimer",async()=>{await db.doc("news/"+id).delete();toast("Annonce supprimée");});}
function clearExamples(){
  const items=COLS.flatMap(c=>S[c].filter(x=>x.example).map(x=>c+"/"+x.id));
  confirmModal("Supprimer les exemples",`Supprimer les ${items.length} éléments marqués « Exemple » (ORG, saison, joueurs, annonce) ?`,"Supprimer",async()=>{
    for(const p of items)await db.doc(p).delete();toast("Exemples supprimés");});
}

document.addEventListener("click",e=>{
  const b=e.target.closest("[data-act]");
  if(!b){const tr=e.target.closest("tr[data-href]");if(tr&&!e.target.closest("a"))location.hash=tr.dataset.href.slice(1);return;}
  const id=b.dataset.id;
  const A={
    "new-org":()=>orgForm(),"season-hosts":()=>seasonHostsForm(id),"arrange-runs":()=>arrangeRuns(id),"reorder-seasons":()=>startReorder(id),"claim-org":()=>{if(!S.me){login();return;}TK.kind="host";TK.org=id||"";TK.err="";if(routeStr()==="contribuer")render();else location.hash="contribuer";},"pic-org":()=>picForm("org",org(id)),"pic-player":()=>picForm("player",player(id)),"frame-banner":()=>frameEditor(player(id),"banner"),"edit-banner":()=>{playerForm(player(id));setTimeout(()=>{const z=document.querySelector('[data-drop="banner"]');if(z)z.scrollIntoView({block:"center"});},120);},"frame-avatar":()=>frameEditor(player(id),"avatar"),"pic-season":()=>picForm("season",season(id)),"edit-org":()=>orgForm(org(id)),"del-org":()=>delOrg(id),
    "new-season":()=>seasonForm(null,b.dataset.org),"edit-season":()=>seasonForm(season(id)),"del-season":()=>delSeason(id),
    "cast":()=>castEditor(season(id)),"tierlist":()=>tierList(season(id)),"optimize-images":()=>optimizeImages(),"export-all":async()=>{try{await exportAll();toast("Sauvegarde téléchargée");}catch(e){toast(errMsg(e),true);}},"slooks":()=>seasonLooksEditor(season(id)),"awards":()=>awardsEditor(season(id)),
    "filter":()=>{S.f[b.dataset.k]=b.dataset.v;render();},"opal":()=>{S.f.opal=b.dataset.v;render();},"votes":()=>votesEditor(season(id)),
    "new-player":()=>playerForm(),"new-mine":()=>{if(myPlayer()){location.hash="joueur-"+myPlayer().id;return;}playerForm(null,true);},"edit-player":()=>playerForm(player(id)),"del-player":()=>delPlayer(id),"merge-player":()=>mergeForm(player(id)),"claim":()=>claimPlayer(id,true),"hide-me":()=>hideMe(id,true),"unhide-me":()=>hideMe(id,false),"ask-removal":()=>askRemoval(id),"login":()=>login(),"fr-add":()=>friendAction("add",b.dataset.u),"block":()=>blockAction(b.dataset.u,true),"unblock":()=>blockAction(b.dataset.u,false),"fr-accept":()=>friendAction("accept",b.dataset.u),"fr-remove":()=>friendAction("remove",b.dataset.u),"appform":()=>appFormEditor(season(id)),"apptoggle":()=>toggleApps(season(id)),"logout":()=>logout(),"claim-ok":()=>claimDecision(b.dataset.p,b.dataset.u,true),"claim-no":()=>claimDecision(b.dataset.p,b.dataset.u,false),"unsign":()=>signAction(id,"unsign"),"su-ok":()=>signAction(b.dataset.s,"ok",b.dataset.u),"su-no":()=>signAction(b.dataset.s,"no",b.dataset.u),"unclaim":()=>claimPlayer(id,false),"split-player":()=>splitForm(player(id)),"move-seasons":()=>moveSeasonsForm(player(id)),
    "new-news":()=>newsForm(null,b.dataset.org),"edit-news":()=>newsForm(newsItem(id)),"del-news":()=>delNews(id),
    "new-credit":()=>creditForm(null),"edit-credit":()=>creditForm(TH.credits.find(c=>c.id===id)),"del-credit":()=>delCredit(id),
    "qa-tab":()=>{QA.tab=b.dataset.v;QA.lim=15;render();},"qa-miss":()=>{QA.miss=b.dataset.v;QA.lim=15;render();},"qa-more":()=>{QA.lim+=15;render();},"qa-none":()=>qaNone(id,b.dataset.k),"qa-ignall":()=>qaIgnAll(id),
    "qa-merge":()=>mergeForm(player(id),b.dataset.o),"qa-notsame":()=>qaNotSame(id,b.dataset.o),"qa-ignore":()=>qaIgnore(id,b.dataset.k),
    "ct-fill":()=>ctFill(b.dataset.o,b.dataset.n),
    "share":()=>shareLink(b.dataset.k,id),"restore":()=>restoreLog(id),
    "sc-edit":()=>secretEditor(season(id)),"sc-viewers":()=>scViewers(season(id)),"sc-reveal":()=>scReveal(id,b.dataset.e),"sc-reveal-all":()=>scReveal(id,null),"sc-ask":()=>scAsk(id,true),"sc-unask":()=>scAsk(id,false),
    "admin-view":()=>setAdminView(!S.adminView),"site-edit":()=>{if(window.OCEdit)OCEdit.start();},"clear-examples":clearExamples
  };
  if(A[b.dataset.act])A[b.dataset.act]();
});

init();
})();
