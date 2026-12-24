/** Installation des référentiels. Aucune donnée d'affaire, aucun compte, aucun tarif : une grille tarifaire se saisit, elle ne s'invente pas. */
import { DEFAULT_WEIGHTS } from '@engine/matching.ts';
import { analyzeTemplate } from '@engine/deck/template.ts';
import { DEFAULT_ROLES } from '@shared/permissions.ts';
import { newId } from '../../api/kernel/crypto.ts';
import type { Db } from '../../api/kernel/db.ts';
import { ensureWorkflow } from '../../api/modules/workflow-engine.ts';
import { ACTIVITIES, DEFAULT_SETTINGS, DIVISIONS, EFFORT_REFS, POLICIES, PROFILES, SERVICES } from './reference.ts';

export interface BaseIds {
  divisions: Record<string, string>;
  activities: Record<string, string>;
  roles: Record<string, string>;
  profiles: Record<string, string>;
}
export async function installBase(db: Db, template: Uint8Array, firm = 'Votre entreprise'): Promise<BaseIds> {
  const ids: BaseIds = { divisions: {}, activities: {}, roles: {}, profiles: {} };
  await db.tx(async (t) => {
    await t.insert(
      'settings',
      [...Object.entries({ ...DEFAULT_SETTINGS, cabinet: { ...DEFAULT_SETTINGS.cabinet, name: firm } }), ['matching', DEFAULT_WEIGHTS] as const].map(
        ([key, value]) => ({ key, value }),
      ),
    );
    await t.insert(
      'divisions',
      DIVISIONS.map((d, position) => ({ id: (ids.divisions[d.key] = newId('div')), code: d.code, name: d.name, position })),
    );
    await t.insert(
      'activities',
      ACTIVITIES.map((a, position) => ({
        id: (ids.activities[a.key] = newId('act')),
        key: a.key,
        name: a.name,
        divisionId: ids.divisions[a.division],
        color: a.color,
        description: a.description,
        position,
      })),
    );
    await t.insert(
      'roles',
      Object.entries(DEFAULT_ROLES).map(([key, r]) => ({
        id: (ids.roles[key] = newId('rol')),
        key,
        name: r.name,
        description: r.description,
        system: true,
        permissions: [...new Set(r.permissions)],
      })),
    );
    await t.insert(
      'profiles',
      PROFILES.map(([key, name, activity], position) => ({
        id: (ids.profiles[key] = newId('prf')),
        key,
        name,
        activityId: ids.activities[activity],
        position,
      })),
    );
    await t.insert(
      'effort_references',
      EFFORT_REFS.map((r, position) => ({ id: newId('aba'), ...r, position })),
    );
    await t.insert(
      'service_catalog',
      SERVICES.map((s, position) => ({ id: newId('srv'), ...s, position })),
    );
    await t.insert(
      'approval_policies',
      POLICIES.map((p, position) => ({ id: newId('cir'), ...p, position })),
    );
    await ensureWorkflow(t);
    await t.insert('deck_templates', {
      id: newId('mdl'),
      name: 'Modèle Adjugo',
      description: 'Modèle livré avec l’application : bleu nuit et bleu marine, Open Sans.',
      isDefault: true,
      analysis: await analyzeTemplate(template),
    });
  });
  return ids;
}
export const isInstalled = async (db: Db): Promise<boolean> => !!(await db.one(`select 1 from settings limit 1`));
