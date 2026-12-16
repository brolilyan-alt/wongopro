/* =====================================================================
   WonGoPro · backend Supabase pour WGPStore  (version corrigée + synchro multi-comptes + OPTIMISATION EGRESS)
   Tous les comptes d'un lycée (direction, secrétariat, censeur…) partagent les mêmes données EN DIRECT :
     - chaque enregistrement est FUSIONNÉ avec la version du serveur (plus d'écrasement) ;
     - chaque appareil vérifie toutes les 15 s un simple NUMÉRO DE VERSION (quelques octets) et ne
       télécharge les données que si un collègue a modifié quelque chose ;
     - l'écriture « voie rapide » ne lit plus le serveur quand personne d'autre n'a écrit ;
     - logo / cachets / signatures de l'espace parent : téléchargés une seule fois puis mis en cache ;
     - si le serveur refuse l'écriture (droits du rôle), un message l'indique au lieu de rester silencieux.
   Compatible avec l'ancien SQL : si les colonnes « version » / « updated_at » n'existent pas encore,
   le code retombe automatiquement sur l'ancien fonctionnement (exécutez wgp-egress-optim.sql pour activer le gain).
   Les clés URL + « anon » sont PUBLIQUES. N'y mettez JAMAIS « service_role ».
   ===================================================================== */
