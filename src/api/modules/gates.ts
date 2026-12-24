/** Conditions de sortie d'une étape. Chacune se vérifie dans les données de l'affaire ; aucune n'est déclarée remplie par un modèle d'IA. */
import { businessDaysBetween, dayOf, today } from '@shared/dates.ts';
import { plural } from '@shared/format.ts';
import type { GateKey } from '@shared/workflow.ts';
import type { AffairRow } from '../kernel/access.ts';
import type { Db } from '../kernel/db.ts';
import { lastReturn, since, unaudited } from './lifecycle.ts';
import { missingAnswers } from './rex-form.ts';

export interface Verdict {
  ok: boolean;
  detail: string;
}
/** `null` : la condition est sans objet pour cette affaire, elle ne s'affiche pas. */
export type Evaluator = (db: Db, a: AffairRow & Record<string, any>, param: number, id: string) => Promise<Verdict | null>;
const n = async (db: Db, sql: string, p: unknown[]) => (await db.one<{ n: number }>(`select count(*)::int as n from ${sql}`, p))!.n;
const kept = `c.status in ('shortlist', 'en_validation', 'valide')`;
const missions = (db: Db, id: string) =>
  db.q<any>(
    `select m.id, m.title, m.headcount, (select count(*)::int from candidacies c where c.mission_id = m.id and ${kept}) as kept, (select count(*)::int from candidacies c join consultants k on k.id = c.consultant_id where c.mission_id = m.id and ${kept} and k.availability <> 'confirmee') as unsure, (select count(*)::int from candidacies c where c.mission_id = m.id and c.status = 'valide') as agreed from missions m where m.affair_id = $1`,
    [id],
  );
const lastAudit = (db: Db, id: string) =>
  db.one<any>(`select id, status, score, closed_at from quality_audits where affair_id = $1 order by number desc limit 1`, [id]);

