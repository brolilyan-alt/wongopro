-- =====================================================================
-- WonGoPro · Supabase · Outils de l'administrateur
-- À utiliser dans SQL Editor APRÈS 001_schema_etape_A.sql.
-- Chaque bloc est indépendant : copiez-en un, remplacez les valeurs entre < >, lancez-le.
-- =====================================================================

-- ---------- A. Mise en place (une seule fois) ----------

-- A1. Votre compte administrateur : créez d'abord l'utilisateur dans Authentication > Users
--     (e-mail admin@wongopro.com, « Auto Confirm User » coché), copiez son UUID, puis :
insert into public.profils (user_id, role, identifiant, nom, is_platform_admin)
values ('<UUID-DE-L-UTILISATEUR>', 'admin', 'admin', 'Administrateur', true);

-- A2. Numéros affichés dans « Activer mon offre »
update public.plateforme_config
   set depot = '<NUMERO-DEPOT-AIRTEL-MONEY>', appel = '<NUMERO-D-APPEL>'
 where id = 1;

-- A3. Tarifs (FCFA) : valeurs actuelles par défaut de l'application
update public.plateforme_config set tarifs = '{
  "basic":   {"mensuel": 15000, "semestriel": 80000,  "annuel": 150000},
  "moyen":   {"mensuel": 25000, "semestriel": 135000, "annuel": 250000},
  "premium": {"mensuel": 45000, "semestriel": 240000, "annuel": 450000}
}'::jsonb where id = 1;
-- (Les montants mensuels et semestriels ci-dessus sont des exemples : mettez les vôtres.)

-- ---------- B. Quand un lycée vous appelle ----------

-- B1. Retrouver le lycée par son numéro de série, avec l'état de son offre
select e.serie, e.nom, e.ville, a.formule, a.periode, a.fin,
       case when e.demo then 'Démo'
            when a.fin is null then 'Non activée'
            when a.fin >= current_date then 'Active'
            else 'Expirée' end as etat,
       e.actif as espace_ouvert, a.inscrits_count
  from public.etablissements e join public.abonnements a on a.etab_id = e.id
 where e.serie = '<WGP-2026-0001>';

-- B2. Activer l'offre après réception du dépôt Airtel Money
--     (formule, période, montant reçu, nombre de mois, date du dépôt, mode, référence)
select public.activer_abonnement(
  (select id from public.etablissements where serie = '<WGP-2026-0001>'),
  'premium', 'annuel', 450000, 12, current_date, 'Airtel Money', '<REFERENCE-DU-DEPOT>');
-- Renvoie la nouvelle date de fin. Si l'offre était encore valide, la durée s'ajoute à la fin actuelle.

-- B3. Offrir une période (montant 0), par exemple 1 mois d'essai prolongé
select public.activer_abonnement(
  (select id from public.etablissements where serie = '<WGP-2026-0001>'),
  'premium', 'mensuel', 0, 1, current_date, 'Offert / gratuit', 'Geste commercial');

-- B4. Changer de formule sans paiement (le lycée passe de BASIC à MOYEN, par exemple)
update public.abonnements set formule = 'moyen', updated_at = now()
 where etab_id = (select id from public.etablissements where serie = '<WGP-2026-0001>');

-- ---------- C. Suivi ----------

-- C1. Tous les abonnements
select e.serie, e.nom, e.ville, a.formule, a.periode, a.montant, a.fin,
       case when e.demo then 'Démo' when a.fin is null then 'Non activée'
            when a.fin >= current_date then 'Active' else 'Expirée' end as etat,
       e.actif as espace_ouvert, e.created_at::date as inscrit_le
  from public.etablissements e join public.abonnements a on a.etab_id = e.id
 order by e.created_at desc;

-- C2. Abonnements qui expirent dans les 30 prochains jours (à relancer)
select e.serie, e.nom, a.formule, a.fin, (a.fin - current_date) as jours_restants
  from public.etablissements e join public.abonnements a on a.etab_id = e.id
 where not e.demo and a.fin between current_date and current_date + 30
 order by a.fin;

-- C3. Lycées inscrits mais jamais activés
select e.serie, e.nom, e.ville, a.formule, a.inscrits_count as eleves_inscrits, e.created_at::date as inscrit_le
  from public.etablissements e join public.abonnements a on a.etab_id = e.id
 where not e.demo and a.fin is null
 order by e.created_at;

-- C4. Historique des paiements d'un lycée
select p.date, p.montant, p.mode, p.ref, p.note
  from public.paiements p join public.etablissements e on e.id = p.etab_id
 where e.serie = '<WGP-2026-0001>' order by p.date desc;

-- C5. Encaissements par mois
select to_char(date, 'YYYY-MM') as mois, count(*) as paiements, sum(montant) as total_fcfa
  from public.paiements group by 1 order by 1 desc;

-- ---------- D. Gestion des espaces ----------

-- D1. Suspendre tous les espaces dont l'abonnement est expiré
select public.suspendre_expires();

-- D2. Suspendre ou rouvrir un lycée précis
update public.etablissements set actif = false where serie = '<WGP-2026-0001>';   -- suspendre
update public.etablissements set actif = true  where serie = '<WGP-2026-0001>';   -- rouvrir

-- D3. Remettre à zéro l'essai d'un lycée non activé (compteur d'inscriptions, classe et enseignant nets)
update public.abonnements set inscrits_count = 0, free_classe = null, free_ens = null, updated_at = now()
 where etab_id = (select id from public.etablissements where serie = '<WGP-2026-0001>');

-- D4. Marquer un lycée comme démonstration (jamais limité) ou le remettre en normal
update public.etablissements set demo = true  where serie = '<WGP-2026-0001>';
update public.etablissements set demo = false where serie = '<WGP-2026-0001>';

-- ---------- E. Vérifications de santé ----------

-- E1. Toutes les tables ont-elles la sécurité (RLS) activée ? Toutes doivent afficher « true »
select relname as table, relrowsecurity as rls_active
  from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by relname;

-- E2. Taille occupée par les données des lycées (pour surveiller la limite du plan)
select e.serie, e.nom, pg_size_pretty(pg_column_size(d.data)::bigint) as taille_donnees
  from public.etab_data d join public.etablissements e on e.id = d.etab_id
 order by pg_column_size(d.data) desc;
