/** Travail de chaque agent sans modèle de langage. Il passe par les mêmes outils que le modèle, laisse les mêmes traces, et donne un résultat même sans clé d'API. */
import { AGENTS, type AgentKey, type Source } from '@shared/agents.ts';
import { SECTIONS, type Section } from '@shared/domain.ts';
import { businessDaysBetween, dayOf, formatDay, parisToIso, today } from '@shared/dates.ts';
import { listFr, plural } from '@shared/format.ts';
import { DRAFT_SYSTEM, draftSchema, inert, packed } from '@engine/ai/prompts.ts';
import { DESIRED, ELIMINATORY, MANDATORY } from '@engine/analysis/lexicon.ts';
import { WORD_NUM } from '@engine/analysis/values.ts';
import { auditByRules } from '@engine/audit/rules.ts';
import { METRIC_LABEL, SCOPE_LABEL, VERDICTS, type Comparison, type SkillCover } from '@engine/capabilities.ts';
import { jaccard, normalize, stems, truncate } from '@engine/text.ts';
import { newId } from '../../kernel/crypto.ts';
import { FatalJobError } from '../../kernel/jobs.ts';
import { analysisRunning, closeAnalysis, runAnalysis } from '../analysis.ts';
import type { Cover, Missing } from '../insights.ts';
import { suggestKnowledge } from '../knowledge.ts';
import { matchOffers } from '../offers.ts';
import { auditInput } from '../quality.ts';
import { generatePlan } from '../tasks.ts';
import type { Desk } from './desk.ts';

export interface Report {
  summary: string;
  stats: Record<string, number | string | null | undefined>;
}
type Progress = (p: number, s: string) => Promise<void>;
type Body = (d: Desk, report: Progress, o: { target: string | null }) => Promise<Report>;
const codesOf = (l: { code: string }[], n = 6) =>
  l
    .slice(0, n)
    .map((x) => x.code)
    .join(', ') + (l.length > n ? ` et ${plural(l.length - n, 'autre')}` : '');

/** « 4 exigences couvertes, dont 3 obligatoires. 2 preuves tirées du PDF. Adaptée à ce type de prestation » */
const saidAloud = (r: string[]): string =>
  r.reduce((out, x) => (!out ? x : x.startsWith('dont ') ? `${out}, ${x}` : `${out}. ${x[0]!.toUpperCase()}${x.slice(1)}`), '');

/** « 2 couvertes, 1 approchée » : seuls les nombres non nuls se lisent. */
const tally = (l: [number, string, string?][], none: string): string =>
  l
    .filter(([n]) => n > 0)
    .map(([n, one, many]) => `${n} ${n > 1 ? (many ?? `${one}s`) : one}`)
    .join(', ') || none;
/** Nombres d'un énoncé, en chiffres ou en lettres : « deux jours » et « trois jours » ne sont pas la même demande. */
const figures = (s: string): string =>
  normalize(s)
    .split(/[^a-z0-9,.]+/)
    .filter((w) => /\d/.test(w) || w in WORD_NUM)
    .filter((w) => w !== 'un' && w !== 'une')
    .sort()
    .join(' ');

