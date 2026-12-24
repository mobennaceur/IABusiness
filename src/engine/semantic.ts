/**
 * Recherche par le sens. Un texte devient un vecteur ; deux textes proches ont des vecteurs proches, même sans mot commun.
 * Par défaut, les vecteurs français livrés avec l'application travaillent sur place : aucun texte ne sort. Un modèle externe peut les remplacer, entreprise par entreprise.
 */
import { conceptsIn } from './concepts.ts';
import { normalize, stem } from './text.ts';

export type Vector = Int8Array;
export interface Embedder {
  /** Identifie l'espace : deux vecteurs ne se comparent que s'il est le même. */ id: string;
  embed(texts: string[]): Promise<Vector[]>;
}
export const SIGNATURE_BITS = 256;

interface Lexicon {
  dims: number;
  rows: Int8Array;
  of: Map<string, number>;
}
export async function readLexicon(packed: Uint8Array): Promise<Lexicon> {
  // Un serveur de fichiers peut avoir déjà décompressé la ressource : sa signature le dit.
  const bytes =
    packed[0] === 0x1f && packed[1] === 0x8b
      ? new Uint8Array(
          await new Response(
            new Blob([packed as BlobPart])
              .stream()
              .pipeThrough(new DecompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>),
          ).arrayBuffer(),
        )
      : packed;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    n = v.getUint32(4, true),
    head = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + n))) as { dims: number; rows: number; words: number; text: number };
  const of = new Map<string, number>(),
    text = 8 + n,
    ids = text + head.text + ((4 - (head.text % 4)) % 4),
    rows = ids + head.words * 2 + (head.words % 2) * 2;
  let p = text,
    prev = '';
  for (let i = 0; i < head.words; i++) {
    const keep = bytes[p++]!;
    let q = p;
    while (bytes[q] !== 10) q++;
    prev = prev.slice(0, keep) + String.fromCharCode(...bytes.subarray(p, q));
    p = q + 1;
    of.set(prev, v.getUint16(ids + i * 2, true));
  }
  return { dims: head.dims, of, rows: new Int8Array(bytes.buffer, bytes.byteOffset + rows, head.rows * head.dims) };
}

const STOP = new Set(
  'a ai ainsi alors apres au aucun aucune aussi autre autres aux avant avec avoir bien ce cela ces cet cette ceux chaque chez ci comme comment dans de des du depuis deux doit doivent donc dont elle elles en encore entre est et etc etre eu fait faire il ils je jusqu la le les leur leurs lors lorsque lui ma mais me meme mes moins mon ne ni non nos notre nous on ont ou par parmi pas pendant peu peut peuvent plus plusieurs pour pourra pourquoi qu quand que quel quelle quelles quels qui quoi sa sans se selon sera seront ses si soit son sont sous sur ta tel telle telles tels tes toute toutes tout tous tres tu un une vers via vos votre vous y sein ceci dit d l s n c j m t'.split(
    ' ',
  ),
);
/** Mots de toutes les consultations : ils n'aident pas à distinguer deux exigences. */
const COMMON = new Set(
  'titulaire prestataire client offre offres solution solutions service services projet projets marche prestation prestations besoin besoins cadre ensemble niveau mise place oeuvre assurer realiser effectuer permettre disposer devoir pouvoir garantir proposer fournir comprendre prevoir demander prendre charge compte candidat soumissionnaire societe entreprise titre partie suivant suivante concernes concernant notamment afin egalement present presente presentes'.split(
    ' ',
  ),
);
/** Vecteur propre à un terme inconnu du lexique, un nom de produit par exemple : le même terme donne le même vecteur, deux termes différents n'ont rien en commun. */
function termVector(term: string, dims: number): Float32Array {
  let h = 2166136261;
  for (let i = 0; i < term.length; i++) h = Math.imul(h ^ term.charCodeAt(i), 16777619);
  const out = new Float32Array(dims);
  let n = 0;
  for (let i = 0; i < dims; i++) {
    h = Math.imul(h ^ (h >>> 15), 2246822519) + 0x9e3779b9;
    const x = ((h >>> 8) & 0xffff) / 32768 - 1;
    out[i] = x;
    n += x * x;
  }
  n = Math.sqrt(n);
  for (let i = 0; i < dims; i++) out[i]! /= n;
  return out;
}
const quantize = (v: Float32Array | number[]): Vector => {
  let n = 0,
    max = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  const out = new Int8Array(v.length);
  for (const x of v) max = Math.max(max, Math.abs(x) / n);
  for (let i = 0; i < v.length; i++) out[i] = max ? Math.round((v[i]! / n / max) * 127) : 0;
  return out;
};

