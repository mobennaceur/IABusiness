/** Écriture de documents Word simples et propres, à la charte : Open Sans, bleu nuit, titres numérotés par style. */
import JSZip from 'jszip';
import { packZip } from './ooxml.ts';

export type Block =
  | { t: 'h1' | 'h2' | 'h3' | 'p' | 'li' | 'title' | 'subtitle' | 'note'; text: string }
  | { t: 'table'; head: string[]; rows: string[][]; widths?: number[] }
  | { t: 'break' };
const esc = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
const runs = (s: string, rpr = '') =>
  s
    .split(/(\*\*[^*]+\*\*)/)
    .filter(Boolean)
    .map((part) => {
      const bold = part.startsWith('**') && part.endsWith('**');
      return `<w:r>${bold || rpr ? `<w:rPr>${bold ? '<w:b/>' : ''}${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${esc(bold ? part.slice(2, -2) : part)}</w:t></w:r>`;
    })
    .join('');
const STYLE: Record<string, string> = {
  h1: 'Titre1',
  h2: 'Titre2',
  h3: 'Titre3',
  p: 'Normal',
  li: 'Puce',
  title: 'Titre',
  subtitle: 'SousTitre',
  note: 'Note',
};
const para = (style: string, text: string, rpr = '') => `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr>${runs(text, rpr)}</w:p>`;

export async function writeDocx(blocks: Block[], meta: { title: string; author: string; footer?: string }): Promise<Uint8Array> {
  const W = 9638;
  const body = blocks
    .map((b) => {
      if (b.t === 'break') return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
      if (b.t !== 'table') return para(STYLE[b.t]!, b.text);
      const total = (b.widths ?? b.head.map(() => 1)).reduce((a, x) => a + x, 0),
        w = (b.widths ?? b.head.map(() => 1)).map((x) => Math.round((x / total) * W));
      const cell = (text: string, i: number, head: boolean) =>
        `<w:tc><w:tcPr><w:tcW w:w="${w[i]}" w:type="dxa"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="0D2A4A"/>' : ''}</w:tcPr>${para('Cellule', text || ' ', head ? '<w:b/><w:color w:val="FFFFFF"/>' : '')}</w:tc>`;
      return `<w:tbl><w:tblPr><w:tblW w:w="${W}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders><w:top w:val="single" w:sz="4" w:color="9FB2C6"/><w:bottom w:val="single" w:sz="4" w:color="9FB2C6"/><w:insideH w:val="single" w:sz="4" w:color="D3DDE8"/></w:tblBorders><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${w.map((x) => `<w:gridCol w:w="${x}"/>`).join('')}</w:tblGrid><w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>${b.head.map((h, i) => cell(h, i, true)).join('')}</w:tr>${b.rows.map((r) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${b.head.map((_, i) => cell(r[i] ?? '', i, false)).join('')}</w:tr>`).join('')}</w:tbl>${para('Normal', '')}`;
    })
    .join('');
  const font = '<w:rFonts w:ascii="Open Sans" w:hAnsi="Open Sans" w:cs="Open Sans" w:eastAsia="Open Sans"/>';
  const st = (id: string, name: string, ppr: string, rpr: string, based = 'Normal') =>
    `<w:style w:type="paragraph" w:styleId="${id}"${id === 'Normal' ? ' w:default="1"' : ''}><w:name w:val="${name}"/>${id === 'Normal' ? '' : `<w:basedOn w:val="${based}"/>`}<w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
  const styles = `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr>${font}<w:color w:val="1B2B3D"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="fr-FR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="283" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>${[
    st('Normal', 'Normal', '', ''),
    st(
      'Titre',
      'Title',
      '<w:spacing w:before="0" w:after="80" w:line="240" w:lineRule="auto"/>',
      '<w:b/><w:color w:val="0D2A4A"/><w:sz w:val="44"/>',
    ),
    st('SousTitre', 'Subtitle', '<w:spacing w:after="360"/>', '<w:color w:val="4F6378"/><w:sz w:val="24"/>'),
    st(
      'Titre1',
      'heading 1',
      '<w:keepNext/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr><w:spacing w:before="400" w:after="140" w:line="240" w:lineRule="auto"/><w:outlineLvl w:val="0"/>',
      '<w:b/><w:color w:val="0D2A4A"/><w:sz w:val="32"/>',
    ),
    st(
      'Titre2',
      'heading 2',
      '<w:keepNext/><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr><w:spacing w:before="280" w:after="100" w:line="240" w:lineRule="auto"/><w:outlineLvl w:val="1"/>',
      '<w:b/><w:color w:val="1A3A5C"/><w:sz w:val="25"/>',
    ),
    st(
      'Titre3',
      'heading 3',
      '<w:keepNext/><w:spacing w:before="200" w:after="80" w:line="240" w:lineRule="auto"/><w:outlineLvl w:val="2"/>',
      '<w:b/><w:color w:val="1A3A5C"/><w:sz w:val="22"/>',
    ),
    st('Puce', 'List Bullet', '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr><w:spacing w:after="60"/>', ''),
    st('Note', 'Note', '<w:spacing w:after="160"/>', '<w:color w:val="4F6378"/><w:sz w:val="19"/>'),
    st('Cellule', 'Cellule', '<w:spacing w:after="0" w:line="252" w:lineRule="auto"/>', '<w:sz w:val="19"/>'),
  ].join('')}</w:styles>`;
  const numbering = `<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="multilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:pStyle w:val="Titre1"/><w:lvlText w:val="%1"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="567" w:hanging="567"/></w:pPr></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:pStyle w:val="Titre2"/><w:lvlText w:val="%1.%2"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="567" w:hanging="567"/></w:pPr></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="426" w:hanging="284"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`;
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n',
    OD = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
    CT = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${CT}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${CT}.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="${CT}.numbering+xml"/><Override PartName="/word/footer1.xml" ContentType="${CT}.footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
  );
  zip.file(
    '_rels/.rels',
    `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${OD}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
  );
  zip.file(
    'docProps/core.xml',
    `${X}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(meta.title)}</dc:title><dc:creator>${esc(meta.author)}</dc:creator></cp:coreProperties>`,
  );
  zip.file(
    'word/_rels/document.xml.rels',
    `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${OD}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${OD}/numbering" Target="numbering.xml"/><Relationship Id="rId3" Type="${OD}/footer" Target="footer1.xml"/></Relationships>`,
  );
  zip.file('word/styles.xml', X + styles);
  zip.file('word/numbering.xml', X + numbering);
  zip.file(
    'word/footer1.xml',
    `${X}<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:tabs><w:tab w:val="right" w:pos="${W}"/></w:tabs></w:pPr>${runs(meta.footer ?? meta.title, '<w:color w:val="4F6378"/><w:sz w:val="17"/>')}<w:r><w:rPr><w:sz w:val="17"/></w:rPr><w:tab/></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`,
  );
  zip.file(
    'word/document.xml',
    `${X}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${OD}"><w:body>${body}<w:sectPr><w:footerReference w:type="default" r:id="rId3"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  );
  return packZip(zip, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
}
