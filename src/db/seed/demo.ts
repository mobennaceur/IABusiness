/**
 * Jeu de démonstration. Les affaires en cours sont construites en passant par l'API, avec les comptes et les droits de chacun :
 * le jeu ne peut donc contenir que des états que l'application sait produire. Les dates sont ensuite étalées sur les semaines écoulées.
 */
import type { Hono } from 'hono';
import { stageFlow, STAGES, type Stage } from '@shared/domain.ts';
import { ensureWorkflow } from '../../api/modules/workflow-engine.ts';
import { loadFonts } from '@engine/pdf.ts';
import { OFFERS, offerPdf } from './offers.ts';
import { ACTIVITIES } from './reference.ts';
import {
  addBusinessDays,
  addDays,
  businessDaysBetween,
  dayOf,
  formatDay,
  isBusinessDay,
  maxDay,
  minDay,
  nextBusinessDay,
  parisToIso,
  previousBusinessDay,
  today,
  type Day,
} from '@shared/dates.ts';
import { schedule } from '@engine/planning/schedule.ts';
import { durationOf } from '@engine/planning/packages.ts';
import { normalize } from '@engine/text.ts';
import { client, type Client } from '../../api/client.ts';
import { openSession } from '../../api/kernel/auth.ts';
import { newId } from '../../api/kernel/crypto.ts';
import type { Db } from '../../api/kernel/db.ts';
import { reseal } from '../../api/kernel/journal.ts';
import type { Core, Host } from '../../api/kernel/core.ts';
import { lessonsOf } from '../../api/modules/rex-form.ts';
import type { BaseIds } from './base.ts';
import * as dossiers from './consultations.ts';
import { brevanneTexts, meridiaTexts, saoneTexts, solenneTexts, vauclairTexts, type Text } from './contributions.ts';
import { LOGOS } from './logos.ts';
import { receive } from '../../api/modules/connectors/intake.ts';
import { DEALS, LEVELS, SKILLS } from './history.ts';
import { CLIENTS, CONSULTANTS, monthsAgo, PAST, USERS } from './people.ts';
import { DEMO_RATES } from './reference.ts';
import { installExpress, installStrategic } from './workflows.ts';

export interface Scene {
  core: Core;
  host: Host;
  api: Hono;
  idle(): Promise<void>;
  base: BaseIds;
  report?(percent: number, step: string): void | Promise<void>;
}
/** Heure passée d'un jour ouvré : avant cette heure-là, celle du jour ouvré précédent. */
const earlier = (d: Day, time: string): string => {
  const at = parisToIso(d, time);
  return Date.parse(at) < Date.now() ? at : parisToIso(previousBusinessDay(addDays(d, -1)), time);
};
const biz = (d: Day) => nextBusinessDay(d),
  RULES = { engine: 'regles' },
  TO_REVIEW = 'Modernisation de la maintenance terrain';

