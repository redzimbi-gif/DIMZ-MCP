import { Document, Page, Text, View } from "@react-pdf/renderer";
import { pdfStyles } from "./theme";
import { PdfLogo, PdfFooter } from "./PdfHeader";
import { formatCurrencyExact, formatDate } from "@/lib/format";
import type { DonneesComptabilite } from "@/lib/comptabilite";
import type { EntrepriseInfo } from "@/lib/types";

const BORDURE = "#e6e8ee";
const GRIS = "#565c68";

// Largeurs en pourcentage : la somme fait 100, sinon react-pdf déborde la page.
const COLS = {
  date: "13%",
  trajet: "35%",
  total: "13%",
  frais: "13%",
  gain: "13%",
  urssaf: "13%",
};

function Cellule({
  width,
  children,
  align = "left",
  bold = false,
  couleur,
}: {
  width: string;
  children: React.ReactNode;
  align?: "left" | "right";
  bold?: boolean;
  couleur?: string;
}) {
  return (
    <View style={{ width }}>
      <Text
        style={{
          fontSize: 8.5,
          textAlign: align,
          fontFamily: bold ? "Helvetica-Bold" : "Helvetica",
          color: couleur ?? "#0b0d12",
        }}
      >
        {children}
      </Text>
    </View>
  );
}

export function ComptabiliteReport({
  donnees,
  entreprise,
  tauxUrssaf,
}: {
  donnees: DonneesComptabilite;
  entreprise?: EntrepriseInfo | null;
  tauxUrssaf: number;
}) {
  const { lignes, totaux, periode } = donnees;

  return (
    <Document title={`Comptabilité DIMZ — ${periode.libelle}`}>
      <Page size="A4" orientation="portrait" style={pdfStyles.page}>
        <View style={pdfStyles.header} fixed>
          <PdfLogo />
          <Text style={{ fontSize: 8, color: GRIS }}>
            Édité le {new Date().toLocaleDateString("fr-FR")}
          </Text>
        </View>

        <Text style={pdfStyles.title}>Comptabilité</Text>
        <Text style={pdfStyles.subtitle}>
          Convoyages réalisés en dehors de la plateforme DIMZ · {periode.libelle} ·{" "}
          {lignes.length} ligne{lignes.length > 1 ? "s" : ""}
        </Text>

        {/* Synthèse : les quatre chiffres de la page du back-office. */}
        <View
          style={{
            flexDirection: "row",
            borderTop: `1px solid ${BORDURE}`,
            borderBottom: `1px solid ${BORDURE}`,
            paddingVertical: 10,
            marginBottom: 16,
          }}
        >
          {[
            { label: "Total prestations", valeur: totaux.prestation, couleur: "#0b0d12" },
            { label: "Total frais", valeur: totaux.frais, couleur: GRIS },
            { label: "Total gain prestation", valeur: totaux.gain, couleur: "#2f6fed" },
            {
              label: `Part due à l'URSSAF (${Math.round(tauxUrssaf * 100)} %)`,
              valeur: totaux.urssaf,
              couleur: "#0b0d12",
            },
          ].map((bloc) => (
            <View key={bloc.label} style={{ width: "25%", paddingRight: 8 }}>
              <Text style={{ fontSize: 7.5, color: GRIS, marginBottom: 3 }}>{bloc.label}</Text>
              <Text style={{ fontSize: 12, fontFamily: "Helvetica-Bold", color: bloc.couleur }}>
                {formatCurrencyExact(bloc.valeur)}
              </Text>
            </View>
          ))}
        </View>

        {lignes.length === 0 ? (
          <Text style={{ fontSize: 10, color: GRIS }}>
            Aucun convoyage enregistré sur cette période.
          </Text>
        ) : (
          <View>
            <View
              style={{
                flexDirection: "row",
                borderBottom: `1px solid ${BORDURE}`,
                paddingBottom: 5,
                marginBottom: 2,
              }}
              fixed
            >
              <Cellule width={COLS.date} bold couleur={GRIS}>
                Date
              </Cellule>
              <Cellule width={COLS.trajet} bold couleur={GRIS}>
                Trajet
              </Cellule>
              <Cellule width={COLS.total} align="right" bold couleur={GRIS}>
                Total
              </Cellule>
              <Cellule width={COLS.frais} align="right" bold couleur={GRIS}>
                Frais
              </Cellule>
              <Cellule width={COLS.gain} align="right" bold couleur={GRIS}>
                Gain
              </Cellule>
              <Cellule width={COLS.urssaf} align="right" bold couleur={GRIS}>
                URSSAF
              </Cellule>
            </View>

            {lignes.map((ligne, index) => (
              <View
                key={index}
                style={{
                  flexDirection: "row",
                  paddingVertical: 4,
                  borderBottom: `0.5px solid ${BORDURE}`,
                }}
                wrap={false}
              >
                <Cellule width={COLS.date} couleur={GRIS}>
                  {ligne.date ? formatDate(ligne.date) : "—"}
                </Cellule>
                <Cellule width={COLS.trajet}>
                  {/* La flèche « → » n'existe pas dans Helvetica (WinAnsi) et
                      sort en caractère parasite : on utilise un tiret demi-cadratin. */}
                  {(ligne.lieu_depart || "—") + " – " + (ligne.lieu_arrivee || "—")}
                </Cellule>
                <Cellule width={COLS.total} align="right">
                  {formatCurrencyExact(ligne.total_prestation)}
                </Cellule>
                <Cellule width={COLS.frais} align="right" couleur={GRIS}>
                  {formatCurrencyExact(ligne.frais)}
                </Cellule>
                <Cellule width={COLS.gain} align="right" bold couleur="#2f6fed">
                  {formatCurrencyExact(ligne.gain)}
                </Cellule>
                <Cellule width={COLS.urssaf} align="right" couleur={GRIS}>
                  {formatCurrencyExact(ligne.urssaf)}
                </Cellule>
              </View>
            ))}

            <View
              style={{
                flexDirection: "row",
                paddingTop: 6,
                borderTop: `1px solid ${BORDURE}`,
              }}
              wrap={false}
            >
              <Cellule width={COLS.date} bold>
                Total
              </Cellule>
              <Cellule width={COLS.trajet} couleur={GRIS}>
                {lignes.length} convoyage{lignes.length > 1 ? "s" : ""}
              </Cellule>
              <Cellule width={COLS.total} align="right" bold>
                {formatCurrencyExact(totaux.prestation)}
              </Cellule>
              <Cellule width={COLS.frais} align="right" bold couleur={GRIS}>
                {formatCurrencyExact(totaux.frais)}
              </Cellule>
              <Cellule width={COLS.gain} align="right" bold couleur="#2f6fed">
                {formatCurrencyExact(totaux.gain)}
              </Cellule>
              <Cellule width={COLS.urssaf} align="right" bold couleur={GRIS}>
                {formatCurrencyExact(totaux.urssaf)}
              </Cellule>
            </View>
          </View>
        )}

        <PdfFooter entreprise={entreprise} />
      </Page>
    </Document>
  );
}
