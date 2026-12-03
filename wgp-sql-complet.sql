-- =====================================================================
-- WonGoPro · Supabase · SQL COMPLET (schéma + correctifs)
-- À coller dans Supabase > SQL Editor > New query > Run.
-- Peut être exécuté plusieurs fois sans erreur (base neuve OU déjà installée) :
-- vos données existantes ne sont pas effacées.
-- =====================================================================

-- ---------- 1. Tables ----------

create sequence if not exists public.serie_seq;

create table if not exists public.etablissements (
  id          uuid primary key default gen_random_uuid(),
  slug        text unique not null,
  nom         text not null,
  province    text,
  ville       text,
  serie       text unique,
  actif       boolean not null default true,
  demo        boolean not null default false,
  code        text,                              -- préfixe des identifiants (3-4 lettres), IMMUABLE
  created_at  timestamptz not null default now()
);
alter table public.etablissements add column if not exists code text;

create table if not exists public.abonnements (
  etab_id         uuid primary key references public.etablissements(id) on delete cascade,
  formule         text not null default 'premium' check (formule in ('basic','moyen','premium')),
  periode         text not null default 'annuel'  check (periode in ('mensuel','semestriel','annuel')),
  montant         numeric not null default 0,
  fin             date,
  inscrits_count  integer not null default 0,
  free_classe     text,
  free_ens        text,
  updated_at      timestamptz not null default now()
);

create table if not exists public.paiements (
  id          uuid primary key default gen_random_uuid(),
  etab_id     uuid not null references public.etablissements(id) on delete cascade,
  date        date not null default current_date,
  montant     numeric not null default 0,
  mode        text,
  ref         text,
  note        text,
  created_by  uuid,
  created_at  timestamptz not null default now()
);

create table if not exists public.profils (
  user_id            uuid primary key references auth.users(id) on delete cascade,
  etab_id            uuid references public.etablissements(id) on delete cascade,
  role               text not null default 'direction',
  identifiant        text,
  nom                text,
  is_platform_admin  boolean not null default false,
  created_at         timestamptz not null default now(),
  unique (etab_id, identifiant)
);
alter table public.profils add column if not exists actif            boolean not null default true;
alter table public.profils add column if not exists doit_changer_mdp boolean not null default false;
alter table public.profils add column if not exists lien_type  text;   -- 'enseignant' | 'famille' (compte parent) | 'eleve' (NULL = personnel / direction)
alter table public.profils add column if not exists lien_id    text;   -- id de l'enseignant (ex. T16) ou matricule de l'élève (ex. WGP-001)
alter table public.profils add column if not exists created_by uuid;
alter table public.profils drop constraint if exists profils_lien_chk;
alter table public.profils add constraint profils_lien_chk check (lien_type is null or lien_type in ('enseignant','eleve','famille'));
-- un seul compte par enseignant / par élève dans un lycée
create unique index if not exists profils_lien_uniq on public.profils (etab_id, lien_type, lien_id) where lien_type is not null;
-- identifiant unique sur TOUTE la plateforme (ignoré avec un avertissement s'il existe déjà des doublons)
do $$ begin
  create unique index if not exists profils_identifiant_uniq on public.profils (lower(identifiant)) where identifiant is not null;
exception when others then raise notice 'Index identifiant non créé (doublons existants) : %', sqlerrm;
end $$;

create table if not exists public.etab_data (
  etab_id     uuid primary key references public.etablissements(id) on delete cascade,
  data        jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);

create table if not exists public.etab_kv (
  etab_id     uuid not null references public.etablissements(id) on delete cascade,
  key         text not null,
  value       text,
  updated_at  timestamptz not null default now(),
  primary key (etab_id, key)
);

-- Réglages publics de la plateforme (numéros, tarifs, fonds de connexion, textes du site)
create table if not exists public.plateforme_config (
  id        integer primary key default 1 check (id = 1),
  depot     text,
  appel     text,
  tarifs    jsonb not null default '{}'::jsonb,
  reglages  jsonb not null default '{}'::jsonb
);
insert into public.plateforme_config (id) values (1) on conflict do nothing;

-- Données PRIVÉES de l'administrateur (recettes, coûts, prévisions)
create table if not exists public.plateforme_prive (
  id    integer primary key default 1 check (id = 1),
  data  jsonb not null default '{}'::jsonb
);
insert into public.plateforme_prive (id) values (1) on conflict do nothing;

-- ---------- 2. Fonctions utilitaires ----------

create or replace function public.est_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_platform_admin from public.profils where user_id = auth.uid()), false)
$$;

