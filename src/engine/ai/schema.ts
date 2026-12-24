import { z } from 'zod';

type Json = Record<string, any>;
const DROP = new Set([
  '$schema',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'maxItems',
  'uniqueItems',
  'minLength',
  'maxLength',
  'pattern',
  'format',
  'default',
  'title',
]);
/** Schéma JSON accepté par les sorties structurées de l'API Claude : objets fermés, tous les champs requis, mots-clés non pris en charge retirés. Zod revalide ensuite les bornes. */
export function strictSchema(schema: z.ZodType): Json {
  const walk = (n: any): any => {
    if (Array.isArray(n)) return n.map(walk);
    if (!n || typeof n !== 'object') return n;
    const out: Json = {};
    for (const [k, v] of Object.entries(n)) {
      if (DROP.has(k) && typeof v !== 'object') continue;
      if (k === 'minItems' && (v as number) > 1) {
        out.minItems = 1;
        continue;
      }
      if (k === 'properties') {
        out.properties = Object.fromEntries(Object.entries(v as Json).map(([p, s]) => [p, walk(s)]));
        continue;
      }
      out[k === 'oneOf' ? 'anyOf' : k] = walk(v);
    }
    if (out.type === 'object' && out.properties) {
      const required = new Set<string>(out.required ?? []);
      for (const [p, s] of Object.entries(out.properties as Json)) if (!required.has(p)) out.properties[p] = { anyOf: [s, { type: 'null' }] };
      out.required = Object.keys(out.properties);
      out.additionalProperties = false;
    }
    return out;
  };
  return walk(z.toJSONSchema(schema, { io: 'input' }));
}
/** Les champs facultatifs reviennent à null dans la réponse : on les retire avant validation. */
export const dropNulls = (v: any): any =>
  Array.isArray(v)
    ? v.map(dropNulls)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.entries(v)
            .filter(([, x]) => x !== null)
            .map(([k, x]) => [k, dropNulls(x)]),
        )
      : v;
