/**
 * Console d'exploitation de la démonstration : une équipe d'exploitation et des entreprises clientes fictives.
 * Leurs factures ne sont pas écrites à la main : le moteur de facturation rejoue chaque échéance à sa date. Ne s'installe que dans le navigateur.
 */
import { addDays, addMonths, diffDays, isBusinessDay, nextBusinessDay, previousBusinessDay, today, type Day } from '@shared/dates.ts';
import { normalize } from '@engine/text.ts';
import type { Core, Host } from '../../api/kernel/core.ts';
import { newId } from '../../api/kernel/crypto.ts';
import { advance } from '../../api/modules/platform/billing.ts';
import { recordPayment } from '../../api/modules/platform/invoices.ts';
import { resealPlatform } from '../../api/kernel/journal.ts';
import { provisionTenant } from '../../api/modules/platform/provision.ts';

const FIRST =
    'Adèle Basile Capucine Denis Elsa Fabrice Gaëlle Henri Iris Jonas Karine Léon Maëlle Nathan Odile Pascal Quentin Rose Simon Tessa Ugo Violette William Xavier Yaël Zoé'.split(
      ' ',
    ),
  LAST =
    'Arvieu Blandin Cordelle Dervaux Estève Frémont Guivarch Hallier Imbert Jacquemin Kerbrat Lanoë Marsac Nivelle Orsini Pradel Quemener Rivoal Sauvage Tardieu Urvoy Valette Wagner Yvon Zeller'.split(
      ' ',
    );
interface Org {
  key: string;
  name: string;
  sector: string;
  size: string;
  city: string;
  siren: string;
  seats: number;
  /** Mois écoulés depuis le premier jour payé ; nul pendant l'essai. */ months: number | null;
  /** Places ajoutées en cours de période, et jours écoulés depuis. */ added?: [number, number];
  /** Factures restées sans règlement, en partant de la dernière. */ unpaid?: number;
  method?: 'virement' | 'prelevement' | 'carte';
  use: number;
}
/** SIREN de démonstration : ils commencent par 000, une tranche que l'INSEE n'attribue pas, et leur clé de contrôle est juste. */
const ORGS: Org[] = [
  {
    key: 'valmorel',
    name: 'Valmorel Ingénierie',
    sector: 'Bureau d’études',
    size: '180 personnes',
    city: 'Annecy',
    siren: '000000018',
    seats: 20,
    months: 7,
    method: 'virement',
    use: 1,
  },
  {
    key: 'ondarra',
    name: 'Ondarra Systèmes',
    sector: 'Services numériques',
    size: '420 personnes',
    city: 'Bayonne',
    siren: '000000026',
    seats: 43,
    months: 5,
    added: [3, 12],
    method: 'prelevement',
    use: 2.1,
  },
  {
    key: 'brisemont',
    name: 'Brisemont Digital',
    sector: 'Conseil',
    size: '95 personnes',
    city: 'Lille',
    siren: '000000034',
    seats: 12,
    months: 4,
    unpaid: 2,
    method: 'virement',
    use: 0.6,
  },
  {
    key: 'talvere',
    name: 'Talvère Industries',
    sector: 'Industrie',
    size: '310 personnes',
    city: 'Belfort',
    siren: '000000042',
    seats: 8,
    months: 6,
    unpaid: 3,
    method: 'virement',
    use: 0.15,
  },
  {
    key: 'lysandre',
    name: 'Lysandre Santé',
    sector: 'Santé',
    size: '140 personnes',
    city: 'Tours',
    siren: '000000059',
    seats: 9,
    months: null,
    use: 0.8,
  },
];
const person = (n: number) => ({ firstName: FIRST[n % FIRST.length]!, lastName: LAST[(n * 7 + Math.floor(n / FIRST.length)) % LAST.length]! });

