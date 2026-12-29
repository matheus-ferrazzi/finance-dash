// Nasceu como porta literal do nó "Code in JavaScript" do workflow Finance 2.0 (n8n), conferida por
// scripts/equivalencia.ts. Depois da virada (o n8n não ingere mais), as correções do projeto B entram
// aqui, cada uma com teste e data.

/** Intermediários de pagamento que aparecem no lugar da loja em compra online por PIX (13/11/2026). */
const INTERMEDIARIOS = ['pagueveloz', 'pagar.me', 'pagar me', 'moda mundial', 'mercado pago', 'shpp brasil', 'magalupay', 'pix marketplace', 'sf pagamentos'];

export function corrigirCategoria(cat: string | null | undefined, desc: string | null | undefined): string | null | undefined {
  const d = (desc || '').toLowerCase();
  if (d.includes('playstation') || d.includes('sonyplaystatn') || d.includes('ebn *play') || d.includes('ebn*play')) {
    return /\d\/\d/.test(d) ? 'Gaming' : 'Digital services';
  }
  if (d.includes('kaza ribeiro')) return 'Housing';
  // L7 (23/10): juros, multa ou encargo cobrados sobre o parcelamento de fatura ("ENC ATRASO PARC FATURA", a Pluggy
  // manda "Automotive"): é atraso. A mesma regra está em classificar (as funções são lidas sozinhas pela equivalência)
  if (d.includes('fatura') && /juros|multa|\benc\b|encargo|\bmora\b|\biof\b/.test(d)) return 'Late payment and overdraft costs';
  // B 10/10/2026: "BRADESCO ADMINISTRADORA D(e consórcios)" — o n8n tratava como fatura de cartão
  if (d.includes('bradesco adminis') || d.includes('consorcio') || d.includes('consórcio')) return 'Consortium';
  if (d.includes('google') && (d.includes('play') || d.includes('pokemon') || d.includes('youtube'))) return 'Digital services';
  if ((d.includes('ifood') || d.includes('ifd*') || d.includes('99food') || d.includes('99 food')) && cat !== 'Groceries' && cat !== 'Pharmacy') return 'Food delivery';
  if (d.includes('drogaria') || d.includes('drogasil') || d.includes('farmacia') || d.includes('farmácia') || d.includes('droga raia')) return 'Pharmacy';
  if (d.includes('auto posto') || d.includes('ipiranga') || d.includes('petrobras')) return 'Gas stations';
  if (d.includes('netflix') || d.includes('spotify') || d.includes('disney') || d.includes('hbomax') || d.includes('prime video') || d.includes('amazon prime') || d.includes('xbox') || d.includes('apple.com') || d.includes('microsoft')) return 'Digital services';
  if (d.includes('darf') || d.includes('secretaria da fazenda') || d.includes('tributo')) return 'Taxes';
  if (d.includes('salao') || d.includes('salão') || d.includes('barbearia') || d.includes('cabele')) return 'Wellness';
  if (d.includes('uber') || d.includes('99app') || d.includes('cabify')) return 'Taxi and ride-hailing';
  if (d.includes('sympla') || d.includes('eventim')) return 'Tickets';
  // 13/11/2026 (auditoria): classificação pelo destino — o grupo "Compras" misturava compra online, comida, imposto
  // e ingresso, e o teto de cada grupo media a coisa errada. Medido nos lançamentos de jun–nov/26.
  if (d.includes('ticketmaster') || d.includes('emo revival') || d.includes('bilhete digital')) return 'Tickets';
  if (d.includes('keeta') || d.includes('ze delivery') || d.includes('zé delivery')) return 'Food delivery';
  if (d.includes('pastelaria') || d.includes('pasteis') || d.includes('pastéis')) return 'Eating out';
  // palavra inteira ("EskimoAtacadao" é sorveteria) e fora da farmácia do próprio atacado ("Farma Assai")
  if (/\b(atacad[aã]o|assa[ií])\b/.test(d) && cat !== 'Pharmacy' && !d.includes('farma')) return 'Groceries';
  // guia (MEI, Simples) paga por PIX: o DARF acima só pega o boleto
  if (d.includes('ministerio da fazenda') || d.includes('ministério da fazenda')) return 'Taxes';
  if (d.includes('encargos de atraso')) return 'Late payment and overdraft costs';
  // o banco manda "Shopping" para o posto no cartão de débito ("POSTO.2626")
  if (cat === 'Shopping' && /\bposto\b/.test(d)) return 'Gas stations';
  // TikTok Shop: a Pluggy põe "Internet" (a internet de casa vem em Telecommunications)
  if (cat === 'Internet' && d.includes('bytedance')) return 'Shopping';
  // 29/12: no cartão ela vem como "Tiktok Shop", com "Internet" ou "Digital services" ("EBN*TIKTOK SH", nome cortado)
  if ((cat === 'Internet' || cat === 'Digital services') && /tik ?tok ?sh/.test(d)) return 'Shopping';
  // 29/12: a mesma perfumaria vinha como compra, saúde, bem-estar ou sem categoria. Drogaria e salão já saíram acima
  if ((!cat || ['Outros', 'Services', 'Wellness', 'Healthcare'].includes(cat)) && /perfum|cosm[eé]tic|fikbella/.test(d)) return 'Shopping';
  // 29/12 (2ª parte): a mesma loja vinha certa num banco (ou no Pix) e errada no outro — a loja manda, não o meio de pagamento
  if (cat === 'Shopping' && /ped[aá]gio|\bauto ?ban\b/.test(d)) return 'Tolls and in vehicle payment';
  if (cat === 'Shopping' && /\bautopass\b/.test(d)) return 'Public transportation';
  if ((cat === 'Shopping' || cat === 'Food and drinks') && /p[aã]es e doces|hortifr[uú]t/.test(d)) return 'Groceries';
  // hospedagem do site e do servidor: vinha como escola e como eletrônicos
  if (/hostinger|itglobal|serverspace/.test(d)) return 'Digital services';
  if (cat === 'Eating out' && /\bgames\b/.test(d)) return 'Gaming';
  // capinha e afins em loja online: a Pluggy põe a categoria da conta de telefone
  if (cat === 'Telecommunications' && /shopee|mercadolivre|aliexpress/.test(d)) return 'Shopping';
  if ((!cat || cat === 'Outros') && /tattoo|tatuagem/.test(d)) return 'Services';
  // compra online paga por PIX: só aparece o intermediário de pagamento, com a categoria vaga "Services".
  // Só troca essa categoria vaga — o mesmo intermediário numa farmácia ou num restaurante fica como o banco mandou
  if (cat === 'Services' && INTERMEDIARIOS.some((p) => d.includes(p))) return 'Shopping';
  return cat;
}

