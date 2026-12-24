/** Écriture du fichier PowerPoint dans un modèle existant : on garde son thème, ses masques et ses dispositions, on remplace ses diapositives. */
import { attr, openZip, packZip, readText, readXml, all, relsPath } from '../documents/ooxml.ts';
import { XMLSerializer } from '@xmldom/xmldom';
import { fontScale, textWidth, wrap } from './metrics.ts';
import type { Color, Element, Palette, Para, Scene } from './model.ts';
import type { LayoutInfo, TemplateAnalysis, Zone } from './template.ts';

const esc = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
/** La scène est calculée sur 960 points de large, puis mise à l'échelle du modèle. */
const pen = { k: 1, palette: {} as Palette };
const E = (pt: number) => Math.round(pt * 12700 * pen.k),
  Z = (size: number) => Math.round(size * pen.k * 2) * 50;
const mods = (tint: number) => (tint ? `<a:lumMod val="${Math.round((1 - tint) * 100000)}"/><a:lumOff val="${Math.round(tint * 100000)}"/>` : '');
const color = (c: Color) => {
    const r = pen.palette[c.c],
      tint = 1 - (1 - (r.tint ?? 0)) * (1 - (c.tint ?? 0));
    return r.scheme ? `<a:schemeClr val="${r.scheme}">${mods(tint)}</a:schemeClr>` : `<a:srgbClr val="${r.hex}">${mods(tint)}</a:srgbClr>`;
  },
  solid = (c: Color) => `<a:solidFill>${color(c)}</a:solidFill>`;
const xf = (b: { x: number; y: number; w: number; h: number }, tag = 'a:xfrm') =>
  `<${tag}><a:off x="${E(b.x)}" y="${E(b.y)}"/><a:ext cx="${E(Math.max(b.w, 0.1))}" cy="${E(Math.max(b.h, 0.1))}"/></${tag}>`;
const paraXml = (q: Para) => {
  const hang = q.bullet ? E(q.size * 1.1) : 0;
  return `<a:p><a:pPr algn="${q.align ?? 'l'}" marL="${hang}" indent="${-hang}"><a:lnSpc><a:spcPts val="${Math.round(q.size * (q.line ?? 1.22) * pen.k * 100)}"/></a:lnSpc><a:spcBef><a:spcPts val="${Math.round((q.before ?? 0) * pen.k * 100)}"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft>${q.bullet ? `<a:buClr>${color({ c: 'accent' })}</a:buClr><a:buFont typeface="Arial"/><a:buChar char="•"/>` : '<a:buNone/>'}</a:pPr>${q.runs.map((r) => `<a:r><a:rPr lang="fr-FR" sz="${Z(r.size ?? q.size)}" b="${r.bold ? 1 : 0}" dirty="0">${solid(r.color ?? { c: 'ink' })}<a:latin typeface="+mn-lt"/></a:rPr><a:t>${esc(r.text)}</a:t></a:r>`).join('')}</a:p>`;
};
const bodyPr = (pad: number, anchor: string) =>
  `<a:bodyPr wrap="square" lIns="${E(pad)}" tIns="${E(pad)}" rIns="${E(pad)}" bIns="${E(pad)}" anchor="${anchor}" rtlCol="0"><a:noAutofit/></a:bodyPr><a:lstStyle/>`;