export async function installDemo(s: Scene): Promise<void> {
  const { host, api, idle, base } = s,
    db = host.db,
    now = today(),
    say = async (p: number, t: string) => {
      await s.report?.(p, t);
    };
  await say(4, 'Équipes, clients et vivier');
  const user: Record<string, string> = {},
    org: Record<string, string> = {},
    sessions = new Map<string, Client>();
  await db.tx(async (t) => {
    await t.insert(
      'users',
      USERS.map(([key, firstName, lastName, jobTitle, , division, activity]) => ({
        id: (user[key] = newId('usr')),
        email: `${normalize(firstName)}.${normalize(lastName)}@orvelane.exemple`.replace(/ /g, '-'),
        firstName,
        lastName,
        jobTitle,
        divisionId: division ? base.divisions[division] : null,
        activityId: activity ? base.activities[activity] : null,
        createdAt: `${addDays(now, -400)}T08:00:00Z`,
      })),
    );
    await t.insert(
      'user_roles',
      USERS.map(([key, , , , role]) => ({ userId: user[key], roleId: base.roles[role] })),
    );
    for (const [d, u] of [
      ['infra', 'delattre'],
      ['appli', 'marchetti'],
      ['conseil', 'aumont'],
    ] as const)
      await t.update('divisions', base.divisions[d]!, { directorId: user[u] });
    for (const [key, , , , role, , activity] of USERS)
      if (role === 'responsable_activite') await t.update('activities', base.activities[activity!]!, { leadId: user[key] });
    await t.insert(
      'clients',
      CLIENTS.map(([key, name, sector, sizeLabel, city, description]) => ({
        id: (org[key] = newId('cli')),
        name,
        sector,
        sizeLabel,
        city,
        description,
        createdBy: user.vasseur,
      })),
    );
    await t.insert(
      'client_contacts',
      [
        ['vauclair', 'Agnès Rivoire', 'Responsable des achats', 'a.rivoire@vauclair.exemple'],
        ['brevanne', 'Loïc Menard', 'Responsable informatique', 'l.menard@brevanne.exemple'],
        ['solenne', 'Sandrine Hoarau', 'Responsable plateforme', 's.hoarau@solenne.exemple'],
        ['meridia', 'Fabien Castel', 'Directeur de la relation locataires', 'f.castel@meridia.exemple'],
      ].map(([k, name, role, email]) => ({ id: newId('ctc'), clientId: org[k!], name, role, email })),
    );
    const cardId = newId('gri');
    await t.insert('rate_cards', {
      id: cardId,
      name: 'Grille générale (démonstration)',
      source: 'Valeurs fictives livrées avec la démonstration',
      validFrom: `${+now.slice(0, 4) - 1}-01-01`,
      createdBy: user.garnier,
    });
    await t.insert(
      'rates',
      Object.entries(DEMO_RATES).flatMap(([profile, by]) =>
        Object.entries(by).map(([seniority, [dailyRate, dailyCost]]) => ({
          id: newId('tar'),
          rateCardId: cardId,
          profileId: base.profiles[profile],
          seniority,
          dailyRate,
          dailyCost,
        })),
      ),
    );
    await t.insert(
      'consultants',
      CONSULTANTS.map((k, i) => {
        const skills = k.k.map(([name, years]) => ({ name, years })),
          experiences = k.xp.map(([role, sector, months, description]) => ({ role, sector, months, description, skills: [] })),
          confirmed = k.av === 'confirmee',
          availableFrom = k.free === null ? null : biz(addDays(now, k.free));
        return {
          id: newId('csl'),
          source: 'local',
          firstName: k.p,
          lastName: k.n,
          title: k.t,
          seniority: k.s,
          years: k.y,
          city: k.c,
          mobility: k.mob ?? [],
          remote: true,
          dailyRate: k.r,
          languages: (k.lang ?? []).map(([name, level]) => ({ name, level })),
          certifications: k.cert ?? [],
          skills,
          experiences,
          updatedAt: parisToIso(previousBusinessDay(addDays(now, -(2 + ((i * 9) % 47)))), '10:12'),
          availability: k.av,
          availableFrom: k.av === 'inconnue' ? null : availableFrom,
          availabilityNote: confirmed
            ? 'Confirmée par entretien téléphonique et courriel'
            : k.av === 'declaree'
              ? 'Déclarée par le consultant, à confirmer'
              : null,
          availabilityBy: confirmed ? user.lacaze : null,
          availabilityAt: confirmed ? `${previousBusinessDay(addDays(now, -2))}T09:30:00Z` : null,
          searchText: normalize(
            [k.p, k.n, k.t, k.c, ...skills.map((x) => x.name), ...(k.cert ?? []), ...experiences.map((x) => `${x.role} ${x.sector}`)].join(' '),
          ),
        };
      }),
    );
  });
  await db.tx(async (t) => {
    const skill = new Map(SKILLS.map(([name]) => [name, newId('cmp')]));
    await t.insert(
      'skills',
      SKILLS.map(([name, category, activity]) => ({ id: skill.get(name), name, category, activityId: base.activities[activity] })),
    );
    await t.insert(
      'user_skills',
      Object.entries(LEVELS).flatMap(([key, l]) => l.map(([name, level]) => ({ userId: user[key], skillId: skill.get(name), level }))),
    );
    await t.insert(
      'past_deals',
      DEALS.map(([months, clientName, sector, serviceType, budget, ratio, days, outcome], n) => {
        const decidedOn = biz(monthsAgo(now, months)),
          submittedOn = previousBusinessDay(addDays(decidedOn, -35));
        return {
          id: newId('pas'),
          label: `${sector}, dossier ${String(n + 1).padStart(2, '0')}`,
          clientName,
          clientId: org[CLIENTS.find((x) => x[1] === clientName)?.[0] ?? ''] ?? null,
          sector,
          serviceType,
          consultationType: serviceType === 'regie' ? 'RFQ' : 'RFP',
          budget: budget * 1000,
          amount: Math.round(budget * ratio) * 1000,
          receivedOn: addBusinessDays(submittedOn, -days),
          submittedOn,
          decidedOn,
          outcome,
          source: 'Historique fictif livré avec la démonstration',
        };
      }),
    );
  });
  for (const key of Object.keys(user)) sessions.set(key, client(api, (await openSession(db, user[key]!, new Request('http://adjugo.local/'))).token));
  const as = (key: string) => sessions.get(key)!,
    keyOf = new Map(Object.entries(user).map(([k, id]) => [id, k])),
    by = (id: string) => as(keyOf.get(id)!);
  const ACTIVITY_OF = new Map(Object.entries(base.activities).map(([k, id]) => [id, k])),
    leadOf = (id: string | null) => (id ? USERS.find((u) => u[4] === 'responsable_activite' && u[6] === ACTIVITY_OF.get(id))![0] : null),
    helper = (id: string | null) => (id ? (USERS.find((u) => u[4] === 'contributeur' && u[6] === ACTIVITY_OF.get(id))?.[0] ?? null) : null);

  /* Un logo reste à valider : la charte d'un client ne s'utilise pas sans contrôle. */
  for (const [k, png] of Object.entries(LOGOS)) {
    const f = new FormData();
    f.append('fichier', new File([Uint8Array.from(atob(png), (x) => x.charCodeAt(0))], `logo-${k}.png`, { type: 'image/png' }));
    f.append('source', 'Logo fictif dessiné pour la démonstration');
    await as('vasseur').upload(`/clients/${org[k]}/logo`, f);
    if (k !== 'concordance') await as('vasseur').post(`/clients/${org[k]}/logo/validation`, { accept: true });
  }
  await say(10, 'Affaires antérieures et retours d’expérience');
  await installPast(db, now, user, org, base);
  await installExpress(as('noel'));
  await say(11, 'Catalogue d’offres');
  const fonts = await loadFonts(s.core.asset);
  for (const o of OFFERS) {
    const { activity, state, dossier: _d, engagements: _e, ...raw } = o,
      lead = leadOf(base.activities[activity]!)!,
      c = as(lead),
      pair = (l: [string, string][]) => l.map(([title, text]) => ({ title, text }));
    const { id } = await c.post('/offres', {
      activityId: base.activities[activity],
      content: {
        ...raw,
        structure: pair(raw.structure),
        method: pair(raw.method),
        services: pair(raw.services),
        cases: raw.cases.map(([title, context, result, year, citable]) => ({ title, context, result, year, citable })),
      },
    });
    if (state === 'brouillon') continue;
    const f = new FormData();
    f.append(
      'fichier',
      new File([(await offerPdf(o, host.tenant.name, ACTIVITIES.find((a) => a.key === activity)!.name, fonts)) as BlobPart], `${o.name}.pdf`, {
        type: 'application/pdf',
      }),
    );
    await c.upload(`/offres/${id}/brouillon/pdf`, f, 'PUT');
    await c.post(`/offres/${id}/soumission`, { note: state === 'soumise' ? 'Engagements de restauration ajoutés' : 'Première publication' });
    if (state === 'publiee') await as('vasseur').post(`/offres/${id}/decision`, { decision: 'publier' });
  }
  await idle();

  /* ---------- Étapes communes, jouées par les personnes concernées ---------- */
  interface Spec {
    client: string;
    owner: string;
    division: string;
    name: string;
    ref: string;
    consultation: 'RFI' | 'RFP' | 'RFQ';
    service: 'forfait' | 'regie' | 'mco';
    received: number;
    docs: dossiers.DemoDoc[];
    questions: Day | null;
    due: Day;
    dueTime: string;
    defense?: Day;
    priority: string;
    budget?: number;
    restricted?: boolean;
    summary: string;
    go?: string;
  }
  const marks: { id: string; from: number; to: number; start: Day; end: Day }[] = [];
  /** Les échéances se comptent en jours ouvrés depuis le dernier jour travaillé : ouverte un dimanche ou un jour férié, la démonstration raconte la même situation qu'en semaine. */
  const within = (days: number): Day => addBusinessDays(previousBusinessDay(now), Math.round((days * 5) / 7));
  /** Un dossier se reçoit un jour ouvré, et la réponse se lance le suivant. */
  const received = (a: Spec): Day => within(-a.received),
    launched = (a: Spec): Day => biz(addDays(received(a), 1));
  const create = async (a: Spec): Promise<string> => {
    const c = as(a.owner),
      from = Date.now(),
      { id } = await c.post('/affaires', {
        name: a.name,
        clientId: org[a.client],
        consultationRef: a.ref,
        consultationType: a.consultation,
        serviceType: a.service,
        divisionId: base.divisions[a.division],
        estimatedBudget: a.budget ?? null,
        publishedOn: previousBusinessDay(addDays(received(a), -2)),
        receivedOn: received(a),
        questionsDueOn: a.questions,
        dueAt: parisToIso(a.due, a.dueTime),
        defenseOn: a.defense ?? null,
        priority: a.priority,
        confidentiality: a.restricted ? 'restreinte' : 'standard',
        summary: a.summary,
      });
    marks.push({ id, from, to: 0, start: received(a), end: now });
    await db.update('affairs', id, { launchedOn: launched(a) });
    for (const d of a.docs) {
      const f = new FormData(),
        bytes = await dossiers.render(d, CLIENTS.find((x) => x[0] === a.client)![1]);
      f.append('fichiers', new File([bytes as BlobPart], d.fileName));
      f.append('nature', d.kind);
      await c.upload(`/affaires/${id}/documents`, f);
    }
    await idle();
    if (a.go) await c.post(`/affaires/${id}/decision`, { decision: 'go', reason: a.go });
    return id;
  };
  const done = (id: string) => {
    marks.find((m) => m.id === id)!.to = Date.now();
  };
  const step = async (owner: string, id: string, to: Stage) => {
    await as(owner).post(`/affaires/${id}/etape`, { to });
  };
  const analyse = async (owner: string, id: string, review: 'tout' | 'aucun' | 'eliminatoires' = 'tout') => {
    const c = as(owner);
    await step(owner, id, 'analyse');
    await c.post(`/affaires/${id}/analyses`, RULES);
    await idle();
    const all = (await c.get(`/affaires/${id}/constats`)).findings ?? (await c.get(`/affaires/${id}/constats`)),
      list = all as any[],
      pick =
        review === 'tout'
          ? list
          : review === 'eliminatoires'
            ? list.filter((f) => f.category === 'eliminatoire' || f.category === 'contexte' || f.category === 'objectif')
            : [];
    if (pick.length) await c.post(`/affaires/${id}/constats/revue`, { ids: pick.map((f) => f.id), status: 'accepte' });
  };
  /** Plan généré, recalé sur la date de lancement réelle, puis réparti par chaque responsable d'activité. */
  const plan = async (owner: string, id: string, a: Spec) => {
    const c = as(owner);
    await c.post(`/affaires/${id}/plan`, { ...RULES, mode: 'creer' });
    await idle();
    const { tasks, edges } = await c.get(`/affaires/${id}/taches`),
      raw = tasks.filter((t: any) => t.review === 'a_revoir').map((t: any) => t.id),
      start = launched(a),
      work = tasks.filter((t: any) => t.gate !== 'remise'),
      ids = new Set(work.map((t: any) => t.id)),
      sc = schedule(
        work.map((t: any) => ({ id: t.id, duration: durationOf({ kind: t.kind, effort: t.effortDays, gate: t.gate }, a.service) })),
        edges.filter((e: any) => ids.has(e.taskId) && ids.has(e.dependsOnId)),
        start,
        addBusinessDays(a.due, -1),
      );
    for (const t of work) {
      const p = sc.tasks.get(t.id)!;
      await db.update('tasks', t.id, { startOn: p.start, dueOn: p.end });
    }
    // Sur une affaire, quelques tâches générées attendent encore leur relecture : c'est ce que voit un commercial au début des contributions.
    if (raw.length && a.name !== TO_REVIEW) await c.post(`/affaires/${id}/plan/relecture`, { ids: raw, decision: 'garder' });
    for (const t of work) {
      const lead = leadOf(t.activityId),
        h = helper(t.activityId);
      if (lead && h) await as(lead).patch(`/affaires/${id}/taches/${t.id}`, { assigneeId: user[h] });
    }
  };
  const write = async (owner: string, id: string, texts: Record<string, Text>, o: { missing?: string[] } = {}) => {
    const { tasks } = await as(owner).get(`/affaires/${id}/taches`);
    for (const t of tasks) {
      const has = t.deliverables.filter((d: any) => texts[d.title]);
      if (t.kind !== 'tache' || !has.length) {
        if (t.kind === 'tache' && t.deliverables.length) o.missing?.push(t.deliverables.map((d: any) => d.title).join(', '));
        continue;
      }
      const lead = leadOf(t.activityId) ?? owner,
        writer = by(t.assigneeId);
      for (const d of has) {
        const x = texts[d.title]!,
          state = x.state ?? 'valide',
          at = `/affaires/${id}/livrables/${d.id}`;
        if (x.rework) {
          await writer.post(`${at}/versions`, { content: x.content.trimEnd().split('\n').slice(0, -1).join('\n').trimEnd(), submit: true });
          await as(lead).post(`${at}/decision`, { accept: false, note: x.rework });
        }
        await writer.post(`${at}/versions`, { content: x.content, submit: state !== 'brouillon', origin: x.origin ?? 'humain' });
        if (state === 'valide') await as(lead).post(`${at}/decision`, { accept: true });
      }
      if (has.length === t.deliverables.length && has.every((d: any) => (texts[d.title]!.state ?? 'valide') === 'valide')) {
        await writer.patch(`/affaires/${id}/taches/${t.id}`, {
          acceptance: t.acceptance.map((k: any) => ({ ...k, done: true })),
          spentDays: Math.max(0.5, Math.round((t.effortDays ?? 1) * (0.9 + ((t.position * 7) % 5) / 12) * 2) / 2),
        });
        await as(lead).post(`/affaires/${id}/taches/${t.id}/statut`, { status: 'validee' });
      }
    }
  };
  const review = async (owner: string, id: string) => {
    const { tasks } = await as(owner).get(`/affaires/${id}/taches`),
      g = tasks.find((t: any) => t.gate === 'revue');
    if (g) await as(owner).post(`/affaires/${id}/taches/${g.id}/statut`, { status: 'validee' });
  };
  /** Audit lancé, recommandations traitées, puis clos. */
  const audit = async (owner: string, id: string) => {
    const c = as(owner),
      { id: auditId } = await c.post(`/affaires/${id}/audits`, RULES);
    await idle();
    const { findings } = await c.get(`/affaires/${id}/audits`),
      boss = as(owner === 'ferrand' ? 'delattre' : 'marchetti');
    for (const [i, f] of findings.entries()) {
      const minor = f.severity === 'mineure' && i % 3 === 0;
      await (f.severity === 'bloquante' ? boss : c).post(
        `/affaires/${id}/audits/${auditId}/recommandations/${f.id}`,
        minor
          ? { status: 'refusee', note: 'Formulation conservée : elle reprend les termes du client.' }
          : { status: 'traitee', note: 'Corrigé dans la contribution, relu avec son auteur.' },
      );
    }
    await c.post(`/affaires/${id}/audits/${auditId}/cloture`);
  };
  /** Chaque valideur traite les demandes qui l'attendent, jusqu'à la limite fixée. */
  const approve = async (limit = 99, comments: (string | undefined)[] = []) => {
    let n = 0;
    for (let again = true; again && n < limit;) {
      again = false;
      for (const [key] of USERS) {
        if (n >= limit) break;
        for (const a of await as(key).get('/validations?vue=a_decider')) {
          if (n >= limit) break;
          const st = a.steps.find((x: any) => x.status === 'a_decider' && x.approverIds.includes(user[key]));
          await as(key).post(`/validations/${st.id}/decision`, { decision: 'approuve', comment: comments[n % Math.max(1, comments.length)] });
          n++;
          again = true;
        }
      }
    }
    return n;
  };

  /* ---------- 1. MCO : proposition composée ---------- */
  await say(16, 'Coopérative Agri-Brévanne : maintien en condition opérationnelle');
  {
    const due = within(7),
      d = { questions: within(-20), due, defense: biz(addDays(due, 12)), start: biz(addDays(now, 75)) },
      a: Spec = {
        client: 'brevanne',
        owner: 'ferrand',
        division: 'infra',
        name: 'Maintien en condition opérationnelle du système d’information',
        ref: 'AGB-MCO-27',
        consultation: 'RFP',
        service: 'mco',
        received: 36,
        docs: dossiers.brevanne(d),
        questions: d.questions,
        due,
        dueTime: '16:00',
        defense: d.defense,
        priority: 'P1',
        budget: 3_900_000,
        summary: 'Reprise de l’exploitation de 38 applications, dont 7 critiques pour la campagne de collecte. Contrat de 36 mois.',
        go: 'Périmètre maîtrisé, équipe d’exploitation disponible et certification ISO 20000 en cours de validité.',
      };
    const id = await create(a),
      c = as('ferrand');
    await analyse('ferrand', id);
    await step('ferrand', id, 'contribution');
    await plan('ferrand', id, a);
    await write('ferrand', id, brevanneTexts(d));
    await review('ferrand', id);
    await step('ferrand', id, 'audit');
    await audit('ferrand', id);
    await step('ferrand', id, 'chiffrage');
    await c.post(`/affaires/${id}/chiffrages`, RULES);
    await idle();
    const v = (await c.get(`/affaires/${id}/chiffrages`))[0],
      full = await c.get(`/affaires/${id}/chiffrages/${v.id}`),
      empty = full.params.filter((p: any) => p.value === null && full.lines.some((l: any) => l.driver.startsWith(p.label.toLowerCase())));
    if (empty.length)
      await c.put(`/affaires/${id}/chiffrages/${v.id}/inducteurs`, {
        params: empty.map((p: any) => ({
          key: p.key,
          value: p.key === 'demandes_mois' ? 260 : p.key === 'duree_contrat' ? 36 : 1,
          status: 'hypothese',
          note:
            p.key === 'demandes_mois'
              ? 'Rapport constaté sur trois contrats comparables, révisé au réel après trois mois'
              : 'Hypothèse posée avec le responsable d’exploitation',
        })),
      });
    await c.patch(`/affaires/${id}/chiffrages/${v.id}`, {
      adjustment: { mode: 'p80', reason: 'Documentation incomplète et volume des demandes inconnu : prix calé sur un niveau prudent' },
    });
    await c.post(`/affaires/${id}/chiffrages/${v.id}/soumission`, {
      note: 'Prix séparé pour la prise en charge, la redevance et les interventions ponctuelles.',
    });
    await step('ferrand', id, 'validation');
    await approve(99, [
      'Conforme au dispositif relu avec l’équipe.',
      undefined,
      'Effectif d’astreinte vérifié, accord pour l’engagement de quatre heures.',
      undefined,
    ]);
    await step('ferrand', id, 'proposition');
    await c.post(`/affaires/${id}/propositions`, RULES);
    await idle();
    done(id);
  }
  /* ---------- 2. Forfait : validation du prix en cours ---------- */
  await say(40, 'Habitat Meridia : refonte de l’extranet');
  {
    const due = within(11),
      d = { questions: within(-14), due, start: biz(addDays(now, 60)), live: biz(addDays(now, 60 + 250)) },
      a: Spec = {
        client: 'meridia',
        owner: 'roussel',
        division: 'appli',
        name: 'Refonte de l’extranet locataires',
        ref: 'HM-EXT-27',
        consultation: 'RFP',
        service: 'forfait',
        received: 29,
        docs: dossiers.meridia(d),
        questions: d.questions,
        due,
        dueTime: '12:00',
        priority: 'P2',
        budget: 380_000,
        summary: 'Portail pour 41 000 locataires : paiement, suivi des pannes, attestations. Échanges avec Salesforce et SAP.',
        go: 'Client connu, technologies maîtrisées, équipe disponible au démarrage.',
      };
    const id = await create(a),
      c = as('roussel');
    await analyse('roussel', id);
    await step('roussel', id, 'contribution');
    await plan('roussel', id, a);
    await write('roussel', id, meridiaTexts(d));
    await review('roussel', id);
    await finish(db, id, user, by, leadOf, 'roussel');
    await step('roussel', id, 'audit');
    await audit('roussel', id);
    await step('roussel', id, 'chiffrage');
    await c.post(`/affaires/${id}/chiffrages`, RULES);
    await idle();
    const v = (await c.get(`/affaires/${id}/chiffrages`))[0],
      full = await c.get(`/affaires/${id}/chiffrages/${v.id}`);
    const open = full.params.filter((p: any) => p.value === null);
    if (open.length)
      await c.put(`/affaires/${id}/chiffrages/${v.id}/inducteurs`, {
        params: open.map((p: any) => ({
          key: p.key,
          value: p.key === 'duree_contrat' ? 12 : 8,
          status: 'hypothese',
          note:
            p.key === 'duree_contrat'
              ? 'Support chiffré sur la première année, le temps de la garantie'
              : 'Huit incidents par mois retenus avec le responsable d’exploitation, à confirmer au cadrage',
        })),
      });
    await c.patch(`/affaires/${id}/chiffrages/${v.id}`, {
      adjustment: { mode: 'p80', reason: 'Qualité des comptes SAP non vérifiée : provision calée sur le niveau prudent' },
    });
    await c.post(`/affaires/${id}/chiffrages/${v.id}/soumission`, { note: 'Version simplifiée proposée en option, hors prix.' });
    await step('roussel', id, 'validation');
    await approve(7, [
      'Charges cohérentes avec l’abaque de l’équipe.',
      undefined,
      'Accord. La qualité des comptes SAP reste à contrôler dès le cadrage.',
      undefined,
      undefined,
    ]);
    done(id);
  }
  /* ---------- 3. Forfait : audit à traiter ---------- */
  await say(56, 'Énergies de Saône-Vive : audit du dossier');
  {
    const due = within(14),
      d = { questions: within(-9), due, start: biz(addDays(now, 70)), live: biz(addDays(now, 70 + 230)) },
      a: Spec = {
        client: 'saone',
        owner: 'roussel',
        division: 'appli',
        name: 'Supervision des bornes de recharge',
        ref: 'ESV-IRVE-06',
        consultation: 'RFP',
        service: 'forfait',
        received: 23,
        docs: dossiers.saone(d),
        questions: d.questions,
        due,
        dueTime: '17:00',
        priority: 'P2',
        summary: 'Collecte et supervision de 640 bornes, portail pour 312 communes.',
        go: 'Projet proche de la supervision déjà réalisée pour un autre client.',
      };
    const id = await create(a);
    await analyse('roussel', id);
    await step('roussel', id, 'contribution');
    await plan('roussel', id, a);
    await write('roussel', id, saoneTexts());
    await review('roussel', id);
    await finish(db, id, user, by, leadOf, 'roussel');
    await step('roussel', id, 'audit');
    await as('roussel').post(`/affaires/${id}/audits`, RULES);
    await idle();
    done(id);
  }
  /* ---------- 4. Forfait multi-activités : contributions en cours, dont une en retard ---------- */
  await say(68, 'Régie des Transports de Vauclair : contributions en cours');
  {
    const due = within(26),
      d = { questions: within(3), due, defense: biz(addDays(due, 14)), start: biz(addDays(due, 50)), live: biz(addDays(due, 50 + 345)) },
      a: Spec = {
        client: 'vauclair',
        owner: 'roussel',
        division: 'appli',
        name: 'Modernisation de la maintenance terrain',
        ref: 'RTV-2027-014',
        consultation: 'RFP',
        service: 'forfait',
        received: 12,
        docs: dossiers.vauclair(d),
        questions: d.questions,
        due,
        dueTime: '12:00',
        defense: d.defense,
        priority: 'P1',
        budget: 1_500_000,
        summary: 'Application mobile sans connexion pour 620 techniciens, portail de dépôt, intégration à la GMAO et première brique prédictive.',
        go: 'Offre stratégique : référence transport, équipes mobile et données disponibles.',
      };
    const id = await create(a),
      c = as('roussel');
    await analyse('roussel', id);
    await step('roussel', id, 'contribution');
    await plan('roussel', id, a);
    await write('roussel', id, vauclairTexts());
    const { tasks } = await c.get(`/affaires/${id}/taches`),
      find = (re: RegExp) => tasks.find((t: any) => re.test(t.title));
    const arch = find(/architecture cible/),
      ref = find(/références comparables/),
      heb = find(/hébergement/);
    if (arch) {
      await by(arch.assigneeId).patch(`/affaires/${id}/taches/${arch.id}`, { progress: 35, spentDays: 1 });
      await c.post(`/affaires/${id}/commentaires`, {
        type: 'tache',
        id: arch.id,
        body: 'Le délai de rétablissement de 4 heures conditionne la réplication. Peut-on partir sur cette valeur sans attendre la réponse de la Régie ?',
      });
      await as('garrel').post(`/affaires/${id}/commentaires`, {
        type: 'tache',
        id: arch.id,
        body: 'Oui, nous retenons 4 heures, la valeur la plus exigeante. L’écart de coût sera chiffré si la Régie confirme 8 heures.',
      });
    }
    if (ref)
      await c.post(`/affaires/${id}/taches/${ref.id}/statut`, {
        status: 'bloquee',
        reason: 'Accord écrit du client transport attendu pour citer la référence.',
      });
    if (heb) await as('lacaze').patch(`/affaires/${id}/taches/${heb.id}`, { contributorIds: [user.leclerc] });
    const q = await c.get(`/affaires/${id}/questions`);
    for (const x of q.slice(0, 3)) await c.patch(`/affaires/${id}/questions/${x.id}`, { status: 'posee' });
    const lessons = await c.get(`/affaires/${id}/connaissance`);
    for (const u of lessons.slice(0, 2)) await c.post(`/affaires/${id}/connaissance/${u.id}`, { decision: 'retenue' });
    if (lessons[4])
      await c.post(`/affaires/${id}/connaissance/${lessons[4].id}`, {
        decision: 'ecartee',
        reason: 'Volumes et contraintes trop éloignés de ceux de la Régie.',
      });
    done(id);
  }
  /* ---------- 5. Régie : profils à comparer ---------- */
  await say(82, 'Banque Solenne : recherche de profils');
  {
    const due = within(9),
      d = { due, start: biz(addDays(now, 40)) },
      a: Spec = {
        client: 'solenne',
        owner: 'kessler',
        division: 'infra',
        name: 'Renfort de l’équipe plateforme cloud',
        ref: 'SOL-AT-118',
        consultation: 'RFQ',
        service: 'regie',
        received: 6,
        docs: dossiers.solenne(d),
        questions: null,
        due,
        dueTime: '18:00',
        priority: 'P2',
        summary: 'Un architecte AWS et deux ingénieurs DevOps à Lyon, pour 12 mois.',
        go: 'Client référencé, profils présents dans le vivier.',
      };
    const id = await create(a),
      c = as('kessler');
    await analyse('kessler', id);
    const flow = stageFlow('regie', 'RFQ');
    if (flow.includes('contribution')) {
      await step('kessler', id, 'contribution');
      await plan('kessler', id, a);
    }
    await step('kessler', id, 'staffing');
    if (!flow.includes('contribution')) await plan('kessler', id, a);
    await write('kessler', id, solenneTexts());
    await c.post(`/affaires/${id}/missions/extraction`, RULES);
    const missions = await c.get(`/affaires/${id}/missions`);
    for (const m of missions) await c.post(`/affaires/${id}/missions/${m.id}/matching`);
    const top = (await c.get(`/affaires/${id}/missions/${missions[0].id}/candidatures`))[0];
    await c.patch(`/affaires/${id}/candidatures/${top.id}`, { status: 'shortlist', note: 'Expérience bancaire récente et certification attendue.' });
    done(id);
  }
  /* ---------- 6. Diffusion restreinte, analyse à relire ---------- */
  await say(90, 'Ateliers Portelune et Mutuelle Concordance');
  {
    const due = within(25),
      d = { questions: within(9), due, start: biz(addDays(now, 80)) },
      id = await create({
        client: 'portelune',
        owner: 'kessler',
        division: 'infra',
        name: 'Migration du système d’information industriel',
        ref: 'PTL-SI-11',
        consultation: 'RFP',
        service: 'forfait',
        received: 4,
        docs: dossiers.portelune(d),
        questions: d.questions,
        due,
        dueTime: '12:00',
        priority: 'P3',
        restricted: true,
        summary: 'Sortie d’une plateforme obsolète de 46 serveurs. Consultation confidentielle.',
        go: 'Méthode de bascule déjà appliquée au port de Lanvézac.',
      });
    await analyse('kessler', id, 'aucun');
    done(id);
  }
  {
    const due = within(28),
      d = { questions: within(12), due },
      id = await create({
        client: 'concordance',
        owner: 'roussel',
        division: 'appli',
        name: 'Plateforme de données de santé',
        ref: 'RFI-DATA-09',
        consultation: 'RFI',
        service: 'forfait',
        received: 1,
        docs: dossiers.concordance(d),
        questions: d.questions,
        due,
        dueTime: '12:00',
        priority: 'P3',
        summary: 'Demande d’information avant un appel d’offres au second semestre.',
      });
    done(id);
  }

  /* ---------- Contexte concurrentiel, prévisions et missions d'agents ---------- */
  await say(92, 'Prévisions et agents');
  const affairs = new Map(
      (await db.q<any>(`select a.id, a.name, a.stage, a.owner_id from affairs a where a.stage not in ('resultat', 'rex', 'cloture')`)).map((a) => [
        a.name as string,
        a,
      ]),
    ),
    of = (name: string) => affairs.get(name)!;
  for (const [name, context] of [
    [
      'Modernisation de la maintenance terrain',
      { incumbent: 'concurrent', rivals: 5, relation: 1, note: 'Le prestataire en place tient la maintenance de Carl Source.' },
    ],
    ['Maintien en condition opérationnelle du système d’information', { incumbent: 'aucun', rivals: 3, relation: 2 }],
    ['Refonte de l’extranet locataires', { incumbent: 'concurrent', rivals: 4, relation: 2 }],
    ['Supervision des bornes de recharge', { rivals: 4, relation: 1 }],
  ] as const)
    if (of(name)) await by(of(name).ownerId).put(`/affaires/${of(name).id}/contexte`, context);
  for (const a of affairs.values()) {
    if (a.stage !== 'qualification') await by(a.ownerId).post(`/affaires/${a.id}/prevision`);
  }
  const team = of('Modernisation de la maintenance terrain'),
    first = of('Migration du système d’information industriel');
  if (team) await by(team.ownerId).post(`/affaires/${team.id}/agents`, {});
  if (first) await by(first.ownerId).post(`/affaires/${first.id}/agents`, { agents: ['exigences', 'offres', 'competences', 'conformite'] });
  await idle();

  // Publié après les affaires en cours : celles-ci gardent le parcours avec lequel elles ont commencé.
  await installStrategic(as('noel'));
  await say(94, 'Consultations reçues');
  for (const a of dossiers.ARRIVALS) {
    const due = biz(addDays(now, a.due)),
      d = { questions: previousBusinessDay(addDays(due, -10)), due, start: biz(addDays(due, 60)) },
      files = await Promise.all(a.docs(d).map(async (x) => ({ name: x.fileName, type: '', bytes: await dossiers.render(x, a.client) })));
    await receive(host, {
      connectionId: null,
      source: 'exemple',
      externalId: a.title,
      title: a.title,
      clientName: a.client,
      sender: a.sender,
      summary: a.summary,
      amount: a.amount ?? null,
      dueAt: parisToIso(due, '12:00'),
      receivedAt: earlier(previousBusinessDay(addDays(now, -a.in)), '08:40'),
      data: { exemple: true },
      files,
    });
  }
  await say(95, 'Mise en place du calendrier');
  await db.tx(async (t) => {
    await spread(t, marks, now);
  });
  await s.core.root.tx((t) => recount(t, host.tenant.id));
  // Qui est là, qui ne l'est pas : l'équipe se lit d'un coup d'œil.
  for (const [key, presence, note, until] of [
    ['thevenot', 'occupe', 'En atelier chez un client', null],
    ['perrin', 'absent', 'Congés', 6],
    ['mercier', 'occupe', 'Soutenance à préparer', null],
    ['aumont', 'absent', 'Formation', 2],
  ] as const)
    await db.q(`update users set presence = $2, presence_note = $3, away_from = $4, away_until = $5 where id = $1`, [
      user[key],
      presence,
      note,
      until ? addDays(now, -1) : null,
      until ? addDays(now, until) : null,
    ]);
  // Personne ne s'est encore connecté : ces sessions n'ont servi qu'au chargement.
  await db.q(`delete from sessions`);
  await db.q(`update users set last_login_at = null`);
  await db.q(`update jobs set created_at = now() - interval '1 day', started_at = now() - interval '1 day', finished_at = now() - interval '1 day'`);
  await say(96, 'Comptes de démonstration');
}

