/** Qui consulte, et pour quoi : le nom du client et l'intitulé du besoin, lus sur la page de garde, un en-tête de courriel ou une signature. Ce ne sont que des propositions, à confirmer par la personne qui ouvre l'affaire. */
import { capitalize } from '@shared/format.ts';
import { normalize, truncate } from '../text.ts';
import { hintOf, placeOf, rankOf } from './chapters.ts';
import type { SourcePassage } from './types.ts';

const UP = 'A-ZÀ-ÖØ-Þ',
  HEAD =
    "Service départemental d[’']incendie et de secours|SDIS|CHRU|CHU|CCAS|Centre (?:communal|intercommunal) d[’']action sociale|Groupement d[’']intérêt (?:public|économique)|Musée|Lycée|Collège|Rectorat|Académie|Préfecture|Opéra|Théâtre|Ville|Commune|Mairie|Communauté (?:d[’']agglomération|urbaine|de communes)|Métropole|Région|Département|Conseil (?:départemental|régional)|Établissement(?: public)?|Régie|Syndicat(?: mixte| intercommunal)?|Banque|Mutuelle|Coopérative|Groupe|Groupement(?: hospitalier)?|Société|Agence|Office|Centre (?:hospitalier|national|départemental|de gestion)|Hôpitaux|Hôpital|Université|Institut|Ministère|Chambre|Caisse|Port|Ateliers|Laiteries|Assurances|Habitat|Énergies|Fédération|Fondation|Association|Compagnie|Maison";
/** Une tête reconnue (ville, régie, banque…) suivie d'un nom propre. */
const ORGANISATION = new RegExp(
  `(?<![\\p{L}-])(?!(?:Région|Zone) (?:Azure|AWS|Amazon|GCP|Google|OCI|OVH|Cloud))(?:${HEAD})(?: (?:des |du |de la |de l[’']|de |d[’'])(?!(?:cette|ce|ces|notre|votre|son|sa|leur|la|le)\\b)\\p{Ll}{3,}){0,2}(?:(?: (?:de la|de l[’']|des|du|de|d[’']))? ?[${UP}][\\p{L}’'-]+)+`,
  'gu',
);
const HEAD_NORM = new RegExp(
  `^(?:l[ae]s? |l')?(?:${normalize(HEAD).replace(/\(\?: /g, '(?: ')}|cooperatives?|laboratoires?|etablissements|transports?|chu|sdis|sivom|smic\\w*)\\b`,
);
/** Vocabulaire d'une page de garde : une ligne qui ne tient que de lui ne nomme personne. */
const PAPER =
  /\b(?:marches?|cahier|reglement|appel d'offres|consultation|annexe|partie|procedure|date limite|remise des|dossier|version|sommaire|objet|lots?|prestations?|services? (?:informatique|de la commande)|direction|commande publique|acte d'engagement|confidentiel|document|page|titre)\b/;
const STREET = '(?:rue|avenue|av\\.|boulevard|bd|place|quai|route|chemin|allée|cours|impasse|square|parvis|esplanade|zone|za|zi|parc|cs|bp)',
  ADDRESS = new RegExp(`^([${UP}][\\p{L}\\d&.’' -]{2,60}?)\\s*[–,|-]\\s*\\d{1,4}(?:\\s?(?:bis|ter))?,?\\s+${STREET}\\b`, 'iu');