function elementXml(e: Element, id: number, image: (key: string) => string | null): string {
  const nv = (kind: string, extra = '') =>
    `<p:nv${kind}Pr><p:cNvPr id="${id}" name="${esc(e.name)}"/><p:cNv${kind}Pr${extra}/><p:nvPr/></p:nv${kind}Pr>`;
  if (e.t === 'text')
    return `<p:sp>${nv('Sp', ' txBox="1"')}<p:spPr>${xf(e)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody>${bodyPr(0, e.anchor)}${e.paras.map(paraXml).join('')}</p:txBody></p:sp>`;
  if (e.t === 'shape') {
    const adj =
      e.shape === 'roundRect'
        ? `<a:avLst><a:gd name="adj" fmla="val ${Math.min(50000, Math.round((5 / Math.max(1, Math.min(e.w, e.h))) * 100000))}"/></a:avLst>`
        : '<a:avLst/>';
    return `<p:sp>${nv('Sp')}<p:spPr>${xf(e)}<a:prstGeom prst="${e.shape}">${adj}</a:prstGeom>${e.fill ? solid(e.fill) : '<a:noFill/>'}<a:ln${e.stroke ? ` w="${E(e.sw ?? 1)}"` : ''}>${e.stroke ? solid(e.stroke) : '<a:noFill/>'}</a:ln></p:spPr><p:txBody>${bodyPr(e.pad ?? 0, e.anchor ?? 'ctr')}${e.paras?.length ? e.paras.map(paraXml).join('') : '<a:p><a:endParaRPr lang="fr-FR"/></a:p>'}</p:txBody></p:sp>`;
  }
  if (e.t === 'line') {
    const xs = e.points.map((q) => q[0]),
      ys = e.points.map((q) => q[1]),
      x = Math.min(...xs),
      y = Math.min(...ys),
      w = Math.max(...xs) - x,
      h = Math.max(...ys) - y,
      ln = `<a:ln w="${E(e.sw)}" cap="flat">${solid(e.color)}<a:round/>${e.arrow ? '<a:tailEnd type="triangle" w="med" len="med"/>' : ''}</a:ln>`;
    if (e.points.length === 2) {
      const [a, b] = e.points as [[number, number], [number, number]],
        flip = `${b[0] < a[0] ? ' flipH="1"' : ''}${b[1] < a[1] ? ' flipV="1"' : ''}`;
      return `<p:cxnSp>${nv('CxnSp')}<p:spPr><a:xfrm${flip}><a:off x="${E(x)}" y="${E(y)}"/><a:ext cx="${E(w)}" cy="${E(h)}"/></a:xfrm><a:prstGeom prst="line"><a:avLst/></a:prstGeom>${ln}</p:spPr></p:cxnSp>`;
    }
    const pt = (q: [number, number]) => `<a:pt x="${E(q[0] - x)}" y="${E(q[1] - y)}"/>`;
    return `<p:sp>${nv('Sp')}<p:spPr><a:xfrm><a:off x="${E(x)}" y="${E(y)}"/><a:ext cx="${Math.max(1, E(w))}" cy="${Math.max(1, E(h))}"/></a:xfrm><a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="${Math.max(1, E(w))}" h="${Math.max(1, E(h))}" fill="none"><a:moveTo>${pt(e.points[0]!)}</a:moveTo>${e.points
      .slice(1)
      .map((q) => `<a:lnTo>${pt(q)}</a:lnTo>`)
      .join(
        '',
      )}</a:path></a:pathLst></a:custGeom><a:noFill/>${ln}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="fr-FR"/></a:p></p:txBody></p:sp>`;
  }
  if (e.t === 'table') {
    const edge = (side: string, on: boolean) =>
      `<a:${side} w="${on ? Math.round(9525 * pen.k) : 0}">${on ? solid({ c: 'soft', tint: 0.35 }) : '<a:noFill/>'}</a:${side}>`;
    return `<p:graphicFrame>${`<p:nvGraphicFramePr><p:cNvPr id="${id}" name="${esc(e.name)}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>`}${xf(e, 'p:xfrm')}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="1"/><a:tblGrid>${e.cols.map((w) => `<a:gridCol w="${E(w)}"/>`).join('')}</a:tblGrid>${e.rows.map((r) => `<a:tr h="${E(r.h)}">${r.cells.map((c) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${c.paras.map(paraXml).join('')}</a:txBody><a:tcPr marL="${E(8)}" marR="${E(8)}" marT="${E(6)}" marB="${E(6)}" anchor="ctr">${edge('lnL', false)}${edge('lnR', false)}${edge('lnT', false)}${edge('lnB', true)}${c.fill ? solid(c.fill) : '<a:noFill/>'}</a:tcPr></a:tc>`).join('')}</a:tr>`).join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
  }
  const rid = image(e.key);
  return rid
    ? `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${esc(e.name)}" descr="${esc(e.name)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xf(e)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`
    : '';
}

/** Taille de titre qui tient dans la zone du modèle, sans descendre sous 24 points. */
export function titleSize(text: string, zone: Zone, size: number, bold: boolean, font: string, k = 1): number {
  const floor = 24 * k,
    scale = fontScale(font),
    fits = (z: number) =>
      wrap(text, zone.w - 14, z, bold, scale).length * z * 1.2 <= Math.max(zone.h, z * 1.3) &&
      Math.max(...text.split(/\s+/).map((w) => textWidth(w, z, bold, scale))) < zone.w - 14;
  for (let z = size; z > floor; z -= 1) if (fits(z)) return z;
  return Math.min(size, floor);
}