/** Valide les tâches de contribution restées sans texte de démonstration, avec un contenu court écrit par leur porteur. */
async function finish(
  db: Db,
  affairId: string,
  user: Record<string, string>,
  by: (id: string) => Client,
  leadOf: (id: string | null) => string | null,
  owner: string,
): Promise<void> {
  const rows = await db.q<any>(
    `select t.id, t.activity_id, t.assignee_id, t.effort_days, t.acceptance from tasks t where t.affair_id = $1 and t.kind = 'tache' and t.status not in ('validee', 'annulee') and coalesce(t.family, '') not in ('Chiffrage', 'Proposition')`,
    [affairId],
  );
  for (const t of rows) {
    const lead = leadOf(t.activityId) ?? owner,
      writer = by(t.assigneeId);
    for (const d of await db.q<any>(`select id, title, status from deliverables where task_id = $1 and status <> 'valide'`, [t.id])) {
      if (d.status !== 'soumis')
        await writer.post(`/affaires/${affairId}/livrables/${d.id}/versions`, {
          content: `Éléments réunis et contrôlés par l’équipe pour « ${d.title.toLowerCase()} ». Le détail figure dans les annexes du dossier.`,
          submit: true,
        });
      await by(user[lead]!).post(`/affaires/${affairId}/livrables/${d.id}/decision`, { accept: true });
    }
    await writer.patch(`/affaires/${affairId}/taches/${t.id}`, {
      spentDays: t.effortDays ?? 1,
      acceptance: t.acceptance.map((k: any) => ({ ...k, done: true })),
    });
    await by(user[lead]!).post(`/affaires/${affairId}/taches/${t.id}/statut`, { status: 'validee' });
  }
}

