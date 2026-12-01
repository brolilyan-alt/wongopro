
/* ===================================================================
   FINANCES DE LA PLATEFORME (administration générale)
   Abonnements + activation / réactivation, recettes, coûts,
   état financier, prévisions. Données dans REGISTRY.fin (incluses dans la sauvegarde).
   =================================================================== */
(function(){
const F=()=>{REGISTRY.fin=REGISTRY.fin||{};const f=REGISTRY.fin;f.abo=f.abo||{};f.rec=f.rec||[];f.cout=f.cout||[];f.prev=f.prev||[];return f};
const fm=n=>Math.round(n||0).toLocaleString("fr-FR").replace(/[\u202f\u00a0]/g," ")+" FCFA";
const pad=n=>String(n).padStart(2,"0"),ds=d=>d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate());
const today=()=>ds(new Date()),MOIS=["janv.","févr.","mars","avr.","mai","juin","juil.","août","sept.","oct.","nov.","déc."];
const mlab=k=>MOIS[+k.slice(5)-1]+" "+k.slice(0,4);
function addM(s,n){const[y,m,d]=s.split("-").map(Number),t=new Date(y,m-1+n,1),last=new Date(y,m+n,0).getDate();t.setDate(Math.min(d,last));return ds(t)}
const monthsFrom=(k,n)=>{const o=[];let[y,m]=k.split("-").map(Number);for(let i=0;i<n;i++){o.push(y+"-"+pad(m));if(++m>12){m=1;y++}}return o};
const PER={mensuel:1,trimestriel:3,semestriel:6,annuel:12},FORM=["mensuel","semestriel","annuel"],FREQS=[["ponctuel","Ponctuel"],["mensuel","Chaque mois"],["annuel","Chaque année"]],MODES=["Espèces","Airtel Money","Moov Money","Virement","Chèque","Offert / gratuit"];
const CATS=["Hébergement et base de données","Nom de domaine","Salaires et prestataires","Marketing et commercial","Support et formation","Matériel et logiciels","Impôts et taxes","Autre"];
const uid=()=>Math.random().toString(36).slice(2,9);
const recM=(f,m)=>f.rec.filter(r=>r.date.slice(0,7)===m).reduce((s,r)=>s+r.montant,0);
const frq=c=>c.freq||(c.rec?"mensuel":"ponctuel");
const coutOcc=(c,m)=>{const cm=c.date.slice(0,7),q=frq(c);if(q==="ponctuel")return cm===m;if(m<cm||(c.fin&&m>c.fin.slice(0,7)))return false;return q==="mensuel"||m.slice(5)===cm.slice(5)};
const coutM=(f,m)=>f.cout.reduce((s,c)=>s+(coutOcc(c,m)?c.montant:0),0);
const eqAn=c=>frq(c)==="mensuel"?c.montant*12:c.montant;
const prevM=(f,m,t)=>f.prev.filter(p=>p.mois===m&&p.type===t).reduce((s,p)=>s+p.montant,0);
const num=id=>{const v=+(($(id)||{}).value||0);return isFinite(v)?v:NaN};
const sel2=(id,L,cur)=>`<select id="${id}">${L.map(x=>`<option ${x===cur?"selected":""}>${x}</option>`).join("")}</select>`;

function statut(x,f){const a=f.abo[x.id],t=today();
 if(!x.actif)return{k:"off",t:"Suspendu"};if(x.demo)return{k:"demo",t:"Démo"};
 if(!a||!a.fin)return{k:"demo",t:"Non activée"};
 if(a.fin<t)return{k:"off",t:"Expiré"};if(a.fin<=addM(t,0).slice(0,8)+"99"&&a.fin<=ds(new Date(Date.now()+30*864e5)))return{k:"warn",t:"Expire bientôt"};
 return{k:"ok",t:"À jour"}}

document.head.insertAdjacentHTML("beforeend",`<style>
#plat .pl-b.warn{background:#fef3c7;color:#92400e}
#plat .fi-nav{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px}
#plat .fi-nav button{padding:7px 13px;border:1px solid #c7d0e4;border-radius:8px;background:#fff;color:#0b1f4d;cursor:pointer;font:inherit}
#plat .fi-nav button.on{background:#0b1f4d;color:#fff;border-color:#0b1f4d;font-weight:700}
#plat td.n,#plat th.n{text-align:right;white-space:nowrap}
#plat .pos{color:#166534;font-weight:700}#plat .neg{color:#b91c1c;font-weight:700}
</style>`);
const sign=n=>`<span class="${n>=0?"pos":"neg"}">${n>=0?"":"− "}${fm(Math.abs(n))}</span>`;

PVX.fin=D=>{const f=F(),v=PSX.fv||"syn",T=[["syn","État financier"],["abo","Abonnements et activation"],["rec","Recettes"],["cou","Coûts"],["pre","Prévisions"]];
 return`<div class="fi-nav">${T.map(([k,n])=>`<button class="${v===k?"on":""}" onclick="finGo('${k}')">${n}</button>`).join("")}</div>`+({syn:finSyn,abo:finAbo,rec:finRec,cou:finCou,pre:finPre}[v]||finSyn)(D,f)};
window.finGo=k=>{PSX.fv=k;PSX.fa=null;platDraw()};

/* ---------- État financier ---------- */
function finSyn(D,f){const t=today(),mk=t.slice(0,7),an=t.slice(0,4),ms=monthsFrom(addM(t,-11).slice(0,7),12);
 const rows=ms.map(m=>({m,r:recM(f,m),c:coutM(f,m)})),mx=Math.max(1,...rows.map(x=>Math.max(x.r,x.c)));
 const ra=f.rec.filter(r=>r.date.slice(0,4)===an).reduce((s,r)=>s+r.montant,0),ca=monthsFrom(an+"-01",12).reduce((s,m)=>s+(m<=mk?coutM(f,m):0),0);
 const exp=D.filter(x=>statut(x,f).t==="Expiré"&&x.actif).length;
 const cat={};monthsFrom(an+"-01",12).filter(m=>m<=mk).forEach(m=>f.cout.forEach(c=>{if(coutOcc(c,m))cat[c.cat||"Autre"]=(cat[c.cat||"Autre"]||0)+c.montant}));
 const par={};f.rec.filter(r=>r.date.slice(0,4)===an).forEach(r=>{const n=(D.find(x=>x.id===r.etab)||{}).nom||"Hors établissement";par[n]=(par[n]||0)+r.montant});
 const tr=o=>Object.entries(o).sort((a,b)=>b[1]-a[1]);
 return`<div class="pl-kpis"><div class="pl-kpi"><div class="v" style="font-size:20px">${fm(recM(f,mk))}</div><div class="l">Recettes du mois</div></div><div class="pl-kpi"><div class="v" style="font-size:20px">${fm(coutM(f,mk))}</div><div class="l">Coûts du mois</div></div><div class="pl-kpi"><div class="v" style="font-size:20px">${fm(recM(f,mk)-coutM(f,mk))}</div><div class="l">Résultat du mois</div></div><div class="pl-kpi"><div class="v" style="font-size:20px">${fm(ra-ca)}</div><div class="l">Résultat de l'année ${an}</div></div></div>
 ${equilibre(D,f)}
 ${exp?`<div class="card" style="border-color:#f59e0b"><b>⚠ ${exp} abonnement(s) expiré(s)</b> mais encore actifs. <button class="btn g" onclick="finGo('abo')">Voir les abonnements</button></div>`:""}
 <div class="card"><h3>État financier des 12 derniers mois</h3><div class="pl-row" style="margin-bottom:8px"><button class="btn g" onclick="finCsv()">Exporter (CSV)</button></div><div class="tw"><table><tr><th>Mois</th><th class="n">Recettes</th><th class="n">Coûts</th><th class="n">Résultat</th><th style="width:28%"></th></tr>${rows.map(x=>`<tr><td>${mlab(x.m)}</td><td class="n">${fm(x.r)}</td><td class="n">${fm(x.c)}</td><td class="n">${sign(x.r-x.c)}</td><td><div class="pl-bar" style="width:${Math.round(100*x.r/mx)||1}%"></div><div class="pl-bar" style="width:${Math.round(100*x.c/mx)||1}%;background:#9aa7c7;margin-top:3px"></div></td></tr>`).join("")}<tr><td><b>Total</b></td><td class="n"><b>${fm(rows.reduce((s,x)=>s+x.r,0))}</b></td><td class="n"><b>${fm(rows.reduce((s,x)=>s+x.c,0))}</b></td><td class="n">${sign(rows.reduce((s,x)=>s+x.r-x.c,0))}</td><td class="mu">Doré : recettes · Gris : coûts</td></tr></table></div></div>
 <div class="card"><h3>Recettes ${an} par établissement</h3>${tr(par).length?`<div class="tw"><table><tr><th>Établissement</th><th class="n">Encaissé</th></tr>${tr(par).map(([n,v])=>`<tr><td>${n}</td><td class="n">${fm(v)}</td></tr>`).join("")}</table></div>`:`<p class="mu">Aucune recette enregistrée cette année.</p>`}</div>
 <div class="card"><h3>Coûts ${an} par catégorie</h3>${tr(cat).length?`<div class="tw"><table><tr><th>Catégorie</th><th class="n">Montant</th></tr>${tr(cat).map(([n,v])=>`<tr><td>${n}</td><td class="n">${fm(v)}</td></tr>`).join("")}</table></div>`:`<p class="mu">Aucun coût enregistré cette année.</p>`}</div>`}
function equilibre(D,f){const t=today(),ab=D.filter(x=>x.actif&&!x.demo&&f.abo[x.id]&&f.abo[x.id].montant>0&&f.abo[x.id].fin&&f.abo[x.id].fin>=t);
 const rAn=ab.reduce((s,x)=>s+f.abo[x.id].montant*12/(PER[f.abo[x.id].periode]||12),0),cAn=f.cout.filter(c=>frq(c)!=="ponctuel"&&(!c.fin||c.fin>=t)).reduce((s,c)=>s+eqAn(c),0);
 const moy=ab.length?rAn/ab.length:0,seuil=moy>0?Math.ceil(cAn/moy):0;
 return`<div class="card"><h3>Équilibre moyen (recettes et coûts lissés sur l'année)</h3><p class="mu">Les abonnements semestriels ou annuels et les dépenses annuelles tombent en bloc : mois par mois, le résultat varie beaucoup. Cette vue répartit tout sur 12 mois.</p>
 <div class="tw"><table><tr><th></th><th class="n">Par an</th><th class="n">Par mois (moyenne)</th></tr><tr><td>Recettes des abonnements actifs (${ab.length} établissement(s))</td><td class="n">${fm(rAn)}</td><td class="n">${fm(rAn/12)}</td></tr><tr><td>Coûts récurrents (mensuels et annuels)</td><td class="n">${fm(cAn)}</td><td class="n">${fm(cAn/12)}</td></tr><tr><td><b>Marge moyenne</b></td><td class="n">${sign(rAn-cAn)}</td><td class="n">${sign((rAn-cAn)/12)}</td></tr></table></div>
 ${seuil?`<p>Seuil de rentabilité : environ <b>${seuil} établissement(s)</b> abonné(s)<span class="mu"> (au revenu annuel moyen actuel de ${fm(moy)} par établissement).</span></p>`:`<p class="mu">Renseignez des abonnements et des coûts pour voir le seuil de rentabilité.</p>`}</div>`}
window.finCsv=()=>{const f=F(),t=today(),ms=monthsFrom(addM(t,-11).slice(0,7),12),q=v=>'"'+String(v).replace(/"/g,'""')+'"',L=[["Mois","Recettes","Coûts","Résultat"]].concat(ms.map(m=>[mlab(m),recM(f,m),coutM(f,m),recM(f,m)-coutM(f,m)]));
 const a=document.createElement("a");a.href=URL.createObjectURL(new Blob(["\ufeff"+L.map(r=>r.map(q).join(";")).join("\n")],{type:"text/csv"}));a.download="etat-financier-"+t+".csv";document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},800)};

