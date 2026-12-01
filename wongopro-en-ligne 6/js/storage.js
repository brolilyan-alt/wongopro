/* ===== WonGoPro · couche de stockage unique =====
   Toute lecture / écriture de données de l'application passe par WGPStore.
   Aujourd'hui : navigateur (localStorage).
   Mise en ligne : on remplace uniquement le « backend » ci-dessous par un backend
   serveur (API + base de données), sans toucher au reste de l'application.

   Contrat d'un backend (synchrone côté application) :
     get(key) -> string | null      set(key, value)      remove(key)      keys() -> string[]
   Pour un serveur : garder une copie en mémoire (chargée à la connexion) et
   envoyer les écritures au serveur en arrière-plan (voir ARCHITECTURE.md). */
(function(){
  var localBackend={
    get:function(k){return localStorage.getItem(k)},
    set:function(k,v){localStorage.setItem(k,v)},
    remove:function(k){localStorage.removeItem(k)},
    keys:function(){var a=[];for(var i=0;i<localStorage.length;i++)a.push(localStorage.key(i));return a}
  };
  var backend=localBackend;
  window.WGPStore={
    mode:"local",
    get:function(k){return backend.get(k)},
    set:function(k,v){return backend.set(k,v)},
    remove:function(k){return backend.remove(k)},
    keys:function(){return backend.keys()},
    setBackend:function(b,mode){backend=b;this.mode=mode||"api"}
  };
})();