const analyse: Body = async (d, report) => {
  const sheet = await d.use('lire_affaire'),
    docs = sheet.documents as any[];
  if (!docs.length) throw new FatalJobError('Aucun document du client n’est importé : l’agent n’a rien à lire.');
  const last = await d.db.one<any>(
      `select finished_at from analysis_runs where affair_id = $1 and status = 'terminee' order by finished_at desc limit 1`,
      [d.affair.id],
    ),
    fresh = await d.db.one<any>(
      `select max(v.created_at) as at from document_versions v join documents x on x.id = v.document_id and x.current_version = v.version where x.affair_id = $1 and x.deleted_at is null and x.kind not in ('livrable', 'proposition', 'chiffrage')`,
      [d.affair.id],
    ),
    due = !last || new Date(fresh!.at) > new Date(last.finishedAt);
  if (due) {
    // Une première tentative de cette même mission a pu être coupée : son analyse est close avant d'en ouvrir une autre.
    for (const r of await d.db.q<{ id: string }>(`select id from analysis_runs where agent_run_id = $1 and status in ('en_attente', 'en_cours')`, [
      d.runId,
    ]))
      await closeAnalysis(d.db, r.id, 'Interrompue avant la fin.');
    if (await analysisRunning(d.db, d.affair.id)) throw new Error('Une analyse est déjà en cours sur ce dossier.');
    const id = newId('ana');
    await d.db.insert('analysis_runs', { id, affairId: d.affair.id, engine: 'auto', createdBy: d.userId, agentRunId: d.runId });
    try {
      await runAnalysis(d.host, id, async (p, s) => {
        await d.alive();
        await report(p * 0.8, s);
      });
    } catch (e) {
      await closeAnalysis(d.db, id, String((e as Error)?.message ?? e));
      throw e;
    }
    await d.step('message', 'Dossier lu et exigences extraites');
  } else await d.step('message', 'Le dossier n’a pas changé depuis la dernière analyse');
  const f = await d.use<any[]>('lister_exigences'),
    after = await d.use('lire_affaire');
  for (const g of after.dateGaps)
    await d.use('proposer_fiche', {
      champ: g.field,
      valeur: g.field === 'dueAt' ? parisToIso(g.day, g.time ?? '12:00') : g.day,
      exigence: g.code,
      motif: `Le dossier du client${g.document ? ` (${g.document})` : ''} donne le ${formatDay(g.day, 'long')}${g.time ? ` à ${g.time.replace(':', ' h ')}` : ''}. L’affaire ${g.affair ? `porte le ${formatDay(dayOf(g.affair), 'long')}` : 'n’a pas de date'}.`,
    });
  // Une question par point ouvert que l'analyse n'a pas déjà transformé en question.
  const open = f.filter((x) => ['manquant', 'ambiguite', 'contradiction'].includes(x.category)),
    asked = new Set((await d.db.q<any>(`select finding_id from client_questions where affair_id = $1`, [d.affair.id])).map((x) => x.findingId));
  for (const x of open.filter((y) => !asked.has(y.id)).slice(0, 8))
    await d.use('proposer_question', { texte: `${x.title}. Pouvez-vous préciser ce point ?`, exigence: x.code, motif: truncate(x.statement, 600) });
  const count = (k: string) => f.filter((x) => x.category === k).length,
    must = f.filter((x) => x.obligation === 'obligatoire').length,
    summary = `${plural(docs.length, 'document lu', 'documents lus')}, ${plural(f.length, 'constat')} dont ${must} obligatoires, ${plural(count('eliminatoire'), 'condition éliminatoire', 'conditions éliminatoires')} et ${plural(open.length, 'point ouvert', 'points ouverts')}.`;
  const criteria = f.filter((x) => x.category === 'critere');
  await d.note(
    'Cadre du dossier',
    `${summary} ${after.dueAt ? `Remise le ${formatDay(dayOf(after.dueAt), 'long')}.` : 'Date de remise inconnue.'}${
      criteria.length
        ? ` Critères : ${criteria
            .slice(0, 6)
            .map((c) => `${c.title}${(c.value?.weight ?? c.weight) ? ` (${c.weight ?? c.value?.weight} %)` : ''}`)
            .join(' ; ')}.`
        : ''
    }`,
  );
  return { summary, stats: { constats: f.length, obligatoires: must, relance: due ? 'oui' : 'non' } };
};

