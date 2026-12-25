/**
 * Intitulés tirés d'une phrase du dossier : courts, complets à la lecture, et fidèles à ce que la phrase demande.
 * Un intitulé se lit seul dans une liste de tâches ou une matrice de conformité, loin de son chapitre d'origine.
 */
import { capitalize, lcFirst } from '@shared/format.ts';
import { normalize, truncate } from '../text.ts';
import { CODED } from './lexicon.ts';
import { durations } from './values.ts';
import { isInfinitive, isPresent, voiceOf } from './voice.ts';

const LEAD = /^(?:toutes les |tous les |l['’]|le |la |les |un |une |des |ce |cette |ces |chaque |tout |toute |toutes |tous )/i;
/** Sujets qui n'apportent rien à l'intitulé : l'action suffit. */
const GENERIC =
  /^(?:l['’]|la |le |les |cette |ce )?(?:future |nouvelle )?(?:solution|application(?: mobile)?|prestataire|titulaire|candidat|soumissionnaire|système|plateforme|outil|portail(?: web)?|technicien|utilisateur|fournisseur|personne|consultant|intervenant|candidat retenu|elle ou il|il ou elle|elle|il)s?$/i;
const FUTURE: [RegExp, string][] = [
  [/^joint\s/i, 'Joindre '],
  [/^précise\s/i, 'Préciser '],
  [/^indique\s/i, 'Indiquer '],
  [/^détaille\s/i, 'Détailler '],
  [/^décrit\s/i, 'Décrire '],
  [/^(?:présentera|présente)\s/i, 'Présenter '],
  [/^(?:fournira|fournit|remettra|remet)\s/i, 'Fournir '],
  [/^(?:assurera|assure)\s/i, 'Assurer '],
  [/^(?:organisera|organise)\s/i, 'Organiser '],
  [/^(?:désignera|désigne)\s/i, 'Désigner '],
  [/^(?:réalisera|réalise)\s/i, 'Réaliser '],
];
/** Futur de la troisième personne vers l'infinitif : « reprendra » → « reprendre », « maintiendra » → « maintenir ». */
const IRREGULAR: Record<string, string> = {
  sera: 'être',
  seront: 'être',
  aura: 'avoir',
  auront: 'avoir',
  fera: 'faire',
  feront: 'faire',
  ira: 'aller',
  iront: 'aller',
  devra: 'devoir',
  devront: 'devoir',
  pourra: 'pouvoir',
  pourront: 'pouvoir',
  verra: 'voir',
  verront: 'voir',
  enverra: 'envoyer',
  enverront: 'envoyer',
};
export const infinitive = (v: string): string =>
  IRREGULAR[v.toLowerCase()] ??
  v
    .replace(/^(.*[tv])iendr(?:a|ont)$/i, '$1enir')
    .replace(/^(.*)cevr(?:a|ont)$/i, '$1cevoir')
    .replace(/^(.*[dt]r)(?:a|ont)$/i, '$1e')
    .replace(/^(.*[eiu]r)(?:a|ont)$/i, '$1');
const FUTURE_FR = /(?<![\p{L}’'])(?!extra|infra|intra|ultra|caméra|opéra|entra\s+id(?![\p{L}]))[\p{L}]{2,}(?:e|i|d|t|v|u)r(?:a|ont)(?![\p{L}])/giu;
/** Intitulé court tiré de la phrase source : on garde l'action attendue, sans le « doit ». */
/** « La réservation et l'annulation » : le premier article tombé, le second tombe aussi, sauf dans « entre l'atelier et la gestion ». */
const paired = (s: string): string =>
  isInfinitive(normalize(s.match(/^[\p{L}]+/u)?.[0] ?? ''))
    ? s
    : s.replace(/^((?!.*(?<!\p{L})entre(?!\p{L}))[\p{L}\d()’' -]{2,64}?) et (?:l['’]|la |le |les |une? |des )/iu, '$1 et ');
/** Verbes au présent qui suivent « et » dans une phrase dont le premier verbe est passé à l'infinitif. */
const SECOND =
  /( et | puis )(désigne|organise|fournit|assure|remet|réalise|présente|propose|garantit|maintient|transmet|produit|livre|installe|forme|documente|prend|tient|rédige|planifie|teste|administre|supervise|signale|informe|respecte)(?= )/gi;
const TO_INFINITIVE: Record<string, string> = {
  fournit: 'fournir',
  remet: 'remettre',
  garantit: 'garantir',
  maintient: 'maintenir',
  transmet: 'transmettre',
  produit: 'produire',
  prend: 'prendre',
  tient: 'tenir',
};
/** Présent de la troisième personne vers l'infinitif, hors premier groupe : « prend » → « prendre ». */
const PRESENT_FORMS: Record<string, string> = {
  ...TO_INFINITIVE,
  choisit: 'choisir',
  saisit: 'saisir',
  remplit: 'remplir',
  finit: 'finir',
  réunit: 'réunir',
  enrichit: 'enrichir',
  convertit: 'convertir',
  répartit: 'répartir',
  écrit: 'écrire',
  décrit: 'décrire',
  inscrit: 'inscrire',
  souscrit: 'souscrire',
  lit: 'lire',
  voit: 'voir',
  détruit: 'détruire',
  réduit: 'réduire',
  introduit: 'introduire',
  reproduit: 'reproduire',
  obtient: 'obtenir',
  contient: 'contenir',
  intervient: 'intervenir',
  parvient: 'parvenir',
  prévient: 'prévenir',
  attend: 'attendre',
  étend: 'étendre',
  comprend: 'comprendre',
  entreprend: 'entreprendre',
  admet: 'admettre',
  émet: 'émettre',
  remédie: 'remédier',
  ouvre: 'ouvrir',
  couvre: 'couvrir',
  offre: 'offrir',
  découvre: 'découvrir',
  accueille: 'accueillir',
  recueille: 'recueillir',
  joint: 'joindre',
  poursuit: 'poursuivre',
  inclut: 'inclure',
  conclut: 'conclure',
  sert: 'servir',
  reprend: 'reprendre',
  met: 'mettre',
  établit: 'établir',
  définit: 'définir',
  conduit: 'conduire',
  rend: 'rendre',
  répond: 'répondre',
  suit: 'suivre',
  fait: 'faire',
  construit: 'construire',
  traduit: 'traduire',
  reçoit: 'recevoir',
  soumet: 'soumettre',
  permet: 'permettre',
  avertit: 'avertir',
  garantit: 'garantir',
};
/** « mène », « achève », « relève » reprennent un e ; « gère », « complète », « intègre » reprennent un é. */
const PLAIN_E =
  /^(?:(?:a|em|pro|sur|ra)?mèn|(?:par)?achèv|(?:re|en|sou|pré|é|sur)?lèv|pès|sèm|crèv|achèt|(?:dé|con|sur)?gèl|modèl|pèl|harcèl|démantèl)$/;
/** Présent de la troisième personne vers l'infinitif : « gère » → « gérer », « renouvelle » → « renouveler », « envoie » → « envoyer ». Rien quand la forme est inconnue. */
export function infinitiveOf(verb: string): string | null {
  const w = verb.toLowerCase(),
    known = PRESENT_FORMS[w];
  if (known) return known;
  // « agit » → « agir », « réagit » → « réagir ».
  if (/it$/.test(w) && isInfinitive(normalize(w.replace(/it$/, 'ir')))) return w.replace(/it$/, 'ir');
  if (!/e$/.test(w)) return null;
  const s = w.slice(0, -1),
    m = s.match(/^(.*)è([^aeiouyéèêà]{1,2}|gu|qu)$/);
  if (/(?:oi|ui)$/.test(s)) return `${s.slice(0, -1)}yer`;
  if (/(?:app|rapp|renouv|niv|morc|ép)ell$|jett$|étiquett$/.test(s)) return `${s.slice(0, -1)}er`;
  return m ? `${m[1]}${PLAIN_E.test(s) ? 'e' : 'é'}${m[2]}er` : `${w}r`;
}
/** « gérer les incidents et complète la base » : le second verbe suit le premier à l'infinitif. */
const also = (s: string): string =>
  s.replace(
    /(\set\s|\spuis\s)(\p{L}{4,})(?=\s(?:le|la|les|un|une|des|son|sa|ses|leur|leurs|en|au|aux|à|chaque|tout|toute)\s|\sl['’])/gu,
    (m, link: string, v: string) => {
      const inf = isPresent(normalize(v)) ? infinitiveOf(v) : null;
      return inf ? `${link}${inf}` : m;
    },
  );
/** Puce au présent sous un sujet laissé en suspens : « l'agent : consulte son dossier » → « Consulter son dossier ». */
export const toAction = (text: string): string => {
  const m = text.match(/^(\p{L}+)(\s.+)$/u),
    inf = m && isPresent(normalize(m[1]!)) ? infinitiveOf(m[1]!) : null;
  return inf ? `${capitalize(inf)}${m![2]}` : text;
};
/** « la conception, la réalisation, le déploiement et la garantie d'une solution » → « conception, réalisation, déploiement et garantie d'une solution ». */
export const listed = (s: string): string => {
  const m = s.match(/^(?:l['’]|la |le |les |de |d['’])?[\p{L}’'-]+(?:(?:, | et )(?:l['’]|la |le |les )[\p{L}’'-]+){1,6}/iu);
  return m
    ? m[0].replace(/^(?:l['’]|la |le |les |de |d['’])/i, '').replace(/(, | et )(?:l['’]|la |le |les )/giu, '$1') + s.slice(m[0].length)
    : s.replace(/^(?:l['’]|la |le |les |de |d['’])/i, '');
};
/** Repère du dossier gardé devant l'intitulé : « EF-06 : disposer d'une file de travail triée ». Condition gardée elle aussi : « Si le titulaire sous-traite : demander l'agrément ». */
export function headline(source: string): string {
  // « Il est attendu du titulaire qu'il corrige toute anomalie » : l'impersonnel tombe, l'action reste.
  const told = source.match(
      /^il est (?:attendu|demandé|exigé|prévu|convenu|requis)\s(?:du |de la part du |de l['’]|au |à l['’])\s?(?:titulaire|prestataire|candidat|fournisseur|attributaire)\s(?:(?:de |d['’])(.+)|qu['’](?:il|elle)\s(.+))$/i,
    ),
    text = told ? (told[1] ? capitalize(told[1]) : `Le titulaire ${told[2]}`) : source;
  const code = text.match(CODED),
    when = !code && text.match(/^((?:si|s['’](?=ils?\s)|lorsqu[e’']|quand|en cas d[e’']|dès qu[e’'])\s?[^,:;]{4,140}),\s+(.{12,})$/i);
  if (code) return truncate(`${code[0].replace(/\s*[:.)–-]\s*$/, '')} : ${lcFirst(bareHeadline(text.slice(code[0].length)))}`, 112);
  if (when) {
    const cond = capitalize(when[1]!),
      act = lcFirst(bareHeadline(capitalize(when[2]!)).replace(/^En (?=\p{L}+(?:er|ir|re)\s)/u, ''));
    // Une condition longue passe derrière ce qu'elle déclenche : coupé, l'intitulé garde la conséquence.
    // « C'est ce dernier qui présente le certificat » ne se comprend qu'après sa condition.
    if (/^(?:c['’]est|ce dernier|cette dernière|ils?|elles?|celui-ci|celle-ci|ceux-ci|son|sa|ses|leurs?)(?!\p{L})/iu.test(act))
      return truncate(`${cond}, ${act}`, 118);
    return cond.length > 48
      ? act.endsWith('…')
        ? capitalize(act)
        : truncate(`${capitalize(act)}, ${lcFirst(cond)}`, 112)
      : truncate(`${cond} : ${act.replace(/…$/, '')}`, 112);
  }
  return bareHeadline(text);
}
function bareHeadline(text: string): string {
  // « Il faut donc trois semaines de recouvrement », « il faudra aussi qu'elle documente ce qu'elle fait » : la demande suffit.
  const need = text.match(
    /^il\s(?:nous\s|lui\s|leur\s)?(?:faut|faudra|faudrait)\s(?:aussi\s|donc\s|également\s|ainsi\s)?(?:qu(?:e\s|['’])(?:ils?|elles?|la personne|le consultant|le titulaire|le prestataire)\s(\p{L}+)(\s.+)|(.{8,}))$/iu,
  );
  if (need) {
    const inf = need[1] ? infinitiveOf(need[1]) : null;
    if (inf || need[3]) return bareHeadline(capitalize(inf ? `${inf}${need[2]}` : need[3]!));
  }
  // « Le cas échéant, la déclaration de sous-traitance » : la condition passe derrière.
  const maybe = text.match(/^le cas échéant,\s(?:l['’]|la |le |les |une? |des )?(.{6,})$/iu);
  if (maybe) return capitalize(truncate(`${maybe[1]!.replace(/[.;,:\s]+$/, '')}, le cas échéant`, 96));
  // « Sauf pour les trois applications signalées, dont le prestataire assure aussi l'administration » : l'exception dit un travail.
  const save = text.match(
      /^sauf\s(?:pour|en ce qui concerne)\s(.{5,140}?),\sdont\s(?:le\s|la\s|l['’])\s?(?:prestataire|titulaire)\s(\p{L}+)\s(?:aussi\s|également\s)?([^(,;.]+)/iu,
    ),
    does = save && infinitiveOf(save[2]!);
  if (save && does)
    return capitalize(
      truncate(
        `${does} ${save[3]!.trim()} ${/^les\s/i.test(save[1]!) ? `des ${save[1]!.slice(4)}` : /^le\s/i.test(save[1]!) ? `du ${save[1]!.slice(3)}` : /^(?:la\s|l['’])/i.test(save[1]!) ? `de ${save[1]!}` : `de ${save[1]!}`}`,
        118,
      ),
    );
  let s = text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:dernière chose|autre point|à noter|pour info(?:rmation)?|petite précision|précision|rappel|nota?)\s?[:,]\s/i, '')
    .replace(/^(?:de |d['’])((?:ne pas |se |s['’]|en |y |lui |leur |les? |la )?\p{L}+(?:er|ir|re|oir)(?!\p{L}).*)$/iu, (_m, act: string) =>
      act.replace(/(\set|,)\s(?:de\s|d['’])(?=(?:ne pas |se |s['’]|en |y |lui |leur |les? |la )?\p{L}+(?:er|ir|re|oir)(?!\p{L}))/giu, '$1 '),
    )
    .replace(/^(?:et\s)?(?:merci\sde|veuillez|prière\sde|vous\svoudrez\sbien)\s(?:bien\svouloir\s)?/i, '')
    .replace(/(?<=\s)(\d{1,2})h(?:00)?(?=[\s,.;)]|$)/g, '$1 h')
    .replace(/(?<=\s)(\d{1,2})h([0-5]\d)(?=[\s,.;)]|$)/g, '$1 h $2');
  if (s.includes(' | ')) return rowTitle(s);
  // « Il est entendu que les changements standards, dont la liste sera arrêtée plus tard, sont compris » : l'annonce et l'incise tombent, le sujet garde son verbe.
  s = s
    .replace(/^il est (?:entendu|précisé|rappelé|convenu|noté|bien entendu)\s(?:ici\s)?qu(?:e\s|['’])/i, '')
    .replace(
      /^((?:l['’]|la |le |les |un |une |des |chaque |tout |toute |tous les |toutes les )?[^,;:]{3,70}),\s(?:dont|qui|que|auquel|à laquelle|auxquels|lequel|laquelle|avec|sans|y compris|notamment)\s[^;:]{5,200}?,\s(?=(?:est|sont|sera|seront|doit|doivent|devra|devront|a|ont|reste(?:nt)?|fait|font)\s)/iu,
      '$1 ',
    );
  // « La qualification n'est pas demandée à ce stade, mais elle sera regardée favorablement » : c'est un souhait.
  const still = s.match(
    /^(?:l['’]|la |le |les )?([^,;:]{3,70}?)\s(?:n['’]est|ne sont|n['’]était)\spas\s[^,;]{3,60},?\smais\s(?:il|elle|ils|elles)\s(?:sera|seront|serait|seraient|est|sont)\s(.{4,90})$/i,
  );
  if (still) return capitalize(truncate(`${still[1]!} : ${still[2]!.replace(/[.;,:\s]+$/, '')}`, 96));
  const content = s.match(
      /^(?:il|elle|ce document|le mémoire[^,]{0,30}?|l['’]offre|la réponse|le dossier de réponse|le (?:marché|contrat)|la (?:prestation|mission))\s(?:comporte|comprend|contient|inclut|comportera|comprendra|contiendra)\s+(.+)$/i,
    ),
    cap = s.match(
      /^(.{3,60}?)\sne\s(?:dépassent?\spas|excèdent?\spas|doi(?:t|vent)\spas\s(?:dépasser|excéder)|peu(?:t|vent)\s(?:dépasser|excéder))\s(\d[\d\s]*(?:[.,]\d+)?\s?\S+)/i,
    ),
    wish = s.match(/^(?:la possibilité|le fait) (?:de |d['’])(.+?)\s(?:serait|est|sera)\s(?:un plus|un atout|appréciée?|souhaitée?|souhaitable)/i);
  if (content) {
    const what = content[1]!.replace(/^(?:obligatoirement|notamment|au minimum|au moins)\s+/i, '').replace(/[.;\s]+$/, '');
    // « L'offre comprend une garantie de 12 mois » : l'objet suffit. « Le mémoire comporte 40 pages au plus » : la limite porte sur le mémoire.
    if (/^\d+ pages?/i.test(what))
      return capitalize(`${s.match(/^(?:l['’]|le |la )?([\p{L} ]+?)\s(?:comporte|comprend|contient)/iu)?.[1] ?? 'Réponse'} : ${what}`);
    return capitalize(
      truncate(/^une?\s[^,;]{4,80}$/i.test(what) && !/\set\s/.test(what) ? what.replace(/^une?\s/i, '') : `Contenu attendu : ${what}`, 110),
    );
  }
  if (cap) return capitalize(`${cap[1]!.replace(LEAD, '')} : ${cap[2]!.replace(/[.,;:]+$/, '')} au plus`);
  if (wish) return capitalize(truncate(wish[1]!, 96));
  const owed =
    s.match(
      /^il\s(?:appartient|appartiendra|incombe|incombera|revient|reviendra)\s(?:au |à l['’]|à la |aux )\s?[\p{L}]+\s(?:de |d['’])(.+)$/iu,
    )?.[1] ??
    s.match(
      /^(?:le |la |l['’]|les )?(?:titulaire|prestataire|candidat|fournisseur|soumissionnaire)s?\s(?:est|sont|a|ont)\s(?:chargée?s?\s(?:de |d['’]|du |des )|(?:en )?charge\s(?:de |d['’]|du |des )|pour mission\s(?:de |d['’]))\s?(.+)$/iu,
    )?.[1] ??
    s.match(/^(?!(?:la|le|les)\s(?:solution|visite))[^,:;]{3,60}?\spourr(?:a|ont)\s([a-zà-ÿ]{3,}(?:er|ir|re)\s.{6,})$/i)?.[1];
  if (owed) return capitalize(truncate(owed.replace(LEAD, '').replace(/[.;,:\s]+$/, ''), 96));
  const acts = s.match(
      /^(?:le |la |l['’]|les )?(?:titulaire|prestataire|candidat|fournisseur|soumissionnaire)(?:\s(?:retenu|désigné|choisi))?\s(?:en\s|y\s)?(s['’]|se\s|nous\s|lui\s|leur\s)?([a-zà-ÿ]{3,})(,?\s.+)$/i,
    ),
    verb0 = acts?.[2]?.toLowerCase();
  if (
    acts &&
    verb0 &&
    !/^(?:qui|que|dont|sera|devra|doit|aura|pourra|est|joint|précise|indique|détaille|décrit|présente|fournit|remet|assure|organise|désigne|réalise|perçoit|reçoit|bénéficie|touche|dispose|facture)$/.test(
      verb0,
    ) &&
    !/r(?:a|ont)$/.test(verb0)
  ) {
    const inf = infinitiveOf(verb0);
    if (inf) return capitalize(truncate(`${acts[1] ?? ''}${inf}${also(acts[3]!.replace(/^,\s[^,]{3,90},\s/, ' '))}`.replace(/[.;,:\s]+$/, ''), 96));
  }
  s = s
    .replace(/\s+(?:est|sont)\s+(?:attendue?s?|exigée?s?)\s*:/i, ' :')
    .replace(
      /^Il serait (?:apprécié|souhaitable|préférable|souhaité) que .{3,40}? (?:propose|offre|permette|intègre|dispose de|comporte)\s+(?:une?\s|des\s|la\s|le\s|les\s)?/i,
      '',
    );
  const cut = s.match(
    /^(.{2,90}?)\s+(?:doit|doivent|devra|devront)\s+(?:(?:obligatoirement|également|toutefois|aussi|donc|ainsi|notamment|impérativement|néanmoins|cependant|en outre|par ailleurs|systématiquement|nécessairement|ensuite|alors)\s+)*(.+)$/i,
  );
  if (cut) {
    // « Chaque matin, le technicien doit retrouver… » : le complément de temps passe derrière.
    const when = cut[1]!.match(/^((?:chaque|tous les|toutes les|dès|lors d|pendant|avant|après|à|au|en)\s[^,]{3,40}),\s(.{3,})$/i),
      negative = /\s(?:ne|n['’])$/i.test(cut[1]!),
      subject = (when?.[2] ?? cut[1]!).replace(/\s+(?:ne|n['’])$/i, ''),
      rest = cut[2]!,
      bare = capitalize(paired(subject.replace(LEAD, '')));
    const allow =
      rest.match(/^permettre (?:de |d['’])(.*)$/i) ??
      rest.match(
        /^permettre (?:au |aux |à la |à l['’]|à (?:chaque |tout |toute |un |une |son |sa |ses )?)[^,]{2,80}?\s(?:de |d['’])(?=(?:ne pas |se |s['’]|y |en |leur |lui |le |la |les |l['’])?[a-zà-ÿ]+(?:er|ir|re|oir)(?![a-zà-ÿ]))(.*)$/i,
      );
    if (negative) s = /^aucune?\s/i.test(subject) ? `${subject} ${rest.replace(/^(?:être|avoir)\s+/i, '')}` : `${bare} : ne ${rest}`;
    else if (allow && allow[1]!.length > 12)
      s = allow[1]!.replace(
        /(^|,|\set)\s*(?:de\s+|d['’])(?=(?:se |s['’]|y |en |leur |lui |le |la |les |l['’])?[a-zà-ÿ]+(?:er|ir|re)\b)/gi,
        (_m, sep: string) => (sep ? `${sep} ` : ''),
      );
    else if (/^être\s/i.test(rest))
      s = `${bare} : ${rest
        .replace(/^être\s+/i, '')
        .replace(/^(?:d['’](?=au moins|au plus)|de (?=\d))/i, '')
        .replace(/^([^,]{3,40}),\s[^,]{3,70},\s(?=(?:de |d['’]|du |des |à |au |aux |par |en )\S)/, '$1 ')}`;
    else if (/^pouvoir\s/i.test(rest)) s = rest.replace(/^pouvoir\s+/i, '');
    else s = GENERIC.test(subject) || (rest.length > 70 && subject.length > 45) ? rest : `${bare} : ${rest}`;
  } else {
    const will = s.match(/^(.{3,60}?)\s+(?:sera|seront)\s+(.+)$/i);
    const verb = !will ? [...s.matchAll(FUTURE_FR)][0] : null,
      who = verb ? s.slice(0, verb.index).trim() : '';
    if (verb && who.length > 1 && who.length < 60 && !/[,;:]/.test(who) && !/\s(?:et|ou|mais|puis)$/i.test(who)) {
      const own = who.match(/^(.{3,}?)\s(se|s['’]|y|en|leur|lui)$/i);
      if (own) {
        const act = s.slice(verb.index).replace(FUTURE_FR, (v) => infinitive(v));
        return capitalize(
          truncate(`${capitalize(own[1]!.replace(/^(?:l['’]|la |le |les )/i, ''))} : ${own[2]} ${act}`.replace(/[.;,:\s]+$/, ''), 96),
        );
      }
      const denied = /\s(?:ne|n['’])$/i.test(who) && s.slice(verb.index).match(/^(\p{L}+)\s(pas|plus|jamais)\s(.+)$/u);
      if (denied)
        return capitalize(
          truncate(
            `${capitalize(who.replace(/\s(?:ne|n['’])$/i, '').replace(LEAD, ''))} : ne ${denied[2]} ${infinitive(denied[1]!)} ${denied[3]}`.replace(
              /[.;,:\s]+$/,
              '',
            ),
            96,
          ),
        );
      const rest = s.slice(verb.index).replace(FUTURE_FR, (v) => infinitive(v));
      s = GENERIC.test(who) ? rest : `${capitalize(who.replace(LEAD, ''))} : ${rest}`;
    } else if (will && /\sne$/i.test(will[1]!)) {
      const subject = will[1]!.replace(/\s+ne$/i, '');
      s = /^aucune?\s/i.test(subject)
        ? `${subject} ${will[2]!}`
        : `${capitalize(subject.replace(LEAD, ''))} : non ${will[2]!.replace(/^pas\s+/i, '')}`;
    } else if (will) s = `${capitalize(paired(will[1]!.replace(LEAD, '').replace(/[,\s]+$/, '')))} : ${will[2]!}`;
    else {
      const before = s;
      // « Le titulaire est rémunéré au mois », « le titulaire n'intervient pas sans accord » : sans son sujet, la phrase ne se lit plus.
      s = s.replace(
        /^(?:le\s(?:prestataire|titulaire|candidat)(?:\s(?:retenu|désigné|choisi))?)\s+(?!(?:retenu|désigné|choisi|qui|que|dont|auquel|est|sera|a|n['’]\p{L}+|ne|perçoit|reçoit|bénéficie|touche|dispose|facture)\s)/iu,
        '',
      );
      for (const [re, to] of FUTURE) s = s.replace(re, to);
      if (s !== before) s = s.replace(SECOND, (_m, link: string, v: string) => link + (infinitiveOf(v) ?? v));
      s = s
        .replace(/^(?:Le projet|La mission|La démarche)\s+vise\s+à\s+(.*)$/i, (_m, r: string) =>
          r.replace(/ et à (?=[a-zà-ÿ]+(?:er|ir|re)\b)/gi, ' et '),
        )
        .replace(
          /\s+(?:est|sont)\s+(?:exigée?s?|obligatoires?|requise?s?|attendue?s?|à la charge d[ue] (?:prestataire|titulaire|candidat))(?=[\s.,;]|$)/i,
          '',
        );
      // L'article ne tombe que si la phrase a été réduite à un groupe nominal ou à une action.
      if (s !== before || !voiceOf(normalize(s), [], s))
        s = paired(/^(?:une?|des)\s/i.test(s) ? s.replace(LEAD, '').replace(/ et (?:une?|des) /i, ' et ') : s.replace(LEAD, ''));
    }
  }
  const head = s.indexOf(' : '),
    from = head > 0 && head < 60 ? head + 3 : 0;
  // « Donner à chaque agent, à son chef de centre… une vision unique » : un complément énuméré ne ferme pas la phrase, sauf si elle dit déjà l'essentiel.
  const tail = s.slice(from),
    stop = [...tail.matchAll(/[;:.](?:\s|$)|,\s+(puis|avec|classées?|ainsi|afin|dont|et|sans|sous|à|hors|annexes|conformément)\s/g)].find(
      (m) =>
        !(m[0].startsWith('.') && /(?:^|[\s(])(?:MM?|Mmes?|Mlles?|Dr|Me|St|Ste)$/.test(tail.slice(0, m.index))) &&
        (m[1] !== 'à' || m.index > 42 || /^,\s+à\s(?:la\s|les\s|l['’]|en\s|y\s|se\s|s['’])?\p{L}+(?:er|ir|re)\s/u.test(tail.slice(m.index))),
    ),
    first = s.slice(0, from) + (stop ? tail.slice(0, stop.index) : tail);
  return capitalize(truncate((first.length > 18 ? first : s).replace(/[.;,:\s]+$/, ''), 96));
}

/** « La dictée vocale est hors périmètre » → « Dictée vocale ». Le motif de l'exclusion reste devant, pour que l'intitulé se lise seul. */
export function exclusionTitle(
  text: string,
  /** Le client dit s'en charger : « nous fournissons les postes et les accès ». */ given = false,
): string {
  const gift =
    given &&
    (text.match(/\smet(?:tent|tons|tra|tront|trons)?\s(?!à\s)(.{3,80}?)\sà\s(?:la\s)?disposition/i)?.[1] ??
      text.match(
        /\s(?:fourni(?:t|ssent|ssons|ra|ront|rons)|conserve(?:nt|ra|ront)?|garde(?:nt|ra|ront|ons)?|pren(?:d|nent|ons|dra|dront|drons)\s(?:à\s(?:sa|leur|notre)\scharge|en\scharge)|met(?:tent|tons|tra|tront|trons)?\sà\s(?:la\s)?disposition(?:\s(?:du|de l['’]|des)\s?(?:titulaire|prestataire|candidats?|intervenants?|équipes?))?|chargeons\s(?:de|du|des)|occupons\s(?:de|du|des))\s(.+?)[.;:\s]*$/i,
      )?.[1]);
  if (gift) return capitalize(truncate(`À la charge du client : ${lcFirst(gift.replace(LEAD, ''))}`, 110));
  const s = text
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^(?:dernière chose|autre point|à noter|pour info(?:rmation)?|petite précision|précision|rappel|nota?)\s?[:,]\s/i, '')
      .replace(
        /^nous\s(?:vous\s)?(?:remettrons|remettons|fournirons|fournissons|transmettrons|enverrons|donnerons)\s(?:des\s|les?\s|la\s|une?\s|l['’])?/i,
        '',
      )
      .replace(/^(?:hors\s(?:du\s)?périmètre|exclusions?|exclue?s?|non\s(?:inclus|compris|demandé|prévu|couvert)e?s?)\s?:\s*/i, '')
      .replace(/[.;:\s]+$/, ''),
    theirs =
      /à\snotre\scharge|(?:à la charge|sous la responsabilité|du ressort)\s(?:de |du |de la |des |de l['’])|\spar\s(?:le |la |les |l['’])/i.test(s) &&
      !/à la charge (?:du |de l['’]|des )\s?(?:titulaire|prestataire|candidat)/i.test(s);
  // « Le client ne souhaite pas d'astreinte », « il n'est prévu ni astreinte ni permanence », « le titulaire est dispensé de toute astreinte ».
  const bare =
    s.match(/^pas\s(?:de\s|d['’])(.+?)\s(?:à\s(?:prévoir|chiffrer|fournir)|demandée?s?|attendue?s?|prévue?s?)$/i)?.[1] ??
    (/\s(?:n['’](?:est|était)|ne\s(?:sont|sera|seront))\sni\s\p{L}+[ée]e?s?\sni\s/iu.test(s)
      ? undefined
      : s.match(/\s(?:n['’]|ne\s)[\p{L}]+(?:\s\p{L}+)?\s(?:pas\s(?:de\s|d['’])|ni\s|aucune?\s)(.+)$/iu)?.[1]) ??
    s.match(/\sdispensée?s?\s(?:de\s|d['’])(?:toute?\s|l['’]|la\s|le\s)?(.+)$/i)?.[1] ??
    s.match(
      /^il\s(?:n['’]est|ne\ssera)\spas\s\p{L}+\s(?:au\s\p{L}+\s)?(?:de\s|d['’])(?:assurer\s|prévoir\s|fournir\s|réaliser\s)?(?:une?\s|la\s|le\s|l['’]|les\s|de\s|d['’])?(.+)$/iu,
    )?.[1] ??
    s.match(/\sn['’](?:a|ont|aura|auront)\spas\sà\s\p{L}+\s(?:de\s|d['’]|la\s|l['’]|le\s|les\s|une?\s)?(.+)$/iu)?.[1];
  const what =
    bare ??
    s.match(/^(.+?)\s(?:n['’](?:est|était)|ne\s(?:sont|sera|seront))\sni\s/i)?.[1] ??
    s.match(/^(.+?)\sne\s(?:nous\s|m['’])?(?:intéresse|concerne)(?:nt|ra|ront)?\spas/i)?.[1] ??
    s.match(/^aucune?\s(.+?)\s(?:n['’]est|ne sera|ne sont|n['’]a été|ne doit|ne devra)\s/i)?.[1] ??
    s.match(
      /^(?:le |la |l['’])?(?:titulaire|prestataire|candidat|fournisseur)s?\s(?:n['’]|ne\s)[\p{L}]+\s(?:pas|plus)\s(?:en charge\s|à\s|de\s)?(.+)$/iu,
    )?.[1] ??
    s.match(
      /^(.+?)\s(?:est|sont|reste(?:nt|ra|ront)?|sera|seront|demeure(?:nt|ra|ront)?|n['’]est|n['’]était|ne\s(?:sont|sera|seront|fait|font|fera|feront|relèvent?|relèvera)|n['’](?:entre|entrent|entrera)|fait|font|fera|feront)\s/i,
    )?.[1] ??
    s;
  return capitalize(
    truncate(`${theirs ? 'À la charge du client' : 'Hors périmètre'} : ${lcFirst(paired(what.replace(LEAD, '')).replace(/[\s,;:]+$/, ''))}`, 110),
  );
}

/** Ligne d'un tableau d'engagements : « Bloquante : prise en charge 30 minutes, rétablissement 4 heures ». */
export function serviceTitle(row: string): string {
  const cells = row.split(' | ').map((c) => {
      const k = c.indexOf(' : ');
      return k > 0 && k < 40 ? { head: c.slice(0, k), value: c.slice(k + 3) } : { head: '', value: c };
    }),
    measured = cells.slice(1).filter((c) => durations(normalize(c.value)).length || /\d\s*%/.test(c.value));
  if (!measured.length || !measured.every((c) => c.head))
    return truncate(
      cells
        .map((c) => c.value)
        .slice(0, 3)
        .join(', '),
      100,
    );
  // « A », « Bloquante », « P1 » ne se comprennent qu'avec leur colonne : « Classe A », « Gravité bloquante ».
  const key =
    cells[0]!.head &&
    /^(?:classe|niveau|gravite|severite|criticite|priorite|categorie|type|zone|lot|profil|palier)\b/.test(normalize(cells[0]!.head)) &&
    cells[0]!.value.split(' ').length < 3 &&
    !/^(?:incidents?|demandes?|anomalies?|arrets?|pannes?|changements?|defauts?)\b/.test(normalize(cells[0]!.value)) &&
    !normalize(cells[0]!.value).startsWith(normalize(cells[0]!.head).split(' ')[0]!)
      ? `${cells[0]!.head.replace(/\s(?:de\s|d['’]|du\s|des\s).*$/i, '')} ${/^[A-Z\d]{1,3}$/.test(cells[0]!.value) ? cells[0]!.value : lcFirst(cells[0]!.value)}`
      : cells[0]!.value;
  // « Engagement : Prise en charge | Délai : 15 minutes » : la colonne de la mesure ne dit rien, celle de l'engagement dit tout.
  const only =
    measured.length === 1 &&
    /^(?:delais?|cibles?|valeurs?|seuils?|objectifs?|durees?|engagements?|niveaux?|taux|temps|attendus?|maximums?)\b/.test(
      normalize(measured[0]!.head),
    )
      ? cells
          .slice(1)
          .find(
            (c) =>
              c !== measured[0] &&
              c.value.trim().length > 3 &&
              !/\d/.test(c.value) &&
              !/^(?:sans objet|neant|aucune?|non applicable|non precise)\b/.test(normalize(c.value)) &&
              !/^(?:penalites?|sanctions?|commentaires?|observations?|remarques?)\b/.test(normalize(c.head)),
          )
      : null;
  if (only) return truncate(`${capitalize(key)} : ${lcFirst(only.value)} ${measured[0]!.value}`, 110);
  // « Délais maximaux, prise en charge » : le groupe de colonnes tombe, la mesure reste.
  return truncate(
    `${capitalize(key)} : ${measured
      .slice(0, 2)
      .map((c) => `${lcFirst(c.head.replace(/^.{3,40}, (?=\p{L})|^\p{L}[\p{Ll} ]{3,40} (?=\p{Lu}\p{Ll})/u, ''))} ${c.value}`)
      .join(', ')}`,
    110,
  );
}

/** Colonnes dont le nom, mis devant la valeur, dit ce qu'est la ligne : « Application Cléantis », « Interface Civitas RH ». */
const KIND =
  /^(?:applications?|interfaces?|sites?|serveurs?|modules?|composants?|environnements?|systemes?|outils?|lots?|phases?|jalons?|etapes?|logiciels?|services?|bases?|flux|profils?|roles?|processus|classes?|zones?|niveaux?)$/;
/** Ligne d'un tableau sans verbe : « Application : Cléantis | Usage : Dossier patient | Classe : A » → « Application Cléantis : dossier patient, classe A ». */
export function rowTitle(
  row: string,
  /** Ce que la ligne nomme, quand la phrase d'annonce le dit : « les interfaces suivantes ». */ noun = '',
): string {
  const cells = row
      .split(' | ')
      .map((c) => {
        const k = c.indexOf(' : ');
        return k > 0 && k < 60 ? { head: c.slice(0, k).trim(), value: c.slice(k + 3).trim() } : { head: '', value: c.trim() };
      })
      .filter((c) => c.value && !/^[-–—/.]$/.test(c.value)),
    first = cells[0];
  if (!first) return truncate(row, 96);
  const kind = noun || (KIND.test(normalize(first.head)) && first.value.split(' ').length < 6 ? first.head : ''),
    one = capitalize(kind.toLowerCase()).replace(/(?<=[^s])s$/, ''),
    own = kind && !normalize(first.value).includes(normalize(one).slice(0, 6));
  let out = capitalize(`${own ? `${one} ` : ''}${first.value}`.replace(/\s?\*+$/, '').replace(/[\s;,:.]+$/, '')),
    used = 0;
  for (const c of cells.slice(1)) {
    // Un code, une quantité, une échéance ne se comprennent qu'avec leur colonne.
    const bare = c.value.replace(/[\s;,:.]+$/, ''),
      head =
        c.head && c.head.length < 28 && !/^(?:observations?|remarques?|commentaires?|precisions?|details?)$/.test(normalize(c.head))
          ? lcFirst(c.head)
          : '',
      said = !head
        ? lcFirst(bare)
        : /^\d[\d\s.,\u00a0\u202f]*$/.test(bare) && /s$/.test(head)
          ? `${bare} ${head}`
          : /^\d[\d\s.,\u00a0\u202f]*(?:To|Go|Po|Mo)$/.test(bare)
            ? `${bare} de ${head}`
            : bare.length < 4 || /^(?:\d|T0|J ?\+|S ?\+)/.test(bare)
              ? `${head} ${bare}`
              : lcFirst(bare),
      next = `${out}${used ? ', ' : ' : '}${said}`;
    if (next.length > 110) {
      if (!used) out = truncate(next, 110);
      break;
    }
    out = next;
    used++;
  }
  return truncate(out, 110);
}

const SEVERITY =
  /^((?:tr[eè]s\s)?(?:critiques?|bloquante?s?|majeure?s?|mineure?s?|importante?s?|urgente?s?|standards?|courante?s?|élevée?s?|moyenne?s?|faibles?|normale?s?|simples?|complexes?|internes?|externes?|quotidienne?s?|hebdomadaires?|mensuel(?:le)?s?|annuel(?:le)?s?|complète?s?|incrémentale?s?))\s?:\s?(.+)$/i;
/** Puce d'une liste imbriquée, lue avec celle qui l'annonce : « Correctifs de sécurité : », « critiques : sous 72 heures » → « Correctifs de sécurité critiques : sous 72 heures ». */
export function nested(parent: string, child: string): string {
  const up = capitalize(toAction(parent.replace(/^(?:l['’]|la |le |les |un |une |des )/i, '').trim())),
    t = child.replace(/[\s;,.]+$/, '').trim(),
    kind = t.match(SEVERITY),
    rest = t.match(/^autres?\s?:\s?(.+)$/i)?.[1];
  const said = kind
    ? `${up} ${lcFirst(kind[1]!)} : ${kind[2]!}`
    : rest
      ? `Autres ${lcFirst(up)} : ${rest}`
      : /^(?:de\s|d['’]|du\s|des\s|à\s|au\s|aux\s|pour\s|en\s|par\s|sur\s|avec\s|sans\s)/i.test(t)
        ? `${up} ${lcFirst(t)}`
        : `${up} : ${lcFirst(t)}`;
  return truncate(said, 112);
}

/** Un intitulé qui s'ouvre sur un renvoi (« En deçà, … », « Elle est prononcée… », « le groupe peut les visiter ») ne se comprend qu'avec le nom de son chapitre. */
const DANGLING =
  /^(?:(?:pendant|durant|au terme de|a l'issue de|a la fin de|lors de|apres|avant) (?:cette|ce|cet|ces) (?!(?:marche|contrat|consultation|date|jour)\b)[a-z]|(?:elles?|ils?|celles?-ci|ceux-ci|celui-ci|cela|ceci|ce dernier|cette derniere|ces derniere?s?|les autres|en deca|au-dela|a defaut|dans ce cas|le cas echeant|passe ce delai|dont|qui|leurs?|il en|y)\b|s'\s?(?:ils?|elles?)\b|(?:ces|cette|cet|ce) (?!(?:marche|consultation|document|contrat|cahier|reglement|mission|appel|dossier|projet|jour|lot|accord|besoin)s?\b)[a-z]|une? (?:valeur|taux|niveau|seuil|chiffre|duree|delai)s? (?:inferieur|superieur|de \d|plus|moins)|(?:(?:le|la|les|l'|un|une|des) ?)?[a-z' -]{2,30} (?:peut|peuvent|pourra|pourront|doit|doivent|devra|devront) (?:les |l'|leur |lui |y )[a-z]+(?:er|ir|re)\b|[a-z' ]{3,30} : (?:les |l'|leur |lui )[a-z]+(?:er|ir|re)\b)/;
/** Nom de chapitre sans sa numérotation ni sa parenthèse : « 3.6 Continuité d'activité » → « Continuité d'activité ». */
export const chapterName = (title: string | undefined | null): string => {
  const t = (title ?? '')
    .replace(/^\s*(?:(?:article|chapitre|section|partie|annexe)\s+)?(?:\d{1,2}|[IVX]{1,5}|[A-Za-z])(?:[.-]\d{1,2})*\s?[.):–-]?\s+(?=\p{L})/iu, '')
    .replace(/\s*\([^)]*\)\s*$/, '')
    .replace(/[\s:.;]+$/, '')
    .trim();
  return t.length > 60 ? '' : t.length > 4 && t === t.toUpperCase() ? capitalize(t.toLowerCase()) : t;
};
/** L'intitulé tel qu'il doit être lu hors de son chapitre. */
export function standalone(title: string, chapter: string): string {
  const n = normalize(title);
  if (!chapter || !DANGLING.test(n) || n.includes(normalize(chapter))) return title;
  return truncate(`${chapter} : ${lcFirst(title)}`, 118);
}