/* ---------- Abonnements, activation, réactivation ---------- */
function finAbo(D,f){const t=today(),ed=PSX.fa?D.find(x=>x.id===PSX.fa):null,a=ed?(f.abo[ed.id]||{}):{},per=a.periode||"annuel",tf=f.tarif||{};
 const form=ed?`<div class="card" style="border-color:#d4af37"><h3>${ed.actif?"Paiement et renouvellement":"Réactivation"} : ${ed.nom}</h3>
 <p class="mu">${ed.actif?"Le paiement est enregistré en recette et la date de fin est prolongée.":"L'espace est suspendu. Le paiement enregistré le réactive immédiatement."}${a.fin?` Valable actuellement jusqu'au <b>${pxD(a.fin)}</b>.`:""}</p>
 <div class="pl-row"><label>Offre commerciale<br><select id="fi_formule" onchange="finPer()">${["basic","moyen","premium"].map(k=>`<option value="${k}" ${(a.formule||a.plan||"premium")===k?"selected":""}>${(WGP_FORMULES[k]||{}).nom||k}</option>`).join("")}</select></label>
 <label>Période<br><select id="fi_per" onchange="finPer()">${["mensuel","semestriel","annuel"].concat(["mensuel","semestriel","annuel"].includes(per)?[]:[per]).map(p=>`<option ${p===per?"selected":""}>${p}</option>`).join("")}</select></label>
 <label>Montant (FCFA)<br><input id="fi_mt" type="number" min="0" value="${a.montant||((tf[(a.formule||"premium")]||{})[per])||tf[per]||""}" style="width:130px"></label>
 <label>Durée (mois)<br><input id="fi_du" type="number" min="1" max="60" value="${PER[per]||12}" style="width:80px"></label>
 <label>Date du paiement<br><input id="fi_dt" type="date" value="${t}"></label>
 <label>Mode<br>${sel2("fi_md",MODES,"Espèces")}</label>
 <label>Référence<br><input id="fi_rf" placeholder="N° reçu / transaction" style="width:170px"></label></div>
 <div class="pl-row" style="margin-top:10px"><button class="btn" onclick="finPaySave()">${ed.actif?"Enregistrer le paiement":"Enregistrer et réactiver"}</button><button class="btn g" onclick="PSX.fa=null;platDraw()">Annuler</button></div></div>`:"";
 const exp=D.filter(x=>x.actif&&statut(x,f).t==="Expiré");
 const tarifCard=`<div class="card"><h3>Tarifs de référence par formule</h3>
<p class="mu">Montants indicatifs (FCFA) utilisés pour pré-remplir les paiements. Modifiables à tout moment.</p>
<div class="tw"><table><tr><th>Formule</th><th class="n">Mensuel</th><th class="n">Semestriel</th><th class="n">Annuel</th></tr>
${["basic","moyen","premium"].map(k=>{const F=WGP_FORMULES[k],t=(tf[k]||{});return`<tr><td><b style="color:${F.color}">${F.nom}</b><div class="mu">${F.desc}</div></td>
<td class="n"><input id="ft_${k}_m" type="number" min="0" value="${t.mensuel||""}" style="width:110px"></td>
<td class="n"><input id="ft_${k}_s" type="number" min="0" value="${t.semestriel||tf.semestriel||""}" style="width:110px"></td>
<td class="n"><input id="ft_${k}_a" type="number" min="0" value="${t.annuel||(k==="premium"?tf.annuel:0)||(window.WGP_TARIF_DEFAUT?WGP_TARIF_DEFAUT[k].annuel:"")}" style="width:110px"></td></tr>`}).join("")}
</table></div>
<div class="pl-row" style="margin-top:12px"><label>Numéro de dépôt Airtel Money<br><input id="ft_depot" value="${(f.contact&&f.contact.depot)||""}" style="width:190px" placeholder="Ex. 074 00 00 00"></label><label>Numéro d'appel de l'administrateur<br><input id="ft_appel" value="${(f.contact&&f.contact.appel)||""}" style="width:190px" placeholder="Ex. 074 00 00 00"></label></div>
<p class="mu">Ces deux numéros s'affichent aux établissements dans « Activer mon offre ».</p>
<div class="pl-row" style="margin-top:10px"><button class="btn g" onclick="finTarifSave()">Enregistrer les tarifs</button></div></div>`;
 return form+(exp.length?`<div class="card" style="border-color:#f59e0b"><b>⚠ ${exp.length} espace(s) expiré(s) encore actif(s) :</b> ${exp.map(x=>x.nom).join(", ")}. <button class="btn g" onclick="finSuspExp()">Suspendre les espaces expirés</button></div>`:"")+
 `<div class="card"><h3>Abonnements des établissements</h3><div class="tw"><table><tr><th>Établissement</th><th>Offre</th><th>Période</th><th class="n">Montant</th><th>Valable jusqu'au</th><th>Statut</th><th>Actions</th></tr>${D.map(x=>{const ab=f.abo[x.id]||{},s=statut(x,f);
  const ff=(ab.formule||ab.plan||"premium"),FN=({basic:"BASIC",moyen:"MOYEN",premium:"PREMIUM"}[ff]||ff.toUpperCase());
  return`<tr><td><b>${x.nom}</b><div class="mu">${x.ville||""}</div><div class="mu">N° de série : <b>${window.wgpSerieOf?wgpSerieOf(x.id):""}</b></div></td><td><b style="color:${({basic:"#3b82f6",moyen:"#8b5cf6",premium:"#b45309"}[ff]||"#333")}">${FN}</b></td><td>${ab.periode||"–"}</td><td class="n">${ab.montant?fm(ab.montant):"–"}</td><td>${ab.fin?pxD(ab.fin):"–"}</td><td><span class="pl-b ${s.k}">${s.t}</span></td><td style="white-space:nowrap"><button class="btn" onclick="finPay('${x.id}')">${x.actif?"Paiement / renouveler":"Réactiver"}</button> <button class="btn g" onclick="finFormule('${x.id}')">Formule</button> ${x.actif?`<button class="btn g" onclick="platToggle('${x.id}')">Suspendre</button>`:""}</td></tr>`}).join("")||`<tr><td colspan="6" class="mu">Aucun établissement</td></tr>`}</table></div>
 ${tarifCard}<p class="mu">Un espace suspendu n'est plus accessible à ses utilisateurs. Le paiement d'un abonnement l'active ou le réactive et prolonge sa date de fin. « Offert / gratuit » permet d'activer sans montant (offre, démonstration prolongée).</p></div>`}

window.finFormule=id=>{
  loadRegistry();
  const f=F(), e=findEtab(id); if(!e)return;
  const ab=f.abo[id]||{};
  const cur=(ab.formule||ab.plan||"premium").toLowerCase();
  const cards=Object.values(WGP_FORMULES).map(F=>{
    const on=F.id===cur;
    return `<div style="border:2px solid ${on?F.color:"#d8dfec"};border-radius:12px;padding:14px;background:${on?F.color+"14":"#fff"};cursor:pointer" onclick="finFormuleSet('${id}','${F.id}')">
      <div style="font-weight:800;color:${F.color};font-size:15px">${F.nom}${on?' · actuelle':''}</div>
      <div style="font-size:12px;color:#55627f;margin:4px 0 8px">${F.desc}</div>
      <ul style="margin:0;padding-left:16px;font-size:11.5px;color:#34435c">${F.features.map(x=>'<li>'+x+'</li>').join("")}</ul>
    </div>`;
  }).join("");
  const box=document.createElement("div");
  box.id="wgp-formule-modal";
  box.innerHTML=`<div style="position:fixed;inset:0;background:rgba(13,34,80,.45);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px" onclick="if(event.target===this)this.remove()">
    <div style="background:#fff;border-radius:16px;max-width:820px;width:100%;max-height:90vh;overflow:auto;padding:22px;box-shadow:0 20px 50px rgba(0,0,0,.25)">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
        <div><div style="font-size:11px;font-weight:800;letter-spacing:1px;color:#9a7412">FORMULE COMMERCIALE</div>
        <h2 style="margin:4px 0 0;font-size:20px;color:#0d2250">${e.nom}</h2></div>
        <button class="btn g" onclick="document.getElementById('wgp-formule-modal').remove()">Fermer</button>
      </div>
      <p style="font-size:13px;color:#55627f;margin:0 0 14px">Choisissez la formule qui définit les modules maximums accessibles. Vous pourrez toujours désactiver un module individuellement dans « Rôles & modules ».</p>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px">${cards}</div>
    </div>
  </div>`;
  document.body.appendChild(box);
};
window.finFormuleSet=(id,formule)=>{
  loadRegistry();
  const f=F(), e=findEtab(id); if(!e)return;
  const ab=f.abo[id]||{};
  ab.formule=formule;
  f.abo[id]=ab;
  /* Si l'établissement est ouvert, réappliquer les droits */
  saveRegistry();
  if(typeof currentEtabId!=="undefined" && currentEtabId===id){
    try{ rolesApply(); if(typeof draw==="function") draw(); }catch(x){}
  }
  toast("Formule « "+(WGP_FORMULES[formule]||{}).nom+" » appliquée à "+e.nom);
  const m=document.getElementById("wgp-formule-modal"); if(m)m.remove();
  platDraw();
};

window.finPay=id=>{PSX.fa=id;platDraw();window.scrollTo({top:0,behavior:"smooth"})};
window.finPer=()=>{const p=$("fi_per").value;if($("fi_du")&&PER[p])$("fi_du").value=PER[p];
  const t=(REGISTRY.fin&&REGISTRY.fin.tarif)||{};
  const fo=($("fi_formule")||{}).value||"premium";
  const byF=t[fo]||{};
  const mt=byF[p]||(p==="annuel"&&window.WGP_TARIF_DEFAUT&&WGP_TARIF_DEFAUT[fo]?WGP_TARIF_DEFAUT[fo].annuel:t[p]);
  if(mt && $("fi_mt")) $("fi_mt").value=mt;
};
window.finTarifSave=()=>{loadRegistry();const f=F();f.tarif=f.tarif||{};
  ["basic","moyen","premium"].forEach(k=>{
    f.tarif[k]={
      mensuel:Math.max(0,num("ft_"+k+"_m")||0),
      semestriel:Math.max(0,num("ft_"+k+"_s")||0),
      annuel:Math.max(0,num("ft_"+k+"_a")||0)
    };
  });
  /* compat anciennes clés */
  f.tarif.semestriel=f.tarif.premium.semestriel;
  f.tarif.annuel=f.tarif.premium.annuel;
  f.contact={depot:clean(($("ft_depot")||{}).value||""),appel:clean(($("ft_appel")||{}).value||"")};
  saveRegistry();toast("Tarifs de référence enregistrés");platDraw()};
window.finPaySave=()=>{loadRegistry();const f=F(),id=PSX.fa,e=findEtab(id);if(!e)return;
 const ab=f.abo[id]||{};
 const mt=num("fi_mt"),du=Math.round(num("fi_du")),dt=$("fi_dt").value,md=$("fi_md").value,per=$("fi_per").value;
 const formule=($("fi_formule")||{}).value||ab.formule||ab.plan||"premium";
 if(!(mt>=0)||!(du>=1&&du<=60)||!/^\d{4}-\d{2}-\d{2}$/.test(dt)){toast("Vérifiez le montant, la durée et la date");return}
 if(mt===0&&md!=="Offert / gratuit"){toast("Montant à 0 : choisissez le mode « Offert / gratuit »");return}
 const base=ab.fin&&ab.fin>=today()?ab.fin:today(),fin=addM(base,du);
 f.rec.unshift({id:uid(),date:dt,etab:id,montant:mt,mode:md,ref:clean($("fi_rf").value),note:"Abonnement "+((WGP_FORMULES[formule]||{}).nom||formule)+" · "+per+" · "+du+" mois"});
 f.abo[id]={periode:per,montant:mt||ab.montant||0,fin,formule};
 if(typeof currentEtabId!=="undefined" && currentEtabId===id){ try{ rolesApply(); }catch(x){} }
 const was=e.actif!==false;e.actif=true;saveRegistry();toast(was?"Paiement enregistré · valable jusqu'au "+pxD(fin):"Espace réactivé · valable jusqu'au "+pxD(fin));PSX.fa=null;platDraw()};
window.finSuspExp=()=>{loadRegistry();const f=F(),t=today();let n=0;REGISTRY.etabs.forEach(e=>{const a=f.abo[e.id];if(e.actif!==false&&!e.demo&&a&&a.fin&&a.fin<t){e.actif=false;n++}});
 saveRegistry();toast(n+" espace(s) suspendu(s)");platDraw()};

/* ---------- Recettes ---------- */
function finRec(D,f){const L=f.rec.slice().sort((a,b)=>b.date.localeCompare(a.date)).slice(0,200),tot=f.rec.reduce((s,r)=>s+r.montant,0);
 return`<div class="card"><h3>Enregistrer une recette</h3><div class="pl-row"><label>Établissement<br><select id="fr_e"><option value="">Hors établissement (autre recette)</option>${D.map(x=>`<option value="${x.id}">${x.nom}</option>`).join("")}</select></label>
 <label>Date<br><input id="fr_d" type="date" value="${today()}"></label><label>Montant (FCFA)<br><input id="fr_m" type="number" min="1" style="width:130px"></label>
 <label>Mode<br>${sel2("fr_md",MODES.slice(0,5),"Espèces")}</label><label>Libellé<br><input id="fr_n" placeholder="Ex. Formation, installation…" style="width:200px"></label><button class="btn" onclick="finRecAdd()">Ajouter</button></div>
 <p class="mu">Les paiements d'abonnement faits depuis « Abonnements et activation » s'ajoutent ici automatiquement.</p></div>
 <div class="card"><h3>Recettes enregistrées (${f.rec.length}) · total ${fm(tot)}</h3><div class="tw"><table><tr><th>Date</th><th>Établissement</th><th>Libellé</th><th>Mode</th><th class="n">Montant</th><th></th></tr>${L.map(r=>`<tr><td>${pxD(r.date)}</td><td>${(D.find(x=>x.id===r.etab)||{}).nom||"–"}</td><td>${r.note||""}${r.ref?` <span class="mu">· ${r.ref}</span>`:""}</td><td>${r.mode||""}</td><td class="n">${fm(r.montant)}</td><td><button class="btn g" onclick="finRecDel('${r.id}')">Supprimer</button></td></tr>`).join("")||`<tr><td colspan="6" class="mu">Aucune recette</td></tr>`}</table></div></div>`}
window.finRecAdd=()=>{loadRegistry();const f=F(),m=num("fr_m"),d=$("fr_d").value;if(!(m>0)||!d){toast("Indiquez la date et un montant");return}
 f.rec.unshift({id:uid(),date:d,etab:$("fr_e").value,montant:m,mode:$("fr_md").value,ref:"",note:clean($("fr_n").value)||"Recette"});saveRegistry();toast("Recette enregistrée");platDraw()};
window.finRecDel=id=>{if(!confirm("Supprimer cette recette ? La date de fin de l'abonnement ne sera pas modifiée."))return;loadRegistry();const f=F();f.rec=f.rec.filter(r=>r.id!==id);saveRegistry();platDraw()};

/* ---------- Coûts ---------- */
const TPL=[{n:"Supabase Pro (base de données)",c:CATS[0],f:"mensuel",v:"USD",m:25},{n:"Nom de domaine",c:CATS[1],f:"annuel",v:"EUR",m:""},{n:"Hébergement du site",c:CATS[0],f:"annuel",v:"EUR",m:""}];
function finCou(D,f){const L=f.cout.slice().sort((a,b)=>b.date.localeCompare(a.date)).slice(0,200),mk=today().slice(0,7),t=f.taux||{},act=f.cout.filter(c=>frq(c)!=="ponctuel"&&(!c.fin||c.fin>=today()));
 return`<div class="card"><h3>Enregistrer un coût</h3>
 <div class="pl-row" style="margin-bottom:8px"><span class="mu">Modèles :</span>${TPL.map((x,k)=>`<button class="btn g" onclick="finTpl(${k})">${x.n}</button>`).join("")}</div>
 <div class="pl-row"><label>Date (du paiement)<br><input id="fc_d" type="date" value="${today()}"></label><label>Libellé<br><input id="fc_n" placeholder="Ex. Nom de domaine wongopro.com" style="width:240px"></label>
 <label>Catégorie<br>${sel2("fc_c",CATS,CATS[0])}</label><label>Fréquence<br><select id="fc_f">${FREQS.map(([v,n])=>`<option value="${v}">${n}</option>`).join("")}</select></label>
 <label>Montant<br><input id="fc_m" type="number" min="0" step="any" style="width:120px"></label><label>Devise<br><select id="fc_v"><option>FCFA</option><option>EUR</option><option>USD</option></select></label>
 <label>Taux USD → FCFA<br><input id="fc_tu" type="number" min="1" step="any" value="${t.USD||600}" style="width:100px"></label><button class="btn" onclick="finCouAdd()">Ajouter</button></div>
 <p class="mu">Un coût <b>annuel</b> est compté chaque année, le mois de sa date (ex. un nom de domaine payé en mars est compté chaque mars). Un coût <b>mensuel</b> est compté chaque mois. Les devises sont converties en FCFA à l'enregistrement (1 EUR = 655,957 FCFA, parité fixe ; le taux du dollar est à mettre à jour par vos soins).</p></div>
 <div class="card"><h3>Coûts enregistrés (${f.cout.length})</h3><p class="mu">Coûts du mois : <b>${fm(coutM(f,mk))}</b> · Coûts récurrents ramenés à l'année : <b>${fm(act.reduce((s,c)=>s+eqAn(c),0))}</b></p><div class="tw"><table><tr><th>Date</th><th>Libellé</th><th>Catégorie</th><th>Fréquence</th><th class="n">Montant</th><th class="n">Par an</th><th></th></tr>${L.map(c=>{const q=frq(c);return`<tr><td>${pxD(c.date)}</td><td>${c.lib}</td><td>${c.cat}</td><td>${q==="ponctuel"?"Ponctuel":q==="mensuel"?"Chaque mois":"Chaque année"}${c.fin?` <span class="mu">(arrêté le ${pxD(c.fin)})</span>`:""}</td><td class="n">${fm(c.montant)}${c.dev?`<div class="mu">${c.orig} ${c.dev}</div>`:""}</td><td class="n">${q==="ponctuel"||c.fin&&c.fin<today()?"–":fm(eqAn(c))}</td><td style="white-space:nowrap">${q!=="ponctuel"&&!c.fin?`<button class="btn g" onclick="finCouStop('${c.id}')">Arrêter</button> `:""}<button class="btn g" onclick="finCouDel('${c.id}')">Supprimer</button></td></tr>`}).join("")||`<tr><td colspan="7" class="mu">Aucun coût</td></tr>`}</table></div></div>`}