const exigences: Body = async (d) => {
  const f = await d.use<any[]>('lister_exigences'),
    req = f.filter(
      (x) => !['contexte', 'critere', 'risque', 'recommandation', 'manquant', 'ambiguite', 'contradiction', 'planning'].includes(x.category),
    ),
    seen: { x: any; s: string[] }[] = [],
    twins: string[] = [],
    packs: any[] = [];
  for (const x of req) {
    const s = stems(x.statement),
      n = normalize(x.statement),
      said = ['fait', 'deduction'].includes(x.nature),
      twin =
        said && s.length >= 5
          ? seen.find(
              (y) =>
                y.x.category === x.category &&
                JSON.stringify(y.x.value) === JSON.stringify(x.value) &&
                jaccard(y.s, s) >= 0.72 &&
                jaccard(stems(y.x.title), stems(x.title)) >= 0.5 &&
                figures(y.x.statement) === figures(n),
            )
          : undefined;
    if (twin) {
      twins.push(x.code);
      await d.use('proposer_exigence', {
        code: x.code,
        doublon_de: twin.x.code,
        motif: `Les deux énoncés demandent la même chose : « ${truncate(twin.x.statement, 200)} » et « ${truncate(x.statement, 200)} ».`,
      });
      continue;
    }
    if (said) seen.push({ x, s });
    if (x.status !== 'propose') continue; // relue par une personne : l'agent n'y revient pas
    if (x.category !== 'eliminatoire' && ELIMINATORY.test(n))
      await d.use('proposer_exigence', {
        code: x.code,
        categorie: 'eliminatoire',
        obligation: 'obligatoire',
        priorite: 'P1',
        motif: 'L’énoncé prévoit le rejet de l’offre : c’est une condition éliminatoire.',
      });
    else if (x.obligation === 'souhaite' && MANDATORY.test(n) && !DESIRED.test(n))
      await d.use('proposer_exigence', {
        code: x.code,
        obligation: 'obligatoire',
        motif: 'L’énoncé emploie une formule d’obligation (« doit », « devra », « obligatoire »).',
      });
    else if (x.obligation === 'obligatoire' && x.nature === 'fait' && DESIRED.test(n) && !MANDATORY.test(n))
      await d.use('proposer_exigence', {
        code: x.code,
        obligation: 'souhaite',
        motif: 'L’énoncé parle d’un souhait ou d’une option, sans formule d’obligation.',
      });
    else if (x.category === 'eliminatoire' && x.priority !== 'P1')
      await d.use('proposer_exigence', { code: x.code, priorite: 'P1', motif: 'Une condition éliminatoire se traite en priorité critique.' });
    if (x.nature === 'fait' && !x.sourceVerified)
      await d.use('proposer_exigence', {
        code: x.code,
        nature: 'a_confirmer',
        obligation: 'information',
        motif: 'L’extrait d’origine n’a pas été retrouvé dans le document : ce point n’est pas établi.',
      });
    if ((n.match(/\b(?:doit|doivent|devra|devront)\b/g) ?? []).length >= 3 || x.statement.split(/;|\n-|\n•/).length >= 5) packs.push(x);
  }
  const review = f.filter((x) => x.status === 'propose' && (x.obligation === 'obligatoire' || x.category === 'eliminatoire')).length;
  if (packs.length) await d.note('Exigences à découper', `${codesOf(packs)} regroupent plusieurs demandes. Chacune mérite sa réponse et sa preuve.`);
  await d.note(
    'Qualification',
    `${req.length} exigences, ${twins.length ? `${plural(twins.length, 'doublon probable', 'doublons probables')} (${twins.slice(0, 6).join(', ')}), ` : ''}${review} obligatoires encore à relire par une personne.`,
  );
  return {
    summary: `${plural(req.length, 'exigence contrôlée', 'exigences contrôlées')} : ${plural(d.proposed, 'correction proposée', 'corrections proposées')}${packs.length ? `, ${plural(packs.length, 'exigence à découper', 'exigences à découper')} (${codesOf(packs, 4)})` : ''}. ${review ? `${plural(review, 'exigence obligatoire attend', 'exigences obligatoires attendent')} une relecture.` : 'Toutes les exigences obligatoires sont relues.'}`,
    stats: { controlees: req.length, doublons: twins.length, regroupees: packs.length },
  };
};

const offres: Body = async (d, report) => {
  await report(15, 'Rapprochement avec le catalogue');
  const { kept, seen } = await matchOffers(d.host, d.affair.id);
  await d.step('message', `${seen} offres comparées, ${kept} rapprochées`);
  const list = await d.use<any[]>('lire_offres');
  for (const m of list.filter((x) => x.decision === 'suggeree' && x.score >= 38).slice(0, 5))
    await d.use('proposer_offre', {
      rapprochement: m.id,
      motif: `${saidAloud(m.reasons)}.${m.gaps.length ? ` ${plural(m.gaps.length, 'exigence', 'exigences')} de son domaine sans preuve : ${codesOf(m.gaps, 5)}.` : ''}`,
    });
  await report(55, 'Recherche d’enseignements');
  if (!(await d.db.one(`select 1 from knowledge_uses where affair_id = $1`, [d.affair.id]))) await suggestKnowledge(d.host, d.affair.id);
  const lessons = await d.db.q<any>(
    `select u.id, u.score, u.fit, k.title from knowledge_uses u join knowledge k on k.id = u.knowledge_id where u.affair_id = $1 and u.decision = 'suggeree' order by u.score desc limit 4`,
    [d.affair.id],
  );
  for (const l of lessons)
    await d.use('proposer_enseignement', {
      suggestion: l.id,
      motif: `${(l.fit?.reasons ?? []).join(' ; ') || 'Contexte proche de cette affaire'}${l.fit?.limits?.length ? `. À nuancer : ${l.fit.limits.join(' ; ')}` : ''}`,
    });
  // Réponses déjà validées ailleurs, sur les exigences qui pèsent le plus.
  await report(75, 'Recherche de réponses réutilisables');
  const f = (await d.use<any[]>('lister_exigences', { obligation: 'obligatoire' }))
      .filter((x) => ['fonctionnel', 'technique', 'architecture', 'securite', 'sla', 'organisation', 'reglementaire'].includes(x.category))
      .sort((a, b) => a.priority.localeCompare(b.priority))
      .slice(0, 6),
    reuse: { code: string; from: Source }[] = [];
  for (const x of f) {
    const [hit] = await d.use<Source[]>('chercher_savoir', {
      question: `${x.title}. ${x.statement}`.slice(0, 580),
      sources: ['reponse'],
      limite: 1,
      exigeant: true,
    });
    if (hit) reuse.push({ code: x.code, from: hit });
  }
  if (reuse.length)
    await d.note(
      'Réponses réutilisables',
      reuse.map((r) => `${r.code} : ${r.from.label}${r.from.place ? ` (${r.from.place})` : ''}`).join(' ; '),
      reuse,
    );
  const best = list.filter((x) => x.decision !== 'ecartee');
  await d.note(
    'Offres à mobiliser',
    best.length
      ? best
          .slice(0, 5)
          .map((m) => `« ${m.name} », score ${m.score}`)
          .join(' ; ')
      : 'Aucune offre publiée ne correspond à ce dossier.',
  );
  return {
    summary: best.length
      ? `${plural(best.length, 'offre rapprochée', 'offres rapprochées')} du dossier, la plus proche étant « ${best[0].name} » (${best[0].score} sur 100). ${plural(reuse.length, 'réponse passée réutilisable', 'réponses passées réutilisables')} et ${plural(lessons.length, 'enseignement', 'enseignements')}.`
      : `Aucune des ${seen} offres publiées ne couvre ce dossier. C’est un écart à traiter avant de répondre.`,
    stats: { comparees: seen, rapprochees: best.length, reponses: reuse.length },
  };
};