/** Reprise d'historique : affaires closes ou en attente de décision, avec prix approuvé et enseignements. */
async function installPast(db: Db, now: Day, user: Record<string, string>, org: Record<string, string>, base: BaseIds): Promise<void> {
  const count = new Map<string, number>(),
    version = await ensureWorkflow(db);
  await db.tx(async (t) => {
    for (const p of [...PAST].sort((a, b) => b.months - a.months)) {
      const decision = biz(monthsAgo(now, p.months)),
        sent = p.outcome ? previousBusinessDay(addDays(decision, -28)) : previousBusinessDay(addDays(now, -18)),
        received = previousBusinessDay(addDays(sent, -p.lead)),
        year = received.slice(0, 4),
        n = (count.get(year) ?? 0) + 1,
        id = newId('aff'),
        reference = `AFF-${year}-${String(n).padStart(3, '0')}`,
        flow = stageFlow(p.type, 'RFP'),
        owner = user[p.owner]!,
        due = parisToIso(biz(addDays(sent, 1)), '12:00'),
        end = biz(addDays(decision, 10));
      count.set(year, n);
      await t.insert('affairs', {
        id,
        reference,
        name: p.name,
        clientId: org[p.client],
        consultationType: 'RFP',
        serviceType: p.type,
        ownerId: owner,
        divisionId: base.divisions[p.division],
        receivedOn: received,
        launchedOn: biz(addDays(received, 1)),
        dueAt: due,
        priority: 'P2',
        stage: p.outcome ? 'cloture' : 'resultat',
        step: p.outcome ? 'cloture' : 'resultat',
        workflowVersionId: version,
        stageSince: `${p.outcome ? end : sent}T15:00:00Z`,
        goDecision: 'go',
        goReason: 'Décision reprise de l’historique',
        goBy: owner,
        goAt: `${biz(addDays(received, 1))}T10:00:00Z`,
        submittedAt: parisToIso(sent, '16:30'),
        submissionChannel: 'Plateforme de dématérialisation',
        outcome: p.outcome,
        outcomeOn: p.outcome ? decision : null,
        outcomeNote: p.rex?.motif ?? p.motif ?? null,
        awardedAmount: p.outcome === 'gagnee' ? Math.round(p.amount * 0.97) : null,
        closedAt: p.outcome ? `${end}T15:00:00Z` : null,
        summary: 'Affaire antérieure à la mise en service de Adjugo, reprise pour l’historique.',
        createdBy: owner,
        createdAt: `${received}T09:00:00Z`,
      });
      const total = businessDaysBetween(received, p.outcome ? end : now);
      const past = p.outcome ? flow : flow.slice(0, flow.indexOf('resultat') + 1);
      await t.insert(
        'stage_history',
        past.map((stage, i) => ({
          id: newId('stg'),
          affairId: id,
          fromStage: i ? past[i - 1] : null,
          toStage: stage,
          fromStep: i ? past[i - 1] : null,
          toStep: stage,
          stepLabel: STAGES[stage].label,
          actorId: owner,
          at: `${addBusinessDays(received, Math.min(total, Math.round((i / past.length) * total)))}T14:00:00Z`,
        })),
      );
      const estimateId = newId('chf'),
        versionId = newId('chv'),
        sell = p.amount,
        cost = Math.round(sell * (1 - p.margin));
      await t.insert('estimates', {
        id: estimateId,
        affairId: id,
        label: 'Offre de référence',
        kind: p.type,
        currentVersion: 1,
        approvedVersionId: null,
        createdBy: owner,
      });
      await t.insert('estimate_versions', {
        id: versionId,
        estimateId,
        affairId: id,
        version: 1,
        status: 'approuve',
        origin: 'humain',
        note: 'Total repris de l’historique, sans détail par ligne',
        horizonMonths: p.type === 'mco' ? 36 : 12,
        totals: {
          days: p.days,
          oneOff: p.type === 'mco' ? 0 : sell,
          transition: 0,
          monthly: p.type === 'mco' ? Math.round(sell / 36) : 0,
          recurring: p.type === 'mco' ? sell : 0,
          sell,
          cost,
          margin: sell - cost,
          marginRate: p.margin,
          adjustment: 0,
          adjustmentDays: 0,
          lines: 0,
          incomplete: 0,
          byLot: [],
          byProfile: [],
          averageRate: sell / p.days,
        },
        createdBy: owner,
        createdAt: `${addDays(sent, -4)}T10:00:00Z`,
        approvedAt: `${addDays(sent, -2)}T10:00:00Z`,
      });
      await t.update('estimates', estimateId, { approvedVersionId: versionId });
      if (!p.rex) {
        if (p.outcome)
          await t.insert('retrospectives', { affairId: id, answers: { motif: p.motif ?? '' }, completedAt: `${end}T14:00:00Z`, completedBy: owner });
        continue;
      }
      await t.insert('retrospectives', {
        affairId: id,
        answers: p.rex,
        estimatedDays: p.bid?.[0] ?? null,
        actualDays: p.bid?.[1] ?? null,
        completedAt: `${end}T14:00:00Z`,
        completedBy: owner,
      });
      const sector = CLIENTS.find((x) => x[0] === p.client)!,
        context = {
          serviceType: p.type,
          sector: sector[2],
          technologies: p.tech,
          topics: p.topics,
          users: p.users ?? null,
          applications: p.applications ?? null,
        };
      await t.insert(
        'knowledge',
        lessonsOf(p.rex, p.outcome ?? null).map(({ kind, title, body }) => ({
          id: newId('cns'),
          kind,
          title,
          body,
          tags: ['rex', ...p.tech.slice(0, 5)],
          context,
          affairId: id,
          sourceLabel: `REX ${reference}, ${sector[1]}`,
          divisionId: base.divisions[p.division],
          searchText: normalize(`${title} ${body} ${p.tech.join(' ')} ${sector[2]}`),
          createdBy: owner,
          createdAt: `${end}T14:30:00Z`,
        })),
      );
    }
  });
}

