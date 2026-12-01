-- =====================================================================
-- WonGoPro · Supabase · Étape A
-- À coller dans Supabase > SQL Editor > New query > Run (une seule fois).
-- Étape A : les données de chaque lycée sont stockées en un bloc JSON (etab_data).
-- Étape B (plus tard) : tables séparées pour élèves, notes, assiduité.
-- =====================================================================

-- ---------- 1. Tables ----------

create sequence if not exists public.serie_seq;

create table if not exists public.etablissements (
  id          uuid primary key default gen_random_uuid(),
  slug        text unique not null,
  nom         text not null,
  province    text,
  ville       text,
  serie       text unique,                      -- WGP-2026-0001, attribué automatiquement
  actif       boolean not null default true,    -- false = espace suspendu
  demo        boolean not null default false,   -- les comptes de démonstration ne sont pas limités
  created_at  timestamptz not null default now()
);

create table if not exists public.abonnements (
  etab_id         uuid primary key references public.etablissements(id) on delete cascade,
  formule         text not null default 'premium' check (formule in ('basic','moyen','premium')),
  periode         text not null default 'annuel'  check (periode in ('mensuel','semestriel','annuel')),
  montant         numeric not null default 0,
  fin             date,                          -- « Valable jusqu'au » : activé tant que fin >= aujourd'hui
  inscrits_count  integer not null default 0,    -- compteur d'inscriptions qui ne baisse jamais
  free_classe     text,                          -- classe nette à l'impression (fixée à la 1re impression)
  free_ens        text,                          -- enseignant net à l'impression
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

create table if not exists public.etab_data (
  etab_id     uuid primary key references public.etablissements(id) on delete cascade,
  data        jsonb not null default '{}'::jsonb,
  version     integer not null default 1,
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);

-- Autres clés du navigateur (données WonGoPro Exam, logo...) par établissement
create table if not exists public.etab_kv (
  etab_id     uuid not null references public.etablissements(id) on delete cascade,
  key         text not null,
  value       text,
  updated_at  timestamptz not null default now(),
  primary key (etab_id, key)
);

-- Réglages de la plateforme (une seule ligne) : numéros affichés dans « Activer mon offre » + tarifs
create table if not exists public.plateforme_config (
  id        integer primary key default 1 check (id = 1),
  depot     text,                                -- numéro de dépôt Airtel Money
  appel     text,                                -- numéro d'appel de l'administrateur
  tarifs    jsonb not null default '{}'::jsonb,  -- {"basic":{"mensuel":..,"semestriel":..,"annuel":..}, ...}
  reglages  jsonb not null default '{}'::jsonb   -- fonds de connexion, etc.
);
insert into public.plateforme_config (id) values (1) on conflict do nothing;

-- ---------- 2. Fonctions utilitaires ----------

-- Administrateur = compte marqué is_platform_admin, OU vous-même dans l'éditeur SQL de Supabase
-- (session_user vaut 'postgres' dans l'éditeur, et 'authenticator' pour toute requête venant du site).
create or replace function public.est_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select session_user in ('postgres','supabase_admin')
      or coalesce((select is_platform_admin from public.profils where user_id = auth.uid()), false)
$$;

create or replace function public.mon_etab() returns uuid
language sql stable security definer set search_path = public as $$
  select etab_id from public.profils where user_id = auth.uid()
$$;

create or replace function public.mon_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profils where user_id = auth.uid()
$$;

create or replace function public.etab_ouvert(e uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select actif from public.etablissements where id = e), false)
$$;

-- Offre activée = démo, ou date de fin non dépassée
create or replace function public.abo_actif(e uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select (en.demo or (a.fin is not null and a.fin >= current_date))
    from public.etablissements en
    left join public.abonnements a on a.etab_id = en.id
    where en.id = e
  ), false)
$$;

-- Nombre d'élèves réels (hors comptes fictifs de démonstration) dans le bloc de données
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

-- ---------- 4. Verrou serveur : limite de 5 élèves (PREMIUM non activé) ----------
-- S'applique à chaque enregistrement des données du lycée, quoi qu'envoie le navigateur.

