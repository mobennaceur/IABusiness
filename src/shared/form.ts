/**
 * Formulaires avec fichiers, écrits et lus octet par octet. Le lecteur de Safari prend pour du texte toute pièce dont le nom sort du latin
 * de base (« Cahier d’exploitation.pdf », « Coût en €.xlsx ») et perd celles dont l'objet d'origine a été libéré avant la lecture.
 */
const ENC = new TextEncoder(),
  DEC = new TextDecoder(),
  LINE = /\r\n|\r|\n/g,
  BLANK = ENC.encode('\r\n\r\n');
const quoted = (s: string) => s.replace(LINE, '%0D%0A').replaceAll('"', '%22');

/** Met un formulaire en octets, prêts à partir dans une requête. */
export async function formBytes(form: FormData): Promise<{ type: string; bytes: Uint8Array<ArrayBuffer> }> {
  const entries = [...form.entries()],
    edge = `----adjugo${Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')}`,
    parts: Uint8Array[] = [];
  for (const [key, v] of entries) {
    const head = `--${edge}\r\nContent-Disposition: form-data; name="${quoted(key)}"`;
    if (typeof v === 'string') parts.push(ENC.encode(`${head}\r\n\r\n${v.replace(LINE, '\r\n')}\r\n`));
    else
      parts.push(
        ENC.encode(`${head}; filename="${quoted(v.name)}"\r\nContent-Type: ${v.type || 'application/octet-stream'}\r\n\r\n`),
        new Uint8Array(await v.arrayBuffer()),
        ENC.encode('\r\n'),
      );
  }
  parts.push(ENC.encode(`--${edge}--\r\n`));
  const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    bytes.set(p, at);
    at += p.length;
  }
  return { type: `multipart/form-data; boundary=${edge}`, bytes };
}

export interface Piece {
  name: string;
  type: string;
  bytes: Uint8Array<ArrayBuffer>;
}
export interface Form {
  /** Vide si le champ manque. */ text(key: string): string;
  piece(key: string): Piece | null;
  pieces(key: string): Piece[];
}
const find = (b: Uint8Array, what: Uint8Array, from: number): number => {
  for (let i = b.indexOf(what[0]!, from); i >= 0 && i <= b.length - what.length; i = b.indexOf(what[0]!, i + 1)) {
    let k = 1;
    while (k < what.length && b[i + k] === what[k]) k++;
    if (k === what.length) return i;
  }
  return -1;
};
/** Valeur d'un paramètre d'en-tête. Les navigateurs codent guillemets et retours à la ligne en %22 et %0D%0A ; d'autres outils échappent le guillemet. */
function param(header: string, key: string): string | null {
  const wide = new RegExp(`;\\s*${key}\\*\\s*=\\s*utf-8'[^']*'([^;\\s]+)`, 'i').exec(header);
  if (wide)
    try {
      return decodeURIComponent(wide[1]!);
    } catch {
      /* codage inexact : la forme simple suit */
    }
  const m = new RegExp(`;\\s*${key}\\s*=\\s*(?:"((?:\\\\"|[^"])*)"|([^\\s;"]+))`, 'i').exec(header);
  return m ? (m[1] !== undefined ? m[1].replaceAll('\\"', '"') : m[2]!).replace(/%0D/gi, '\r').replace(/%0A/gi, '\n').replaceAll('%22', '"') : null;
}
/** Lit un formulaire reçu. `null` si le corps n'en est pas un, ou s'il est coupé. */
export function readForm(type: string | null, body: Uint8Array): Form | null {
  const edge = /^\s*multipart\/form-data\s*;/i.test(type ?? '') ? /;\s*boundary=(?:"([^"]{1,200})"|([^\s;"]{1,200}))/i.exec(type!) : null;
  if (!edge) return null;
  const mark = ENC.encode(`\r\n--${edge[1] ?? edge[2]}`),
    first = mark.subarray(2),
    list: [string, string | Piece][] = [];
  // Le premier délimiteur ouvre le corps ; un préambule peut le précéder.
  const opens = first.every((x, i) => body[i] === x),
    start = opens ? 0 : find(body, mark, 0);
  if (start < 0) return null;
  let at = start + (opens ? first.length : mark.length);
  while (body[at] !== 45 || body[at + 1] !== 45) {
    while (body[at] === 32 || body[at] === 9) at++;
    const head = body[at] === 13 && body[at + 1] === 10 ? find(body, BLANK, at) : -1,
      end = head < 0 ? -1 : find(body, mark, head + 2);
    if (end < 0) return null;
    const lines = DEC.decode(body.subarray(at + 2, head)).split('\r\n'),
      shape = lines.find((l) => /^content-disposition\s*:\s*form-data\b/i.test(l)) ?? '',
      key = param(shape, 'name'),
      name = param(shape, 'filename'),
      bytes = body.slice(head + 4, Math.max(head + 4, end));
    if (key === null) return null;
    list.push([
      key,
      name === null
        ? DEC.decode(bytes)
        : {
            name,
            type:
              lines
                .find((l) => /^content-type\s*:/i.test(l))
                ?.replace(/^[^:]*:\s*/, '')
                .trim() ?? 'application/octet-stream',
            bytes,
          },
    ]);
    at = end + mark.length;
  }
  const of = (key: string) => list.filter(([k]) => k === key).map(([, v]) => v),
    pieces = (key: string) => of(key).filter((v): v is Piece => typeof v !== 'string');
  return { text: (key) => of(key).find((v): v is string => typeof v === 'string') ?? '', piece: (key) => pieces(key)[0] ?? null, pieces };
}
