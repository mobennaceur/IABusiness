/**
 * Archives ZIP écrites et relues au fil de l'eau. Une sauvegarde peut peser des dizaines de gigaoctets : rien ne tient entier en mémoire.
 * Le résultat s'ouvre avec n'importe quel outil ; les tailles et positions au-delà de 4 Go passent par l'extension ZIP64.
 */
const enc = new TextEncoder(),
  BIG = 0xffffffff,
  MANY = 0xffff;
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
/** Somme de contrôle, poursuivie d'un morceau au suivant. */
export function crc32(bytes: Uint8Array, crc = 0): number {
  let c = ~crc >>> 0;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]!) & 255]! ^ (c >>> 8);
  return ~c >>> 0;
}
/** Suite de champs en petit-boutiste : [valeur, octets]. */
const pack = (fields: [number, 2 | 4 | 8][]): Uint8Array => {
  const out = new Uint8Array(fields.reduce((n, [, w]) => n + w, 0)),
    v = new DataView(out.buffer);
  let at = 0;
  for (const [x, w] of fields) {
    if (w === 2) v.setUint16(at, x, true);
    else if (w === 4) v.setUint32(at, x, true);
    else v.setBigUint64(at, BigInt(x), true);
    at += w;
  }
  return out;
};
export const join = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
/** Passe des octets dans un filtre du navigateur ou de Node, un morceau à la fois. */
async function* through(
  chunks: AsyncIterable<Uint8Array>,
  filter: { writable: WritableStream<any>; readable: ReadableStream<any> },
): AsyncGenerator<Uint8Array> {
  const w = filter.writable.getWriter(),
    r = filter.readable.getReader();
  const fed = (async () => {
    try {
      for await (const c of chunks) await w.write(c);
      await w.close();
    } catch (e) {
      await w.abort(e).catch(() => {});
      throw e;
    }
  })();
  fed.catch(() => {});
  try {
    for (;;) {
      const { done, value } = await r.read();
      if (done) break;
      yield value;
    }
  } finally {
    await r.cancel().catch(() => {});
  }
  await fed;
}

/** Octets en mémoire passés d'un coup dans un filtre, sans objet intermédiaire que le navigateur pourrait libérer trop tôt. */
export async function filtered(bytes: Uint8Array, filter: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out: Uint8Array[] = [];
  for await (const c of through(
    (async function* () {
      yield bytes;
    })(),
    filter,
  ))
    out.push(c);
  return join(out);
}