export const LOCAL_MODEL = 'fr-128-1';
const CONCEPT_WEIGHT = 0.8;
export function localEmbedder(lexicon: Lexicon): Embedder {
  const { dims, rows, of } = lexicon,
    one = (text: string): Vector => {
      const sum = new Float32Array(dims),
        seen = new Map<string, number>(),
        norm = normalize(text);
      for (const w of norm.replace(/œ/g, 'oe').split(/[^a-z0-9]+/))
        if (w.length > 1 && !STOP.has(w) && !/^\d{1,3}$/.test(w)) seen.set(w, (seen.get(w) ?? 0) + 1);
      for (const [w, count] of seen) {
        const row = of.get(w),
          weight = (COMMON.has(w) ? 0.25 : 1) * (1 + Math.log(count));
        if (row === undefined) {
          const t = termVector(stem(w), dims);
          for (let i = 0; i < dims; i++) sum[i]! += t[i]! * weight;
          continue;
        }
        let n = 0;
        for (let i = 0; i < dims; i++) n += rows[row * dims + i]! ** 2;
        n = Math.sqrt(n) || 1;
        for (let i = 0; i < dims; i++) sum[i]! += (rows[row * dims + i]! / n) * weight;
      }
      // Le concept pèse à proportion du texte : un long passage n'est pas réduit au seul mot du thésaurus qu'il contient.
      let size = 0;
      for (const x of sum) size += x * x;
      size = Math.sqrt(size);
      const concepts = conceptsIn(norm),
        share = concepts.length ? (CONCEPT_WEIGHT * (size || 1)) / Math.sqrt(concepts.length) : 0;
      for (const c of concepts) {
        const t = termVector(`concept ${c}`, dims);
        for (let i = 0; i < dims; i++) sum[i]! += t[i]! * share;
      }
      return quantize(sum);
    };
  return {
    id: LOCAL_MODEL,
    async embed(texts) {
      return texts.map(one);
    },
  };
}
/** Modèle externe qui rend des nombres réels : ramenés à la même forme. */
export const fromFloats = (v: number[]): Vector => quantize(v);

export function cosine(a: Vector, b: Vector): number {
  let d = 0,
    x = 0,
    y = 0;
  for (let i = 0; i < a.length; i++) {
    d += a[i]! * b[i]!;
    x += a[i]! ** 2;
    y += b[i]! ** 2;
  }
  return x && y ? d / Math.sqrt(x * y) : 0;
}

const planes = new Map<number, Float32Array[]>();
/** Plans tirés une fois pour toutes, par une suite reproductible : une signature écrite hier se compare à celle d'aujourd'hui. */
function planesFor(dims: number): Float32Array[] {
  const hit = planes.get(dims);
  if (hit) return hit;
  let s = 0x2545f491 ^ dims;
  const next = () => {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      return (s >>> 0) / 4294967296;
    },
    out = Array.from({ length: SIGNATURE_BITS }, () =>
      Float32Array.from({ length: dims }, () => Math.sqrt(-2 * Math.log(next() || 1e-9)) * Math.cos(2 * Math.PI * next())),
    );
  planes.set(dims, out);
  return out;
}
/** Empreinte de 256 bits : la base compare des empreintes bien plus vite que des vecteurs, et ne garde que les plus proches pour le calcul exact. */
export const signature = (v: Vector): string =>
  planesFor(v.length)
    .map((p) => {
      let d = 0;
      for (let i = 0; i < v.length; i++) d += p[i]! * v[i]!;
      return d >= 0 ? '1' : '0';
    })
    .join('');
export const isBlank = (v: Vector): boolean => v.every((x) => x === 0);
