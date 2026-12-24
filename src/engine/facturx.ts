/**
 * Facture électronique Factur-X, profil EN 16931 : les données de la facture en XML (CII), à joindre au PDF.
 * Les PME et microentreprises françaises devront émettre sous une forme structurée au 1er septembre 2027 ; les autres depuis le 1er septembre 2026.
 * Le fichier se transmet par une plateforme agréée : cette transmission ne se fait pas ici.
 */
import type { Day } from '@shared/dates.ts';

export interface Party {
  name: string;
  legal?: string | null;
  /** SIREN ou SIRET en France, numéro national ailleurs. */ registration?: string | null;
  vat?: string | null;
  line1?: string | null;
  line2?: string | null;
  postcode?: string | null;
  city?: string | null;
  country: string;
  email?: string | null;
}
export interface StructuredInvoice {
  number: string;
  /** Avoir : les montants se donnent positifs. */ credit: boolean;
  issued: Day;
  due: Day | null;
  period: { start: Day; end: Day } | null;
  seller: Party;
  buyer: Party;
  order?: string | null;
  iban?: string | null;
  bic?: string | null;
  lines: { label: string; detail?: string | null; quantity: number; unitCents: number; netCents: number }[];
  vatRate: number;
  vatCents: number;
  netCents: number;
  totalCents: number;
  /** Trop-perçu antérieur venu en déduction. */ prepaidCents?: number;
  vatNote?: string | null;
  corrects?: { number: string; issued: Day } | null;
  /** Mentions légales, chacune avec son code : PMT frais de recouvrement, PMD pénalités, AAB escompte, REG identité du vendeur. */ notes: [
    code: string,
    text: string,
  ][];
  terms?: string | null;
}
const esc = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const T = (tag: string, v: string | number | null | undefined, attr = ''): string =>
    v === null || v === undefined || v === '' ? '' : `<ram:${tag}${attr}>${esc(String(v))}</ram:${tag}>`,
  G = (tag: string, ...x: (string | false | null | undefined)[]): string => {
    const body = x.filter(Boolean).join('');
    return body ? `<ram:${tag}>${body}</ram:${tag}>` : '';
  };
const eur = (cents: number): string => (cents / 100).toFixed(2),
  day = (d: Day): string => `<udt:DateTimeString format="102">${d.replace(/-/g, '')}</udt:DateTimeString>`,
  qty = (n: number): string => String(Math.round(n * 1e4) / 1e4);
/** Régime de TVA : taux normal, franchise en base, autoliquidation dans l'Union, ou prestation hors du champ français. */
const regime = (i: StructuredInvoice): { code: string; reason: string | null; vatex: string | null; rate: string | null } =>
  i.vatRate > 0
    ? { code: 'S', reason: null, vatex: null, rate: i.vatRate.toFixed(2) }
    : /293 B/.test(i.vatNote ?? '')
      ? { code: 'E', reason: i.vatNote!, vatex: 'VATEX-FR-FRANCHISE', rate: '0.00' }
      : /autoliquidation/i.test(i.vatNote ?? '')
        ? { code: 'AE', reason: 'Autoliquidation', vatex: 'VATEX-EU-AE', rate: '0.00' }
        : { code: 'O', reason: i.vatNote ?? 'Hors du champ de la TVA', vatex: 'VATEX-EU-O', rate: null };
/** Registre d'où vient l'identifiant, selon la liste ISO 6523 : SIREN en France, Banque-Carrefour en Belgique. Ailleurs, l'identifiant se donne sans registre plutôt qu'avec un faux. */
function identity(p: Party): { id: string; scheme: string } | null {
  const id = (p.registration ?? '').replace(/[\s.]/g, '');
  if (!id) return null;
  if (p.country === 'FR') return { id: id.slice(0, 9), scheme: ' schemeID="0002"' };
  return { id, scheme: p.country === 'BE' && /^\d{10}$/.test(id) ? ' schemeID="0208"' : '' };
}
function party(tag: string, p: Party, regime: string): string {
  const own = identity(p),
    seller = tag === 'SellerTradeParty',
    address = p.country === 'FR' && own ? T('URIID', own.id, ' schemeID="0225"') : p.email ? T('URIID', p.email, ' schemeID="EM"') : '',
    vat = p.vat?.replace(/\s/g, '');
  // Hors du champ de la TVA, aucun numéro ne doit figurer. Exonéré sans numéro de TVA, le vendeur se désigne par son identifiant fiscal.
  const tax =
    regime === 'O'
      ? ''
      : vat
        ? G('SpecifiedTaxRegistration', T('ID', vat, ' schemeID="VA"'))
        : seller && regime === 'E' && own
          ? G('SpecifiedTaxRegistration', T('ID', own.id, ' schemeID="FC"'))
          : '';
  return G(
    tag,
    T('Name', p.name),
    T('Description', seller ? p.legal : null),
    own && G('SpecifiedLegalOrganization', T('ID', own.id, own.scheme)),
    p.email && seller && G('DefinedTradeContact', T('PersonName', p.name), G('EmailURIUniversalCommunication', T('URIID', p.email))),
    G(
      'PostalTradeAddress',
      T('PostcodeCode', p.postcode),
      T('LineOne', p.line1),
      T('LineTwo', p.line2),
      T('CityName', p.city),
      T('CountryID', p.country),
    ),
    address && G('URIUniversalCommunication', address),
    tax,
  );
}

