import { NextResponse, type NextRequest } from 'next/server';
import { criarVerificador, grava } from './lib/access';
import { acessoInterno } from './lib/interno';

const verificador = process.env.ACCESS_TIME && process.env.ACCESS_AUD
  ? criarVerificador({ time: process.env.ACCESS_TIME, aud: process.env.ACCESS_AUD })
  : null;

// Auditoria 13/10 (D): /api/bot/* e /api/resumo/* são só para o worker (rede interna do Docker). Pelo endereço
// público eles ficavam atrás só do Cloudflare Access; com PAINEL_TOKEN_INTERNO definido, exigem o cabeçalho.
// Revisão 29/12: nas outras rotas, gravar exige o login do Access conferido aqui também (ler continua livre na rede
// interna: o worker e a conferência do deploy leem o painel).
export async function proxy(req: NextRequest) {
  if (/^\/api\/(bot|resumo)(\/|$)/.test(req.nextUrl.pathname)) {
    if (!acessoInterno(process.env.PAINEL_TOKEN_INTERNO, req.headers.get('x-interno'))) {
      return NextResponse.json({ erro: 'rota interna' }, { status: 403 });
    }
  } else if (verificador && grava(req.method) && !(await verificador(req.headers.get('cf-access-jwt-assertion')))) {
    return NextResponse.json({ erro: 'login não confirmado: recarregue a página' }, { status: 401 });
  }
  return NextResponse.next();
}

export const config = { matcher: ['/api/:path*'] };
