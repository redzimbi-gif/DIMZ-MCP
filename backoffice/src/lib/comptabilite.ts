import { formatDate } from "@/lib/format";
import { listConvoyagesExternes, URSSAF_TAUX } from "@/lib/queries";

export interface LigneComptabilite {
  date: string | null;
  lieu_depart: string;
  lieu_arrivee: string;
  notes: string;
  total_prestation: number;
  frais: number;
  gain: number;
  urssaf: number;
  justificatifs: number;
}

export interface DonneesComptabilite {
  lignes: LigneComptabilite[];
  totaux: { prestation: number; frais: number; gain: number; urssaf: number };
  periode: { from?: string; to?: string; libelle: string };
}

/** Libellé lisible de la période filtrée, pour le titre du PDF et le nom du fichier. */
export function libellePeriode(from?: string, to?: string) {
  if (from && to) return `du ${formatDate(from)} au ${formatDate(to)}`;
  if (from) return `à partir du ${formatDate(from)}`;
  if (to) return `jusqu'au ${formatDate(to)}`;
  return "toutes périodes";
}

/** Suffixe de nom de fichier : "2026-01-01_2026-01-31" ou "tout". */
export function suffixeFichier(from?: string, to?: string) {
  if (from && to) return `${from}_${to}`;
  if (from) return `depuis-${from}`;
  if (to) return `jusqu-au-${to}`;
  return "tout";
}

/**
 * Toutes les lignes de la période, pas seulement la page affichée : un export
 * ne doit pas dépendre de la page sur laquelle se trouvait l'utilisateur.
 */
export async function getDonneesComptabilite(
  from?: string,
  to?: string
): Promise<DonneesComptabilite> {
  const convoyages = await listConvoyagesExternes(from, to);

  const lignes: LigneComptabilite[] = convoyages.map((c) => {
    const gain = Number(c.total_prestation ?? 0) - Number(c.frais ?? 0);
    return {
      date: c.date_convoyage,
      lieu_depart: c.lieu_depart ?? "",
      lieu_arrivee: c.lieu_arrivee ?? "",
      notes: c.notes ?? "",
      total_prestation: Number(c.total_prestation ?? 0),
      frais: Number(c.frais ?? 0),
      gain,
      urssaf: gain * URSSAF_TAUX,
      justificatifs: c.justificatifs?.length ?? 0,
    };
  });

  const prestation = lignes.reduce((s, l) => s + l.total_prestation, 0);
  const frais = lignes.reduce((s, l) => s + l.frais, 0);
  const gain = prestation - frais;

  return {
    lignes,
    totaux: { prestation, frais, gain, urssaf: gain * URSSAF_TAUX },
    periode: { from, to, libelle: libellePeriode(from, to) },
  };
}