-- Un compte désactivé, ou qui doit encore changer son mot de passe provisoire, n'a plus accès à AUCUNE donnée du lycée
-- (le verrou est côté serveur : contourner l'écran « changer le mot de passe » ne sert à rien).
create or replace function public.mon_etab() returns uuid
language sql stable security definer set search_path = public as $$
  select etab_id from public.profils
   where user_id = auth.uid() and actif and not doit_changer_mdp
$$;

create or replace function public.mon_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profils where user_id = auth.uid()
$$;

-- Phase 1 : seuls le personnel et les enseignants lisent le bloc de données du lycée.
-- Les rôles « eleve » et « parent » (phase 2) n'y ont JAMAIS accès.
create or replace function public.role_personnel() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role not in ('eleve','parent') from public.profils where user_id = auth.uid()), false)
$$;

create or replace function public.etab_ouvert(e uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select actif from public.etablissements where id = e), false)
$$;

create or replace function public.abo_actif(e uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select (en.demo or (a.fin is not null and a.fin >= current_date))
    from public.etablissements en
    left join public.abonnements a on a.etab_id = en.id
    where en.id = e
  ), false)
$$;

create or replace function public.nb_eleves(d jsonb) returns integer
language sql immutable as $$
  select case when jsonb_typeof(d -> 'ST') = 'array' then
    (select count(*)::int from jsonb_array_elements(d -> 'ST') e
      where coalesce((e ->> 'demo')::boolean, false) = false)
  else 0 end
$$;

-- ---------- 3. Numéro de série automatique ----------

create or replace function public.trg_serie() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.serie is null then
    new.serie := 'WGP-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.serie_seq')::text, 4, '0');
  end if;
  return new;
end $$;
drop trigger if exists etab_serie on public.etablissements;
create trigger etab_serie before insert on public.etablissements
  for each row execute function public.trg_serie();

-- ---------- 3 bis. Code de l'établissement (préfixe des identifiants) ----------

-- Propose un code de 3 lettres (initiales du nom), 4 lettres en cas de collision.
create or replace function public.gen_code(p_nom text) returns text
language plpgsql security definer set search_path = public as $$
declare
  t text; w text; init text := ''; lettres text := ''; base text; cand text; j int; i int;
  stop     text[] := array['lycee','college','ecole','institut','complexe','groupe','scolaire','prive','public',
                           'de','du','des','la','le','les','d','l','et','saint','sainte','st','ste'];
  reserves text[] := array['adm','wgp','ens','elv','sys','dir','app','web','sql','www'];
begin
  t := translate(lower(coalesce(p_nom,'')), 'àâäáãéèêëíìîïóòôöõúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn');
  t := trim(regexp_replace(t, '[^a-z]+', ' ', 'g'));
  foreach w in array regexp_split_to_array(t, '\s+') loop
    if w <> '' and not (w = any(stop)) then init := init || left(w,1); lettres := lettres || w; end if;
  end loop;
  if init = '' then lettres := replace(t,' ',''); init := left(lettres,3); end if;
  lettres := lettres || 'xyzwkq';
  base := left(init || substr(lettres,2), 3);

  if not (base = any(reserves)) and not exists (select 1 from public.etablissements where code = base) then return base; end if;
  for j in 1..length(lettres) loop
    cand := left(base,2) || substr(lettres,j,1);
    if not (cand = any(reserves)) and not exists (select 1 from public.etablissements where code = cand) then return cand; end if;
  end loop;
  for j in 1..length(lettres) loop
    cand := base || substr(lettres,j,1);
    if not exists (select 1 from public.etablissements where code = cand) then return cand; end if;
  end loop;
  for i in 1..500 loop
    cand := chr(97+floor(random()*26)::int) || chr(97+floor(random()*26)::int) || chr(97+floor(random()*26)::int) || chr(97+floor(random()*26)::int);
    if not exists (select 1 from public.etablissements where code = cand) then return cand; end if;
  end loop;
  raise exception 'CODE_INDISPONIBLE';
end $$;

-- Aperçu du code pendant la saisie du nom (appelable avant connexion)
create or replace function public.apercu_code(p_nom text) returns text
language sql security definer set search_path = public as $$ select public.gen_code(p_nom) $$;
revoke execute on function public.apercu_code(text) from public;
grant  execute on function public.apercu_code(text) to anon, authenticated;