/** Le chargement n'est pas un usage : ce qu'il a compté rejoint le jour que portent les données, et ses connexions disparaissent. Sur la connexion propriétaire : une entreprise ne peut pas effacer ses compteurs. */
async function recount(root: Db, tenant: string): Promise<void> {
  await root.q(`delete from usage_counters where tenant_id = $1`, [tenant]);
  await root.q(
    `insert into usage_counters (tenant_id, day, metric, value) select $1, day, metric, sum(n) from (
    select at::date as day, 'affaires' as metric, 1::float8 as n from audit_log where tenant_id = $1 and object_type = 'affaire' and action = 'creer'
    union all select v.created_at::date, 'documents', 1 from document_versions v join documents d on d.id = v.document_id where v.tenant_id = $1 and d.affair_id is not null
    union all select created_at::date, 'octets', size from document_versions where tenant_id = $1
    union all select created_at::date, 'octets', pdf_size from offer_versions where tenant_id = $1 and pdf_size is not null
    union all select i.received_at::date, 'octets', (f->>'size')::float8 from intake i, jsonb_array_elements(i.files) f where i.tenant_id = $1
    union all select created_at::date, 'analyses', 1 from analysis_runs where tenant_id = $1 and finished_at is not null
    union all select created_at::date, 'taches', 1 from tasks where tenant_id = $1 and kind = 'tache'
    union all select started_at::date, 'missions_agents', 1 from agent_runs where tenant_id = $1 and parent_id is not null) x group by day, metric`,
    [tenant],
  );
}

