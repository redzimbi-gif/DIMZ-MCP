import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type {
  ActivityLogEntry,
  AgendaEvent,
  Annonce,
  Article,
  Client,
  ContactFaq,
  Convoyage,
  ConvoyageEtatLieux,
  ConvoyageExterne,
  DocumentCommercial,
  DocumentRow,
  Dossier,
  DossierContrat,
  DossierEtapeHistory,
  DossierStatutHistory,
  EntrepriseInfo,
  EtatLieuxType,
  Facture,
  FicheDecouverteVehicule,
  Inspection,
  Message,
  NoteInterne,
  Notification,
  PhotoBibliotheque,
  Prospect,
  ProspectStatut,
  TestFeedback,
} from "@/lib/types";

// ---------------------------------------------------------------------------
// Chiffre d'affaires : total facturé - frais, réparti DIMZ Accompagnement /
// DIMZ Convoyage. Trois sources agrégées :
// - factures (journal manuel historique, sans lien dossier) : toujours
//   Convoyage, toutes les factures existantes ne correspondant qu'à ça.
// - convoyages_externes (convoyages réalisés hors plateforme DIMZ) :
//   toujours Convoyage.
// - documents_commerciaux de type "facture", hors brouillon/refusé/annulé
//   (une facture réellement émise, pas forcément déjà payée) : Convoyage si
//   liée à un convoyage ou à un dossier "convoyage_seul", Accompagnement
//   sinon (découverte, copilote, copilote_plus, expertise_seule).
// ---------------------------------------------------------------------------
export interface RevenueBreakdown {
  total: number;
  accompagnement: number;
  convoyage: number;
}

function addRevenue(bucket: RevenueBreakdown, montant: number, isConvoyage: boolean) {
  bucket.total += montant;
  if (isConvoyage) bucket.convoyage += montant;
  else bucket.accompagnement += montant;
}

export async function getRevenueStats(): Promise<{ total: RevenueBreakdown; mois: RevenueBreakdown }> {
  const db = createAdminClient();
  const now = new Date();
  const startOfMonthISO = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);

  const [facturesRes, docsRes, externesRes] = await Promise.all([
    db.from("factures").select("montant_total, montant_frais, date_facture"),
    db
      .from("documents_commerciaux")
      .select("montant_ttc, date_emission, convoyage_id, dossiers(offre)")
      .eq("type", "facture")
      .not("statut", "in", "(brouillon,refuse,annule)"),
    db.from("convoyages_externes").select("total_prestation, frais, date_convoyage"),
  ]);

  const total: RevenueBreakdown = { total: 0, accompagnement: 0, convoyage: 0 };
  const mois: RevenueBreakdown = { total: 0, accompagnement: 0, convoyage: 0 };

  for (const f of facturesRes.data ?? []) {
    const montant = Number(f.montant_total || 0) - Number(f.montant_frais || 0);
    addRevenue(total, montant, true);
    if (f.date_facture && f.date_facture >= startOfMonthISO) addRevenue(mois, montant, true);
  }

  for (const c of externesRes.data ?? []) {
    const montant = Number(c.total_prestation || 0) - Number(c.frais || 0);
    addRevenue(total, montant, true);
    if (c.date_convoyage && c.date_convoyage >= startOfMonthISO) addRevenue(mois, montant, true);
  }

  for (const d of (docsRes.data ?? []) as unknown as {
    montant_ttc: number;
    date_emission: string | null;
    convoyage_id: string | null;
    dossiers: { offre: string | null } | null;
  }[]) {
    const montant = Number(d.montant_ttc || 0);
    const isConvoyage = !!d.convoyage_id || d.dossiers?.offre === "convoyage_seul";
    addRevenue(total, montant, isConvoyage);
    if (d.date_emission && d.date_emission >= startOfMonthISO) addRevenue(mois, montant, isConvoyage);
  }

  return { total, mois };
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------
export async function getDashboardStats() {
  const db = createAdminClient();

  const [{ count: nouveaux }, { count: enCours }, { count: termines }, revenue] =
    await Promise.all([
      db.from("dossiers").select("*", { count: "exact", head: true }).eq("statut", "demande_recue"),
      db
        .from("dossiers")
        .select("*", { count: "exact", head: true })
        .not("statut", "in", "(demande_recue,dossier_termine)"),
      db.from("dossiers").select("*", { count: "exact", head: true }).eq("statut", "dossier_termine"),
      getRevenueStats(),
    ]);

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);

  const [convoyagesAVenir, livraisonsDuJour, notifications, activites] = await Promise.all([
    db
      .from("convoyages")
      .select("*, dossiers(reference, clients(nom, prenom))")
      .in("statut", ["planifie", "en_cours"])
      .order("date_convoyage", { ascending: true })
      .limit(6),
    db
      .from("agenda_events")
      .select("*")
      .eq("type", "livraison")
      .gte("date_debut", startOfToday.toISOString())
      .lte("date_debut", endOfToday.toISOString())
      .order("date_debut", { ascending: true }),
    db
      .from("notifications")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(8),
    db
      .from("activity_log")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(10),
  ]);

  return {
    nouveaux: nouveaux ?? 0,
    enCours: enCours ?? 0,
    termines: termines ?? 0,
    revenue,
    convoyagesAVenir: (convoyagesAVenir.data ?? []) as any[],
    livraisonsDuJour: (livraisonsDuJour.data ?? []) as AgendaEvent[],
    notifications: (notifications.data ?? []) as Notification[],
    activites: (activites.data ?? []) as ActivityLogEntry[],
  };
}

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------
export async function listClients(search?: string) {
  const db = createAdminClient();
  let query = db.from("clients").select("*, dossiers(id)").order("created_at", { ascending: false });
  if (search) {
    query = query.or(
      `nom.ilike.%${search}%,prenom.ilike.%${search}%,email.ilike.%${search}%,telephone.ilike.%${search}%`
    );
  }
  const { data } = await query;
  return (data ?? []) as (Client & { dossiers: { id: string }[] })[];
}