/* ---------- Écriture ---------- */
interface Entry {
  name: Uint8Array;
  method: number;
  flags: number;
  crc: number;
  packed: number;
  size: number;
  at: number;
}
export class ZipWriter {
  private entries: Entry[] = [];
  private at = 0;
  constructor(private readonly out: (chunk: Uint8Array) => Promise<void>) {}
  /** Octets écrits jusqu'ici. */
  get size(): number {
    return this.at;
  }
  private async put(b: Uint8Array): Promise<void> {
    this.at += b.length;
    await this.out(b);
  }
  /** Un fichier déjà en mémoire, rangé tel quel : un PDF ou un document Office ne se compresse plus. */
  async file(name: string, bytes: Uint8Array): Promise<void> {
    const e: Entry = { name: enc.encode(name), method: 0, flags: 0x0800, crc: crc32(bytes), packed: bytes.length, size: bytes.length, at: this.at };
    await this.head(e);
    await this.put(bytes);
    this.entries.push(e);
  }
  /** Un texte produit au fur et à mesure, compressé. Sa taille se note après lui. */
  async stream(name: string, chunks: AsyncIterable<Uint8Array>): Promise<void> {
    const e: Entry = { name: enc.encode(name), method: 8, flags: 0x0808, crc: 0, packed: 0, size: 0, at: this.at };
    await this.head(e);
    const counted = (async function* () {
      for await (const c of chunks) {
        e.crc = crc32(c, e.crc);
        e.size += c.length;
        yield c;
      }
    })();
    for await (const c of through(counted, new CompressionStream('deflate-raw'))) {
      e.packed += c.length;
      await this.put(c);
    }
    if (e.size > BIG || e.packed > BIG) throw new Error(`« ${name} » dépasse 4 Go.`);
    await this.put(
      pack([
        [0x08074b50, 4],
        [e.crc, 4],
        [e.packed, 4],
        [e.size, 4],
      ]),
    );
    this.entries.push(e);
  }
  private head(e: Entry): Promise<void> {
    const later = !!(e.flags & 8);
    return this.put(
      join([
        pack([
          [0x04034b50, 4],
          [20, 2],
          [e.flags, 2],
          [e.method, 2],
          [0, 2],
          [0x21, 2],
          [later ? 0 : e.crc, 4],
          [later ? 0 : e.packed, 4],
          [later ? 0 : e.size, 4],
          [e.name.length, 2],
          [0, 2],
        ]),
        e.name,
      ]),
    );
  }
  async close(): Promise<void> {
    const start = this.at;
    for (const e of this.entries) {
      const far = e.at >= BIG,
        extra = far
          ? pack([
              [1, 2],
              [8, 2],
              [e.at, 8],
            ])
          : new Uint8Array(0);
      await this.put(
        join([
          pack([
            [0x02014b50, 4],
            [45, 2],
            [far ? 45 : 20, 2],
            [e.flags, 2],
            [e.method, 2],
            [0, 2],
            [0x21, 2],
            [e.crc, 4],
            [e.packed, 4],
            [e.size, 4],
            [e.name.length, 2],
            [extra.length, 2],
            [0, 2],
            [0, 2],
            [0, 2],
            [0, 4],
            [far ? BIG : e.at, 4],
          ]),
          e.name,
          extra,
        ]),
      );
    }
    const size = this.at - start,
      n = this.entries.length,
      end = this.at;
    if (n >= MANY || start >= BIG || size >= BIG)
      await this.put(
        join([
          pack([
            [0x06064b50, 4],
            [44, 8],
            [45, 2],
            [45, 2],
            [0, 4],
            [0, 4],
            [n, 8],
            [n, 8],
            [size, 8],
            [start, 8],
          ]),
          pack([
            [0x07064b50, 4],
            [0, 4],
            [end, 8],
            [1, 4],
          ]),
        ]),
      );
    await this.put(
      pack([
        [0x06054b50, 4],
        [0, 2],
        [0, 2],
        [Math.min(n, MANY), 2],
        [Math.min(n, MANY), 2],
        [Math.min(size, BIG), 4],
        [Math.min(start, BIG), 4],
        [0, 2],
      ]),
    );
  }
}

/* ---------- Lecture ---------- */
/** D'où vient l'archive : un fichier, des morceaux reçus un à un. */
export interface Source {
  size: number;
  read(at: number, length: number): Promise<Uint8Array>;
}
export interface ZipEntry {
  name: string;
  method: number;
  crc: number;
  packed: number;
  size: number;
  at: number;
}
const BROKEN = 'Archive incomplète ou endommagée.',
  view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength),
  num = (v: DataView, at: number): number => Number(v.getBigUint64(at, true));