/** Une version encore ouverte date de cette semaine. */
const stillOpen = (status: string) => status === 'soumise' || status === 'brouillon';
/** Étale sur les jours ouvrés écoulés les instants produits en quelques secondes par le chargement. */
async function spread(db: Db, marks: { id: string; from: number; to: number; start: Day; end: Day }[], now: Day): Promise<void> {
  await db.q(`select set_config('app.reprise', 'oui', true)`);
  const moments = await db.q<any>(
    `select c.table_name, c.column_name, exists (select 1 from information_schema.columns k where k.table_schema = 'public' and k.table_name = c.table_name and k.column_name = 'affair_id') as direct from information_schema.columns c where c.table_schema = 'public' and c.data_type = 'timestamp with time zone' and c.table_name not in ('affairs', 'sessions', 'users', 'jobs', 'settings', 'schema_migrations', 'audit_log', 'clients', 'consultants', 'integrations', 'knowledge', 'rate_cards', 'deck_templates', 'api_keys', 'approval_policies', 'blobs')`,
  );
  const LINK: Record<string, string> = {
    document_versions: `document_id in (select id from documents where affair_id = $3)`,
    deliverable_versions: `deliverable_id in (select id from deliverables where affair_id = $3)`,
    approval_steps: `approval_id in (select id from approvals where affair_id = $3)`,
    slides: `deck_id in (select id from decks where affair_id = $3)`,
  };
  // La durée mesurée d'une mission reste la sienne : seul son début change de date.
  const spans = await db.q<any>(
    `select id, started_at, extract(epoch from finished_at - started_at)::float8 as s from agent_runs where finished_at is not null`,
  );
  for (const m of marks) {
    const days = Math.max(1, businessDaysBetween(m.start, m.end)),
      last = Date.now() - 20 * 60_000;
    // Le plan existe avant que la première tâche commence : tout ce qui précède sa création se resserre sur les premiers jours, le reste occupe la suite.
    const plan = await db.one<any>(`select min(created_at) as at, min(coalesce(start_on, due_on)) as begin from tasks where affair_id = $1`, [m.id]),
      begin = plan?.begin ? maxDay(plan.begin, m.start) : null,
      k = plan?.at ? (Date.parse(plan.at) - m.from) / Math.max(1, m.to - m.from) : 0,
      d = begin ? Math.min(0.95, (Math.max(0, businessDaysBetween(m.start, begin)) + 0.03) / days) : 0;
    const bend = (u: number): number => (!begin || k <= 0 || k >= 1 ? u : u < k ? (u / k) * d : d + ((u - k) / (1 - k)) * (1 - d));
    /** Part écoulée du chargement → jour ouvré et heure de bureau. */
    const map = (iso: string): string => {
      const x = bend(Math.min(1, Math.max(0, (Date.parse(iso) - m.from) / Math.max(1, m.to - m.from)))) * days,
        day = Math.min(days, Math.floor(x)),
        date = addBusinessDays(isBusinessDay(m.start) ? m.start : biz(m.start), day),
        minute = Math.round((x - Math.floor(x)) * 540),
        at =
          Date.parse(parisToIso(date, `${String(9 + Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`)) +
          (Date.parse(iso) % 60_000);
      return new Date(Math.min(at, last - (1 - x / days) * 60_000)).toISOString();
    };
    const shift = async (table: string, column: string, where: string) => {
      const /* Lu à la microseconde : PostgreSQL les garde, et une date tronquée ne retrouverait plus sa ligne. */ old = (
          await db.q<any>(
            `select distinct to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as v from ${table} where ${where.replace('$3', '$1')} and ${column} is not null`,
            [m.id],
          )
        ).map((r) => r.v as string);
      if (old.length)
        await db.q(
          `update ${table} t set ${column} = x.b from unnest($1::timestamptz[], $2::timestamptz[]) as x(a, b) where t.${column} = x.a and t.${where}`,
          [old, old.map(map), m.id],
        );
    };
    for (const c of moments) {
      const where = c.direct ? 'affair_id = $3' : LINK[c.tableName];
      if (where) await shift(c.tableName, c.columnName, where);
    }
    for (const c of ['created_at', 'updated_at', 'stage_since', 'go_at']) await shift('affairs', c, 'id = $3');
    // Une contribution terminée l'a été à sa date prévue, à un jour près ; les horodatages suivent. L'audit, lui, porte sur des contributions déjà validées.
    const audit = await db.one<any>(`select created_at from quality_audits where affair_id = $1 order by number desc limit 1`, [m.id]),
      eve = audit ? previousBusinessDay(addDays(dayOf(audit.createdAt), -1)) : null;
    for (const t of await db.q<any>(
      `select id, start_on, due_on, position, completed_at, family from tasks where affair_id = $1 and status = 'validee'`,
      [m.id],
    )) {
      const planned = t.dueOn ?? dayOf(t.completedAt),
        wobble = t.position % 6 === 4 ? 1 : t.position % 3 === 0 ? -1 : 0,
        meant = minDay(addBusinessDays(maxDay(planned, m.start), wobble), previousBusinessDay(addDays(now, -1))),
        day = maxDay(eve && !['Chiffrage', 'Proposition'].includes(t.family) ? minDay(meant, maxDay(eve, m.start)) : meant, begin ?? m.start),
        at = `${day}T${String(9 + (t.position % 6)).padStart(2, '0')}:20:00Z`;
      await db.update('tasks', t.id, { completedAt: at, validatedAt: at, updatedAt: at });
    }
    await db.q(`update client_questions set asked_on = $2 where affair_id = $1 and asked_on is not null`, [
      m.id,
      previousBusinessDay(addDays(now, -1)),
    ]);
    await shift('audit_log', 'at', 'affair_id = $3');
  }
  await db.q(
    `update agent_runs r set finished_at = r.started_at + make_interval(secs => x.s) from unnest($1::text[], $2::float8[]) as x(id, s) where r.id = x.id`,
    [spans.map((x) => x.id), spans.map((x) => x.s)],
  );
  await db.q(
    `update agent_steps e set at = r.started_at + (e.at - x.at) from agent_runs r, unnest($1::text[], $2::timestamptz[]) as x(id, at) where r.id = e.run_id and x.id = r.id`,
    [spans.map((x) => x.id), spans.map((x) => x.startedAt)],
  );
  // Le catalogue et les workflows existaient avant ces affaires : chacun retrouve une date d'écriture, de validation et de publication.
  const at = (day: Day, time: string) => parisToIso(day, time),
    log = (type: string, id: string, by: Record<string, string>) =>
      Promise.all(
        Object.entries(by).map(([action, v]) =>
          db.q(`update audit_log set at = $3 where object_type = $1 and object_id = $2 and action = $4`, [type, id, v, action]),
        ),
      );
  for (const [i, o] of (
    await db.q<any>(`select o.id, v.id as version, v.status from offers o join offer_versions v on v.offer_id = o.id order by o.reference`)
  ).entries()) {
    const fresh = stillOpen(o.status),
      written = fresh ? previousBusinessDay(addDays(now, -3)) : biz(addDays(now, -(190 - i * 11))),
      sent = fresh ? minDay(addBusinessDays(written, 1), previousBusinessDay(addDays(now, -1))) : addBusinessDays(written, 1),
      out = addBusinessDays(written, fresh ? 1 : 3),
      first = at(written, '09:20'),
      asked = at(sent, '16:05'),
      done = at(out, '11:30');
    await db.q(
      `update offer_versions set created_at = $2, updated_at = $3, submitted_at = case when submitted_at is null then null else $3::timestamptz end, decided_at = case when decided_at is null then null else $4::timestamptz end, published_at = case when published_at is null then null else $4::timestamptz end where id = $1`,
      [o.version, first, asked, done],
    );
    await db.q(`update offers set created_at = $2, updated_at = $3 where id = $1`, [o.id, first, o.status === 'publiee' ? done : asked]);
    await log('offre', o.id, { creer: first, deposer: at(written, '10:45'), soumettre: asked, publier: done });
  }
  const steps: Record<string, [number, number]> = {
    'Réponse standard': [-400, -400],
    'Demande d’information': [-95, -94],
    'Consultation stratégique': [-16, -14],
  };
  for (const w of await db.q<any>(
    `select w.id, w.name, v.id as version, v.status from workflows w join workflow_versions v on v.workflow_id = w.id`,
  )) {
    const [a, b] = steps[w.name] ?? [-30, -29],
      made = at(biz(addDays(now, a)), '14:10'),
      out = at(biz(addDays(now, b)), '10:15'),
      draft = at(previousBusinessDay(addDays(now, -1)), '17:20');
    await db.q(
      `update workflow_versions set created_at = $2, updated_at = $2, published_at = case when status = 'publiee' then $3::timestamptz end where id = $1`,
      [w.version, w.status === 'brouillon' ? draft : made, out],
    );
    if (w.status !== 'brouillon') {
      await db.q(`update workflows set created_at = $2, updated_at = $2 where id = $1`, [w.id, made]);
      await log('workflow', w.id, { creer: made, modifier: made, publier: out });
    }
  }
  // Les affaires reprises de l'historique datent de leur clôture, et la fiche d'un client précède sa première affaire.
  await db.q(`update affairs set updated_at = stage_since where stage = 'cloture'`);
  await db.q(
    `update estimate_versions v set updated_at = coalesce(v.approved_at, v.created_at) from affairs a where a.id = v.affair_id and a.stage in ('cloture', 'resultat')`,
  );
  await db.q(
    `update estimates e set created_at = x.at from (select estimate_id, min(created_at) as at from estimate_versions group by estimate_id) x where x.estimate_id = e.id`,
  );
  await db.q(`update retrospectives set updated_at = completed_at where completed_at is not null`);
  for (const c of await db.q<any>(
    `select c.id, c.logo_document_id, c.logo_status, min(a.received_on)::text as first from clients c left join affairs a on a.client_id = c.id group by c.id`,
  )) {
    const made = biz(addDays(c.first ?? now, c.first ? -12 : -120)),
      logo = at(c.logoStatus === 'a_valider' ? previousBusinessDay(addDays(now, -1)) : made, '10:05'),
      kept = at(addBusinessDays(made, 1), '15:30');
    await db.q(
      `update clients set created_at = $2, updated_at = $3, logo_validated_at = case when logo_validated_at is null then null else $4::timestamptz end where id = $1`,
      [c.id, at(made, '09:40'), c.logoStatus === 'valide' ? kept : logo, kept],
    );
    for (const [table, key] of [
      ['documents', 'id'],
      ['document_versions', 'document_id'],
    ] as const)
      await db.q(`update ${table} set created_at = $2 where ${key} = $1`, [c.logoDocumentId, logo]);
    await db.q(
      `update audit_log set at = case when summary like 'Logo validé%' then $3::timestamptz else $2::timestamptz end where object_type = 'client' and object_id = $1`,
      [c.id, logo, kept],
    );
  }
  // Les avis suivent les faits qu'ils annoncent. Au-delà de deux jours ouvrés, ils ont été lus, sauf ce qui attend encore une décision.
  await db.q(
    `update notifications n set created_at = coalesce(case when n.title like 'Offre à valider%' then v.submitted_at else v.decided_at end, n.created_at) from offer_versions v where n.link = '/offres/' || v.offer_id`,
  );
  await db.q(`update notifications n set created_at = i.received_at from intake i where n.dedupe = 'reception-' || i.id`);
  await db.q(
    `update notifications set read_at = least(created_at + interval '3 hours', now()) where read_at is not null or (created_at < $1 and coalesce(dedupe, '') !~ '^(attente:|reception-)' and coalesce(link, '') not like '/validations?demande=%')`,
    [at(previousBusinessDay(addDays(previousBusinessDay(addDays(now, -1)), -1)), '00:00')],
  );
  // Les dates des affaires fictives viennent d'être replacées dans le passé : leurs rattachements comptent comme antérieurs aux réponses.
  await db.q(`update task_findings set linked_at = null`);
  await reseal(db);
  void formatDay;
}