export function facturx(i: StructuredInvoice): string {
  const v = regime(i),
    sign = i.credit ? -1 : 1,
    m = (c: number) => eur(sign * c),
    tax = (extra = '') => G('ApplicableTradeTax', extra, T('TypeCode', 'VAT'), T('CategoryCode', v.code), T('RateApplicablePercent', v.rate));
  const lines = i.lines.map((l, k) => {
    // Un prix ne se donne jamais négatif : c'est la quantité qui porte le signe.
    let q = l.quantity,
      unit = l.unitCents,
      net = sign * l.netCents;
    if (unit < 0) {
      unit = -unit;
      q = -q;
    }
    if (Math.sign(q) !== Math.sign(net) && net) q = -q;
    return G(
      'IncludedSupplyChainTradeLineItem',
      G('AssociatedDocumentLineDocument', T('LineID', k + 1)),
      G('SpecifiedTradeProduct', T('Name', l.label), T('Description', l.detail)),
      G('SpecifiedLineTradeAgreement', G('NetPriceProductTradePrice', T('ChargeAmount', eur(unit)))),
      G('SpecifiedLineTradeDelivery', T('BilledQuantity', qty(q), ' unitCode="C62"')),
      G('SpecifiedLineTradeSettlement', tax(), G('SpecifiedTradeSettlementLineMonetarySummation', T('LineTotalAmount', eur(net)))),
    );
  });
  const total = G(
    'ApplicableTradeTax',
    T('CalculatedAmount', m(i.vatCents)),
    T('TypeCode', 'VAT'),
    T('ExemptionReason', v.reason),
    T('BasisAmount', m(i.netCents)),
    T('CategoryCode', v.code),
    T('ExemptionReasonCode', v.vatex),
    T('RateApplicablePercent', v.rate),
  );
  const settlement = G(
    'ApplicableHeaderTradeSettlement',
    T('PaymentReference', i.number),
    T('InvoiceCurrencyCode', 'EUR'),
    i.iban &&
      !i.credit &&
      G(
        'SpecifiedTradeSettlementPaymentMeans',
        T('TypeCode', '30'),
        G('PayeePartyCreditorFinancialAccount', T('IBANID', i.iban.replace(/\s/g, ''))),
        i.bic && G('PayeeSpecifiedCreditorFinancialInstitution', T('BICID', i.bic.replace(/\s/g, ''))),
      ),
    total,
    i.period &&
      G(
        'BillingSpecifiedPeriod',
        `<ram:StartDateTime>${day(i.period.start)}</ram:StartDateTime>`,
        `<ram:EndDateTime>${day(i.period.end)}</ram:EndDateTime>`,
      ),
    (i.due || i.terms) &&
      G('SpecifiedTradePaymentTerms', T('Description', i.terms), i.due && `<ram:DueDateDateTime>${day(i.due)}</ram:DueDateDateTime>`),
    G(
      'SpecifiedTradeSettlementHeaderMonetarySummation',
      T('LineTotalAmount', m(i.netCents)),
      T('TaxBasisTotalAmount', m(i.netCents)),
      T('TaxTotalAmount', m(i.vatCents), ' currencyID="EUR"'),
      T('GrandTotalAmount', m(i.totalCents)),
      i.prepaidCents ? T('TotalPrepaidAmount', eur(i.prepaidCents)) : '',
      T('DuePayableAmount', m(i.totalCents - (i.prepaidCents ?? 0))),
    ),
    i.corrects &&
      G(
        'InvoiceReferencedDocument',
        T('IssuerAssignedID', i.corrects.number),
        `<ram:FormattedIssueDateTime><qdt:DateTimeString format="102">${i.corrects.issued.replace(/-/g, '')}</qdt:DateTimeString></ram:FormattedIssueDateTime>`,
      ),
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100"><rsm:ExchangedDocumentContext>${G('BusinessProcessSpecifiedDocumentContextParameter', T('ID', 'S1'))}${G('GuidelineSpecifiedDocumentContextParameter', T('ID', 'urn:cen.eu:en16931:2017'))}</rsm:ExchangedDocumentContext><rsm:ExchangedDocument>${T('ID', i.number)}${T('TypeCode', i.credit ? '381' : '380')}<ram:IssueDateTime>${day(i.issued)}</ram:IssueDateTime>${i.notes.map(([code, text]) => G('IncludedNote', T('Content', text), T('SubjectCode', code))).join('')}</rsm:ExchangedDocument><rsm:SupplyChainTradeTransaction>${lines.join('')}${G('ApplicableHeaderTradeAgreement', party('SellerTradeParty', i.seller, v.code), party('BuyerTradeParty', i.buyer, v.code), i.order && G('BuyerOrderReferencedDocument', T('IssuerAssignedID', i.order)))}<ram:ApplicableHeaderTradeDelivery/>${settlement}</rsm:SupplyChainTradeTransaction></rsm:CrossIndustryInvoice>`;
}

/** Profil de couleur sRGB, exigé par un PDF d'archive. */
export const SRGB =
  'AAACTGxjbXMEQAAAbW50clJHQiBYWVogB+oADAAYAAsAEwAeYWNzcEFQUEwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPbWAAEAAAAA0y1sY21zAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAALZGVzYwAAAQgAAAA2Y3BydAAAAUAAAABMd3RwdAAAAYwAAAAUY2hhZAAAAaAAAAAsclhZWgAAAcwAAAAUYlhZWgAAAeAAAAAUZ1hZWgAAAfQAAAAUclRSQwAAAggAAAAgZ1RSQwAAAggAAAAgYlRSQwAAAggAAAAgY2hybQAAAigAAAAkbWx1YwAAAAAAAAABAAAADGVuVVMAAAAaAAAAHABzAFIARwBCACAAYgB1AGkAbAB0AC0AaQBuAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAADAAAAAcAE4AbwAgAGMAbwBwAHkAcgBpAGcAaAB0ACwAIAB1AHMAZQAgAGYAcgBlAGUAbAB5WFlaIAAAAAAAAPbWAAEAAAAA0y1zZjMyAAAAAAABDEIAAAXe///zJQAAB5MAAP2Q///7of///aIAAAPcAADAblhZWiAAAAAAAABvoAAAOPUAAAOQWFlaIAAAAAAAACSfAAAPhAAAtsNYWVogAAAAAAAAYpcAALeHAAAY2XBhcmEAAAAAAAMAAAACZmYAAPKnAAANWQAAE9AAAApbY2hybQAAAAAAAwAAAACj1wAAVHsAAEzNAACZmgAAJmYAAA9c';
/** Métadonnées d'un PDF/A-3 qui porte une facture Factur-X. */
export const facturxXmp = (o: {
  title: string;
  author: string;
  subject?: string;
  at: string;
  creator: string;
}): string => `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"><pdfaid:part>3</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance></rdf:Description>
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title><rdf:Alt><rdf:li xml:lang="x-default">${esc(o.title)}</rdf:li></rdf:Alt></dc:title><dc:creator><rdf:Seq><rdf:li>${esc(o.author)}</rdf:li></rdf:Seq></dc:creator>${o.subject ? `<dc:description><rdf:Alt><rdf:li xml:lang="x-default">${esc(o.subject)}</rdf:li></rdf:Alt></dc:description>` : ''}</rdf:Description>
<rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/"><pdf:Producer>${esc(o.creator)}</pdf:Producer></rdf:Description>
<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/"><xmp:CreatorTool>${esc(o.creator)}</xmp:CreatorTool><xmp:CreateDate>${o.at}</xmp:CreateDate><xmp:ModifyDate>${o.at}</xmp:ModifyDate></rdf:Description>
<rdf:Description rdf:about="" xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/" xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#"><pdfaExtension:schemas><rdf:Bag><rdf:li rdf:parseType="Resource"><pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema><pdfaSchema:namespaceURI>urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#</pdfaSchema:namespaceURI><pdfaSchema:prefix>fx</pdfaSchema:prefix><pdfaSchema:property><rdf:Seq>${[
  ['DocumentFileName', 'name of the embedded XML invoice file'],
  ['DocumentType', 'INVOICE'],
  ['Version', 'The actual version of the Factur-X XML schema'],
  ['ConformanceLevel', 'The conformance level of the embedded Factur-X data'],
]
  .map(
    ([n, d]) =>
      `<rdf:li rdf:parseType="Resource"><pdfaProperty:name>${n}</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>${d}</pdfaProperty:description></rdf:li>`,
  )
  .join('')}</rdf:Seq></pdfaSchema:property></rdf:li></rdf:Bag></pdfaExtension:schemas></rdf:Description>
<rdf:Description rdf:about="" xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#"><fx:DocumentType>INVOICE</fx:DocumentType><fx:DocumentFileName>factur-x.xml</fx:DocumentFileName><fx:Version>1.0</fx:Version><fx:ConformanceLevel>EN 16931</fx:ConformanceLevel></rdf:Description>
</rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
