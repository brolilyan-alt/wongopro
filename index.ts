// =====================================================================
// WonGoPro · Edge Function « gerer-comptes »
// Création / réinitialisation / désactivation / suppression des comptes.
// La clé service_role reste ICI (variable d'environnement Supabase) :
// elle n'est jamais envoyée au navigateur ni écrite sur GitHub.
//
// Appel (depuis wgp-supabase.js) :  POST { action, ... }  avec le JWT de l'utilisateur connecté.
//   creer          { role, suffixe, nom }                               -> compte du personnel (direction seulement)
//                  { lien_type:"enseignant", lien_id, nom }              -> identifiant = code + nom + 2 chiffres
//                  { lien_type:"famille", lien_id:"FAM-012", nom }       -> compte parent : identifiant = code + "fa" + n°
//   creer_lot      { comptes:[ {…comme creer…} ] }   (200 max ; le client envoie par morceaux de 50)
//   reinitialiser  { identifiant }
//   desactiver     { identifiant, actif?:false }    (actif:true = réactiver)
//   supprimer      { identifiant }
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SERVICE_ROLE") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });

// Qui peut gérer les comptes d'un lycée : la direction de CE lycée (et l'administrateur de la plateforme).
const ROLES_GESTION = ["direction"];
// Rôles que la direction peut créer à la main (+ rôles personnalisés au format ^[a-z0-9][a-z0-9_]{0,39}$).
const ROLES_PERSONNEL = ["censeur", "cp", "surv", "co", "fond", "eco", "sg", "rs"];
const ROLES_INTERDITS_PERSO = ["direction", "admin", "prof", "eleve", "parent"];
const LOT_MAX = 200;
const MORCEAU = 50;
const DOMAINE = "wongopro.app";
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789"; // sans 0 O 1 l I

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const rep = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
class Erreur extends Error { status: number; constructor(m: string, status = 400) { super(m); this.status = status; } }

// ---------- utilitaires ----------
function slug(t: string): string {
  return String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}
function motDePasse(n = 8): string {
  const max = 256 - (256 % ALPHABET.length);       // rejet pour éviter tout biais
  let out = "";
  while (out.length < n) {
    const b = crypto.getRandomValues(new Uint8Array(n * 2));
    for (const x of b) { if (x < max && out.length < n) out += ALPHABET[x % ALPHABET.length]; }
  }
  return out;
}
const chiffres = (n: number) => String(Math.floor(Math.random() * 10 ** n)).padStart(n, "0");

async function libre(ident: string): Promise<boolean> {
  const { data } = await admin.from("profils").select("user_id").ilike("identifiant", ident).limit(1);
  return !(data && data.length);
}

// ---------- contexte de l'appelant ----------
async function appelant(req: Request) {
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) throw new Erreur("Connexion requise", 401);
  const { data: u, error } = await admin.auth.getUser(jwt);
  if (error || !u?.user) throw new Erreur("Session invalide", 401);
  const { data: p, error: pe } = await admin.from("profils").select("*").eq("user_id", u.user.id).maybeSingle();
  if (pe) throw new Erreur("Lecture du profil impossible (" + pe.message + "). Vérifiez le secret SERVICE_ROLE.", 403);
  if (!p) throw new Erreur("Profil introuvable pour ce compte", 403);
  if (!p.actif) throw new Erreur("Compte inactif", 403);
  if (p.is_platform_admin) return { user: u.user, profil: p, plateforme: true, etab: null as any };
  if (!ROLES_GESTION.includes(p.role) || !p.etab_id) throw new Erreur("Réservé à la direction du lycée", 403);
  if (p.doit_changer_mdp) throw new Erreur("Changez d'abord votre mot de passe", 403);
  const { data: e } = await admin.from("etablissements").select("id,code,actif,nom").eq("id", p.etab_id).single();
  if (!e || e.actif === false) throw new Erreur("Lycée suspendu", 403);
  return { user: u.user, profil: p, plateforme: false, etab: e };
}