const plan: Body = async (d, report) => {
  const now = await d.use<any[]>('lire_plan'),
    work = now.filter((t) => t.kind !== 'jalon');
  if (d.affair.stage === 'qualification') {
    await d.note('Plan', 'L’affaire est en qualification. Le plan s’établira une fois prise la décision de répondre.');
    return { summary: 'L’affaire est encore en qualification : le plan attend la décision de répondre.', stats: { creees: 0 } };
  }
  const held = new Set(work.flatMap((t) => t.requirements as string[])),
    bare = (await d.use<any[]>('lister_exigences', { obligation: 'obligatoire' })).filter(
      (x) => !held.has(x.code) && x.status !== 'propose' && x.value?.kind !== 'date',
    );
  if (work.length && !bare.length) {
    await d.note('Plan', `${work.length} tâches couvrent toutes les exigences obligatoires relues.`);
    return {
      summary: `Le plan compte ${plural(work.length, 'tâche')} et couvre toutes les exigences obligatoires relues. Rien à ajouter.`,
      stats: { creees: 0, existantes: work.length },
    };
  }
  const r = await generatePlan(d.host, d.affair.id, { engine: 'auto', userId: d.userId, mode: work.length ? 'completer' : 'creer' }, async (p, s) => {
    await d.alive();
    await report(p, s);
  });
  await d.step('message', `${plural(r.created, 'tâche créée', 'tâches créées')}, à relire`);
  const after = (await d.use<any[]>('lire_plan')).filter((t) => t.kind !== 'jalon'),
    people = new Set(after.map((t) => t.assignee).filter(Boolean));
  await d.note(
    'Plan',
    `${after.length} tâches, confiées à ${listFr([...people].slice(0, 8))}.${r.feasible ? '' : ' Le délai est insuffisant pour tout enchaîner.'}`,
  );
  return {
    summary: `${plural(r.created, 'tâche créée', 'tâches créées')} à partir des exigences, avec responsable, compétences, échéance et dépendances. Chacune attend une relecture.${r.feasible ? '' : ' Le délai restant ne suffit pas pour tout enchaîner : allégez le périmètre ou renforcez l’équipe.'}`,
    stats: { creees: r.created, existantes: work.length, faisable: r.feasible ? 'oui' : 'non' },
  };
};

