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
