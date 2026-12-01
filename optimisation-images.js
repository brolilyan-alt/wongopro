
/* ===== Optimisation des images (nouvelles et existantes) ===== */
(function(){
/* 1. Nouvelles images : la photo d'accueil passe de 1920×1080 à 1280×720 (le reste est déjà réduit à l'envoi) */
const _img=imgData;imgData=function(file,w,h,cb,fit){if(!fit&&w===1920&&h===1080){w=1280;h=720}return _img.call(this,file,w,h,cb,fit)};

/* 2. Images existantes : réduction à la demande, avec sauvegarde préalable */
const bytes=s=>{try{return new Blob([String(s)]).size}catch(e){return String(s).length}};
const fmt=n=>n<1024?n+" o":n<1048576?(n/1024).toFixed(1).replace(".",",")+" Ko":(n/1048576).toFixed(2).replace(".",",")+" Mo";
const load=src=>new Promise((ok,ko)=>{const im=new Image();im.onload=()=>ok(im);im.onerror=ko;im.src=src});
/* renvoie la nouvelle image seulement si elle est plus petite ; sinon null. Le PNG reste PNG (transparence conservée). */
async function shrink(src,maxW,maxH,q){
 if(typeof src!=="string"||!/^data:image\/(jpeg|png);base64,/.test(src))return null;
 const png=/^data:image\/png/.test(src);let im;try{im=await load(src)}catch(e){return null}
 const k=Math.min(1,maxW/im.width,maxH/im.height);
 if(k>=1&&(png||src.length<60000))return null;                 /* déjà petite : on n'y touche pas */
 const w=Math.max(1,Math.round(im.width*k)),h=Math.max(1,Math.round(im.height*k)),cv=document.createElement("canvas");cv.width=w;cv.height=h;
 const x=cv.getContext("2d");if(!png){x.fillStyle="#fff";x.fillRect(0,0,w,h)}x.drawImage(im,0,0,w,h);
 let out;try{out=png?cv.toDataURL("image/png"):cv.toDataURL("image/jpeg",q)}catch(e){return null}
 return out.length<src.length*0.9?out:null;                    /* gain d'au moins 10 % sinon on garde l'original */
}
async function optimize(d){           /* travaille sur l'objet de données d'un établissement ; renvoie {gain, n} */
 let gain=0,n=0;const E=d.ETAB=d.ETAB||{};
 const job=async(o,key,mw,mh,q)=>{const a=o[key],b=await shrink(a,mw,mh,q);if(b){gain+=bytes(a)-bytes(b);n++;o[key]=b}};
 await job(E,"fond",1280,720,.7);
 for(const k of["logo","arm","cachet","sign"])await job(E,k,600,600);
 for(const s of(Array.isArray(d.ST)?d.ST:[]))if(s&&s.photo)await job(s,"photo",240,300,.75);
 return{gain,n};
}
function backup(id,raw){const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([raw],{type:"application/json"}));
 a.download="wongopro-avant-optimisation-"+id+"-"+new Date().toISOString().slice(0,10)+".json";document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},800)}
window.stOptim=async id=>{
 const e=findEtab(id);if(!e)return;let raw=WGPStore.get(etabKey(id));if(!raw){toast("Données introuvables");return}
 let d;try{d=JSON.parse(raw)}catch(x){toast("Données illisibles");return}
 toast("Analyse des images de « "+e.nom+" »…");
 const r=await optimize(JSON.parse(raw));            /* simulation sur une copie */
 if(!r.n){toast("Rien à optimiser : les images sont déjà légères");return}
 if(!confirm("« "+e.nom+" » : "+r.n+" image(s) peuvent être allégées, gain estimé "+fmt(r.gain)+".\n\nUne sauvegarde de l'établissement sera d'abord téléchargée. Les images réduites ne pourront plus retrouver leur qualité d'origine (sauf en restaurant la sauvegarde).\n\nContinuer ?"))return;
 backup(id,raw);
 const r2=await optimize(d);
 try{WGPStore.set(etabKey(id),JSON.stringify(d))}catch(x){toast("Enregistrement impossible");return}
 if(id===currentEtabId){try{loadEtab(id)}catch(x){}}
 toast("Images optimisées : "+fmt(r2.gain)+" libérés ("+r2.n+" image(s)). Sauvegarde téléchargée.");platDraw()};
window.stOptimAll=async()=>{const L=REGISTRY.etabs.slice();let tot=0;for(const e of L){const raw=WGPStore.get(etabKey(e.id));if(!raw)continue;try{tot+=(await optimize(JSON.parse(raw))).gain}catch(x){}}
 toast("Gain total possible sur toute la plateforme : "+fmt(tot)+". Optimisez établissement par établissement pour garder une sauvegarde de chacun.")};
})();
