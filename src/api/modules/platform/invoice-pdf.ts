/** Facture et avoir : un PDF avec les mentions demandées à un professionnel établi en France, qui porte aussi ses données au format Factur-X. */
import { formatDay } from '@shared/dates.ts';
import { cents, pct } from '@shared/format.ts';
import { facturx, type Party, type StructuredInvoice } from '@engine/facturx.ts';
import { A4, loadFonts, Pdf } from '@engine/pdf.ts';
import type { Core } from '../../kernel/core.ts';

const INK = '#1c1b2b',
  SOFT = '#5f5e70',
  RULE = '#d5ddea',
  BRAND_COLOR = '#f30253',
  LEFT = 48,
  RIGHT = A4.width - 48;
/** Quantité telle qu'elle est facturée : « 1,25 », jamais arrondie à l'affichage. */
const quantity = (n: number): string => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 4 }).format(n);
/** Identifiant de l'entreprise : le SIREN en France, le numéro national ailleurs. */
const registration = (p: any): string =>
  p.country === 'FR' ? `SIREN ${p.registration.replace(/\s/g, '').slice(0, 9)}` : `N° d’entreprise ${p.registration}`;
/** Dessine le document au jour de l'émission. `i.prepaidCents` : trop-perçu antérieur venu en déduction. */
export async function drawInvoice(core: Core, i: any, lines: any[]): Promise<{ name: string; bytes: Uint8Array }> {
  const s = i.seller,
    b = i.buyer,
    credit = i.kind === 'avoir',
    prepaid = Number(i.prepaidCents ?? 0),
    title = `${credit ? 'Avoir' : 'Facture'} ${i.number}`,
    d = new Pdf(await loadFonts(core.asset), { title, author: s.legalName, subject: b.legalName ?? b.name });
  const head = (): number => {
    d.addPage();
    d.text(LEFT, 62, s.legalName, { size: 16, weight: 'bold' });
    d.text(RIGHT, 62, title, { size: 16, weight: 'bold', align: 'right', color: credit ? BRAND_COLOR : INK });
    return 62;
  };
  head();
  const party = (x: number, label: string, rows: (string | null | undefined | false)[]) => {
    d.text(x, 118, label, { size: 8.5, weight: 'medium', color: SOFT });
    rows
      .filter(Boolean)
      .forEach((r, k) => d.text(x, 134 + k * 13.5, r as string, { size: k ? 9.5 : 10.5, weight: k ? 'regular' : 'medium', max: 235 }));
  };
  party(LEFT, 'Émetteur', [
    [s.legalName, !new RegExp(`\\b${s.legalForm || '-'}$`).test(s.legalName) && s.legalForm].filter(Boolean).join(', '),
    s.addressLine1,
    `${s.postalCode} ${s.city}`,
    `${registration(s)}${s.registry ? `, ${s.registry}` : ''}`,
    s.vatNumber && `TVA ${s.vatNumber}`,
    s.capital && `Capital de ${s.capital}`,
    s.email,
  ]);
  party(LEFT + 262, 'Client', [
    b.legalName ?? b.name,
    b.addressLine1,
    b.addressLine2,
    `${b.postalCode} ${b.city}`,
    b.registration && registration(b),
    b.vatNumber && `TVA ${b.vatNumber}`,
    b.purchaseOrder && `Bon de commande ${b.purchaseOrder}`,
  ]);
  // Dates en chiffres : quatre colonnes doivent tenir entières, facture corrigée comprise.
  const facts: [string, string, number][] = [
    ['Date d’émission', formatDay(i.issuedOn, 'num'), 1],
    ...(credit
      ? [['Facture corrigée', `${i.correctsNumber} du ${formatDay(i.correctsOn, 'num')}`, 1.75] as [string, string, number]]
      : [['Échéance', formatDay(i.dueOn, 'num'), 1] as [string, string, number]]),
    ...(i.periodStart
      ? [['Période', `${formatDay(i.periodStart, 'num')} au ${formatDay(i.periodEnd, 'num')}`, 1.75] as [string, string, number]]
      : []),
    ['Nature', 'Prestation de services', 1.35],
  ];
  d.rect(LEFT, 246, RIGHT - LEFT, 44, { fill: '#eef3fb', radius: 4 });
  const unit = (RIGHT - LEFT - 20) / facts.reduce((a, [, , w]) => a + w, 0);
  let at = LEFT + 14;
  for (const [l, v, w] of facts) {
    d.text(at, 263, l, { size: 8.5, color: SOFT });
    d.text(at, 279, v, { size: 9.5, weight: 'medium', max: w * unit - 6 });
    at += w * unit;
  }

  let y = 322;
  const cols = { qty: 356, unit: 446, net: RIGHT },
    header = () => {
      d.text(LEFT, y, 'Désignation', { size: 8.5, weight: 'medium', color: SOFT });
      d.text(cols.qty, y, 'Quantité', { size: 8.5, weight: 'medium', color: SOFT, align: 'right' });
      d.text(cols.unit, y, 'Prix unitaire HT', { size: 8.5, weight: 'medium', color: SOFT, align: 'right' });
      d.text(cols.net, y, 'Montant HT', { size: 8.5, weight: 'medium', color: SOFT, align: 'right' });
      y += 8;
      d.line(LEFT, y, RIGHT, y, '#9fb0c8');
      y += 18;
    };
  header();
  for (const l of lines) {
    if (y > 640) {
      head();
      y = 100;
      header();
    }
    d.text(LEFT, y, l.label, { size: 10, weight: 'medium', max: 250 });
    d.text(cols.qty, y, quantity(Number(l.quantity)), { align: 'right' });
    d.text(cols.unit, y, cents(l.unitCents), { align: 'right' });
    d.text(cols.net, y, cents(l.netCents), { align: 'right', weight: 'medium' });
    if (l.detail)
      for (const r of d.wrap(l.detail, 250, 9)) {
        y += 13;
        d.text(LEFT, y, r, { size: 9, color: SOFT });
      }
    y += 11;
    d.line(LEFT, y, RIGHT, y, RULE, 0.5);
    y += 17;
  }
  y += 4;
  const sum = (l: string, v: string, strong = false) => {
    d.text(cols.unit, y, l, { align: 'right', size: strong ? 11.5 : 10, weight: strong ? 'bold' : 'regular', color: strong ? INK : SOFT });
    d.text(cols.net, y, v, { align: 'right', size: strong ? 11.5 : 10, weight: strong ? 'bold' : 'regular' });
    y += strong ? 20 : 16;
  };
  sum('Total hors taxes', cents(i.netCents));
  sum(`TVA ${pct(i.vatRate / 100, i.vatRate % 1 ? 1 : 0)}`, cents(i.vatCents));
  y += 3;
  sum(credit ? 'Total repris' : prepaid ? 'Total toutes taxes comprises' : 'Total à payer', cents(i.totalCents), !prepaid);
  if (prepaid) {
    sum('Trop-perçu antérieur', cents(-prepaid));
    y += 3;
    sum('Reste à payer', cents(Number(i.totalCents) - prepaid), true);
  }
  if (i.vatNote) {
    d.text(LEFT, y + 6, i.vatNote, { size: 9 });
    y += 18;
  }
  y = Math.max(y + 14, 668);
  if (!credit && s.iban) {
    d.text(LEFT, y, 'Règlement par virement', { size: 9.5, weight: 'medium' });
    d.text(LEFT, y + 14, `IBAN ${s.iban}${s.bic ? `, BIC ${s.bic}` : ''}. Référence à rappeler : ${i.number}.`, { size: 9 });
    y += 34;
  }
  const legal = credit
    ? `Cet avoir annule ${-Number(i.netCents) < 1e9 ? 'tout ou partie de ' : ''}la facture ${i.correctsNumber}. Motif : ${i.reason ?? 'correction'}.`
    : `Paiement à ${s.paymentDays} jours, sans escompte pour paiement anticipé. En cas de retard, des pénalités sont dues au taux de ${s.lateRate ? pct(s.lateRate / 100, 2) : 'la Banque centrale européenne majoré de dix points'}, ainsi qu’une indemnité forfaitaire de 40 € pour frais de recouvrement.`;
  for (const r of d.wrap(legal, RIGHT - LEFT, 8.5)) {
    d.text(LEFT, y, r, { size: 8.5, color: SOFT });
    y += 12;
  }
  for (let p = 0; p < d.count; p++) {
    d.turnTo(p);
    if (core.showcase || i.tenantKind === 'demonstration')
      d.text(LEFT, 92, 'Document de démonstration, sans valeur comptable', { size: 9.5, weight: 'medium', color: BRAND_COLOR });
    d.text(LEFT, 808, `${s.legalName}, ${registration(s)}`, { size: 8, color: SOFT });
    d.text(RIGHT, 808, `Page ${p + 1} sur ${d.count}`, { size: 8, color: SOFT, align: 'right' });
  }
  return { name: `${title}.pdf`, bytes: await d.save({ invoice: facturx(structured(i, lines)) }) };
}
/** Les mêmes chiffres que le PDF, sous la forme lue par un logiciel de comptabilité ou une plateforme agréée. */
export function structured(i: any, lines: any[]): StructuredInvoice {
  const s = i.seller,
    b = i.buyer,
    credit = i.kind === 'avoir',
    side = (p: any): Party => ({
      name: p.legalName ?? p.name,
      registration: p.registration,
      vat: p.vatNumber,
      line1: p.addressLine1,
      line2: p.addressLine2,
      postcode: p.postalCode,
      city: p.city,
      country: p.country ?? 'FR',
      email: p.email,
    });
  return {
    number: i.number,
    credit,
    issued: i.issuedOn,
    due: credit ? null : i.dueOn,
    period: i.periodStart ? { start: i.periodStart, end: i.periodEnd } : null,
    seller: { ...side(s), legal: [s.legalForm, s.capital && `capital de ${s.capital}`, s.registry].filter(Boolean).join(', ') || null },
    buyer: side(b),
    order: b.purchaseOrder,
    iban: s.iban,
    bic: s.bic,
    lines: lines.map((l) => ({
      label: l.label,
      detail: l.detail,
      quantity: Number(l.quantity),
      unitCents: Number(l.unitCents),
      netCents: Number(l.netCents),
    })),
    vatRate: Number(i.vatRate),
    vatCents: Number(i.vatCents),
    netCents: Number(i.netCents),
    totalCents: Number(i.totalCents),
    prepaidCents: Number(i.prepaidCents ?? 0),
    vatNote: i.vatNote,
    corrects: credit && i.correctsNumber ? { number: i.correctsNumber, issued: i.correctsOn } : null,
    terms: credit ? null : `Paiement à ${s.paymentDays} jours`,
    // Les trois mentions françaises sont attendues sur toute facture, avoir compris.
    notes: [
      ...(credit ? [['AAI', `Avoir sur la facture ${i.correctsNumber}. Motif : ${i.reason ?? 'correction'}.`] as [string, string]] : []),
      ['PMT', 'Indemnité forfaitaire de 40 € pour frais de recouvrement en cas de retard.'],
      ['PMD', `Pénalités de retard au taux de ${s.lateRate ? pct(s.lateRate / 100, 2) : 'la Banque centrale européenne majoré de dix points'}.`],
      ['AAB', 'Aucun escompte pour paiement anticipé.'],
    ],
  };
}