export async function getClient(id: string) {
  const db = createAdminClient();
  const { data } = await db.from("clients").select("*").eq("id", id).maybeSingle();
  return data as Client | null;
}

export async function getClientDossiers(clientId: string) {
  const db = createAdminClient();
  const { data } = await db
    .from("dossiers")
    .select("*")
    .eq("client_id", clientId)
    .order("created_at", { ascending: false });
  return (data ?? []) as Dossier[];
}

export async function getClientDocuments(clientId: string) {
  const db = createAdminClient();
  const { data } = await db
    .from("documents")
    .select("*")
    .eq("client_id", clientId)
    .order("created_at", { ascending: false });
  return (data ?? []) as DocumentRow[];
}

export async function getClientNotes(clientId: string) {
  const db = createAdminClient();
  const { data } = await db
    .from("notes_internes")
    .select("*")
    .eq("client_id", clientId)
    .order("created_at", { ascending: false });
  return (data ?? []) as NoteInterne[];
}

// ---------------------------------------------------------------------------
// Prospection
// ---------------------------------------------------------------------------
// Seule liste paginée du back-office, et c'est volontaire : le recensement
// SIRENE remplit cette table avec plusieurs milliers d'établissements, or
// PostgREST plafonne une réponse à 1000 lignes. Tout ramener comme le font les
// autres listes ferait silencieusement disparaître le reste.
export const PROSPECTS_PAR_PAGE = 50;

export interface FiltresProspects {
  q?: string;
  statut?: string;
  ville?: string;
  categorie?: string;
  zone?: string;
  relance?: string;
  page?: number;
}

export async function listProspects(filtres: FiltresProspects = {}) {
  const db = createAdminClient();
  const page = Math.max(1, filtres.page ?? 1);
  const debut = (page - 1) * PROSPECTS_PAR_PAGE;

  let query = db
    .from("prospects")
    .select("*", { count: "exact" })
    .order("raison_sociale", { ascending: true })
    .range(debut, debut + PROSPECTS_PAR_PAGE - 1);

  if (filtres.statut) query = query.eq("statut", filtres.statut);
  if (filtres.ville) query = query.eq("ville", filtres.ville);
  if (filtres.categorie) query = query.eq("categorie", filtres.categorie);
  if (filtres.zone) query = query.eq("zone", filtres.zone);
  // Une relance « due » inclut les dates dépassées, pas seulement aujourd'hui :
  // un prospect oublié depuis trois jours doit remonter, pas disparaître.
  if (filtres.relance) query = query.lte("prochaine_relance_le", aujourdhui());
  if (filtres.q) {
    query = query.or(
      `raison_sociale.ilike.%${filtres.q}%,enseigne.ilike.%${filtres.q}%,ville.ilike.%${filtres.q}%,email.ilike.%${filtres.q}%,telephone.ilike.%${filtres.q}%,siret.ilike.%${filtres.q}%`
    );
  }

  const { data, count } = await query;
  const total = count ?? 0;
  return {
    rows: (data ?? []) as Prospect[],
    total,
    page,
    pages: Math.max(1, Math.ceil(total / PROSPECTS_PAR_PAGE)),
  };
}