/** Table des matières. Elle se trouve à la fin : une archive coupée en route ne s'ouvre pas. */
export async function zipEntries(src: Source): Promise<Map<string, ZipEntry>> {
  const span = Math.min(src.size, 66_000),
    tail = await src.read(src.size - span, span),
    t = view(tail);
  let i = span - 22;
  while (i >= 0 && t.getUint32(i, true) !== 0x06054b50) i--;
  if (i < 0) throw new Error(BROKEN);
  let count = t.getUint16(i + 10, true),
    size = t.getUint32(i + 12, true),
    start = t.getUint32(i + 16, true);
  if (count === MANY || size === BIG || start === BIG) {
    if (i < 20 || t.getUint32(i - 20, true) !== 0x07064b50) throw new Error(BROKEN);
    const z = view(await src.read(num(t, i - 12), 56));
    if (z.getUint32(0, true) !== 0x06064b50) throw new Error(BROKEN);
    count = num(z, 32);
    size = num(z, 40);
    start = num(z, 48);
  }
  if (start + size > src.size || size > 512 * 1024 * 1024) throw new Error(BROKEN);
  const dir = await src.read(start, size),
    d = view(dir),
    out = new Map<string, ZipEntry>();
  for (let at = 0, n = 0; n < count; n++) {
    if (at + 46 > size || d.getUint32(at, true) !== 0x02014b50) throw new Error(BROKEN);
    const nameLen = d.getUint16(at + 28, true),
      extraLen = d.getUint16(at + 30, true),
      e: ZipEntry = {
        name: new TextDecoder().decode(dir.subarray(at + 46, at + 46 + nameLen)),
        method: d.getUint16(at + 10, true),
        crc: d.getUint32(at + 16, true),
        packed: d.getUint32(at + 20, true),
        size: d.getUint32(at + 24, true),
        at: d.getUint32(at + 42, true),
      };
    for (let x = at + 46 + nameLen, end = x + extraLen; x + 4 <= end; x += 4 + d.getUint16(x + 2, true))
      if (d.getUint16(x, true) === 1) {
        let y = x + 4;
        if (e.size === BIG) {
          e.size = num(d, y);
          y += 8;
        }
        if (e.packed === BIG) {
          e.packed = num(d, y);
          y += 8;
        }
        if (e.at === BIG) e.at = num(d, y);
      }
    out.set(e.name, e);
    at += 46 + nameLen + extraLen + d.getUint16(at + 32, true);
  }
  return out;
}
/** Contenu d'une entrée, morceau par morceau. La taille annoncée n'est pas crue, et la somme de contrôle se vérifie à la fin. */
export async function* readEntry(src: Source, e: ZipEntry): AsyncGenerator<Uint8Array> {
  const h = view(await src.read(e.at, 30));
  if (h.getUint32(0, true) !== 0x04034b50 || ![0, 8].includes(e.method)) throw new Error(BROKEN);
  const start = e.at + 30 + h.getUint16(26, true) + h.getUint16(28, true),
    raw = async function* () {
      for (let at = 0; at < e.packed; at += 1 << 20) yield await src.read(start + at, Math.min(1 << 20, e.packed - at));
    };
  let n = 0,
    crc = 0;
  for await (const c of e.method ? through(raw(), new DecompressionStream('deflate-raw')) : raw()) {
    n += c.length;
    if (n > e.size) throw new Error(BROKEN);
    crc = crc32(c, crc);
    yield c;
  }
  if (n !== e.size || crc !== e.crc) throw new Error(`${BROKEN} « ${e.name} » ne correspond pas à sa somme de contrôle.`);
}
export async function entryBytes(src: Source, e: ZipEntry, max: number): Promise<Uint8Array> {
  if (e.size > max) throw new Error(`« ${e.name} » est trop volumineux.`);
  const parts: Uint8Array[] = [];
  for await (const c of readEntry(src, e)) parts.push(c);
  return join(parts);
}
/** Lignes d'un texte, sans le charger entier. Une ligne trop longue est refusée. */
export async function* linesOf(chunks: AsyncIterable<Uint8Array>, max = 256 * 1024 * 1024): AsyncGenerator<string> {
  const dec = new TextDecoder();
  let rest = '';
  for await (const c of chunks) {
    rest += dec.decode(c, { stream: true });
    if (rest.length > max) throw new Error(BROKEN);
    const cut = rest.split('\n');
    rest = cut.pop()!;
    for (const l of cut) if (l) yield l;
  }
  rest += dec.decode();
  if (rest) yield rest;
}
