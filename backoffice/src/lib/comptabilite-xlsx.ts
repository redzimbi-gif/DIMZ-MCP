import ExcelJS from "exceljs";
import type { DonneesComptabilite } from "@/lib/comptabilite";

const FORMAT_EUR = '#,##0.00\\ "€"';

/** Classeur Excel de la comptabilité : une ligne par convoyage, puis le total. */
export async function construireClasseurComptabilite(
  donnees: DonneesComptabilite,
  tauxUrssaf: number
): Promise<Buffer> {
  const { lignes, totaux, periode } = donnees;

  const classeur = new ExcelJS.Workbook();
  classeur.creator = "DIMZ - Mon Copilote Auto";
  classeur.created = new Date();
  const feuille = classeur.addWorksheet("Comptabilité");

  feuille.columns = [
    { header: "Date", key: "date", width: 12 },
    { header: "Lieu de départ", key: "depart", width: 24 },
    { header: "Lieu d'arrivée", key: "arrivee", width: 24 },
    { header: "Total prestation", key: "total", width: 16, style: { numFmt: FORMAT_EUR } },
    { header: "Frais", key: "frais", width: 13, style: { numFmt: FORMAT_EUR } },
    { header: "Gain prestation", key: "gain", width: 16, style: { numFmt: FORMAT_EUR } },
    {
      header: `URSSAF (${Math.round(tauxUrssaf * 100)} %)`,
      key: "urssaf",
      width: 15,
      style: { numFmt: FORMAT_EUR },
    },
    { header: "Justificatifs", key: "justificatifs", width: 13 },
    { header: "Notes", key: "notes", width: 40 },
  ];

  const entete = feuille.getRow(1);
  entete.font = { bold: true, color: { argb: "FFFFFFFF" } };
  entete.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2F6FED" } };
  entete.alignment = { vertical: "middle" };
  entete.height = 20;

  for (const ligne of lignes) {
    feuille.addRow({
      // Une vraie date Excel, pas du texte : il faut pouvoir trier et filtrer
      // par mois dans le tableur.
      date: ligne.date ? new Date(ligne.date) : null,
      depart: ligne.lieu_depart,
      arrivee: ligne.lieu_arrivee,
      total: ligne.total_prestation,
      frais: ligne.frais,
      gain: ligne.gain,
      urssaf: ligne.urssaf,
      justificatifs: ligne.justificatifs || "",
      notes: ligne.notes,
    });
  }

  feuille.getColumn("date").numFmt = "dd/mm/yyyy";

  const ligneTotal = feuille.addRow({
    date: null,
    depart: "Total",
    arrivee: "",
    total: totaux.prestation,
    frais: totaux.frais,
    gain: totaux.gain,
    urssaf: totaux.urssaf,
    justificatifs: "",
    notes: `Période : ${periode.libelle}`,
  });
  ligneTotal.font = { bold: true };
  ligneTotal.border = { top: { style: "thin", color: { argb: "FFBFC5D2" } } };

  feuille.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 9 } };
  feuille.views = [{ state: "frozen", ySplit: 1 }];

  const buffer = await classeur.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
