/** Lecture et écriture de classeurs XLSX, limitées à ce dont Adjugo a besoin : valeurs, formules, styles, largeurs, volets figés. */
import JSZip from 'jszip';
import { all, attr, kid, openZip, packZip, readRels, readText, readXml, scan } from './documents/ooxml.ts';

export type CellValue = string | number | boolean | null;
export interface SheetData {
  name: string;
  rows: CellValue[][];
}

/** Un classeur peut désigner la cellule XFD1048576 en vingt octets : lignes, colonnes et cellules se vérifient avant d'allouer quoi que ce soit. */
const MAX_ROWS = 100_000,
  MAX_COLUMNS = 16_384,
  MAX_CELLS = 2_000_000;
const colIndex = (ref: string): number => {
  let n = 0;
  for (const c of ref.replace(/\d+$/, '').toUpperCase()) {
    n = n * 26 + c.charCodeAt(0) - 64;
    if (!(n > 0 && n <= MAX_COLUMNS)) throw new Error('Classeur refusé : une cellule porte une colonne qui n’existe pas.');
  }
  return n - 1;
};
export const colName = (i: number): string => {
  let s = '';
  for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
};

/** Textes partagés du classeur, sans les indications de prononciation. */
function sharedStrings(xml: string | null): string[] {
  const out: string[] = [];
  let now = '',
    inText = false,
    aside = 0;
  if (xml)
    scan(xml, {
      open(n) {
        if (n === 'si') now = '';
        else if (n === 'rPh') aside++;
        else if (n === 't') inText = !aside;
      },
      close(n) {
        if (n === 'si') out.push(now);
        else if (n === 'rPh') aside--;
        else if (n === 't') inText = false;
      },
      text(s) {
        if (inText) now += s;
      },
    });
  return out;
}
/** `asRead` rend les dates et les pourcentages tels que le lecteur du classeur les voit (« 12/03/2027 », « 55 % ») : c'est la forme utile à l'analyse d'un dossier. Sans lui, un pourcentage reste un nombre. */
export async function readWorkbook(bytes: Uint8Array, asRead = false): Promise<SheetData[]> {
  const zip = await openZip(bytes),
    wb = await readXml(zip, 'xl/workbook.xml');
  if (!wb) throw new Error('Ce fichier n’est pas un classeur Excel (.xlsx).');
  const rels = await readRels(zip, 'xl/workbook.xml');
  const strings = sharedStrings(await readText(zip, 'xl/sharedStrings.xml'));
  const styles = await readXml(zip, 'xl/styles.xml');
  const custom = new Map(all(styles, 'numFmt').map((f) => [attr(f, 'numFmtId')!, attr(f, 'formatCode') ?? '']));
  const formats = all(kid(styles?.documentElement, 'cellXfs'), 'xf').map((x): 'date' | 'percent' | null => {
    const id = attr(x, 'numFmtId') ?? '0',
      code = custom.get(id)?.replace(/"[^"]*"|\[[^\]]*\]/g, '') ?? '';
    return (+id >= 14 && +id <= 22) || /[dy]/i.test(code) ? 'date' : id === '9' || id === '10' || code.includes('%') ? 'percent' : null;
  });
  const dated = (serial: number): string | number => {
    const at = new Date(Math.round((serial - 25569) * 1440) * 60_000);
    if (Number.isNaN(at.getTime())) return serial;
    const iso = at.toISOString();
    return asRead
      ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}${serial % 1 ? ` à ${iso.slice(11, 13)}h${iso.slice(14, 16)}` : ''}`
      : iso.slice(0, 10);
  };
  const out: SheetData[] = [];
  let cells = 0;
  /** Une cellule fusionnée de haut en bas vaut pour chaque ligne qu'elle couvre : sans cela, « Domaine » ne se lirait que sur la première. */
  const spread = (rows: CellValue[][], merges: string[]) => {
    for (const m of merges) {
      const [from, to] = m.split(':'),
        a = from && Number(from.match(/\d+$/)?.[0]) - 1,
        b = to && Number(to.match(/\d+$/)?.[0]) - 1;
      if (typeof a !== 'number' || typeof b !== 'number' || !(b > a) || b - a > 2000 || a < 0) continue;
      const c = colIndex(from!),
        v = rows[a]?.[c];
      if (v === null || v === undefined || v === '') continue;
      for (let r = a + 1; r <= b && r < rows.length; r++) {
        const row = rows[r];
        if (!row?.length) continue;
        while (row.length <= c) row.push(null);
        row[c] ??= v;
      }
    }
  };
  for (const s of all(wb, 'sheet')) {
    if (attr(s, 'state') === 'hidden' || attr(s, 'state') === 'veryHidden') continue;
    const rel = rels.get(attr(s, 'r:id') ?? ''),
      xml = rel && !rel.external ? await readText(zip, rel.target) : null;
    if (!xml) continue;
    const rows: CellValue[][] = [],
      merges: string[] = [];
    let row: CellValue[] | null = null,
      at = 0,
      cell: { i: number; type: string | null; style: number; raw: string; inline: string } | null = null,
      take: 'raw' | 'inline' | null = null,
      aside = 0;
    scan(xml, {
      open(n, get) {
        if (n === 'row') {
          at = get('r') === null ? rows.length : +get('r')! - 1;
          row = [];
          if (!Number.isInteger(at) || at < 0 || at >= MAX_ROWS)
            throw new Error(`Classeur refusé : une feuille dépasse ${MAX_ROWS.toLocaleString('fr-FR')} lignes.`);
        } else if (n === 'c' && row)
          cell = { i: get('r') ? colIndex(get('r')!) : row.length, type: get('t'), style: +(get('s') ?? 0), raw: '', inline: '' };
        else if (n === 'v' && cell) take = 'raw';
        else if (n === 'rPh') aside++;
        else if (n === 'mergeCell' && asRead && merges.length < 20_000) merges.push(get('ref') ?? '');
        else if (n === 't' && cell && !aside) take = 'inline';
      },
      close(n) {
        if (n === 'v' || n === 't') take = null;
        else if (n === 'rPh') aside--;
        else if (n === 'c' && cell && row) {
          const { i, type, style, raw, inline } = cell;
          let v: CellValue = null;
          if (type === 's') v = strings[+raw] ?? '';
          else if (type === 'inlineStr') v = inline;
          else if (type === 'str') v = raw;
          else if (type === 'b') v = raw === '1';
          else if (type === 'e') v = null;
          else if (raw !== '') {
            const f = formats[style];
            v = f === 'date' ? dated(+raw) : f === 'percent' && asRead ? `${String(Math.round(+raw * 1e4) / 100).replace('.', ',')} %` : +raw;
          }
          // Une cellule vide mais mise en forme ne prend pas de place : certains classeurs en portent jusqu'à la dernière colonne.
          if (v !== null) {
            cells += Math.max(1, i - row.length + 1);
            if (cells > MAX_CELLS) throw new Error('Classeur refusé : trop de cellules pour être lu en une fois. Scindez-le.');
            while (row.length < i) row.push(null);
            row[i] = v;
          }
          cell = null;
        } else if (n === 'row' && row) {
          while (rows.length < at) rows.push([]);
          rows[at] = row;
          row = null;
        }
      },
      text(t) {
        if (take && cell) cell[take] += t;
      },
    });
    spread(rows, merges);
    out.push({ name: attr(s, 'name') ?? `Feuille ${out.length + 1}`, rows });
  }
  return out;
}

export interface Style {
  bold?: boolean;
  italic?: boolean;
  size?: number;
  color?: string;
  fill?: string;
  align?: 'left' | 'center' | 'right';
  valign?: 'top' | 'center';
  wrap?: boolean;
  format?: string;
  border?: 'bas' | 'haut' | 'tout';
  borderColor?: string;
  indent?: number;
}
export interface Cell {
  v?: CellValue;
  f?: string;
  s?: Style;
}
export interface Sheet {
  name: string;
  widths: number[];
  rows: (Cell | CellValue)[][];
  freeze?: number;
  heights?: Record<number, number>;
  merges?: string[];
  landscape?: boolean;
  filter?: string;
  tab?: string;
}

const esc = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
/** Un texte importé qui commence par = + - @ reste du texte : il est écrit en chaîne, jamais en formule. */
const isCell = (c: Cell | CellValue): c is Cell => typeof c === 'object' && c !== null;

export async function writeWorkbook(sheets: Sheet[], meta: { title: string; author: string; font?: string }): Promise<Uint8Array> {
  const font = meta.font ?? 'Open Sans';
  const fonts = [`<font><sz val="10"/><color rgb="FF0D2A4A"/><name val="${font}"/></font>`],
    fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  const borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'],
    formats: string[] = [],
    xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  const known = new Map<string, number>();
  const index = (list: string[], xml: string) => {
    const i = list.indexOf(xml);
    return i >= 0 ? i : list.push(xml) - 1;
  };
  const styleId = (s?: Style): number => {
    if (!s) return 0;
    const key = JSON.stringify(s),
      hit = known.get(key);
    if (hit !== undefined) return hit;
    const f = index(
      fonts,
      `<font>${s.bold ? '<b/>' : ''}${s.italic ? '<i/>' : ''}<sz val="${s.size ?? 10}"/><color rgb="FF${s.color ?? '0D2A4A'}"/><name val="${font}"/></font>`,
    );
    const l = s.fill
      ? index(fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${s.fill}"/><bgColor indexed="64"/></patternFill></fill>`)
      : 0;
    const line = (side: string, on: boolean) => (on ? `<${side} style="thin"><color rgb="FF${s.borderColor ?? 'D3DDE8'}"/></${side}>` : `<${side}/>`);
    const b = s.border
      ? index(
          borders,
          `<border>${line('left', s.border === 'tout')}${line('right', s.border === 'tout')}${line('top', s.border !== 'bas')}${line('bottom', s.border !== 'haut')}<diagonal/></border>`,
        )
      : 0;
    const n = s.format ? 164 + index(formats, s.format) : 0;
    const align =
      s.align || s.wrap || s.valign || s.indent
        ? `<alignment${s.align ? ` horizontal="${s.align}"` : ''} vertical="${s.valign ?? 'top'}"${s.wrap ? ' wrapText="1"' : ''}${s.indent ? ` indent="${s.indent}"` : ''}/>`
        : '';
    const id =
      xfs.push(
        `<xf numFmtId="${n}" fontId="${f}" fillId="${l}" borderId="${b}" xfId="0" applyFont="1"${l ? ' applyFill="1"' : ''}${b ? ' applyBorder="1"' : ''}${n ? ' applyNumberFormat="1"' : ''}${align ? ' applyAlignment="1"' : ''}>${align}</xf>`,
      ) - 1;
    known.set(key, id);
    return id;
  };
  const zip = new JSZip();
  sheets.forEach((sh, i) => {
    const body = sh.rows
      .map((row, r) => {
        const cells = row
          .map((c, j) => {
            const cell: Cell = isCell(c) ? c : { v: c },
              v = cell.v ?? null,
              s = styleId(cell.s),
              ref = `${colName(j)}${r + 1}`,
              at = `r="${ref}"${s ? ` s="${s}"` : ''}`;
            if (cell.f)
              return `<c ${at}${typeof v === 'string' ? ' t="str"' : ''}><f>${esc(cell.f)}</f>${v === null ? '' : `<v>${esc(String(v))}</v>`}</c>`;
            if (v === null || v === '') return s ? `<c ${at}/>` : '';
            if (typeof v === 'number') return `<c ${at}><v>${v}</v></c>`;
            if (typeof v === 'boolean') return `<c ${at} t="b"><v>${v ? 1 : 0}</v></c>`;
            return `<c ${at} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
          })
          .join('');
        const h = sh.heights?.[r];
        return `<row r="${r + 1}"${h ? ` ht="${h}" customHeight="1"` : ''}>${cells}</row>`;
      })
      .join('');
    const pane = sh.freeze ? `<pane ySplit="${sh.freeze}" topLeftCell="A${sh.freeze + 1}" activePane="bottomLeft" state="frozen"/>` : '';
    zip.file(
      `xl/worksheets/sheet${i + 1}.xml`,
      `${XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr>${sh.tab ? `<tabColor rgb="FF${sh.tab}"/>` : ''}<pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0" workbookViewId="0"${i === 0 ? ' tabSelected="1"' : ''}>${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${sh.widths.map((w, j) => `<col min="${j + 1}" max="${j + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${body}</sheetData>${sh.filter ? `<autoFilter ref="${sh.filter}"/>` : ''}${sh.merges?.length ? `<mergeCells count="${sh.merges.length}">${sh.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${sh.landscape === false ? 'portrait' : 'landscape'}" fitToWidth="1" fitToHeight="0"/></worksheet>`,
    );
  });
  const names = sheets.map((s) => s.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
  zip.file(
    '[Content_Types].xml',
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
  );
  zip.file(
    '_rels/.rels',
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
  );
  zip.file(
    'docProps/core.xml',
    `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(meta.title)}</dc:title><dc:creator>${esc(meta.author)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`,
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  );
  zip.file(
    'xl/workbook.xml',
    `${XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${sheets.some((s) => s.filter) ? `<definedNames>${sheets.map((s, i) => (s.filter ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${esc(names[i]!.replace(/'/g, "''"))}'!${s.filter.replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')}</definedName>` : '')).join('')}</definedNames>` : ''}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
  );
  zip.file(
    'xl/styles.xml',
    `${XML}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${formats.length ? `<numFmts count="${formats.length}">${formats.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>`).join('')}</numFmts>` : ''}<fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="${borders.length}">${borders.join('')}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
  );
  return packZip(zip, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