interface Step {
  day: Day;
  /** Le même jour, une place s'ajoute avant l'échéance et un règlement arrive après. */ rank: number;
  run(): Promise<void>;
}
/** Ce qui arrive à une entreprise depuis son premier jour payé : échéances, règlements, places ajoutées, relances. Les dates de toutes les entreprises se mêlent ensuite, pour que les numéros de facture suivent le calendrier. */
async function story(
  core: Core,
  tenant: string,
  start: Day,
  o: { unpaid?: number; method?: Org['method']; added?: { day: Day; people: { firstName: string; lastName: string; email: string }[] } },
): Promise<Step[]> {
  const db = core.platform,
    now = today(),
    steps: Step[] = [],
    days: Day[] = [];
  await db.q(`update tenants set status = 'essai', trial_ends_on = $2, created_at = $3, status_since = $3 where id = $1`, [
    tenant,
    addDays(start, -1),
    `${addDays(start, -30)}T08:00:00Z`,
  ]);
  await db.q(
    `update subscriptions set status = 'essai', activated_at = $2, billed_until = null, paid_seats = 0, notice_level = 3 where tenant_id = $1`,
    [tenant, `${addDays(start, -4)}T09:00:00Z`],
  );
  await db.q(`update seat_events set at = $2, on_day = $3, billable_days = 0 where tenant_id = $1`, [
    tenant,
    `${addDays(start, -28)}T09:00:00Z`,
    addDays(start, -28),
  ]);
  for (let i = 0; addMonths(start, i) <= now; i++) days.push(addMonths(start, i));
  const pass = (day: Day): Step => ({
    day,
    rank: 1,
    async run() {
      await advance(core, tenant, day);
      await db.q(`update tenants set status_since = $2 where id = $1 and status_since > now() - interval '1 hour'`, [tenant, `${day}T05:00:00Z`]);
    },
  });
  for (const [i, day] of days.entries()) {
    steps.push(pass(day));
    const paid = nextBusinessDay(addDays(day, o.method === 'prelevement' ? 4 : 14 + ((i * 5) % 12)));
    // Les dernières factures peuvent rester dues ; le moteur relance alors aux jours prévus, puis suspend.
    if (i >= days.length - (o.unpaid ?? 0)) {
      const due = addDays(day, 30);
      for (const d of [3, 10, 20, 31]) if (addDays(due, d) <= now) steps.push(pass(addDays(due, d)));
    } else if (paid <= now)
      steps.push({
        day: paid,
        rank: 2,
        async run() {
          const inv = await db.one<any>(
            `select id, total_cents::float8 as total from invoices where tenant_id = $1 and issued_on = $2 and status = 'emise'`,
            [tenant, day],
          );
          if (!inv) return;
          await recordPayment(db, {
            invoiceId: inv.id,
            amountCents: inv.total,
            method: o.method ?? 'virement',
            reference: `${o.method === 'prelevement' ? 'SDD' : 'VIR'} ${paid.replaceAll('-', '')}`,
            receivedOn: paid,
          });
          await db.q(`update invoices set paid_at = $2 where id = $1`, [inv.id, `${paid}T10:00:00Z`]);
        },
      });
  }
  // Des places ouvertes en cours de période : le prorata se calcule du jour d'ajout à la fin de la période.
  if (o.added)
    steps.push({
      day: o.added.day,
      rank: 0,
      async run() {
        const a = o.added!,
          host = await core.at(tenant),
          sub = (await db.one<any>(`select period_start, period_end, unit_amount_cents from subscriptions where tenant_id = $1`, [tenant]))!;
        await host.db.tx(async (t) => {
          await t.insert(
            'users',
            a.people.map((p) => ({ id: newId('usr'), ...p, jobTitle: 'Collaborateur' })),
          );
        });
        await db.q(
          `update seat_events set on_day = $2, at = $3, billable_days = $4, period_days = $5, unit_amount_cents = $6 where tenant_id = $1 and at > now() - interval '1 hour'`,
          [
            tenant,
            a.day,
            `${a.day}T09:30:00Z`,
            diffDays(a.day, sub.periodEnd) + 1,
            diffDays(sub.periodStart, sub.periodEnd) + 1,
            sub.unitAmountCents,
          ],
        );
      },
    });
  return steps;
}