export interface DeckImage {
  bytes: Uint8Array;
  ext: 'png' | 'jpeg' | 'svg';
  width: number;
  height: number;
}
export async function writeDeck(o: {
  template: Uint8Array;
  analysis: TemplateAnalysis;
  scenes: Scene[];
  images: Record<string, DeckImage>;
  meta: { title: string; author: string; footer: string };
}): Promise<Uint8Array> {
  pen.k = o.analysis.width / 960;
  pen.palette = o.analysis.palette;
  const zip = await openZip(o.template),
    pres = (await readXml(zip, 'ppt/presentation.xml'))!,
    presRels = (await readXml(zip, 'ppt/_rels/presentation.xml.rels'))!,
    types = (await readXml(zip, '[Content_Types].xml'))!;
  const drop = (n: { parentNode: any } | undefined | null) => n?.parentNode?.removeChild(n as any);
  // Retrait des diapositives d'origine, de leurs commentaires et de leurs notes.
  for (const path of Object.keys(zip.files))
    if (/^ppt\/(slides|notesSlides|comments|threadedComments|tags|charts|embeddings|diagrams)\//.test(path)) zip.remove(path);
  for (const n of all(types, 'Override'))
    if (/^\/ppt\/(slides|notesSlides|comments|threadedComments|tags|charts|embeddings|diagrams)\//.test(attr(n, 'PartName') ?? '')) drop(n);
  const gone = new Set<string>();
  for (const r of all(presRels, 'Relationship'))
    if (/\/(slide|comments|tags|commentAuthors)$/.test(attr(r, 'Type') ?? '')) {
      gone.add(attr(r, 'Id')!);
      drop(r);
    }
  for (const n of [
    ...all(pres, 'p:sldIdLst'),
    ...all(pres, 'p:custShowLst'),
    ...all(pres, 'p:custDataLst'),
    ...all(pres, 'p14:sectionLst').map((x) => x.parentNode as any),
  ])
    drop(n);
  for (const n of all(presRels, 'Relationship')) if (gone.has(attr(n, 'Id')!)) drop(n);
  // Les dispositions du modèle peuvent citer des étiquettes supprimées ci-dessus : leurs liens sont retirés aussi.
  for (const path of Object.keys(zip.files))
    if (/^ppt\/(slideLayouts|slideMasters)\/_rels\/.+\.rels$/.test(path)) {
      const xml = (await readText(zip, path))!,
        clean = xml.replace(/<Relationship [^>]*Type="[^"]*\/tags"[^>]*\/>/g, '');
      if (clean !== xml) {
        zip.file(path, clean);
        const part = path.replace('_rels/', '').replace('.rels', ''),
          body = (await readText(zip, part))!;
        zip.file(part, body.replace(/<p:custDataLst>.*?<\/p:custDataLst>/gs, ''));
      }
    }
  const defaults = new Set(all(types, 'Default').map((d) => attr(d, 'Extension')?.toLowerCase())),
    root = types.documentElement!;
  const media: Record<string, string> = {};
  for (const [key, img] of Object.entries(o.images)) {
    const ext = img.ext === 'jpeg' ? 'jpeg' : img.ext;
    media[key] = `ppt/media/adjugo-${key}.${ext}`;
    zip.file(media[key]!, img.bytes);
    if (!defaults.has(ext)) {
      const d = types.createElement('Default');
      d.setAttribute('Extension', ext);
      d.setAttribute('ContentType', ext === 'svg' ? 'image/svg+xml' : `image/${ext}`);
      root.insertBefore(d, root.firstChild);
      defaults.add(ext);
    }
  }
  const NS =
      'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"',
    RT = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
    X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const ids: string[] = [],
    layoutOf = (s: Scene): LayoutInfo => o.analysis.layouts.find((l) => l.path === o.analysis.roles[s.role]) ?? o.analysis.layouts[0]!;
  o.scenes.forEach((s, i) => {
    const n = i + 1,
      layout = layoutOf(s),
      used: string[] = [],
      image = (key: string) => {
        if (!media[key]) return null;
        if (!used.includes(key)) used.push(key);
        return `rId${used.indexOf(key) + 2}`;
      };
    let id = 1;
    const zoneOf = (...t: string[]) => layout.zones.find((z) => t.includes(z.type)),
      phXml = (z: Zone, name: string, runs: string) =>
        `<p:sp><p:nvSpPr><p:cNvPr id="${++id}" name="${esc(name)}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph${z.type === 'body' ? '' : ` type="${z.type}"`}${z.idx ? ` idx="${z.idx}"` : ''}/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${runs}</p:txBody></p:sp>`;
    const title = zoneOf('title', 'ctrTitle'),
      style = layout.title,
      sub = zoneOf('subTitle') ?? (s.role === 'contenu' ? undefined : zoneOf('body')),
      parts: string[] = [];
    if (title) {
      const z = titleSize(s.title, title, style?.size ?? 28 * pen.k, style?.bold ?? true, style?.font ?? 'Open Sans', pen.k);
      parts.push(
        phXml(
          title,
          'Titre',
          `<a:p><a:r><a:rPr lang="fr-FR"${z !== style?.size ? ` sz="${z * 100}"` : ''} dirty="0"/><a:t>${esc(s.title)}</a:t></a:r></a:p>`,
        ),
      );
    } else
      parts.push(
        elementXml(
          {
            t: 'text',
            name: 'Titre',
            x: o.analysis.frame.x,
            y: 34,
            w: o.analysis.frame.w,
            h: 40,
            anchor: 'ctr',
            paras: [{ size: 28, runs: [{ text: s.title, bold: true, color: { c: 'strong' } }] }],
          },
          ++id,
          image,
        ),
      );
    if (s.subtitle) {
      const lines = s.subtitle.split('\n');
      if (sub)
        parts.push(
          phXml(
            sub,
            'Sous-titre',
            lines
              .map((l) => `<a:p><a:pPr marL="0" indent="0"><a:buNone/></a:pPr><a:r><a:rPr lang="fr-FR" dirty="0"/><a:t>${esc(l)}</a:t></a:r></a:p>`)
              .join(''),
          ),
        );
      else if (title)
        parts.push(
          elementXml(
            {
              t: 'text',
              name: 'Sous-titre',
              x: title.x / pen.k,
              y: (title.y + title.h) / pen.k + 10,
              w: title.w / pen.k,
              h: 60,
              anchor: 't',
              paras: lines.map((l) => ({ size: 18, runs: [{ text: l, color: { c: 'ink' } }] })),
            },
            ++id,
            image,
          ),
        );
    }
    for (const e of s.elements) parts.push(elementXml(e, ++id, image));
    const num = zoneOf('sldNum'),
      ftr = zoneOf('ftr');
    if (num && s.role === 'contenu')
      parts.push(
        phXml(
          num,
          'Numéro',
          `<a:p><a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="fr-FR"/><a:t>${n}</a:t></a:fld><a:endParaRPr lang="fr-FR"/></a:p>`,
        ),
      );
    if (ftr && s.role === 'contenu')
      parts.push(phXml(ftr, 'Pied de page', `<a:p><a:r><a:rPr lang="fr-FR"/><a:t>${esc(o.meta.footer)}</a:t></a:r></a:p>`));
    zip.file(
      `ppt/slides/slide${n}.xml`,
      `${X}<p:sld ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${parts.join('')}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`,
    );
    zip.file(
      relsPath(`ppt/slides/slide${n}.xml`),
      `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RT}/slideLayout" Target="../${layout.path.replace(/^ppt\//, '')}"/>${used.map((k, j) => `<Relationship Id="rId${j + 2}" Type="${RT}/image" Target="../${media[k]!.replace(/^ppt\//, '')}"/>`).join('')}</Relationships>`,
    );
    const ov = types.createElement('Override');
    ov.setAttribute('PartName', `/ppt/slides/slide${n}.xml`);
    ov.setAttribute('ContentType', 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml');
    root.appendChild(ov);
    const rel = presRels.createElement('Relationship');
    rel.setAttribute('Id', `rIdBid${n}`);
    rel.setAttribute('Type', `${RT}/slide`);
    rel.setAttribute('Target', `slides/slide${n}.xml`);
    presRels.documentElement!.appendChild(rel);
    ids.push(`<p:sldId id="${255 + n}" r:id="rIdBid${n}"/>`);
  });
  const out = (d: any) =>
    X +
    new XMLSerializer()
      .serializeToString(d)
      .replace(/^<\?xml[^>]*\?>\s*/, '')
      .replace(/ xmlns=""/g, '');
  let presXml = out(pres).replace(/<p:extLst>\s*<\/p:extLst>|<p:extLst\/>/g, '');
  // Ordre imposé par le format : masques, masque de notes, masque de document, puis diapositives.
  const list = `<p:sldIdLst>${ids.join('')}</p:sldIdLst>`,
    after = ['</p:handoutMasterIdLst>', '</p:notesMasterIdLst>', '</p:sldMasterIdLst>'].find((t) => presXml.includes(t))!;
  presXml = presXml.replace(after, after + list);
  zip.file('ppt/presentation.xml', presXml);
  zip.file('ppt/_rels/presentation.xml.rels', out(presRels));
  zip.file('[Content_Types].xml', out(types));
  if (zip.file('docProps/app.xml'))
    zip.file(
      'docProps/app.xml',
      `${X}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Office PowerPoint</Application><Slides>${o.scenes.length}</Slides></Properties>`,
    );
  if (zip.file('docProps/core.xml'))
    zip.file(
      'docProps/core.xml',
      `${X}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(o.meta.title)}</dc:title><dc:creator>${esc(o.meta.author)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`,
    );
  zip.remove('docProps/thumbnail.jpeg');
  const relsRoot = zip.file('_rels/.rels');
  if (relsRoot) zip.file('_rels/.rels', (await readText(zip, '_rels/.rels'))!.replace(/<Relationship [^>]*thumbnail[^>]*\/>/g, ''));
  return packZip(zip, 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
}