export function aujourdhui(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function getProspect(id: string) {
  const db = createAdminClient();
  const { data } = await db.from("prospects").select("*").eq("id", id).maybeSingle();
  return data as Prospect | null;
}

export async function getProspectNotes(prospectId: string) {
  const db = createAdminClient();
  const { data } = await db
    .from("notes_internes")
    .select("*")
    .eq("prospect_id", prospectId)
    .order("created_at", { ascending: false });
  return (data ?? []) as NoteInterne[];
}

/** Décompte par statut + nombre de relances dues, pour les cartes de la liste. */
export async function getProspectStats() {
  const db = createAdminClient();
  const [parStatut, relances] = await Promise.all([
    db.rpc("stats_prospects"),
    db
      .from("prospects")
      .select("*", { count: "exact", head: true })
      .lte("prochaine_relance_le", aujourdhui()),
  ]);

  const compteurs: Partial<Record<ProspectStatut, number>> = {};
  let total = 0;
  for (const ligne of (parStatut.data ?? []) as { statut: ProspectStatut; total: number }[]) {
    compteurs[ligne.statut] = Number(ligne.total);
    total += Number(ligne.total);
  }

  return { total, compteurs, relancesDues: relances.count ?? 0 };
}

/** Villes présentes en base, pour alimenter le filtre de la liste. */
export async function listVillesProspects() {
  const db = createAdminClient();
  const { data } = await db.from("prospects").select("ville").not("ville", "is", null);
  const villes = new Set((data ?? []).map((r) => (r as { ville: string }).ville));
  return [...villes].sort((a, b) => a.localeCompare(b, "fr"));
}

// ---------------------------------------------------------------------------
// Dossiers
// ---------------------------------------------------------------------------
// Colonnes du pipeline/liste : tout sauf donnees_brutes (le JSON brut de
// soumission de formulaire, potentiellement volumineux, qui n'est affiché
// que sur la fiche détail d'un dossier — pas de raison de le retélécharger
// sur chaque chargement de la liste, ça alourdit inutilement l'egress).
const DOSSIER_LISTE_COLONNES =
  "id, client_id, reference, offre, budget, vehicule_recherche, marques_souhaitees, motorisation, boite_vitesses, km_max, region, commentaires, statut, etape_client, convoyage_decision, devis_envoye_at, paiement_recu_at, paiement_offre, valeur_estimee, source, portal_token, fiche_decouverte_intro, market_commentaire_copilote, market_commentaire_copilote_plus, archive, created_at, updated_at, clients(id, nom, prenom, email, telephone)";

export async function listDossiers(options?: { archived?: boolean }) {
  const db = createAdminClient();
  const { data } = await db
    .from("dossiers")
    .select(DOSSIER_LISTE_COLONNES)
    .eq("archive", options?.archived ?? false)
    .order("created_at", { ascending: false });
  return (data ?? []) as unknown as Dossier[];
}

export async function getDossier(id: string) {
  const db = createAdminClient();
  const { data } = await db
    .from("dossiers")
    .select("*, clients(id, nom, prenom, email, telephone, adresse)")
    .eq("id", id)
    .maybeSingle();
  return data as Dossier | null;
}

export async function getDossierByToken(token: string) {
  const db = createAdminClient();
  const { data } = await db
    .from("dossiers")
    .select("*, clients(nom, prenom)")
    .eq("portal_token", token)
    .maybeSingle();
  return data as Dossier | null;
}

export async function getDossierHistory(dossierId: string) {
  const db = createAdminClient();
  const { data } = await db
    .from("dossier_statut_history")
    .select("*")
    .eq("dossier_id", dossierId)
    .order("created_at", { ascending: true });
  return (data ?? []) as DossierStatutHistory[];
}

export async function getDossierEtapeHistory(dossierId: string) {
  const db = createAdminClient();
  const { data } = await db
    .from("dossier_etape_history")
    .select("*")
    .eq("dossier_id", dossierId)
    .order("created_at", { ascending: true });
  return (data ?? []) as DossierEtapeHistory[];
}

export async function getDossierAnnonces(dossierId: string) {
  const db = createAdminClient();
  const { data } = await db
    .from("annonces")
    .select("*")
    .eq("dossier_id", dossierId)
    .order("created_at", { ascending: false });
  return (data ?? []) as Annonce[];
}

export async function getDossierAnnoncesSelectionnees(dossierId: string) {
  const db = createAdminClient();
  const { data } = await db
    .from("annonces")
    .select("*")
    .eq("dossier_id", dossierId)
    .eq("selectionnee", true)
    .order("created_at", { ascending: false });
  return (data ?? []) as Annonce[];
}

export async function listAllAnnonces() {
  const db = createAdminClient();
  const { data } = await db
    .from("annonces")
    .select("*, dossiers(reference, clients(nom, prenom))")
    .order("created_at", { ascending: false });
  return (data ?? []) as (Annonce & { dossiers: any })[];
}

export async function getAnnonce(id: string) {
  const db = createAdminClient();
  const { data } = await db.from("annonces").select("*").eq("id", id).maybeSingle();
  return data as Annonce | null;
}

export async function getFicheDecouverteVehicules(dossierId: string) {
  const db = createAdminClient();
  const { data } = await db
    .from("fiche_decouverte_vehicules")
    .select("*")
    .eq("dossier_id", dossierId)
    .order("ordre", { ascending: true });
  return (data ?? []) as FicheDecouverteVehicule[];
}

export async function listPhotosBibliotheque() {
  const db = createAdminClient();
  const { data } = await db.from("photos_bibliotheque").select("*").order("nom", { ascending: true });
  return (data ?? []) as PhotoBibliotheque[];
}

export async function listAllInspections() {
  const db = createAdminClient();
  const { data } = await db
    .from("inspections")
    .select("*, dossiers(reference, clients(nom, prenom))")
    .order("date_inspection", { ascending: false });
  return (data ?? []) as (Inspection & { dossiers: any })[];
}

export async function getDossierInspections(dossierId: string) {
  const db = createAdminClient();
  const { data } = await db
    .from("inspections")
    .select("*")
    .eq("dossier_id", dossierId)
    .order("created_at", { ascending: false });
  return (data ?? []) as Inspection[];
}

export async function getInspection(id: string) {
  const db = createAdminClient();
  const { data } = await db
    .from("inspections")
    .select("*, dossiers(reference, portal_token, offre, clients(nom, prenom, email))")
    .eq("id", id)
    .maybeSingle();
  return data as (Inspection & { dossiers: any }) | null;
}

export async function listAllConvoyages() {
  const db = createAdminClient();
  const { data } = await db
    .from("convoyages")
    .select("*, dossiers(reference, clients(nom, prenom))")
    .order("date_convoyage", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false });
  return (data ?? []) as (Convoyage & { dossiers: any })[];
}

