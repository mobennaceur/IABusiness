/** Dernière liste ouverte. Une affaire y ramène par son lien de retour, et le menu garde allumée l'entrée d'où l'on vient. */
const LISTS: Record<string, string> = {
  '/': 'Tableau de bord',
  '/calendrier': 'Calendrier',
  '/statistiques': 'Statistiques',
  '/receptions': 'Réceptions',
  '/mes-affaires': 'Mes affaires',
  '/portefeuille': 'Portefeuille',
  '/taches': 'Tâches',
  '/validations': 'Validations',
  '/chiffrages': 'Chiffrages',
  '/agents': 'Agents IA',
  '/clients': 'Clients',
};
interface Origin {
  to: string;
  path: string;
  label: string;
}
/** L'onglet garde l'adresse, filtres compris : un rechargement ne ramène pas à une liste sans filtre. Seuls le chemin et ses paramètres y sont écrits. */
const KEY = 'adjugo.origine';
const read = (): Origin | null => {
  try {
    const to = sessionStorage.getItem(KEY) ?? '',
      path = to.split('?')[0]!;
    return LISTS[path] ? { to, path, label: LISTS[path] } : null;
  } catch {
    return null;
  }
};
let last: Origin | null = read();
export const remember = (path: string, search: string) => {
  if (!LISTS[path]) return;
  last = { to: `${path}${search}`, path, label: LISTS[path] };
  try {
    sessionStorage.setItem(KEY, last.to);
  } catch {
    /* Stockage refusé par le navigateur : l'origine tient le temps de la page. */
  }
};
/** À la fermeture de session, la personne suivante ne retrouve pas la liste de la précédente. */
export const forgetOrigin = () => {
  last = null;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* Rien n'avait été gardé. */
  }
};
/** Sans liste visitée, par un lien reçu par exemple : le portefeuille pour qui le voit, sinon ses propres affaires. */
export const origin = (wide: boolean) =>
  last ??
  (wide
    ? { to: '/portefeuille', path: '/portefeuille', label: LISTS['/portefeuille']! }
    : { to: '/mes-affaires', path: '/mes-affaires', label: LISTS['/mes-affaires']! });