export async function installPlatformDemo(core: Core, demo: Host, say: (percent: number, step: string) => void): Promise<void> {
  const db = core.platform,
    now = today();
  say(97, 'Console d’exploitation');
  await db.insert(
    'platform_users',
    (
      [
        ['Iris', 'Delmas', 'proprietaire'],
        ['Paul', 'Ancel', 'facturation'],
        ['Nora', 'Vimeux', 'support'],
      ] as const
    ).map(([firstName, lastName, role], i) => ({
      id: newId('exp'),
      email: `${firstName}.${lastName}@exploitation.exemple`.toLowerCase(),
      firstName,
      lastName,
      role,
      createdAt: `${addDays(now, -300 + i)}T08:00:00Z`,
    })),
  );
  await db.q(`update platform_settings set value = value || $1::jsonb where key = 'emetteur'`, [
    JSON.stringify({
      legalName: 'Adjugo Démonstration SAS',
      legalForm: 'SAS',
      capital: '10 000 €',
      registration: '000000067',
      registry: 'RCS fictif',
      vatNumber: '',
      addressLine1: '1 rue de l’Exemple',
      postalCode: '00000',
      city: 'Démonstration',
      country: 'FR',
      email: 'facturation@exploitation.exemple',
    }),
  ]);
  const profile = (tenant: string, name: string, siren: string, city: string, method: string) =>
    db.q(
      `update billing_profiles set legal_name = $2, registration = $3, address_line1 = '12 rue Fictive', postal_code = '00000', city = $4, payment_method = $5, email = $6 where tenant_id = $1`,
      [tenant, name, siren, city, method, `comptabilite@${normalize(name).replace(/ /g, '-')}.exemple`],
    );
  // L'entreprise de la démonstration a, elle aussi, un abonnement et des factures à lire.
  await profile(demo.tenant.id, demo.tenant.name, '000000075', 'Lyon', 'virement');
  const steps = await story(core, demo.tenant.id, addMonths(addDays(now, -9), -5), { method: 'virement' });
  let n = 0;
  const counters: Record<string, unknown>[] = [];
  /** Un jour ouvré passé, même quand la démonstration s'ouvre à l'aube. */
  const seen = (ago: number, time: string): string => {
    const at = `${previousBusinessDay(addDays(now, -ago))}T${time}:00Z`;
    return Date.parse(at) < Date.now() ? at : `${previousBusinessDay(addDays(now, -1))}T${time}:00Z`;
  };
  for (const o of ORGS) {
    const { host } = await provisionTenant(core, { name: o.name, slug: o.key, status: 'essai', sector: o.sector, sizeLabel: o.size, trialDays: 6 }),
      id = host.tenant.id,
      mail = (p: { firstName: string; lastName: string }, i: number) =>
        `${normalize(p.firstName)}.${normalize(p.lastName)}${i}@${o.key}.exemple`.replace(/ /g, '-');
    const start = o.months === null ? null : addMonths(addDays(now, -5 - (n % 7)), -o.months),
      staff = Array.from({ length: o.seats }, (_, i) => {
        const p = person(n++);
        return {
          id: newId('usr'),
          ...p,
          email: mail(p, i),
          jobTitle: i ? 'Collaborateur' : 'Administrateur',
          lastLoginAt: i % 6 === 5 ? null : seen((i * 3) % 11, `0${7 + (i % 3)}:${10 + (i % 45)}`),
        };
      });
    await host.db.tx(async (t) => {
      await t.insert('users', staff);
      const role = async (key: string) => (await t.one<{ id: string }>(`select id from roles where key = $1`, [key]))!.id,
        admin = await role('administrateur'),
        hand = await role('contributeur');
      await t.insert(
        'user_roles',
        staff.map((u, i) => ({ userId: u.id, roleId: i ? hand : admin })),
      );
    });
    await profile(id, o.name, o.siren, o.city, o.method ?? 'virement');
    if (start)
      steps.push(
        ...(await story(core, id, start, {
          unpaid: o.unpaid,
          method: o.method,
          added: o.added && {
            day: addDays(now, -o.added[1]),
            people: Array.from({ length: o.added[0] }, (_, i) => {
              const p = person(n++);
              return { ...p, email: mail(p, 100 + i) };
            }),
          },
        })),
      );
    else await db.q(`update tenants set created_at = $2, status_since = $2 where id = $1`, [id, `${addDays(now, -24)}T08:00:00Z`]);
    // Les mesures rares gardent leur reste d'un jour à l'autre : une affaire tous les trois jours reste une affaire entière.
    const rest = new Map<string, number>();
    for (let d = 240; d >= 1; d--) {
      const day = addDays(now, -d);
      if (!isBusinessDay(day) || day < (start ?? addDays(now, -24))) continue;
      const wave = o.use * (1 + 0.35 * Math.sin(d / 6 + n));
      for (const [metric, rate] of [
        ['connexions', 9],
        ['affaires', 0.3],
        ['documents', 4],
        ['octets', 5_200_000],
        ['analyses', 0.5],
        ['taches', 5.4],
        ['missions_agents', 3],
        ['questions', 5],
      ] as const) {
        const total = rate * wave + (rest.get(metric) ?? 0),
          value = Math.floor(total);
        rest.set(metric, total - value);
        if (value > 0) counters.push({ tenantId: id, day, metric, value });
      }
    }
  }
  // Chaque étape se joue en un instant : ses avis et ses entrées au journal prennent ensuite son jour.
  const dates = new Map<number, string>(),
    last = async () => Number((await db.one<any>(`select coalesce(max(seq), 0)::float8 as n from platform_log`))!.n);
  for (const x of steps.sort((a, b) => a.day.localeCompare(b.day) || a.rank - b.rank)) {
    const from = await last(),
      start = new Date().toISOString(),
      when = Math.min(Date.parse(`${x.day}T05:10:00Z`), Date.now() - 60_000);
    await x.run();
    for (let s = from + 1, end = await last(); s <= end; s++) dates.set(s, new Date(when + s * 1000).toISOString());
    await core.root.q(
      `update notifications set created_at = $2, read_at = case when $3 then $2::timestamptz + interval '5 hours' end where created_at >= $1 and kind = 'facturation'`,
      [start, new Date(when).toISOString(), x.day < addDays(now, -20)],
    );
  }
  await core.root.tx((t) => resealPlatform(t, dates));
  await db.insert('usage_counters', counters);
  await db.q(`insert into platform_settings (key, value) values ('cycle', $1::jsonb) on conflict (key) do update set value = excluded.value`, [
    JSON.stringify({
      day: now,
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      tenants: ORGS.length + 1,
      notes: steps.length,
    }),
  ]);
  const refs = new Map((await db.q<any>(`select id, slug from tenants`)).map((t) => [t.slug as string, t.id as string]));
  await db.insert('error_events', [
    {
      id: newId('err'),
      fingerprint: 'demo-1',
      tenantRef: refs.get('ondarra'),
      source: 'connecteur',
      place: 'Synchronisation des fichiers SharePoint',
      message: 'Microsoft Graph a refusé le secret de l’application : il a expiré.',
      detail: 'Exemple livré avec la démonstration. Le code d’origine serait AADSTS7000222.',
      occurrences: 4,
      firstAt: `${addDays(now, -2)}T07:12:00Z`,
      lastAt: `${addDays(now, -1)}T16:40:00Z`,
    },
    {
      id: newId('err'),
      fingerprint: 'demo-2',
      tenantRef: refs.get('valmorel'),
      source: 'travail',
      place: 'Lecture d’un document',
      message: 'Le PDF déposé est protégé par un mot de passe.',
      detail: 'Exemple livré avec la démonstration.',
      occurrences: 1,
      firstAt: `${addDays(now, -6)}T09:05:00Z`,
      lastAt: `${addDays(now, -6)}T09:05:00Z`,
      resolvedAt: `${addDays(now, -6)}T14:20:00Z`,
    },
  ]);
}