(function () {
  "use strict";
  var CFG = {
    url:  "https://etfsolphxlrcrrplqgus.supabase.co",
    anon: "sb_publishable_ziA0DsR4tWCulhLgdAtYuw_bLhHRGZU"
  };
  if (!window.supabase || CFG.url.indexOf("VOTRE") >= 0) {
    console.warn("WonGoPro : Supabase non configuré → mode local (localStorage)");
    return;
  }

  var sb = supabase.createClient(CFG.url, CFG.anon, { auth: { persistSession: true, autoRefreshToken: true } });
  var DATA_PREFIX = "wgp_etab_";
  var REG_KEY     = "wgp_registry";
  var KV_RE       = /^(bacblanc|wongopro)\.|^wp\./;
  var FORMULES = ["basic", "moyen", "premium"], PERIODES = ["mensuel", "semestriel", "annuel"];
  var cache = {}, ctx = null, pending = {}, timers = {}, known = null, adminBase = {}, adminVer = {};

  function phoneToEmail(tel) { return String(tel).replace(/\D/g, "") + "@tel.wongopro.app"; }
  function normIdent(x) { return String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, ""); }
  function identToEmail(x) { return normIdent(x) + "@wongopro.app"; }
  function loginEmail(x) {
    var t = String(x || "").trim();
    return (/^[+\d\s().-]+$/.test(t) && t.replace(/\D/g, "").length >= 7) ? phoneToEmail(t) : identToEmail(t);
  }
  async function callFn(body) {
    var tok = null;
    try { var ss = await Promise.race([sb.auth.getSession(), new Promise(function (_, rej) { setTimeout(function () { rej(new Error("session")); }, 8000); })]); tok = ss && ss.data && ss.data.session && ss.data.session.access_token; } catch (e) {}
    if (!tok) throw new Error("Session introuvable : déconnectez-vous puis reconnectez-vous.");
    var ctl = new AbortController(), tm = setTimeout(function () { ctl.abort(); }, 30000), res;
    try {
      res = await fetch(CFG.url.replace(/\/+$/, "") + "/functions/v1/gerer-comptes", {
        method: "POST", signal: ctl.signal,
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tok, "apikey": CFG.anon },
        body: JSON.stringify(body)
      });
    } catch (e) {
      throw new Error(e && e.name === "AbortError" ? "Le serveur ne répond pas (30 s). Vérifiez que la fonction « gerer-comptes » est bien déployée." : "Connexion au serveur impossible (réseau ou CORS). Détail : " + (e && e.message));
    } finally { clearTimeout(tm); }
    var txt = "", j = null;
    try { txt = await res.text(); j = JSON.parse(txt); } catch (e) {}
    if (!res.ok) {
      var m = (j && (j.erreur || j.message || j.msg)) || txt.slice(0, 200) || "réponse vide";
      if (res.status === 404) m = "La fonction « gerer-comptes » est introuvable sur Supabase (404). Vérifiez son nom.";
      else if (res.status === 401) m = "Refusé par Supabase (401) : désactivez « Verify JWT » sur la fonction. " + m;
      throw new Error(m + " [" + res.status + "]");
    }
    if (j && j.erreur) throw new Error(j.erreur);
    return j;
  }
  function stripHashes(v) {
    try {
      var d = JSON.parse(v), ch = false;
      if (Array.isArray(d.USERS)) d.USERS.forEach(function (u) { if (u && u.h !== undefined) { delete u.h; ch = true; } });
      return ch ? JSON.stringify(d) : v;
    } catch (e) { return v; }
  }
  function say(m) { try { toast(m); } catch (e) { alert(m); } }
  function managed(k) { return k.indexOf(DATA_PREFIX) === 0 || k === REG_KEY || KV_RE.test(k); }
  function isAdmin() { return !!(ctx && ctx.admin); }
  /* compte « lycée » qui partage le bloc de données (direction, secrétariat, censeur, enseignants…) */
  function isSchool() { return !!(ctx && ctx.etab && !ctx.admin && !ctx.parent && !ctx.mustChange); }

  /* =====================================================================
     LECTURES / ÉCRITURES etab_data AVEC NUMÉRO DE VERSION (tolérantes si la colonne n'existe pas encore)
     ===================================================================== */
  async function getDataRow(id) {
    var r = await sb.from("etab_data").select("data,version").eq("etab_id", id).maybeSingle();
    if (r.error && /version/i.test(r.error.message || "")) r = await sb.from("etab_data").select("data").eq("etab_id", id).maybeSingle();
    return r;
  }
  async function getKvRows(id) {
    var r = await sb.from("etab_kv").select("key,value,updated_at").eq("etab_id", id);
    if (r.error && /updated_at/i.test(r.error.message || "")) r = await sb.from("etab_kv").select("key,value").eq("etab_id", id);
    return r;
  }
  async function updData(id, obj, ver) {
    var q = sb.from("etab_data").update({ data: obj }).eq("etab_id", id);
    if (ver != null) q = q.eq("version", ver);
    var r = await q.select("etab_id,version");
    if (r.error && ver == null && /version/i.test(r.error.message || "")) r = await sb.from("etab_data").update({ data: obj }).eq("etab_id", id).select("etab_id");
    return r;
  }
  function maxStamp(rows) {
    var m = "1970-01-01T00:00:00Z";
    (rows || []).forEach(function (r) { if (r.updated_at && r.updated_at > m) m = r.updated_at; });
    return m;
  }

  /* =====================================================================
     MODE HORS LIGNE (direction uniquement)
     ===================================================================== */
  var OFF = { pwdMem: null, dirty: {}, kvq: {}, outbox: [], base: {}, lists: {}, ver: {}, kvSince: {}, netDown: false, syncing: false, needLogin: false, session: "", lastSync: 0, queuedAt: 0, listeners: [] };
  var ACTIVE_KEY = "wgp_off_active";
  function delay(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function isNetErr(e) {
    var m = String((e && (e.message || e.error_description)) || e || "");
    return !navigator.onLine || (e && e.status === 0) || /failed to fetch|fetch failed|networkerror|network request failed|load failed|timed? ?out|aborted|err_internet|connexion au serveur impossible|connexion impossible/i.test(m);
  }
  function probe() {
    var ctl = new AbortController(), tm = setTimeout(function () { ctl.abort(); }, 4000);
    return fetch(CFG.url.replace(/\/+$/, "") + "/auth/v1/health", { mode: "no-cors", cache: "no-store", signal: ctl.signal })
      .then(function () { clearTimeout(tm); return true; }, function () { clearTimeout(tm); return false; });
  }
  var idbP = null;
  function idb() {
    if (idbP) return idbP;
    idbP = new Promise(function (res, rej) {
      var q = indexedDB.open("wgp_offline", 1);
      q.onupgradeneeded = function () { q.result.createObjectStore("kv"); };
      q.onsuccess = function () { res(q.result); };
      q.onerror = function () { rej(q.error); };
    });
    return idbP;
  }
  function idbGet(k) { return idb().then(function (d) { return new Promise(function (res, rej) { var r = d.transaction("kv").objectStore("kv").get(k); r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); }); }
  function idbSet(k, v) { return idb().then(function (d) { return new Promise(function (res, rej) { var t = d.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = function () { res(); }; t.onerror = function () { rej(t.error); }; }); }); }
  function persistable() { return !!(ctx && ctx.profil && ctx.etab && !ctx.admin && !ctx.parent && !ctx.mustChange && ctx.profil.role === "direction"); }
  var persistT = null;
  function persistSoon() { if (!persistable()) return; clearTimeout(persistT); persistT = setTimeout(persistNow, 400); }
  function persistNow() {
    if (!persistable()) return Promise.resolve();
    var st = { cache: cache, ctx: { profil: ctx.profil, etab: ctx.etab, abo: ctx.abo }, base: OFF.base, dirty: OFF.dirty, kvq: OFF.kvq, outbox: OFF.outbox, lists: OFF.lists, t: Date.now() };
    return idbSet("state:" + ctx.profil.user_id, st).catch(function () {});
  }
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") persistNow(); });
  window.addEventListener("pagehide", function () { persistNow(); });
  function pendingCount() { var n = OFF.outbox.length + Object.keys(OFF.kvq).length; Object.keys(OFF.dirty).forEach(function (k) { if (OFF.dirty[k] === 2) n++; }); return n; }
  function offState() {
    return { enabled: persistable(), online: navigator.onLine && !OFF.netDown, pending: pendingCount(), syncing: OFF.syncing, needLogin: OFF.needLogin,
             offlineSession: !!OFF.session, last: OFF.lastSync, items: OFF.outbox.map(function (o) { return o.label || o.name; }) };
  }
  function emit() { var s = offState(); OFF.listeners.forEach(function (f) { try { f(s); } catch (e) {} }); }
  window.addEventListener("online", function () { OFF.netDown = false; emit(); tryAuto(); pullAll(); });
  window.addEventListener("offline", function () { OFF.netDown = true; emit(); });

  /* ---------- fusion à 3 voies (base = dernier état connu du serveur, ours = local, theirs = serveur actuel) ---------- */
  function same(a, b) { return canon(a) === canon(b); }
  function isObj(x) { return x && typeof x === "object" && !Array.isArray(x); }
  function idOf(x) { return isObj(x) ? (x.id != null ? "i:" + x.id : x.ref != null ? "r:" + x.ref : x.key != null ? "k:" + x.key : null) : null; }
  function merge(b, o, t) {
    if (same(o, t)) return o;
    if (same(b, o)) return t;
    if (same(b, t)) return o;
    if (isObj(o) && isObj(t)) {
      var bb = isObj(b) ? b : {}, out = {}, ks = {};
      Object.keys(o).concat(Object.keys(t), Object.keys(bb)).forEach(function (k) { ks[k] = 1; });
      Object.keys(ks).forEach(function (k) {
        var inO = k in o, inT = k in t, inB = k in bb;
        if (inO && inT) out[k] = merge(bb[k], o[k], t[k]);
        else if (inO) { if (!inB || !same(bb[k], o[k])) out[k] = o[k]; }
        else if (inT) { if (!inB || !same(bb[k], t[k])) out[k] = t[k]; }
      });
      return out;
    }
    if (Array.isArray(o) && Array.isArray(t)) return mergeArr(Array.isArray(b) ? b : [], o, t);
    return o;
  }
  function mergeArr(b, o, t) {
    var key = function (x) { var k = idOf(x); return k || ("j:" + canon(x)); };
    var mb = {}, mo = {}, mt = {}, order = [], seen = {};
    b.forEach(function (x) { mb[key(x)] = x; });
    o.forEach(function (x) { mo[key(x)] = x; });
    t.forEach(function (x) { var k = key(x); mt[k] = x; if (!seen[k]) { seen[k] = 1; order.push(k); } });
    o.forEach(function (x) { var k = key(x); if (!seen[k]) { seen[k] = 1; order.push(k); } });
    var out = [];
    order.forEach(function (k) {
      var inB = k in mb, inO = k in mo, inT = k in mt;
      if (inO && inT) out.push(isObj(mo[k]) && isObj(mt[k]) ? merge(inB ? mb[k] : {}, mo[k], mt[k]) : mo[k]);
      else if (inO) { if (!inB || !same(mb[k], mo[k])) out.push(mo[k]); }
      else if (inT) { if (!inB || !same(mb[k], mt[k])) out.push(mt[k]); }
    });
    return out;
  }
  function canon(x) {
    if (Array.isArray(x)) return "[" + x.map(canon).join(",") + "]";
    if (x && typeof x === "object") return "{" + Object.keys(x).sort().map(function (k) { return JSON.stringify(k) + ":" + canon(x[k]); }).join(",") + "}";
    return JSON.stringify(x === undefined ? null : x);
  }

  /* ---------- ENVOI des données d'un lycée ----------
     VOIE RAPIDE : si personne n'a écrit depuis notre dernière lecture (même numéro de version), on écrit
                   directement, sans rien télécharger.
     VOIE LENTE  : un collègue a écrit entre-temps (ou version inconnue) → lecture serveur → fusion → écriture. */
  async function syncData(id) {
    var key = DATA_PREFIX + id, r, u, merged, s;
    var oursStr = cache[key], ours = {}, base = {};
    try { ours = JSON.parse(oursStr || "{}"); } catch (e) {}
    try { base = JSON.parse(OFF.base[id] || "{}"); } catch (e) {}

    if (OFF.ver[id] != null) {
      s = oursStr || "{}";
      try { u = await updData(id, JSON.parse(stripHashes(s)), OFF.ver[id]); } catch (e) { u = { error: e }; }
      if (u.error && isNetErr(u.error)) { OFF.netDown = true; if (persistable()) { OFF.dirty[id] = 2; persistSoon(); } emit(); return false; }
      if (!u.error && u.data && u.data.length) {
        OFF.ver[id] = u.data[0].version; OFF.base[id] = s;
        delete OFF.dirty[id]; OFF.netDown = false;
        persistSoon(); emit();
        return true;
      }
      /* 0 ligne (un collègue a écrit) ou erreur : on passe à la voie lente, qui fusionne */
    }

    try { r = await getDataRow(id); } catch (e) { r = { error: e }; }
    if (r.error || !r.data) {
      if (isNetErr(r.error || {})) { OFF.netDown = true; if (persistable()) { OFF.dirty[id] = 2; persistSoon(); } }
      else if (persistable()) OFF.needLogin = true;
      emit(); return false;
    }
    var theirs = r.data.data || {};
    merged = merge(base, ours, theirs); s = JSON.stringify(merged);
    try { u = await updData(id, JSON.parse(stripHashes(s)), null); } catch (e) { u = { error: e }; }
    if (u.error) {
      if (isNetErr(u.error)) { OFF.netDown = true; if (persistable()) { OFF.dirty[id] = 2; persistSoon(); } }
      else if (/LIMITE_ELEVES/.test(u.error.message || "")) {
        say("Offre non activée : 5 élèves maximum. Activez l'offre pour en inscrire davantage.");
        try { await refreshData(); Store.load(); draw(); } catch (e) {}
      } else { console.error("sync etab_data", u.error); say("Synchronisation impossible (" + (u.error.message || "erreur") + ")."); }
      emit(); return false;
    }
    if (!u.data || !u.data.length) {   /* aucune ligne modifiée = écriture refusée par les droits (RLS) du serveur, sans message d'erreur */
      console.error("etab_data : écriture refusée (0 ligne) pour le rôle", ctx && ctx.profil && ctx.profil.role);
      say("Vos modifications ne sont PAS enregistrées : le serveur refuse l'écriture pour le rôle « " + ((ctx && ctx.profil && ctx.profil.role) || "?") + " ». Il faut autoriser ce rôle sur la table etab_data (Supabase).");
      emit(); return false;
    }
    OFF.base[id] = s;
    if (u.data[0] && u.data[0].version != null) OFF.ver[id] = u.data[0].version; else delete OFF.ver[id];
    delete OFF.dirty[id]; OFF.netDown = false;
    if (cache[key] === oursStr) {                               /* rien n'a été tapé entre-temps : on adopte la version fusionnée */
      if (!same(merged, ours)) { cache[key] = s; try { Store.load(); draw(); } catch (e) {} }
    }
    persistSoon(); emit();
    return true;
  }
  async function syncKv() {
    var ks = Object.keys(OFF.kvq);
    for (var i = 0; i < ks.length; i++) {
      var k = ks[i], v = OFF.kvq[k], r;
      try { r = v === null ? await sb.from("etab_kv").delete().eq("etab_id", ctx.etab.id).eq("key", k) : await sb.from("etab_kv").upsert({ etab_id: ctx.etab.id, key: k, value: v }, { onConflict: "etab_id,key" }); } catch (e) { r = { error: e }; }
      if (r.error) { if (isNetErr(r.error)) { OFF.netDown = true; return false; } console.error("sync kv", k, r.error); }
      delete OFF.kvq[k];
    }
    return true;
  }
  function queueKv(k, v) { OFF.kvq[k] = v; OFF.netDown = true; persistSoon(); emit(); }
  async function flushOutbox() {
    while (OFF.outbox.length) {
      var it = OFF.outbox[0];
      try { await ORIG[it.name].apply(null, it.args); }
      catch (e) {
        if (isNetErr(e)) { OFF.netDown = true; emit(); return false; }
        OFF.outbox.shift(); persistSoon(); emit();
        say("Une action en attente a été refusée par le serveur : " + (e && e.message || "erreur"));
        continue;
      }
      OFF.outbox.shift(); persistSoon(); emit();
    }
    return true;
  }
  async function syncAll() {
    if (OFF.syncing || !persistable()) return;
    OFF.syncing = true; emit();
    try {
      var s = null; try { s = (await sb.auth.getSession()).data.session; } catch (e) {}
      if (!s && OFF.pwdMem) {
        try { var lr = await sb.auth.signInWithPassword({ email: loginEmail(OFF.pwdMem.x), password: OFF.pwdMem.pwd }); if (!lr.error) s = lr.data && lr.data.session; else if (isNetErr(lr.error)) { OFF.netDown = true; return; } } catch (e) {}
      }
      if (!s) { OFF.needLogin = true; return; }
      OFF.needLogin = false;
      var ids = Object.keys(OFF.dirty).filter(function (k) { return OFF.dirty[k] === 2; });
      for (var i = 0; i < ids.length; i++) { if (!(await syncData(ids[i]))) return; }
      if (!(await syncKv())) return;
      if (!(await flushOutbox())) return;
      OFF.lastSync = Date.now(); OFF.netDown = false;
    } finally { OFF.syncing = false; persistSoon(); emit(); }
  }
  async function tryAuto() {
    if (OFF.syncing || !persistable() || (!pendingCount() && !OFF.netDown)) return;
    if (!(await probe())) { OFF.netDown = true; emit(); return; }
    OFF.netDown = false; await syncAll();
  }
  setInterval(tryAuto, 20000);
  /* ---------- connexion hors ligne (condensé du mot de passe, jamais le mot de passe) ---------- */
  function b64(buf) { var s = ""; new Uint8Array(buf).forEach(function (b) { s += String.fromCharCode(b); }); return btoa(s); }
  async function pbk(pwd, salt) {
    var k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pwd), "PBKDF2", false, ["deriveBits"]);
    return b64(await crypto.subtle.deriveBits({ name: "PBKDF2", salt: salt, iterations: 120000, hash: "SHA-256" }, k, 256));
  }
  async function storeCred(x, pwd) {
    try { var salt = crypto.getRandomValues(new Uint8Array(16)); await idbSet("cred:" + loginEmail(x), { uid: ctx.profil.user_id, salt: b64(salt), hash: await pbk(pwd, salt) }); } catch (e) {}
  }
  async function checkCred(x, pwd) {
    var c = null; try { c = await idbGet("cred:" + loginEmail(x)); } catch (e) {}
    if (!c) return null;
    var salt = Uint8Array.from(atob(c.salt), function (ch) { return ch.charCodeAt(0); });
    return (await pbk(pwd, salt)) === c.hash ? c : false;
  }
  async function offlineEnter(uid) {
    var st = null; try { st = await idbGet("state:" + uid); } catch (e) {}
    if (!st || !st.ctx || !st.ctx.etab) return null;
    cache = st.cache || {}; OFF.base = st.base || {}; OFF.dirty = st.dirty || {}; OFF.kvq = st.kvq || {}; OFF.outbox = st.outbox || []; OFF.lists = st.lists || {};
    OFF.ver = {}; OFF.kvSince = {};     /* versions inconnues hors ligne → la 1re synchro passera par la voie lente (fusion) */
    ctx = { profil: st.ctx.profil, etab: st.ctx.etab, abo: st.ctx.abo, admin: false, offline: true };
    OFF.session = "offline"; OFF.netDown = true;
    try { localStorage.setItem(ACTIVE_KEY, uid); } catch (e) {}
    WGPStore.setBackend(backend, "supabase");
    emit(); return ctx;
  }

  /* ---------- écritures en arrière-plan, regroupées ---------- */
  function schedule(k, fn) { pending[k] = fn; clearTimeout(timers[k]); timers[k] = setTimeout(function () { run(k); }, 800); }
  function run(k) { var f = pending[k]; if (!f) return Promise.resolve(); delete pending[k]; clearTimeout(timers[k]); return f(); }
  function flushAll() { return Promise.all(Object.keys(pending).map(run)); }
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") flushAll(); });
  window.addEventListener("pagehide", flushAll);

  /* Tous les comptes du lycée : même chemin, jamais d'écrasement du travail des collègues */
  async function pushData(id, v) {
    if (!ctx || !id || isAdmin()) return;
    if (persistable()) {
      if (OFF.dirty[id] === 2) return syncData(id);
      if (!navigator.onLine) { OFF.dirty[id] = 2; OFF.netDown = true; persistSoon(); emit(); return; }
    }
    return syncData(id);
  }
  async function pushAdminData(id, v) {
    var base = {}, nw;
    try { base = JSON.parse(adminBase[id] || "{}"); nw = JSON.parse(v); } catch (e) { return; }
    var patch = {}, n = 0;
    Object.keys(nw).forEach(function (k) { if (JSON.stringify(nw[k]) !== JSON.stringify(base[k])) { patch[k] = nw[k]; n++; } });
    if (!n) return;
    var r = await sb.rpc("patch_etab_data", { p_etab: id, p_patch: patch });
    if (r.error) {
      console.error("patch_etab_data", r.error);
      say(/LIMITE_ELEVES/.test(r.error.message || "") ? "Offre non activée : 5 élèves maximum."
          : "Enregistrement impossible : " + (r.error.message || "erreur") + " (SQL à jour ?)");
      return;
    }
    adminBase[id] = v;
    delete adminVer[id];   /* la version serveur a changé : elle sera relue au prochain rafraîchissement */
  }

  /* ROLEX : couvert par pullAll() (version) ; on ne garde que la vérification au retour sur l'onglet */
  async function syncRolex() {
    if (!ctx || !ctx.etab || isAdmin()) return;
    var r = await sb.from("etab_data").select("rolex:data->ROLEX").eq("etab_id", ctx.etab.id).maybeSingle();
    if (r.error || !r.data) return;
    var key = DATA_PREFIX + ctx.etab.id, cur;
    try { cur = JSON.parse(cache[key] || "{}"); } catch (e) { return; }
    var srv = r.data.rolex == null ? null : r.data.rolex;
    if (canon(srv) === canon(cur.ROLEX == null ? null : cur.ROLEX)) return;
    if (srv == null) delete cur.ROLEX; else cur.ROLEX = srv;
    cache[key] = JSON.stringify(cur);
    try { Store.load(); draw(); } catch (e) {}
  }
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") syncRolex(); });

  /* ---------- RELECTURE périodique : on récupère les modifications des collègues (secrétariat ↔ direction…) ----------
     Toutes les 15 s on ne lit que le NUMÉRO DE VERSION ; les données ne sont téléchargées que s'il a changé. */
  var pulling = false;
  async function pullAll() {
    if (pulling || !isSchool() || ctx.offline || !navigator.onLine) return;
    var id = ctx.etab.id, key = DATA_PREFIX + id;
    if (pending[key] || OFF.dirty[id] || OFF.syncing) return;               /* des modifications locales attendent : on les envoie d'abord */
    var a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;           /* pas de rafraîchissement pendant la saisie */
    pulling = true;
    try {
      var changed = false, need = true;
      var v = await sb.from("etab_data").select("version").eq("etab_id", id).maybeSingle();
      if (!v.error && v.data && v.data.version != null) need = (v.data.version !== OFF.ver[id]);   /* sinon (SQL pas à jour) : ancien comportement */
      if (need) {
        var r = await getDataRow(id);
        if (!r.error && r.data && !pending[key]) {
          var theirs = r.data.data || {}, base = {}, ours = {};
          try { base = JSON.parse(OFF.base[id] || "{}"); ours = JSON.parse(cache[key] || "{}"); } catch (e) {}
          if (r.data.version != null) OFF.ver[id] = r.data.version;
          if (!same(base, theirs)) {
            var merged = merge(base, ours, theirs);
            cache[key] = JSON.stringify(merged); OFF.base[id] = JSON.stringify(theirs); changed = true;
            if (!same(merged, theirs)) schedule(key, function () { return pushData(id, cache[key]); });
          }
        }
      }
      /* etab_kv : seulement les lignes modifiées depuis la dernière lecture */
      var since = OFF.kvSince[id] || "1970-01-01T00:00:00Z", since2 = since, kv, legacy = false;
      kv = await sb.from("etab_kv").select("key,value,updated_at").eq("etab_id", id).gt("updated_at", since);
      if (kv.error && /updated_at/i.test(kv.error.message || "")) { legacy = true; kv = await sb.from("etab_kv").select("key,value").eq("etab_id", id); }
      if (!kv.error && kv.data) {
        kv.data.forEach(function (x) {
          if (x.updated_at && x.updated_at > since2) since2 = x.updated_at;
          if (!pending[x.key] && !(x.key in OFF.kvq) && cache[x.key] !== x.value) { cache[x.key] = x.value; changed = true; }
        });
        if (!legacy) OFF.kvSince[id] = since2;
      }
      if (changed) { try { Store.load(); draw(); } catch (e) {} persistSoon(); }
    } catch (e) { /* réseau : on réessaiera */ }
    finally { pulling = false; }
  }
  setInterval(function () { if (document.visibilityState === "visible") pullAll(); }, 15000);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") pullAll(); });

  async function pushKv(k, v) {
    if (!ctx || !ctx.etab) return;
    if (persistable() && !navigator.onLine) { queueKv(k, v); return; }
    var r; try { r = await sb.from("etab_kv").upsert({ etab_id: ctx.etab.id, key: k, value: v }, { onConflict: "etab_id,key" }); } catch (e) { r = { error: e }; }
    if (r.error) { if (persistable() && isNetErr(r.error)) { queueKv(k, v); return; } console.error("sync etab_kv", k, r.error); }
  }
  async function delKv(k) {
    if (!ctx || !ctx.etab) return;
    if (persistable() && !navigator.onLine) { queueKv(k, null); return; }
    var r; try { r = await sb.from("etab_kv").delete().eq("etab_id", ctx.etab.id).eq("key", k); } catch (e) { r = { error: e }; }
    if (r && r.error && persistable() && isNetErr(r.error)) queueKv(k, null);
  }
  async function refreshData() {
    var d = await getDataRow(ctx.etab.id);
    if (d.data) {
      cache[DATA_PREFIX + ctx.etab.id] = JSON.stringify(d.data.data || {});
      OFF.base[ctx.etab.id] = cache[DATA_PREFIX + ctx.etab.id];
      if (d.data.version != null) OFF.ver[ctx.etab.id] = d.data.version; else delete OFF.ver[ctx.etab.id];
    }
  }

  /* ---------- registre de l'administrateur  ↔  tables ---------- */
  function splitReg(reg) {
    var fin = reg.fin || {}, rest = {}, prive = {};
    Object.keys(reg).forEach(function (k) { if (k !== "admin" && k !== "etabs" && k !== "lastEtab" && k !== "fin") rest[k] = reg[k]; });
    Object.keys(fin).forEach(function (k) { if (k !== "abo" && k !== "tarif" && k !== "contact") prive[k] = fin[k]; });
    return { reglages: rest, prive: prive, tarifs: fin.tarif || {}, contact: fin.contact || {}, abo: fin.abo || {} };
  }
  function cfgStr(s) {
    return JSON.stringify({ depot: s.contact.depot || "", appel: s.contact.appel || "", tarifs: s.tarifs, reglages: s.reglages });
  }
  function rowEtab(e) { return { nom: e.nom, province: e.province || null, ville: e.ville || null, actif: e.actif !== false, demo: !!e.demo }; }
  function rowAbo(a, prev) {
    a = a || {};
    return { formule: FORMULES.indexOf(a.formule) >= 0 ? a.formule : (prev ? prev.formule : "premium"),
             periode: PERIODES.indexOf(a.periode) >= 0 ? a.periode : (prev ? prev.periode : "annuel"),
             montant: +a.montant || 0, fin: a.fin || null };
  }

  async function syncRegistry(v) {
    if (!isAdmin() || !known) return;
    var reg; try { reg = JSON.parse(v); } catch (e) { return; }
    var s = splitReg(reg), errs = [], r;
    for (var i = 0; i < (reg.etabs || []).length; i++) {
      var e = reg.etabs[i];
      if (!known.etabs[e.id]) continue;
      var row = rowEtab(e);
      if (JSON.stringify(row) !== JSON.stringify(known.etabs[e.id])) {
        r = await sb.from("etablissements").update(row).eq("id", e.id);
        if (r.error) errs.push(r.error.message); else known.etabs[e.id] = row;
      }
      if (s.abo[e.id]) {
        var ar = rowAbo(s.abo[e.id], known.abo[e.id]);
        if (JSON.stringify(ar) !== JSON.stringify(known.abo[e.id])) {
          r = await sb.from("abonnements").update(ar).eq("etab_id", e.id);
          if (r.error) errs.push(r.error.message); else known.abo[e.id] = ar;
        }
      }
    }
    var cs = cfgStr(s);
    if (cs !== known.cfg) {
      r = await sb.from("plateforme_config").update(JSON.parse(cs)).eq("id", 1);
      if (r.error) errs.push(r.error.message); else known.cfg = cs;
    }
    var ps = JSON.stringify(s.prive);
    if (ps !== known.prive) {
      r = await sb.from("plateforme_prive").upsert({ id: 1, data: s.prive });
      if (r.error) errs.push("plateforme_prive : " + r.error.message); else known.prive = ps;
    }
    if (errs.length) { console.error("sync admin", errs); say("Synchronisation admin incomplète : " + errs[0]); }
  }

  /* Administrateur : on ne télécharge les données d'un établissement que si sa version a changé depuis la dernière lecture */
  async function enterAdmin(p) {
    await flushAll();
    var res = await Promise.all([
      sb.from("etablissements").select("*").order("created_at"),
      sb.from("abonnements").select("*"),
      sb.from("etab_data").select("etab_id,version"),
      sb.from("plateforme_config").select("*").eq("id", 1).maybeSingle(),
      sb.from("plateforme_prive").select("data").eq("id", 1).maybeSingle()
    ]);
    var legacy = false;
    if (res[2].error && /version/i.test(res[2].error.message || "")) {       /* SQL pas encore à jour : ancien fonctionnement */
      legacy = true; res[2] = await sb.from("etab_data").select("etab_id,data");
    }
    for (var i = 0; i < 3; i++) if (res[i].error) throw new Error(res[i].error.message);
    var cfg = res[3].data || {}, prive = (res[4].data && res[4].data.data) || {};
    var etabs = res[0].data || [], abos = res[1].data || [], datas = res[2].data || [];

    var keep = {}, keepBase = {}, keepVer = {};
    if (!legacy) datas.forEach(function (d) {
      var k = DATA_PREFIX + d.etab_id;
      if (adminVer[d.etab_id] != null && adminVer[d.etab_id] === d.version && (k in cache) && adminBase[d.etab_id] != null) {
        keep[k] = cache[k]; keepBase[d.etab_id] = adminBase[d.etab_id]; keepVer[d.etab_id] = d.version;
      }
    });
    cache = keep; adminBase = keepBase; adminVer = keepVer;
    known = { etabs: {}, abo: {}, cfg: "", prive: "" };

    if (legacy) {
      datas.forEach(function (d) { cache[DATA_PREFIX + d.etab_id] = adminBase[d.etab_id] = JSON.stringify(d.data || {}); });
    } else {
      var need = datas.filter(function (d) { return !((DATA_PREFIX + d.etab_id) in cache); }).map(function (d) { return d.etab_id; });
      for (var j = 0; j < need.length; j += 10) {
        var rd = await sb.from("etab_data").select("etab_id,data,version").in("etab_id", need.slice(j, j + 10));
        if (rd.error) throw new Error(rd.error.message);
        rd.data.forEach(function (d) {
          cache[DATA_PREFIX + d.etab_id] = adminBase[d.etab_id] = JSON.stringify(d.data || {});
          adminVer[d.etab_id] = d.version;
        });
      }
    }

    var reg = Object.assign({}, cfg.reglages || {});
    reg.admin = { id: p.identifiant || "admin", nom: p.nom || "Administrateur" };
    reg.lastEtab = null;
    reg.fin = Object.assign({}, prive, { abo: {}, tarif: cfg.tarifs || {}, contact: { depot: cfg.depot || "", appel: cfg.appel || "" } });
    reg.etabs = etabs.map(function (e) {
      var a = abos.filter(function (x) { return x.etab_id === e.id; })[0] || {};
      reg.fin.abo[e.id] = { formule: a.formule, periode: a.periode, montant: a.montant, fin: a.fin || "" };
      known.etabs[e.id] = rowEtab(e);
      known.abo[e.id] = rowAbo(a);
      return { id: e.id, nom: e.nom, province: e.province, ville: e.ville, actif: e.actif, demo: e.demo,
               serie: e.serie, code: e.code, formule: a.formule, createdAt: (e.created_at || "").slice(0, 10) };
    });
    var s0 = splitReg(reg);
    known.cfg = cfgStr(s0); known.prive = JSON.stringify(s0.prive);
    cache[REG_KEY] = JSON.stringify(reg);

    ctx = { profil: p, admin: true };
    WGPStore.setBackend(backend, "supabase");
    return ctx;
  }

  /* ---------- backend synchrone attendu par WGPStore ---------- */
  var backend = {
    get: function (k) {
      if (managed(k)) return Object.prototype.hasOwnProperty.call(cache, k) ? cache[k] : null;
      return localStorage.getItem(k);
    },
    set: function (k, v) {
      if (!managed(k)) return localStorage.setItem(k, v);
      cache[k] = v;
      if (persistable() && !isAdmin()) { if (k.indexOf(DATA_PREFIX) === 0 && !OFF.dirty[k.slice(DATA_PREFIX.length)]) OFF.dirty[k.slice(DATA_PREFIX.length)] = 1; persistSoon(); }
      if (k.indexOf(DATA_PREFIX) === 0) {
        var id = k.slice(DATA_PREFIX.length);
        schedule(k, function () { return isAdmin() ? pushAdminData(id, v) : pushData(id, v); });
      } else if (k === REG_KEY) {
        if (isAdmin()) schedule(k, function () { return syncRegistry(v); });
      } else if (KV_RE.test(k) && !isAdmin()) {
        schedule(k, function () { return pushKv(k, v); });
      }
    },
    remove: function (k) {
      if (!managed(k)) return localStorage.removeItem(k);
      delete cache[k];
      if (KV_RE.test(k) && !isAdmin()) delKv(k);
    },
    keys: function () {
      var a = Object.keys(cache);
      for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (!managed(k)) a.push(k); }
      return a;
    }
  };

  /* ---------- session ---------- */
  async function loadSession() {
    var s = (await sb.auth.getSession()).data.session;
    if (!s) return null;
    var p = (await sb.from("profils").select("*").eq("user_id", s.user.id).maybeSingle()).data;
    if (!p) return null;
    if (p.is_platform_admin && !p.etab_id) return enterAdmin(p);

    if (p.actif === false) { await sb.auth.signOut(); throw new Error("Compte désactivé. Contactez la direction de votre établissement."); }
    if (p.doit_changer_mdp) { ctx = { profil: p, mustChange: true, admin: false }; return ctx; }
    if (p.role === "parent") { ctx = { profil: p, parent: true, admin: false }; return ctx; }

    var id = p.etab_id, st = null;
    if (p.role === "direction") { try { st = await idbGet("state:" + p.user_id); } catch (e) {} }
    var res = await Promise.all([
      sb.from("etablissements").select("*").eq("id", id).single(),
      sb.from("abonnements").select("*").eq("etab_id", id).single(),
      getDataRow(id),
      getKvRows(id),
      sb.from("plateforme_config").select("*").eq("id", 1).maybeSingle()
    ]);
    var e = res[0].data, a = res[1].data, d = res[2].data, kv = res[3].data || [], cfg = res[4].data || {};
    if (!e) throw new Error("Espace introuvable");
    if (e.actif === false) { await sb.auth.signOut(); throw new Error("Espace suspendu. Contactez l'administrateur WonGoPro."); }
    if (!d) throw new Error("Données de l'espace inaccessibles");

    cache = {};
    cache[DATA_PREFIX + id] = JSON.stringify(d.data || {});
    kv.forEach(function (r) { cache[r.key] = r.value; });
    OFF.base = {}; OFF.base[id] = cache[DATA_PREFIX + id]; OFF.dirty = {}; OFF.kvq = {}; OFF.outbox = []; OFF.lists = {}; OFF.session = ""; OFF.needLogin = false;
    OFF.ver = {}; if (d.version != null) OFF.ver[id] = d.version;
    OFF.kvSince = {}; OFF.kvSince[id] = maxStamp(kv);
    if (st) {
      OFF.outbox = st.outbox || []; OFF.lists = st.lists || {}; OFF.kvq = st.kvq || {};
      if (st.dirty && st.dirty[id]) {
        try {
          var ours = JSON.parse((st.cache || {})[DATA_PREFIX + id] || "{}"), base0 = JSON.parse((st.base || {})[id] || "{}");
          cache[DATA_PREFIX + id] = JSON.stringify(merge(base0, ours, d.data || {}));
          OFF.base[id] = (st.base || {})[id] || OFF.base[id]; OFF.dirty[id] = 2;
        } catch (e) {}
      }
      Object.keys(OFF.kvq).forEach(function (k) { if (OFF.kvq[k] === null) delete cache[k]; else cache[k] = OFF.kvq[k]; });
    }

    var reg = Object.assign({}, cfg.reglages || {}, {
      etabs: [{ id: id, nom: e.nom, province: e.province, ville: e.ville, actif: e.actif, demo: e.demo, serie: e.serie, code: e.code,
                formule: a.formule, createdAt: (e.created_at || "").slice(0, 10) }],
      lastEtab: id,
      fin: { abo: {}, tarif: cfg.tarifs || {}, contact: { depot: cfg.depot || "", appel: cfg.appel || "" } }
    });
    reg.fin.abo[id] = { formule: a.formule, periode: a.periode, montant: a.montant, fin: a.fin || "" };
    cache[REG_KEY] = JSON.stringify(reg);

    ctx = { profil: p, etab: e, abo: a, admin: false };
    WGPStore.setBackend(backend, "supabase");
    if (persistable()) { try { localStorage.setItem(ACTIVE_KEY, p.user_id); } catch (e) {} persistSoon(); if (pendingCount()) setTimeout(tryAuto, 1500); emit(); }
    return ctx;
  }

  /* ---------- API ---------- */
  function rpcOr(name, args, dflt) {
    return async function () {
      var r = await sb.rpc(name, args.apply(null, arguments));
      if (r.error) throw new Error(r.error.message);
      return r.data === undefined || r.data === null ? (Array.isArray(dflt) ? [] : dflt) : r.data;
    };
  }
  var urlMemo = {};   /* URL signées réutilisées : le navigateur peut alors garder le PDF en cache */
  window.WGPSupabase = {
    sb: sb,
    ctx: function () { return ctx; },
    restore: loadSession,
    flush: flushAll,
    enterAdmin: enterAdmin,
    refreshAdmin: async function () { if (isAdmin()) { await flushAll(); await enterAdmin(ctx.profil); } },
    /* force une relecture immédiate des données partagées du lycée */
    rafraichir: function () { return pullAll(); },

    /* Réglages publics (fonds, tarifs…) : au plus une lecture toutes les 10 minutes par appareil */
    loadPublic: async function () {
      try {
        var t = +localStorage.getItem("wgp_pub_t") || 0, c0 = JSON.parse(localStorage.getItem(REG_KEY) || "null");
        if (c0 && c0.fin && c0.fin.tarif && Date.now() - t < 600000) return { cached: true };
      } catch (e) {}
      var r = await sb.from("plateforme_config").select("depot,appel,tarifs,reglages").eq("id", 1).maybeSingle();
      var d = r.data; if (!d) return null;
      try {
        var cur = JSON.parse(localStorage.getItem(REG_KEY) || "null") || { etabs: [], lastEtab: null };
        Object.assign(cur, d.reglages || {});
        cur.fin = cur.fin || {}; cur.fin.tarif = d.tarifs || {}; cur.fin.contact = { depot: d.depot || "", appel: d.appel || "" };
        localStorage.setItem(REG_KEY, JSON.stringify(cur));
        localStorage.setItem("wgp_pub_t", String(Date.now()));
      } catch (e) {}
      return d;
    },

    setActif: async function (id, actif) {
      if (!isAdmin()) throw new Error("Réservé à l'administrateur");
      var r = await sb.from("etablissements").update({ actif: !!actif }).eq("id", id).select("id");
      if (r.error) throw new Error(r.error.message);
      if (!r.data || !r.data.length) throw new Error("Aucune ligne modifiée (droits ou identifiant)");
      if (known && known.etabs[id]) known.etabs[id].actif = !!actif;
    },
    supprimerEtab: async function (id) {
      if (!isAdmin()) throw new Error("Réservé à l'administrateur");
      var r = await sb.from("etablissements").delete().eq("id", id).select("id");
      if (r.error) throw new Error(r.error.message);
      if (known) { delete known.etabs[id]; delete known.abo[id]; }
    },

    login: async function (x, password) {
      var r = await sb.auth.signInWithPassword({ email: loginEmail(x), password: password });
      if (r.error) {
        if (/banned/i.test(r.error.message || "")) throw new Error("Compte désactivé. Contactez la direction de votre établissement.");
        if (/fetch|network/i.test(r.error.message || "")) throw new Error("Connexion impossible : vérifiez votre réseau.");
        throw new Error("Identifiant ou mot de passe incorrect");
      }
      var c = await loadSession();
      if (!c) throw new Error("Compte non rattaché à un établissement");
      return c;
    },

    changerMdp: async function (nouveau) {
      if (!ctx || !ctx.mustChange) throw new Error("Aucun changement de mot de passe requis");
      if (String(nouveau || "").length < 8) throw new Error("Mot de passe : 8 caractères minimum");
      var r = await sb.auth.updateUser({ password: nouveau });
      if (r.error) throw new Error(/different|same/i.test(r.error.message || "") ? "Le nouveau mot de passe doit être différent du mot de passe provisoire" : (r.error.message || "Changement impossible"));
      var x = await sb.rpc("mdp_change");
      if (x.error) throw new Error(x.error.message);
      var c = await loadSession();
      if (!c || c.mustChange) throw new Error("Session non rechargée, reconnectez-vous");
      return c;
    },

    code: function () { return ctx && ctx.etab ? ctx.etab.code : null; },
    monEspace: rpcOr("mon_espace", function () { return undefined; }, null),
    publierParents: rpcOr("publier_parents", function (items) { return { p_items: items }; }, null),
    /* ---- messages et justificatifs (parent) ---- */
    msgEnvoyer: rpcOr("msg_envoyer", function (o) { return { p_sujet: o.sujet || "", p_corps: o.corps, p_sid: o.sid || null, p_fil: o.fil || null, p_dest: o.dest || "proviseur" }; }, null),
    msgListe: rpcOr("msg_liste", function () { return undefined; }, []),
    msgLu: rpcOr("msg_lu", function (fil) { return { p_fil: fil }; }, null),
    justEnvoyer: rpcOr("just_envoyer", function (o) { return { p_sid: o.sid, p_key: o.key, p_date: o.date || "", p_mat: o.mat || "", p_motif: o.motif }; }, null),
    /* ---- côté école ---- */
    ecoleMsgListe: rpcOr("msg_ecole_liste", function () { return undefined; }, []),
    /* compteur de fils non lus : un simple entier (au lieu de télécharger toute la liste) */
    ecoleMsgNonLus: async function () {
      var r = await sb.rpc("msg_ecole_nonlus");
      if (!r.error) return (r.data | 0);
      var L = await window.WGPSupabase.ecoleMsgListe(), f = {};      /* SQL pas encore à jour : ancien calcul */
      (L || []).forEach(function (x) { if (x.de === "parent" && !x.lu) f[x.fil] = 1; });
      return Object.keys(f).length;
    },
    ecoleMsgRepondre: rpcOr("msg_ecole_repondre", function (fil, corps) { return { p_fil: fil, p_corps: corps }; }, null),
    ecoleMsgLu: rpcOr("msg_ecole_lu", function (fil) { return { p_fil: fil }; }, null),
    ecoleMsgNouveau: rpcOr("msg_ecole_nouveau", function (o) { return { p_sujet: o.sujet || "", p_corps: o.corps || "", p_sids: o.sids || [] }; }, null),
    ecoleMsgTransferer: rpcOr("msg_ecole_transferer", function (fil, dest) { return { p_fil: fil, p_dest: dest }; }, null),
    /* ---- convocations ---- */
    convVue: rpcOr("conv_vue", function (id) { return { p_id: id }; }, null),
    convRepondre: rpcOr("conv_repondre", function (id, action, motif) { return { p_id: id, p_action: action, p_motif: motif || "" }; }, null),
    ecoleConvCreer: rpcOr("conv_creer", function (o) { return { p_sids: o.sids || [], p_objet: o.objet || "", p_motif: o.motif || "", p_date: o.date, p_heure: o.heure || "", p_lieu: o.lieu || "", p_urgence: o.urgence || "normal" }; }, null),
    ecoleConvListe: rpcOr("conv_ecole_liste", function () { return undefined; }, []),
    ecoleConvProposer: rpcOr("conv_proposer", function (id, o) { return { p_id: id, p_date: o.date, p_heure: o.heure || "", p_lieu: o.lieu || "", p_msg: o.msg || "" }; }, null),
    ecoleConvMaintenir: rpcOr("conv_maintenir", function (id, msg) { return { p_id: id, p_msg: msg || "" }; }, null),
    ecoleConvAnnuler: rpcOr("conv_annuler", function (id, msg) { return { p_id: id, p_msg: msg || "" }; }, null),
    ecoleJustListe: rpcOr("just_ecole_liste", function () { return undefined; }, []),
    ecoleJustDecider: rpcOr("just_decider", function (id, ok, rep) { return { p_id: id, p_ok: !!ok, p_rep: rep || "" }; }, null),

    /* ---- Ressources pédagogiques (PDF) ---- */
    resAjouter: rpcOr("res_ajouter", function (o) { return { p_classe: o.classe, p_mat: o.mat, p_titre: o.titre, p_consigne: o.consigne || "", p_fichier: o.fichier, p_taille: o.taille | 0, p_date_limite: o.date_limite || null }; }, null),
    resModifier: rpcOr("res_modifier", function (id, o) { return { p_id: id, p_titre: o.titre, p_consigne: o.consigne || "", p_date_limite: o.date_limite || null }; }, null),
    resSupprimer: rpcOr("res_supprimer", function (id) { return { p_id: id }; }, null),
    resListeEcole: rpcOr("res_liste_ecole", function () { return undefined; }, []),
    resListeParent: rpcOr("res_liste_parent", function () { return undefined; }, []),
    resChemin: rpcOr("res_chemin", function (id) { return { p_id: id }; }, null),
    resUpload: async function (path, file) {
      /* cacheControl long : chaque fichier a un chemin unique (upsert:false), il peut donc être gardé en cache */
      var r = await sb.storage.from("ressources").upload(path, file, { contentType: "application/pdf", upsert: false, cacheControl: "31536000" });
      if (r.error) throw new Error(r.error.message || "Échec de l'envoi du fichier");
      return r.data;
    },
    resDeleteFile: async function (path) {
      if (!path) return;
      var r = await sb.storage.from("ressources").remove([path]);
      if (r.error) console.warn("resDeleteFile", r.error);
      delete urlMemo[path];
    },
    /* URL signée réutilisée tant qu'elle est valide : même URL = le navigateur ne retélécharge pas le PDF */
    resSignedUrl: async function (path, seconds) {
      var m = urlMemo[path];
      if (m && m.exp > Date.now() + 30000) return m.url;
      var s = seconds && seconds > 600 ? seconds : 3600;
      var r = await sb.storage.from("ressources").createSignedUrl(path, s);
      if (r.error) throw new Error(r.error.message || "URL signée impossible");
      var u = r.data && r.data.signedUrl;
      if (u) urlMemo[path] = { url: u, exp: Date.now() + s * 1000 };
      return u;
    },

    apercuCode: async function (nom) {
      var r = await sb.rpc("apercu_code", { p_nom: nom });
      return r.error ? null : r.data;
    },

    /* ---------- Gestion des comptes (Edge Function « gerer-comptes », direction seulement) ---------- */
    listerComptes: rpcOr("lister_comptes", function () { return undefined; }, []),
    creerCompte: function (o) { return callFn(Object.assign({ action: "creer" }, o)); },
    creerLot: async function (liste, onProgress) {
      var out = [];
      for (var i = 0; i < liste.length; i += 50) {
        var res = await callFn({ action: "creer_lot", comptes: liste.slice(i, i + 50) });
        out = out.concat(res.resultats || []);
        if (onProgress) onProgress(Math.min(i + 50, liste.length), liste.length);
      }
      return out;
    },
    reinitialiser: function (identifiant) { return callFn({ action: "reinitialiser", identifiant: identifiant }); },
    desactiver: function (identifiant, actif) { return callFn({ action: "desactiver", identifiant: identifiant, actif: !!actif }); },
    supprimerCompte: function (identifiant) { return callFn({ action: "supprimer", identifiant: identifiant }); },

    signup: async function (o) {
      var r = await sb.auth.signUp({ email: phoneToEmail(o.tel), password: o.password });
      if (r.error) throw new Error(/registered|already/i.test(r.error.message) ? "Ce numéro est déjà utilisé" : r.error.message);
      if (!r.data.session) throw new Error("Désactivez « Confirm email » dans Supabase > Authentication > Providers > Email");
      var x = await sb.rpc("creer_etablissement", {
        p_nom: o.nom, p_province: o.province, p_ville: o.ville, p_formule: o.formule,
        p_identifiant: o.tel, p_resp: o.resp
      });
      if (x.error) throw new Error(x.error.message);
      await loadSession();
      return { id: ctx.etab.id, serie: ctx.etab.serie, code: ctx.etab.code };
    },

    logout: async function () { await flushAll(); await sb.auth.signOut(); cache = {}; ctx = null; known = null; adminVer = {}; adminBase = {}; location.reload(); },

    activer: function (p) { return sb.rpc("activer_abonnement", p); },
    fixerGratuit: function (type, val) { return sb.rpc("fixer_gratuit", { p_type: type, p_val: val }); },
    suspendreExpires: function () { return sb.rpc("suspendre_expires"); }
  };

  /* =====================================================================
     MODE HORS LIGNE : surcharges de l'API (direction uniquement)
     ===================================================================== */
  var API = window.WGPSupabase, ORIG = {};
  Object.keys(API).forEach(function (k) { if (typeof API[k] === "function") ORIG[k] = API[k]; });

  API.login = async function (x, pwd) {
    try {
      var c = await ORIG.login(x, pwd);
      if (c && c.profil && c.profil.role === "direction" && !c.admin && !c.mustChange && !c.parent) { try { localStorage.setItem(ACTIVE_KEY, c.profil.user_id); } catch (e) {} storeCred(x, pwd); persistSoon(); }
      return c;
    } catch (e) {
      if (!isNetErr(e)) throw e;
      var ok = await checkCred(x, pwd);
      if (ok) { var oc = await offlineEnter(ok.uid); if (oc) { OFF.pwdMem = { x: x, pwd: pwd }; return oc; } }
      if (ok === false) throw new Error("Identifiant ou mot de passe incorrect");
      throw new Error("Connexion impossible : la première connexion sur cet appareil doit se faire avec internet.");
    }
  };
  API.restore = async function () {
    var c = null, err = null;
    try { c = await Promise.race([ORIG.restore(), delay(6000).then(function () { throw new Error("timeout"); })]); } catch (e) { err = e; }
    if (c) { if (c.profil && c.profil.role === "direction" && !c.admin && !c.mustChange && !c.parent) { try { localStorage.setItem(ACTIVE_KEY, c.profil.user_id); } catch (e) {} } return c; }
    var uid = null; try { uid = localStorage.getItem(ACTIVE_KEY); } catch (e) {}
    if (uid && (!navigator.onLine || err || !(await probe()))) { var oc = await offlineEnter(uid); if (oc) return oc; }
    if (err) throw err;
    return null;
  };
  API.logout = async function () {
    try { await Promise.race([flushAll(), delay(4000)]); } catch (e) {}
    try { await persistNow(); } catch (e) {}
    try { await Promise.race([sb.auth.signOut(), delay(4000)]); } catch (e) {}
    try {
      for (var i = localStorage.length - 1; i >= 0; i--) { var k = localStorage.key(i); if (/^sb-.*-auth-token/.test(k)) localStorage.removeItem(k); }
      localStorage.removeItem(ACTIVE_KEY);
    } catch (e) {}
    cache = {}; ctx = null; known = null; adminVer = {}; adminBase = {}; location.reload();
  };

  /* Espace parent : logo / cachets / signatures téléchargés une seule fois, puis servis depuis le cache de l'appareil.
     mon_espace() ne renvoie plus que l'empreinte « brand_h » ; les images ne sont relues que si elle change. */
  API.monEspace = async function () {
    var d = await ORIG.monEspace.apply(this, arguments);
    if (!d || !d.etab || !d.etab.brand_h) return d;            /* ancien SQL : les images sont déjà dans la réponse */
    var k = "wgp_brand_" + (d.etab.code || ""), c = null;
    try { c = JSON.parse(localStorage.getItem(k) || "null"); } catch (e) {}
    if (!c || c.h !== d.etab.brand_h) {
      try {
        var r = await sb.rpc("mon_espace_logos");
        if (!r.error && r.data) { c = r.data; try { localStorage.setItem(k, JSON.stringify(c)); } catch (e) {} }
      } catch (e) {}
    }
    if (c) Object.assign(d.etab, { logo: c.logo, cachet: c.cachet, sign: c.sign, censCachet: c.censCachet, censSign: c.censSign });
    return d;
  };

  ["msgListe", "ecoleMsgListe", "ecoleConvListe", "ecoleJustListe", "resListeEcole", "listerComptes"].forEach(function (name) {
    API[name] = async function () {
      var k = "list:" + name;
      try { var r = await ORIG[name].apply(this, arguments); if (persistable()) { OFF.lists[k] = r; persistSoon(); } OFF.netDown = false; return r; }
      catch (e) { if (persistable() && isNetErr(e) && Object.prototype.hasOwnProperty.call(OFF.lists, k)) { OFF.netDown = true; emit(); return OFF.lists[k]; } throw e; }
    };
  });
  var QLAB = { ecoleMsgRepondre: "Réponse à un parent", ecoleMsgNouveau: "Nouveau message aux familles", ecoleMsgLu: "Message marqué comme lu", ecoleMsgTransferer: "Transfert de conversation",
               ecoleConvCreer: "Convocation", ecoleConvProposer: "Nouvelle date de convocation", ecoleConvMaintenir: "Date de convocation maintenue", ecoleConvAnnuler: "Annulation de convocation", publierParents: "Publication aux parents" };
  function optimistic(name, a) {
    var L = OFF.lists["list:ecoleMsgListe"]; if (!Array.isArray(L)) return;
    if (name === "ecoleMsgRepondre") {
      var last = null; for (var i = L.length - 1; i >= 0; i--) if (L[i].fil === a[0]) { last = L[i]; break; }
      if (last) L.push(Object.assign({}, last, { id: -Date.now(), de: "ecole", de_role: "direction", auteur: (ctx.profil && ctx.profil.nom) || "Direction", corps: a[1], cree: new Date().toISOString(), lu: true, pending: true }));
    } else if (name === "ecoleMsgLu") {
      L.forEach(function (m) { if (m.fil === a[0] && m.de === "parent") m.lu = true; });
    }
  }
  Object.keys(QLAB).forEach(function (name) {
    API[name] = async function () {
      var a = [].slice.call(arguments), self = this;
      if (persistable() && (!navigator.onLine || OFF.netDown || OFF.outbox.length)) return enqueue(name, a);
      try { return await ORIG[name].apply(self, a); }
      catch (e) { if (persistable() && isNetErr(e)) { OFF.netDown = true; return enqueue(name, a); } throw e; }
    };
  });
  function enqueue(name, a) {
    OFF.outbox.push({ id: Date.now() + "-" + Math.random().toString(36).slice(2, 6), name: name, args: JSON.parse(JSON.stringify(a)), label: QLAB[name], t: Date.now() });
    optimistic(name, a); OFF.queuedAt = Date.now(); persistSoon(); emit();
    if (navigator.onLine && !OFF.netDown) tryAuto();
    var n = (a[0] && a[0].sids && a[0].sids.length) || 0;
    return name === "ecoleMsgNouveau" || name === "ecoleConvCreer" ? n : undefined;
  }
  API.offline = {
    state: offState,
    onChange: function (f) { OFF.listeners.push(f); try { f(offState()); } catch (e) {} },
    syncNow: function () { OFF.netDown = false; return tryAuto(); },
    justQueued: function () { var q = OFF.queuedAt && Date.now() - OFF.queuedAt < 2500; if (q) OFF.queuedAt = 0; return !!q; }
  };

})();
