
/* ===== WonGoPro · verrous d'activation (BASIC / MOYEN / PREMIUM non activés) =====
   BASIC   : emplois du temps limités à l'impression
   MOYEN   : idem + WonGoPro Exam verrouillé
   PREMIUM : idem + WonGoPro Exam verrouillé + inscription limitée à 5 élèves
   Activation : l'administrateur enregistre le paiement (date « Valable jusqu'au »). */
(function(){
var FREE_MAX=5;
var td=function(){return new Date().toISOString().slice(0,10)};
var esc=function(s){return String(s==null?"":s).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})};
function reg(){try{loadRegistry()}catch(e){}return window.REGISTRY||(typeof REGISTRY!=="undefined"?REGISTRY:{etabs:[]})}
function inPlat(){var p=document.getElementById("plat");return !!(p&&p.offsetParent!==null)}
function aboW(id){var R=reg();R.fin=R.fin||{};R.fin.abo=R.fin.abo||{};return R.fin.abo[id]||(R.fin.abo[id]={})}
function save(){try{saveRegistry()}catch(e){}}

/* numéro de série : WGP-AAAA-0001 */
window.wgpNextSerie=function(){var R=reg();R.serieSeq=(R.serieSeq||0)+1;return"WGP-"+new Date().getFullYear()+"-"+String(R.serieSeq).padStart(4,"0")};
window.wgpSerieOf=function(id){var R=reg(),e=(R.etabs||[]).find(function(x){return x.id===id});if(!e)return"";if(!e.serie){e.serie=wgpNextSerie();save()}return e.serie};

/* état de l'établissement ouvert */
function lic(){
  try{
    if(typeof currentEtabId==="undefined"||!currentEtabId||inPlat())return{off:true};
    var R=reg(),e=(R.etabs||[]).find(function(x){return x.id===currentEtabId});
    if(!e||e.demo)return{off:true};
    var ab=((R.fin||{}).abo||{})[e.id]||{};
    var f=String(ab.formule||ab.plan||e.formule||e.plan||"premium").toLowerCase();
    return{off:false,id:e.id,etab:e,ab:ab,f:f,active:!!(ab.fin&&ab.fin>=td())}
  }catch(x){return{off:true}}
}
function fname(f){return(window.WGP_FORMULES&&WGP_FORMULES[f]&&WGP_FORMULES[f].nom)||String(f).toUpperCase()}
function price(f){
  var R=reg(),t=((R.fin||{}).tarif||{})[f]||{},d=(window.WGP_TARIF_DEFAUT&&WGP_TARIF_DEFAUT[f])||{};
  var a=t.annuel||d.annuel||0;return a?Number(a).toLocaleString("fr-FR")+" FCFA par an":"selon le tarif communiqué par l’administrateur"
}
function msg(t){try{toast(t)}catch(e){}}

/* écran « Activer mon offre » */
window.wgpShowActivate=function(reason){
  var L=lic();if(L.off)return;
  var R=reg(),c=((R.fin||{}).contact)||{},serie=wgpSerieOf(L.id);
  var why={exam:"WonGoPro Exam est verrouillé tant que l’offre n’est pas activée.",
    students:"Vous avez atteint la limite de l’essai ("+FREE_MAX+" élèves). Activez votre offre pour inscrire tous vos élèves.",
    edt:"L’impression complète des emplois du temps est réservée aux établissements dont l’offre est activée."}[reason]||"Votre offre n’est pas encore activée : certaines fonctions sont limitées.";
  var old=document.getElementById("wgp-act-modal");if(old)old.remove();
  var cp=function(v){return v?'<button class="btn g" style="margin-left:8px;padding:3px 10px" onclick="navigator.clipboard&&navigator.clipboard.writeText(\''+esc(v)+'\');toast(\'Copié\')">Copier</button>':""};
  var tel=c.appel?'<a class="btn" style="margin-left:8px;padding:3px 10px;text-decoration:none" href="tel:'+esc(String(c.appel).replace(/\s+/g,""))+'">Appeler</a>':"";
  var box=document.createElement("div");box.id="wgp-act-modal";
  box.innerHTML='<div style="position:fixed;inset:0;background:rgba(13,34,80,.5);z-index:100000;display:flex;align-items:center;justify-content:center;padding:16px" onclick="if(event.target===this)this.remove()">'
  +'<div style="background:#fff;border-radius:16px;max-width:520px;width:100%;max-height:92vh;overflow:auto;padding:24px;box-shadow:0 20px 50px rgba(0,0,0,.28);font-size:14px;color:#1c2b4a">'
  +'<h2 style="margin:0 0 6px;font-size:20px;color:#0d2250">Activer mon offre '+esc(fname(L.f))+'</h2>'
  +'<p style="margin:0 0 14px;color:#55627f">'+esc(why)+'</p>'
  +'<div style="border:1px solid #e3e8f2;border-radius:12px;padding:12px 14px;margin-bottom:12px"><div>Prix de l’offre : <b>'+esc(price(L.f))+'</b></div>'
  +'<div style="margin-top:8px">Numéro de dépôt Airtel Money : <b>'+esc(c.depot||"non communiqué")+'</b>'+cp(c.depot)+'</div></div>'
  +'<div style="background:#fff8e1;border:1px solid #f0d98a;border-radius:12px;padding:12px 14px;margin-bottom:12px">'
  +'<b>Veuillez appeler l’administrateur avant de faire le dépôt.</b>'
  +'<div style="margin-top:6px">Numéro de l’administrateur : <b>'+esc(c.appel||"non communiqué")+'</b>'+cp(c.appel)+tel+'</div>'
  +'<p style="margin:10px 0 4px">Donnez-lui :</p><ol style="margin:0;padding-left:20px"><li>le nom du lycée : <b>'+esc(L.etab.nom)+'</b></li><li>votre nom</li>'
  +'<li>le numéro de série de l’établissement : <b style="font-size:16px">'+esc(serie)+'</b>'+cp(serie)+'</li></ol></div>'
  +'<p style="margin:0 0 14px;font-size:12.5px;color:#55627f">Ne faites le dépôt que sur le numéro affiché ici. L’offre est activée par l’administrateur après réception du dépôt.</p>'
  +'<div style="text-align:right"><button class="btn g" onclick="document.getElementById(\'wgp-act-modal\').remove()">Fermer</button></div></div></div>';
  document.body.appendChild(box);
};