export async function getDossierConvoyages(dossierId: string) {
  const db = createAdminClient();
  const { data } = await db
    .from("convoyages")
    .select("*")
    .eq("dossier_id", dossierId)
    .order("created_at", { ascending: false });
  return (data ?? []) as Convoyage[];
}

export async function getConvoyage(id: string) {
  const db = createAdminClient();
  const { data } = await db
    .from("convoyages")
    .select("*, dossiers(reference, portal_token, clients(nom, prenom, email))")
    .eq("id", id)
    .maybeSingle();
  return data as (Convoyage & { dossiers: any }) | null;
}

export async function getConvoyageEtatsLieux(convoyageId: string) {
  const db = createAdminClient();
  const { data } = await db.from("convoyage_etats_lieux").select("*").eq("convoyage_id", convoyageId);
  return (data ?? []) as ConvoyageEtatLieux[];
}

export async function getConvoyageEtatLieux(convoyageId: string, type: EtatLieuxType) {
  const db = createAdminClient();
  const { data } = await db
    .from("convoyage_etats_lieux")
    .select("*")
    .eq("convoyage_id", convoyageId)
    .eq("type", type)
    .maybeSingle();
  return data as ConvoyageEtatLieux | null;
}

export async function getDossierDocuments(dossierId: string, options?: { archived?: boolean }) {
  const db = createAdminClient();
  const { data } = await db
    .from("documents")
    .select("*")
    .eq("dossier_id", dossierId)
    .eq("archive", options?.archived ?? false)
    .order("created_at", { ascending: false });
  return (data ?? []) as DocumentRow[];
}