-- Migration : les lycées existants reçoivent un code
do $$
declare r record;
begin
  for r in select id, nom from public.etablissements where code is null order by created_at loop
    update public.etablissements set code = public.gen_code(r.nom) where id = r.id;
  end loop;
end $$;
create unique index if not exists etab_code_uniq on public.etablissements (code);
alter table public.etablissements alter column code set not null;

create or replace function public.trg_code() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.code is null or new.code = '' then new.code := public.gen_code(new.nom); end if;
    new.code := lower(new.code);
    if new.code !~ '^[a-z]{3,4}$' then raise exception 'CODE_INVALIDE : 3 ou 4 lettres'; end if;
  elsif new.code is distinct from old.code then
    raise exception 'CODE_IMMUABLE : le code de l''établissement ne peut pas être modifié';
  end if;
  return new;
end $$;
drop trigger if exists etab_code on public.etablissements;
create trigger etab_code before insert or update on public.etablissements
  for each row execute function public.trg_code();

-- Changement du mot de passe provisoire terminé
create or replace function public.mdp_change() returns void
language sql security definer set search_path = public as $$
  update public.profils set doit_changer_mdp = false where user_id = auth.uid()
$$;
revoke execute on function public.mdp_change() from public, anon;
grant  execute on function public.mdp_change() to authenticated;

-- ---------- 4. Verrous serveur ----------
--  a) 5 élèves maximum tant que l'offre PREMIUM n'est pas activée
--  b) un lycée ne peut JAMAIS modifier ses propres modules (clé ROLEX) : seul l'administrateur le peut

create or replace function public.trg_etab_data() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  a      public.abonnements%rowtype;
  n_new  integer;
  n_old  integer := 0;
  deja   integer;
  k      text;
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  if tg_op = 'UPDATE' then
    new.version := old.version + 1;
    n_old := public.nb_eleves(old.data);
    if not public.est_admin() then
      -- modules : jamais modifiables par un lycée
      if old.data ? 'ROLEX' then
        new.data := jsonb_set(new.data, '{ROLEX}', old.data -> 'ROLEX');
      else
        new.data := new.data - 'ROLEX';
      end if;
      -- comptes (USERS) : seule la direction peut les modifier
      if public.mon_role() is distinct from 'direction' then
        if old.data ? 'USERS' then
          new.data := jsonb_set(new.data, '{USERS}', old.data -> 'USERS');
        else
          new.data := new.data - 'USERS';
        end if;
      end if;
      -- finances (PAY = paiements, FEES = frais, FOND = espace fondateur) : rôles financiers seulement.
      -- Pour autoriser un rôle personnalisé, ajoutez son identifiant dans ce tableau.
      if not (public.mon_role() = any (array['direction','sg','eco','fond'])) then
        foreach k in array array['PAY','FEES','FOND'] loop
          if old.data ? k then
            new.data := jsonb_set(new.data, array[k], old.data -> k);
          else
            new.data := new.data - k;
          end if;
        end loop;
      end if;
    end if;
  end if;

  select * into a from public.abonnements where etab_id = new.etab_id;
  if found and a.formule = 'premium' and not public.abo_actif(new.etab_id) then
    n_new := public.nb_eleves(new.data);
    deja  := greatest(a.inscrits_count, n_old);
    if n_new > n_old and deja + (n_new - n_old) > 5 then
      raise exception 'LIMITE_ELEVES : offre non activée, 5 élèves maximum' using errcode = 'P0001';
    end if;
    update public.abonnements
       set inscrits_count = deja + greatest(n_new - n_old, 0), updated_at = now()
     where etab_id = new.etab_id;
  end if;
  return new;
end $$;
drop trigger if exists etab_data_regles on public.etab_data;
create trigger etab_data_regles before insert or update on public.etab_data
  for each row execute function public.trg_etab_data();

-- ---------- 5. Sécurité des lignes (RLS) ----------

alter table public.etablissements    enable row level security;
alter table public.abonnements       enable row level security;
alter table public.paiements         enable row level security;
alter table public.profils           enable row level security;
alter table public.etab_data         enable row level security;
alter table public.etab_kv           enable row level security;
alter table public.plateforme_config enable row level security;
alter table public.plateforme_prive  enable row level security;

revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage on sequence public.serie_seq to authenticated;
-- Réglages publics lisibles AVANT connexion (tarifs, numéros, fonds de connexion)
grant select on public.plateforme_config to anon;

drop policy if exists etab_lire    on public.etablissements;
drop policy if exists etab_admin   on public.etablissements;
drop policy if exists abo_lire     on public.abonnements;
drop policy if exists abo_admin    on public.abonnements;
drop policy if exists pai_admin    on public.paiements;
drop policy if exists prof_lire    on public.profils;
drop policy if exists prof_admin   on public.profils;
drop policy if exists data_membres on public.etab_data;
drop policy if exists kv_membres   on public.etab_kv;
drop policy if exists cfg_lire     on public.plateforme_config;
drop policy if exists cfg_public   on public.plateforme_config;
drop policy if exists cfg_admin    on public.plateforme_config;
drop policy if exists prive_admin  on public.plateforme_prive;

create policy etab_lire  on public.etablissements for select to authenticated
  using (public.est_admin() or id = public.mon_etab());
create policy etab_admin on public.etablissements for all to authenticated
  using (public.est_admin()) with check (public.est_admin());

create policy abo_lire  on public.abonnements for select to authenticated
  using (public.est_admin() or etab_id = public.mon_etab());
create policy abo_admin on public.abonnements for all to authenticated
  using (public.est_admin()) with check (public.est_admin());

create policy pai_admin on public.paiements for all to authenticated
  using (public.est_admin()) with check (public.est_admin());

create policy prof_lire on public.profils for select to authenticated
  using (public.est_admin() or user_id = auth.uid()
         or (etab_id = public.mon_etab() and public.mon_role() = 'direction'));
create policy prof_admin on public.profils for all to authenticated
  using (public.est_admin()) with check (public.est_admin());

create policy data_membres on public.etab_data for all to authenticated
  using      (public.est_admin() or (etab_id = public.mon_etab() and public.etab_ouvert(etab_id) and public.role_personnel()))
  with check (public.est_admin() or (etab_id = public.mon_etab() and public.etab_ouvert(etab_id) and public.role_personnel()));

create policy kv_membres on public.etab_kv for all to authenticated
  using (public.est_admin() or (
    etab_id = public.mon_etab() and public.etab_ouvert(etab_id) and public.role_personnel()
    and (key !~ '^(bacblanc|wongopro)\.' or public.abo_actif(etab_id))))
  with check (public.est_admin() or (
    etab_id = public.mon_etab() and public.etab_ouvert(etab_id) and public.role_personnel()
    and (key !~ '^(bacblanc|wongopro)\.' or public.abo_actif(etab_id))));

create policy cfg_lire   on public.plateforme_config for select to authenticated using (true);
create policy cfg_public on public.plateforme_config for select to anon using (true);
create policy cfg_admin  on public.plateforme_config for all to authenticated
  using (public.est_admin()) with check (public.est_admin());

create policy prive_admin on public.plateforme_prive for all to authenticated
  using (public.est_admin()) with check (public.est_admin());

-- ---------- 6. Actions réservées ----------

create or replace function public.creer_etablissement(
  p_nom text, p_province text, p_ville text, p_formule text, p_identifiant text, p_resp text)
returns json language plpgsql security definer set search_path = public as $$
declare e public.etablissements%rowtype;
begin
  if auth.uid() is null then raise exception 'CONNEXION_REQUISE'; end if;
  if exists (select 1 from public.profils where user_id = auth.uid()) then
    raise exception 'COMPTE_DEJA_RATTACHE';
  end if;
  if p_formule not in ('basic','moyen','premium') then raise exception 'FORMULE_INVALIDE'; end if;

  insert into public.etablissements (slug, nom, province, ville)
  values (lower(regexp_replace(p_nom, '[^a-zA-Z0-9]+', '-', 'g')) || '-' || substr(gen_random_uuid()::text, 1, 6),
          p_nom, p_province, p_ville)
  returning * into e;

  insert into public.abonnements (etab_id, formule) values (e.id, p_formule);
  insert into public.etab_data (etab_id) values (e.id);
  insert into public.profils (user_id, etab_id, role, identifiant, nom)
  values (auth.uid(), e.id, 'direction', p_identifiant, coalesce(p_resp, 'Direction'));

  return json_build_object('id', e.id, 'serie', e.serie, 'code', e.code);
