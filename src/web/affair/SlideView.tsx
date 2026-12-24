/** Aperçu fidèle d'une diapositive : la même scène que celle écrite dans le fichier PowerPoint, posée sur la disposition réelle du modèle. */
import '@fontsource-variable/open-sans/wght.css';
import { memo } from 'react';
import type { Color, Element, Palette, Para, Scene } from '@engine/deck/model.ts';
import { fontScale, textWidth, wrap } from '@engine/deck/metrics.ts';

const hexOf = (hex: string, tint: number) => {
  const n = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgb(${n.map((v) => Math.round(v * (1 - tint) + 255 * tint)).join(' ')})`;
};
const paint = (p: Palette, c: Color | undefined) => {
  if (!c) return undefined;
  const r = p[c.c];
  return hexOf(r.hex, 1 - (1 - (r.tint ?? 0)) * (1 - (c.tint ?? 0)));
};
const JUST = { t: 'flex-start', ctr: 'center', b: 'flex-end' } as const,
  ALIGN = { l: 'left', ctr: 'center', r: 'right' } as const;
const Paras = ({ paras, p, font }: { paras: Para[]; p: Palette; font: string }) => (
  <>
    {paras.map((q, i) => (
      <div
        key={i}
        style={{
          fontSize: q.size,
          lineHeight: `${q.size * (q.line ?? 1.22)}px`,
          marginTop: i ? (q.before ?? 0) : 0,
          textAlign: ALIGN[q.align ?? 'l'],
          fontFamily: font,
          ...(q.bullet ? { paddingLeft: q.size * 1.1, position: 'relative' as const } : {}),
        }}
      >
        {q.bullet && <span style={{ position: 'absolute', left: q.size * 0.15, color: paint(p, { c: 'accent' }) }}>•</span>}
        {q.runs.map((r, k) => (
          <span key={k} style={{ fontWeight: r.bold ? 700 : 400, color: paint(p, r.color ?? { c: 'ink' }), ...(r.size ? { fontSize: r.size } : {}) }}>
            {r.text}
          </span>
        ))}
      </div>
    ))}
  </>
);
const Zone = ({
  x,
  y,
  w,
  h,
  anchor,
  pad = 0,
  children,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  anchor: 't' | 'ctr' | 'b';
  pad?: number;
  children: React.ReactNode;
}) => (
  <foreignObject x={x} y={y} width={Math.max(1, w)} height={Math.max(1, h)} style={{ overflow: 'visible' }}>
    <div
      style={{
        height: '100%',
        boxSizing: 'border-box',
        padding: pad,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: JUST[anchor],
        fontStretch: '100%',
        letterSpacing: 0,
      }}
    >
      <div>{children}</div>
    </div>
  </foreignObject>
);
function El({ e, p, font, images }: { e: Element; p: Palette; font: string; images: Record<string, string> }) {
  if (e.t === 'text')
    return (
      <Zone {...e}>
        <Paras paras={e.paras} p={p} font={font} />
      </Zone>
    );
  if (e.t === 'shape') {
    const s = { fill: paint(p, e.fill) ?? 'none', stroke: paint(p, e.stroke) ?? 'none', strokeWidth: e.stroke ? (e.sw ?? 1) : 0 };
    return (
      <g>
        {e.shape === 'ellipse' ? (
          <ellipse cx={e.x + e.w / 2} cy={e.y + e.h / 2} rx={e.w / 2} ry={e.h / 2} {...s} />
        ) : e.shape === 'diamond' ? (
          <path d={`M${e.x + e.w / 2} ${e.y}L${e.x + e.w} ${e.y + e.h / 2}L${e.x + e.w / 2} ${e.y + e.h}L${e.x} ${e.y + e.h / 2}Z`} {...s} />
        ) : (
          <rect x={e.x} y={e.y} width={e.w} height={e.h} rx={e.shape === 'roundRect' ? 5 : 0} {...s} />
        )}
        {e.paras?.length ? (
          <Zone x={e.x} y={e.y} w={e.w} h={e.h} anchor={e.anchor ?? 'ctr'} pad={e.pad}>
            <Paras paras={e.paras} p={p} font={font} />
          </Zone>
        ) : null}
      </g>
    );
  }
  if (e.t === 'line') {
    const c = paint(p, e.color)!,
      b = e.points.at(-1)!,
      a = e.points.at(-2)!,
      t = Math.atan2(b[1] - a[1], b[0] - a[0]),
      k = e.sw * 3.2,
      at = (d: number, s: number) => `${b[0] - Math.cos(t) * d - Math.sin(t) * s} ${b[1] - Math.sin(t) * d + Math.cos(t) * s}`;
    return (
      <g>
        <polyline points={e.points.map((q) => q.join(',')).join(' ')} fill="none" stroke={c} strokeWidth={e.sw} strokeLinejoin="round" />
        {e.arrow && <path d={`M${b[0]} ${b[1]}L${at(k, k * 0.55)}L${at(k, -k * 0.55)}Z`} fill={c} />}
      </g>
    );
  }
  if (e.t === 'table') {
    let y = e.y;
    return (
      <g>
        {e.rows.map((r, i) => {
          const y0 = y;
          y += r.h;
          let x = e.x;
          return (
            <g key={i}>
              {r.cells.map((c, k) => {
                const x0 = x,
                  w = e.cols[k]!;
                x += w;
                return (
                  <g key={k}>
                    {c.fill && <rect x={x0} y={y0} width={w} height={r.h} fill={paint(p, c.fill)} />}
                    <Zone x={x0 + 7} y={y0} w={w - 14} h={r.h} anchor="ctr">
                      <Paras paras={c.paras} p={p} font={font} />
                    </Zone>
                  </g>
                );
              })}
              <line x1={e.x} x2={x} y1={y} y2={y} stroke={paint(p, { c: 'soft', tint: 0.35 })} strokeWidth={0.75} />
            </g>
          );
        })}
      </g>
    );
  }
  return images[e.key] ? <image href={images[e.key]} x={e.x} y={e.y} width={e.w} height={e.h} preserveAspectRatio="xMidYMid meet" /> : null;
}
export interface SlideTemplate {
  width: number;
  height: number;
  palette: Palette;
  fonts: { major: string; minor: string };
  roles: Record<string, string>;
  layouts: any[];
  images: Record<string, string>;
}
const stack = (f: string) => (/open sans/i.test(f) ? "'Open Sans Variable','Open Sans',sans-serif" : `'${f}','Open Sans Variable',sans-serif`);
export const SlideView = memo(function SlideView({
  scene,
  template: t,
  number,
  footer,
  logo,
}: {
  scene: Scene;
  template: SlideTemplate;
  number: number;
  footer: string;
  logo: string | null;
}) {
  const k = t.width / 960,
    H = t.height / k,
    l = t.layouts.find((x) => x.path === t.roles[scene.role]) ?? t.layouts[0],
    z = (...types: string[]) => {
      const f = l.zones.find((x: any) => types.includes(x.type));
      return f ? { x: f.x / k, y: f.y / k, w: f.w / k, h: f.h / k } : null;
    },
    title = z('title', 'ctrTitle'),
    sub = z('subTitle') ?? (scene.role === 'contenu' ? null : z('body')),
    num = z('sldNum'),
    ftr = z('ftr'),
    st = l.title,
    ss = l.subtitle,
    minor = stack(t.fonts.minor);
  let size = (st?.size ?? 28) / (st ? k : 1);
  if (title) {
    const fs = fontScale(st?.font ?? 'Open Sans'),
      ok = (n: number) =>
        wrap(scene.title, title.w - 14, n, st?.bold ?? true, fs).length * n * 1.2 <= Math.max(title.h, n * 1.3) &&
        Math.max(...scene.title.split(/\s+/).map((x) => textWidth(x, n, st?.bold ?? true, fs))) < title.w - 14;
    while (size > 24 && !ok(size)) size -= 1;
  }
  const back = l.background ?? {},
    images: Record<string, string> = logo ? { client: logo } : {};
  return (
    <svg
      viewBox={`0 0 960 ${H}`}
      className="block w-full"
      role="img"
      aria-label={`Diapositive ${number} : ${scene.title}`}
      style={{ background: back.color ? `#${back.color}` : '#fff' }}
    >
      {back.image && t.images[back.image] && (
        <image href={t.images[back.image]} x={0} y={0} width={960} height={H} preserveAspectRatio="xMidYMid slice" />
      )}
      {l.decor.map((d: any, i: number) =>
        d.t === 'image' ? (
          t.images[d.part] ? (
            <image key={i} href={t.images[d.part]} x={d.x / k} y={d.y / k} width={d.w / k} height={d.h / k} preserveAspectRatio="none" />
          ) : null
        ) : d.t === 'path' ? (
          <svg
            key={i}
            x={d.x / k}
            y={d.y / k}
            width={d.w / k}
            height={d.h / k}
            viewBox={`0 0 ${d.vw} ${d.vh}`}
            preserveAspectRatio="none"
            overflow="visible"
          >
            <path d={d.d} fill={`#${d.fill}`} />
          </svg>
        ) : d.t === 'ellipse' ? (
          <ellipse key={i} cx={(d.x + d.w / 2) / k} cy={(d.y + d.h / 2) / k} rx={d.w / 2 / k} ry={d.h / 2 / k} fill={`#${d.fill}`} />
        ) : (
          <rect key={i} x={d.x / k} y={d.y / k} width={d.w / k} height={d.h / k} fill={`#${d.fill}`} />
        ),
      )}
      {title && (
        <Zone x={title.x + 7.2} y={title.y} w={title.w - 14.4} h={title.h} anchor={st?.anchor ?? 'ctr'}>
          <div
            style={{
              fontFamily: stack(st?.font ?? t.fonts.major),
              fontWeight: st?.bold ? 700 : 400,
              fontSize: size,
              lineHeight: 1.18,
              color: `#${st?.color ?? '0D2A4A'}`,
              textAlign: ALIGN[(st?.align ?? 'l') as 'l'],
            }}
          >
            {scene.title}
          </div>
        </Zone>
      )}
      {scene.subtitle && sub && (
        <Zone x={sub.x + 7.2} y={sub.y} w={sub.w - 14.4} h={sub.h} anchor={ss?.anchor ?? 't'}>
          <div
            style={{
              fontFamily: minor,
              fontSize: (ss?.size ?? 18) / k,
              lineHeight: 1.35,
              fontWeight: ss?.bold ? 700 : 400,
              color: `#${ss?.color ?? st?.color ?? '1B2B3D'}`,
              textAlign: ALIGN[(ss?.align ?? 'l') as 'l'],
              whiteSpace: 'pre-line',
            }}
          >
            {scene.subtitle}
          </div>
        </Zone>
      )}
      {scene.elements.map((e, i) => (
        <El key={i} e={e} p={t.palette} font={minor} images={images} />
      ))}
      {scene.role === 'contenu' && num && (
        <Zone {...num} anchor="ctr">
          <div style={{ fontSize: 9, textAlign: 'right', paddingRight: 7, fontFamily: minor, color: '#4f6378' }}>{number}</div>
        </Zone>
      )}
      {scene.role === 'contenu' && ftr && (
        <Zone {...ftr} anchor="ctr">
          <div style={{ fontSize: 9, paddingLeft: 7, fontFamily: minor, color: '#4f6378', whiteSpace: 'nowrap', overflow: 'hidden' }}>{footer}</div>
        </Zone>
      )}
    </svg>
  );
});
