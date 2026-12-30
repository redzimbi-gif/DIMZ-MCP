import { NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { getDonneesComptabilite, suffixeFichier } from "@/lib/comptabilite";
import { getEntrepriseInfo, URSSAF_TAUX } from "@/lib/queries";
import { ComptabiliteReport } from "@/lib/pdf/ComptabiliteReport";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const from = searchParams.get("from") || undefined;
    const to = searchParams.get("to") || undefined;

    const [donnees, entreprise] = await Promise.all([
      getDonneesComptabilite(from, to),
      getEntrepriseInfo(),
    ]);

    const buffer = await renderToBuffer(
      ComptabiliteReport({ donnees, entreprise, tauxUrssaf: URSSAF_TAUX })
    );

    const nom = `comptabilite-dimz-${suffixeFichier(from, to)}.pdf`;

    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${nom}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Erreur export PDF comptabilité", error);
    const message = error instanceof Error ? error.message : "Erreur inconnue";
    return new NextResponse(`Erreur lors de l'export PDF : ${message}`, { status: 500 });
  }
}
