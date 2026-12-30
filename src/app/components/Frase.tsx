import { Fragment } from 'react';
import { partesComValor } from '@/lib/emPalavras';

/** Frase pronta (emPalavras) na tela: cada valor em destaque e com "money" (o olho esconde). */
export function Frase({ texto }: { texto: string }) {
  return <>{partesComValor(texto).map((p, i) => (i % 2 ? <span key={i} className="tnum money">{p}</span> : <Fragment key={i}>{p}</Fragment>))}</>;
}