const competences: Body = async (d) => {
  const skills = await d.use<SkillCover[]>('lire_competences'),
    tasks = (await d.use<any[]>('lire_plan')).filter((t) => t.kind !== 'jalon' && !['validee', 'a_valider'].includes(t.status)),
    load = await d.use<any[]>('lire_charge'),
    busy = new Map(load.map((l) => [l.userId, l])),
    by = (s: SkillCover['state']) => skills.filter((x) => x.state === s),
    gone = by('manquante').filter((s) => s.required),
    near = by('approchee').filter((s) => s.required);
  if (gone.length)
    await d.use('proposer_tache', {
      titre: `Couvrir ${gone.length > 1 ? 'les compétences absentes' : 'la compétence absente'} : ${gone
        .slice(0, 4)
        .map((s) => s.name)
        .join(', ')}`,
      description: gone.map((s) => `${s.name}, demandée par ${s.codes.join(', ') || 'la mission'}`).join('\n'),
      raison: `Le dossier exige ${listFr(gone.map((s) => s.name))}. Ni les collaborateurs ni le vivier ne les possèdent : il faut un partenaire, un recrutement ou une réserve écrite dans la réponse.`,
      competences: gone.slice(0, 8).map((s) => s.name),
      priorite: 'P1',
      charge_jours: 1,
      exigences: [...new Set(gone.flatMap((s) => s.codes))].slice(0, 20),
    });
  for (const s of near.slice(0, 3))
    await d.use('proposer_risque', {
      titre: `Compétence seulement approchée : ${s.name}`,
      enonce: `Le dossier exige ${s.name}. ${s.holders[0] ? `${s.holders[0].name} connaît ${s.holders[0].via ?? 'une technologie voisine'}` : 'Seule une technologie voisine est connue'} : l’écart doit être dit au client ou comblé.`,
      exigences: s.codes.slice(0, 6),
    });
  // Une tâche sans responsable, ou portée par quelqu'un de déjà plein, reçoit une proposition de personne.
  let moved = 0;
  for (const t of tasks.filter((x) => !x.assigneeId || (busy.get(x.assigneeId)?.rate ?? 0) > 1)) {
    if (moved >= 6) break;
    const people = await d.use<any[]>('trouver_personnes', { tache: t.code }),
      best = people.find((p) => p.userId !== t.assigneeId && !p.away && p.load.rate < 0.8);
    if (!best) continue;
    moved++;
    await d.use('proposer_affectation', {
      tache: t.code,
      personne: best.userId,
      motif: `${best.name} : ${best.reasons.join(', ')}.${t.assignee ? ` ${t.assignee} a déjà ${String(busy.get(t.assigneeId)!.days).replace('.', ',')} jours prévus sur trois semaines.` : ' La tâche n’a pas de responsable.'}`,
    });
  }
  const text = skills.length
    ? `${plural(skills.length, 'compétence demandée', 'compétences demandées')} : ${tally(
        [
          [by('couverte').length, 'couverte'],
          [by('a_confirmer').length, 'à confirmer', 'à confirmer'],
          [by('approchee').length, 'approchée'],
          [by('manquante').length, 'absente'],
        ],
        'aucune',
      )}.`
    : 'Le dossier ne nomme aucune technologie ni certification.';
  await d.note(
    'Compétences',
    `${text}${
      by('manquante').length
        ? ` Absentes : ${by('manquante')
            .map((s) => s.name)
            .join(', ')}.`
        : ''
    }`,
  );
  return {
    summary: `${text}${moved ? ` ${plural(moved, 'affectation proposée', 'affectations proposées')}.` : ''}`,
    stats: { demandees: skills.length, absentes: by('manquante').length, affectations: moved },
  };
};

/** Passages réutilisables pour un livrable : exigences de sa tâche, offres retenues, réponses passées. */
async function material(d: Desk, l: any): Promise<{ req: any[]; found: { code: string; hits: Source[] }[]; lessons: any[] }> {
  const req = await d.db.q<any>(
      `select f.id, f.code, f.title, f.statement, f.category, f.obligation, f.source_document, f.source_page, f.source_excerpt from task_findings x join findings f on f.id = x.finding_id where x.task_id = $1 and f.status <> 'rejete' order by f.obligation = 'obligatoire' desc, f.priority, f.code limit 10`,
      [l.taskId],
    ),
    found: { code: string; hits: Source[] }[] = [],
    used = new Set<string>();
  for (const f of req.length ? req.slice(0, 8) : [{ code: '', title: l.title, statement: '' }]) {
    const hits = (
      await d.use<Source[]>('chercher_savoir', {
        question: `${f.title}. ${f.statement}`.slice(0, 580),
        sources: ['offre', 'reponse', 'connaissance'],
        limite: 4,
      })
    )
      .filter((h) => {
        const k = `${h.id}/${h.excerpt?.slice(0, 60)}`;
        if (used.has(k)) return false;
        used.add(k);
        return true;
      })
      .slice(0, 3);
    found.push({ code: f.code, hits });
  }
  return {
    req,
    found,
    lessons: await d.db.q<any>(
      `select k.title, k.body from knowledge_uses u join knowledge k on k.id = u.knowledge_id where u.affair_id = $1 and u.decision = 'retenue' limit 8`,
      [d.affair.id],
    ),
  };
}
const cite = (s: Source) =>
  `${s.kind === 'offre' ? 'offre' : s.kind === 'reponse' ? 'réponse passée' : 'enseignement'} « ${s.label} »${s.place ? `, ${s.place}` : ''}${s.page ? `, page ${s.page}` : ''}`;
