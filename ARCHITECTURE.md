# Passage au serveur : ce qui est prêt, ce qui reste

## Déjà fait
- Toutes les lectures/écritures de données passent par `WGPStore` (js/storage.js).
  Les 4 exceptions sont du code exécuté dans l'iframe WonGoPro Exam, qui a son propre stockage
  et reçoit/renvoie ses données par messages (déjà routés par WGPStore côté application).
- Le stockage est un « backend » remplaçable : `WGPStore.setBackend({get,set,remove,keys}, "api")`.
- Clés utilisées : `wgp_registry` (établissements, abonnements, tarifs, numéros de série),
  `wgp_etab_<id>` (données d'un établissement), `wgp_theme`, `wongopro.*`, `wp.etabLogo`, `bacblanc.*`.

## À faire côté serveur
1. Base de données + API : établissements, utilisateurs, données par établissement, abonnements.
2. Connexion réelle : mots de passe hachés côté serveur, sessions sécurisées (aujourd'hui vérifiés dans le navigateur).
3. Backend « api » : copie en mémoire chargée à la connexion, écritures envoyées en arrière-plan.
   Le démarrage de l'application devra attendre ce chargement (aujourd'hui il est immédiat).
4. Verrous d'abonnement vérifiés par le serveur (impression, WonGoPro Exam, limite d'élèves) :
   le serveur ne doit pas envoyer les données/PDF d'un module verrouillé.
5. Transfert des données existantes : via la sauvegarde/restauration actuelle (fichier JSON).
6. HTTPS, sauvegardes automatiques quotidiennes, environnement de test avant chaque publication.
