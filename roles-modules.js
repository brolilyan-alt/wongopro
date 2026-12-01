
/* ===================================================================
   Rôles & fonctionnalités configurables (espace Administrateur plateforme)
   - Créer des « responsabilités » (rôles personnalisés) par établissement
   - Activer / désactiver des fonctionnalités par établissement
   - Modifier les droits des rôles standards, sans toucher au code
   =================================================================== */

/* ===================================================================
   FORMULES COMMERCIALES BASIC / MOYEN / PREMIUM
   BASIC  = Organisation + Administration
   MOYEN  = Organisation + Administration + WongoPro Exam
   PREMIUM = toutes les fenêtres / modules
   =================================================================== */
(function(){
window.WGP_FORMULES = {
  basic: {
    id: "basic",
    nom: "BASIC",
    label: "Basic",
    desc: "Organisation et administration",
    long: "Emplois du temps, organisation de l'établissement et administration.",
    color: "#3b82f6",
    features: ["Organisation (emplois du temps, classes, personnel)","Administration (établissement, comptes, documents de base)"],
    groups: ["Organisation","Administration"]
  },
  moyen: {
    id: "moyen",
    nom: "MOYEN",
    label: "Moyen",
    desc: "Organisation, administration et WongoPro Exam",
    long: "BASIC + organisation des examens blancs (WongoPro Exam).",
    color: "#8b5cf6",
    features: ["Organisation","Administration","WongoPro Exam (examens blancs)"],
    groups: ["Organisation","Administration","WongoPro Exam"]
  },
  premium: {
    id: "premium",
    nom: "PREMIUM",
    label: "Premium",
    desc: "Gestion complète de l'établissement",
    long: "Accès à l'ensemble des modules et fenêtres.",
    color: "#d4af37",
    features: ["Toutes les fenêtres : Pilotage, Élèves, Organisation, Pédagogie, Orientation, Vie scolaire, Administration, Finances, WongoPro Exam"],
    groups: null /* toutes */
  }
};

/* Groupes autorisés par formule (null = toutes) */
window.wgpFormuleGroups = function(formuleId){
  const F = WGP_FORMULES[formuleId] || WGP_FORMULES.premium;
  return F.groups; /* null => premium = tout */
};

window.wgpGroupeOfMod = function(mod){
  try{
    if(typeof NAVG!=="undefined" && NAVG[mod]) return NAVG[mod];
  }catch(e){}
  return "Administration";
};

window.wgpFormuleOf = function(id){
  try{ if(typeof loadRegistry==="function") loadRegistry(); }catch(e){}
  const R = (typeof REGISTRY!=="undefined" && REGISTRY) ? REGISTRY : (window.REGISTRY||{});
  const abo = (R.fin && R.fin.abo) ? R.fin.abo : {};
  const f = abo[id] || {};
  let k = (f.formule || f.plan || "").toLowerCase();
  if(!k){
    const e = (R.etabs||[]).find(x=>x.id===id);
    if(e && (e.formule||e.plan)) k = String(e.formule||e.plan).toLowerCase();
  }
  if(!k){
    try{
      const raw = WGPStore.get(typeof REGISTRY_KEY!=="undefined"?REGISTRY_KEY:"wgp_registry");
      const d = raw ? JSON.parse(raw) : null;
      const ab = d && d.fin && d.fin.abo && d.fin.abo[id];
      const ek = d && (d.etabs||[]).find(x=>x.id===id);
      k = ((ab && (ab.formule||ab.plan)) || (ek && (ek.formule||ek.plan)) || "").toLowerCase();
    }catch(e){}
  }
  if(!k) k = "premium";
  return WGP_FORMULES[k] || WGP_FORMULES.premium;
};

window.wgpModAllowedByFormule = function(mod, etabId){
  const eid = etabId || (typeof currentEtabId !== "undefined" ? currentEtabId : null);
  if(!eid) return true;
  const f = wgpFormuleOf(eid);
  if(f.id === "premium" || !f.groups) return true;
  const g = wgpGroupeOfMod(mod);
  return f.groups.indexOf(g) >= 0;
};

window.wgpLockedMods = function(etabId){
  const eid = etabId || (typeof currentEtabId !== "undefined" ? currentEtabId : null);
  if(!eid) return [];
  const f = wgpFormuleOf(eid);
  if(f.id === "premium" || !f.groups) return [];
  const all = [];
  try{
    if(typeof RK0!=="undefined"){
      Object.keys(RK0).forEach(r=>(RK0[r]||[]).forEach(k=>{ if(!all.includes(k)) all.push(k); }));
    }
    if(typeof TT!=="undefined"){
      Object.keys(TT).forEach(k=>{ if(!all.includes(k)) all.push(k); });
    }
  }catch(e){}
  return all.filter(k=>!wgpModAllowedByFormule(k, eid));
};

window.wgpFormuleBadge = function(etabId){
  const eid = etabId || (typeof currentEtabId !== "undefined" ? currentEtabId : null);
  if(!eid) return "";
  try{ if(typeof loadRegistry==="function") loadRegistry(); }catch(e){}
  const ab = ((typeof REGISTRY!=="undefined" && REGISTRY.fin && REGISTRY.fin.abo) ? REGISTRY.fin.abo[eid] : null) || {};
  const f = wgpFormuleOf(eid);
  const fin = ab.fin ? (" · exp. "+(typeof pxD==="function"?pxD(ab.fin):ab.fin)) : "";
  const st = ab.fin && ab.fin < (typeof today==="function"?today():new Date().toISOString().slice(0,10)) ? "expiré" : "actif";
  return `<span class="wgp-formule-badge" title="Formule ${f.nom}${fin}" style="display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:99px;font-size:11px;font-weight:700;background:${f.color}22;color:${f.color};border:1px solid ${f.color}55"><i style="width:7px;height:7px;border-radius:50%;background:${f.color}"></i>${f.nom}${st==="expiré"?" · expiré":""}</span>`;
};
window.wgpLockMsg = "Cette fonctionnalité n'est pas comprise dans la formule actuelle de votre établissement. Veuillez contacter l'administrateur pour faire évoluer votre abonnement.";

/* Compat : anciennes API basées sur listes de modules */
window.wgpFormuleMods = function(formuleId){
  const f = WGP_FORMULES[formuleId] || WGP_FORMULES.premium;
  if(f.id==="premium" || !f.groups){
    const s = new Set();
    try{
      if(typeof TT!=="undefined") Object.keys(TT).forEach(k=>s.add(k));
      if(typeof RK0!=="undefined") Object.keys(RK0).forEach(r=>(RK0[r]||[]).forEach(k=>s.add(k)));
    }catch(e){}
    return Array.from(s);
  }
  const out = [];
  try{
    const keys = typeof TT!=="undefined" ? Object.keys(TT) : [];
    keys.forEach(k=>{ if(f.groups.indexOf(wgpGroupeOfMod(k))>=0) out.push(k); });
  }catch(e){}
  return out;
};
})();

