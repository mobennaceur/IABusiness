/** Passage d'une étape à l'autre. Les conditions sont vérifiées par le serveur ; une dérogation est nominative, motivée et journalisée. */
import { STAGES, stageFlow, type ApprovalObject, type Stage } from '@shared/domain.ts';
import { plural } from '@shared/format.ts';
import type { AffairRow } from '../kernel/access.ts';
import type { Db } from '../kernel/db.ts';
import { missingAnswers } from './rex-form.ts';

export interface Gate { key: string; label: string; ok: boolean; detail: string; waivable: boolean; tab: string }
const n = async (db: Db, sql: string, p: unknown[]) => (await db.one<{ n: number }>(`select count(*)::int as n from ${sql}`, p))!.n;

/** Date du dernier retour à une étape antérieure à celle-ci. Un audit ou un prix plus ancien ne dit rien du dossier repris. */
export async function lastReturn(db: Db, a: Pick<AffairRow, 'id' | 'serviceType' | 'consultationType'>, before: Stage): Promise<string | null> {
  const flow = stageFlow(a.serviceType as any, a.consultationType as any), at = (s: string | null) => flow.indexOf(s as Stage), rows = await db.q<any>(`select from_stage, to_stage, at from stage_history where affair_id = $1 order by at desc`, [a.id]);
  return rows.find((r) => r.fromStage && at(r.toStage) >= 0 && at(r.toStage) < at(r.fromStage) && at(r.toStage) < at(before))?.at ?? null;
}
const since = (when: string | null, mark: string | null) => !!when && (!mark || new Date(when) > new Date(mark));
/** Contributions validées après la clôture du dernier audit : l'audit ne les a pas lues. */
export const unaudited = (db: Db, affairId: string, closedAt: string | null) => db.q<any>(`select code, title from tasks where affair_id = $1 and kind = 'tache' and status = 'validee' and validated_at > $2::timestamptz and coalesce(family, '') not in ('Chiffrage', 'Proposition', 'Correction d’audit') order by code`, [affairId, closedAt]);
/** Conditions à remplir pour quitter l'étape en cours. */
export async function gatesFor(db: Db, a: AffairRow): Promise<Gate[]> {
  const id = a.id, g: Gate[] = [], add = (key: string, label: string, ok: boolean, detail: string, tab: string, waivable = true) => g.push({ key, label, ok, detail, waivable, tab });
  switch (a.stage as Stage) {
    case 'qualification': {
      add('go', 'Décision de répondre', a.goDecision === 'go', a.goDecision === 'go' ? 'Décision favorable enregistrée' : a.goDecision === 'no_go' ? 'La décision enregistrée est de ne pas répondre' : 'Aucune décision enregistrée', 'synthese', false);
      add('echeance', 'Date limite de remise', !!a.dueAt, a.dueAt ? 'Renseignée' : 'À renseigner dans le dossier, bouton Modifier', 'synthese');
      const d = await n(db, `documents where affair_id = $1 and deleted_at is null and kind not in ('livrable', 'proposition', 'chiffrage')`, [id]);
      add('documents', 'Dossier de consultation', d > 0, d ? plural(d, 'document importé', 'documents importés') : 'Aucun document importé', 'documents');
      break;
    }
    case 'analyse': {
      const runs = await n(db, `analysis_runs where affair_id = $1 and status = 'terminee'`, [id]), manual = await n(db, `findings where affair_id = $1`, [id]);
      add('analyse', 'Analyse du dossier', runs > 0 || manual > 0, runs ? 'Terminée' : manual ? 'Exigences saisies à la main' : 'À lancer', 'analyse', false);
      const el = await n(db, `findings where affair_id = $1 and category = 'eliminatoire' and status = 'propose'`, [id]);
      add('eliminatoires', 'Conditions éliminatoires revues', el === 0, el ? `${plural(el, 'condition')} à revoir` : 'Toutes revues', 'analyse', false);
      const ob = await n(db, `findings where affair_id = $1 and obligation = 'obligatoire' and category <> 'eliminatoire' and status = 'propose'`, [id]);
      add('obligatoires', 'Exigences obligatoires revues', ob === 0, ob ? `${plural(ob, 'exigence')} à revoir` : 'Toutes revues', 'analyse');
      break;
    }
    case 'contribution': {
      const total = await n(db, `tasks where affair_id = $1 and status <> 'annulee' and kind = 'tache'`, [id]);
      add('plan', 'Plan de travail', total > 0, total ? plural(total, 'tâche') : 'À générer', 'taches', false);
      const open = await n(db, `tasks where affair_id = $1 and kind <> 'jalon' and status not in ('validee', 'annulee') and coalesce(family, '') not in ('Chiffrage', 'Proposition') and coalesce(origin_ref->>'after_audit', '') <> 'true'`, [id]);
      add('contributions', 'Contributions validées', total > 0 && open === 0, open ? `${plural(open, 'contribution')} en cours` : 'Toutes validées', 'taches');
      const un = await n(db, `findings f where f.affair_id = $1 and f.obligation = 'obligatoire' and f.status in ('accepte', 'corrige') and coalesce(f.value->>'kind', '') <> 'date' and not exists (select 1 from task_findings tf join tasks t on t.id = tf.task_id where tf.finding_id = f.id and t.status <> 'annulee')`, [id]);
      add('couverture', 'Exigences obligatoires couvertes', un === 0, un ? `${plural(un, 'exigence')} sans contribution` : 'Toutes rattachées à une tâche', 'analyse');
      break;
    }
    case 'staffing': {
      const m = await db.q<any>(`select m.id, m.title, m.headcount, (select count(*)::int from candidacies c where c.mission_id = m.id and c.status in ('shortlist', 'en_validation', 'valide')) as kept, (select count(*)::int from candidacies c join consultants k on k.id = c.consultant_id where c.mission_id = m.id and c.status in ('shortlist', 'en_validation', 'valide') and k.availability <> 'confirmee') as unsure, (select count(*)::int from candidacies c where c.mission_id = m.id and c.status = 'valide') as agreed from missions m where m.affair_id = $1`, [id]);
      add('missions', 'Missions décrites', m.length > 0, m.length ? plural(m.length, 'mission') : 'À extraire ou à saisir', 'staffing', false);
      const short = m.filter((x) => x.kept < x.headcount), unsure = m.reduce((s, x) => s + x.unsure, 0);
      add('shortlist', 'Shortlist constituée', m.length > 0 && !short.length, short.length ? `À compléter : ${short.map((x) => x.title).join(', ')}` : 'Tous les postes sont couverts', 'staffing');
      add('disponibilites', 'Disponibilités confirmées', m.length > 0 && unsure === 0, unsure ? `${plural(unsure, 'disponibilité non confirmée', 'disponibilités non confirmées')}` : 'Confirmées', 'staffing', false);
      const open = m.filter((x) => x.agreed < x.headcount);
      add('accord_profils', 'Profils validés en interne', m.length > 0 && !open.length, open.length ? `Accord à obtenir : ${open.map((x) => x.title).join(', ')}` : 'Validation obtenue', 'validation');
      break;
    }
    case 'audit': {
      const last = await db.one<any>(`select id, status, score, closed_at from quality_audits where affair_id = $1 order by number desc limit 1`, [id]), closed = last?.status === 'clos', fresh = closed && since(last.closedAt, await lastReturn(db, a, 'audit')), later = fresh ? await unaudited(db, id, last.closedAt) : [];
      add('audit', 'Audit qualité clos', fresh && !later.length, !last ? 'À lancer' : !closed ? `En cours de traitement, score ${Math.round(last.score ?? 0)}` : !fresh ? 'L’audit clos date d’avant la reprise du dossier : à relancer' : later.length ? `${plural(later.length, 'contribution validée', 'contributions validées')} depuis l’audit (${later.slice(0, 4).map((t) => t.code).join(', ')}) : à auditer` : `Clos, score ${Math.round(last.score)}`, 'audit', false);
      const b = last ? await n(db, `quality_findings where audit_id = $1 and severity = 'bloquante' and status in ('ouverte', 'acceptee', 'modifiee')`, [last.id]) : 0;
      add('bloquantes', 'Anomalies bloquantes levées', !!last && b === 0, b ? `${plural(b, 'anomalie bloquante non levée', 'anomalies bloquantes non levées')}` : last ? 'Aucune' : 'En attente de l’audit', 'audit');
      break;
    }
    case 'chiffrage': {
      const mark = await lastReturn(db, a, 'chiffrage'), all = await db.q<any>(`select status, approved_at from estimate_versions where affair_id = $1 and status in ('soumis', 'approuve')`, [id]), ok = all.some((v) => v.status === 'soumis' || since(v.approvedAt, mark));
      add('soumis', 'Chiffrage soumis à validation', ok, ok ? 'Soumis' : all.length ? 'Prix approuvé avant la reprise du dossier : reprenez la version, puis soumettez-la, ou adoptez-la si rien ne change' : 'À construire puis à soumettre', 'chiffrage', false);
      break;
    }
    case 'validation': {
      const mark = await lastReturn(db, a, 'chiffrage'), all = await db.q<any>(`select approved_at from estimate_versions where affair_id = $1 and status = 'approuve'`, [id]), ok = all.some((v) => since(v.approvedAt, mark));
      add('approuve', 'Chiffrage approuvé', ok, ok ? 'Approuvé' : all.length ? 'Prix approuvé avant la reprise du dossier' : 'En attente de décision', 'validation', false);
      break;
    }
    case 'proposition': {
      const d = await db.one<any>(`select d.status, d.validated_at, d.estimate_version_id, (select v.id from estimate_versions v where v.affair_id = d.affair_id and v.status = 'approuve' order by v.approved_at desc limit 1) as approved from decks d where d.affair_id = $1 and d.status <> 'remplace' order by d.version desc limit 1`, [id]);
      const mark = await lastReturn(db, a, 'proposition'), good = d?.status === 'valide' && since(d.validatedAt, mark);
      add('deck', 'Proposition validée', good, d ? (good ? 'Validée' : d.status === 'valide' ? 'Validée avant la reprise du dossier : à recomposer' : 'À faire valider') : 'À composer', 'proposition', false);
      if (a.consultationType !== 'RFI') add('prix', 'Prix identique au chiffrage approuvé', !!d && d.estimateVersionId === d.approved, d && d.estimateVersionId !== d.approved ? 'La proposition ne reprend pas la dernière version approuvée' : 'Concordant', 'proposition', false);
      const audit = await db.one<any>(`select closed_at from quality_audits where affair_id = $1 and status = 'clos' order by number desc limit 1`, [id]), later = audit ? await unaudited(db, id, audit.closedAt) : [];
      if (audit) add('audit_a_jour', 'Contributions auditées', !later.length, later.length ? `${plural(later.length, 'contribution validée', 'contributions validées')} depuis l’audit : ${later.slice(0, 4).map((t) => t.code).join(', ')}` : 'Toutes relues par l’audit', 'audit');
      if (['regie', 'hybride'].includes(a.serviceType)) {
        const p = await db.q<any>(`select k.first_name, k.last_name, k.availability, k.available_from, m.start_on from candidacies c join consultants k on k.id = c.consultant_id join missions m on m.id = c.mission_id where c.affair_id = $1 and c.status = 'valide'`, [id]), unsure = p.filter((x) => x.availability !== 'confirmee');
        if (p.length) add('disponibilites', 'Disponibilités toujours confirmées', !unsure.length, unsure.length ? `À confirmer : ${unsure.map((x) => `${x.firstName} ${x.lastName}`).join(', ')}` : 'Confirmées', 'staffing', false);
      }
      break;
    }
    case 'remise': add('remise', 'Remise enregistrée', !!a.submittedAt, a.submittedAt ? 'Date et canal enregistrés' : 'À enregistrer après dépôt', 'synthese', false); break;
    case 'resultat': add('resultat', 'Résultat de la consultation', !!a.outcome, a.outcome ? 'Renseigné' : 'En attente de la décision du client', 'synthese', false); break;
    case 'rex': {
      const r = await db.one<any>(`select answers, completed_at from retrospectives where affair_id = $1`, [id]), miss = missingAnswers(r?.answers ?? {});
      add('rex', 'Retour d’expérience complet', !!r?.completedAt && !miss.length, miss.length ? `À compléter : ${miss.join(', ')}` : r?.completedAt ? 'Validé' : 'À valider', 'rex', false);
      break;
    }
    case 'cloture': break;
  }
  return g;
}
export function neighbours(a: AffairRow): { flow: Stage[]; next: Stage | null; previous: Stage[] } {
  const flow = stageFlow(a.serviceType as any, a.consultationType as any), i = flow.indexOf(a.stage as Stage);
  return { flow, next: flow[i + 1] ?? null, previous: i > 0 && !['cloture'].includes(a.stage) ? flow.slice(0, i) : [] };
}
export const stageLabel = (s: string): string => STAGES[s as Stage]?.label ?? s;
/** Un jalon du plan est validé quand l'événement correspondant a eu lieu. */
export async function completeGate(db: Db, affairId: string, gate: string, userId: string | null): Promise<void> {
  await db.q(`update tasks set status = 'validee', progress = 100, completed_at = now(), validated_at = now(), validated_by = $3, updated_at = now() where affair_id = $1 and gate = $2 and status not in ('validee', 'annulee')`, [affairId, gate, userId]);
}
export async function reopenGate(db: Db, affairId: string, gates: string[]): Promise<void> {
  await db.q(`update tasks set status = 'a_faire', progress = 0, completed_at = null, validated_at = null, validated_by = null, updated_at = now() where affair_id = $1 and gate = any($2::text[]) and status = 'validee'`, [affairId, gates]);
}
/**
 * Chiffrer et composer n'ont pas de livrable à déposer dans la tâche : elle suit le document qu'elle produit. Soumis, il n'attend plus rien de son auteur,
 * et son retard n'est plus celui de la contribution ; refusé, retiré ou rouvert, il lui revient. L'approbation, elle, valide la tâche.
 */
export async function followDocument(db: Db, affairId: string, type: ApprovalObject, to: 'a_valider' | 'en_cours'): Promise<void> {
  const family = ({ chiffrage: 'Chiffrage', proposition: 'Proposition' } as Partial<Record<ApprovalObject, string>>)[type], from = to === 'a_valider' ? ['a_faire', 'en_cours', 'bloquee'] : ['a_valider', 'validee'];
  if (family) await db.q(`update tasks set status = $3, progress = case when $3 = 'a_valider' then greatest(progress, 90) else least(progress, 90) end, blocked_reason = null, completed_at = null, validated_at = null, validated_by = null, updated_at = now() where affair_id = $1 and family = $2 and kind = 'tache' and status = any($4::text[])`, [affairId, family, to, from]);
}
