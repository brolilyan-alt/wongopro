/* =====================================================================
   WonGoPro · backend Supabase pour WGPStore  (Étape A)
   À inclure dans index.html, JUSTE APRÈS la 1re balise <script> (WGPStore) :
     <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js"></script>
     <script src="/wgp-supabase.js"></script>
   Les clés URL + « anon » sont PUBLIQUES par conception (la sécurité = RLS du SQL).
   N'y mettez JAMAIS la clé « service_role ».
   ===================================================================== */
(function () {
  "use strict";
  var CFG = {
    url:  "https://etfsolphxlrcrrplqgus.supabase.co",   // Supabase > Project Settings > API > Project URL
    anon: "sb_publishable_ziA0DsR4tWCulhLgdAtYuw_bLhHRGZU"             // Supabase > Project Settings > API > anon public
  };
  if (!window.supabase || CFG.url.indexOf("VOTRE") >= 0) {
    console.warn("WonGoPro : Supabase non configuré → mode local (localStorage)");
    return;
  }

  var sb = supabase.createClient(CFG.url, CFG.anon, { auth: { persistSession: true, autoRefreshToken: true } });
  var DATA_PREFIX = "wgp_etab_";                 // wgp_etab_<id>  ↔  table etab_data
  var REG_KEY     = "wgp_registry";              // reconstruit à la connexion (mémoire seulement)
  var KV_RE       = /^(bacblanc|wongopro)\.|^wp\./; // ↔ table etab_kv
  var cache = {}, ctx = null, pending = {}, timers = {};

  /* Le numéro (déjà normalisé : chiffres, indicatif 241) devient un « e-mail » technique.
     Aucun e-mail n'est envoyé : c'est seulement l'identifiant de connexion Supabase Auth. */
  function phoneToEmail(tel) { return String(tel).replace(/\D/g, "") + "@tel.wongopro.app"; }

  function say(m) { try { toast(m); } catch (e) { alert(m); } }
  function managed(k) { return k.indexOf(DATA_PREFIX) === 0 || k === REG_KEY || KV_RE.test(k); }

  /* ---------- écritures vers Supabase (en arrière-plan, regroupées) ---------- */
  function schedule(k, fn) { pending[k] = fn; clearTimeout(timers[k]); timers[k] = setTimeout(function () { run(k); }, 800); }
  function run(k) { var f = pending[k]; if (!f) return; delete pending[k]; clearTimeout(timers[k]); f(); }
  function flushAll() { Object.keys(pending).forEach(run); }
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") flushAll(); });
  window.addEventListener("pagehide", flushAll);

  async function pushData(v) {
    if (!ctx || !ctx.etab) return;
    var r = await sb.from("etab_data").update({ data: JSON.parse(v) }).eq("etab_id", ctx.etab.id);
    if (!r.error) return;
    if (/LIMITE_ELEVES/.test(r.error.message || "")) {
      say("Offre non activée : 5 élèves maximum. Activez votre offre pour en inscrire davantage.");
      try { await refreshData(); Store.load(); draw(); } catch (e) {}   // revient à l'état du serveur
    } else {
      console.error("sync etab_data", r.error);
      say("Synchronisation impossible (" + (r.error.message || "erreur") + "). Nouvel essai à la prochaine action.");
    }
  }
  async function pushKv(k, v) {
    if (!ctx || !ctx.etab) return;
    var r = await sb.from("etab_kv").upsert({ etab_id: ctx.etab.id, key: k, value: v }, { onConflict: "etab_id,key" });
    if (r.error) console.error("sync etab_kv", k, r.error);
  }
  async function delKv(k) {
    if (!ctx || !ctx.etab) return;
    await sb.from("etab_kv").delete().eq("etab_id", ctx.etab.id).eq("key", k);
  }
  var adminContact = {};
  function syncContact(v) {
    try {
      var c = (JSON.parse(v).fin || {}).contact || {}, n = { depot: c.depot || "", appel: c.appel || "" };
      if (n.depot === adminContact.depot && n.appel === adminContact.appel) return;
      adminContact = n;
      sb.from("plateforme_config").update(n).eq("id", 1).then(function (r) {
        if (r.error) say("Numéros non enregistrés : " + r.error.message);
      });
    } catch (e) {}
  }
  /* Administrateur : charge tous les lycées, leurs abonnements et leurs données (statistiques) */
  async function loadAdmin(p) {
    var q = await Promise.all([
      sb.from("etablissements").select("*").order("created_at"),
      sb.from("abonnements").select("*"),
      sb.from("etab_data").select("etab_id,data"),
      sb.from("plateforme_config").select("depot,appel").eq("id", 1).maybeSingle()
    ]);
    if (q[0].error) throw q[0].error;
    var ab = {}; (q[1].data || []).forEach(function (a) { ab[a.etab_id] = a; });
    var cf = q[3].data || {};
    adminContact = { depot: cf.depot || "", appel: cf.appel || "" };
    var reg = { admin: { id: "admin", nom: p.nom || "Administrateur" }, lastEtab: null, etabs: [],
                fin: { abo: {}, contact: { depot: adminContact.depot, appel: adminContact.appel } } };
    cache = {};
    q[0].data.forEach(function (e) {
      var a = ab[e.id] || {};
      reg.etabs.push({ id: e.id, nom: e.nom, province: e.province, ville: e.ville, actif: e.actif, demo: e.demo,
                       serie: e.serie, formule: a.formule, createdAt: (e.created_at || "").slice(0, 10) });
      reg.fin.abo[e.id] = { formule: a.formule, periode: a.periode, montant: a.montant, fin: a.fin || "" };
    });
    (q[2].data || []).forEach(function (d) { cache[DATA_PREFIX + d.etab_id] = JSON.stringify(d.data || {}); });
    cache[REG_KEY] = JSON.stringify(reg);
  }
  async function refreshData() {
    var d = await sb.from("etab_data").select("data").eq("etab_id", ctx.etab.id).single();
    if (d.data) cache[DATA_PREFIX + ctx.etab.id] = JSON.stringify(d.data.data || {});
  }

  /* ---------- backend synchrone attendu par WGPStore ---------- */
  var backend = {
    get: function (k) {
      if (managed(k)) return Object.prototype.hasOwnProperty.call(cache, k) ? cache[k] : null;
      return localStorage.getItem(k);                      // ex. thème : propre à l'appareil
    },
    set: function (k, v) {
      if (!managed(k)) return localStorage.setItem(k, v);
      cache[k] = v;
      if (k.indexOf(DATA_PREFIX) === 0) schedule(k, function () { pushData(v); });
      else if (KV_RE.test(k))           schedule(k, function () { pushKv(k, v); });
      else if (k === REG_KEY && ctx && ctx.admin) syncContact(v);   /* seuls les numéros sont envoyés */
    },
    remove: function (k) {
      if (!managed(k)) return localStorage.removeItem(k);
      delete cache[k];
      if (KV_RE.test(k)) delKv(k);
    },
    keys: function () {
      var a = Object.keys(cache);
      for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (!managed(k)) a.push(k); }
      return a;
    }
  };

  /* ---------- session : charge le lycée de l'utilisateur connecté ---------- */
  async function loadSession() {
    var s = (await sb.auth.getSession()).data.session;
    if (!s) return null;
    var p = (await sb.from("profils").select("*").eq("user_id", s.user.id).maybeSingle()).data;
    if (!p) return null;
    if (p.is_platform_admin && !p.etab_id) { await loadAdmin(p); ctx = { profil: p, admin: true }; WGPStore.setBackend(backend, "supabase"); return ctx; }

    var id = p.etab_id;
    var res = await Promise.all([
      sb.from("etablissements").select("*").eq("id", id).single(),
      sb.from("abonnements").select("*").eq("etab_id", id).single(),
      sb.from("etab_data").select("data").eq("etab_id", id).single(),
      sb.from("etab_kv").select("key,value").eq("etab_id", id),
      sb.from("plateforme_config").select("depot,appel").eq("id", 1).maybeSingle()
    ]);
    var e = res[0].data, a = res[1].data, d = res[2].data, kv = res[3].data || [];
    if (!e) throw new Error("Espace introuvable ou suspendu");

    cache = {};
    cache[DATA_PREFIX + id] = JSON.stringify((d && d.data) || {});
    kv.forEach(function (r) { cache[r.key] = r.value; });

    var reg = { etabs: [{ id: id, nom: e.nom, province: e.province, ville: e.ville, actif: e.actif,
                          demo: e.demo, serie: e.serie, formule: a.formule, createdAt: (e.created_at || "").slice(0, 10) }],
                lastEtab: id,
                fin: { abo: {}, contact: { depot: ((res[4].data || {}).depot) || "", appel: ((res[4].data || {}).appel) || "" } } };
    reg.fin.abo[id] = { formule: a.formule, periode: a.periode, montant: a.montant, fin: a.fin || "" };
    cache[REG_KEY] = JSON.stringify(reg);

    ctx = { profil: p, etab: e, abo: a, admin: false };
    WGPStore.setBackend(backend, "supabase");
    return ctx;
  }

  /* ---------- API utilisée par l'écran de connexion / création ---------- */
  window.WGPSupabase = {
    sb: sb,
    ctx: function () { return ctx; },
    refreshAdmin: async function () { if (ctx && ctx.admin) await loadAdmin(ctx.profil); },
    restore: loadSession,                                  // à appeler au démarrage (session déjà ouverte)
    flush: flushAll,

    loginEmail: async function (email, password) {   // administrateur : admin@wongopro.com
      var r = await sb.auth.signInWithPassword({ email: email, password: password });
      if (r.error) {
        console.error("WonGoPro signIn :", r.status, r.error.message, r.error);
        throw new Error(/invalid login|invalid_credentials/i.test(r.error.message || "")
          ? "Identifiant ou mot de passe incorrect" : "Connexion impossible : " + (r.error.message || "erreur"));
      }
      var c;
      try { c = await loadSession(); } catch (e) { console.error("WonGoPro loadSession :", e); throw new Error("Chargement impossible : " + (e && e.message || e)); }
      if (!c) throw new Error("Compte non rattaché à un établissement");
      return c;
    },

    login: async function (tel, password) {
      var r = await sb.auth.signInWithPassword({ email: phoneToEmail(tel), password: password });
      if (r.error) {
        console.error("WonGoPro signIn :", r.status, r.error.message, r.error);
        throw new Error(/invalid login|invalid_credentials/i.test(r.error.message || "")
          ? "Téléphone ou mot de passe incorrect"
          : "Connexion impossible : " + (r.error.message || "erreur"));
      }
      var c;
      try { c = await loadSession(); } catch (e) { console.error("WonGoPro loadSession :", e); throw new Error("Chargement impossible : " + (e && e.message || e)); }
      if (!c) throw new Error("Compte non rattaché à un établissement");
      return c;
    },

    signup: async function (o) {   // o = {tel,password,nom,province,ville,formule,resp}
      var r = await sb.auth.signUp({ email: phoneToEmail(o.tel), password: o.password });
      if (r.error) throw new Error(/registered|already/i.test(r.error.message) ? "Ce numéro est déjà utilisé" : r.error.message);
      if (!r.data.session) throw new Error("Désactivez « Confirm email » dans Supabase > Authentication > Providers > Email");
      var x = await sb.rpc("creer_etablissement", {
        p_nom: o.nom, p_province: o.province, p_ville: o.ville, p_formule: o.formule,
        p_identifiant: o.tel, p_resp: o.resp
      });
      if (x.error) throw new Error(x.error.message);
      await loadSession();
      return { id: ctx.etab.id, serie: ctx.etab.serie };
    },

    logout: async function () { flushAll(); await sb.auth.signOut(); cache = {}; ctx = null; location.reload(); },

    /* Actions réservées (boutons « Activer mon offre » côté admin, etc.) */
    activer: function (p) { return sb.rpc("activer_abonnement", p); },
    fixerGratuit: function (type, val) { return sb.rpc("fixer_gratuit", { p_type: type, p_val: val }); },
    suspendreExpires: function () { return sb.rpc("suspendre_expires"); }
  };
})();
