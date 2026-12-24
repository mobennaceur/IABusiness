/** Construit le modèle PowerPoint de référence livré avec Adjugo. Exécution : npx tsx scripts/build-template.ts */
import fs from 'node:fs';
import JSZip from 'jszip';
import { packZip } from '../src/engine/documents/ooxml.ts';

const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n',
  A = 'http://schemas.openxmlformats.org/drawingml/2006/main',
  R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const NS = `xmlns:a="${A}" xmlns:r="${R}" xmlns:p="${P}"`,
  E = (pt: number) => Math.round(pt * 12700),
  zip = new JSZip();
const COLORS = {
  dk1: '1B2B3D',
  lt1: 'FFFFFF',
  dk2: '0D2A4A',
  lt2: 'F4F6FA',
  accent1: '1A3A5C',
  accent2: '2A5286',
  accent3: '81A4BF',
  accent4: '1A7A3A',
  accent5: 'C2620A',
  accent6: 'B91C1C',
  hlink: '2A5286',
  folHlink: '4F6378',
};
const FONT = 'Open Sans';
const xfrm = (b: number[]) => `<a:xfrm><a:off x="${E(b[0]!)}" y="${E(b[1]!)}"/><a:ext cx="${E(b[2]!)}" cy="${E(b[3]!)}"/></a:xfrm>`;
const ph = (
  id: number,
  name: string,
  type: string,
  idx: number | null,
  box: number[] | null,
  prompt: string,
  o: { sz?: number; b?: number; color?: string; anchor?: string; algn?: string } = {},
) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph${type === 'body' ? '' : ` type="${type}"`}${idx !== null ? ` ${type === 'sldNum' || type === 'ftr' ? 'sz="quarter" ' : ''}idx="${idx}"` : ''}/></p:nvPr></p:nvSpPr><p:spPr>${box ? xfrm(box) : ''}</p:spPr><p:txBody><a:bodyPr${o.anchor ? ` anchor="${o.anchor}"` : ''} lIns="0" tIns="0" rIns="0" bIns="0"><a:normAutofit/></a:bodyPr><a:lstStyle>${o.sz || o.color || o.algn ? `<a:lvl1pPr marL="0" indent="0"${o.algn ? ` algn="${o.algn}"` : ''}><a:buNone/><a:defRPr${o.sz ? ` sz="${o.sz}"` : ''}${o.b !== undefined ? ` b="${o.b}"` : ''}>${o.color ? `<a:solidFill><a:schemeClr val="${o.color}"/></a:solidFill>` : ''}</a:defRPr></a:lvl1pPr>` : ''}</a:lstStyle><a:p>${type === 'sldNum' ? '<a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="fr-FR"/><a:t>‹N°›</a:t></a:fld>' : `<a:r><a:rPr lang="fr-FR"/><a:t>${prompt}</a:t></a:r>`}</a:p></p:txBody></p:sp>`;
const tree = (shapes: string) =>
  `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${shapes}</p:spTree>`;
const bg = (c: string) => `<p:bg><p:bgPr><a:solidFill><a:schemeClr val="${c}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>`;
const FOOT = [
  ph(4, 'Pied de page', 'ftr', 11, [48, 506, 600, 18], 'Pied de page', { sz: 1050, color: 'folHlink' }),
  ph(5, 'Numéro', 'sldNum', 12, [852, 506, 60, 18], '', { sz: 1050, color: 'folHlink', algn: 'r' }),
].join('');
const LAYOUTS: { name: string; type?: string; bg?: string; shapes: string; hideMaster?: boolean }[] = [
  {
    name: 'Couverture',
    type: 'title',
    bg: 'tx2',
    shapes:
      ph(2, 'Titre', 'ctrTitle', null, [72, 176, 760, 128], 'Titre de la proposition', { sz: 4000, b: 1, color: 'bg1', anchor: 'b' }) +
      ph(3, 'Sous-titre', 'subTitle', 1, [72, 322, 760, 78], 'Client, référence et date', { sz: 1800, color: 'accent3' }),
  },
  { name: 'Titre seul', type: 'titleOnly', shapes: ph(2, 'Titre', 'title', null, null, 'Titre de la diapositive') + FOOT },
  {
    name: 'Titre et contenu',
    type: 'obj',
    shapes: ph(2, 'Titre', 'title', null, null, 'Titre de la diapositive') + ph(3, 'Contenu', 'body', 1, [48, 104, 864, 384], 'Texte') + FOOT,
  },
  {
    name: 'Intercalaire',
    type: 'secHead',
    bg: 'accent1',
    shapes:
      ph(2, 'Titre', 'title', null, [72, 200, 760, 90], 'Titre de la partie', { sz: 3600, b: 1, color: 'bg1', anchor: 'b' }) +
      ph(3, 'Sous-titre', 'body', 1, [72, 304, 760, 60], 'Objet de la partie', { sz: 1800, color: 'accent3' }),
  },
  {
    name: 'Clôture',
    bg: 'tx2',
    shapes:
      ph(2, 'Titre', 'title', null, [72, 210, 760, 70], 'Merci de votre attention', { sz: 3600, b: 1, color: 'bg1', anchor: 'b' }) +
      ph(3, 'Sous-titre', 'body', 1, [72, 294, 760, 70], 'Contacts', { sz: 1800, color: 'accent3' }),
  },
];
const rel = (id: string, type: string, target: string) => `<Relationship Id="${id}" Type="${R}/${type}" Target="${target}"/>`,
  rels = (x: string) => `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${x}</Relationships>`;