const redaction: Body = async (d, report, o) => {
  const tasks = await d.use<any[]>('lire_plan'),
    all = tasks.flatMap((t) =>
      (t.deliverables as any[]).map((l) => ({ ...l, taskId: t.id, task: t.code, taskTitle: t.title, priority: t.priority, status: t.status })),
    ),
    empty = o.target
      ? all.filter((l) => l.id === o.target)
      : all.filter((l) => !l.written && l.section && !['validee', 'annulee'].includes(l.status)).sort((a, b) => a.priority.localeCompare(b.priority));
  if (!empty.length)
    return {
      summary: all.length ? 'Tous les livrables ont déjà un texte.' : 'Aucun livrable n’est attendu : établissez d’abord le plan de travail.',
      stats: { textes: 0 },
    };
  const ready = (await d.host.ai.status(d.db, 'redaction')).ready,
    take = empty.slice(0, ready ? 4 : 6);
  let done = 0;
  for (const [i, l] of take.entries()) {
    await report(10 + (80 * i) / take.length, `Rédaction : ${l.title}`);
    const m = await material(d, l),
      sources = m.found.flatMap((x) => x.hits);
    let text: string,
      origin: 'claude' | 'regles' = 'regles',
      todo = 0;
    if (ready) {
      const sheet = await d.db.one<any>(`select a.name, c.name as client from affairs a join clients c on c.id = a.client_id where a.id = $1`, [
          d.affair.id,
        ]),
        { data } = await d.host.ai.run(d.db, {
          purpose: 'redaction',
          system: DRAFT_SYSTEM,
          schema: draftSchema,
          affairId: d.affair.id,
          userId: d.userId,
          runId: d.runId,
          context: `<exigences>${packed(m.req.map(({ id: _i, ...x }) => x))}</exigences>\n<savoir_entreprise>${packed(sources.map((s, n) => ({ n: n + 1, origine: cite(s), texte: s.excerpt })))}</savoir_entreprise>\n<enseignements>${packed(m.lessons)}</enseignements>`,
          prompt: `Client : ${inert(sheet!.client)}. Affaire : ${inert(sheet!.name)}.\nContribution à rédiger : « ${inert(l.title)} » (rubrique : ${SECTIONS[l.section as Section]}). Tâche : ${inert(l.taskTitle)}.\nLe savoir de l’entreprise peut être repris quand il répond à l’exigence. N’en tire aucun chiffre qui n’y figure pas.\nConsigne : ${inert(d.instruction) || 'aucune'}`,
        });
      text = data.texte;
      todo = data.a_completer.length;
      origin = 'claude';
    } else {
      // Sans modèle, l'agent rassemble les preuves et laisse la rédaction à son auteur : chaque passage à écrire est marqué.
      text = [
        `## ${l.title}`,
        ...(m.req.length ? m.req : [{ code: '', title: l.title, statement: '' }]).slice(0, 8).flatMap((f) => {
          const hits = m.found.find((x) => x.code === f.code)?.hits ?? [];
          return [
            '',
            `### ${f.title}`,
            ...(f.statement
              ? [
                  `Demande du client${f.sourcePage ? ` (${f.sourceDocument}, page ${f.sourcePage})` : ''} : ${truncate(f.sourceExcerpt ?? f.statement, 400)}`,
                  '',
                ]
              : []),
            ...hits.map((h) => `- ${truncate((h.excerpt ?? '').replace(/\s+/g, ' '), 300)} (${cite(h)})`),
            '',
            `[à compléter : la réponse de l’équipe sur ce point${hits.length ? ', à partir des éléments ci-dessus' : ', aucun élément trouvé dans nos offres ni nos réponses passées'}]`,
          ];
        }),
      ].join('\n');
      todo = Math.min(m.req.length || 1, 8);
    }
    const r = await d.use('proposer_contenu', {
      livrable: l.id,
      texte: text,
      origine: origin,
      motif:
        origin === 'claude'
          ? `Texte rédigé à partir de ${plural(m.req.length, 'exigence')} et de ${plural(sources.length, 'passage')} de nos offres et réponses.${todo ? ` ${plural(todo, 'point reste', 'points restent')} à compléter.` : ''}`
          : `Trame sans modèle de langage : ${plural(m.req.length, 'exigence')} et ${plural(sources.length, 'élément sourcé', 'éléments sourcés')} rassemblés. La rédaction reste à faire.`,
    });
    if (r.statut === 'proposée') {
      done++;
      await d.db.q(`update agent_proposals set sources = $3 where affair_id = $1 and kind = 'contenu' and key = $2 and status = 'proposee'`, [
        d.affair.id,
        `livrable:${l.id}`,
        JSON.stringify(
          [
            ...m.req.map((f): Source => ({
              kind: 'exigence',
              id: f.id,
              label: `${f.code}, ${f.title}`,
              place: f.sourceDocument,
              page: f.sourcePage,
              excerpt: f.sourceExcerpt ?? f.statement,
            })),
            ...sources,
          ].slice(0, 24),
        ),
      ]);
    }
  }
  await d.note(
    'Rédaction',
    `${plural(done, 'texte proposé', 'textes proposés')}${empty.length > take.length ? `, ${plural(empty.length - take.length, 'livrable encore vide', 'livrables encore vides')}` : ''}.`,
  );
  return {
    summary: `${ready ? plural(done, 'premier texte rédigé', 'premiers textes rédigés') : plural(done, 'trame sourcée préparée', 'trames sourcées préparées')}, à relire avant enregistrement.${empty.length > take.length ? ` ${plural(empty.length - take.length, 'livrable reste vide', 'livrables restent vides')} : relancez l’agent pour la suite.` : ''}`,
    stats: { textes: done, restants: empty.length - take.length },
  };
};