window.finTpl=k=>{const x=TPL[k];$("fc_n").value=x.n;$("fc_c").value=x.c;$("fc_f").value=x.f;$("fc_v").value=x.v;$("fc_m").value=x.m;$("fc_m").focus()};
window.finCouAdd=()=>{loadRegistry();const f=F(),mo=num("fc_m"),d=$("fc_d").value,n=clean($("fc_n").value),dev=$("fc_v").value,tu=num("fc_tu");
 if(!(mo>0)||!d||!n){toast("Indiquez le libellé, la date et un montant");return}
 if(dev==="USD"&&!(tu>0)){toast("Indiquez le taux USD → FCFA");return}
 f.taux=f.taux||{};if(tu>0)f.taux.USD=tu;const rate=dev==="FCFA"?1:dev==="EUR"?655.957:tu;
 f.cout.unshift({id:uid(),date:d,lib:n,cat:$("fc_c").value,montant:Math.round(mo*rate),freq:$("fc_f").value,fin:"",dev:dev==="FCFA"?"":dev,orig:dev==="FCFA"?0:mo});saveRegistry();toast("Coût enregistré");platDraw()};
window.finCouStop=id=>{loadRegistry();const c=F().cout.find(x=>x.id===id);if(!c)return;c.fin=today();saveRegistry();toast("Coût récurrent arrêté");platDraw()};
window.finCouDel=id=>{if(!confirm("Supprimer ce coût ?"))return;loadRegistry();const f=F();f.cout=f.cout.filter(c=>c.id!==id);saveRegistry();platDraw()};

