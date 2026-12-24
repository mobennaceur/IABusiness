/** Dernière liste ouverte. Une affaire y ramène par son lien de retour, et le menu garde allumée l'entrée d'où l'on vient. */
const LISTS: Record<string, string> = { '/': 'Tableau de bord', '/calendrier': 'Calendrier', '/statistiques': 'Statistiques', '/receptions': 'Réceptions', '/mes-affaires': 'Mes affaires', '/portefeuille': 'Portefeuille', '/taches': 'Tâches', '/validations': 'Validations', '/chiffrages': 'Chiffrages', '/agents': 'Agents IA', '/clients': 'Clients' };
let last: { to: string; path: string; label: string } | null = null;
export const remember = (path: string, search: string) => { if (LISTS[path]) last = { to: `${path}${search}`, path, label: LISTS[path] }; };
/** Sans liste visitée, par un lien reçu par exemple : le portefeuille pour qui le voit, sinon ses propres affaires. */
export const origin = (wide: boolean) => last ?? (wide ? { to: '/portefeuille', path: '/portefeuille', label: LISTS['/portefeuille']! } : { to: '/mes-affaires', path: '/mes-affaires', label: LISTS['/mes-affaires']! });
