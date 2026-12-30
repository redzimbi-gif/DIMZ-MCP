import { NextResponse } from "next/server";
import { getDonneesComptabilite, suffixeFichier } from "@/lib/comptabilite";
import { construireClasseurComptabilite } from "@/lib/comptabilite-xlsx";
import { URSSAF_TAUX } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const from = searchParams.get("from") || undefined;
    const to = searchParams.get("to") || undefined;

    const donnees = await getDonneesComptabilite(from, to);
    const buffer = await construireClasseurComptabilite(donnees, URSSAF_TAUX);
    const nom = `comptabilite-dimz-${suffixeFichier(from, to)}.xlsx`;

    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${nom}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Erreur export Excel comptabilité", error);
    const message = error instanceof Error ? error.message : "Erreur inconnue";
    return new NextResponse(`Erreur lors de l'export Excel : ${message}`, { status: 500 });
  }
}