export async function getDossierContrats(dossierId: string) {
  const db = createAdminClient();
  const { data } = await db.from("dossier_contrats").select("*").eq("dossier_id", dossierId);
  return (data ?? []) as DossierContrat[];
}

export async function getEntrepriseInfo() {
  const db = createAdminClient();
  const { data } = await db.from("entreprise_info").select("*").eq("id", 1).maybeSingle();
  return data as EntrepriseInfo | null;
}

// ---------------------------------------------------------------------------
// Messagerie interne (client <-> copilote, par dossier)
// ---------------------------------------------------------------------------
export async function getDossierMessages(dossierId: string) {
  const db = createAdminClient();
  const { data } = await db
    .from("messages")
    .select("*")
    .eq("dossier_id", dossierId)
    .order("created_at", { ascending: true });
  return (data ?? []) as Message[];
}

export async function listRecentMessages() {
  const db = createAdminClient();
  const { data } = await db
    .from("messages")
    .select("*, dossiers(reference, clients(nom, prenom))")
    .order("created_at", { ascending: false })
    .limit(50);
  return (data ?? []) as (Message & { dossiers: any })[];
}

export async function getDossierNotes(dossierId: string) {
  const db = createAdminClient();
  const { data } = await db
    .from("notes_internes")
    .select("*")
    .eq("dossier_id", dossierId)
    .order("created_at", { ascending: false });
  return (data ?? []) as NoteInterne[];
}

// ---------------------------------------------------------------------------
// Agenda
// ---------------------------------------------------------------------------
export async function listAgendaEvents(fromISO: string, toISO: string) {
  const db = createAdminClient();
  // Chevauchement avec la plage demandée, pas juste date_debut dedans : un
  // événement multi-jours (congé, convoyage) démarré avant `fromISO` doit
  // quand même apparaître sur les jours de la plage qu'il traverse encore.
  const { data } = await db
    .from("agenda_events")
    .select("*, dossiers(reference), clients(nom, prenom)")
    .lte("date_debut", toISO)
    .or(`date_fin.gte.${fromISO},and(date_fin.is.null,date_debut.gte.${fromISO})`)
    .order("date_debut", { ascending: true });
  return (data ?? []) as (AgendaEvent & { dossiers: any; clients: any })[];
}

export async function getAgendaEvent(id: string) {
  const db = createAdminClient();
  const { data } = await db.from("agenda_events").select("*").eq("id", id).maybeSingle();
  return data as AgendaEvent | null;
}

export async function listConvoyagesExternesAFaire() {
  const db = createAdminClient();
  const { data } = await db
    .from("agenda_events")
    .select("*")
    .eq("type", "convoyage_externe")
    .eq("termine", false)
    .order("date_debut", { ascending: true });
  return (data ?? []) as AgendaEvent[];
}

// ---------------------------------------------------------------------------
// Documents (toutes entités)
// ---------------------------------------------------------------------------
export async function listAllDossierContrats() {
  const db = createAdminClient();
  const { data } = await db
    .from("dossier_contrats")
    .select("*, dossiers(reference, clients(nom, prenom))")
    .not("date_generation", "is", null)
    .order("date_generation", { ascending: false });
  return (data ?? []) as (DossierContrat & { dossiers: any })[];
}

export async function listAllDocuments(options?: { archived?: boolean }) {
  const db = createAdminClient();
  const { data } = await db
    .from("documents")
    .select("*, dossiers(reference), clients(nom, prenom)")
    .eq("archive", options?.archived ?? false)
    .order("created_at", { ascending: false });
  return (data ?? []) as (DocumentRow & { dossiers: any; clients: any })[];
}