(function(){
const RK0={},RL0=Object.assign({},RL);Object.keys(RK).forEach(k=>RK0[k]=RK[k].slice());
window.ROLEX={custom:{},over:{},off:[],gOff:[]};
const NOT_CUSTOM=["fiche","moi"];            /* écrans liés à un élève / un enseignant précis */
const ALWAYS_ON=[];                   /* tous les modules peuvent être désactivés depuis la plateforme */
const BASES=[["","Aucun profil particulier"],["censeur","Censeur"],["cp","Conseiller pédagogique"],["surv","Surveillant général"],["sg","Secrétaire général"],["eco","Économe / Caissier"],["co","Conseiller d'orientation"]];

const grpOf=k=>NAVG[k]||"Administration";
const allMods=()=>{const s=[];Object.keys(RK0).forEach(r=>RK0[r].forEach(k=>{if(!s.includes(k)&&!NOT_CUSTOM.includes(k))s.push(k)}));return s};
const groupsFor=L=>{const gs=GORD.slice();L.forEach(k=>{if(!gs.includes(grpOf(k)))gs.push(grpOf(k))});return gs.map(g=>({g,items:L.filter(k=>grpOf(k)===g)})).filter(x=>x.items.length)};

function setRolex(r){r=r||{};ROLEX.custom=r.custom&&typeof r.custom==="object"?r.custom:{};ROLEX.over=r.over&&typeof r.over==="object"?r.over:{};ROLEX.off=Array.isArray(r.off)?r.off:[];ROLEX.gOff=Array.isArray(r.gOff)?r.gOff:[];rolesApply()}
function rolesApply(){
 Object.keys(RK).forEach(r=>{if(!(r in RK0))delete RK[r]});
 Object.keys(MENU).forEach(r=>{if(!(r in RK0))delete MENU[r]});
 Object.keys(RL).forEach(r=>{if(!(r in RL0))delete RL[r]});
 Object.keys(RK0).forEach(r=>{RK[r]=(ROLEX.over[r]||RK0[r]).slice()});
 Object.keys(ROLEX.custom).forEach(id=>{const c=ROLEX.custom[id];RK[id]=(c.mods||[]).slice();RL[id]=c.nom||id});
 if(!RK.direction.includes("users"))RK.direction.push("users");
 const modOff=k=>ROLEX.off.includes(k)||(ROLEX.gOff||[]).includes(grpOf(k));
 /* Filtre formule commerciale (plafond) + désactivations admin */
 const formOff=k=>{
   try{
     if(typeof currentEtabId==="undefined"||!currentEtabId) return false;
     if(typeof wgpModAllowedByFormule==="function" && !wgpModAllowedByFormule(k, currentEtabId)) return true;
   }catch(e){}
   return false;
 };
 Object.keys(RK).forEach(r=>{
   RK[r]=RK[r].filter(k=>(!modOff(k)&&!formOff(k))||ALWAYS_ON.includes(k)&&r==="direction");
   MENU[r]=RK[r].map(k=>[k,TT[k]||k]);
 });
}
window.customRoleIds=()=>Object.keys(ROLEX.custom);
window.rolesApply=rolesApply;

/* --- persistance avec les données de chaque établissement --- */
const _snap=Store.snap,_apply=Store.apply;
Store.snap=function(){const d=_snap.call(this);d.ROLEX=ROLEX;return d};
Store.apply=function(d){_apply.call(this,d);setRolex(d&&d.ROLEX)};
const _rbd=resetBusinessData;resetBusinessData=function(){window.__edtSig=null;_rbd();setRolex(null)};

/* --- connexion : un rôle personnalisé peut « se comporter comme » un profil standard --- */
const _login=login,_logout=logout;
login=function(){rolesApply();const c=ROLEX.custom[role];
 if(c&&c.base&&RK0[c.base]){const b=c.base;RK[b]=RK[role].slice();MENU[b]=MENU[role];RL[b]=c.nom;role=b}
 _login()};
logout=function(){_logout();rolesApply()};

/* --- lecture / écriture des réglages d'un établissement depuis l'espace plateforme --- */
function rxRead(id){let d=null;try{d=JSON.parse(WGPStore.get(etabKey(id))||"null")}catch(e){}
 const r=(d&&d.ROLEX)||{};return{R:{custom:r.custom||{},over:r.over||{},off:r.off||[],gOff:Array.isArray(r.gOff)?r.gOff:[]},users:(d&&Array.isArray(d.USERS))?d.USERS:[],ok:!!d}}
function rxWrite(id,R){const ok=platPatchEtab(id,d=>{d.ROLEX=R});if(!ok){toast("Données de l'espace introuvables");return false}
 if(id===currentEtabId)setRolex(R);return true}
const rxEid=D=>{if(!D.some(x=>x.id===PSX.re))PSX.re=D.length?D[0].id:null;return PSX.re};
const rxCount=(users,r)=>users.filter(u=>u.role===r).length;
const rxName=(R,r)=>R.custom[r]?R.custom[r].nom:(RL0[r]||r);
const rxMods=(R,r)=>R.custom[r]?(R.custom[r].mods||[]):(R.over[r]||RK0[r]||[]);
const rxGOff=(R,g)=>(R.gOff||[]).includes(g);
const rxModOn=(R,k)=>!R.off.includes(k)&&!rxGOff(R,grpOf(k));

document.head.insertAdjacentHTML("beforeend",`<style>
#plat .rx-grp{margin:10px 0 4px;font-weight:700;color:#0b1f4d;font-size:13.5px}
#plat .rx-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:4px 14px}
#plat .rx-ck{display:flex;gap:7px;align-items:flex-start;font-size:13.5px;padding:4px 2px;cursor:pointer}
#plat .rx-ck input{margin-top:3px}
#plat .rx-ck.rx-off{opacity:.45}
#plat .rx-tag{display:inline-block;padding:1px 8px;border-radius:99px;font-size:11px;font-weight:700;background:#eef2fb;color:#0b1f4d}
#plat .rx-tag.c{background:#fff4cc;color:#7a5b00}
#plat .rx-note{background:#f7f9fe;border:1px solid #dde3f0;border-radius:8px;padding:9px 12px;font-size:13px;color:#445;margin:8px 0}
#plat .rx-tools,#plat .rx-role-tools{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 14px;padding:12px;background:#f7f9fd;border:1px solid #e7ecf4;border-radius:12px}
#plat .rx-search{display:flex;align-items:center;gap:8px;flex:1;min-width:210px;background:#fff;border:1px solid #dce4ef;border-radius:9px;padding:0 11px;min-height:39px;color:#9a741e}
#plat .rx-search input{border:0!important;outline:0!important;box-shadow:none!important;background:transparent!important;width:100%;min-width:0;padding:9px 0!important;color:#17294d;font-size:12px}
#plat .rx-tools select,#plat .rx-role-tools select{min-height:39px;padding:8px 11px;border:1px solid #dce4ef;border-radius:9px;background:#fff;color:#334663;font-size:11.5px;min-width:170px}
#plat .rx-tool-hint{font-size:10.5px;color:#7f8ba0;width:100%;padding-left:3px}
#plat .rx-module[hidden],#plat .rx-module-group[hidden],#plat .rx-table tr[hidden]{display:none!important}
#plat .rx-module{min-height:45px;padding:9px 11px}#plat .rx-module:hover{border-color:#c9d6e9;box-shadow:0 3px 10px #10244b0a;transform:translateY(-1px)}
#plat .rx-module:focus-within,#plat .rx-search:focus-within{outline:2px solid #d4af37;outline-offset:2px}
#plat .rx-table tbody tr:hover{background:#fafbfd}
#plat .rx-btn-edit:hover,#plat .rx-icon-btn:hover{border-color:#d4af37;background:#fffaf0}
#plat .rx-create-fields input:focus,#plat .rx-create-fields select:focus,#plat .rx-scope select:focus,#plat .rx-tools select:focus,#plat .rx-role-tools select:focus{outline:2px solid #d4af37;outline-offset:1px}
@media(max-width:600px){#plat .rx-tools,#plat .rx-role-tools{align-items:stretch}#plat .rx-tools select,#plat .rx-role-tools select{width:100%}#plat .rx-search{min-width:100%}#plat .rx-tool-hint{line-height:1.45}}
</style>`);

const ck=(k,checked,dis,off)=>`<label class="rx-ck${off?" rx-off":""}" title="${(RDS[k]||"").replace(/"/g,"")}"><input type="checkbox" value="${k}" ${checked?"checked":""} ${dis?"disabled":""}><span>${RIC[k]||"▫️"} ${TT[k]||k}${off?" <i>(désactivée pour l'espace)</i>":""}</span></label>`;

PVX.roles=D=>{
 if(!D.length)return`<div class="rx-empty"><div class="rx-empty-ic">🏫</div><h3>Aucun établissement actif</h3><p>Créez d'abord un espace établissement pour configurer ses rôles et ses fonctionnalités.</p></div>`;
 const eid=rxEid(D),e=D.find(x=>x.id===eid),{R,users}=rxRead(eid),mods=allMods();
 const bi=Object.keys(RK0).concat(Object.keys(R.custom)),rr=PSX.rr&&bi.includes(PSX.rr)?PSX.rr:null;
 const active=mods.filter(k=>rxModOn(R,k)).length;
 const customCount=Object.keys(R.custom).length;
 let h=`<section class="rx-hero"><div><div class="rx-eyebrow">CENTRE DE CONTRÔLE · ACCÈS ET FONCTIONNALITÉS</div><h1>Rôles &amp; modules</h1><p>Organisez les accès de chaque établissement et adaptez WonGoPro à son fonctionnement.</p></div><div class="rx-hero-mark">◈</div></section>
 <section class="rx-scope"><div class="rx-scope-icon">🏫</div><div class="rx-scope-label"><b>Établissement concerné</b><span>Les réglages sont indépendants pour chaque espace.</span></div><select aria-label="Choisir un établissement" onchange="rxPick(this.value)">${D.map(x=>`<option value="${x.id}" ${x.id===eid?"selected":""}>${x.nom}${x.ville?" — "+x.ville:""}</option>`).join("")}</select><span class="rx-scope-status"><i></i> Configuration locale</span></section>
 <section class="rx-stats"><article><span class="rx-stat-icon blue">▦</span><div><small>Modules disponibles</small><strong>${mods.length}</strong><em>${active} activé(s)</em></div></article><article><span class="rx-stat-icon gold">◈</span><div><small>Profils de responsabilité</small><strong>${bi.length}</strong><em>${customCount} personnalisé(s)</em></div></article><article><span class="rx-stat-icon green">♙</span><div><small>Comptes utilisateurs</small><strong>${users.length}</strong><em>Dans cet établissement</em></div></article></section>
 <section class="rx-section-head"><div><span class="rx-kicker">01 / FONCTIONNALITÉS</span><h2>Modules de l’établissement</h2><p>Activez ou désactivez une fenêtre entière (Pilotage, Pédagogie, Administration…) en un clic, ou affinez chaque fonctionnalité individuellement. Les réglages individuels sont conservés.</p></div><div class="rx-head-actions"><button class="rx-btn-light" onclick="rxAllMods(true)">Tout activer</button><button class="rx-btn-outline" onclick="rxAllMods(false)">Tout désactiver</button></div></section>
 <div class="rx-tools"><label class="rx-search"><span>⌕</span><input type="search" placeholder="Rechercher un module…" oninput="rxFilterModules()"></label><select id="rx_mod_filter" onchange="rxFilterModules()"><option value="all">Tous les modules</option><option value="on">Modules activés</option><option value="off">Modules désactivés</option></select><span class="rx-tool-hint">Astuce : utilisez la recherche pour retrouver rapidement une fonctionnalité.</span></div>
 <div class="rx-module-groups">${groupsFor(mods).map(x=>{const gOn=!rxGOff(R,x.g);const indOn=x.items.filter(k=>!R.off.includes(k)).length;const effOn=gOn?indOn:0;return`<section class="rx-module-group ${gOn?"":"is-g-off"}"><div class="rx-group-title"><span class="rx-group-icon">${GIC[x.g]||"▦"}</span><div><b>${x.g}</b><small>${effOn} / ${x.items.length} actifs${gOn?"":" · fenêtre désactivée"}</small></div><div class="rx-group-toggle"><span class="rx-g-status ${gOn?"on":"off"}">${gOn?"ACTIF":"DÉSACTIVÉ"}</span><label class="rx-g-switch" title="${gOn?"Désactiver toute la fenêtre "+x.g:"Réactiver la fenêtre "+x.g}"><input type="checkbox" ${gOn?"checked":""} onchange="rxToggleGroup('${x.g}',this.checked)"><span class="rx-switch rx-switch-lg"></span></label></div></div><div class="rx-module-grid">${x.items.map(k=>{const ind=!R.off.includes(k);return`<label class="rx-module ${ind?"is-on":"is-off"}${gOn?"":" g-dim"}" title="${(RDS[k]||"").replace(/"/g,"&quot;")}"><span class="rx-module-emoji">${RIC[k]||"◈"}</span><span class="rx-module-name">${TT[k]||k}</span><input type="checkbox" ${ind?"checked":""} onchange="rxToggleMod('${k}',this.checked)"><span class="rx-switch"></span></label>`}).join("")}</div></section>`}).join("")}</div>
 <section class="rx-section-head rx-role-head"><div><span class="rx-kicker">02 / RESPONSABILITÉS</span><h2>Profils et droits d’accès</h2><p>Consultez les profils existants, ajustez leurs modules ou créez une responsabilité sur mesure.</p></div><div class="rx-role-summary"><b>${bi.length}</b><span>profils configurés</span></div></section>
 <section class="rx-role-panel"><div class="rx-table-top"><div><b>Profils de cet établissement</b><span>Les sessions ouvertes sur cet appareil sont mises à jour aussitôt ; sur un autre appareil, les droits s’appliquent à la prochaine connexion.</span></div><span class="rx-count-pill">${users.length} compte(s)</span></div><div class="rx-role-tools"><label class="rx-search"><span>⌕</span><input type="search" placeholder="Rechercher un profil…" oninput="rxFilterRoles()"></label><select id="rx_role_filter" onchange="rxFilterRoles()"><option value="all">Tous les profils</option><option value="standard">Profils standards</option><option value="changed">Profils modifiés</option><option value="custom">Profils personnalisés</option></select></div><div class="rx-table-wrap"><table class="rx-table"><thead><tr><th>Responsabilité</th><th>Type</th><th>Modules accessibles</th><th>Comptes associés</th><th>Gestion</th></tr></thead><tbody>${bi.map(r=>{const c=!!R.custom[r],ov=!c&&!!R.over[r],n=rxMods(R,r).filter(k=>rxModOn(R,k)).length;return`<tr data-role-name="${rxName(R,r).toLowerCase()}" data-role-type="${c?"custom":ov?"changed":"standard"}"><td><div class="rx-role-name"><span class="rx-role-avatar">${(rxName(R,r)||"?").trim().charAt(0).toUpperCase()}</span><div><b>${rxName(R,r)}</b>${c&&R.custom[r].base?`<small>Profil de comportement : ${RL0[R.custom[r].base]||R.custom[r].base}</small>`:""}</div></div></td><td><span class="rx-type ${c?"custom":ov?"changed":"standard"}">${c?"Personnalisé":ov?"Modifié":"Standard"}</span></td><td><b class="rx-number">${n}</b><span class="rx-muted"> / ${mods.length}</span></td><td><span class="rx-users">♙ &nbsp;${rxCount(users,r)}</span></td><td class="rx-actions"><button class="rx-btn-edit" onclick="rxEdit('${r}')">Configurer <span>→</span></button>${c?`<button class="rx-icon-btn" title="Supprimer le profil" onclick="rxDel('${r}')">⌫</button>`:ov?`<button class="rx-icon-btn" title="Rétablir les droits standards" onclick="rxReset('${r}')">↺</button>`:""}</td></tr>`}).join("")}</tbody></table></div></section>
 <section class="rx-create"><div class="rx-create-title"><span class="rx-create-icon">＋</span><div><h3>Créer un profil personnalisé</h3><p>Ajoutez une responsabilité adaptée à l’organisation de l’établissement.</p></div></div><div class="rx-create-fields"><label>Nom de la responsabilité<input id="rx_nom" placeholder="Ex. Intendant, Bibliothécaire, Infirmière…"></label><label>S’inspirer des droits de<select id="rx_from"><option value="">— Aucun profil —</option>${bi.map(r=>`<option value="${r}">${rxName(R,r)}</option>`).join("")}</select></label><label>Profil de comportement<select id="rx_base">${BASES.map(([v,n])=>`<option value="${v}">${n}</option>`).join("")}</select></label><button class="rx-btn-create" onclick="rxCreate()">Créer le profil <span>＋</span></button></div><div class="rx-info"><span>ⓘ</span><p><b>À savoir :</b> les cases définissent les modules visibles. Certaines opérations sensibles (encaissement, modification de fiches, pointage…) restent liées au profil de comportement sélectionné.</p></div></section>`;
 if(rr){const c=R.custom[rr],locked=rr==="parent",cur=rxMods(R,rr),cand=c?mods:mods.concat((RK0[rr]||[]).filter(k=>!mods.includes(k)));
  h+=`<section class="rx-editor" id="rx_ed"><div class="rx-editor-head"><div><span class="rx-kicker">CONFIGURATION DU PROFIL</span><h2>${rxName(R,rr)}</h2><p>Choisissez les modules auxquels cette responsabilité peut accéder.</p></div><button class="rx-close" onclick="PSX.rr=null;platDraw()">✕</button></div>${locked?`<div class="rx-info"><span>ⓘ</span><p>Le profil Parent est lié à l’élève de chaque famille : ses droits ne se modifient pas ici.</p></div>`:""}${c?`<div class="rx-create-fields rx-edit-fields"><label>Nom du profil<input id="rx_en" value="${String(c.nom).replace(/&/g,"&amp;").replace(/"/g,"&quot;")}"></label><label>Profil de comportement<select id="rx_eb">${BASES.map(([v,n])=>`<option value="${v}" ${v===(c.base||"")?"selected":""}>${n}</option>`).join("")}</select></label></div>`:""}${groupsFor(cand).map(x=>{const gOff=rxGOff(R,x.g);return`<div class="rx-edit-group${gOff?" rx-g-off":""}"><div class="rx-grp">${GIC[x.g]||"•"} ${x.g}${gOff?' <span class="rx-tag" style="background:#fde4e4;color:#9b1c1c">Fenêtre désactivée</span>':""}</div><div class="rx-grid">${x.items.map(k=>ck(k,cur.includes(k),locked||(rr==="direction"&&k==="users"),R.off.includes(k)||gOff)).join("")}</div></div>`}).join("")}<div class="rx-editor-actions">${locked?"":`<button class="rx-btn-create" onclick="rxSave('${rr}')">Enregistrer les droits</button>`}<button class="rx-btn-light" onclick="PSX.rr=null;platDraw()">Fermer</button></div></section>`}
 return h};

window.rxFilterModules=()=>{const q=(document.querySelector("#plat .rx-tools input")?.value||"").toLocaleLowerCase("fr"),f=document.getElementById("rx_mod_filter")?.value||"all";document.querySelectorAll("#plat .rx-module-group").forEach(g=>{let n=0;g.querySelectorAll(".rx-module").forEach(m=>{const name=(m.querySelector(".rx-module-name")?.textContent||"").toLocaleLowerCase("fr"),on=m.classList.contains("is-on"),ok=name.includes(q)&&(f==="all"||(f==="on"&&on)||(f==="off"&&!on));m.hidden=!ok;if(ok)n++});g.hidden=n===0})};
window.rxFilterRoles=()=>{const box=document.querySelector("#plat .rx-role-tools input"),q=(box?.value||"").toLocaleLowerCase("fr"),f=document.getElementById("rx_role_filter")?.value||"all";document.querySelectorAll("#plat .rx-table tbody tr").forEach(r=>{r.hidden=!( (r.dataset.roleName||"").includes(q) && (f==="all"||(r.dataset.roleType||"")===f) )})};
window.rxPick=id=>{PSX.re=id;PSX.rr=null;platDraw()};
window.rxEdit=r=>{PSX.rr=r;platDraw();const el=document.getElementById("rx_ed");if(el)el.scrollIntoView({behavior:"smooth",block:"start"})};
window.rxToggleMod=(k,on)=>{const id=PSX.re,{R}=rxRead(id);R.off=R.off.filter(x=>x!==k);if(!on)R.off.push(k);if(rxWrite(id,R))toast((TT[k]||k)+(on?" activée":" désactivée")+" pour cet espace");platDraw()};
window.rxToggleGroup=(g,on)=>{const id=PSX.re,{R}=rxRead(id);R.gOff=Array.isArray(R.gOff)?R.gOff:[];R.gOff=R.gOff.filter(x=>x!==g);if(!on)R.gOff.push(g);if(rxWrite(id,R))toast("Fenêtre « "+g+" » "+(on?"réactivée":"désactivée")+(on?" — les réglages individuels sont conservés":" pour tous les profils"));platDraw()};
window.rxAllMods=on=>{const id=PSX.re,{R}=rxRead(id);if(on){R.off=[];R.gOff=[]}else{R.off=allMods().slice();R.gOff=groupsFor(allMods()).map(x=>x.g)}if(rxWrite(id,R))toast(on?"Toutes les fonctionnalités et fenêtres activées":"Toutes les fenêtres désactivées");platDraw()};
window.rxCreate=()=>{const id=PSX.re,{R}=rxRead(id),nom=clean($("rx_nom").value),from=$("rx_from").value,base=$("rx_base").value;
 if(nom.length<2){toast("Donnez un nom à la responsabilité");return}
 if(Object.keys(RK0).concat(Object.keys(R.custom)).some(r=>rxName(R,r).toLowerCase()===nom.toLowerCase())){toast("Ce nom existe déjà");return}
 let rid="r_"+nom.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"_").replace(/^_|_$/g,"").slice(0,24),i=2;const b0=rid;while(rid in RK0||R.custom[rid])rid=b0+"_"+i++;
 const start=from?rxMods(R,from).filter(k=>!NOT_CUSTOM.includes(k)):["verif"].filter(k=>allMods().includes(k));
 R.custom[rid]={nom,base,mods:start.slice()};if(rxWrite(id,R)){PSX.rr=rid;toast("Responsabilité « "+nom+" » créée : cochez ses droits puis enregistrez");platDraw()}};
