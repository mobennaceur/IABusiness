/** Messages de saisie : en français, avec le nom du champ tel qu'il est écrit à l'écran. */
import * as z from 'zod';
import { fieldPath } from '@shared/fields.ts';
import { readForm, type Form } from '@shared/form.ts';
import { num, plural } from '@shared/format.ts';
import { invalid } from './errors.ts';

/** Formulaire avec fichiers reçu par une route. */
export async function formOf(request: Request): Promise<Form> {
  const f = readForm(request.headers.get('content-type'), new Uint8Array(await request.arrayBuffer()));
  if (!f) throw invalid('Envoi illisible : un formulaire multipart est attendu.');
  return f;
}

const KINDS: Record<string, string> = {
  int: 'nombre entier attendu',
  number: 'nombre attendu',
  string: 'texte attendu',
  boolean: 'oui ou non attendu',
  array: 'liste attendue',
  date: 'date attendue',
};
const FORMATS: Record<string, string> = {
  email: 'adresse électronique attendue',
  url: 'adresse web attendue',
  datetime: 'date et heure attendues',
  date: 'date attendue',
};
const french = (i: z.core.$ZodRawIssue): string => {
  const x = i as any,
    n = (v: unknown) => num(Number(v)),
    empty = x.input === undefined || x.input === null || x.input === '';
  switch (i.code) {
    case 'invalid_type':
      return empty ? 'à renseigner' : (KINDS[x.expected] ?? 'valeur inattendue');
    case 'too_small':
      return x.origin === 'string'
        ? empty || x.minimum <= 1
          ? 'à renseigner'
          : `${plural(x.minimum, 'caractère')} au moins`
        : x.origin === 'array' || x.origin === 'set'
          ? x.minimum <= 1
            ? 'à renseigner'
            : `${plural(x.minimum, 'élément')} au moins`
          : x.inclusive === false
            ? `plus de ${n(x.minimum)}`
            : `${n(x.minimum)} au moins`;
    case 'too_big':
      return x.origin === 'string'
        ? `${plural(x.maximum, 'caractère')} au plus`
        : x.origin === 'array' || x.origin === 'set'
          ? `${plural(x.maximum, 'élément')} au plus`
          : x.inclusive === false
            ? `moins de ${n(x.maximum)}`
            : `${n(x.maximum)} au plus`;
    case 'invalid_format':
      return empty ? 'à renseigner' : (FORMATS[x.format] ?? 'format non reconnu');
    case 'invalid_value':
      return empty ? 'à renseigner' : 'choix non reconnu';
    case 'unrecognized_keys':
      return `champ inconnu : ${(x.keys as string[]).join(', ')}`;
    case 'not_multiple_of':
      return `multiple de ${n(x.divisor)} attendu`;
    default:
      return 'valeur non reconnue';
  }
};
z.config({ localeError: french });

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** Trois défauts au plus dans la phrase ; la liste complète accompagne la réponse. */
export function refuse(e: z.ZodError, what = 'Saisie'): never {
  const said = [...new Set(e.issues.map((i) => (i.path.length ? `${fieldPath(i.path)} : ${i.message}` : i.message)))];
  throw invalid(
    `${e.issues[0]!.path.length ? '' : `${what} : `}${said.slice(0, 3).join(' ; ')}${said.length > 3 ? ` ; et ${plural(said.length - 3, 'autre')}` : ''}.`.replace(
      /^./,
      (c) => capital(c),
    ),
    e.issues.map((i) => ({ champ: i.path.join('.'), message: i.message })),
  );
}