/* ---------- Prévisions ---------- */
function finPre(D,f){const t=today(),m0=t.slice(0,7),ms=monthsFrom(m0,12),last=ms[11],first=m0+"-01",ren={};
 D.forEach(x=>{const a=f.abo[x.id];if(!x.actif||x.demo||!a||!a.fin||!(a.montant>0))return;let d=a.fin,g=0;if(d<first)return;
  while(g++<80){const k=d.slice(0,7);if(k>last)break;ren[k]=(ren[k]||0)+a.montant;d=addM(d,PER[a.periode]||1)}});
 const late=D.filter(x=>x.actif&&!x.demo&&f.abo[x.id]&&f.abo[x.id].fin&&f.abo[x.id].fin<first&&f.abo[x.id].montant>0);
 let cum=0;const rows=ms.map(m=>{const r=(ren[m]||0)+prevM(f,m,"recette"),c=coutM(f,m)+prevM(f,m,"cout");cum+=r-c;return{m,ren:ren[m]||0,rm:prevM(f,m,"recette"),c,res:r-c,cum}});
 const tr=rows.reduce((s,x)=>s+x.ren+x.rm,0),tc=rows.reduce((s,x)=>s+x.c,0);
 return`<div class="pl-kpis"><div class="pl-kpi"><div class="v" style="font-size:20px">${fm(tr)}</div><div class="l">Recettes prévues (12 mois)</div></div><div class="pl-kpi"><div class="v" style="font-size:20px">${fm(tc)}</div><div class="l">Coûts prévus (12 mois)</div></div><div class="pl-kpi"><div class="v" style="font-size:20px">${fm(tr-tc)}</div><div class="l">Résultat prévu</div></div><div class="pl-kpi"><div class="v" style="font-size:20px">${late.length}</div><div class="l">Abonnements en retard</div></div></div>
 <div class="card"><h3>Prévisions sur 12 mois</h3><p class="mu">Les recettes prévues viennent des renouvellements des abonnements actifs (selon leur formule et leur date de fin). Les coûts incluent les coûts récurrents. Vous pouvez y ajouter vos propres prévisions ci-dessous.</p>
 <div class="tw"><table><tr><th>Mois</th><th class="n">Renouvellements</th><th class="n">Autres recettes prévues</th><th class="n">Coûts prévus</th><th class="n">Résultat</th><th class="n">Cumul</th></tr>${rows.map(x=>`<tr><td>${mlab(x.m)}</td><td class="n">${fm(x.ren)}</td><td class="n">${fm(x.rm)}</td><td class="n">${fm(x.c)}</td><td class="n">${sign(x.res)}</td><td class="n">${sign(x.cum)}</td></tr>`).join("")}</table></div></div>
 ${late.length?`<div class="card" style="border-color:#f59e0b"><h3>Renouvellements en retard</h3><div class="tw"><table><tr><th>Établissement</th><th>Échu le</th><th class="n">Montant dû</th></tr>${late.map(x=>`<tr><td>${x.nom}</td><td>${pxD(f.abo[x.id].fin)}</td><td class="n">${fm(f.abo[x.id].montant)}</td></tr>`).join("")}</table></div></div>`:""}
 <div class="card"><h3>Ajouter une prévision</h3><div class="pl-row"><label>Mois<br><select id="fp_m">${ms.map(m=>`<option value="${m}">${mlab(m)}</option>`).join("")}</select></label><label>Type<br><select id="fp_t"><option value="recette">Recette prévue</option><option value="cout">Coût prévu</option></select></label>
 <label>Libellé<br><input id="fp_n" placeholder="Ex. Nouveau lycée, achat serveur…" style="width:240px"></label><label>Montant (FCFA)<br><input id="fp_a" type="number" min="1" style="width:130px"></label><button class="btn" onclick="finPrevAdd()">Ajouter</button></div>
 ${f.prev.length?`<div class="tw" style="margin-top:10px"><table><tr><th>Mois</th><th>Type</th><th>Libellé</th><th class="n">Montant</th><th></th></tr>${f.prev.slice().sort((a,b)=>a.mois.localeCompare(b.mois)).map(p=>`<tr><td>${mlab(p.mois)}</td><td>${p.type==="recette"?"Recette":"Coût"}</td><td>${p.lib}</td><td class="n">${fm(p.montant)}</td><td><button class="btn g" onclick="finPrevDel('${p.id}')">Supprimer</button></td></tr>`).join("")}</table></div>`:""}</div>`}
window.finPrevAdd=()=>{loadRegistry();const f=F(),a=num("fp_a"),n=clean($("fp_n").value);if(!(a>0)||!n){toast("Indiquez un libellé et un montant");return}
 f.prev.push({id:uid(),mois:$("fp_m").value,type:$("fp_t").value,lib:n,montant:a});saveRegistry();toast("Prévision ajoutée");platDraw()};
window.finPrevDel=id=>{loadRegistry();const f=F();f.prev=f.prev.filter(p=>p.id!==id);saveRegistry();platDraw()};
})();