create or replace function public.trg_etab_data() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  a      public.abonnements%rowtype;
  n_new  integer;
  n_old  integer := 0;
  deja   integer;
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  if tg_op = 'UPDATE' then
    new.version := old.version + 1;
    n_old := public.nb_eleves(old.data);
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

revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage on sequence public.serie_seq to authenticated;

-- Établissements : chacun voit le sien ; l'administrateur voit et modifie tout
create policy etab_lire  on public.etablissements for select to authenticated
  using (public.est_admin() or id = public.mon_etab());
create policy etab_admin on public.etablissements for all to authenticated
  using (public.est_admin()) with check (public.est_admin());

-- Abonnements : lecture seule pour le lycée (il ne peut pas s'activer lui-même)
create policy abo_lire  on public.abonnements for select to authenticated
  using (public.est_admin() or etab_id = public.mon_etab());
create policy abo_admin on public.abonnements for all to authenticated
  using (public.est_admin()) with check (public.est_admin());

-- Paiements : administrateur uniquement
create policy pai_admin on public.paiements for all to authenticated
  using (public.est_admin()) with check (public.est_admin());

-- Profils : chacun voit le sien ; la direction voit ceux de son lycée ; l'administrateur voit tout
create policy prof_lire on public.profils for select to authenticated
  using (public.est_admin() or user_id = auth.uid()
         or (etab_id = public.mon_etab() and public.mon_role() = 'direction'));
create policy prof_admin on public.profils for all to authenticated
  using (public.est_admin()) with check (public.est_admin());

-- Données du lycée : membres du lycée, tant que l'espace n'est pas suspendu
create policy data_membres on public.etab_data for all to authenticated
  using      (public.est_admin() or (etab_id = public.mon_etab() and public.etab_ouvert(etab_id)))
  with check (public.est_admin() or (etab_id = public.mon_etab() and public.etab_ouvert(etab_id)));

-- Autres clés : les clés de WonGoPro Exam (bacblanc.*, wongopro.*) exigent une offre activée
create policy kv_membres on public.etab_kv for all to authenticated
  using (public.est_admin() or (
    etab_id = public.mon_etab() and public.etab_ouvert(etab_id)
    and (key !~ '^(bacblanc|wongopro)\.' or public.abo_actif(etab_id))))
  with check (public.est_admin() or (
    etab_id = public.mon_etab() and public.etab_ouvert(etab_id)
    and (key !~ '^(bacblanc|wongopro)\.' or public.abo_actif(etab_id))));

-- Réglages : lecture pour tout utilisateur connecté, écriture administrateur
create policy cfg_lire  on public.plateforme_config for select to authenticated using (true);
create policy cfg_admin on public.plateforme_config for all to authenticated
  using (public.est_admin()) with check (public.est_admin());

-- ---------- 6. Actions réservées (appelées par l'application) ----------

-- Inscription d'un lycée : à appeler juste après la création du compte de la direction (Auth)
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

  return json_build_object('id', e.id, 'serie', e.serie);
end $$;

-- Activation par l'administrateur après réception du dépôt (équivalent de « Enregistrer le paiement »)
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

-- Classe et enseignant « nets » à l'impression : fixés une seule fois, jamais changés par le lycée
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

-- Suspension des espaces dont l'abonnement est expiré (bouton de l'administrateur)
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

-- Droits d'exécution : jamais pour les visiteurs non connectés
revoke execute on function public.creer_etablissement(text,text,text,text,text,text) from public, anon;
revoke execute on function public.activer_abonnement(uuid,text,text,numeric,integer,date,text,text) from public, anon;
revoke execute on function public.fixer_gratuit(text,text) from public, anon;
revoke execute on function public.suspendre_expires() from public, anon;
grant execute on function public.creer_etablissement(text,text,text,text,text,text) to authenticated;
grant execute on function public.activer_abonnement(uuid,text,text,numeric,integer,date,text,text) to authenticated;
grant execute on function public.fixer_gratuit(text,text) to authenticated;
grant execute on function public.suspendre_expires() to authenticated;