export async function listRecentNotes() {
  const db = createAdminClient();
  const { data } = await db
    .from("notes_internes")
    .select("*, dossiers(reference), clients(nom, prenom)")
    .order("created_at", { ascending: false })
    .limit(50);
  return (data ?? []) as (NoteInterne & { dossiers: any; clients: any })[];
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------
export async function countUnreadNotifications() {
  const db = createAdminClient();
  const { count } = await db
    .from("notifications")
    .select("*", { count: "exact", head: true })
    .eq("lue", false);
  return count ?? 0;
}

export async function listNotifications() {
  const db = createAdminClient();
  const { data } = await db
    .from("notifications")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(30);
  return (data ?? []) as Notification[];
}

// ---------------------------------------------------------------------------
// Comptabilité : convoyages réalisés hors plateforme DIMZ
// ---------------------------------------------------------------------------
export const CONVOYAGES_EXTERNES_PAR_PAGE = 25;

// Taux de cotisations URSSAF (auto-entrepreneur, prestations de services) :
// la part due se calcule en prenant ce pourcentage du gain de prestation.
export const URSSAF_TAUX = 0.21;

export async function listConvoyagesExternes(from?: string, to?: string) {
  const db = createAdminClient();
  let query = db.from("convoyages_externes").select("*");
  if (from) query = query.gte("date_convoyage", from);
  if (to) query = query.lte("date_convoyage", to);
  const { data } = await query
    .order("date_convoyage", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false });
  return (data ?? []) as ConvoyageExterne[];
}

// Les totaux affichés en haut de la page comptabilité portent sur toute la
// période filtrée, pas sur la page affichée : ils sont donc calculés à part,
// sur une sélection réduite aux deux montants, pendant que `rows` ne ramène
// que les 25 lignes de la page demandée.
export async function listConvoyagesExternesPage(
  from?: string,
  to?: string,
  page = 1
) {
  const db = createAdminClient();
  const pageCourante = Math.max(1, page);
  const debut = (pageCourante - 1) * CONVOYAGES_EXTERNES_PAR_PAGE;

  const periode = <T,>(query: T): T => {
    let q = query as any;
    if (from) q = q.gte("date_convoyage", from);
    if (to) q = q.lte("date_convoyage", to);
    return q as T;
  };

  const [{ data, count }, { data: montants }] = await Promise.all([
    periode(
      db
        .from("convoyages_externes")
        .select("*", { count: "exact" })
        .order("date_convoyage", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .range(debut, debut + CONVOYAGES_EXTERNES_PAR_PAGE - 1)
    ),
    periode(db.from("convoyages_externes").select("total_prestation, frais")),
  ]);

  const total = count ?? 0;
  const totalPrestation = (montants ?? []).reduce(
    (somme: number, c: any) => somme + Number(c.total_prestation ?? 0),
    0
  );
  const totalFrais = (montants ?? []).reduce(
    (somme: number, c: any) => somme + Number(c.frais ?? 0),
    0
  );
  const totalGain = totalPrestation - totalFrais;

  return {
    rows: (data ?? []) as ConvoyageExterne[],
    total,
    page: pageCourante,
    pages: Math.max(1, Math.ceil(total / CONVOYAGES_EXTERNES_PAR_PAGE)),
    totaux: {
      prestation: totalPrestation,
      frais: totalFrais,
      gain: totalGain,
      urssaf: totalGain * URSSAF_TAUX,
    },
  };
}

export async function listFactures() {
  const db = createAdminClient();
  const { data } = await db
    .from("factures")
    .select("*, clients(nom, prenom, type_client, raison_sociale, siret)")
    .order("date_facture", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false });
  return (data ?? []) as (Facture & { clients: any })[];
}

export async function getFacture(id: string) {
  const db = createAdminClient();
  const { data } = await db.from("factures").select("*").eq("id", id).maybeSingle();
  return data as Facture | null;
}

export async function listDocumentsCommerciaux() {
  const db = createAdminClient();
  const { data } = await db
    .from("documents_commerciaux")
    .select("*, clients(nom, prenom, type_client, raison_sociale), dossiers(reference)")
    .order("created_at", { ascending: false });
  return (data ?? []) as (DocumentCommercial & { clients: any; dossiers: any })[];
}

export async function getDocumentCommercial(id: string) {
  const db = createAdminClient();
  const { data } = await db
    .from("documents_commerciaux")
    .select("*, clients(nom, prenom, email, type_client, raison_sociale, siret, adresse), dossiers(reference)")
    .eq("id", id)
    .maybeSingle();
  return data as (DocumentCommercial & { clients: any; dossiers: any }) | null;
}

/**
 * Total déjà encaissé sur un dossier (factures effectivement payées).
 *
 * Sert à déduire ce que le client a déjà réglé du montant à facturer lors d'un
 * passage à une offre supérieure — sur du réel plutôt que sur un tarif
 * supposé, puisque Copilote peut avoir été facturé 59 ou 79 €.
 */
