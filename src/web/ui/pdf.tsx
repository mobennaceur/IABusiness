/** Lecture d'un PDF dans l'application : la page citée s'ouvre et l'extrait y est surligné. Rien ne part vers un service externe. */
import { Download, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { plural } from '@shared/format.ts';
import { api } from '../lib/api.ts';
import { useDownload } from '../lib/hooks.tsx';
import { Button, cx, IconButton } from './base.tsx';
import { Notice, Skeleton } from './layout.tsx';
import { Drawer } from './overlay.tsx';

type Pdf = { numPages: number; getPage(n: number): Promise<any> };
let lib: Promise<any> | null = null;
const engine = () =>
  (lib ??= (async () => {
    const [pdf, worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')]);
    pdf.GlobalWorkerOptions.workerSrc = (worker as any).default;
    return pdf;
  })());
const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export interface PdfTarget {
  path: string;
  title: string;
  page?: number | null;
  excerpt?: string | null;
}
export function PdfDrawer({ target, onClose }: { target: PdfTarget; onClose(): void }) {
  const [pdf, setPdf] = useState<Pdf | null>(null),
    [error, setError] = useState<string | null>(null),
    [zoom, setZoom] = useState(1),
    save = useDownload();
  useEffect(() => {
    // La lecture se libère par sa tâche de chargement : le document lui-même ne sait plus se fermer.
    let live = true,
      task: { destroy(): Promise<void> } | null = null;
    void (async () => {
      try {
        const [{ blob }, pdfjs] = await Promise.all([api.blob(target.path), engine()]);
        const data = new Uint8Array(await blob.arrayBuffer());
        if (!live) return;
        const opened: { promise: Promise<Pdf>; destroy(): Promise<void> } = pdfjs.getDocument({ data, isEvalSupported: false });
        task = opened;
        const doc = await opened.promise;
        if (live) setPdf(doc);
      } catch (e: any) {
        if (live) setError(e?.message ?? 'Lecture impossible');
      }
    })();
    return () => {
      live = false;
      void task?.destroy().catch(() => {});
    };
  }, [target.path]);
  return (
    <Drawer
      open
      wide
      onClose={onClose}
      label={target.title}
      title={
        <>
          <h2 className="text-lg">{target.title}</h2>
          <p className="text-xs text-gris">
            {pdf ? `${plural(pdf.numPages, 'page')}${target.page ? `, ouvert à la page ${target.page}` : ''}` : ' '}
          </p>
        </>
      }
      footer={
        <>
          <IconButton icon={ZoomOut} label="Réduire" disabled={zoom <= 0.6} onClick={() => setZoom(zoom - 0.2)} />
          <IconButton icon={ZoomIn} label="Agrandir" disabled={zoom >= 2} onClick={() => setZoom(zoom + 0.2)} />
          <Button icon={Download} onClick={() => void save(target.path)}>
            Télécharger
          </Button>
        </>
      }
    >
      {error ? (
        <Notice
          tone="critique"
          title="Ce PDF ne s’ouvre pas ici"
          actions={
            <Button small onClick={() => void save(target.path)}>
              Télécharger le fichier
            </Button>
          }
        >
          {error}
        </Notice>
      ) : !pdf ? (
        <Skeleton lines={9} />
      ) : (
        <div className="-mx-6 space-y-3 overflow-x-auto bg-page px-6 py-4">
          {Array.from({ length: pdf.numPages }, (_, i) => (
            <Page
              key={i}
              pdf={pdf}
              n={i + 1}
              zoom={zoom}
              focus={target.page === i + 1}
              excerpt={target.page === i + 1 || !target.page ? target.excerpt : null}
            />
          ))}
        </div>
      )}
    </Drawer>
  );
}
/** Une page ne se dessine qu'à l'approche de l'écran. */
function Page({ pdf, n, zoom, focus, excerpt }: { pdf: Pdf; n: number; zoom: number; focus: boolean; excerpt?: string | null }) {
  const box = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    [near, setNear] = useState(false),
    [size, setSize] = useState<{ w: number; h: number } | null>(null),
    [marks, setMarks] = useState<{ x: number; y: number; w: number; h: number }[]>([]),
    went = useRef(false);
  useEffect(() => {
    const o = new IntersectionObserver(
      ([e]) => {
        if (e!.isIntersecting) setNear(true);
      },
      { rootMargin: '600px' },
    );
    if (box.current) o.observe(box.current);
    return () => o.disconnect();
  }, []);
  useEffect(() => {
    let task: any = null,
      live = true;
    void (async () => {
      const page = await pdf.getPage(n),
        base = page.getViewport({ scale: 1 }),
        width = Math.min(box.current?.parentElement?.clientWidth ? box.current.parentElement.clientWidth - 48 : 640, 760) * zoom,
        view = page.getViewport({ scale: width / base.width });
      if (!live) return;
      setSize({ w: view.width, h: view.height });
      if (!near && !focus) return;
      const c = canvas.current;
      if (!c) return;
      const dpr = Math.min(2, devicePixelRatio || 1);
      c.width = Math.round(view.width * dpr);
      c.height = Math.round(view.height * dpr);
      task = page.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: view, transform: dpr === 1 ? undefined : [dpr, 0, 0, dpr, 0, 0] });
      try {
        await task.promise;
      } catch {
        return;
      }
      const wanted = plain(excerpt ?? '');
      if (!live || wanted.length < 8) return;
      const { items } = await page.getTextContent(),
        found: typeof marks = [];
      for (const t of items as any[]) {
        const s = plain(t.str ?? '');
        if (s.length < 3 || !(s.length > 7 ? wanted.includes(s) || (s.length > 24 && s.includes(wanted)) : ` ${wanted} `.includes(` ${s} `)))
          continue;
        const [x, y] = view.convertToViewportPoint(t.transform[4], t.transform[5]),
          h = Math.hypot(t.transform[2], t.transform[3]) * view.scale;
        found.push({ x, y: y - h * 0.95, w: t.width * view.scale, h: h * 1.25 });
      }
      // Quelques mots courts isolés ne font pas un extrait : on garde le bloc le plus dense.
      const long = found.filter((m) => m.w > 60);
      if (live) setMarks(long.length ? found.filter((m) => long.some((l) => Math.abs(l.y - m.y) < 90)) : found.slice(0, 12));
    })().catch(() => {});
    return () => {
      live = false;
      task?.cancel?.();
    };
  }, [pdf, n, zoom, near, focus, excerpt]);
  useEffect(() => {
    if (focus && size && !went.current) {
      went.current = true;
      setTimeout(() => box.current?.scrollIntoView({ block: 'start' }), 60);
    }
  }, [focus, size]);
  return (
    <div
      ref={box}
      className={cx('relative mx-auto scroll-mt-3 bg-white shadow-carte', focus && 'outline-2 outline-offset-2 outline-bleu')}
      style={{ width: size?.w ?? 600, height: size?.h ?? 848 }}
    >
      <canvas ref={canvas} className="block" style={{ width: size?.w, height: size?.h }} aria-label={`Page ${n}`} role="img" />
      {marks.map((m, i) => (
        <span
          key={i}
          aria-hidden
          className="absolute bg-[#ffd54a] mix-blend-multiply"
          style={{ left: m.x - 1, top: m.y, width: m.w + 2, height: m.h, opacity: 0.55 }}
        />
      ))}
      <span className="chiffres absolute right-2 bottom-2 rounded-xs bg-white/90 px-1.5 text-2xs text-gris">{n}</span>
    </div>
  );
}