const lvl = (n: number, mar: number, sz: number) =>
  `<a:lvl${n}pPr marL="${E(mar)}" indent="${E(-16)}" algn="l"><a:lnSpc><a:spcPct val="100000"/></a:lnSpc><a:spcBef><a:spcPts val="700"/></a:spcBef><a:buClr><a:schemeClr val="accent2"/></a:buClr><a:buFont typeface="Arial"/><a:buChar char="•"/><a:defRPr sz="${sz}"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl${n}pPr>`;
zip.file(
  'ppt/theme/theme1.xml',
  `${X}<a:theme xmlns:a="${A}" name="Adjugo, modèle de référence"><a:themeElements><a:clrScheme name="Adjugo">${Object.entries(COLORS)
    .map(([k, v]) => `<a:${k}><a:srgbClr val="${v}"/></a:${k}>`)
    .join(
      '',
    )}</a:clrScheme><a:fontScheme name="Open Sans"><a:majorFont><a:latin typeface="${FONT}"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="${FONT}"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst>${[6350, 12700, 19050].map((w) => `<a:ln w="${w}"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>`).join('')}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`,
);
zip.file(
  'ppt/slideMasters/slideMaster1.xml',
  `${X}<p:sldMaster ${NS}><p:cSld>${bg('bg1')}${tree(ph(2, 'Titre', 'title', null, [48, 34, 864, 48], 'Titre', { anchor: 'ctr' }) + ph(3, 'Texte', 'body', 1, [48, 104, 864, 384], 'Texte') + ph(4, 'Pied de page', 'ftr', 3, [48, 506, 600, 18], '', { sz: 1050, color: 'folHlink' }) + ph(5, 'Numéro', 'sldNum', 4, [852, 506, 60, 18], '', { sz: 1050, color: 'folHlink', algn: 'r' }))}</p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst>${LAYOUTS.map((_, i) => `<p:sldLayoutId id="${2147483649 + i}" r:id="rId${i + 1}"/>`).join('')}</p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:lnSpc><a:spcPct val="95000"/></a:lnSpc><a:spcBef><a:spcPct val="0"/></a:spcBef><a:buNone/><a:defRPr sz="2800" b="1"><a:solidFill><a:schemeClr val="tx2"/></a:solidFill><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle>${lvl(1, 16, 1800)}${lvl(2, 34, 1600)}${lvl(3, 52, 1600)}</p:bodyStyle><p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`,
);
zip.file(
  'ppt/slideMasters/_rels/slideMaster1.xml.rels',
  rels(
    LAYOUTS.map((_, i) => rel(`rId${i + 1}`, 'slideLayout', `../slideLayouts/slideLayout${i + 1}.xml`)).join('') +
      rel(`rId${LAYOUTS.length + 1}`, 'theme', '../theme/theme1.xml'),
  ),
);
LAYOUTS.forEach((l, i) => {
  zip.file(
    `ppt/slideLayouts/slideLayout${i + 1}.xml`,
    `${X}<p:sldLayout ${NS}${l.type ? ` type="${l.type}"` : ''} preserve="1"><p:cSld name="${l.name}">${l.bg ? bg(l.bg) : ''}${tree(l.shapes)}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
  );
  zip.file(`ppt/slideLayouts/_rels/slideLayout${i + 1}.xml.rels`, rels(rel('rId1', 'slideMaster', '../slideMasters/slideMaster1.xml')));
});
zip.file(
  'ppt/presentation.xml',
  `${X}<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle><a:defPPr><a:defRPr lang="fr-FR"/></a:defPPr><a:lvl1pPr algn="l"><a:defRPr sz="1800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr></p:defaultTextStyle></p:presentation>`,
);
zip.file(
  'ppt/_rels/presentation.xml.rels',
  rels(
    rel('rId1', 'slideMaster', 'slideMasters/slideMaster1.xml') +
      rel('rId2', 'presProps', 'presProps.xml') +
      rel('rId3', 'viewProps', 'viewProps.xml') +
      rel('rId4', 'theme', 'theme/theme1.xml') +
      rel('rId5', 'tableStyles', 'tableStyles.xml'),
  ),
);
zip.file('ppt/presProps.xml', `${X}<p:presentationPr ${NS}/>`);
zip.file('ppt/viewProps.xml', `${X}<p:viewPr ${NS}/>`);
zip.file('ppt/tableStyles.xml', `${X}<a:tblStyleLst xmlns:a="${A}" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`);
zip.file(
  'docProps/app.xml',
  `${X}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Office PowerPoint</Application></Properties>`,
);
zip.file(
  'docProps/core.xml',
  `${X}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Modèle de référence Adjugo</dc:title><dc:creator>Adjugo</dc:creator></cp:coreProperties>`,
);
zip.file(
  '_rels/.rels',
  rels(
    rel('rId1', 'officeDocument', 'ppt/presentation.xml') +
      `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>` +
      rel('rId3', 'extended-properties', 'docProps/app.xml'),
  ),
);
const ct = 'application/vnd.openxmlformats-officedocument.presentationml',
  ov = (p: string, t: string) => `<Override PartName="${p}" ContentType="${t}"/>`;
zip.file(
  '[Content_Types].xml',
  `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${ov('/ppt/presentation.xml', `${ct}.presentation.main+xml`)}${ov('/ppt/slideMasters/slideMaster1.xml', `${ct}.slideMaster+xml`)}${LAYOUTS.map((_, i) => ov(`/ppt/slideLayouts/slideLayout${i + 1}.xml`, `${ct}.slideLayout+xml`)).join('')}${ov('/ppt/theme/theme1.xml', 'application/vnd.openxmlformats-officedocument.theme+xml')}${ov('/ppt/presProps.xml', `${ct}.presProps+xml`)}${ov('/ppt/viewProps.xml', `${ct}.viewProps+xml`)}${ov('/ppt/tableStyles.xml', `${ct}.tableStyles+xml`)}${ov('/docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml')}${ov('/docProps/app.xml', 'application/vnd.openxmlformats-officedocument.extended-properties+xml')}</Types>`,
);
fs.writeFileSync(
  'public/modeles/adjugo-reference.pptx',
  await packZip(zip, 'application/vnd.openxmlformats-officedocument.presentationml.presentation'),
);
console.log('Modèle écrit : public/modeles/adjugo-reference.pptx');
