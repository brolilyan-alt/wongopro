/* =====================================================================
   WonGoPro · PHASE 3 · Module A — Ressources pédagogiques
   À coller dans index.html :
     1) Côté ÉCOLE  → juste avant </body>, après le script id="wgp-parent-p1"
     2) Côté PARENT → les 3 petits patches indiqués en bas de ce fichier
   ===================================================================== */
(function () {
  "use strict";

  /* ========== CÔTÉ ÉCOLE : Mes ressources (prof / direction) ========== */
  TT.ressources = "Mes ressources";
  try { NAVG.ressources = "Pédagogie"; } catch (e) {}
  try { RIC.ressources = "📚"; } catch (e) {}
  try {
    if (typeof RDS !== "undefined")
      RDS.ressources = "Déposer des exercices PDF pour vos classes ; les parents les retrouvent dans leur espace";
  } catch (e) {}

  ["prof", "direction", "sg", "censeur"].forEach(function (r) {
    if (RK[r] && !RK[r].includes("ressources")) {
      RK[r].push("ressources");
      MENU[r] = RK[r].map(function (k) { return [k, TT[k] || k]; });
    }
  });

  var RP = { loading: false, t: 0, err: null, data: [], edit: null };
  window.RP = RP;

  function resFmtSize(n) {
    n = +n || 0;
    if (n < 1024) return n + " o";
    if (n < 1048576) return (n / 1024).toFixed(0) + " Ko";
    return (n / 1048576).toFixed(1) + " Mo";
  }
  function resDT(iso) {
    try {
      var x = new Date(iso);
      if (isNaN(x)) return "";
      return String(x.getDate()).padStart(2, "0") + "/" +
        String(x.getMonth() + 1).padStart(2, "0") + "/" + x.getFullYear();
    } catch (e) { return ""; }
  }

  window.wgpResLoad = async function () {
    if (!wgpCloudMode()) {
      RP.err = "Disponible uniquement en mode en ligne.";
      RP.t = Date.now();
      draw();
      return;
    }
    RP.loading = true; RP.err = null; draw();
    try {
      RP.data = await WGPSupabase.resListeEcole();
    } catch (e) {
      RP.err = (e && e.message) || "Erreur de chargement";
    }
    RP.loading = false; RP.t = Date.now(); draw();
  };

  window.wgpResUpload = async function () {
    var classe = ($("rs_cl") || {}).value || "";
    var mat = ($("rs_mat") || {}).value || "";
    var titre = String(($("rs_titre") || {}).value || "").trim();
    var consigne = String(($("rs_cons") || {}).value || "").trim();
    var dl = ($("rs_dl") || {}).value || null;
    var fileInp = $("rs_file");
    var file = fileInp && fileInp.files && fileInp.files[0];

    if (!classe || !mat || !titre) { toast("Classe, matière et titre obligatoires"); return; }
    if (!file) { toast("Choisissez un fichier PDF"); return; }
    if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) {
      toast("Seuls les fichiers PDF sont acceptés"); return;
    }
    if (file.size > 5 * 1024 * 1024) { toast("Fichier trop volumineux (max 5 Mo)"); return; }

    var etabId;
    try { etabId = WGPSupabase.ctx().etab.id; } catch (e) { toast("Session invalide"); return; }

    var uuid = (crypto.randomUUID ? crypto.randomUUID() :
      "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
        var r = Math.random() * 16 | 0, v = c === "x" ? r : (r & 0x3 | 0x8);
        return v.toString(16);
      }));
    var path = etabId + "/" + classe + "/" + uuid + ".pdf";

    var btn = $("rs_btn");
    if (btn) { btn.disabled = true; btn.textContent = "Envoi…"; }
    try {
      await WGPSupabase.resUpload(path, file);
      await WGPSupabase.resAjouter({
        classe: classe, mat: mat, titre: titre, consigne: consigne,
        fichier: path, taille: file.size, date_limite: dl || null
      });
      toast("Ressource publiée");
      if (fileInp) fileInp.value = "";
      if ($("rs_titre")) $("rs_titre").value = "";
      if ($("rs_cons")) $("rs_cons").value = "";
      if ($("rs_dl")) $("rs_dl").value = "";
      RP.t = 0;
      await wgpResLoad();
    } catch (e) {
      // nettoyer le fichier orphelin si l'RPC a échoué après l'upload
      try { await WGPSupabase.resDeleteFile(path); } catch (x) {}
      toast("Échec : " + ((e && e.message) || "erreur"));
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "Publier la ressource"; }
    }
  };

  window.wgpResDel = async function (id) {
    if (!confirm("Supprimer cette ressource ? Le PDF sera effacé.")) return;
    try {
      var path = await WGPSupabase.resSupprimer(id);
      try { await WGPSupabase.resDeleteFile(path); } catch (e) {}
      toast("Ressource supprimée");
      RP.t = 0;
      await wgpResLoad();
    } catch (e) {
      toast("Suppression impossible : " + ((e && e.message) || "erreur"));
    }
  };

  window.wgpResDl = async function (id, path) {
    try {
      var url = await WGPSupabase.resSignedUrl(path, 120);
      if (url) window.open(url, "_blank");
      else toast("Téléchargement impossible");
    } catch (e) {
      toast("Téléchargement impossible : " + ((e && e.message) || "erreur"));
    }
  };

  VIEWS.ressources = function () {
    if (!wgpCloudMode()) {
      return '<div class="card"><h3>📚 Mes ressources</h3><p class="mu">Cette fonctionnalité est disponible uniquement en mode en ligne (Supabase).</p></div>';
    }
    if (!RP.loading && Date.now() - RP.t > 60000) setTimeout(wgpResLoad, 0);

    var isProf = role === "prof";
    var cls = isProf ? myCl() : CL.slice();
    var mats = isProf ? myMats() : SUB.map(function (x) { return x[0]; });
    if (!cls.length) cls = CL.slice();
    if (!mats.length) mats = SUB.map(function (x) { return x[0]; });

    var form = isProf
      ? '<div class="card"><h3>Déposer un exercice (PDF)</h3>' +
        '<p class="mu">Fichier PDF uniquement, 5 Mo maximum. Visible immédiatement par les parents des élèves de la classe.</p>' +
        '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin:10px 0">' +
        '<label>Classe<br><select id="rs_cl">' + cls.map(function (c) {
          return '<option>' + E(c) + '</option>';
        }).join("") + '</select></label>' +
        '<label>Matière<br><select id="rs_mat">' + mats.map(function (m) {
          return '<option>' + E(m) + '</option>';
        }).join("") + '</select></label>' +
        '<label>Date limite (facultatif)<br><input type="date" id="rs_dl"></label>' +
        '</div>' +
        '<label>Titre<br><input id="rs_titre" maxlength="120" placeholder="Ex. Exercices chapitre 3 – Fonctions" style="width:100%"></label><br><br>' +
        '<label>Consigne (facultatif)<br><textarea id="rs_cons" rows="2" maxlength="1000" placeholder="Instructions pour les élèves…" style="width:100%"></textarea></label><br><br>' +
        '<label>Fichier PDF<br><input type="file" id="rs_file" accept="application/pdf,.pdf"></label><br><br>' +
        '<button class="btn" id="rs_btn" onclick="wgpResUpload()">Publier la ressource</button></div>'
      : '<div class="card"><h3>📚 Ressources pédagogiques</h3><p class="mu">Les enseignants déposent ici des exercices PDF. Vous pouvez supprimer n’importe quelle ressource.</p></div>';

    var rows = (RP.data || []).map(function (r) {
      return '<tr><td>' + E(resDT(r.cree)) + '</td><td>' + E(r.classe) + '</td><td>' + E(r.mat) +
        '</td><td><b>' + E(r.titre) + '</b>' + (r.consigne ? '<br><span class="mu">' + E(String(r.consigne).slice(0, 80)) + '</span>' : '') +
        '</td><td>' + E(resFmtSize(r.taille)) + '</td><td>' + E(r.auteur_nom || "") +
        '</td><td>' + (r.date_limite ? E(resDT(r.date_limite + "T00:00:00")) : "—") +
        '</td><td>' +
        '<button class="btn g" onclick="wgpResDl(' + r.id + ',\'' + E(r.fichier) + '\')">⬇</button> ' +
        '<button class="btn g" onclick="wgpResDel(' + r.id + ')">Suppr.</button></td></tr>';
    }).join("");

    return form +
      '<div class="card"><h3>Ressources déposées (' + (RP.data || []).length + ') ' +
      '<button class="btn g" onclick="RP.t=0;wgpResLoad()">↻ Actualiser</button></h3>' +
      (RP.loading ? '<p class="mu">Chargement…</p>' : "") +
      (RP.err ? '<p class="bad">' + E(RP.err) + '</p>' : "") +
      ((RP.data || []).length
        ? '<div class="tw"><table><tr><th>Date</th><th>Classe</th><th>Matière</th><th>Titre</th><th>Taille</th><th>Auteur</th><th>Limite</th><th></th></tr>' +
          rows + '</table></div>'
        : (RP.loading ? "" : '<p class="mu">Aucune ressource pour le moment.</p>')) +
      '</div>';
  };

  /* ========== CÔTÉ PARENT : page Ressources ========== */
  /* Ces fonctions sont appelées depuis le bloc parent existant.
     Voir les 3 patches ci-dessous pour les brancher. */

  window.wgpResParentHTML = function (d, st) {
    st = st || {};
    var list = Array.isArray(d.ressources) ? d.ressources.slice() : [];
    // filtre matière
    var mats = [];
    list.forEach(function (r) {
      if (r.mat && mats.indexOf(r.mat) < 0) mats.push(r.mat);
    });
    mats.sort();
    var fMat = st.resMat || "";
    if (fMat) list = list.filter(function (r) { return r.mat === fMat; });
    // filtre classe (si plusieurs enfants)
    var classes = [];
    (d.enfants || []).forEach(function (e) {
      if (e.classe && classes.indexOf(e.classe) < 0) classes.push(e.classe);
    });
    var fCl = st.resCl || "";
    if (fCl) list = list.filter(function (r) { return r.classe === fCl; });

    var chips = '<div class="chips noprint">';
    if (classes.length > 1) {
      chips += '<button class="chip' + (!fCl ? " on" : "") + '" onclick="wgpParentResFiltre(\'\',null)">Toutes classes</button>';
      classes.forEach(function (c) {
        chips += '<button class="chip' + (fCl === c ? " on" : "") + '" onclick="wgpParentResFiltre(\'' + wgpE(c) + '\',null)">' + wgpE(c) + '</button>';
      });
    }
    if (mats.length > 1) {
      chips += '<button class="chip' + (!fMat ? " on" : "") + '" onclick="wgpParentResFiltre(null,\'\')">Toutes matières</button>';
      mats.forEach(function (m) {
        chips += '<button class="chip' + (fMat === m ? " on" : "") + '" onclick="wgpParentResFiltre(null,\'' + wgpE(m) + '\')">' + wgpE(m) + '</button>';
      });
    }
    chips += '</div>';

    if (!list.length) {
      return chips + '<p class="muted-p">Aucune ressource pédagogique pour le moment.</p>';
    }

    return chips + list.map(function (r) {
      var meta = wgpE(r.mat) + " · " + wgpE(r.classe) +
        (r.auteur_nom ? " · " + wgpE(r.auteur_nom) : "") +
        " · " + wgpE(resFmtSize(r.taille));
      if (r.date_limite) meta += " · Limite : " + wgpE(resDT(r.date_limite + "T00:00:00"));
      var right = '<button class="chip" onclick="wgpParentResDl(' + r.id + ')">Télécharger</button>';
      return wgpLi(wgpE(r.titre), meta + (r.consigne ? "<br>" + wgpE(r.consigne) : ""), right);
    }).join("");
  };

  window.wgpParentResFiltre = function (cl, mat) {
    var s = window.__wgpPE || {};
    if (cl !== null) s.resCl = cl;
    if (mat !== null) s.resMat = mat;
    window.__wgpPE = s;
    wgpParentDraw();
  };

  window.wgpParentResDl = async function (id) {
    try {
      var path = await WGPSupabase.resChemin(id);
      var url = await WGPSupabase.resSignedUrl(path, 60);
      if (url) window.open(url, "_blank");
      else toast("Téléchargement impossible");
    } catch (e) {
      toast("Téléchargement impossible : " + ((e && e.message) || "erreur"));
    }
  };

  /* Si mon_espace n'a pas encore les ressources (cache), on peut les recharger */
  window.wgpResParentRefresh = async function () {
    try {
      var list = await WGPSupabase.resListeParent();
      if (window.__wgpPD) window.__wgpPD.ressources = list;
      wgpParentDraw();
    } catch (e) {
      toast("Actualisation impossible");
    }
  };
})();

/* =====================================================================
   PATCHES À APPLIQUER DANS LE BLOC PARENT EXISTANT (index.html)
   =====================================================================

   --- PATCH 1 · Carte-module dans wgpDashHTML ---
   Dans la chaîne des wgpModule(...), ajouter APRÈS le module "book" (Cahier de textes) :

   +wgpModule("book","Ressources","Exercices PDF","ressources")

   (ou utiliser l'icône "book" / "card" selon disponibilité ; on peut aussi
    ajouter une entrée SVG "download" si souhaité)

   --- PATCH 2 · Onglet dans wgpParentHTML ---
   Dans le grand if/else if des onglets (tab==="cdt", tab==="msg", …), ajouter :

   else if(tab==="ressources")body=wgpSub("Ressources pédagogiques",back,wgpResParentHTML(d,st));

   --- PATCH 3 · Rechargement des ressources au besoin ---
   Dans wgpParentGo ou au chargement de mon_espace, les ressources arrivent
   déjà via mon_espace().ressources. Si la liste est absente (ancien cache),
   appeler wgpResParentRefresh().

   ===================================================================== */