export const EVALUATORS: Partial<Record<GateKey, Evaluator>> = {
  go: async (_, a) => ({
    ok: a.goDecision === 'go',
    detail:
      a.goDecision === 'go'
        ? 'Décision favorable enregistrée'
        : a.goDecision === 'no_go'
          ? 'La décision enregistrée est de ne pas répondre'
          : 'Aucune décision enregistrée',
  }),
  echeance: async (_, a) => ({ ok: !!a.dueAt, detail: a.dueAt ? 'Renseignée' : 'À renseigner dans le dossier, bouton Modifier' }),
  documents: async (db, a) => {
    const d = await n(db, `documents where affair_id = $1 and deleted_at is null and kind not in ('livrable', 'proposition', 'chiffrage')`, [a.id]);
    return { ok: d > 0, detail: d ? plural(d, 'document importé', 'documents importés') : 'Aucun document importé' };
  },
  analyse: async (db, a) => {
    const runs = await n(db, `analysis_runs where affair_id = $1 and status = 'terminee'`, [a.id]),
      manual = await n(db, `findings where affair_id = $1`, [a.id]);
    return { ok: runs > 0 || manual > 0, detail: runs ? 'Terminée' : manual ? 'Exigences saisies à la main' : 'À lancer' };
  },
  eliminatoires: async (db, a) => {
    const el = await n(db, `findings where affair_id = $1 and category = 'eliminatoire' and status = 'propose'`, [a.id]);
    return { ok: el === 0, detail: el ? `${plural(el, 'condition')} à revoir` : 'Toutes revues' };
  },
  obligatoires: async (db, a) => {
    const ob = await n(db, `findings where affair_id = $1 and obligation = 'obligatoire' and category <> 'eliminatoire' and status = 'propose'`, [
      a.id,
    ]);
    return { ok: ob === 0, detail: ob ? `${plural(ob, 'exigence')} à revoir` : 'Toutes revues' };
  },
  plan: async (db, a) => {
    const total = await n(db, `tasks where affair_id = $1 and status <> 'annulee' and kind = 'tache'`, [a.id]);
    return { ok: total > 0, detail: total ? plural(total, 'tâche') : 'À générer' };
  },
  contributions: async (db, a) => {
    const total = await n(db, `tasks where affair_id = $1 and status <> 'annulee' and kind = 'tache'`, [a.id]),
      open = await n(
        db,
        `tasks where affair_id = $1 and kind <> 'jalon' and status not in ('validee', 'annulee') and coalesce(family, '') not in ('Chiffrage', 'Proposition') and coalesce(origin_ref->>'after_audit', '') <> 'true'`,
        [a.id],
      );
    return { ok: total > 0 && open === 0, detail: open ? `${plural(open, 'contribution')} en cours` : 'Toutes validées' };
  },
  couverture: async (db, a) => {
    const un = await n(
      db,
      `findings f where f.affair_id = $1 and f.obligation = 'obligatoire' and f.status in ('accepte', 'corrige') and coalesce(f.value->>'kind', '') <> 'date' and not exists (select 1 from task_findings tf join tasks t on t.id = tf.task_id where tf.finding_id = f.id and t.status <> 'annulee')`,
      [a.id],
    );
    return { ok: un === 0, detail: un ? `${plural(un, 'exigence')} sans contribution` : 'Toutes rattachées à une tâche' };
  },
  offres: async (db, a) => {
    const m = (await db.one<any>(
      `select count(*)::int as n, count(*) filter (where decision = 'suggeree')::int as open, count(*) filter (where decision = 'retenue')::int as kept from offer_matches where affair_id = $1`,
      [a.id],
    ))!;
    return {
      ok: m.open === 0,
      detail: m.open
        ? `${plural(m.open, 'recommandation')} à décider`
        : m.n
          ? `${plural(m.kept, 'offre retenue', 'offres retenues')}`
          : 'Aucune offre ne correspond',
    };
  },
  taches_etape: async (db, a) => {
    const l = await db.one<any>(
      `select count(*)::int as n, count(*) filter (where status not in ('validee', 'annulee'))::int as open from tasks where affair_id = $1 and origin_ref->>'workflow' = $2`,
      [a.id, a.step ?? a.stage],
    );
    return {
      ok: l!.open === 0,
      detail: l!.open ? `${plural(l!.open, 'tâche')} à terminer` : l!.n ? 'Toutes terminées' : 'Aucune tâche créée à cette étape',
    };
  },
  equipe: async (db, a, min) => {
    const m = 1 + (await n(db, `affair_members where affair_id = $1`, [a.id]));
    return { ok: m >= min, detail: `${plural(m, 'personne')}, ${min} attendues` };
  },
  missions: async (db, a) => {
    const m = await missions(db, a.id);
    return { ok: m.length > 0, detail: m.length ? plural(m.length, 'mission') : 'À extraire ou à saisir' };
  },
  shortlist: async (db, a) => {
    const m = await missions(db, a.id),
      short = m.filter((x) => x.kept < x.headcount);
    return {
      ok: m.length > 0 && !short.length,
      detail: short.length
        ? `À compléter : ${short.map((x) => x.title).join(', ')}`
        : m.length
          ? 'Tous les postes sont couverts'
          : 'Aucune mission décrite',
    };
  },
  disponibilites: async (db, a) => {
    if (a.stage === 'staffing') {
      const m = await missions(db, a.id),
        unsure = m.reduce((s, x) => s + x.unsure, 0);
      return {
        ok: m.length > 0 && unsure === 0,
        detail: unsure ? plural(unsure, 'disponibilité non confirmée', 'disponibilités non confirmées') : 'Confirmées',
      };
    }
    if (!['regie', 'hybride'].includes(a.serviceType)) return null;
    const p = await db.q<any>(
        `select k.first_name, k.last_name, k.availability from candidacies c join consultants k on k.id = c.consultant_id where c.affair_id = $1 and c.status = 'valide'`,
        [a.id],
      ),
      unsure = p.filter((x) => x.availability !== 'confirmee');
    return p.length
      ? {
          ok: !unsure.length,
          detail: unsure.length ? `À confirmer : ${unsure.map((x) => `${x.firstName} ${x.lastName}`).join(', ')}` : 'Toujours confirmées',
        }
      : null;
  },
  accord_profils: async (db, a) => {
    const m = await missions(db, a.id),
      open = m.filter((x) => x.agreed < x.headcount);
    return {
      ok: m.length > 0 && !open.length,
      detail: open.length ? `Accord à obtenir : ${open.map((x) => x.title).join(', ')}` : m.length ? 'Validation obtenue' : 'Aucune mission décrite',
    };
  },
  audit: async (db, a) => {
    const last = await lastAudit(db, a.id),
      closed = last?.status === 'clos',
      fresh = closed && since(last.closedAt, await lastReturn(db, a, 'audit')),
      later = fresh ? await unaudited(db, a.id, last.closedAt) : [];
    return {
      ok: fresh && !later.length,
      detail: !last
        ? 'À lancer'
        : !closed
          ? `En cours de traitement, score ${Math.round(last.score ?? 0)}`
          : !fresh
            ? 'L’audit clos date d’avant la reprise du dossier : à relancer'
            : later.length
              ? `${plural(later.length, 'contribution validée', 'contributions validées')} depuis l’audit (${later
                  .slice(0, 4)
                  .map((t) => t.code)
                  .join(', ')}) : à auditer`
              : `Clos, score ${Math.round(last.score)}`,
    };
  },
  bloquantes: async (db, a) => {
    const last = await lastAudit(db, a.id),
      b = last
        ? await n(db, `quality_findings where audit_id = $1 and severity = 'bloquante' and status in ('ouverte', 'acceptee', 'modifiee')`, [last.id])
        : 0;
    return {
      ok: !!last && b === 0,
      detail: b ? plural(b, 'anomalie bloquante non levée', 'anomalies bloquantes non levées') : last ? 'Aucune' : 'En attente de l’audit',
    };
  },
  score_audit: async (db, a, min) => {
    const last = await lastAudit(db, a.id),
      score = last?.score === null || last?.score === undefined ? null : Math.round(last.score);
    return { ok: score !== null && score >= min, detail: score === null ? 'Aucun audit' : `${score} sur 100, ${min} attendus` };
  },
  soumis: async (db, a) => {
    const mark = await lastReturn(db, a, 'chiffrage'),
      all = await db.q<any>(`select status, approved_at from estimate_versions where affair_id = $1 and status in ('soumis', 'approuve')`, [a.id]),
      ok = all.some((v) => v.status === 'soumis' || since(v.approvedAt, mark));
    return {
      ok,
      detail: ok
        ? 'Soumis'
        : all.length
          ? 'Prix approuvé avant la reprise du dossier : reprenez la version, puis soumettez-la, ou adoptez-la si rien ne change'
          : 'À construire puis à soumettre',
    };
  },
  approuve: async (db, a) => {
    const mark = await lastReturn(db, a, 'chiffrage'),
      all = await db.q<any>(`select approved_at from estimate_versions where affair_id = $1 and status = 'approuve'`, [a.id]),
      ok = all.some((v) => since(v.approvedAt, mark));
    return { ok, detail: ok ? 'Approuvé' : all.length ? 'Prix approuvé avant la reprise du dossier' : 'En attente de décision' };
  },
  deck: async (db, a) => {
    const d = await db.one<any>(
        `select status, validated_at from decks where affair_id = $1 and status <> 'remplace' order by version desc limit 1`,
        [a.id],
      ),
      good = d?.status === 'valide' && since(d.validatedAt, await lastReturn(db, a, 'proposition'));
    return {
      ok: good,
      detail: d
        ? good
          ? 'Validée'
          : d.status === 'valide'
            ? 'Validée avant la reprise du dossier : à recomposer'
            : 'À faire valider'
        : 'À composer',
    };
  },
  prix: async (db, a) => {
    if (a.consultationType === 'RFI') return null;
    const d = await db.one<any>(
      `select d.estimate_version_id, (select v.id from estimate_versions v where v.affair_id = d.affair_id and v.status = 'approuve' order by v.approved_at desc limit 1) as approved from decks d where d.affair_id = $1 and d.status <> 'remplace' order by d.version desc limit 1`,
      [a.id],
    );
    return {
      ok: !!d && d.estimateVersionId === d.approved,
      detail: d && d.estimateVersionId !== d.approved ? 'La proposition ne reprend pas la dernière version approuvée' : 'Concordant',
    };
  },
  audit_a_jour: async (db, a) => {
    const audit = await db.one<any>(`select closed_at from quality_audits where affair_id = $1 and status = 'clos' order by number desc limit 1`, [
      a.id,
    ]);
    if (!audit) return null;
    const later = await unaudited(db, a.id, audit.closedAt);
    return {
      ok: !later.length,
      detail: later.length
        ? `${plural(later.length, 'contribution validée', 'contributions validées')} depuis l’audit : ${later
            .slice(0, 4)
            .map((t) => t.code)
            .join(', ')}`
        : 'Toutes relues par l’audit',
    };
  },
  delai: async (_, a, min) => {
    const left = a.dueAt ? businessDaysBetween(today(), dayOf(a.dueAt)) : null;
    return {
      ok: left !== null && left >= min,
      detail: left === null ? 'Date limite inconnue' : `${plural(Math.max(left, 0), 'jour ouvré restant', 'jours ouvrés restants')}, ${min} demandés`,
    };
  },
  remise: async (_, a) => ({ ok: !!a.submittedAt, detail: a.submittedAt ? 'Date et canal enregistrés' : 'À enregistrer après dépôt' }),
  resultat: async (_, a) => ({ ok: !!a.outcome, detail: a.outcome ? 'Renseigné' : 'En attente de la décision du client' }),
  rex: async (db, a) => {
    const r = await db.one<any>(`select answers, completed_at from retrospectives where affair_id = $1`, [a.id]),
      miss = missingAnswers(r?.answers ?? {});
    return {
      ok: !!r?.completedAt && !miss.length,
      detail: miss.length ? `À compléter : ${miss.join(', ')}` : r?.completedAt ? 'Validé' : 'À valider',
    };
  },
  manuel: async (_, a, __, id) => {
    const done = a.stepChecks?.[`${a.step ?? a.stage}/${id}`];
    return { ok: !!done, detail: done ? `Coché par ${done.by}` : 'À cocher quand c’est fait' };
  },
};
