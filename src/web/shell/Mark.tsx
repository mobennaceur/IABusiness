/** Marque d'Adjugo : un A dont la barre est une coche, le marché remporté. Le même dessin sert de favicon et d'icône des documents. */
export const Mark = ({ size = 28 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="shrink-0">
    <circle cx="16" cy="16" r="16" fill="#f30253" />
    <path d="M8.4 22.8 15 9.6a1.1 1.1 0 0 1 2 0l6.6 13.2" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
    <path d="m12.6 18.6 2.6 2.7 4.5-5" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
export const Wordmark = ({ size = 30, light }: { size?: number; light?: boolean }) => (
  <span className="inline-flex items-center gap-2.5">
    <Mark size={size} />
    <span
      className={light ? 'text-white' : 'text-marque'}
      style={{ fontSize: size * 0.74, lineHeight: 1, fontWeight: 700, letterSpacing: '-0.01em' }}
    >
      Adjugo
    </span>
  </span>
);
