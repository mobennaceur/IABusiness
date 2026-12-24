/** Variante de développement : même typographie, messages d'erreur de React conservés. */
import { Fragment, jsxDEV as create } from 'react/jsx-dev-runtime';
import { typo } from './jsx-runtime.ts';

const fix = (c: unknown): unknown => (typeof c === 'string' ? typo(c) : Array.isArray(c) ? c.map((x) => (typeof x === 'string' ? typo(x) : x)) : c);
export const jsxDEV: typeof create = (type, props: any, key, isStatic, source, self) =>
  create(
    type,
    props?.children !== undefined && !['style', 'script', 'code', 'pre', 'textarea'].includes(type as string)
      ? { ...props, children: fix(props.children) }
      : props,
    key,
    isStatic,
    source,
    self,
  );
export { Fragment };
export type { JSX } from 'react/jsx-runtime';
