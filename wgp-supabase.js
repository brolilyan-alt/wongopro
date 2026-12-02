/* =====================================================================
   WonGoPro · backend Supabase pour WGPStore  (version corrigée)
   Corrige : synchro de l'administrateur général, suspension/réactivation,
   réglages (tarifs, numéros, modules, fonds de connexion), compte admin.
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
  var cache = {}, ctx = null, pending = {}, timers = {}, known = null, adminBase = {};

  function phoneToEmail(tel) { return String(tel).replace(/\D/g, "") + "@tel.wongopro.app"; }
  function say(m) { try { toast(m); } catch (e) { alert(m); } }
  function managed(k) { return k.indexOf(DATA_PREFIX) === 0 || k === REG_KEY || KV_RE.test(k); }
  function isAdmin() { return !!(ctx && ctx.admin); }

  /* ---------- écritures en arrière-plan, regroupées ---------- */
  function schedule(k, fn) { pending[k] = fn; clearTimeout(timers[k]); timers[k] = setTimeout(function () { run(k); }, 800); }
  function run(k) { var f = pending[k]; if (!f) return Promise.resolve(); delete pending[k]; clearTimeout(timers[k]); return f(); }
  function flushAll() { return Promise.all(Object.keys(pending).map(run)); }
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") flushAll(); });
  window.addEventListener("pagehide", flushAll);

  async function pushData(id, v) {
    if (!ctx || !id) return;
    var r = await sb.from("etab_data").update({ data: JSON.parse(v) }).eq("etab_id", id);
    if (!r.error) return;
    if (/LIMITE_ELEVES/.test(r.error.message || "")) {
      say("Offre non activée : 5 élèves maximum. Activez l'offre pour en inscrire davantage.");
      if (!isAdmin()) { try { await refreshData(); Store.load(); draw(); } catch (e) {} }
    } else {
      console.error("sync etab_data", r.error);
      say("Synchronisation impossible (" + (r.error.message || "erreur") + ").");
    }
  }
  /* Admin : n'envoie que les clés modifiées (ex. ROLEX = modules) pour ne jamais écraser
     les élèves / notes saisis entre-temps par le lycée. Nécessite la fonction SQL patch_etab_data. */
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
  }

  /* Lycée : récupère les modules (ROLEX) modifiés par l'administrateur */
  function canon(x) {
    if (Array.isArray(x)) return "[" + x.map(canon).join(",") + "]";
    if (x && typeof x === "object") return "{" + Object.keys(x).sort().map(function (k) { return JSON.stringify(k) + ":" + canon(x[k]); }).join(",") + "}";
    return JSON.stringify(x === undefined ? null : x);
  }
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
  setInterval(function () { if (document.visibilityState === "visible") syncRolex(); }, 60000);

  async function pushKv(k, v) {
    if (!ctx || !ctx.etab) return;
    var r = await sb.from("etab_kv").upsert({ etab_id: ctx.etab.id, key: k, value: v }, { onConflict: "etab_id,key" });
    if (r.error) console.error("sync etab_kv", k, r.error);
  }
  async function delKv(k) {
    if (!ctx || !ctx.etab) return;
    await sb.from("etab_kv").delete().eq("etab_id", ctx.etab.id).eq("key", k);
  }
  async function refreshData() {
    var d = await sb.from("etab_data").select("data").eq("etab_id", ctx.etab.id).single();
    if (d.data) cache[DATA_PREFIX + ctx.etab.id] = JSON.stringify(d.data.data || {});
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
      if (!known.etabs[e.id]) continue;                       // inconnu du serveur : ignoré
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

  async function enterAdmin(p) {
    await flushAll();
    var res = await Promise.all([
      sb.from("etablissements").select("*").order("created_at"),
      sb.from("abonnements").select("*"),
      sb.from("etab_data").select("etab_id,data"),
      sb.from("plateforme_config").select("*").eq("id", 1).maybeSingle(),
      sb.from("plateforme_prive").select("data").eq("id", 1).maybeSingle()
    ]);
    for (var i = 0; i < 3; i++) if (res[i].error) throw new Error(res[i].error.message);
    var cfg = res[3].data || {}, prive = (res[4].data && res[4].data.data) || {};
    var etabs = res[0].data || [], abos = res[1].data || [], datas = res[2].data || [];

    cache = {}; known = { etabs: {}, abo: {}, cfg: "", prive: "" };
    adminBase = {};
    datas.forEach(function (d) { cache[DATA_PREFIX + d.etab_id] = adminBase[d.etab_id] = JSON.stringify(d.data || {}); });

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
               serie: e.serie, formule: a.formule, createdAt: (e.created_at || "").slice(0, 10) };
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
      if (k.indexOf(DATA_PREFIX) === 0) {
        var id = k.slice(DATA_PREFIX.length);
        schedule(k, function () { return isAdmin() ? pushAdminData(id, v) : pushData(id, v); });
      } else if (k === REG_KEY) {
        if (isAdmin()) schedule(k, function () { return syncRegistry(v); });   // lycée : jamais envoyé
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

    var id = p.etab_id;
    var res = await Promise.all([
      sb.from("etablissements").select("*").eq("id", id).single(),
      sb.from("abonnements").select("*").eq("etab_id", id).single(),
      sb.from("etab_data").select("data").eq("etab_id", id).maybeSingle(),
      sb.from("etab_kv").select("key,value").eq("etab_id", id),
      sb.from("plateforme_config").select("*").eq("id", 1).maybeSingle()
    ]);
    var e = res[0].data, a = res[1].data, d = res[2].data, kv = res[3].data || [], cfg = res[4].data || {};
    if (!e) throw new Error("Espace introuvable");
    if (e.actif === false) { await sb.auth.signOut(); throw new Error("Espace suspendu. Contactez l'administrateur WonGoPro."); }
    if (!d) throw new Error("Données de l'espace inaccessibles");

    cache = {};
    cache[DATA_PREFIX + id] = JSON.stringify(d.data || {});
    kv.forEach(function (r) { cache[r.key] = r.value; });

    var reg = Object.assign({}, cfg.reglages || {}, {
      etabs: [{ id: id, nom: e.nom, province: e.province, ville: e.ville, actif: e.actif, demo: e.demo, serie: e.serie,
                formule: a.formule, createdAt: (e.created_at || "").slice(0, 10) }],
      lastEtab: id,
      fin: { abo: {}, tarif: cfg.tarifs || {}, contact: { depot: cfg.depot || "", appel: cfg.appel || "" } }
    });
    reg.fin.abo[id] = { formule: a.formule, periode: a.periode, montant: a.montant, fin: a.fin || "" };
    cache[REG_KEY] = JSON.stringify(reg);

    ctx = { profil: p, etab: e, abo: a, admin: false };
    WGPStore.setBackend(backend, "supabase");
    return ctx;
  }

  /* ---------- API ---------- */
  window.WGPSupabase = {
    sb: sb,
    ctx: function () { return ctx; },
    restore: loadSession,
    flush: flushAll,
    enterAdmin: enterAdmin,
    refreshAdmin: async function () { if (isAdmin()) { await flushAll(); await enterAdmin(ctx.profil); } },

    /* À appeler avant d'afficher l'écran de connexion : tarifs, numéros, fonds, textes du site */
    loadPublic: async function () {
      var r = await sb.from("plateforme_config").select("depot,appel,tarifs,reglages").eq("id", 1).maybeSingle();
      var d = r.data; if (!d) return null;
      try {
        var cur = JSON.parse(localStorage.getItem(REG_KEY) || "null") || { etabs: [], lastEtab: null };
        Object.assign(cur, d.reglages || {});
        cur.fin = cur.fin || {}; cur.fin.tarif = d.tarifs || {}; cur.fin.contact = { depot: d.depot || "", appel: d.appel || "" };
        localStorage.setItem(REG_KEY, JSON.stringify(cur));
      } catch (e) {}
      return d;
    },

    /* Suspendre / réactiver : écriture directe, erreur visible */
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

    login: async function (tel, password) {
      var r = await sb.auth.signInWithPassword({ email: phoneToEmail(tel), password: password });
      if (r.error) throw new Error("Téléphone ou mot de passe incorrect");
      var c = await loadSession();
      if (!c) throw new Error("Compte non rattaché à un établissement");
      return c;
    },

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
      return { id: ctx.etab.id, serie: ctx.etab.serie };
    },

    logout: async function () { await flushAll(); await sb.auth.signOut(); cache = {}; ctx = null; known = null; location.reload(); },

    activer: function (p) { return sb.rpc("activer_abonnement", p); },
    fixerGratuit: function (type, val) { return sb.rpc("fixer_gratuit", { p_type: type, p_val: val }); },
    suspendreExpires: function () { return sb.rpc("suspendre_expires"); }
  };
})();
