import { Fragment, type ReactNode } from 'react';
import { parseMarkdown } from '@engine/deck/outline.ts';

const inline = (s: string): ReactNode[] =>
  s.split(/(\*\*[^*]+\*\*|\[(?:à|a) compléter[^\]]*\])/gi).map((x, i) =>
    x.startsWith('**') ? (
      <strong key={i}>{x.slice(2, -2)}</strong>
    ) : /^\[(à|a) compléter/i.test(x) ? (
      <mark key={i} className="rounded-sm bg-attention-fond px-1 font-medium text-attention-texte">
        {x}
      </mark>
    ) : (
      <Fragment key={i}>{x}</Fragment>
    ),
  );
/** « Intitulé : explication » : l'intitulé est mis en avant, comme dans la proposition. */
const lead = (s: string): ReactNode => {
  const m = s.match(/^([^:.]{3,60}?)\s*:\s+(.+)$/s);
  return m && !s.startsWith('**') ? (
    <>
      <strong>{m[1]} :</strong> {inline(m[2]!)}
    </>
  ) : (
    inline(s)
  );
};
/** Texte d'une contribution. Le HTML éventuel est affiché tel quel, jamais interprété. */
export function Markdown({ text }: { text: string }) {
  const nodes = parseMarkdown(text),
    out: ReactNode[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]!;
    if (n.t === 'h')
      out.push(
        <h3 key={i} className="mt-4 mb-1 first:mt-0">
          {n.text}
        </h3>,
      );
    else if (n.t === 'p')
      out.push(
        <p key={i} className="mb-2 max-w-[76ch]">
          {inline(n.text)}
        </p>,
      );
    else if (n.t === 'table')
      out.push(
        <div key={i} className="mb-3 overflow-x-auto">
          <table className="grille">
            <thead>
              <tr>
                {n.rows[0]!.map((c, k) => (
                  <th key={k}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {n.rows.slice(1).map((r, k) => (
                <tr key={k}>
                  {r.map((c, j) => (
                    <td key={j}>{inline(c)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
    else {
      const list: string[] = [],
        kind = n.t;
      let j = i;
      while (nodes[j]?.t === kind) list.push((nodes[j++] as any).text);
      i = j - 1;
      const L = kind === 'ol' ? 'ol' : 'ul';
      out.push(
        <L key={i} className={`mb-3 max-w-[76ch] space-y-1 pl-5 ${kind === 'ol' ? 'list-decimal' : 'list-disc'} marker:text-brume`}>
          {list.map((x, k) => (
            <li key={k}>{lead(x)}</li>
          ))}
        </L>,
      );
    }
  }
  return <div className="text-sm leading-6">{out}</div>;
}