/** « Le pouvoir adjudicateur est le Service départemental … de l'Aubrelle (SDIS de l'Aubrelle), établissement public » : le dossier dit lui-même qui achète, et comment il s'abrège. */
const DECLARED =
  /(?:pouvoir adjudicateur|entité adjudicatrice|ma[iî]tre d[’']ouvrage|acheteur(?: public)?|organisme acheteur)\s(?:est|désigne)\s(?:l[’']\s?|la |le |les )?(\p{Lu}[^,.;()]{3,110}?)(?=\s\(|[,.;]|$)(?:\s\((?:ci-après\s)?(?:dénommée?\s)?[«“"]?\s?(?:l[’']\s?|la |le |les )?([^)»”"]{2,60}?)\s?[»”"]?\))?/iu;
/** « Dornac est une entreprise familiale », « la Sarvane est un syndicat mixte » : le dossier présente lui-même son auteur. */
const PRESENTED = new RegExp(
  `^(?:La |Le |L[’'])?([${UP}][\\p{L}&’'.-]*(?:\\s(?:de |du |des |de la |de l[’']|d[’']|et |& )?[${UP}][\\p{L}&’'.-]*){0,5})(?:\\s\\([^)]{2,20}\\))?\\s(?:est|sont)\\s(?:une?\\s|le\\s|la\\s|l['’])?(?:\\p{Ll}+\\s){0,3}?(?:entreprise|société|groupe|établissement|association|coopérative|mutuelle|syndicat|collectivité|opérateur|enseigne|PME|ETI|filiale|banque|fabricant|distributeur|assureur|bailleur|transporteur|industriel|éditeur|spécialiste|leader|acteur)(?!\\p{L})`,
  'u',
);
/** « RÉGIE DES EAUX DU PAYS DE MORVANE Établissement public… » : le nom en capitales ouvre la page de garde, même quand la suite est sur la même ligne. */
const SHOUTED = new RegExp(`^((?:[${UP}][${UP}’'-]*\\s+){1,12}[${UP}][${UP}’'-]+)(?=\\s+(?:[${UP}]\\p{Ll}|\\d|[–|-])|$)`, 'u');
const OPENS =
  /^(?:acheteur|pouvoir adjudicateur|entité adjudicatrice|ma[iî]tre d[’']ouvrage|nom du client|client|organisme|émetteur|société émettrice)(?: public)?\s?:\s*(.{3,90})$/i;

/** « LAITERIES COOPÉRATIVES DU VERNOIS » → « Laiteries coopératives du Vernois » : la casse des noms propres est reprise du reste du dossier. */
function lower(title: string, texts: readonly string[]): string {
  const seen = new Map<string, { up: number; low: number; form: string }>();
  for (const raw of texts) {
    if (raw === raw.toUpperCase()) continue;
    const t = raw.replace(/\S+@\S+|https?:\/\/\S+|www\.\S+/g, ' ');
    for (const m of t.matchAll(/(?<![\p{L}])(\p{L}{3,})/gu)) {
      const k = normalize(m[1]!),
        x = seen.get(k) ?? { up: 0, low: 0, form: m[1]! };
      if (/^\p{Lu}\p{Ll}/u.test(m[1]!)) {
        if (m.index > 0 && !/[.!?:]\s*$/.test(t.slice(0, m.index))) {
          x.up++;
          x.form = m[1]!;
        }
      } else x.low++;
      seen.set(k, x);
    }
  }
  const parts = title.toLowerCase().split(/(?<=[\s’'-])|(?=[\s’'-])/),
    last = parts.findLastIndex((w) => /\p{L}{3}/u.test(w));
  return capitalize(
    parts
      .map((w, i) => {
        const x = seen.get(normalize(w));
        return x && x.up > x.low ? x.form : i === last && !(x && x.low) ? capitalize(w) : w;
      })
      .join(''),
  );
}
/** « Laiteries Coopératives du Vernois (LCV) » : le sigle reprend les initiales du nom. */
const initials = (name: string, short: string): boolean => {
  const w = normalize(name)
    .split(/[^a-z0-9]+/)
    .filter((x) => x && !/^(?:de|du|des|la|le|les|l|d|et|en|a|au|aux)$/.test(x))
    .map((x) => x[0])
    .join('');
  return w.length > 1 && (w === normalize(short) || w.startsWith(normalize(short)));
};

export interface Buyer {
  name?: string;
  /** Façons dont le dossier le nomme, sur texte normalisé : nom complet, sigle, premier mot propre. */ aliases: string[];
}
export function buyerIn(passages: readonly SourcePassage[], known = ''): Buyer {
  const texts = passages.map((p) => p.text),
    votes = new Map<string, { name: string; score: number }>(),
    vote = (name: string, score: number) => {
      const clean = name
          .replace(/\s+/g, ' ')
          .replace(/[\s,.;:’'–-]+$/, '')
          .trim(),
        k = normalize(clean);
      if (k.length < 3 || k.length > 110) return;
      const x = votes.get(k) ?? { name: clean, score: 0 };
      x.score += score;
      if (x.name === x.name.toUpperCase() && clean !== clean.toUpperCase()) x.name = clean;
      votes.set(k, x);
    },
    shorts = new Map<string, string>();
  for (const t of texts) for (const m of t.matchAll(ORGANISATION)) vote(m[0], 1);
  /** Nombre de phrases où ce nom agit ou possède : « Sovérial fabrique », « les usines de Sovérial », « par Sovérial ». Un intitulé de projet répété en titre n'y suffit pas. */
  const saysOf = (n: string, own: string): number => {
    const word = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      acts = new RegExp(
        `(?:^|[.;:!?] )${word} (?:est|a|n'|se|s'|souhaite|recherche|lance|fournit|dispose|emploie|exploite|gere|refond|compte|met|prend|assure|reste|conserve|peut|demande|consulte|fabrique|utilise|attend|valide|designe|remet|garde|heberge|developpe|exerce|propose|[a-z]+(?:e|it|ent)) `,
      ),
      holds = new RegExp(`(?:\\b(?:de|chez|par|avec|pour|a|entre)|\\bd') ?${word}(?![a-z])`);
    return texts.filter((t) => t.trim() !== own && t.length > 60 && [acts, holds].some((re) => re.test(normalize(t)))).length;
  };
  const first = new Set<string>();
  for (const [i, p] of passages.entries()) {
    const t = p.text.trim(),
      said = t.match(OPENS)?.[1],
      near = t.match(ADDRESS)?.[1],
      opening = !first.has(p.versionId) || passages.slice(Math.max(0, i - 8), i).some((x) => x.versionId !== p.versionId) || i < 8;
    first.add(p.versionId);
    if (said && !PAPER.test(normalize(said))) vote(said, 60);
    const told = t.match(DECLARED);
    if (told && /^\p{Lu}/u.test(told[1]!) && !/^(?:représenté|chargé|tenu)/i.test(told[1]!)) {
      const name = told[1]!.replace(/[\s’',-]+$/, '');
      vote(name, 80);
      if (told[2] && /^\p{Lu}/u.test(told[2])) shorts.set(normalize(name), normalize(told[2]));
    }
    if (near && !PAPER.test(normalize(near)) && !/^\p{Ll}/u.test(near)) vote(near, 25);
    const shown = t.match(PRESENTED)?.[1];
    if (
      shown &&
      !PAPER.test(normalize(shown)) &&
      !BOILER.test(normalize(shown)) &&
      !/^(?:Il|Elle|Ce|Cette|Notre|Nous|Son|Sa)$/.test(shown.split(' ')[0]!)
    )
      vote(shown, 45);
    const loud = opening && t.length > 12 ? t.match(SHOUTED)?.[1] : undefined;
    if (loud && loud !== t && loud.length < 100 && HEAD_NORM.test(normalize(loud)) && !PAPER.test(normalize(loud))) vote(lower(loud, texts), 40);
    // « Régie des eaux du Pays de Morvane - Direction des systèmes d'information » : le service suit le nom.
    const unit = opening && p.kind !== 'tableau' ? t.match(/^(.{5,80}?)\s[–|-]\s(?:direction|service|département|DSI|pôle)\b/i)?.[1] : undefined;
    if (unit && /^\p{Lu}/u.test(unit) && HEAD_NORM.test(normalize(unit)) && !PAPER.test(normalize(unit)))
      vote(unit === unit.toUpperCase() ? lower(unit, texts) : unit, 42);
    // Page de garde en capitales.
    if (opening && t.length < 110 && t === t.toUpperCase() && HEAD_NORM.test(normalize(t)) && !PAPER.test(normalize(t))) vote(lower(t, texts), 40);
    // « Courtevaux Logistique » seul en tête du document, puis sujet de ses phrases : un nom sans mot de tête reconnu, que le dossier emploie comme celui du client.
    if (opening && p.kind !== 'tableau' && t.length < 60 && /^\p{Lu}/u.test(t) && !/[.;:!?\d@]/.test(t)) {
      const n = normalize(t);
      if (!PAPER.test(n) && !BOILER.test(n) && !HEAD_NORM.test(n) && n.split(' ').length < 6) {
        const again = saysOf(n, t);
        if (again > 1) vote(t === t.toUpperCase() ? lower(t, texts) : t, 20 + Math.min(20, again * 3));
      }
    }
    for (const m of t.matchAll(
      new RegExp(`((?:[${UP}][\\p{L}’'-]+)(?:\\s(?:de |du |des |de la |de l[’']|d[’']|et )?[\\p{L}’'-]+){1,7})\\s\\(([${UP}]{2,8})\\)`, 'gu'),
    )) {
      const name = m[1]!.replace(/^(?:Les?|La|L[’'])\s?/, '');
      if (initials(name, m[2]!) && texts.filter((x) => new RegExp(`\\b${m[2]}\\b`).test(x)).length > 2 && HEAD_NORM.test(normalize(name))) {
        vote(name, 20);
        shorts.set(normalize(name), normalize(m[2]!));
      }
    }
  }
  // Le nom propre, dégagé de son mot de tête, qui revient dans le dossier désigne mieux le client qu'une organisation citée une fois.
  for (const x of votes.values()) {
    const own = x.name.replace(new RegExp(`^(?:${HEAD})(?:\\s(?:de la |de l[’']|des |du |de |d[’'])?)`, 'u'), '').trim();
    if (own.length > 3 && own !== x.name && /^\p{Lu}/u.test(own)) {
      const seen = texts.filter((t) => t.includes(own)).length;
      x.score += Math.min(10, seen);
      if (/^Société\s/.test(x.name) && texts.some((t) => t.includes(own) && !t.includes(x.name))) x.name = own;
    }
  }
  const best = [...votes.values()].sort((a, b) => b.score - a.score || b.name.length - a.name.length)[0],
    name = best?.name,
    all = [name, known].filter((x): x is string => !!x && x.length > 2);
  // « L'Agglomération », « la Régie » : le dossier abrège souvent le nom en gardant sa majuscule.
  const text = texts.join(' \n '),
    short = (n: string): string[] =>
      normalize(n)
        .split(/[^a-z]+/)
        .filter(
          (w) =>
            w.length > 4 &&
            w !== 'service' &&
            [...text.matchAll(/(?:\b[Ll]a |\b[Ll]e |[LldD][’'])(\p{Lu}\p{Ll}{4,})(?!\p{L})/gu)].some((m) => normalize(m[1]!) === w),
        );
  // « SDIS de l'Aubrelle » s'écrit aussi « le SDIS » dans le corps du texte.
  const cap = (s: string | undefined): string[] => {
    const w = s?.match(/^([a-z]{3,8}) (?:de |du |d'|des |la |le )/)?.[1];
    return w && new RegExp(`(?<![\\p{L}])${w.toUpperCase()}(?![\\p{L}])`, 'u').test(text) ? [w] : [];
  };
  const own = all.flatMap((x) => {
    const n = normalize(x),
      w = n.split(' '),
      lead = w[0]!,
      s = shorts.get(n);
    return [n, ...short(x), ...(s ? [s, ...cap(s)] : []), ...cap(n), ...(lead.length > 3 && !HEAD_NORM.test(n) ? [lead] : [])];
  });
  return { ...(name ? { name } : {}), aliases: [...new Set(own)] };
}
export interface Contact {
  name: string;
  role?: string;
  email?: string;
  p: SourcePassage;
  s: string;
}
const PERSON = `(?:(?:M\\.|Mme|Mlle|Monsieur|Madame|Dr)\\s)?([${UP}][\\p{L}’'-]+(?:\\s(?:de |du |d[’']|le |la )?[${UP}][\\p{L}’'-]+){1,3})`,
  MAIL_AT = '([\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+)';
/** À qui s'adresser chez le client : « Claire Esnault, responsable des projets numériques (c.esnault@…) », ou l'expéditeur du courriel. */
export function contactsIn(passages: readonly SourcePassage[]): Contact[] {
  const out: Contact[] = [],
    put = (c: Contact) => {
      if (
        !out.some((x) => normalize(x.name) === normalize(c.name) || (c.email && x.email === c.email)) &&
        !/\b(?:titulaire|candidat|prestataire|nom|prenom)\b/.test(normalize(c.name))
      )
        out.push(c);
    };
  for (const [i, p] of passages.entries()) {
    const sent = p.text.match(new RegExp(`^De ?: ?${PERSON}\\s*[<\\[(]${MAIL_AT}[>\\])]`, 'u'));
    // La fonction de l'expéditeur suit son nom dans la signature.
    if (sent) {
      const at = passages.findIndex((x, k) => k > i && x.text.trim().startsWith(sent[1]!)),
        sign = at < 0 ? '' : passages[at]!.text.trim().slice(sent[1]!.length).trim() || (passages[at + 1]?.text.trim() ?? ''),
        role = sign.split(/\s[–|-]\s|\n/)[0]!.trim();
      put({
        name: sent[1]!,
        email: sent[2]!,
        ...(role.length > 4 && role.length < 60 && !/[\d@]/.test(role) && /^\p{L}/u.test(role) ? { role } : {}),
        p,
        s: p.text,
      });
    }
    for (const m of p.text.matchAll(
      new RegExp(`${PERSON}(?:,\\s([^,(;.@]{4,80}?))?\\s?[(,:]\\s?(?:courriel\\s?:\\s?|e-mail\\s?:\\s?|mél\\s?:\\s?)?${MAIL_AT}`, 'gu'),
    ))
      put({ name: m[1]!, ...(m[2] ? { role: m[2].trim() } : {}), email: m[3]!, p, s: m[0].replace(/^[(\s]+/, '') });
  }
  return out.slice(0, 4);
}
export const organisationIn = (texts: string[]): string | undefined =>
  buyerIn(texts.map((text, i) => ({ id: `t${i}`, versionId: 't', document: '', page: null, section: null, kind: 'texte', text }))).name;

const BOILER =
    /^(?:bonjour|bonsoir|madame|monsieur|cher|chere|mesdames|messieurs|a l'attention|de ?:|a ?:|cc ?:|cci ?:|envoye|date|tel|page|version|sommaire|table des matieres|confidentiel|ref|reference|consultation n|marche n|marche public|appel d'offres|procedure|date limite|direction|service|departement (?:informatique|achats)|reglement|cahier des|partie|article|chapitre|annexe|lot|dossier de consultation|demande de prix|document)\b|\d{2} \d{2} \d{2}|@|^\d+(?: ?(?:bis|ter))?,? (?:rue|avenue|quai|place|boulevard|allee|route|chemin|cours|impasse|esplanade|parvis)\b|^(?:groupement|pole|cellule|bureau|unite|ecole|mission|division) (?:des?|du|departementale?|regionale?|informatique|achats?)\b/,
  /** Ce qui s'achète : une ligne de couverture qui le dit nomme le besoin mieux que toute autre. */ NEED =
    /\b(?:conception|realisation|refonte|mise en (?:place|oeuvre|service)|maintenance|hebergement|infogerance|migration|acquisition|fourniture|deploiement|developpement|integration|modernisation|remplacement|evolutions?|creation|exploitation|externalisation|assistance|accompagnement|audit|application|logiciel|plateforme|portail|solution|outil|progiciel|site (?:web|internet)|infrastructure|supervision|sauvegardes?|securisation|tierce maintenance|tma)\b/;
/** Nom de la pièce devant l'intitulé : « Appel d'offres – », « Cahier des charges pour ». */
const PIECE_NAME =
  /^(?:appel d['’]offres(?: ouvert| restreint)?|consultation|cahier des charges(?: [a-zà-ÿ]+){0,2}|cahier des clauses[^–:-]{0,60}|expression (?:de|des|du) besoins?|note de cadrage|règlement de (?:la )?consultation|demande de (?:prix|propositions?|devis)|marché(?: public)?(?: de services)?|projet|rfp|rfq|rfi|dce)\s*(?:n°\s*\S+\s*)?(?:\s[-–]\s|\s?:\s|\s(?=pour\s|relatif|relative|portant\s))(?:pour (?:la |le |l['’]|les )?|relati(?:f|ve) (?:à la |à l['’]|au |aux )|portant sur (?:la |le |l['’]|les )?)?/i;
/** Intitulé du besoin : l'objet d'un courriel ou d'un marché, à défaut la première ligne de la page de garde qui en parle. */
export function subjectIn(passages: readonly SourcePassage[], buyer: string | undefined, aliases: readonly string[] = []): string | undefined {
  for (const p of passages.slice(0, 60)) {
    const m = p.text.match(
      /^(?:objet(?: d(?:u marché|e la consultation|e l['’]appel d['’]offres))?|intitulé(?: du marché)?)\s?:\s*(.{8,200})$/i,
    )?.[1];
    if (!m) continue;
    const s = m
      .replace(/^(?:(?:TR|RE|RÉ|FW|FWD)\s?:\s*)+/i, '')
      .replace(/^(?:demande de prix|consultation|appel d['’]offres|demande de (?:devis|proposition))\s*(?:n°\s*\S+\s*)?[-–:]\s*/i, '')
      .replace(/\s*[-–,]\s*(?:retour|réponse|réponses|offres?)\s(?:attendue?s?|souhaitée?s?|avant|à remettre)\b.*$/i, '')
      .replace(/[.\s]+$/, '');
    if (s.length > 7) return capitalize(s.slice(0, 160));
  }
  const own = buyer ? normalize(buyer) : null;
  // « Appel d'offres – Refonte de l'intranet » : le nom de la pièce tombe, le besoin reste. Un titre de chapitre (« Situation actuelle ») n'en est pas un.
  const starts = [...new Set(passages.map((p) => p.versionId))].flatMap((v) => passages.filter((p) => p.versionId === v).slice(0, 25)),
    covers = [...starts.filter((p) => p.kind === 'texte' && NEED.test(normalize(p.text))), ...passages.slice(0, 25)];
  for (const p of covers) {
    const whole = p.text.trim(),
      t = whole.replace(PIECE_NAME, '').trim(),
      n = normalize(t);
    if (p.kind === 'tableau' || p.kind === 'liste' || t.length < 9 || whole.length > 200 || /[.;:,]$/.test(t)) continue;
    if (
      BOILER.test(n) ||
      (own && (n === own || n.startsWith(own))) ||
      aliases.includes(n) ||
      (rankOf(whole) >= 2 && rankOf(whole) < 6) ||
      (p.kind === 'titre' &&
        t === whole &&
        (hintOf(n) === 'contexte' || hintOf(n) === 'critere' || hintOf(n) === 'planning' || (placeOf(n) !== null && n.split(' ').length < 5)))
    )
      continue;
    return truncate(capitalize(t), 160);
  }
  const object = passages
    .slice(0, 60)
    .map(
      (p) =>
        p.text.match(/(?:a|ont) pour objet\s(?:de\s|d['’])?(.{12,220}?)(?:\.|;|$)/i)?.[1] ??
        p.text.match(/(?:consultation|marché|présente?)\s(?:porte|portent)\ssur\s(.{12,220}?)(?:\.|;|$)/i)?.[1],
    )
    .find(Boolean);
  if (object)
    return truncate(
      capitalize(
        object
          .replace(/^(?:l['’]|la |le |les )/i, '')
          .replace(/\set\s(?:l['’]|la |le |les )/i, ' et ')
          .replace(
            buyer ? new RegExp(`\\s(?:de la|de l[’']|du|des|de|d[’'])\\s?${buyer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i') : /$^/,
            '',
          ),
      ),
      150,
    );
  return passages.find((p) => p.kind !== 'tableau' && p.text.length > 8 && p.text.length < 120)?.text;
}