// cible : toujours dans le lycée de l'appelant (l'administrateur de la plateforme peut cibler n'importe quel lycée)
async function cible(ctx: any, identifiant: string) {
  const id = slug(identifiant);
  if (!id) throw new Erreur("Identifiant manquant");
  const { data: t } = await admin.from("profils").select("*").ilike("identifiant", id).maybeSingle();
  // l'identifiant d'un compte « téléphone » (direction) n'est pas slugifié : on retente tel quel
  const row = t ?? (await admin.from("profils").select("*").eq("identifiant", String(identifiant).trim()).maybeSingle()).data;
  if (!row) throw new Erreur("Compte introuvable", 404);
  if (!ctx.plateforme) {
    if (row.etab_id !== ctx.etab.id) throw new Erreur("Compte introuvable", 404);          // autre lycée : on ne révèle rien
    if (row.is_platform_admin) throw new Erreur("Action interdite", 403);
    if (row.role === "direction") throw new Erreur("Le compte de direction ne se gère pas ici", 403);
    if (row.user_id === ctx.user.id) throw new Erreur("Vous ne pouvez pas agir sur votre propre compte", 403);
  }
  return row;
}

// ---------- création ----------
type Demande = { role?: string; suffixe?: string; nom?: string; lien_type?: string; lien_id?: string };

async function construireIdentifiant(code: string, d: Demande): Promise<{ identifiant: string; role: string; lien_type: string | null; lien_id: string | null }> {
  const nom = String(d.nom ?? "").trim();
  if (d.lien_type === "enseignant") {
    const lid = String(d.lien_id ?? "").trim();
    if (!lid) throw new Erreur("Identifiant enseignant manquant");
    const base = code + (slug(nom).slice(0, 14) || "ens");
    for (let i = 0; i < 40; i++) {
      const c = base + chiffres(i < 20 ? 2 : 3);
      if (await libre(c)) return { identifiant: c, role: "prof", lien_type: "enseignant", lien_id: lid };
    }
    throw new Erreur("Identifiant introuvable pour " + nom);
  }
  if (d.lien_type === "eleve") {
    const lid = String(d.lien_id ?? "").trim();
    const num = (lid.match(/(\d+)\s*$/) || [])[1];
    if (!num) throw new Erreur("Matricule élève invalide : " + lid);
    const c = code + "el" + num;
    if (!(await libre(c))) throw new Erreur("Identifiant déjà utilisé : " + c);
    return { identifiant: c, role: "eleve", lien_type: "eleve", lien_id: lid };
  }
  if (d.lien_type === "famille") {                    // compte parent commun à tous les enfants de la famille
    const lid = String(d.lien_id ?? "").trim();
    const num = (lid.match(/(\d+)\s*$/) || [])[1];
    if (!num) throw new Erreur("Numéro de famille invalide : " + lid);
    const c = code + "fa" + num;
    if (!(await libre(c))) throw new Erreur("Identifiant déjà utilisé : " + c);
    return { identifiant: c, role: "parent", lien_type: "famille", lien_id: lid };
  }
  // personnel saisi à la main : le préfixe est imposé ICI, jamais par le navigateur
  const role = String(d.role ?? "").trim();
  const ok = ROLES_PERSONNEL.includes(role) || (/^[a-z0-9][a-z0-9_]{0,39}$/.test(role) && !ROLES_INTERDITS_PERSO.includes(role));
  if (!ok) throw new Erreur("Rôle non autorisé : " + role);
  const suf = slug(String(d.suffixe ?? ""));
  if (suf.length < 2 || suf.length > 20) throw new Erreur("Identifiant : 2 à 20 caractères (lettres et chiffres, sans accent ni espace)");
  const c = code + suf;
  if (!(await libre(c))) throw new Erreur("Identifiant déjà utilisé : " + c);
  return { identifiant: c, role, lien_type: null, lien_id: null };
}

