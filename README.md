# WonGoPro · dossier prêt pour la mise en ligne

## Contenu
- `index.html` : la page unique de l'application.
- `css/` : les styles (base, thème, bulletins, connexion).
- `js/` : le code, un fichier par fonction. `storage.js` et `version.js` se chargent en premier.
- `assets/` : les images (fonds, logo).
- `tools/bump_version.py` : change la version et met à jour le journal.
- `ARCHITECTURE.md` : ce qui reste à faire pour brancher un serveur.

## Publier maintenant (mode pilote / démonstration)
1. Créez un compte chez un hébergeur de pages web (Cloudflare Pages, Netlify ou Vercel).
2. Choisissez « envoyer un dossier » (ou « Deploy manually ») et déposez **le contenu** de ce dossier (index.html, css, js, assets), pas le fichier zip lui-même.
3. Reliez votre nom de domaine et vérifiez le cadenas HTTPS.

Dans ce mode, **les données restent dans le navigateur de chaque utilisateur** (Supabase n'est pas encore branché).
Convient pour montrer l'application et la faire tester. Ne convient pas à de vrais lycées :
pas de partage entre appareils, données perdues si le navigateur est vidé, verrous contournables.

## Tester sur votre ordinateur
Ouvrez un terminal dans ce dossier puis :  `python3 -m http.server 8080`
et allez sur http://localhost:8080 . (Un double-clic sur index.html fonctionne aussi,
mais WonGoPro Exam et les logos dans les fenêtres d'impression demandent un vrai serveur web.)

## Publier une mise à jour
1. Modifiez les fichiers de `js/` ou `css/`.
2. `python3 tools/bump_version.py 1.0.1 "Ce qui a changé"`
3. Envoyez le dossier sur l'hébergement. La nouvelle version est chargée à la prochaine ouverture
   de l'application (le numéro dans les adresses des fichiers force le rechargement).
Avant chaque mise à jour importante : faites une sauvegarde (Plateforme > Sauvegarde).

## Important
Tant que le stockage est « navigateur », les données restent dans chaque navigateur et les verrous
peuvent être contournés par un utilisateur technique. Voir ARCHITECTURE.md.
