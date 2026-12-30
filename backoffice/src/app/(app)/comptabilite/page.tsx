import Link from "next/link";
import { format, startOfMonth, endOfMonth, subMonths } from "date-fns";
import {
  Plus,
  Pencil,
  Trash2,
  Calculator,
  Paperclip,
  FileSpreadsheet,
  FileText,
} from "lucide-react";
import {
  CONVOYAGES_EXTERNES_PAR_PAGE,
  URSSAF_TAUX,
  listConvoyagesExternesPage,
} from "@/lib/queries";
import {
  Card,
  PageHeader,
  StatCard,
  EmptyState,
  Field,
  inputClass,
  Button,
  LinkButton,
} from "@/components/ui";
import { AutoResetForm } from "@/components/AutoResetForm";
import { CompressedImageInput } from "@/components/CompressedImageInput";
import { formatDate } from "@/lib/format";
import { createConvoyageExterne, deleteConvoyageExterne } from "./actions";

function formatEUR(value: number) {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export default async function ComptabilitePage({
  searchParams,
}: {
  searchParams: { from?: string; to?: string; page?: string };
}) {
  const { from, to } = searchParams;
  const pageDemandee = Number(searchParams.page) || 1;
  const { rows: convoyages, total, page, pages, totaux } = await listConvoyagesExternesPage(
    from,
    to,
    pageDemandee
  );

  const rows = convoyages.map((c) => ({
    ...c,
    gain: c.total_prestation - c.frais,
  }));

  const today = new Date();
  const thisMonth = { from: format(startOfMonth(today), "yyyy-MM-dd"), to: format(endOfMonth(today), "yyyy-MM-dd") };
  const lastMonthDate = subMonths(today, 1);
  const lastMonth = { from: format(startOfMonth(lastMonthDate), "yyyy-MM-dd"), to: format(endOfMonth(lastMonthDate), "yyyy-MM-dd") };
  const isActive = (preset: { from: string; to: string }) => from === preset.from && to === preset.to;

  // Conserve la période filtrée en changeant de page, et dans les exports :
  // l'export porte toujours sur la période affichée, pas sur la seule page.
  function paramsPeriode() {
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    return params;
  }

  function lienPage(n: number) {
    const params = paramsPeriode();
    params.set("page", String(n));
    return `/comptabilite?${params.toString()}`;
  }

  function lienExport(type: "xlsx" | "pdf") {
    const suffixe = paramsPeriode().toString();
    return `/api/comptabilite/export/${type}${suffixe ? `?${suffixe}` : ""}`;
  }

  const boutonExport =
    "inline-flex items-center justify-center gap-1.5 rounded-md px-3.5 py-2 text-sm font-medium transition-colors border border-line hover:bg-surface-sunken text-ink";

  return (
    <div>
      <PageHeader
        title="Comptabilité"
        description="Convoyages réalisés en dehors de la plateforme DIMZ : chiffre d'affaires, frais et part due à l'URSSAF."
        actions={
          <>
            <a href={lienExport("xlsx")} className={boutonExport} download>
              <FileSpreadsheet className="h-4 w-4" strokeWidth={1.8} /> Excel
            </a>
            <a href={lienExport("pdf")} className={boutonExport} download>
              <FileText className="h-4 w-4" strokeWidth={1.8} /> PDF
            </a>
          </>
        }
      />

      <Card className="p-4 mb-6">
        <form className="flex flex-wrap items-end gap-3" method="GET">
          <Field label="Du">
            <input type="date" name="from" defaultValue={from ?? ""} className={inputClass} />
          </Field>
          <Field label="Au">
            <input type="date" name="to" defaultValue={to ?? ""} className={inputClass} />
          </Field>
          <Button type="submit" variant="outline">
            Filtrer
          </Button>
          <div className="flex-1 min-w-[8px]" />
          <div className="flex items-center gap-1.5 flex-wrap">
            <Link
              href="/comptabilite"
              className={`text-xs font-medium rounded-full px-3 py-1.5 ${!from && !to ? "bg-blue-50 text-blue-700" : "text-ink-soft hover:bg-surface-sunken"}`}
            >
              Tout
            </Link>
            <Link
              href={`/comptabilite?from=${thisMonth.from}&to=${thisMonth.to}`}
              className={`text-xs font-medium rounded-full px-3 py-1.5 ${isActive(thisMonth) ? "bg-blue-50 text-blue-700" : "text-ink-soft hover:bg-surface-sunken"}`}
            >
              Ce mois-ci
            </Link>
            <Link
              href={`/comptabilite?from=${lastMonth.from}&to=${lastMonth.to}`}
              className={`text-xs font-medium rounded-full px-3 py-1.5 ${isActive(lastMonth) ? "bg-blue-50 text-blue-700" : "text-ink-soft hover:bg-surface-sunken"}`}
            >
              Mois dernier
            </Link>
          </div>
        </form>
      </Card>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard label="Total prestations" value={formatEUR(totaux.prestation)} />
        <StatCard label="Total frais" value={formatEUR(totaux.frais)} />
        <StatCard label="Total gain prestation" value={formatEUR(totaux.gain)} />
        <StatCard
          label="Part due à l'URSSAF"
          value={formatEUR(totaux.urssaf)}
          icon={<Calculator className="h-4 w-4" strokeWidth={1.8} />}
        />
      </div>

      {/* Le tableau ne passe à côté du formulaire que sur très grand écran :
          en dessous, les sept colonnes se tassent et débordent. */}
      <div className="grid 2xl:grid-cols-[1fr_360px] gap-4">
        <div className="min-w-0">
          <Card>
            {rows.length === 0 ? (
              <EmptyState
                title="Aucun convoyage sur cette période"
                description="Ajoute un convoyage réalisé hors DIMZ depuis le formulaire plus bas, ou change la période."
              />
            ) : (
              <>
                {/* Téléphone et tablette : une fiche par convoyage, pour lire toute la
                    ligne sans faire défiler le tableau horizontalement. */}
                <ul className="divide-y divide-line lg:hidden">
                  {rows.map((c) => (
                    <li key={c.id} className="p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs text-ink-soft">
                            {c.date_convoyage ? formatDate(c.date_convoyage) : "—"}
                          </p>
                          <p className="text-sm text-ink mt-0.5 break-words">
                            {c.lieu_depart || "—"} <span className="text-ink-faint">→</span>{" "}
                            {c.lieu_arrivee || "—"}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center">
                          <Link
                            href={`/comptabilite/${c.id}`}
                            className="inline-flex p-2 rounded-md text-ink-faint hover:text-blue-600 hover:bg-blue-50 transition-colors"
                            aria-label="Modifier"
                          >
                            <Pencil className="h-4 w-4" strokeWidth={1.8} />
                          </Link>
                          <form action={deleteConvoyageExterne.bind(null, c.id)} className="inline">
                            <button
                              type="submit"
                              className="p-2 rounded-md text-ink-faint hover:text-bad hover:bg-bad-bg transition-colors"
                              aria-label="Supprimer"
                            >
                              <Trash2 className="h-4 w-4" strokeWidth={1.8} />
                            </button>
                          </form>
                        </div>
                      </div>

                      <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 mt-3 text-sm">
                        <div className="flex items-baseline justify-between gap-2">
                          <dt className="text-xs text-ink-soft">Total</dt>
                          <dd className="tnum text-ink">{formatEUR(c.total_prestation)}</dd>
                        </div>
                        <div className="flex items-baseline justify-between gap-2">
                          <dt className="text-xs text-ink-soft">Frais</dt>
                          <dd className="tnum text-ink-soft">{formatEUR(c.frais)}</dd>
                        </div>
                        <div className="flex items-baseline justify-between gap-2">
                          <dt className="text-xs text-ink-soft">Gain</dt>
                          <dd className="tnum font-medium text-blue-600">{formatEUR(c.gain)}</dd>
                        </div>
                        <div className="flex items-baseline justify-between gap-2">
                          <dt className="text-xs text-ink-soft">URSSAF</dt>
                          <dd className="tnum text-ink-soft">{formatEUR(c.gain * URSSAF_TAUX)}</dd>
                        </div>
                      </dl>

                      {c.notes ? (
                        <p className="text-xs text-ink-faint mt-2 break-words">{c.notes}</p>
                      ) : null}
                      {c.justificatifs?.length > 0 ? (
                        <span className="inline-flex items-center gap-1 text-xs text-ink-faint mt-2">
                          <Paperclip className="h-3 w-3" /> {c.justificatifs.length} justificatif
                          {c.justificatifs.length > 1 ? "s" : ""}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>

                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full min-w-[760px] text-sm">
                    <thead>
                      <tr className="border-b border-line text-left text-xs font-medium text-ink-soft uppercase tracking-wide">
                        <th className="px-5 py-3 font-medium">Date</th>
                        <th className="px-5 py-3 font-medium">Trajet</th>
                        <th className="px-5 py-3 font-medium text-right">Total</th>
                        <th className="px-5 py-3 font-medium text-right">Frais</th>
                        <th className="px-5 py-3 font-medium text-right">Gain</th>
                        <th className="px-5 py-3 font-medium text-right">URSSAF</th>
                        <th className="px-5 py-3 font-medium"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {rows.map((c) => (
                        <tr key={c.id}>
                          <td className="px-5 py-3.5 text-ink-soft whitespace-nowrap">
                            {c.date_convoyage ? formatDate(c.date_convoyage) : "—"}
                          </td>
                          <td className="px-5 py-3.5 text-ink">
                            {c.lieu_depart || "—"} <span className="text-ink-faint">→</span>{" "}
                            {c.lieu_arrivee || "—"}
                            {c.notes ? (
                              <p className="text-xs text-ink-faint mt-0.5">{c.notes}</p>
                            ) : null}
                            {c.justificatifs?.length > 0 ? (
                              <span className="inline-flex items-center gap-1 text-xs text-ink-faint mt-0.5">
                                <Paperclip className="h-3 w-3" /> {c.justificatifs.length} justificatif{c.justificatifs.length > 1 ? "s" : ""}
                              </span>
                            ) : null}
                          </td>
                          <td className="px-5 py-3.5 text-right tnum text-ink">{formatEUR(c.total_prestation)}</td>
                          <td className="px-5 py-3.5 text-right tnum text-ink-soft">{formatEUR(c.frais)}</td>
                          <td className="px-5 py-3.5 text-right tnum font-medium text-blue-600">{formatEUR(c.gain)}</td>
                          <td className="px-5 py-3.5 text-right tnum text-ink-soft">
                            {formatEUR(c.gain * URSSAF_TAUX)}
                          </td>
                          <td className="px-5 py-3.5 text-right whitespace-nowrap">
                            <Link
                              href={`/comptabilite/${c.id}`}
                              className="inline-flex p-1.5 rounded-md text-ink-faint hover:text-blue-600 hover:bg-blue-50 transition-colors"
                              aria-label="Modifier"
                            >
                              <Pencil className="h-4 w-4" strokeWidth={1.8} />
                            </Link>
                            <form action={deleteConvoyageExterne.bind(null, c.id)} className="inline">
                              <button
                                type="submit"
                                className="p-1.5 rounded-md text-ink-faint hover:text-bad hover:bg-bad-bg transition-colors"
                                aria-label="Supprimer"
                              >
                                <Trash2 className="h-4 w-4" strokeWidth={1.8} />
                              </button>
                            </form>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-line font-medium">
                        <td className="px-5 py-3.5" colSpan={2}>
                          Total de la période
                        </td>
                        <td className="px-5 py-3.5 text-right tnum text-ink">{formatEUR(totaux.prestation)}</td>
                        <td className="px-5 py-3.5 text-right tnum text-ink-soft">{formatEUR(totaux.frais)}</td>
                        <td className="px-5 py-3.5 text-right tnum text-blue-600">{formatEUR(totaux.gain)}</td>
                        <td className="px-5 py-3.5 text-right tnum text-ink-soft">{formatEUR(totaux.urssaf)}</td>
                        <td></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </>
            )}
          </Card>

          {total > CONVOYAGES_EXTERNES_PAR_PAGE ? (
            <div className="flex items-center justify-between gap-3 mt-4">
              {page > 1 ? (
                <LinkButton href={lienPage(page - 1)} variant="outline">
                  ← Précédent
                </LinkButton>
              ) : (
                <span />
              )}
              <p className="text-xs text-ink-soft tnum text-center">
                Page {page} sur {pages} · {total} convoyage{total > 1 ? "s" : ""}
              </p>
              {page < pages ? (
                <LinkButton href={lienPage(page + 1)} variant="outline">
                  Suivant →
                </LinkButton>
              ) : (
                <span />
              )}
            </div>
          ) : null}
        </div>

        <Card className="p-5 h-fit">
          <h2 className="text-sm font-semibold text-ink mb-4">Ajouter un convoyage</h2>
          <AutoResetForm action={createConvoyageExterne} className="space-y-3" encType="multipart/form-data">
            <Field label="Date">
              <input name="date_convoyage" type="date" className={inputClass} />
            </Field>
            <Field label="Lieu de départ">
              <input name="lieu_depart" className={inputClass} />
            </Field>
            <Field label="Lieu d'arrivée">
              <input name="lieu_arrivee" className={inputClass} />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Total prestation (€)">
                <input name="total_prestation" type="number" step="0.01" min="0" defaultValue="0" className={inputClass} />
              </Field>
              <Field label="Frais (€)">
                <input name="frais" type="number" step="0.01" min="0" defaultValue="0" className={inputClass} />
              </Field>
            </div>
            <Field label="Notes (optionnel)">
              <textarea name="notes" rows={2} className={inputClass} />
            </Field>
            <Field label="Justificatifs (photos, factures)">
              <CompressedImageInput name="justificatifs" accept="image/*,application/pdf" multiple className={inputClass} />
            </Field>
            <Button type="submit" className="w-full">
              <Plus className="h-4 w-4" /> Ajouter
            </Button>
          </AutoResetForm>
        </Card>
      </div>
    </div>
  );
}
