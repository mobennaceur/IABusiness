/** Rappels par courriel : sujets et rythme que chacun choisit. Sans choix, rien ne part. */
export const MAIL_TOPICS = {
  taches: { label: 'Mes tâches', help: 'Tâche confiée, échéance proche, blocage, relance', kinds: ['tache', 'echeance', 'blocage', 'relance'] },
  validations: { label: 'Validations', help: 'Décision attendue de votre part, ou réponse à votre demande', kinds: ['validation'] },
  alertes: {
    label: 'Alertes et retards',
    help: 'Affaire en risque, étape en retard, travail en échec',
    kinds: ['alerte', 'echec', 'securite', 'facturation'],
  },
  affaires: {
    label: 'Vie des affaires',
    help: 'Consultation reçue, changement d’étape, analyse, chiffrage, audit',
    kinds: ['affaire', 'etape', 'reception', 'document', 'analyse', 'proposition', 'audit', 'chiffrage', 'staffing', 'agent', 'offre'],
  },
} as const;
export type MailTopic = keyof typeof MAIL_TOPICS;
export const MAIL_RHYTHMS = {
  aucun: 'Jamais',
  heure: 'Une fois par heure, s’il y a du nouveau',
  jour: 'Une fois par jour, à partir de 8 h',
} as const;
export type MailRhythm = keyof typeof MAIL_RHYTHMS;
export interface MailChoice {
  rythme: MailRhythm;
  sujets: MailTopic[];
}
export const mailChoice = (p: unknown): MailChoice => {
  const c = (p as { courriels?: Partial<MailChoice> } | null)?.courriels;
  return {
    rythme: c?.rythme && c.rythme in MAIL_RHYTHMS ? c.rythme : 'aucun',
    sujets: Array.isArray(c?.sujets)
      ? c.sujets.filter((s): s is MailTopic => s in MAIL_TOPICS)
      : (Object.keys(MAIL_TOPICS) as MailTopic[]).slice(0, 3),
  };
};