window.rxSave=r=>{const id=PSX.re,{R}=rxRead(id),box=document.getElementById("rx_ed");if(!box)return;
 const L=[...box.querySelectorAll('input[type=checkbox]')].filter(x=>x.checked).map(x=>x.value);
 if(r==="direction"&&!L.includes("users"))L.push("users");
 const order=allMods().concat(RK0[r]||[]);L.sort((a,b)=>order.indexOf(a)-order.indexOf(b));
 if(R.custom[r]){const nom=clean($("rx_en").value);if(nom.length<2){toast("Donnez un nom à la responsabilité");return}R.custom[r].nom=nom;R.custom[r].base=$("rx_eb").value;R.custom[r].mods=L}
 else{const a=L.slice().sort().join(),b=(RK0[r]||[]).slice().sort().join();if(a===b)delete R.over[r];else R.over[r]=L}
 if(rxWrite(id,R)){toast("Droits enregistrés");platDraw()}};
window.rxDel=r=>{const id=PSX.re,{R,users}=rxRead(id);if(rxCount(users,r)){toast("Impossible : "+rxCount(users,r)+" compte(s) utilisent cette responsabilité. Réattribuez-les d'abord.");return}
 if(!confirm("Supprimer la responsabilité « "+rxName(R,r)+" » ?"))return;delete R.custom[r];if(PSX.rr===r)PSX.rr=null;if(rxWrite(id,R)){toast("Responsabilité supprimée");platDraw()}};