export function classificar(cat: string | null | undefined, desc: string | null | undefined, saida: boolean, forma: string, dono: string): string {
  const d = (desc || '').toLowerCase();
  const c = cat || 'Outros';
  const espelhoCartao = d.includes('cart') && d.includes('cred');
  // B 10/10/2026: fatura do cartão Santander paga por PIX QR no Itaú (o cartão registra "PAGAMENTO DE FATURA")
  const faturaPorQr = d.includes('qr code') && d.includes('banco santander');
  // W4 (23/10): encargo cobrado no cartão sobre o parcelamento de fatura é custo — antes do "parc"+"fatura" abaixo
  if (saida && forma === 'Crédito' && d.includes('fatura') && /juros|multa|\benc\b|encargo|\bmora\b|\biof\b/.test(d)) return 'despesa';
  if (c === 'Credit card payment' || c === 'Credit card fees' || d.includes('neon pagamen') || d.includes('nu pagamentos') || (d.includes('fatura') && (d.includes('pag') || d.includes('parc'))) || (forma === 'Débito' && espelhoCartao) || faturaPorQr)
    return 'pagamento_fatura';
  if (forma === 'Crédito' && !saida) return d.includes('pagamento') ? 'pagamento_fatura' : 'estorno';
  if (d.includes('rdb')) return 'transferencia_interna';
  if (c === 'Same person transfer') return 'transferencia_interna';
  if (c === 'Investments' || c === 'Automatic investment') return 'aporte';
  if (['Salary', 'Income', 'Government aid', 'Cashback', 'Proceeds interests and dividends'].includes(c)) return 'receita';
  if (c === 'Taxes on investments') return 'despesa';
  if (['Transfers', 'Transfer - PIX', 'Transfer - Bank Slip'].includes(c)) {
    // L8 (22/10): Pix que volta (devolvido/devolução) abate o gasto — antes virava receita
    if (!saida && /devolvid|devolu[cç][aã]o|dev pix/.test(d)) return 'estorno';
    // L6 (22/10): só o primeiro nome do parceiro — o sobrenome sozinho pegava a família dele (Pix para a irmã sumia
    // do gasto como transferência do casal)
    const parc = dono === 'Ariane' ? ['matheus'] : ['ariane'];
    if (parc.some((p) => d.includes(p))) return 'transferencia_interna';
    return saida ? 'despesa' : 'receita';
  }
  // 13/11: compra no cartão que chega sem categoria (Neon) é despesa — como "estorno" ela sumia do gasto
  if (c === 'Outros') return saida && forma === 'Crédito' ? 'despesa' : 'estorno';
  return saida ? 'despesa' : 'estorno';
}
