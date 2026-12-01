
/* ===== Onglet « Stockage » : taille des données par établissement et pour l'application ===== */
(function(){
const QUOTA=5*1024*1024;                       /* limite habituelle du navigateur (≈ 5 Mo), estimation */
const bytes=s=>{try{return new Blob([String(s)]).size}catch(e){return String(s).length}};
const fmt=n=>n<1024?n+" o":n<1048576?(n/1024).toFixed(1).replace(".",",")+" Ko":(n/1048576).toFixed(2).replace(".",",")+" Mo";
const js=v=>{try{return v==null?0:bytes(JSON.stringify(v))}catch(e){return 0}};
const IMGK=["logo","cachet","sign","arm","fond"];

function stockEtab(id){
 const raw=WGPStore.get(etabKey(id))||"",total=bytes(raw)+bytes(etabKey(id));let d=null;try{d=JSON.parse(raw)}catch(e){}
 const c={"Images (logo, cachet, photos)":0,"Élèves":0,"Notes et évaluations":0,"Paiements et finances":0,"Journal d'audit":0,"Comptes":0,"Autres (classes, emplois du temps…)":0};
 if(d){
  let img=0;const E=d.ETAB||{};IMGK.forEach(k=>{if(typeof E[k]==="string")img+=bytes(E[k])});
  const ST=Array.isArray(d.ST)?d.ST:[];ST.forEach(s=>{if(s&&typeof s.photo==="string")img+=bytes(s.photo)});
  c["Images (logo, cachet, photos)"]=img;
  c["Élèves"]=Math.max(0,js(d.ST)-ST.reduce((a,s)=>a+(s&&typeof s.photo==="string"?bytes(s.photo):0),0));
  c["Notes et évaluations"]=js(d.EV)+js(d.DEC)+js(d.EXA)+js(d.APP);
  c["Paiements et finances"]=js(d.PAY)+js(d.FEES)+js(d.FX)+js(d.FOND);
  c["Journal d'audit"]=js(d.AUD);c["Comptes"]=js(d.USERS);
  const known=c["Images (logo, cachet, photos)"]+c["Élèves"]+c["Notes et évaluations"]+c["Paiements et finances"]+c["Journal d'audit"]+c["Comptes"];
  c["Autres (classes, emplois du temps…)"]=Math.max(0,total-known);
 }else c["Autres (classes, emplois du temps…)"]=total;
 return{total,c,nb:d&&Array.isArray(d.ST)?d.ST.length:0};
}
function stockAll(D){
 const per=D.map(x=>Object.assign({id:x.id,nom:x.nom,ville:x.ville,eleves:x.eleves},stockEtab(x.id)));
 let all=0;for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);all+=bytes(k)+bytes(WGPStore.get(k)||"")}
 const etabs=per.reduce((a,x)=>a+x.total,0);
 return{per,all,etabs,autres:Math.max(0,all-etabs)};
}
const bar=(v,m,col)=>`<div class="pl-bar" style="width:${Math.max(1,Math.round(100*v/Math.max(1,m)))}%;${col?"background:"+col:""}"></div>`;

PVX.stock=D=>{
 const S=stockAll(D),pct=Math.min(100,Math.round(100*S.all/QUOTA)),col=pct>=85?"#dc2626":pct>=60?"#f59e0b":"#16a34a",
  mx=Math.max(1,...S.per.map(x=>x.total)),sorted=S.per.slice().sort((a,b)=>b.total-a.total);
 const cats=Object.keys((S.per[0]||{c:{}}).c);
 return`<div class="pl-kpis"><div class="pl-kpi"><div class="v">${fmt(S.all)}</div><div class="l">Utilisé par l'application</div></div><div class="pl-kpi"><div class="v">${fmt(S.etabs)}</div><div class="l">Données des établissements</div></div><div class="pl-kpi"><div class="v">${fmt(Math.max(0,QUOTA-S.all))}</div><div class="l">Espace restant (estimé)</div></div><div class="pl-kpi"><div class="v" style="color:${pct>=85?"#fca5a5":"#fff"}">${pct} %</div><div class="l">Du stockage du navigateur</div></div></div>
 <div class="card"><h3>Remplissage du stockage de l'appareil</h3><div style="height:16px;border-radius:8px;background:#e3e8f3;overflow:hidden"><div style="width:${pct}%;height:100%;background:${col}"></div></div>
 <p class="mu">${fmt(S.all)} sur environ ${fmt(QUOTA)}.${pct>=85?" <b style='color:#b91c1c'>Presque plein : exportez une sauvegarde et allégez les données (journal d'audit, photos).</b>":""} Les données étant gardées dans le navigateur, la limite est commune à tous les établissements de cet appareil. Autres données de l'application (registre, site, réglages) : ${fmt(S.autres)}.</p></div>
 <div class="card"><h3>Taille par établissement</h3><div class="tw"><table><tr><th>Établissement</th><th>Élèves</th><th>Taille</th><th>Part du total</th><th style="width:22%"></th><th></th></tr>${sorted.map(x=>`<tr><td><b>${x.nom}</b><div class="mu">${x.ville||""}</div></td><td>${x.eleves}</td><td><b>${fmt(x.total)}</b></td><td>${S.all?Math.round(100*x.total/S.all):0} %</td><td>${bar(x.total,mx)}</td><td><button class="btn g" onclick="stOptim('${x.id}')">Optimiser les images</button></td></tr>`).join("")||`<tr><td colspan="6" class="mu">Aucun établissement</td></tr>`}</table></div></div>
 <div class="card"><h3>Détail : à quoi servent les données ?</h3><div class="tw"><table><tr><th>Établissement</th>${cats.map(c=>`<th>${c}</th>`).join("")}</tr>${sorted.map(x=>`<tr><td><b>${x.nom}</b></td>${cats.map(c=>`<td>${fmt(x.c[c])}</td>`).join("")}</tr>`).join("")}</table></div>
 <div class="pl-row"><button class="btn g" onclick="stOptimAll()">Estimer le gain sur toute la plateforme</button></div><p class="mu">Conseil : les images (logo, cachet, photos d'élèves) sont généralement ce qui pèse le plus. Des photos plus légères libèrent beaucoup de place.</p></div>`};
})();
