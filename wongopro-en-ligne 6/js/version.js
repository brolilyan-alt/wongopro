/* Version de l'application : modifiée par tools/bump_version.py */
window.WGP_VERSION="1.0.0";
(function(){
  function show(){
    if(document.getElementById("wgp-ver"))return;
    var d=document.createElement("div");d.id="wgp-ver";
    d.textContent="WonGoPro v"+window.WGP_VERSION;
    d.setAttribute("style","position:fixed;left:10px;bottom:6px;z-index:50;font:11px system-ui,sans-serif;color:#8a97b5;opacity:.7;pointer-events:none");
    document.body.appendChild(d);
    var s=document.createElement("style");s.textContent="@media print{#wgp-ver{display:none}}";document.head.appendChild(s);
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",show);else show();
})();