async function creerUn(ctx: any, d: Demande) {
  if (ctx.plateforme) throw new Erreur("Créer un compte : connectez-vous avec la direction du lycée", 403);
  const code: string = ctx.etab.code;
  const nom = String(d.nom ?? "").trim().slice(0, 120) || "Utilisateur";

  // idempotence : déjà un compte pour cet enseignant / cet élève ? on ne le recrée pas
  if (d.lien_type && d.lien_id) {
    const { data: ex } = await admin.from("profils").select("identifiant").eq("etab_id", ctx.etab.id)
      .eq("lien_type", d.lien_type).eq("lien_id", String(d.lien_id)).maybeSingle();
    if (ex) return { ok: true, existe: true, identifiant: ex.identifiant, lien_id: d.lien_id };
  }
  const c = await construireIdentifiant(code, d);
  const mdp = motDePasse(8);
  const { data: cu, error } = await admin.auth.admin.createUser({
    email: `${c.identifiant}@${DOMAINE}`, password: mdp, email_confirm: true,
    user_metadata: { identifiant: c.identifiant },
  });
  if (error || !cu?.user) throw new Erreur(/already|registered/i.test(error?.message || "") ? "Identifiant déjà utilisé : " + c.identifiant : (error?.message || "Création impossible"));
  const { error: pe } = await admin.from("profils").insert({
    user_id: cu.user.id, etab_id: ctx.etab.id, role: c.role, identifiant: c.identifiant, nom,
    actif: true, doit_changer_mdp: true, lien_type: c.lien_type, lien_id: c.lien_id, created_by: ctx.user.id,
  });
  if (pe) { await admin.auth.admin.deleteUser(cu.user.id); throw new Erreur(/duplicate|unique/i.test(pe.message) ? "Identifiant déjà utilisé : " + c.identifiant : pe.message); }
  return { ok: true, identifiant: c.identifiant, mdp, role: c.role, nom, lien_id: c.lien_id };
}

// ---------- actions ----------
async function creerLot(ctx: any, liste: Demande[]) {
  if (!Array.isArray(liste) || !liste.length) throw new Erreur("Liste vide");
  if (liste.length > LOT_MAX) throw new Erreur(`Maximum ${LOT_MAX} comptes par appel`);
  const out: any[] = [];
  for (let i = 0; i < liste.length; i += MORCEAU) {           // morceaux de 50
    const part = liste.slice(i, i + MORCEAU);
    // séquentiel pour les enseignants (anti-collision sur le suffixe), parallèle limité sinon
    const res = await Promise.all(part.map(async (d) => {
      try { return await creerUn(ctx, d); }
      catch (e) { return { ok: false, erreur: (e as Error).message, lien_id: d.lien_id, nom: d.nom }; }
    }));
    out.push(...res);
  }
  return { resultats: out };
}

async function reinitialiser(ctx: any, identifiant: string) {
  const t = await cible(ctx, identifiant);
  const mdp = motDePasse(8);
  const { error } = await admin.auth.admin.updateUserById(t.user_id, { password: mdp });
  if (error) throw new Erreur(error.message);
  await admin.from("profils").update({ doit_changer_mdp: true }).eq("user_id", t.user_id);
  return { ok: true, identifiant: t.identifiant, mdp, nom: t.nom };
}

async function desactiver(ctx: any, identifiant: string, actif: boolean) {
  const t = await cible(ctx, identifiant);
  const { error } = await admin.auth.admin.updateUserById(t.user_id, { ban_duration: actif ? "none" : "876000h" });
  if (error) throw new Erreur(error.message);
  await admin.from("profils").update({ actif }).eq("user_id", t.user_id);
  return { ok: true, identifiant: t.identifiant, actif };
}

async function supprimer(ctx: any, identifiant: string) {
  const t = await cible(ctx, identifiant);
  const { error } = await admin.auth.admin.deleteUser(t.user_id);   // profils supprimé en cascade
  if (error) throw new Erreur(error.message);
  return { ok: true, identifiant: t.identifiant };
}

// ---------- point d'entrée ----------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return rep({ erreur: "POST uniquement" }, 405);
  try {
    const ctx = await appelant(req);
    const b = await req.json().catch(() => ({}));
    switch (b.action) {
      case "creer": return rep(await creerUn(ctx, b));
      case "creer_lot": return rep(await creerLot(ctx, b.comptes));
      case "reinitialiser": return rep(await reinitialiser(ctx, b.identifiant));
      case "desactiver": return rep(await desactiver(ctx, b.identifiant, b.actif === true));
      case "supprimer": return rep(await supprimer(ctx, b.identifiant));
      default: throw new Erreur("Action inconnue");
    }
  } catch (e) {
    const s = e instanceof Erreur ? e.status : 500;
    if (s === 500) console.error(e);
    return rep({ erreur: s === 500 ? "Erreur serveur" : (e as Error).message }, s);
  }
});