const conformite: Body = async (d) => {
  const cover = await d.use<Cover>('lire_couverture'),
    pledges = await d.use<Comparison[]>('lire_engagements'),
    missing = await d.use<Missing[]>('lire_manques'),
    tasks = await d.use<any[]>('lire_plan'),
    planned = tasks.some((t) => t.kind !== 'jalon'),
    scope = (p: Comparison) => (SCOPE_LABEL[p.scope] ? `, ${SCOPE_LABEL[p.scope]}` : '');
  for (const p of pledges.filter((x) => x.verdict === 'insuffisant').slice(0, 5))
    await d.use('proposer_risque', {
      titre: `${METRIC_LABEL[p.metric]}${scope(p)} : ${p.asked} demandé, ${p.best!.text} publié`,
      enonce: `Le client demande ${p.asked} (${p.code}). Le meilleur engagement écrit dans nos offres est ${p.best!.text}, dans « ${p.best!.offer} »${p.best!.page ? `, page ${p.best!.page}` : ''}. Tenir ce niveau suppose un dispositif supplémentaire, à chiffrer ou à négocier.`,
      priorite: p.obligation === 'obligatoire' ? 'P1' : 'P2',
      exigences: [p.code],
    });
  if (planned)
    for (const r of cover.exposed.filter((x) => x.response === 'absente').slice(0, 4))
      await d.use('proposer_tache', {
        titre: `Prouver ${r.category === 'eliminatoire' ? 'la condition éliminatoire' : 'l’exigence critique'} ${r.code}`,
        description: r.title,
        raison: `Aucune offre publiée ni aucune tâche ne démontre ce point. ${r.category === 'eliminatoire' ? 'Sans preuve, l’offre peut être rejetée.' : 'Il pèse fortement dans la notation.'}`,
        priorite: 'P1',
        charge_jours: 0.5,
        livrable: `Preuve de conformité ${r.code}`,
        rubrique: 'risques',
        exigences: [r.code],
      });
  const f = await d.use<any[]>('lister_exigences', { categories: ['contradiction', 'ambiguite', 'manquant'] });
  for (const x of f.filter((y) => ['P1', 'P2'].includes(y.priority)).slice(0, 5))
    await d.use('proposer_question', { texte: `${x.title}. Pouvez-vous préciser ce point ?`, exigence: x.code, motif: truncate(x.statement, 600) });
  // Tant que la rédaction n'est pas finie, seules les incohérences des textes déjà écrits ont un sens. Le reste appartient à l'audit.
  const INCOHERENT = new Set(['engagement_insuffisant', 'contrainte_violee', 'choix_divergents', 'interface_oubliee', 'chiffre_divergent']),
    checks = planned ? auditByRules(await auditInput(d.db, d.affair.id)).filter((c) => INCOHERENT.has(c.rule)) : [];
  if (planned) await d.step('message', `${plural(checks.length, 'incohérence relevée', 'incohérences relevées')} dans les textes déjà écrits`);
  for (const c of checks.filter((x) => x.severity !== 'mineure').slice(0, 4))
    await d.use('proposer_risque', {
      titre: truncate(`Incohérence dans ${c.objectLabel} : ${c.problem}`, 158),
      enonce: `${c.problem}${c.passage ? ` Passage : « ${truncate(c.passage, 300)} ».` : ''} ${c.suggestion}`,
      priorite: c.severity === 'bloquante' ? 'P1' : 'P2',
    });
  const bad = pledges.filter((p) => p.verdict !== 'tenu'),
    stop = missing.filter((m) => m.level === 'bloquant');
  await d.note(
    'Conformité',
    `${cover.capability} % des exigences couvertes par nos offres et compétences, ${cover.response} % traitées dans la réponse. ${stop.length ? `Bloquant : ${stop.map((m) => m.title.toLowerCase()).join(' ; ')}.` : 'Aucun manque bloquant.'}${
      bad.length
        ? ` Engagements à revoir : ${bad
            .slice(0, 4)
            .map((p) => `${p.code} ${VERDICTS[p.verdict].label.toLowerCase()}`)
            .join(', ')}.`
        : ''
    }`,
    { manques: missing.slice(0, 12) },
  );
  return {
    summary: `Nos offres et compétences couvrent ${cover.capability} % des exigences ; la réponse en traite ${cover.response} %. ${stop.length ? `${plural(stop.length, 'manque bloquant', 'manques bloquants')} avant validation.` : 'Aucun manque bloquant.'}${checks.length ? ` ${plural(checks.length, 'incohérence relevée', 'incohérences relevées')} dans les textes déjà écrits.` : ''}`,
    stats: { capacite: cover.capability, reponse: cover.response, bloquants: stop.length, incoherences: checks.length },
  };
};

