# Zeca sem invenção e mensagens curtas: plano

**Situação:** aprovado em 29/12 e implementado no mesmo PR dos itens 1 a 4 da auditoria (ingestão das 7h, meta, avisos do
diário, categorias). Os exemplos usam valores inventados (repo público).

**Decisões do Matheus (29/12)**
1. Com o CI verde: merge, deploy do painel e do worker e reprocessamento dos lançamentos antigos.
2. "Dá pra gastar" é um número só, o menor entre o dinheiro em conta e a meta.
3. Mensagens às 8h, 12h e 17h; a das 17h só quando algo vence no dia seguinte.
4. No "por quê", o modelo escreve a ligação entre os fatos, sem poder digitar números.

**O que mudou em relação à proposta**
- Mensal (dia 1) e mês novo (dia 2) saem às 12h, não às 9h, por causa da decisão 3.
- Item 5 e item 6 vão no mesmo deploy, sem os três dias em sombra: as mensagens foram simuladas com os dados de produção.
- A redação dos exemplos abaixo mudou depois, a pedido do Matheus: cada número vai dentro de uma frase simples, sem "teto",
  "ritmo" nem porcentagem, com as mesmas palavras no painel. As frases valem como estão em `src/lib/emPalavras.ts`.
- O limite de 24 h da idade do saldo foi medido: em dezembro, às 8h, teria aparecido em 1 de 29 dias.

**Objetivo**
- Item 5: nenhum número ou fato de mensagem depende do que um modelo de linguagem escreveu.
- Item 6: cada mensagem trata de um assunto só e se entende numa leitura; o que hoje vem junto sai em mais mensagens.

## O que foi medido (40 dias até 29/12)

| Mensagem | Linhas (média) | Valores em R$ (média) |
|---|---|---|
| Diário | 14,9 | 6,5 |
| Meta (terça e sexta) | 15,5 | 10,5 |
| Semanal | 18,7 | 9,8 |
| Mensal | 16,0 | 11,0 |
| Alerta da meta | 5,5 | 3,0 |

- As mensagens agendadas são montadas por código, sem modelo. Os erros delas vinham de dado atrasado e de regra (itens 1 a 3).
- O modelo só escreve quando alguém pergunta algo ao Zeca.
- Diário e meta usam a mesma frase, "dá pra gastar", para contas diferentes: o caixa (débito e PIX) e a meta (débito e
  crédito). No mesmo dia saem dois valores.
- O diário traz dois "fecha em" (no ritmo e pela média), às vezes um negativo e outro positivo.

## Item 5: o modelo não escreve número

### Defesas de hoje e o que passa por elas
- A trava (`trava.ts`) confere se cada R$ e cada % veio de uma ferramenta. Ela não confere o rótulo: um valor por dia
  descrito como "até o fim do mês" passa. A exceção são os dois "fecha em", que já têm regra.
- Datas, dias, quantidades, nomes de loja e "cabe / não cabe" não são conferidos por código.
- O conferente (`conferente.ts`) é outro modelo, então também erra. Ele recebe os dados cortados em 6.000 caracteres e só
  é chamado quando a resposta tem R$, % ou centavos.

### Mudança
1. **Pergunta de consulta** (quanto gastei, faturas, contas, situação, comparar, maiores gastos): o modelo só escolhe a
   ferramenta e os parâmetros. O texto é sempre o do código (`formatar`), como já acontece em `SEMPRE_MONTADO`.
2. **A resposta diz o que foi entendido**: a primeira linha traz período, pessoa e categoria usados. Se o modelo entendeu
   errado, dá para ver.
3. **Pergunta de "por quê"**: o código entrega fatos numerados, cada um com rótulo e valor prontos. O modelo escreve só a
   ligação, citando `[[f1]]`, e o código troca pela frase do fato. Dígito fora de uma citação ou citação inexistente
   reprova o texto, e vai a versão montada.
4. **Conferente** continua só no caso 3, também em texto sem número e com os fatos inteiros, sem corte.
5. **Idade do dado**: toda mensagem com saldo confere a última sincronização do banco. Com mais de 24 h, a linha diz de
   quando é o saldo.

O que sobra de risco: no caso 3, a frase de ligação ainda é do modelo e pode sugerir uma causa errada. Os números não.
Se isso incomodar, o caso 3 também vira texto montado e o modelo deixa de escrever.

### Testes
- Unitários: dígito fora de citação, citação inexistente, rótulo trocado e texto sem número.
- Conjunto fixo de cerca de 30 perguntas (fora do repo), rodado com `bot-perguntar` antes do deploy. Aceite: nenhum número,
  data ou rótulo diferente do painel.

## Item 6: mensagens curtas

### Regras
- Um assunto por mensagem, até 5 linhas e até 3 valores.
- A primeira linha é a conclusão. Depois, no máximo uma explicação e uma ação.
- **Um só "dá pra gastar"**: o menor entre o caixa e a meta. Quem o segue não estoura nenhum dos dois.
- O "fecha em" pela média sai do diário e fica no painel.
- Aviso repetido só volta se o valor mudou ou depois de 3 dias.
- Até 4 mensagens por dia no grupo, nenhuma antes das 8h. Passou disso, ficam as mais graves.
- Um teste mede linhas e valores de cada mensagem e falha se passar do limite.

### Agenda

| Quando | Mensagem | Hoje |
|---|---|---|
| Todo dia, 8h | Quanto dá pra gastar hoje e se o ritmo cabe | dentro do diário |
| Todo dia, 8h10, só se houver | Um aviso por mensagem (conta no negativo, fatura em aberto), até 2 | bloco "Atenção" do diário |
| Todo dia, 17h, só se houver | O que vence amanhã | dentro do diário, de manhã |
| Terça, 12h | Meta: quanto já foi e quanto falta | meta, 15 linhas |
| Sexta, 12h | Só os grupos que passaram do teto ou estão perto | meta, 15 linhas |
| Segunda, 12h | Semana: total contra a média e o grupo que mais subiu | semanal, 19 linhas |
| Quarta, 12h | Desafio do mês e próximo passo da trilha | semanal |
| Dia 1, 12h | Como o mês fechou | mensal, 16 linhas |
| Dia 2, 12h | Meta e desafio do mês novo | mensal |
| Na hora | Gasto grande e alerta da meta | igual |

Em dia comum são 2 a 3 mensagens curtas, contra cerca de 2 longas hoje.

### Exemplos

```
🔴 *Hoje dá pra gastar R$ 80*
O ritmo está em R$ 110 por dia, acima do que cabe.
```

```
🔴 *Banco X (Fulana) está no negativo: -R$ 45*
O cheque especial cobra juros por dia. Cobrir hoje resolve.
```

```
🟡 *Sexta: 1 grupo passou do teto*
Compras: R$ 700 de R$ 500
Os outros estão dentro.
```

### Etapas
1. `textosD.ts`: textos novos como funções puras, com o teste de tamanho.
2. `motor.ts` e `cli.ts`: bots novos, limite diário e memória dos avisos repetidos.
3. Simular a semana com os dados de produção (só leitura) e medir linhas e valores.
4. Incluir os bots novos em `NOTIF_REAL` no deploy.
