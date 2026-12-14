/* WonGoPro · Messagerie parents <-> enseignants (nécessite wgp-messagerie.sql) */
(function () {
  "use strict";
  var btn, box, contacts = [], unread = {}, cur = null, who = null, last = 0, pubAt = 0;
  var api = function () { return window.WGPSupabase; };
  function mode() {
    var c = api() && api().ctx && api().ctx();
    if (!c || c.mustChange || !c.profil) return null;
    if (c.parent) return "parent";
    if (c.profil.lien_type === "enseignant") return "ens";
    if (c.profil.role === "direction" || c.profil.role === "censeur") return "dir";
    return null;
  }
  async function rpc(n, a) {
    var r = await api().sb.rpc(n, a || {});
    if (r.error) throw new Error(r.error.message);
    return r.data;
  }
  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }
  /* La direction envoie au serveur la répartition des enseignants */
  async function publier() {
    if (typeof ASG === "undefined" || typeof TCH === "undefined") return;
    var items = [];
    Object.keys(ASG).sort().forEach(function (c) {
      Object.keys(ASG[c] || {}).sort().forEach(function (m) {
        var t = TCH.find(function (x) { return x[0] === ASG[c][m]; });
        if (t) items.push({ tid: t[0], nom: t[1], classe: c, mat: m });
      });
    });
    if (!items.length) return;
    var key = "wgp_affect_" + api().ctx().profil.etab_id, sig = JSON.stringify(items);
    try { if (localStorage.getItem(key) === sig) return; } catch (e) {}
    await rpc("ens_affect_publier", { p_items: items });
    try { localStorage.setItem(key, sig); } catch (e) {}
  }
  function ui() {
    if (btn) return;
    var s = el("style");
    s.textContent = "#wm-b .wm-r{position:absolute;top:-10px;right:-6px;min-width:24px;height:24px;padding:0 5px;box-sizing:border-box;border-radius:12px;background:#dc2626;color:#fff;border:2px solid #fff;font:800 12px/20px system-ui}"
      + "#wm-b{position:fixed;right:16px;bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:2147483000;background:#0d2250;color:#fff;border:2px solid #d4af37;border-radius:30px;padding:12px 18px;font:700 14px system-ui;cursor:pointer}"
      + "#wm{position:fixed;inset:0;z-index:2147483001;background:#f1f5f9;color:#0f172a;display:flex;flex-direction:column;font:15px/1.45 system-ui}"
      + "#wm header{background:#0d2250;color:#fff;padding:12px 16px;display:flex;gap:12px;align-items:center}#wm header b{flex:1}"
      + "#wm button{font:inherit;cursor:pointer;border:1px solid #cbd5e1;background:#fff;color:#0f172a;border-radius:10px;padding:8px 14px}"
      + "#wm .l{flex:1;overflow:auto;padding:14px;display:flex;flex-direction:column;gap:8px;max-width:720px;width:100%;margin:0 auto;box-sizing:border-box}"
      + "#wm .c{text-align:left;flex:none}#wm .c small,#wm .m small{display:block;opacity:.65;font-size:12px}#wm .n{color:#b91c1c;font-weight:800}"
      + "#wm .m{background:#fff;border-radius:14px;padding:9px 13px;max-width:82%;align-self:flex-start;white-space:pre-wrap;overflow-wrap:anywhere}#wm .m.me{align-self:flex-end;background:#dbeafe}"
      + "#wm footer{display:flex;gap:8px;padding:10px;max-width:720px;width:100%;margin:0 auto;box-sizing:border-box}#wm textarea{flex:1;font:inherit;border-radius:10px;border:1px solid #cbd5e1;padding:8px}";
    document.head.appendChild(s);
    btn = el("button"); btn.id = "wm-b"; btn.onclick = open; document.body.appendChild(btn);
  }
  function label() {
    var n = Object.keys(unread).reduce(function (a, k) { return a + unread[k]; }, 0);
    btn.textContent = "💬 " + (who === "parent" ? "Enseignants" : "Parents");
    if (n) btn.appendChild(el("span", "wm-r", n > 99 ? "99+" : String(n)));
  }
  function close() { if (box) box.remove(); box = null; cur = null; }
  function frame(title, back) {
    if (!box) { box = el("div"); box.id = "wm"; document.body.appendChild(box); }
    box.textContent = "";
    var h = el("header"), b = el("button", "", back ? "← Retour" : "✕ Fermer"), l = el("div", "l");
    b.onclick = back || close;
    h.append(b, el("b", "", title)); box.append(h, l);
    return l;
  }
  async function open() {
    cur = null;
    var l = frame(who === "parent" ? "Les enseignants de mes enfants" : "Les parents de mes élèves");
    l.textContent = "Chargement…";
    try {
      contacts = await rpc("msg_ens_contacts") || [];
      unread = await rpc("msg_ens_nonlus") || {}; label();
    } catch (e) { l.textContent = "Chargement impossible : " + e.message; return; }
    if (!box || cur) return;
    l.textContent = "";
    if (!contacts.length) l.textContent = "Aucun correspondant pour le moment. Les comptes doivent être créés et la direction doit s'être connectée pour publier la répartition des classes.";
    contacts.slice().sort(function (a, b) { return (unread[b.id] || 0) - (unread[a.id] || 0); }).forEach(function (c) {
      var b = el("button", "c"); b.append(el("strong", "", c.nom));
      if (unread[c.id]) b.append(el("span", "n", "  " + unread[c.id] + " nouveau(x)"));
      b.append(el("small", "", c.detail));
      b.onclick = function () { thread(c); };
      l.appendChild(b);
    });
  }
  function thread(c) {
    cur = c; last = -1;
    var l = frame(c.nom, open), f = el("footer"), t = el("textarea"), send = el("button", "", "Envoyer");
    t.rows = 2; t.maxLength = 2000; t.placeholder = "Votre message…";
    send.onclick = async function () {
      var v = t.value.trim();
      if (!v || send.disabled) return;
      send.disabled = true;
      try { await rpc("msg_ens_envoyer", { p_autre: c.id, p_corps: v }); t.value = ""; await fill(l); }
      catch (e) { alert("Message non envoyé : " + e.message); }
      send.disabled = false;
    };
    f.append(t, send); box.appendChild(f);
    l.textContent = "Chargement…";
    fill(l);
  }
  async function fill(l) {
    var c = cur, L;
    try { L = await rpc("msg_ens_liste", { p_autre: c.id }) || []; }
    catch (e) { if (last < 0) l.textContent = "Chargement impossible : " + e.message; return; }
    if (cur !== c || !l.isConnected) return;
    delete unread[c.id]; label();
    var newest = L.length ? L[L.length - 1].id : 0;
    if (newest === last) return;
    last = newest; l.textContent = L.length ? "" : "Aucun message. Écrivez le premier.";
    L.forEach(function (m) {
      var d = el("div", "m" + (m.moi ? " me" : ""), m.corps);
      d.append(el("small", "", new Date(m.cree).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })));
      l.appendChild(d);
    });
    l.scrollTop = l.scrollHeight;
  }
  /* Ressources des enseignants : ajoutées à l'espace parent si mon_espace ne les fournit pas */
  if (api() && api().monEspace && api().resListeParent) {
    var base = api().monEspace;
    api().monEspace = async function () {
      var d = await base.apply(this, arguments);
      if (d && !Array.isArray(d.ressources)) {
        try { d.ressources = await api().resListeParent() || []; } catch (e) { console.warn("Ressources :", e.message); }
      }
      return d;
    };
  }
  var tick = 0;
  setInterval(async function () {
    var m = mode();
    if (m !== "parent" && m !== "ens") { close(); if (btn) btn.style.display = "none"; who = null; }
    if (!m || document.hidden || !navigator.onLine) return;
    tick++;
    try {
      if (m === "dir") { if (Date.now() - pubAt > 60000) { pubAt = Date.now(); await publier(); } return; }
      ui(); btn.style.display = "";
      var first = who !== m; who = m;
      if (cur) { if (tick % 4 === 0) await fill(box.querySelector(".l")); }      /* toutes les 20 s */
      else if (first || tick % 12 === 0) { unread = await rpc("msg_ens_nonlus") || {}; }  /* toutes les minutes */
      label();
    } catch (e) { console.warn("Messagerie :", e.message); }
  }, 5000);
})();