export async function getMontantDejaPaye(dossierId: string): Promise<number> {
  const db = createAdminClient();
  const { data } = await db
    .from("documents_commerciaux")
    .select("montant_ttc")
    .eq("dossier_id", dossierId)
    .eq("type", "facture")
    .eq("statut", "paye");
  return (data ?? []).reduce((sum, d) => sum + Number(d.montant_ttc || 0), 0);
}

export async function getConvoyageExterne(id: string) {
  const db = createAdminClient();
  const { data } = await db.from("convoyages_externes").select("*").eq("id", id).maybeSingle();
  return data as ConvoyageExterne | null;
}

// ---------------------------------------------------------------------------
// Retours du questionnaire de test utilisateur
// ---------------------------------------------------------------------------
// Même logique que DOSSIER_LISTE_COLONNES ci-dessus : donnees_brutes n'est
// utile que sur la fiche détail d'un retour, pas dans la liste.
const TEST_FEEDBACK_LISTE_COLONNES =
  "id, reference, comprehension_immediate, confiance_site, offres_faciles, tarifs_clairs, navigation_facile, note_design_general, note_professionnalisme, note_logo, note_couleurs, note_lisibilite, note_modernite, ressenti_duree, hesite_abandonner, note_experience_formulaire, offre_choisie, prix_coherents, meilleur_rapport_qualite_prix, utiliserait_dimz, recommanderait_dimz, note_globale, duree_secondes, duree_declaree, created_at";

export async function listTestFeedback() {
  const db = createAdminClient();
  const { data } = await db.from("test_feedback").select(TEST_FEEDBACK_LISTE_COLONNES).order("created_at", { ascending: false });
  return (data ?? []) as unknown as TestFeedback[];
}

export async function getTestFeedback(id: string) {
  const db = createAdminClient();
  const { data } = await db.from("test_feedback").select("*").eq("id", id).maybeSingle();
  return data as TestFeedback | null;
}

// ---------------------------------------------------------------------------
// Questions du formulaire de contact de la FAQ (site vitrine)
// ---------------------------------------------------------------------------

export async function listArticles() {
  const db = createAdminClient();
  const { data } = await db.from("articles").select("*").order("created_at", { ascending: false });
  return (data ?? []) as Article[];
}

export async function getArticle(id: string) {
  const db = createAdminClient();
  const { data } = await db.from("articles").select("*").eq("id", id).maybeSingle();
  return data as Article | null;
}

export async function listContactsFaq() {
  const db = createAdminClient();
  const { data } = await db
    .from("contacts_faq")
    .select("*, contacts_faq_reponses(*)")
    .order("created_at", { ascending: false });

  const contacts = (data ?? []) as ContactFaq[];
  // PostgREST ne garantit pas l'ordre des lignes jointes, et le nom de l'option
  // qui le ferait a changé entre deux versions du client. Le tri se fait donc
  // ici : l'échange se lit du plus ancien au plus récent, dans le sens où il
  // s'est déroulé, alors que les questions elles-mêmes vont du plus récent au
  // plus ancien, comme dans toute boîte de réception.
  for (const contact of contacts) {
    contact.contacts_faq_reponses?.sort((a, b) => a.created_at.localeCompare(b.created_at));
  }
  return contacts;
}

export async function countUnreadContactsFaq() {
  const db = createAdminClient();
  const { count } = await db
    .from("contacts_faq")
    .select("*", { count: "exact", head: true })
    .eq("lu", false);
  return count ?? 0;
}

/**
 * Devis et factures d'un client, pour les proposer en pièce jointe d'un mail.
 * Un brouillon est volontairement inclus : l'usage courant est justement de
 * créer un devis puis de l'envoyer avec un mot personnalisé, et l'envoi le
 * fera passer en « envoyé ».
 */
export async function getClientDocumentsCommerciaux(clientId: string) {
  const db = createAdminClient();
  const { data } = await db
    .from("documents_commerciaux")
    .select("id, numero, type, objet, statut, montant_ttc, created_at")
    .eq("client_id", clientId)
    .order("created_at", { ascending: false });
  return (data ?? []) as Pick<
    DocumentCommercial,
    "id" | "numero" | "type" | "objet" | "statut" | "montant_ttc" | "created_at"
  >[];
}