end $$;

create or replace function public.activer_abonnement(
  p_etab uuid, p_formule text, p_periode text, p_montant numeric, p_mois integer,
  p_date date, p_mode text, p_ref text)
returns date language plpgsql security definer set search_path = public as $$
declare base date; nouvelle date;
begin
  if not public.est_admin() then raise exception 'ADMIN_REQUIS'; end if;
  if p_mois < 1 or p_mois > 60 then raise exception 'DUREE_INVALIDE'; end if;
  select case when fin is not null and fin >= current_date then fin else current_date end
    into base from public.abonnements where etab_id = p_etab;
  if base is null then raise exception 'ETABLISSEMENT_INTROUVABLE'; end if;
  nouvelle := (base + make_interval(months => p_mois))::date;

  update public.abonnements
     set formule = p_formule, periode = p_periode, montant = p_montant, fin = nouvelle, updated_at = now()
   where etab_id = p_etab;
  update public.etablissements set actif = true where id = p_etab;
  insert into public.paiements (etab_id, date, montant, mode, ref, note, created_by)
  values (p_etab, coalesce(p_date, current_date), p_montant, p_mode, p_ref,
          'Abonnement ' || upper(p_formule) || ' · ' || p_periode || ' · ' || p_mois || ' mois', auth.uid());
  return nouvelle;
end $$;

create or replace function public.fixer_gratuit(p_type text, p_val text)
returns text language plpgsql security definer set search_path = public as $$
declare r text;
begin
  if public.mon_etab() is null then raise exception 'CONNEXION_REQUISE'; end if;
  if p_type = 'c' then
    update public.abonnements set free_classe = coalesce(free_classe, p_val)
     where etab_id = public.mon_etab() returning free_classe into r;
  elsif p_type = 't' then
    update public.abonnements set free_ens = coalesce(free_ens, p_val)
     where etab_id = public.mon_etab() returning free_ens into r;
  else raise exception 'TYPE_INVALIDE';
  end if;
  return r;
end $$;

create or replace function public.suspendre_expires() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not public.est_admin() then raise exception 'ADMIN_REQUIS'; end if;
  update public.etablissements e set actif = false
   where e.actif and not e.demo
     and exists (select 1 from public.abonnements a where a.etab_id = e.id and a.fin is not null and a.fin < current_date);
  get diagnostics n = row_count;
  return n;
end $$;