/* verrou WonGoPro Exam (MOYEN et PREMIUM non activés) */
window.wgpLocked=function(what){
  var L=lic();if(L.off||L.active)return false;
  if(what==="exam"&&(L.f==="moyen"||L.f==="premium")){wgpShowActivate("exam");return true}
  return false;
};

/* limite d'inscription : 5 élèves (PREMIUM non activé), compteur qui ne baisse jamais */
function nbEleves(){try{return ST.filter(function(s){return!s.demo}).length}catch(e){return 0}}
window.wgpGuardEnroll=function(){
  var L=lic();if(L.off||L.active||L.f!=="premium")return true;
  var n=Math.max(L.ab.n||0,nbEleves());
  if(n>=FREE_MAX){wgpShowActivate("students");return false}
  return true;
};
window.wgpCountEnroll=function(){
  var L=lic();if(L.off||L.active||L.f!=="premium")return;
  var ab=aboW(L.id);ab.n=Math.max((ab.n||0)+1,nbEleves());save();
};

/* emplois du temps : une classe et un enseignant nets, le reste flou à l'impression */
window.wgpTag=function(html,typ,key){return String(html).replace('<section class="edt-sheet"','<section class="edt-sheet" data-k="'+typ+':'+esc(key)+'"')};
var saved=[],wm=null;
function mask(sh){
  sh.querySelectorAll('.es-grid tr:not(.brk) td:not(.h),.es-occ td:not(.h),.es-info b,.es-sum td').forEach(function(el){
    saved.push([el,el.innerHTML]);
    el.innerHTML='<span style="filter:blur(6px);-webkit-filter:blur(6px);user-select:none">Xxxxxxxx</span>';
  });
}
window.addEventListener("beforeprint",function(){
  var L=lic(),sheets=[].slice.call(document.querySelectorAll(".edt-sheet"));
  if(L.off||L.active||!sheets.length)return;
  var ab=aboW(L.id),ch=false;ab.free=ab.free||{};
  sheets.forEach(function(sh){
    var k=(sh.getAttribute("data-k")||"").split(":"),typ=k.shift(),v=k.join(":"),free=false;
    if(typ==="c"||typ==="t"){
      if(!ab.free[typ]){ab.free[typ]=v;ch=true}
      free=ab.free[typ]===v;
    }
    if(!free)mask(sh);
  });
  if(ch)save();
  wm=document.createElement("div");
  wm.setAttribute("style","position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;pointer-events:none;text-align:center;font:800 54px/1.2 system-ui,sans-serif;color:rgba(180,30,30,.17);transform:rotate(-28deg)");
  wm.innerHTML="VERSION D’ESSAI<br><span style=\"font-size:26px\">WonGoPro · offre non activée</span>";
  document.body.appendChild(wm);
});
window.addEventListener("afterprint",function(){
  saved.forEach(function(p){try{p[0].innerHTML=p[1]}catch(e){}});saved=[];
  if(wm){wm.remove();wm=null}
});

/* bandeau « Activer mon offre » (espace Direction) */
function banner(){
  var b=document.getElementById("wgp-act-bar"),L=lic(),show=false;
  try{show=!L.off&&!L.active&&typeof role!=="undefined"&&role==="direction"}catch(e){}
  if(!show){if(b)b.remove();return}
  if(!b){
    b=document.createElement("div");b.id="wgp-act-bar";
    b.setAttribute("style","position:fixed;right:14px;bottom:14px;z-index:9000;background:#0d2250;color:#fff;border-radius:14px;padding:10px 14px;display:flex;gap:12px;align-items:center;box-shadow:0 8px 24px rgba(0,0,0,.3);font-size:13px;max-width:calc(100vw - 28px)");
    document.body.appendChild(b);
  }
  b.innerHTML='<span>Offre <b>'+esc(fname(L.f))+'</b> non activée · fonctions limitées</span><button class="btn" style="background:#d4af37;color:#0d2250;font-weight:700" onclick="wgpShowActivate()">Activer mon offre</button>';
}
setInterval(banner,1500);
})();

