import { RefreshCw } from 'lucide-react';
import { Component, type ReactNode } from 'react';
import { Body, Button, Notice } from '../ui/index.tsx';

/** Fichier d'une version remplacée depuis l'ouverture de l'onglet : Chrome, Firefox et Safari le disent chacun à leur façon. */
const STALE = /dynamically imported module|module script failed|error loading dynamically/i;
interface State {
  at: string;
  error: Error | null;
}
/** Un écran qui échoue laisse la navigation en place. Changer d'écran efface l'erreur. */
export class Guard extends Component<{ at: string; children: ReactNode }, State> {
  override state: State = { at: this.props.at, error: null };
  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }
  static getDerivedStateFromProps(p: { at: string }, s: State): State | null {
    return p.at === s.at ? null : { at: p.at, error: null };
  }
  override render(): ReactNode {
    const { error } = this.state,
      stale = !!error && STALE.test(error.message);
    if (!error) return this.props.children;
    return (
      <Body>
        <Notice
          tone={stale ? 'attention' : 'critique'}
          title={stale ? 'Une nouvelle version est en ligne' : 'Cet écran ne s’est pas affiché'}
          actions={
            <Button small icon={RefreshCw} onClick={() => location.reload()}>
              Recharger la page
            </Button>
          }
        >
          {stale
            ? 'Cet onglet a été ouvert avant la mise à jour. Rechargez la page pour continuer, votre session reste ouverte.'
            : `Rechargez la page, ou choisissez un autre écran. Message technique : ${error.message}`}
        </Notice>
      </Body>
    );
  }
}

/** Après une mise en ligne, l'onglet se recharge de lui-même à la première page manquante. Une seule fois par minute, pour ne pas tourner en rond. */
export function reloadWhenReplaced(): void {
  const KEY = 'adjugo.rechargement';
  addEventListener('vite:preloadError', (e) => {
    let last = 0;
    try {
      last = Number(sessionStorage.getItem(KEY) ?? 0);
      sessionStorage.setItem(KEY, String(Date.now()));
    } catch {
      return;
    }
    if (Date.now() - last < 60_000) return;
    e.preventDefault();
    location.reload();
  });
}