window.rxReset=r=>{const id=PSX.re,{R}=rxRead(id);if(!confirm("Rétablir les droits standard de « "+rxName(R,r)+" » ?"))return;delete R.over[r];if(rxWrite(id,R)){toast("Droits standard rétablis");platDraw()}};




/* Premium Roles & Modules workspace */
document.head.insertAdjacentHTML("beforeend",`<style>
#plat .rx-hero{display:flex;align-items:center;justify-content:space-between;gap:20px;padding:27px 30px;margin:0 0 17px;border-radius:18px;background:linear-gradient(112deg,#0b1f4d 0%,#142f68 68%,#1d427e 100%);color:#fff;box-shadow:0 12px 28px #0b1f4d20;overflow:hidden}
#plat .rx-eyebrow,#plat .rx-kicker{font-size:10px;font-weight:800;letter-spacing:1.35px;color:#c69f39}
#plat .rx-hero h1{font-size:26px;line-height:1.2;margin:8px 0 7px;color:#fff;font-weight:800}
#plat .rx-hero p{margin:0;color:#d5deef;font-size:13px;max-width:600px}
#plat .rx-hero-mark{width:68px;height:68px;display:grid;place-items:center;border:1px solid #ffffff38;border-radius:20px;color:#e0bd62;font-size:42px;background:#ffffff0c}
#plat .rx-scope{display:flex;align-items:center;gap:13px;background:#fff;border:1px solid #e2e8f2;border-radius:14px;padding:13px 16px;margin-bottom:15px;box-shadow:0 3px 12px #10244b08}
#plat .rx-scope-icon{width:40px;height:40px;border-radius:12px;background:#edf2fb;display:grid;place-items:center;font-size:19px}
#plat .rx-scope-label{display:flex;flex-direction:column;gap:3px;min-width:170px;flex:1}#plat .rx-scope-label b{font-size:13px;color:#17294d}#plat .rx-scope-label span{font-size:11px;color:#7b879b}
#plat .rx-scope select{min-width:230px;max-width:380px;padding:10px 12px;border:1px solid #dbe2ee;border-radius:9px;background:#fbfcff;color:#17294d;font-weight:650}
#plat .rx-scope-status{font-size:11px;color:#55705e;white-space:nowrap}#plat .rx-scope-status i{display:inline-block;width:7px;height:7px;border-radius:50%;background:#25a36f;margin-right:5px}
#plat .rx-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:13px;margin-bottom:25px}
#plat .rx-stats article{display:flex;align-items:center;gap:13px;background:#fff;border:1px solid #e5eaf2;border-radius:13px;padding:15px 17px;box-shadow:0 3px 12px #10244b06}
#plat .rx-stat-icon{width:39px;height:39px;flex:none;border-radius:11px;display:grid;place-items:center;font-size:19px}.rx-stat-icon.blue{background:#eaf0ff;color:#315ca8}.rx-stat-icon.gold{background:#fff6df;color:#9b7419}.rx-stat-icon.green{background:#e8f7ef;color:#24855b}
#plat .rx-stats article div{display:grid;grid-template-columns:auto auto;align-items:baseline;column-gap:8px}#plat .rx-stats small{grid-column:1/-1;color:#78849a;font-size:11px}#plat .rx-stats strong{font-size:23px;color:#12264d;line-height:1.3}#plat .rx-stats em{font-size:10px;font-style:normal;color:#7e899b}
#plat .rx-section-head{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;margin:8px 0 13px}#plat .rx-section-head h2{font-size:19px;color:#10244b;margin:5px 0 4px}#plat .rx-section-head p{font-size:12px;color:#778399;margin:0;max-width:640px}
#plat .rx-head-actions{display:flex;gap:8px;flex-wrap:wrap}#plat .rx-btn-light,#plat .rx-btn-outline,#plat .rx-btn-create{border:0;border-radius:9px;padding:10px 14px;font-weight:700;font-size:11.5px;cursor:pointer;transition:.18s}
#plat .rx-btn-light{background:#edf2fa;color:#18345f}#plat .rx-btn-outline{background:#fff;border:1px solid #dce3ee;color:#53627b}#plat .rx-btn-create{background:#0b1f4d;color:#fff;box-shadow:0 4px 10px #0b1f4d20}#plat .rx-btn-light:hover,#plat .rx-btn-outline:hover,#plat .rx-btn-create:hover{transform:translateY(-1px);filter:brightness(.97)}
#plat .rx-module-groups{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:13px;margin-bottom:26px}
#plat .rx-module-group{background:#fff;border:1px solid #e4e9f1;border-radius:13px;padding:14px 15px;min-width:0}
#plat .rx-group-title{display:flex;align-items:center;gap:10px;padding-bottom:11px;border-bottom:1px solid #edf0f5;margin-bottom:9px}#plat .rx-group-icon{width:32px;height:32px;border-radius:9px;background:#f1f4fa;color:#254777;display:grid;place-items:center;font-size:16px}#plat .rx-group-title div{display:flex;flex-direction:column;gap:2px}#plat .rx-group-title b{font-size:12.5px;color:#1a2d50}#plat .rx-group-title small{font-size:10px;color:#8a95a7}
#plat .rx-module-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
#plat .rx-module{position:relative;display:flex;align-items:center;gap:8px;min-height:39px;padding:7px 9px;border:1px solid #edf0f5;border-radius:9px;cursor:pointer;transition:.15s;background:#fbfcfe}
#plat .rx-module.is-on{border-color:#dce9df;background:#fbfefc}#plat .rx-module.is-off{opacity:.68;background:#f7f8fa}
#plat .rx-module-emoji{font-size:14px;flex:none}#plat .rx-module-name{font-size:11px;color:#34435c;line-height:1.25;flex:1}#plat .rx-module input{position:absolute;opacity:0;width:1px;height:1px}
#plat .rx-switch{width:28px;height:16px;border-radius:99px;background:#cbd2de;position:relative;flex:none;transition:.2s}#plat .rx-switch:after{content:"";position:absolute;top:2px;left:2px;width:12px;height:12px;border-radius:50%;background:white;box-shadow:0 1px 3px #0002;transition:.2s}#plat .rx-module input:checked+.rx-switch{background:#26966b}#plat .rx-module input:checked+.rx-switch:after{left:14px}#plat .rx-module input:disabled+.rx-switch{opacity:.5}
#plat .rx-role-head{margin-top:25px}#plat .rx-role-summary{display:flex;align-items:center;gap:8px;background:#fff7e5;border:1px solid #f1e2b8;border-radius:10px;padding:9px 13px;color:#80631e;font-size:11px}#plat .rx-role-summary b{font-size:20px;color:#6f5316}
#plat .rx-role-panel{background:#fff;border:1px solid #e4e9f1;border-radius:14px;overflow:hidden;box-shadow:0 4px 15px #10244b07;margin-bottom:17px}
#plat .rx-table-top{display:flex;align-items:center;justify-content:space-between;padding:15px 17px;border-bottom:1px solid #edf0f5}#plat .rx-table-top div{display:flex;flex-direction:column;gap:3px}#plat .rx-table-top b{font-size:13px;color:#17294d}#plat .rx-table-top span{font-size:10.5px;color:#8994a6}#plat .rx-count-pill{background:#f0f3f9;color:#596a84;padding:6px 9px;border-radius:99px;font-weight:700}
#plat .rx-table-wrap{overflow:auto}#plat .rx-table{width:100%;border-collapse:collapse;min-width:700px}#plat .rx-table th{text-align:left;background:#f8f9fc;color:#778399;font-size:10px;text-transform:uppercase;letter-spacing:.55px;padding:11px 13px;font-weight:800}#plat .rx-table td{padding:11px 13px;border-top:1px solid #f0f2f6;color:#34435c;font-size:11.5px}#plat .rx-role-name{display:flex;align-items:center;gap:9px}#plat .rx-role-avatar{width:30px;height:30px;display:grid;place-items:center;border-radius:9px;background:#edf2fb;color:#244778;font-weight:800;font-size:12px}#plat .rx-role-name div{display:flex;flex-direction:column;gap:2px}#plat .rx-role-name b{font-size:11.5px;color:#1a2d50}#plat .rx-role-name small{font-size:9.5px;color:#8a95a7}
#plat .rx-type{display:inline-block;border-radius:99px;padding:5px 8px;font-size:9.5px;font-weight:750}#plat .rx-type.standard{background:#edf2fa;color:#536681}#plat .rx-type.changed{background:#fff3d8;color:#8b6817}#plat .rx-type.custom{background:#e8f6ef;color:#287a55}#plat .rx-number{color:#1c3157}#plat .rx-muted{color:#9aa4b3}#plat .rx-users{color:#697991}#plat .rx-actions{white-space:nowrap}#plat .rx-btn-edit{border:1px solid #dce4f0;background:#fff;border-radius:7px;padding:7px 9px;color:#193968;font-size:10.5px;font-weight:750;cursor:pointer}#plat .rx-btn-edit span{color:#b18a2b;margin-left:4px}#plat .rx-icon-btn{margin-left:5px;width:28px;height:28px;border:1px solid #e4e8ef;border-radius:7px;background:#fff;color:#718096;cursor:pointer}
#plat .rx-create{background:linear-gradient(120deg,#fff 0%,#fbfcff 100%);border:1px solid #e2e8f2;border-radius:14px;padding:17px;margin:17px 0}#plat .rx-create-title{display:flex;align-items:center;gap:11px;margin-bottom:14px}#plat .rx-create-icon{width:36px;height:36px;display:grid;place-items:center;background:#fff5dc;color:#9a741e;border-radius:10px;font-size:20px}#plat .rx-create-title h3{margin:0 0 3px;color:#14294f;font-size:14px}#plat .rx-create-title p{margin:0;color:#8993a4;font-size:10.5px}
#plat .rx-create-fields{display:grid;grid-template-columns:1.25fr 1fr 1fr auto;align-items:end;gap:10px}#plat .rx-create-fields label{display:flex;flex-direction:column;gap:6px;font-size:10.5px;font-weight:750;color:#56647a}#plat .rx-create-fields input,#plat .rx-create-fields select{width:100%;min-width:0;padding:10px 11px;border:1px solid #dfe5ee;border-radius:8px;background:#fff;color:#263957;font-size:11.5px}#plat .rx-info{display:flex;gap:9px;align-items:flex-start;background:#f3f6fb;border:1px solid #e3eaf4;border-radius:9px;padding:9px 11px;margin-top:13px;color:#63718a}#plat .rx-info>span{color:#a17b24;font-size:15px}#plat .rx-info p{margin:0;font-size:10.5px;line-height:1.5}
#plat .rx-editor{background:#fff;border:1px solid #dbe3ef;border-radius:14px;padding:18px;margin-top:18px;box-shadow:0 8px 24px #10244b0d}#plat .rx-editor-head{display:flex;justify-content:space-between;gap:15px;align-items:flex-start;margin-bottom:14px}#plat .rx-editor-head h2{font-size:18px;color:#14294f;margin:5px 0}#plat .rx-editor-head p{margin:0;color:#7c899d;font-size:11px}#plat .rx-close{border:0;background:#f0f3f8;border-radius:8px;width:31px;height:31px;color:#53627b;cursor:pointer}#plat .rx-edit-group{border:1px solid #edf0f5;border-radius:10px;padding:10px 13px;margin:9px 0}#plat .rx-edit-fields{grid-template-columns:1fr 1fr;margin:13px 0}#plat .rx-editor-actions{display:flex;gap:8px;margin-top:15px;padding-top:13px;border-top:1px solid #edf0f5}#plat .rx-empty{background:#fff;border:1px solid #e4e9f1;border-radius:14px;padding:35px;text-align:center;color:#778399}#plat .rx-empty-ic{font-size:32px}#plat .rx-empty h3{color:#1a2d50;margin:8px 0}#plat .rx-empty p{font-size:12px}

#plat .rx-group-title{justify-content:space-between}
#plat .rx-group-toggle{display:flex;align-items:center;gap:10px;margin-left:auto;flex:none}
#plat .rx-g-status{font-size:9.5px;font-weight:800;letter-spacing:.6px;padding:4px 8px;border-radius:99px}
#plat .rx-g-status.on{background:#e8f7ef;color:#1a7a4c}
#plat .rx-g-status.off{background:#fde8e8;color:#b42318}
#plat .rx-g-switch{display:flex;align-items:center;cursor:pointer;position:relative}
#plat .rx-g-switch input{position:absolute;opacity:0;width:1px;height:1px}
#plat .rx-switch-lg{width:36px;height:20px}
#plat .rx-switch-lg:after{width:16px;height:16px;top:2px;left:2px}
#plat .rx-g-switch input:checked+.rx-switch-lg{background:#26966b}
#plat .rx-g-switch input:checked+.rx-switch-lg:after{left:18px}
#plat .rx-module-group.is-g-off{border-color:#f0c9c9;background:linear-gradient(180deg,#fffafa,#f7f7f8)}
#plat .rx-module-group.is-g-off .rx-group-title{border-bottom-color:#f0d0d0}
#plat .rx-module-group.is-g-off .rx-group-icon{background:#fde8e8;color:#b42318}
#plat .rx-module-group.is-g-off .rx-group-title b{color:#7a2e2e}
#plat .rx-module.g-dim{opacity:.42}
#plat .rx-edit-group.rx-g-off{opacity:.72;border-color:#f0c9c9}
@media(max-width:900px){#plat .rx-module-groups{grid-template-columns:1fr}#plat .rx-create-fields{grid-template-columns:1fr 1fr}#plat .rx-scope{flex-wrap:wrap}#plat .rx-scope select{flex:1}}
@media(max-width:600px){#plat .rx-hero{padding:20px}.rx-hero-mark{display:none}#plat .rx-stats{grid-template-columns:1fr}#plat .rx-section-head{align-items:flex-start;flex-direction:column}#plat .rx-module-grid{grid-template-columns:1fr}#plat .rx-create-fields,#plat .rx-edit-fields{grid-template-columns:1fr}#plat .rx-scope-label{min-width:calc(100% - 60px)}#plat .rx-scope select{min-width:100%;max-width:100%}#plat .rx-scope-status{margin-left:52px}}
</style>`);

/* --- Synchronisation en direct : si la plateforme modifie les droits de l'établissement ouvert dans un autre onglet,
   la session ouverte les applique aussitôt (et ne les écrase plus à sa prochaine sauvegarde). --- */
function rxSync(){
 if(!currentEtabId)return;
 let d=null;try{d=JSON.parse(WGPStore.get(etabKey(currentEtabId))||"null")}catch(e){return}
 const r=d&&d.ROLEX;if(!r||typeof r!=="object")return;
 if(JSON.stringify(r)===JSON.stringify(ROLEX))return;
 setRolex(r);
 if(role&&me){
  const c=ROLEX.custom[me.role];
  if(c&&c.base&&RK0[c.base]){const b=c.base;RK[b]=(RK[me.role]||[]).slice();MENU[b]=MENU[me.role]||[];RL[b]=c.nom}
  try{const a=$("app");if(a&&!a.hidden){draw();toast("Les droits de cet établissement ont été mis à jour")}}catch(e){}
 }
}
window.addEventListener("storage",e=>{try{if(currentEtabId&&e.key===etabKey(currentEtabId))rxSync()}catch(x){}});
window.addEventListener("focus",()=>{try{rxSync()}catch(x){}});

rolesApply();
})();