-- L'administrateur modifie seulement les clés envoyées (jamais le bloc entier du lycée)
create or replace function public.patch_etab_data(p_etab uuid, p_patch jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.est_admin() then raise exception 'ADMIN_REQUIS'; end if;
  update public.etab_data set data = data || p_patch where etab_id = p_etab;
end $$;

revoke execute on function public.creer_etablissement(text,text,text,text,text,text) from public, anon;
revoke execute on function public.activer_abonnement(uuid,text,text,numeric,integer,date,text,text) from public, anon;
revoke execute on function public.fixer_gratuit(text,text) from public, anon;
revoke execute on function public.suspendre_expires() from public, anon;
revoke execute on function public.patch_etab_data(uuid,jsonb) from public, anon;
grant execute on function public.creer_etablissement(text,text,text,text,text,text) to authenticated;
grant execute on function public.activer_abonnement(uuid,text,text,numeric,integer,date,text,text) to authenticated;
grant execute on function public.fixer_gratuit(text,text) to authenticated;
grant execute on function public.suspendre_expires() to authenticated;
grant execute on function public.patch_etab_data(uuid,jsonb) to authenticated;

-- ---------- 6 bis. Comptes : lecture pour l'écran « Comptes » + phase 2 ----------

-- Liste des comptes de MON lycée (direction seulement) — sans aucune donnée sensible.
create or replace function public.lister_comptes()
returns table(identifiant text, nom text, role text, actif boolean, doit_changer_mdp boolean, lien_type text, lien_id text)
language sql stable security definer set search_path = public as $$
  select p.identifiant, p.nom, p.role, p.actif, p.doit_changer_mdp, p.lien_type, p.lien_id
  from public.profils p
  where p.etab_id = (select etab_id from public.profils where user_id = auth.uid() and role = 'direction' and actif)
  order by p.role, p.identifiant
$$;
revoke execute on function public.lister_comptes() from public, anon;
grant  execute on function public.lister_comptes() to authenticated;

-- PHASE 2 (prête, inutilisée tant que les comptes élèves/parents ne sont pas ouverts) :
-- un élève ne reçoit QUE sa propre fiche, jamais le bloc complet (le code parent est retiré).
create or replace function public.ma_fiche_eleve() returns jsonb
language sql stable security definer set search_path = public as $$
  select e - 'code'
  from public.profils p
  join public.etab_data d on d.etab_id = p.etab_id
  cross join lateral jsonb_array_elements(case when jsonb_typeof(d.data -> 'ST') = 'array' then d.data -> 'ST' else '[]'::jsonb end) e
  where p.user_id = auth.uid() and p.role = 'eleve' and p.actif and not p.doit_changer_mdp
    and e ->> 'id' = p.lien_id
  limit 1
$$;
revoke execute on function public.ma_fiche_eleve() from public, anon;
grant  execute on function public.ma_fiche_eleve() to authenticated;

-- PHASE 2 · ÉTAPE 1 : espace du parent (compte par famille, rôle « parent », lien_type « famille »)
-- Le parent ne lit JAMAIS etab_data : il reçoit seulement ses enfants, leur emploi du temps et le nom de l'établissement.
create or replace function public.mon_espace() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p    public.profils%rowtype;
  d    jsonb;
  x    jsonb;
  kids jsonb := '[]'::jsonb;
  edt  jsonb := '{}'::jsonb;
  c    text;
  fam  jsonb;
  et   record;
begin
  select * into p from public.profils
   where user_id = auth.uid() and role = 'parent' and lien_type = 'famille' and actif and not doit_changer_mdp;
  if not found or not public.etab_ouvert(p.etab_id) then return null; end if;
  select data into d from public.etab_data where etab_id = p.etab_id;
  if d is null then return null; end if;
  select nom, code into et from public.etablissements where id = p.etab_id;

  for x in
    select e from jsonb_array_elements(case when jsonb_typeof(d -> 'ST') = 'array' then d -> 'ST' else '[]'::jsonb end) e
    where e ->> 'fam' = p.lien_id and coalesce((e ->> 'actif')::boolean, true)
  loop
    kids := kids || jsonb_build_array(jsonb_build_object(
      'id', x ->> 'id', 'nom', x ->> 'nom', 'prenom', x ->> 'prenom',
      'classe', x ->> 'classe', 'niv', x ->> 'niv', 'sexe', x ->> 'sexe', 'naiss', x ->> 'naiss'));
    c := x ->> 'classe';
    if c is not null and jsonb_typeof(d -> 'EDT') = 'object' and (d -> 'EDT') ? c then
      edt := edt || jsonb_build_object(c, d -> 'EDT' -> c);
    end if;
  end loop;

  select f into fam from jsonb_array_elements(case when jsonb_typeof(d -> 'FAM') = 'array' then d -> 'FAM' else '[]'::jsonb end) f
   where f ->> 'id' = p.lien_id limit 1;

  return jsonb_build_object(
    'famille', jsonb_build_object('id', p.lien_id, 'parent', coalesce(fam ->> 'parent', p.nom)),
    'etab',    jsonb_build_object('nom', et.nom, 'code', et.code),
    'enfants', kids, 'edt', edt,
    'hor', d -> 'HOR', 'dayoff', d -> 'DAYOFF', 'annee', d ->> 'YEAR');
end $$;
revoke execute on function public.mon_espace() from public, anon;
grant  execute on function public.mon_espace() to authenticated;

-- ---------- 7. COMPTE ADMINISTRATEUR GÉNÉRAL ----------
-- AVANT d'exécuter ce script :
--   Supabase > Authentication > Users > Add user
--     e-mail : admin@wongopro.com   (identifiant « admin » dans l'écran de connexion)
--     mot de passe : le vôtre, et cochez « Auto Confirm User »
-- Si le compte n'existe pas encore, le bloc ci-dessous ne fait rien : créez-le puis relancez le script.
insert into public.profils (user_id, etab_id, role, identifiant, nom, is_platform_admin)
select id, null, 'admin', 'admin', 'Administrateur WonGoPro', true
from auth.users where email = 'admin@wongopro.com'
on conflict (user_id) do update set is_platform_admin = true, etab_id = null;

-- Vérification : doit renvoyer 1 ligne avec is_platform_admin = true
select user_id, identifiant, is_platform_admin from public.profils where is_platform_admin;