const suivi: Body = async (d) => {
  const h = await d.use('lire_sante'),
    tasks = await d.use<any[]>('lire_plan'),
    by = new Map(tasks.map((t) => [t.id, t]));
  if (d.affair.submittedAt || d.affair.state !== 'active')
    return { summary: 'L’offre est remise ou l’affaire est suspendue : rien à surveiller.', stats: {} };
  const told = new Set(
      (
        await d.db.q<any>(`select link from notifications where affair_id = $1 and kind = 'relance' and created_at > now() - interval '2 days'`, [
          d.affair.id,
        ])
      ).map((x) => String(x.link).split('tache=')[1]),
    ),
    chase = [...new Set([...h.blocking, ...h.late])]
      .map((id) => by.get(id))
      .filter((t): t is any => !!t && !!t.assigneeId && !told.has(t.id) && t.kind !== 'jalon');
  for (const t of chase.slice(0, 6)) {
    const next = tasks.filter((x) => (x.after as string[]).includes(t.code)),
      late = t.dueOn && t.dueOn < today() ? businessDaysBetween(t.dueOn, today()) : 0;
    await d.use('proposer_relance', {
      tache: t.code,
      message: `La tâche « ${t.title} » était attendue le ${formatDay(t.dueOn, 'long')}${late ? `, il y a ${plural(late, 'jour ouvré', 'jours ouvrés')}` : ''}.${
        next.length
          ? ` ${plural(next.length, 'tâche en dépend', 'tâches en dépendent')} : ${next
              .slice(0, 3)
              .map((x) => x.title)
              .join(', ')}.`
          : ''
      }${t.status === 'bloquee' ? ` Elle est signalée bloquée : ${t.blockedReason}.` : ''} Pouvez-vous donner une date de fin, ou dire ce qui manque ?`,
    });
  }
  if (h.margin !== null && h.margin < 0 && d.affair.dueAt && dayOf(d.affair.dueAt) >= today())
    await d.use('proposer_echeance', {
      motif: `Au rythme actuel, le dossier serait prêt le ${formatDay(h.finish, 'long')}, ${plural(-h.margin, 'jour ouvré', 'jours ouvrés')} après la date limite. Le recalage répartit les tâches restantes jusqu’à la remise.`,
    });
  for (const t of tasks.filter((x) => !x.assigneeId && x.kind !== 'jalon' && x.status === 'a_faire').slice(0, 3)) {
    const [best] = await d.use<any[]>('trouver_personnes', { tache: t.code });
    if (best && !best.away)
      await d.use('proposer_affectation', {
        tache: t.code,
        personne: best.userId,
        motif: `La tâche n’a pas de responsable. ${best.name} : ${best.reasons.join(', ')}.`,
      });
  }
  await d.note(
    'Suivi',
    `${h.summary}. ${h.late.length ? `${plural(h.late.length, 'tâche en retard', 'tâches en retard')}, dont ${h.blocking.length} qui ${h.blocking.length > 1 ? 'bloquent' : 'bloque'} la suite.` : 'Aucune tâche en retard.'}`,
  );
  return {
    summary: `${h.summary}. ${h.late.length || h.blocking.length ? `${plural(h.late.length, 'tâche en retard', 'tâches en retard')}, ${plural(chase.length, 'relance à envoyer', 'relances à envoyer')}.` : 'Aucune tâche en retard.'}`,
    stats: { retards: h.late.length, relances: chase.length, marge: h.margin },
  };
};

export const BODIES: Record<AgentKey, Body> = { analyse, exigences, competences, offres, plan, redaction, conformite, suivi };
export const orderOf = (keys: AgentKey[]): AgentKey[] => {
  const out: AgentKey[] = [],
    visit = (k: AgentKey) => {
      if (out.includes(k) || !keys.includes(k)) return;
      AGENTS[k].after.forEach(visit);
      out.push(k);
    };
  keys.forEach(visit);
  return out;
};
