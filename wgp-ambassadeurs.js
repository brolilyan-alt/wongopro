/* =====================================================================
   WonGoPro · MODULE AMBASSADEURS  (chargé par index.html, après wgp-supabase.js)
   - Capture du lien d'affiliation (?ref=AMB001) et rattachement définitif
   - Onglet « Ambassadeurs » de l'Administration Générale (Fondateur & CEO)
   - Espace personnel de l'ambassadeur  →  <site>/#ambassadeur
   Tous les calculs financiers sont faits côté serveur (fonctions SQL amb_*).
   ===================================================================== */
(function () {
"use strict";
var LS = "wgp_amb_ref", REF_DAYS = 60, FALLBACK_BASE = "https://wongopro.pages.dev/";

/* ---------- utilitaires ---------- */
function sb() { return window.WGPSupabase && window.WGPSupabase.sb; }
function E(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
function fm(n) { return new Intl.NumberFormat("fr-FR").format(Math.round(Number(n) || 0)).replace(/[\u202f\u00a0]/g, " ") + " FCFA"; }
function fd(d) { return d ? String(d).slice(0, 10).split("-").reverse().join("/") : "–"; }
function T(m) { try { window.toast(m); } catch (e) { alert(m); } }
function must(r) { if (r.error) throw new Error(r.error.message || String(r.error)); return r.data; }
var MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
function ml(m) { var p = String(m).split("-"); return MOIS[(+p[1] || 1) - 1] + " " + String(p[0]).slice(2); }
var CAT = { fondateur: "Ambassadeur Fondateur", classique: "Ambassadeur Classique" };
var ST = { actif: "ACTIF", suspendu: "SUSPENDU", desactive: "DÉSACTIVÉ" };
var CS = { en_attente: "En attente", validee: "Validée", payee: "Payée", annulee: "Annulée" };
var PS = { en_cours: "En cours", attente_validation: "En attente de validation", validee: "Validée", payee: "Payée" };
var MODES = ["Virement", "Airtel Money", "Moov Money", "Espèces", "Chèque"];
function baseUrl() { return location.protocol === "file:" ? FALLBACK_BASE : location.origin + location.pathname.replace(/index\.html$/, ""); }
function lien(code) { return baseUrl() + "?ref=" + encodeURIComponent(code); }
function copier(txt) {
  function ok() { T("Copié dans le presse-papiers"); }
  if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(txt).then(ok, fb); } else fb();
  function fb() { var t = document.createElement("textarea"); t.value = txt; document.body.appendChild(t); t.select(); try { document.execCommand("copy"); ok(); } catch (e) { } t.remove(); }
}
function genPwd() {
  var a = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%", u = new Uint32Array(14), s = "";
  crypto.getRandomValues(u); for (var i = 0; i < u.length; i++) s += a[u[i] % a.length]; return s;
}
async function fnErr(r) {
  if (!r.error) return null;
  try { var j = await r.error.context.json(); if (j && j.error) return j.error; } catch (e) { }
  if (r.error.name === "FunctionsFetchError") return "Serveur injoignable : vérifiez que la fonction creer-ambassadeur est déployée sur Supabase et votre connexion Internet.";
  return r.error.message || "Erreur";
}

/* ---------- 1. Capture du lien d'affiliation + rattachement ---------- */
try {
  var q0 = new URLSearchParams(location.search).get("ref");
  if (q0 && /^[A-Za-z0-9_-]{3,24}$/.test(q0)) localStorage.setItem(LS, JSON.stringify({ c: q0.toUpperCase(), t: Date.now() }));
} catch (e) { }
function getRef() { try { var o = JSON.parse(localStorage.getItem(LS) || "null"); if (!o || Date.now() - o.t > REF_DAYS * 864e5) { localStorage.removeItem(LS); return ""; } return o.c; } catch (e) { return ""; } }
function clearRef() { try { localStorage.removeItem(LS); } catch (e) { } }
var attaching = false;
/* Appelée juste après la création d'un établissement. Ne bloque jamais l'inscription. */
async function attach(nom) {
  var c = getRef(); if (!c || !sb() || attaching) return null; attaching = true;
  try {
    var r = await sb().rpc("amb_rattacher", { p_code: c, p_etab_nom: nom || null });
    if (r.error) throw r.error;
    var s = r.data && r.data.statut;
    if (["ok", "deja_affilie", "code_invalide", "hors_fenetre", "refuse"].indexOf(s) >= 0) clearRef();
    return r.data;
  } catch (e) { console.warn("[ambassadeurs] rattachement différé :", (e && e.message) || e); return null; }
  finally { attaching = false; }
}
(function watch(n) {
  var c = sb(); if (!c) { if (n < 40) setTimeout(function () { watch(n + 1); }, 500); return; }
  c.auth.onAuthStateChange(function (ev) { if (ev === "SIGNED_IN" && getRef()) setTimeout(function () { attach(); }, 1500); });
})(0);

/* ---------- 2. Hooks financiers (appelés par finPaySave / finRecDel) ---------- */
async function commission(rec, formule) {
  var r = await sb().rpc("amb_enregistrer_commission", { p_etab_id: String(rec.etab), p_paiement_ref: String(rec.id), p_formule: formule || "", p_montant: Number(rec.montant) || 0, p_date: rec.date });
  if (r.error) throw new Error(r.error.message);
  return r.data;
}
async function onPaiement(rec, formule) {
  if (!rec || !rec.etab || !sb()) return;
  try {
    var d = await commission(rec, formule);
    if (d && d.statut === "creee") { T("Commission ambassadeur générée : " + fm(d.montant)); AX.d = null; }
  } catch (e) { T("Commission ambassadeur non enregistrée (" + e.message + ") — utilisez « Réconcilier » dans Ambassadeurs"); }
}
async function onRecDel(id) {
  if (!sb()) return;
  try { await sb().rpc("amb_annuler_commission", { p_paiement_ref: String(id), p_motif: "Recette supprimée / paiement remboursé" }); AX.d = null; } catch (e) { }
}
async function reconcilier() {
  try {
    loadRegistry(); var rec = ((REGISTRY.fin || {}).rec || []).filter(function (r) { return r.etab && r.montant > 0 && /^Abonnement/i.test(r.note || ""); });
    var n = 0, k = 0;
    for (var i = 0; i < rec.length; i++) {
      var m = /^Abonnement\s+(\S+)/i.exec(rec[i].note || ""), d = await commission(rec[i], m ? m[1] : "");
      k++; if (d && d.statut === "creee") n++;
    }
    T(n + " commission(s) créée(s) sur " + k + " paiement(s) examiné(s)"); refresh();
  } catch (e) { T("Réconciliation impossible : " + e.message); }
}

/* ---------- 3. Fenêtres modales (hors #plat) ---------- */
function css() {
  if (document.getElementById("amb-css")) return;
  var s = document.createElement("style"); s.id = "amb-css";
  s.textContent =
".ax-ov{position:fixed;inset:0;background:rgba(8,22,51,.6);z-index:200000;display:flex;align-items:center;justify-content:center;padding:14px;font-family:system-ui,Segoe UI,Roboto,sans-serif}" +
".ax-md{background:#fff;color:#0d2250;border-radius:16px;max-width:520px;width:100%;max-height:92vh;overflow:auto;padding:22px;box-shadow:0 24px 60px rgba(0,0,0,.35)}" +
".ax-md h3{margin:0 0 12px;font-size:19px;color:#0d2250!important}.ax-md label{display:block;font-size:12px;font-weight:700;color:#55627f;margin:10px 0 4px}" +
".ax-md input,.ax-md select,.ax-md textarea{width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #cfd8ea;border-radius:10px;font:inherit;color:#0d2250;background:#fff}" +
".ax-ma{display:flex;gap:10px;justify-content:flex-end;margin-top:16px}.ax-er{color:#b42318;font-size:13px;margin-top:8px;min-height:16px}" +
".ax-btn{border:0;border-radius:10px;padding:10px 16px;font-weight:700;cursor:pointer;background:linear-gradient(135deg,#d4af37,#f0cf6a);color:#0d2250}" +
".ax-btn.g{background:#eef2f9;color:#0d2250}.ax-btn:disabled{opacity:.55;cursor:wait}" +
".ax-note{font-size:12px;color:#6b7893;margin-top:6px}.ax-cred{background:#f4f7fc;border:1px dashed #9a782b;border-radius:10px;padding:12px;font-family:ui-monospace,monospace;font-size:13px;word-break:break-all;line-height:1.7}" +
/* badges (lisibles sur fond sombre ou clair) */
".ax-b{display:inline-block;padding:2px 9px;border-radius:99px;font-size:11px;font-weight:800;letter-spacing:.3px}" +
".ax-b.ok{background:rgba(34,197,94,.18);color:#16a34a}.ax-b.wa{background:rgba(245,158,11,.2);color:#d97706}.ax-b.ko{background:rgba(239,68,68,.18);color:#dc2626}" +
".ax-b.go{background:rgba(212,175,55,.22);color:#b8901d}.ax-b.bl{background:rgba(59,130,246,.18);color:#2563eb}" +
".ax-lk{font-family:ui-monospace,monospace;font-size:13px;word-break:break-all}";
  document.head.appendChild(s);
}
function modal(title, body, okLabel, onOk) {
  css();
  var o = document.createElement("div"); o.className = "ax-ov";
  o.innerHTML = '<div class="ax-md"><h3>' + E(title) + '</h3><div>' + body + '</div><div class="ax-er"></div><div class="ax-ma"><button class="ax-btn g" data-x>' + (okLabel ? "Annuler" : "Fermer") + '</button>' + (okLabel ? '<button class="ax-btn" data-ok>' + E(okLabel) + '</button>' : "") + '</div></div>';
  document.body.appendChild(o);
  o.querySelector("[data-x]").onclick = function () { o.remove(); };
  var ok = o.querySelector("[data-ok]");
  if (ok) ok.onclick = async function () {
    ok.disabled = true;
    try { await onOk(o); } catch (e) { o.querySelector(".ax-er").textContent = e.message || String(e); ok.disabled = false; return; }
    o.remove();
  };
  return o;
}
function val(o, n) { var e = o.querySelector('[name="' + n + '"]'); return e ? String(e.value).trim() : ""; }
function opts(arr, sel) { return arr.map(function (x) { return "<option" + (x === sel ? " selected" : "") + ">" + E(x) + "</option>"; }).join(""); }

/* Recadre la photo au carré et la réduit (400 px, JPEG) avant l'envoi */
function reduire(file) {
  return new Promise(function (res, rej) {
    var u = URL.createObjectURL(file), i = new Image();
    i.onload = function () {
      var c = document.createElement("canvas"), s = Math.min(i.width, i.height), x = c.getContext("2d");
      c.width = c.height = Math.min(400, s);
      x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
      x.drawImage(i, (i.width - s) / 2, (i.height - s) / 2, s, s, 0, 0, c.width, c.height);
      URL.revokeObjectURL(u); res(c.toDataURL("image/jpeg", 0.82));
    };
    i.onerror = function () { URL.revokeObjectURL(u); rej(new Error("image")); };
    i.src = u;
  });
}
function avatar(p, t) { return /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(p || "") ? '<img src="' + p + '" alt="" style="width:' + t + 'px;height:' + t + 'px;border-radius:50%;object-fit:cover;vertical-align:middle;margin-right:8px">' : ""; }

/* ---------- 4. ADMINISTRATION · onglet « Ambassadeurs » ---------- */
var AX = { v: "list", id: null, d: null, loading: false, err: "", ck: {}, ex: new Date().getFullYear(), pb: "", pdef: false, pn: "" };
function redraw() { try { if (PSX.tab === "amb") platDraw(); } catch (e) { } }
async function load() {
  AX.loading = true; AX.err = "";
  try {
    var c = sb(), g = function (t, o) { return c.from(t).select("*").order(o, { ascending: false }).limit(5000); };
    var R = await Promise.all([g("ambassadeurs", "created_at"), g("ambassadeur_affiliations", "created_at"), g("ambassadeur_commissions", "created_at"),
      g("ambassadeur_paiements", "created_at"), g("ambassadeur_primes", "exercice"), g("ambassadeur_exercices", "exercice"), g("ambassadeur_historique", "created_at")]);
    R.forEach(function (r) { if (r.error) throw new Error(r.error.message); });
    AX.d = { amb: R[0].data, aff: R[1].data, com: R[2].data, pai: R[3].data, pri: R[4].data, exe: R[5].data, his: R[6].data };
  } catch (e) { AX.err = e.message || String(e); }
  AX.loading = false; redraw();
}
function refresh() { AX.d = null; AX.err = ""; load(); redraw(); }
function go(v, id) { AX.v = v; AX.id = id || null; AX.ck = {}; redraw(); try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch (e) { } }
function A(id) { return AX.d.amb.filter(function (a) { return a.id === id; })[0]; }
function nomA(a) { return a ? E(a.prenom + " " + a.nom) : "–"; }
function sum(arr, f) { return arr.reduce(function (s, x) { return s + Number(f(x) || 0); }, 0); }
function bSt(s) { return '<span class="ax-b ' + (s === "actif" ? "ok" : s === "suspendu" ? "wa" : "ko") + '">' + ST[s] + "</span>"; }
function bCat(c) { return '<span class="ax-b ' + (c === "fondateur" ? "go" : "bl") + '">' + (c === "fondateur" ? "FONDATEUR" : "CLASSIQUE") + "</span>"; }
function bCom(s) { return '<span class="ax-b ' + (s === "payee" ? "ok" : s === "validee" ? "bl" : s === "annulee" ? "ko" : "wa") + '">' + CS[s] + "</span>"; }
function bPri(s) { return '<span class="ax-b ' + (s === "payee" ? "ok" : s === "validee" ? "bl" : s === "attente_validation" ? "wa" : "go") + '">' + PS[s] + "</span>"; }
function stats(a) {
  var d = AX.d, com = d.com.filter(function (x) { return x.ambassadeur_id === a.id && x.statut !== "annulee"; });
  return { aff: d.aff.filter(function (x) { return x.ambassadeur_id === a.id; }).length,
    conf: Object.keys(com.reduce(function (o, x) { o[x.etab_id] = 1; return o; }, {})).length,
    tot: sum(com, function (x) { return x.montant_commission; }),
    paye: sum(com.filter(function (x) { return x.statut === "payee"; }), function (x) { return x.montant_commission; }),
    apayer: sum(com.filter(function (x) { return x.statut !== "payee"; }), function (x) { return x.montant_commission; }) };
}
function kpi(v, l, extra) { return '<div class="pl-kpi"' + (extra || "") + '><div class="v" style="font-size:20px">' + v + '</div><div class="l">' + l + "</div></div>"; }

PVX.amb = function () {
  if (!sb()) return '<div class="card"><h3>Ambassadeurs</h3><p class="mu">Connexion Supabase indisponible : connectez-vous en administrateur de la plateforme.</p></div>';
  if (!AX.d && !AX.loading && !AX.err) load();
  if (AX.err) return '<div class="card"><h3>Ambassadeurs</h3><p style="color:#f87171">' + E(AX.err) + '</p><p class="mu">Si le message indique que la table est introuvable, exécutez d\'abord la migration SQL 01_migration_ambassadeurs.sql.</p><button class="btn g" onclick="WGP_AMB.refresh()">Réessayer</button></div>';
  if (!AX.d) return '<div class="card"><p class="mu">Chargement des ambassadeurs…</p></div>';
  return AX.v === "fiche" && AX.id && A(AX.id) ? vFiche(A(AX.id)) : AX.v === "primes" ? vPrimes() : vList();
};

function vList() {
  var d = AX.d, com = d.com.filter(function (x) { return x.statut !== "annulee"; });
  var att = com.filter(function (x) { return x.statut === "en_attente"; }), val_ = com.filter(function (x) { return x.statut === "validee"; });
  var nPri = d.pri.filter(function (p) { return p.statut === "attente_validation"; }).length;
  var rows = d.amb.map(function (a) {
    var s = stats(a);
    return '<tr style="cursor:pointer" onclick="WGP_AMB.go(\'fiche\',\'' + a.id + '\')"><td>' + avatar(a.photo, 32) + '<b>' + nomA(a) + '</b><div class="mu" style="font-size:11px">' + E(a.identifiant) + '</div></td><td><b>' + E(a.code) + "</b></td><td>" + bCat(a.categorie) + "</td><td>" + bSt(a.statut) + '</td><td class="n">' + s.aff + '</td><td class="n">' + s.conf + '</td><td class="n">' + fm(s.tot) + '</td><td class="n">' + fm(s.apayer) + '</td><td><button class="btn g">Fiche</button></td></tr>';
  }).join("") || '<tr><td colspan="9" class="mu">Aucun ambassadeur pour le moment.</td></tr>';
  return '<div class="pl-kpis">' + kpi(d.amb.filter(function (a) { return a.statut === "actif"; }).length, "Ambassadeurs actifs") + kpi(d.aff.length, "Établissements affiliés") +
    kpi(att.length + " · " + fm(sum(att, function (x) { return x.montant_commission; })), "Commissions à valider") + kpi(fm(sum(val_, function (x) { return x.montant_commission; })), "Validées, à payer") + kpi(nPri, "Primes à valider") + "</div>" +
    '<div class="card"><div class="pl-row"><button class="btn" onclick="WGP_AMB.nouveau()">+ Nouvel ambassadeur</button><button class="btn g" onclick="WGP_AMB.go(\'primes\')">★ Gestion des primes annuelles</button><button class="btn g" onclick="WGP_AMB.reconcilier()" title="Rattrape les paiements d\'abonnement dont la commission n\'a pas été enregistrée">⟳ Réconcilier les commissions</button></div></div>' +
    '<div class="card"><h3>Ambassadeurs (' + d.amb.length + ')</h3><div class="tw"><table><tr><th>Ambassadeur</th><th>Code</th><th>Catégorie</th><th>Statut</th><th class="n">Affiliés</th><th class="n">Confirmés</th><th class="n">Commissions</th><th class="n">À payer</th><th></th></tr>' + rows + "</table></div></div>";
}

function vFiche(a) {
  var d = AX.d, s = stats(a), L = lien(a.code);
  var aff = d.aff.filter(function (x) { return x.ambassadeur_id === a.id; });
  var com = d.com.filter(function (x) { return x.ambassadeur_id === a.id; });
  var pai = d.pai.filter(function (x) { return x.ambassadeur_id === a.id; });
  var his = d.his.filter(function (x) { return x.ambassadeur_id === a.id; });
  var pri = d.pri.filter(function (x) { return x.ambassadeur_id === a.id; });
  var ckN = com.filter(function (x) { return AX.ck[x.id] && x.statut === "en_attente"; }).length, ckV = com.filter(function (x) { return AX.ck[x.id] && x.statut === "validee"; });
  var affT = aff.map(function (x) {
    var n = com.filter(function (c) { return c.etab_id === x.etab_id && c.statut !== "annulee"; }).length;
    return "<tr><td>" + E(x.etab_nom || x.etab_id) + "</td><td>" + fd(x.created_at) + "</td><td>" + (n ? '<span class="ax-b ok">Abonnement confirmé</span>' : '<span class="ax-b wa">En attente de souscription</span>') + "</td></tr>";
  }).join("") || '<tr><td colspan="3" class="mu">Aucun établissement affilié</td></tr>';
  var comT = com.map(function (x) {
    var aff_ = aff.filter(function (y) { return y.etab_id === x.etab_id; })[0], sel = x.statut === "en_attente" || x.statut === "validee";
    return "<tr><td>" + (sel ? '<input type="checkbox" ' + (AX.ck[x.id] ? "checked " : "") + 'onchange="WGP_AMB.ck(\'' + x.id + '\',this.checked)">' : "") + "</td><td>" + fd(x.date_paiement) + "</td><td>" + E((aff_ && aff_.etab_nom) || x.etab_id) + (x.est_renouvellement ? ' <span class="mu">(renouv.)</span>' : "") + "</td><td>" + E(x.formule || "") + '</td><td class="n">' + fm(x.montant_paye) + '</td><td class="n">' + x.taux + ' %</td><td class="n"><b>' + fm(x.montant_commission) + "</b></td><td>" + bCom(x.statut) + (x.a_regulariser ? ' <span class="ax-b ko">Remboursement à régulariser</span>' : "") + "</td></tr>";
  }).join("") || '<tr><td colspan="8" class="mu">Aucune commission</td></tr>';
  var paiT = pai.map(function (x) { return "<tr><td>" + fd(x.date_paiement) + "</td><td>" + (x.type === "prime" ? "Prime annuelle" : "Commissions") + "</td><td>" + E(x.mode || "") + "</td><td>" + E(x.reference || "") + '</td><td class="n">' + fm(x.montant) + "</td></tr>"; }).join("") || '<tr><td colspan="5" class="mu">Aucun paiement</td></tr>';
  var hisT = his.map(function (x) { return "<tr><td>" + fd(x.created_at) + "</td><td>" + E(x.type) + "</td><td>" + E((x.ancien || "–") + " → " + (x.nouveau || "–")) + "</td><td>" + E(x.motif || "") + "</td></tr>"; }).join("");
  var priC = a.categorie !== "fondateur" ? "" : '<div class="card"><h3>★ Prime annuelle (5 % du bénéfice de référence)</h3><div class="tw"><table><tr><th>Exercice</th><th class="n">Estimée</th><th class="n">Validée</th><th class="n">Payée</th><th>Statut</th><th></th></tr>' +
    (pri.map(function (p) {
      return "<tr><td><b>" + p.exercice + '</b></td><td class="n">' + fm(p.montant_estime) + '</td><td class="n">' + fm(p.montant_valide) + '</td><td class="n">' + fm(p.montant_paye) + "</td><td>" + bPri(p.statut) + "</td><td>" +
        (p.statut === "attente_validation" || p.statut === "en_cours" ? '<button class="btn g" onclick="WGP_AMB.primeValider(\'' + p.id + '\')">Valider</button>' : "") +
        (p.statut === "validee" ? '<button class="btn g" onclick="WGP_AMB.primePayer(\'' + p.id + '\')">Enregistrer un paiement</button>' : "") + "</td></tr>";
    }).join("") || '<tr><td colspan="6" class="mu">Aucune prime calculée. Rendez-vous dans « Gestion des primes annuelles ».</td></tr>') + "</table></div></div>";

  return '<div class="card"><div class="pl-row"><button class="btn g" onclick="WGP_AMB.go(\'list\')">← Retour</button><button class="btn g" onclick="WGP_AMB.modifier(\'' + a.id + '\')">Modifier les informations</button><button class="btn g" onclick="WGP_AMB.mdp(\'' + a.id + '\')">Nouveau mot de passe</button></div></div>' +
    '<div class="card"><h3>' + avatar(a.photo, 64) + nomA(a) + " " + bCat(a.categorie) + " " + bSt(a.statut) + '</h3><p class="mu">' + E(a.mention || CAT[a.categorie]) + "<br>Identifiant de connexion : <b>" + E(a.identifiant) + "</b> · Code d'affiliation : <b>" + E(a.code) + "</b><br>Téléphone : " + E(a.telephone || "–") + " · Créé le " + fd(a.created_at) +
    (a.statut !== "actif" ? '<br><b>Depuis le ' + fd(a.statut_date) + " — motif : " + E(a.statut_motif || "") + "</b>" : "") + "</p></div>" +
    '<div class="pl-kpis">' + kpi(s.aff, "Établissements affiliés") + kpi(s.conf, "Abonnements confirmés") + kpi(fm(s.tot), "Commissions générées") + kpi(fm(s.paye), "Déjà payées") + kpi(fm(s.apayer), "En attente de paiement") + "</div>" +
    '<div class="card"><h3>Lien personnel</h3><p class="ax-lk">' + E(L) + '</p><button class="btn g" onclick="WGP_AMB.copy(\'' + E(L) + '\')">Copier le lien</button></div>' +
    '<div class="card"><h3>État du compte</h3><div class="pl-row"><label>Nouveau statut<br><select id="ax_st"><option value="actif">ACTIF</option><option value="suspendu">SUSPENDU</option><option value="desactive">DÉSACTIVÉ</option></select></label><label>Motif (obligatoire sauf réactivation)<br><input id="ax_mo" style="width:300px" placeholder="Motif de la décision"></label><button class="btn" onclick="WGP_AMB.statut(\'' + a.id + '\')">Appliquer</button></div><p class="mu">La suspension ou la désactivation ne supprime ni l\'historique, ni les établissements affiliés, ni les paiements : les droits financiers acquis sont conservés.</p></div>' +
    '<div class="card"><h3>Établissements affiliés (' + aff.length + ')</h3><div class="tw"><table><tr><th>Établissement</th><th>Affilié le</th><th>Statut</th></tr>' + affT + "</table></div></div>" +
    '<div class="card"><h3>Commissions (' + com.length + ')</h3><div class="pl-row" style="margin-bottom:8px"><button class="btn g" onclick="WGP_AMB.valider()"' + (ckN ? "" : " disabled") + ">Valider la sélection (" + ckN + ')</button><button class="btn" onclick="WGP_AMB.payer(\'' + a.id + '\')"' + (ckV.length ? "" : " disabled") + ">Enregistrer le paiement (" + ckV.length + " validée(s) · " + fm(sum(ckV, function (x) { return x.montant_commission; })) + ')</button></div><div class="tw"><table><tr><th></th><th>Date</th><th>Établissement</th><th>Offre</th><th class="n">Payé</th><th class="n">Taux</th><th class="n">Commission</th><th>Statut</th></tr>' + comT + "</table></div></div>" +
    priC + '<div class="card"><h3>Paiements effectués</h3><div class="tw"><table><tr><th>Date</th><th>Type</th><th>Mode</th><th>Référence</th><th class="n">Montant</th></tr>' + paiT + "</table></div></div>" +
    '<div class="card"><h3>Historique des décisions</h3><div class="tw"><table><tr><th>Date</th><th>Type</th><th>Changement</th><th>Motif</th></tr>' + (hisT || '<tr><td colspan="4" class="mu">–</td></tr>') + "</table></div></div>";
}

function vPrimes() {
  var d = AX.d, ex = d.exe.filter(function (e) { return e.exercice === +AX.ex; })[0], pr = d.pri.filter(function (p) { return p.exercice === +AX.ex; });
  var fonds = d.amb.filter(function (a) { return a.categorie === "fondateur"; }).length;
  var hist = d.exe.map(function (e) {
    var ps = d.pri.filter(function (p) { return p.exercice === e.exercice; });
    return '<tr style="cursor:pointer" onclick="WGP_AMB.ex(' + e.exercice + ')"><td><b>' + e.exercice + '</b></td><td class="n">' + fm(e.benefice_reference) + "</td><td>" + (e.benefice_statut === "definitif" ? '<span class="ax-b ok">DÉFINITIF</span>' : '<span class="ax-b wa">PROVISOIRE</span>') + '</td><td class="n">' + fm(sum(ps, function (p) { return p.montant_valide; })) + '</td><td class="n">' + fm(sum(ps, function (p) { return p.montant_paye; })) + "</td></tr>";
  }).join("") || '<tr><td colspan="5" class="mu">Aucun exercice enregistré</td></tr>';
  var rows = pr.map(function (p) {
    return "<tr><td><b>" + nomA(A(p.ambassadeur_id)) + '</b></td><td class="n">' + p.taux + ' %</td><td class="n">' + fm(p.montant_estime) + '</td><td class="n">' + fm(p.montant_valide) + '</td><td class="n">' + fm(p.montant_paye) + "</td><td>" + bPri(p.statut) + "</td><td>" +
      (p.statut === "attente_validation" ? '<button class="btn g" onclick="WGP_AMB.primeValider(\'' + p.id + '\')">Valider</button>' : "") +
      (p.statut === "validee" ? '<button class="btn g" onclick="WGP_AMB.primePayer(\'' + p.id + '\')">Enregistrer un paiement</button>' : "") + "</td></tr>";
  }).join("") || '<tr><td colspan="7" class="mu">Aucune prime pour cet exercice.</td></tr>';
  var tot = sum(pr, function (p) { return p.montant_estime; });
  return '<div class="card"><button class="btn g" onclick="WGP_AMB.go(\'list\')">← Retour aux ambassadeurs</button></div>' +
    '<div class="card"><h3>Gestion des primes annuelles — Ambassadeurs Fondateurs</h3><p class="mu">Prime individuelle = Bénéfice de référence × 5 %, conformément à la convention de chaque ambassadeur fondateur (' + fonds + ' compte(s) fondateur). Cette prime contractuelle est distincte des dividendes liés au capital social. Un bénéfice <b>provisoire</b> n\'ouvre droit qu\'à une estimation : il doit être marqué <b>définitif</b> avant toute validation.</p>' +
    '<div class="pl-row"><label>Exercice comptable<br><input type="number" min="2020" max="2100" value="' + E(AX.ex) + '" style="width:110px" onchange="WGP_AMB.pf(\'ex\',this.value)"></label><label>Bénéfice de référence (FCFA)<br><input type="number" min="0" value="' + E(AX.pb || (ex ? ex.benefice_reference : "")) + '" style="width:170px" onchange="WGP_AMB.pf(\'pb\',this.value)"></label><label><input type="checkbox" ' + (AX.pdef ? "checked " : "") + 'onchange="WGP_AMB.pf(\'pdef\',this.checked)"> Bénéfice validé (définitif)</label><button class="btn" onclick="WGP_AMB.primeCalc()">Calculer / enregistrer</button></div></div>' +
    '<div class="card"><h3>Primes de l\'exercice ' + E(AX.ex) + (ex ? " · bénéfice " + fm(ex.benefice_reference) + " " + (ex.benefice_statut === "definitif" ? '<span class="ax-b ok">DÉFINITIF</span>' : '<span class="ax-b wa">PROVISOIRE</span>') : "") + '</h3><div class="tw"><table><tr><th>Ambassadeur fondateur</th><th class="n">Taux</th><th class="n">Estimée</th><th class="n">Validée</th><th class="n">Payée</th><th>Statut</th><th></th></tr>' + rows + "</table></div>" +
    (pr.length ? '<p class="mu">Total estimé : <b>' + fm(tot) + "</b> (" + (pr.length * 5) + " % du bénéfice de référence).</p>" : "") +
    (ex && ex.benefice_statut !== "definitif" ? '<button class="btn g" onclick="WGP_AMB.exDef(' + ex.exercice + ')">Marquer le bénéfice comme définitif</button>' : "") + "</div>" +
    '<div class="card"><h3>Historique des exercices</h3><div class="tw"><table><tr><th>Exercice</th><th class="n">Bénéfice de référence</th><th>Statut</th><th class="n">Primes validées</th><th class="n">Primes payées</th></tr>' + hist + "</table></div></div>";
}

/* ---- actions administrateur ---- */
async function run(fn, okMsg) { try { await fn(); if (okMsg) T(okMsg); refresh(); } catch (e) { T("Échec : " + (e.message || e)); } }
function nouveau() {
  var photo = null, lecture = null;
  var o = modal("Nouvel ambassadeur",
    '<label>Prénom</label><input name="prenom"><label>Nom</label><input name="nom"><label>Numéro de téléphone</label><input name="tel" type="tel" placeholder="ex. 077 00 00 00"><label>Photo</label><input name="photo" type="file" accept="image/*"><img data-apercu alt="Aperçu de la photo" style="display:none;width:88px;height:88px;border-radius:50%;object-fit:cover;margin-top:8px">' +
    '<label>Identifiant de connexion</label><input name="ident" autocapitalize="off" placeholder="ex. jean.mba"><label>Mot de passe provisoire (10 caractères min.)</label><div style="display:flex;gap:8px"><input name="pwd" value="' + E(genPwd()) + '"><button type="button" class="ax-btn g" data-gen>↻</button></div>' +
    '<label>Catégorie</label><select name="cat"><option value="classique">Ambassadeur Classique — 7 % de commission</option><option value="fondateur">Ambassadeur Fondateur — 20 % + prime annuelle 5 %</option></select>',
    "Créer le compte", async function (m) {
      if (lecture) await lecture;
      if (!val(m, "tel")) throw new Error("Le numéro de téléphone est obligatoire");
      var r = await sb().functions.invoke("creer-ambassadeur", { body: { action: "creer", prenom: val(m, "prenom"), nom: val(m, "nom"), photo: photo, telephone: val(m, "tel"), identifiant: val(m, "ident"), password: val(m, "pwd"), categorie: val(m, "cat") } });
      var er = await fnErr(r); if (er) throw new Error(er);
      var a = r.data.ambassadeur; refresh();
      if (r.data.avertissement) T(r.data.avertissement);
      setTimeout(function () {
        modal("Compte créé", '<p>Transmettez ces accès à l\'ambassadeur. Le mot de passe est provisoire : il devra créer le sien à la première connexion.</p><div class="ax-cred">Espace : ' + E(baseUrl()) + "<br>Identifiant : " + E(a.identifiant) + "<br>Mot de passe provisoire : " + E(val(m, "pwd")) + "<br>Lien d'affiliation : " + E(lien(a.code)) + "</div>", null);
      }, 50);
    });
  o.querySelector('[name="photo"]').onchange = function () {
    var f = this.files[0], img = o.querySelector("[data-apercu]"), er = o.querySelector(".ax-er");
    photo = null; img.style.display = "none"; er.textContent = "";
    lecture = f ? reduire(f).then(function (d) { photo = d; img.src = d; img.style.display = "block"; })
      .catch(function () { er.textContent = "Image illisible : choisissez une photo JPG ou PNG"; }) : null;
  };
  o.querySelector("[data-gen]").onclick = function () { o.querySelector('[name="pwd"]').value = genPwd(); };
}
function modifier(id) {
  var a = A(id);
  var fen = modal("Modifier les informations", '<label>Prénom</label><input name="prenom" value="' + E(a.prenom) + '"><label>Nom</label><input name="nom" value="' + E(a.nom) + '"><label>Téléphone</label><input name="tel" value="' + E(a.telephone || "") + '"><label>Nouvelle photo (facultatif)</label><input name="photo" type="file" accept="image/*"><p class="ax-note">L\'identifiant, le code d\'affiliation et la catégorie ne sont pas modifiables.</p>', "Enregistrer", async function (m) {
    must(await sb().rpc("amb_modifier", { p_id: id, p_nom: val(m, "nom"), p_prenom: val(m, "prenom"), p_email: a.email || null, p_tel: val(m, "tel") }));
    var f = m.querySelector('[name="photo"]').files[0];
    if (f) must(await sb().rpc("amb_photo", { p_id: id, p_photo: await reduire(f).catch(function () { throw new Error("Image illisible : choisissez une photo JPG ou PNG"); }) }));
    refresh();
  });
}
function mdp(id) {
  modal("Nouveau mot de passe provisoire", '<label>Mot de passe (10 caractères min.)</label><input name="pwd" value="' + E(genPwd()) + '"><p class="ax-note">Notez-le avant de valider. L\'ambassadeur devra le remplacer à sa prochaine connexion.</p>', "Appliquer", async function (m) {
    var r = await sb().functions.invoke("creer-ambassadeur", { body: { action: "reinitialiser_mdp", ambassadeur_id: id, password: val(m, "pwd") } });
    var er = await fnErr(r); if (er) throw new Error(er); T("Mot de passe provisoire enregistré");
  });
}
function statut(id) {
  var s = document.getElementById("ax_st").value, m = (document.getElementById("ax_mo").value || "").trim();
  if (s !== "actif" && m.length < 3) { T("Un motif est obligatoire"); return; }
  run(async function () { must(await sb().rpc("amb_changer_statut", { p_id: id, p_statut: s, p_motif: m || null })); }, "Statut mis à jour");
}
function valider() {
  var ids = AX.d.com.filter(function (x) { return AX.ck[x.id] && x.statut === "en_attente"; }).map(function (x) { return x.id; }); if (!ids.length) return;
  run(async function () { must(await sb().rpc("amb_valider_commissions", { p_ids: ids })); AX.ck = {}; }, ids.length + " commission(s) validée(s)");
}
function payer(id) {
  var L = AX.d.com.filter(function (x) { return AX.ck[x.id] && x.statut === "validee"; }), tot = sum(L, function (x) { return x.montant_commission; });
  modal("Enregistrer le paiement", "<p>" + L.length + " commission(s) validée(s) — total <b>" + fm(tot) + '</b></p><label>Date du paiement</label><input name="d" type="date" value="' + new Date().toISOString().slice(0, 10) + '"><label>Mode</label><select name="m">' + opts(MODES) + '</select><label>Référence</label><input name="r">', "Enregistrer", async function (m) {
    must(await sb().rpc("amb_payer_commissions", { p_ambassadeur: id, p_ids: L.map(function (x) { return x.id; }), p_date: val(m, "d"), p_mode: val(m, "m"), p_ref: val(m, "r") })); AX.ck = {}; refresh(); T("Paiement enregistré");
  });
}
function pf(k, v) { AX[k] = v; if (k === "ex") { AX.pb = ""; AX.pdef = false; redraw(); } }
function primeCalc() {
  var b = Number(AX.pb || ((AX.d.exe.filter(function (e) { return e.exercice === +AX.ex; })[0] || {}).benefice_reference));
  if (!(b >= 0) || AX.pb === "" && !AX.d.exe.some(function (e) { return e.exercice === +AX.ex; })) { T("Saisissez le bénéfice de référence"); return; }
  run(async function () { must(await sb().rpc("amb_prime_enregistrer", { p_exercice: +AX.ex, p_benefice: b, p_definitif: !!AX.pdef, p_note: null })); AX.pb = ""; }, "Primes calculées (" + (AX.pdef ? "définitif" : "estimation provisoire") + ")");
}
function exDef(e) { run(async function () { must(await sb().rpc("amb_exercice_definitif", { p_exercice: e })); }, "Bénéfice marqué définitif"); }
function primeValider(id) { run(async function () { must(await sb().rpc("amb_prime_valider", { p_prime_id: id })); }, "Prime validée"); }
function primePayer(id) {
  var p = AX.d.pri.filter(function (x) { return x.id === id; })[0], reste = Number(p.montant_valide) - Number(p.montant_paye);
  modal("Paiement de la prime " + p.exercice, "<p>" + nomA(A(p.ambassadeur_id)) + " — reste à payer <b>" + fm(reste) + '</b></p><label>Montant (FCFA)</label><input name="mt" type="number" value="' + reste + '"><label>Date</label><input name="d" type="date" value="' + new Date().toISOString().slice(0, 10) + '"><label>Mode</label><select name="m">' + opts(MODES) + '</select><label>Référence</label><input name="r">', "Enregistrer", async function (m) {
    must(await sb().rpc("amb_prime_payer", { p_prime_id: id, p_montant: Number(val(m, "mt")), p_date: val(m, "d"), p_mode: val(m, "m"), p_ref: val(m, "r") })); refresh(); T("Paiement de prime enregistré");
  });
}

/* ---------- 5. ESPACE PERSONNEL DE L'AMBASSADEUR ---------- */
function ambCss() {
  if (document.getElementById("am-css")) return;
  var s = document.createElement("style"); s.id = "am-css";
  s.textContent =
"#am-root{position:fixed;inset:0;z-index:100000;overflow:auto;background:#eef2f9;color:#0d2250;font-family:system-ui,Segoe UI,Roboto,sans-serif;-webkit-font-smoothing:antialiased}" +
"#am-root *{box-sizing:border-box}.am-top{background:linear-gradient(135deg,#081633,#0d2250 60%,#14307a);color:#fff;padding:14px 22px;display:flex;align-items:center;gap:14px;justify-content:space-between;flex-wrap:wrap;position:sticky;top:0;z-index:5;box-shadow:0 4px 18px rgba(8,22,51,.35)}" +
".am-brand{display:flex;align-items:center;gap:12px}.am-mark{width:40px;height:40px;border-radius:11px;background:linear-gradient(135deg,#2A8F66,#6FD3A3);color:#0d2250;font-weight:900;font-size:21px;display:grid;place-items:center}" +
".am-brand b{font-size:17px;letter-spacing:.3px}.am-brand b span{color:#6FD3A3}.am-brand small{display:block;font-size:10px;letter-spacing:1.6px;color:#9aacca}" +
".am-who{display:flex;align-items:center;gap:12px;font-size:13px}.am-who button{background:rgba(255,255,255,.12);color:#fff;border:1px solid rgba(255,255,255,.25);border-radius:9px;padding:8px 13px;cursor:pointer;font-weight:600}" +
".am-wrap{max-width:1180px;margin:0 auto;padding:22px 18px 60px}.am-hero{background:linear-gradient(135deg,#0d2250,#14307a);border-radius:20px;color:#fff;padding:26px;position:relative;overflow:hidden;box-shadow:0 14px 34px rgba(13,34,80,.28)}" +
".am-hero:after{content:'';position:absolute;right:-60px;top:-60px;width:220px;height:220px;border-radius:50%;background:radial-gradient(circle,rgba(212,175,55,.35),transparent 70%)}" +
".am-hero h1{margin:0 0 4px;font-size:26px}.am-hero p{margin:0;color:#c9d5ee}.am-tag{display:inline-block;margin-top:10px;background:linear-gradient(135deg,#2A8F66,#6FD3A3);color:#0d2250;font-weight:800;font-size:12px;padding:5px 12px;border-radius:99px}" +
".am-link{margin-top:18px;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.2);border-radius:14px;padding:14px;position:relative;z-index:1}.am-link small{color:#6FD3A3;font-weight:700;letter-spacing:1px;font-size:11px}" +
".am-url{font-family:ui-monospace,monospace;font-size:14px;word-break:break-all;margin:6px 0 10px}.am-row{display:flex;gap:10px;flex-wrap:wrap}" +
".am-btn{border:0;border-radius:10px;padding:10px 16px;font-weight:700;cursor:pointer;background:linear-gradient(135deg,#2A8F66,#6FD3A3);color:#0d2250}.am-btn.g{background:rgba(255,255,255,.14);color:#fff;border:1px solid rgba(255,255,255,.3)}" +
".am-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(215px,1fr));gap:14px;margin:20px 0}.am-k{background:#fff;border-radius:16px;padding:18px;box-shadow:0 6px 20px rgba(13,34,80,.07);border-top:4px solid #2A8F66}" +
".am-k .l{font-size:12px;color:#6b7893;font-weight:700;letter-spacing:.3px}.am-k .v{font-size:25px;font-weight:800;margin-top:6px}.am-k.b{border-top-color:#3b82f6}.am-k.g{border-top-color:#22c55e}.am-k.o{border-top-color:#f59e0b}" +
".am-card{background:#fff;border-radius:16px;padding:20px;box-shadow:0 6px 20px rgba(13,34,80,.07);margin-bottom:18px}.am-card h3{margin:0 0 12px;font-size:17px}" +
".am-grid{display:grid;grid-template-columns:1.3fr 1fr;gap:18px}@media(max-width:860px){.am-grid{grid-template-columns:1fr}}" +
".am-prime{background:linear-gradient(135deg,#fff8e1,#fff);border:1px solid #ecd58a}.am-pr{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-top:10px}.am-pr div{background:#fff;border-radius:12px;padding:12px;border:1px solid #f0e2b0}.am-pr small{display:block;font-size:11px;color:#6b7893;font-weight:700}.am-pr b{font-size:17px}" +
".am-ch{display:flex;align-items:flex-end;gap:6px;height:170px;padding-top:10px}.am-bar{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;font-size:10px;color:#6b7893}.am-bar i{display:block;width:100%;max-width:34px;border-radius:7px 7px 0 0;background:linear-gradient(180deg,#6FD3A3,#2A8F66);min-height:2px}" +
".am-tw{overflow-x:auto}.am-card table{width:100%;border-collapse:collapse;font-size:13px}.am-card th{text-align:left;color:#6b7893;font-size:11px;letter-spacing:.4px;padding:8px;border-bottom:2px solid #eef2f9;white-space:nowrap}.am-card td{padding:10px 8px;border-bottom:1px solid #eef2f9}.am-card .n{text-align:right;white-space:nowrap}" +
".am-ban{background:#fff4e5;border:1px solid #f5c26b;color:#8a4b00;border-radius:12px;padding:12px 16px;margin-bottom:16px;font-size:14px}.am-mu{color:#6b7893;font-size:12px}" +
".am-login{min-height:100%;display:grid;place-items:center;padding:20px;background:linear-gradient(135deg,#081633,#14307a)}.am-lb{background:#fff;border-radius:20px;max-width:400px;width:100%;padding:30px;box-shadow:0 30px 70px rgba(0,0,0,.4)}" +
".am-lb h2{margin:14px 0 4px}.am-lb label{display:block;font-size:12px;font-weight:700;color:#55627f;margin:14px 0 5px}.am-lb input{width:100%;padding:12px;border:1px solid #cfd8ea;border-radius:10px;font:inherit}.am-lb .am-btn{width:100%;margin-top:18px;padding:13px}.am-err{color:#b42318;font-size:13px;min-height:18px;margin-top:10px}" +
"@media(max-width:560px){.am-wrap{padding:14px 12px 50px}.am-hero{padding:18px}.am-hero h1{font-size:21px}.am-k .v{font-size:21px}}";
  document.head.appendChild(s);
}
function root() { ambCss(); var r = document.getElementById("am-root"); if (!r) { r = document.createElement("div"); r.id = "am-root"; document.body.appendChild(r); document.body.style.overflow = "hidden"; } return r; }
function closeAmb() { var r = document.getElementById("am-root"); if (r) r.remove(); document.body.style.overflow = ""; }
var tries = 0, lock = 0;
function showLogin(msg) {
  root().innerHTML = '<div class="am-login"><div class="am-lb"><div data-logo class="am-mark" style="width:48px;height:48px;border-radius:13px;background:linear-gradient(135deg,#2A8F66,#6FD3A3);display:grid;place-items:center;font-weight:900;font-size:24px">W</div><h2>Espace Ambassadeur</h2><div class="am-mu">WonGoPro · Programme Ambassadeurs</div>' +
    '<label>Identifiant</label><input id="am-id" autocomplete="username" autocapitalize="off"><label>Mot de passe</label><input id="am-pw" type="password" autocomplete="current-password"><div class="am-err" id="am-er">' + E(msg || "") + '</div><button class="am-btn" id="am-go">Se connecter</button><p class="am-mu" style="text-align:center;margin-top:14px"><a href="#" id="am-x" style="color:#6b7893">Retour au site</a></p></div></div>';
  logo(root().querySelector("[data-logo]"));
  var go_ = async function () {
    var er = document.getElementById("am-er"); if (Date.now() < lock) { er.textContent = "Trop d'essais : patientez 30 s"; return; }
    var id = document.getElementById("am-id").value.trim().toLowerCase(), pw = document.getElementById("am-pw").value; if (!id || !pw) { er.textContent = "Identifiant et mot de passe requis"; return; }
    er.textContent = "Connexion…";
    try {
      var r = await sb().auth.signInWithPassword({ email: id.indexOf("@") > 0 ? id : id + "@wongopro.com", password: pw }); if (r.error) throw r.error;
      var me = await sb().from("ambassadeurs").select("id,statut").eq("user_id", r.data.user.id).maybeSingle();
      if (!me.data) { await sb().auth.signOut(); throw new Error("Ce compte n'est pas un compte ambassadeur"); }
      if (me.data.statut === "desactive") { await sb().auth.signOut(); throw new Error("Compte désactivé. Contactez WonGoPro."); }
      tries = 0; openDash();
    } catch (e) { if (++tries >= 5) { lock = Date.now() + 30000; tries = 0; } er.textContent = /invalid|credentials/i.test(e.message || "") ? "Identifiant ou mot de passe incorrect" : (e.message || "Connexion impossible"); }
  };
  document.getElementById("am-go").onclick = go_; document.getElementById("am-pw").onkeydown = function (e) { if (e.key === "Enter") go_(); };
  document.getElementById("am-x").onclick = function (e) { e.preventDefault(); closeAmb(); history.replaceState(null, "", location.pathname); };
}
/* L'ambassadeur change lui-même son mot de passe (l'actuel est vérifié) */
function monMdp() {
  var champ = function (l, n, ac) { return '<label>' + l + '</label><input name="' + n + '" type="password" autocomplete="' + ac + '">'; };
  var fen = modal("Changer mon mot de passe", champ("Mot de passe actuel", "old", "current-password") + champ("Nouveau mot de passe (10 caractères min.)", "p1", "new-password") + champ("Confirmer le nouveau mot de passe", "p2", "new-password"),
    "Enregistrer", async function (m) {
      var v = function (n) { return m.querySelector('[name="' + n + '"]').value; };   // sans trim : les espaces comptent
      if (!v("old")) throw new Error("Saisissez votre mot de passe actuel");
      if (v("p1").length < 10) throw new Error("Nouveau mot de passe : 10 caractères minimum");
      if (v("p1") !== v("p2")) throw new Error("Les deux mots de passe ne correspondent pas");
      if (v("p1") === v("old")) throw new Error("Choisissez un mot de passe différent de l'actuel");
      var u = await sb().auth.getUser(); if (u.error || !u.data.user) throw new Error("Session expirée : reconnectez-vous");
      var ok = await sb().auth.signInWithPassword({ email: u.data.user.email, password: v("old") });
      if (ok.error) throw new Error(/invalid|credentials/i.test(ok.error.message) ? "Mot de passe actuel incorrect" : ok.error.message);
      var r = await sb().auth.updateUser({ password: v("p1") }); if (r.error) throw new Error(r.error.message);
      T("Mot de passe modifié");
    });
  fen.querySelectorAll("button").forEach(function (b) { if (b.textContent === "Enregistrer") b.style.background = "linear-gradient(135deg,#2A8F66,#6FD3A3)"; });
}
/* Première connexion (ou réinitialisation) : le mot de passe provisoire doit être remplacé */
function choisirMdp() {
  var champ = function (l, i) { return '<label>' + l + '</label><input id="' + i + '" type="password" autocomplete="new-password">'; };
  root().innerHTML = '<div class="am-login"><div class="am-lb"><h2>Créez votre mot de passe</h2><div class="am-mu">Votre mot de passe actuel est provisoire. Choisissez le vôtre pour accéder à votre espace.</div>' +
    champ("Nouveau mot de passe (10 caractères min.)", "am-n1") + champ("Confirmer le mot de passe", "am-n2") +
    '<div class="am-err" id="am-er"></div><button class="am-btn" id="am-ok">Enregistrer et continuer</button><p class="am-mu" style="text-align:center;margin-top:14px"><a href="#" id="am-q" style="color:#6b7893">Se déconnecter</a></p></div></div>';
  var btn = document.getElementById("am-ok"), er = document.getElementById("am-er");
  btn.onclick = async function () {
    var p1 = document.getElementById("am-n1").value, p2 = document.getElementById("am-n2").value;
    if (p1.length < 10) { er.textContent = "10 caractères minimum"; return; }
    if (p1 !== p2) { er.textContent = "Les deux mots de passe ne correspondent pas"; return; }
    btn.disabled = true; er.textContent = "Enregistrement…";
    var r = await sb().auth.updateUser({ password: p1, data: { mdp_provisoire: false } });
    if (r.error) { btn.disabled = false; er.textContent = /different from the old/i.test(r.error.message) ? "Choisissez un mot de passe différent du provisoire" : r.error.message; return; }
    T("Mot de passe enregistré"); openDash();
  };
  document.getElementById("am-q").onclick = async function (e) { e.preventDefault(); try { await sb().auth.signOut(); } catch (x) { } closeAmb(); location.href = location.pathname; };
}
async function openDash() {
  root().innerHTML = '<div class="am-login"><div class="am-lb" style="text-align:center">Chargement de votre espace…</div></div>';
  try {
    var u = await sb().auth.getUser(); if (u.error) throw u.error;
    if (u.data.user.user_metadata && u.data.user.user_metadata.mdp_provisoire) { choisirMdp(); return; }
    var c = sb(), tb = must(await c.rpc("amb_tableau_bord")), res = await Promise.all([c.from("ambassadeur_affiliations").select("*").order("created_at", { ascending: false }), c.from("ambassadeur_commissions").select("*").order("date_paiement", { ascending: false })]);
    res.forEach(function (r) { if (r.error) throw r.error; });
    var ph = await c.from("ambassadeurs").select("photo").eq("id", tb.ambassadeur.id).maybeSingle();
    tb.ambassadeur.photo = ph.data && ph.data.photo;
    drawDash(tb, res[0].data, res[1].data);
  } catch (e) { showLogin("Chargement impossible : " + (e.message || e)); }
}
var NX_CSS = `:host{display:block;min-height:100%}*{box-sizing:border-box;margin:0;padding:0}
.nx{--ink:#050810;--line:rgba(255,255,255,.07);--line2:rgba(255,255,255,.12);--gold:#4FBF8B;--gold2:#2A8F66;--champ:#CDEFDD;--muted:#7C86A2;min-height:100vh;background:radial-gradient(900px 520px at 90% -10%,rgba(79,191,139,.08),transparent 60%),radial-gradient(700px 400px at -5% 15%,rgba(125,211,252,.05),transparent 60%),var(--ink);color:#EEF1F8;font-family:'DM Sans',sans-serif;line-height:normal;-webkit-font-smoothing:antialiased}
h1,h2,h3,.f,.value,.n{font-family:'Fraunces',serif;color:inherit}
.top{position:sticky;top:0;z-index:60;display:flex;justify-content:space-between;align-items:center;padding:16px 48px;background:rgba(5,8,16,.72);backdrop-filter:blur(20px);border-bottom:1px solid var(--line)}
.row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.mark{width:52px;height:52px;border-radius:13px;background:#0A0F1E no-repeat 50% 3%/145%;border:1px solid rgba(79,191,139,.35)}
h1{font-size:18px}.brand span{display:block;font-size:9.5px;letter-spacing:2.4px;color:var(--muted);font-weight:600}
.ib{width:36px;height:36px;display:grid;place-items:center;border-radius:10px;border:1px solid var(--line);background:rgba(255,255,255,.03);color:var(--muted);cursor:pointer}.ib:hover{color:var(--gold);border-color:rgba(79,191,139,.4)}.ib.danger:hover{color:#FDA4AF}
.ib svg,.btn svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.spin svg{animation:sp 1s linear infinite}@keyframes sp{to{transform:rotate(360deg)}}
.wrap{max-width:1320px;margin:0 auto;padding:44px 48px 90px;display:flex;flex-direction:column;gap:30px}
.hero{display:flex;flex-direction:column;align-items:center;text-align:center}.av{position:relative;width:132px;height:132px;margin-bottom:18px}.ring{position:absolute;inset:-6px;border-radius:50%;background:conic-gradient(from 180deg,var(--champ),var(--gold2),var(--champ));animation:sp 8s linear infinite}
.ph{position:relative;width:100%;height:100%;border-radius:50%;overflow:hidden;border:4px solid var(--ink);background:linear-gradient(135deg,#1e293b,#0f172a);display:grid;place-items:center;font-size:42px;color:var(--champ)}.ph img{width:100%;height:100%;object-fit:cover}
.dot{position:absolute;bottom:6px;right:6px;width:22px;height:22px;border-radius:50%;border:3px solid var(--ink)}
h2{font-size:32px;font-weight:500}h2 em{font-style:italic;color:var(--champ)}.meta{justify-content:center;margin-top:8px;font-size:12.5px;color:var(--muted);gap:14px}.tier{padding:4px 11px;border-radius:99px;background:rgba(79,191,139,.1);border:1px solid rgba(79,191,139,.3);color:var(--gold);font-size:11px;font-weight:700}.code{font-family:'JetBrains Mono',monospace;color:var(--gold)}
.wallet{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:20px;padding:20px 26px;border-radius:18px;background:linear-gradient(135deg,rgba(79,191,139,.06),rgba(255,255,255,.015));border:1px solid var(--line);border-left:3px solid var(--gold)}
.tag{font-size:10px;font-weight:700;letter-spacing:1.6px;color:var(--gold);margin-bottom:6px}.url{font-family:'JetBrains Mono',monospace;font-size:14.5px;word-break:break-all}.mu{font-size:11.5px;color:var(--muted);margin-top:4px}
.btn{display:inline-flex;align-items:center;gap:8px;padding:11px 18px;border-radius:11px;font:600 12.5px 'DM Sans',sans-serif;cursor:pointer;border:1px solid var(--line2);background:rgba(255,255,255,.04);color:#DDE3F0}.btn.g{border-color:transparent;background:linear-gradient(135deg,var(--champ),var(--gold2));color:#0A0E1A}
.kpi{display:grid;grid-template-columns:repeat(4,1fr);gap:1px;background:var(--line);border:1px solid var(--line);border-radius:22px;overflow:hidden}.kpi>div{padding:22px 24px;background:#0A0E19}.lab{font-size:11px;font-weight:600;color:var(--muted)}.lab i,.li i{display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:7px}.value{font-size:30px;margin-top:10px}.value small{font:600 12px 'DM Sans';color:var(--muted);margin-left:4px}
.grid{display:grid;grid-template-columns:1.6fr 1fr;gap:22px}.panel{min-width:0;border-radius:22px;padding:26px 28px;background:linear-gradient(180deg,rgba(255,255,255,.035),rgba(255,255,255,.01));border:1px solid var(--line);box-shadow:0 30px 70px rgba(0,0,0,.55)}.head{display:flex;justify-content:space-between;flex-wrap:wrap;gap:12px;margin-bottom:18px}h3{font-size:19px;font-weight:500}
.chart{width:100%;height:280px;display:block}.chart text{fill:var(--muted);font-size:10.5px;font-weight:600}
.dw{display:flex;align-items:center;gap:22px}.donut{position:relative;width:132px;height:132px;flex-shrink:0}.donut svg{transform:rotate(-90deg)}.donut circle{fill:none;stroke-width:12}.ctr{position:absolute;inset:0;display:grid;place-content:center;text-align:center}.n{font-size:22px;color:var(--champ)}.li{display:flex;justify-content:space-between;font-size:12.5px;margin:12px 0}.dl{flex:1;width:100%}
input{background:rgba(255,255,255,.04);border:1px solid var(--line);border-radius:10px;padding:9px 13px;color:#EEF1F8;font-size:12.5px;outline:none;width:220px}
.tw{overflow-x:auto}table{width:100%;border-collapse:collapse}th{text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:1.3px;color:var(--muted);padding:0 10px 14px;border-bottom:1px solid var(--line)}td{padding:16px 10px;font-size:13px;border-bottom:1px solid rgba(255,255,255,.045)}.empty{text-align:center;color:var(--muted);line-height:1.8;padding:42px 10px}
.ban{display:flex;gap:14px;align-items:center;padding:16px 22px;border-radius:16px;background:linear-gradient(135deg,rgba(79,191,139,.12),rgba(79,191,139,.03));border:1px solid rgba(79,191,139,.3);font-size:13px;line-height:1.6;color:var(--champ)}.ban b{color:var(--gold)}
.sim{display:grid;grid-template-columns:1.3fr 1fr;gap:22px;padding:26px 28px;border-radius:22px;background:linear-gradient(135deg,rgba(79,191,139,.08),rgba(255,255,255,.015));border:1px solid rgba(79,191,139,.22);box-shadow:0 30px 70px rgba(0,0,0,.55)}.sim .mu{margin:6px 0 20px;line-height:1.6}.lb{display:flex;justify-content:space-between;font-size:11.5px;font-weight:600;color:var(--muted);margin-bottom:10px}.lb b{color:var(--gold)}
input[type=range]{-webkit-appearance:none;appearance:none;width:100%;height:6px;padding:0;border:0;border-radius:4px;background:linear-gradient(90deg,var(--gold2),var(--champ));margin-bottom:18px;cursor:pointer}input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:20px;height:20px;border-radius:50%;background:var(--champ);border:3px solid var(--ink)}
.tabs{display:flex;gap:8px;flex-wrap:wrap}.tab{flex:1;padding:9px 12px;border-radius:10px;border:1px solid var(--line);background:rgba(255,255,255,.04);color:var(--muted);font:600 12px 'DM Sans',sans-serif;cursor:pointer}.tab.on{border-color:rgba(79,191,139,.6);background:rgba(79,191,139,.12);color:var(--gold)}
.res{display:flex;flex-direction:column;justify-content:center;text-align:center;padding:20px;border-radius:18px;background:rgba(5,8,16,.55);border:1px solid var(--line)}.big{font-family:'Fraunces',Georgia,serif;font-weight:500;font-size:38px;line-height:1.1;letter-spacing:-1px;color:var(--champ);margin:10px 0 6px}.big small{font-family:'DM Sans',sans-serif;font-size:14px;font-weight:600;letter-spacing:0;color:var(--gold);margin-left:6px}
.sub{margin-top:8px;font-size:11px;color:var(--muted)}.pill{align-self:flex-start;font-size:10.5px;font-weight:600;color:var(--muted);padding:5px 11px;border-radius:99px;border:1px solid var(--line)}
@media(max-width:1080px){.kpi{grid-template-columns:repeat(2,1fr)}.grid,.sim{grid-template-columns:1fr}}
@media(max-width:760px){.top{padding:12px 20px}.wrap{padding:28px 20px 70px}h2{font-size:26px}.dw{flex-direction:column}input{width:100%}}
@media(max-width:500px){.kpi{grid-template-columns:1fr}}`;

function drawDash(tb, aff, com) {
  var a = tb.ambassadeur, L = lien(a.code), parEtab = {};
  com.forEach(function (x) { if (x.statut !== "annulee") parEtab[x.etab_id] = (parEtab[x.etab_id] || 0) + Number(x.montant_commission); });
  var nom = function (id) { var e = aff.filter(function (y) { return y.etab_id === id; })[0]; return (e && e.etab_nom) || "Établissement"; };
  var ic = function (d) { return '<svg viewBox="0 0 24 24"><path d="' + d + '"/></svg>'; };
  var nb = function (v) { return Number(v || 0).toLocaleString("fr-FR"); };
  var kpi = function (c, l, v, sous) { return '<div><div class="lab"><i style="background:' + c + '"></i>' + l + '</div><div class="value">' + v + '</div><div class="sub">' + sous + '</div></div>'; };
  var pt = [], d = new Date(), mois = ["Jan","Fév","Mar","Avr","Mai","Jun","Jul","Aoû","Sep","Oct","Nov","Déc"];
  for (var i = 11; i >= 0; i--) {
    var m = new Date(d.getFullYear(), d.getMonth() - i, 1), k = m.getFullYear() + "-" + ("0" + (m.getMonth() + 1)).slice(-2);
    var s = tb.serie.filter(function (z) { return z.mois === k; })[0];
    pt.push({ v: s ? Number(s.montant) : 0, m: mois[m.getMonth()] });
  }
  var mx = Math.max.apply(null, [100].concat(pt.map(function (p) { return p.v; })));
  pt.forEach(function (p, i) { p.x = 46 + i * 696 / 11; p.y = 246 - p.v / mx * 216; });
  var line = pt.map(function (p, i) { if (!i) return "M" + p.x + " " + p.y; var q = pt[i - 1], c = (q.x + p.x) / 2; return "C" + c + " " + q.y + " " + c + " " + p.y + " " + p.x + " " + p.y; }).join("");
  var svg = [40, 100, 160, 220].map(function (y) { return '<line x1="0" x2="760" y1="' + y + '" y2="' + y + '" stroke="rgba(255,255,255,.06)" stroke-dasharray="3 5"/>'; }).join("") +
    '<path d="' + line + 'L742 246L46 246Z" fill="rgba(79,191,139,.1)"/><path d="' + line + '" fill="none" stroke="#4FBF8B" stroke-width="2.6"/>' +
    pt.map(function (p) { return '<circle cx="' + p.x + '" cy="' + p.y + '" r="4.2" fill="#0A0F1E" stroke="#CDEFDD" stroke-width="2.2"><title>' + p.m + " : " + nb(p.v) + ' FCFA</title></circle><text x="' + p.x + '" y="270" text-anchor="middle">' + p.m + '</text>'; }).join("");
  var ratio = tb.affilies ? Math.min(1, tb.confirmes / tb.affilies) : 0;
  var li = function (c, l, v) { return '<div class="li"><span><i style="background:' + c + '"></i>' + l + '</span><b>' + v + '</b></div>'; };
  var rows = aff.map(function (x) { return '<tr data-r><td>' + E(x.etab_nom || "Établissement") + '</td><td>' + fd(x.created_at) + '</td><td>' + (x.etab_id in parEtab ? "Confirmé" : "En attente") + '</td><td>' + fm(parEtab[x.etab_id] || 0) + '</td></tr>'; }).join("") ||
    '<tr><td colspan="4" class="empty">✦<br>Aucun établissement pour le moment.<br><b>Partagez votre lien</b> pour commencer à percevoir vos commissions.</td></tr>';
  var panel = function (t, sous, corps, extra) { return '<div class="panel"><div class="head"><div><h3>' + t + '</h3><div class="mu">' + sous + '</div></div>' + (extra || "") + '</div>' + corps + '</div>'; };
  var table = function (th, tr) { return '<div class="tw"><table><thead><tr>' + th.map(function (t) { return '<th>' + t + '</th>'; }).join("") + '</tr></thead><tbody>' + tr + '</tbody></table></div>'; };
  var suite = com.length ? panel("Mes commissions", "Détail des paiements", table(["Paiement", "Établissement", "Montant payé", "Commission", "Statut"], com.map(function (x) { return '<tr><td>' + fd(x.date_paiement) + '</td><td>' + E(nom(x.etab_id)) + '</td><td>' + fm(x.montant_paye) + '</td><td>' + fm(x.montant_commission) + '</td><td>' + bCom(x.statut) + '</td></tr>'; }).join(""))) : "";
  if (a.categorie === "fondateur") suite += panel("★ Ma prime annuelle", "Taux de " + tb.taux_prime + " % du bénéfice de référence. Une estimation reste indicative.", table(["Exercice", "Estimé", "Validé", "Payé", "Statut"], (tb.primes || []).map(function (p) { return '<tr><td>' + p.exercice + '</td><td>' + fm(p.estime) + '</td><td>' + fm(p.valide) + '</td><td>' + fm(p.paye) + '</td><td>' + bPri(p.statut) + '</td></tr>'; }).join("") || '<tr><td colspan="5" class="empty">Aucun exercice communiqué pour le moment.</td></tr>'));
  var photo = /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(a.photo || "") ? '<img src="' + a.photo + '" alt="Ma photo">' : E((String(a.prenom).charAt(0) + String(a.nom).charAt(0)).toUpperCase());
  if (!document.getElementById("nx-font")) { var f = document.createElement("link"); f.id = "nx-font"; f.rel = "stylesheet"; f.href = "https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600&family=JetBrains+Mono:wght@500&display=swap"; document.head.appendChild(f); }
  var host = document.createElement("div"); root().innerHTML = ""; root().appendChild(host);
  var S = host.attachShadow({ mode: "open" }), $ = function (id) { return S.getElementById(id); };
  S.innerHTML = '<style>' + NX_CSS + '</style><div class="nx"><header class="top"><div class="row brand"><div class="mark"></div><div><h1>WonGoPro</h1><span>ESPACE AMBASSADEUR</span></div></div><div class="row">' +
    '<button class="ib" id="mp" title="Mot de passe">' + ic("M5 11h14v11H5zM7 11V7a5 5 0 0 1 10 0v4") + '</button><button class="ib" id="rf" title="Actualiser">' + ic("M23 4v6h-6M20.49 15a9 9 0 1 1-2.12-9.36L23 10") + '</button><button class="ib danger" id="lo" title="Déconnexion">' + ic("M9 21H5V3h4M16 17l5-5-5-5M21 12H9") + '</button></div></header><main class="wrap">' +
    (a.statut === "suspendu" ? '<div class="wallet"><div><b>Compte suspendu.</b> ' + E(a.statut_motif || "") + ' Vos droits acquis restent consultables.</div></div>' : "") +
    '<div class="ban"><span style="font-size:20px">💡</span><div><b>Chaque établissement que vous inscrivez aujourd’hui devient un revenu pour demain.</b> Avec 10 établissements Premium, vous pouvez percevoir jusqu’à <b id="ex"></b>, à chaque abonnement reconduit et payé.</div></div>' +
    '<section class="hero"><div class="av"><div class="ring"></div><div class="ph f">' + photo + '</div><div class="dot" style="background:' + (a.statut === "actif" ? "#5EEAD4" : "#FBBF24") + '" title="Compte ' + E(ST[a.statut]) + '"></div></div><h2>' + E(a.nom) + ' <em>' + E(a.prenom) + '</em></h2><div class="row meta"><span class="tier">★ ' + E(CAT[a.categorie]) + '</span><span class="code">' + E(a.code) + '</span><span>Commission ' + tb.taux + ' %</span></div></section>' +
    '<section class="wallet"><div><div class="tag">MON LIEN PERSONNEL</div><div class="url">' + E(L) + '</div><div class="mu">Partagez ce lien pour parrainer de nouveaux établissements</div></div><div class="row"><button class="btn g" id="cp">Copier le lien</button><button class="btn" id="sh">Partager</button></div></section>' +
    '<section class="sim"><div><h3>Simulateur de revenus annuels</h3><div class="mu">Ajustez le nombre d’établissements parrainés et choisissez l’offre pour estimer votre commission récurrente.</div><div class="lb">Nombre d’établissements <b id="nbv">10</b></div><input type="range" id="nbr" min="1" max="50" value="10"><div class="lb">Offre souscrite par vos filleuls</div><div class="tabs" id="tabs"></div></div><div class="res"><div class="lab">COMMISSION ANNUELLE ESTIMÉE</div><div class="big" id="sim"></div><div class="mu">Commission de ' + tb.taux + ' % sur chaque abonnement payé. Estimation non garantie.</div></div></section>' +
    '<section class="kpi">' + kpi("#7DD3FC", "Établissements affiliés", tb.affilies, tb.affilies ? "Via votre lien" : "Aucun parrainage pour l’instant") + kpi("#5EEAD4", "Abonnements confirmés", tb.confirmes, "Paiements validés") + kpi("#4FBF8B", "Commissions générées", nb(tb.total) + '<small>FCFA</small>', "Total cumulé") + kpi("#FBBF24", "En attente de paiement", nb(tb.a_payer) + '<small>FCFA</small>', "À recevoir") + '</section>' +
    '<section class="grid">' + panel("Évolution des commissions", "Performance mensuelle sur les 12 derniers mois", '<svg class="chart" viewBox="0 0 760 280" preserveAspectRatio="none">' + svg + '</svg><div class="mu">■ Commissions mensuelles (FCFA)</div>', '<span class="pill">12 mois</span>') +
    panel("Répartition du réseau", "Statut des établissements affiliés", '<div class="dw"><div class="donut"><svg width="132" height="132"><circle cx="66" cy="66" r="52" stroke="rgba(255,255,255,.06)"/><circle cx="66" cy="66" r="52" stroke="#5EEAD4" stroke-dasharray="' + (326.7 * ratio) + ' 326.7"/></svg><div class="ctr"><div class="n">' + tb.affilies + '</div><div class="mu">TOTAL</div></div></div><div class="dl">' + li("#5EEAD4", "Confirmés", tb.confirmes) + li("#FBBF24", "En attente", tb.en_attente_souscription) + li("#7DD3FC", "Affiliés", tb.affilies) + '</div></div>') + '</section>' +
    panel("Mes établissements", "Liste des établissements parrainés via votre lien", table(["Établissement", "Affilié le", "Statut", "Commission"], rows), '<input id="q" placeholder="🔍 Rechercher un établissement...">') + suite + '</main></div>';
  /* Simulateur : tarifs annuels officiels de la plateforme */
  var tf = {}, offre = "basic", noms = { basic: "Basic", moyen: "Moyen", premium: "Premium" };
  var prix = function (k) { return Number((tf[k] && tf[k].annuel) || ((window.WGP_TARIF_DEFAUT || {})[k] || {}).annuel || 0); };
  var com1 = function (k, n) { return nb(Math.round(prix(k) * n * tb.taux / 100)) + " FCFA"; };
  var sim = function () {
    var n = Number($("nbr").value); $("nbv").textContent = n; $("sim").innerHTML = com1(offre, n).replace(" FCFA", "<small>FCFA</small>"); $("ex").textContent = com1("premium", 10) + " par an";
    $("tabs").innerHTML = Object.keys(noms).map(function (k) { return '<button class="tab' + (k === offre ? " on" : "") + '" data-k="' + k + '">' + noms[k] + " · " + nb(prix(k)) + " FCFA/an</button>"; }).join("");
  };
  $("nbr").oninput = sim;
  $("tabs").onclick = function (e) { var k = e.target.getAttribute("data-k"); if (k) { offre = k; sim(); } };
  sim();
  sb().from("plateforme_config").select("tarifs").eq("id", 1).maybeSingle().then(function (r) { if (r.data && r.data.tarifs) { tf = r.data.tarifs; sim(); } });
  logo(S.querySelector(".mark"));
  $("cp").onclick = function () { copier(L); };
  $("sh").onclick = function () { if (navigator.share) navigator.share({ title: "WonGoPro", text: "Rejoignez WonGoPro via mon lien personnel :", url: L }).catch(function () { }); else copier(L); };
  $("q").oninput = function () { var v = this.value.toLowerCase(); S.querySelectorAll("[data-r]").forEach(function (r) { r.style.display = r.cells[0].textContent.toLowerCase().indexOf(v) < 0 ? "none" : ""; }); };
  $("mp").onclick = monMdp;
  $("rf").onclick = async function () { this.classList.add("spin"); await openDash(); };
  $("lo").onclick = async function () { try { await sb().auth.signOut(); } catch (e) { } closeAmb(); location.href = location.pathname; };
}
function logo(el) { if (el && typeof WGP_LOGO !== "undefined") { el.textContent = ""; el.style.background = "#0A0F1E url(" + WGP_LOGO + ") no-repeat 50% 3%/145%"; } }
async function boot(n) {
  n = n || 0; if (!sb()) { if (n < 40) { setTimeout(function () { boot(n + 1); }, 250); } else { root().innerHTML = '<div class="am-login"><div class="am-lb">Connexion indisponible.</div></div>'; } return; }
  try {
    var s = await sb().auth.getSession();
    if (s.data && s.data.session) { var me = await sb().from("ambassadeurs").select("id,statut").eq("user_id", s.data.session.user.id).maybeSingle(); if (me.data && me.data.statut !== "desactive") { openDash(); return; } }
  } catch (e) { }
  showLogin();
}
/* Connexion depuis la page commune (écoles + ambassadeurs) */
async function profilAmb(uid) { var r = await sb().from("ambassadeurs").select("statut").eq("user_id", uid).maybeSingle(); return r.data; }
function entrer() { history.replaceState(null, "", location.pathname + "#ambassadeur"); openDash(); }
async function connexion(ident, pw) {
  var id = String(ident).trim().toLowerCase();
  if (!sb() || !/^[a-z0-9._-]{3,30}(@wongopro\.com)?$/.test(id)) return false;
  var r = await sb().auth.signInWithPassword({ email: id.indexOf("@") > 0 ? id : id + "@wongopro.com", password: pw });
  if (r.error) return false;                       // la connexion « école » prend le relais
  var me = await profilAmb(r.data.user.id); if (!me) return false;
  if (me.statut === "desactive") { await sb().auth.signOut(); throw new Error("Compte désactivé. Contactez WonGoPro."); }
  entrer(); return true;
}
async function reprendre() {
  try {
    var s = await sb().auth.getSession(); if (!s.data || !s.data.session) return false;
    var me = await profilAmb(s.data.session.user.id); if (!me || me.statut === "desactive") return false;
    entrer(); return true;
  } catch (e) { return false; }
}
function route() { var h = location.hash.toLowerCase(), q = new URLSearchParams(location.search); if (h === "#ambassadeur" || q.has("amb")) boot(); }
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", route); else route();
window.addEventListener("hashchange", route);

window.WGP_AMB = { connexion: connexion, reprendre: reprendre, attach: attach, onPaiement: onPaiement, onRecDel: onRecDel, reconcilier: reconcilier, refresh: refresh, go: go, nouveau: nouveau, modifier: modifier, mdp: mdp,
  statut: statut, valider: valider, payer: payer, pf: pf, primeCalc: primeCalc, primeValider: primeValider, primePayer: primePayer, exDef: exDef, copy: copier,
  ck: function (id, on) { if (on) AX.ck[id] = 1; else delete AX.ck[id]; redraw(); }, ex: function (e) { AX.ex = e; AX.pb = ""; AX.pdef = false; redraw(); } };
})();
