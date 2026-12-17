# Diário Premium — análise e plano de trabalho

**Fonte:** documento "Evolução do diário financeiro" v1.0 (10/12/2026) e briefing da fundadora em 17/12/2026:
- 30 dias de Premium grátis para a empreendedora testar;
- cobrança por **Pix recorrente**;
- preço definido pela fundadora em um menu do console (`empowerfi-dashboard`);
- **nada vai para produção antes de tudo ser testado em dev.**

**Status:** plano. Nenhum código foi escrito.

---

## 1 · O que já existe e o que dá para reaproveitar

| O que existe | Onde | Serve para o Premium do diário? |
|---|---|---|
| Página **Monetization** do console, com os cards Packages, Trials, Product mappings, Comped grants e Performance | `empowerfi-dashboard/src/pages/MonetizationPage.tsx` e `src/api/pricing.ts` | **Em parte.** O modelo (benefício → pacote → trial → cortesia) é o certo, mas foi feito para o Premium do **app de vitrine** vendido pela Google Play/App Store. Não guarda preço, porque o preço morava na loja. Fica no projeto de **backoffice** (`xifczvaiedmokdpjevsf`), que o diário e as funções de cobrança não leem. |
| `users.subscription_tier`, `subscriptions` (Google Play), `comped_grants` e `claim_premium_edicao_limitada` | repo do app (`empowerfi-prod`), no mesmo banco de produção do diário | **Não diretamente.** Pertencem à tabela `users` do app de vitrine e às notificações da Google Play. O Premium da vitrine saiu da interface (app #333). Reaproveitamos a ideia (estados trial, grace, on_hold e cortesia com origem e validade), mas não as tabelas, para não misturar duas cobranças. |
| Diário: várias empresas, extrato OFX/PDF, planilha do mês, atestado de engajamento, Conexões, lembretes por push | `platform/supabase/migrations` até `20270205` | **Sim.** É a base de dados do relatório mensal, da DASN e das projeções. O push serve para o calendário do DAS e os avisos do trial. |
| `formalization` ('mei', 'cnpj', 'none') por empresa | `diary_businesses` | **Sim.** Abre o assistente fiscal só para quem é MEI. Ainda não existe campo de CNPJ, CNAE ou data de abertura. |
| Fluxo dev → teste → produção, com flags de build e script de migração por ambiente | `PLAN_DIARY_NEXT.md` §0 e `scripts/platform/apply-credit-migrations.sh` | **Sim.** É exatamente o que o pedido de "testar tudo em dev" precisa (ver §5). |

**Conclusão:** o console já tem a *página* e o *modelo* certos. Falta o que o Premium do diário precisa de verdade:
- um preço guardado no **banco do diário**, onde a função de cobrança o lê;
- a assinatura da empreendedora;
- a integração Pix Automático.

O card novo entra na página Monetization que já existe.

---

## 2 · Melhorias propostas ao documento

1. **Separar os dois "Pix" do documento.** Eles são produtos diferentes, com parceiros e riscos diferentes:
   - **(A) a EmpowerFI recebe a assinatura.** A EmpowerFI é a recebedora, por Pix Automático, numa conta PJ dela. É simples, depende só da EmpowerFI e é **pré-requisito para cobrar**.
   - **(B) a empreendedora recebe e paga pelo próprio negócio** (seção 02 do documento). É integração SaaS para vários CNPJs num banco parceiro, com autorização de cada uma. É o item mais caro e mais incerto do plano.

   Proposta: fazer A agora e deixar B como fase posterior, condicionada ao parceiro.

2. **Lançar o Premium com o que não depende de contrato externo.** No documento, o valor do Premium depende de DAS via Serpro e Pix do parceiro, os dois ainda não confirmados. Lançar só com eles atrasa a receita e o aprendizado. O Premium v1 pode sair só com dados que o diário já tem:
   - relatório mensal de receitas brutas em PDF;
   - preparação da DASN-SIMEI;
   - reserva virtual para o DAS;
   - projeções;
   - classificação assistida;
   - exportação.

   Em seguida, o DAS por link pré-preenchido ao PGMEI, que é gratuito e oficial. O DAS integrado (Serpro) e o Pix do negócio entram como upgrades **sem mudar o preço**.

3. **Receita bruta é por competência, e o diário hoje soma por caixa.** O demonstrativo do mês conta a parcela no dia do vencimento (20261231/20270101). O Relatório Mensal de Receitas Brutas do MEI pede a venda no mês em que aconteceu. Isso exige uma visão por competência, separada por comércio/indústria/serviços e com/sem nota. Sem ela, o PDF sai errado para quem vende parcelado. O documento já aponta o cuidado ("separar competência e liquidação"), mas o modelo de dados atual precisa da mudança.

4. **Direitos do consumidor na assinatura.**
   - Contratação online dá **7 dias de arrependimento** (CDC art. 49), contados da primeira cobrança: é preciso um fluxo de reembolso.
   - O cancelamento tem que ser tão fácil quanto a contratação. O Pix Automático já deixa a empreendedora cancelar no app do banco, e o diário deve oferecer o mesmo botão.
   - Uma mudança de preço precisa de aviso prévio a quem já assina.
   - A EmpowerFI emite **NFS-e** de cada mensalidade. Muitos PSPs emitem a nota automaticamente, e isso deve ser critério de escolha.

5. **O trial não deve pedir dados de pagamento** (recomendação). Para o público das campanhas, pedir autorização Pix no primeiro dia derruba a ativação e contraria o princípio "sem renovação paga sem consentimento explícito" do próprio documento. O fluxo proposto:
   - o trial começa com um toque;
   - a partir do 23º dia, avisos;
   - no fim, ela autoriza o Pix Automático;
   - se não autorizar, volta ao Essencial **sem perder nenhum dado**. O que foi gerado no Premium fica para leitura.

6. **Economia unitária: a tarifa por cobrança pesa muito a R$ 19,90.** O teto de custo variável do documento é R$ 4,975. Uma tarifa Pix Automático de R$ 1 a 2 por cobrança, mais NFS-e e tributos, consome boa parte dele. Por isso:
   - o **plano anual (R$ 199, uma única cobrança)** deve existir desde o lançamento;
   - a escolha do PSP deve olhar o custo total por cobrança, não só a tarifa Pix.

7. **O Premium decidido no servidor, não só na tela.** Cada função Premium checa `private.diary_premium(empreendedora)` no banco, como os prêmios das campanhas já fazem. Uma tela escondida não protege nada.

8. **Premium como recompensa de campanha** (o experimento da seção 07). Usar a cortesia (com origem 'campaign' e validade) para dar o trial a quem completa um marco. Assim a conversão vem medida por coorte desde o primeiro dia.

---

## 3 · Como o Pix Automático entra

Regras do Banco Central:
- a pagadora autoriza uma vez, no app do banco dela;
- o recebedor envia cada cobrança para débito na data;
- a pagadora pode cancelar a autorização quando quiser;
- é proibido cobrar tarifa da pagadora; o PSP do recebedor pode cobrar do recebedor.

Desde 01/01/2026 (Res. BCB 505), o débito direto entre bancos para empresa recebedora passa pelo Pix Automático.

**PSPs com Pix Automático por API em recorrências** (a confirmar na hora da escolha):
- Asaas: jornadas 3 e 4, com adesão por API;
- Iugu;
- outros grandes PSPs/adquirentes.

Ainda não confirmei Efí, Cora, Woovi nem Conta.vc. **Critérios de escolha:**
- Pix Automático por API, com sandbox;
- webhooks assinados;
- novas tentativas após falha;
- cancelamento por API;
- NFS-e automática;
- tarifa total por cobrança;
- conta PJ da EmpowerFI.

Modelo de estados da assinatura, usando os nomes que o app de vitrine já usa:

```
trial (30 dias) ──autorizou──▶ active ──cobrança falhou──▶ grace (novas tentativas) ──▶ on_hold ──▶ expired
   │                             │                                                   ▲
   └──não autorizou──▶ expired   └──cancelou──▶ cancelled (vale até o fim do período pago)
                                 comped (cortesia, com validade) ── paralelo a tudo
```

**Regras de negócio propostas:**
- 1 trial por empreendedora (por conta, não por empresa);
- o preço é o da versão vigente quando ela autoriza;
- um preço novo vale para novas assinaturas; quem já assina recebe aviso de 30 dias;
- se a recorrência for de valor fixo, um preço novo exige nova autorização. Confirmar com o PSP.

---

## 4 · Plano de trabalho

Tamanho: P = até 1 semana, M = 1 a 2 semanas, G = 2 a 3 semanas. Toda fase termina com um roteiro de teste executado pela fundadora em **dev** (§5).

| Fase | Entrega | Tamanho | Depende de |
|---|---|---|---|
| **0 · Decisões e contratos** (fundadora) | PSP escolhido, conta PJ e sandbox; termos da assinatura (arrependimento, cancelamento, aviso de preço); NFS-e; decisões D1–D8 (§6) | — | — |
| **1 · Preço, trial e direito ao Premium** | Ver detalhes abaixo | M | 0 (só as decisões) |
| **2 · Cobrança por Pix Automático** | Ver detalhes abaixo | G | 0 (PSP e sandbox), 1 |
| **3 · Premium v1: assistente fiscal e automação com dados do diário** | Ver detalhes abaixo | G | 1 |
| **4 · DAS integrado (Serpro)** | Prova de conceito no Integra Contador: contrato, e-CNPJ da EmpowerFI, autorização de terceiros, custo por chamada. A guia é guardada com acesso privado e nunca marcada como paga sem confirmação | M | contrato Serpro |
| **5 · Pix do negócio dela** (seção 02 do documento) | Banco parceiro multi-CNPJ: cobrança dinâmica, webhook, conciliação sem duplicar venda, estornos. Transferências próprias e aportes nunca viram venda | G+ | parceiro bancário |
| **6 · Inteligência** | Classificação aprendida com as correções dela, indicadores de saúde financeira, projeções melhores | contínuo | 3 |

**Fase 1 · Preço, trial e direito ao Premium**
- **Banco:**
  - `diary_premium_prices`: versões de preço mensal e anual, duração do trial e flag de venda aberta;
  - `diary_subscriptions` e `diary_subscription_events`;
  - cortesias com origem e validade;
  - `private.diary_premium()`.
- **Console:** card **"Diary Premium"** na página Monetization. Mostra preço mensal e anual, dias de trial, venda aberta/fechada, histórico de preços e contagem por estado. Só a owner edita, via RPC gateada.
- **Diário:** tela Premium com "Começar 30 dias grátis", estado, dias restantes e avisos por push.

**Fase 2 · Cobrança por Pix Automático**
- **Integração:** Edge Function adaptadora do PSP que:
  - cria a recorrência e o QR/link de autorização;
  - recebe o webhook, idempotente e com assinatura validada;
  - controla cobrança, novas tentativas e cancelamento;
  - roda uma reconciliação diária por consulta;
  - cuida de reembolso em 7 dias e da NFS-e.
- **Diário:** autorizar, ver a próxima cobrança, cancelar e recibos.
- **Console:** lista de assinantes, MRR, falhas e reembolso.

**Fase 3 · Premium v1: assistente fiscal e automação com dados do diário**
- **CNPJ:** busca por BrasilAPI ou Minha Receita, com cache, fallback e correção manual. Adiciona CNPJ, CNAE e data de abertura à empresa.
- **Limites e calendário:** limite MEI parametrizado por ano, com proporcionalidade no ano de abertura, e calendário do DAS e da DASN por push.
- **Vendas por competência:** a visão nova que o relatório e a DASN usam.
- **Relatório mensal de receitas brutas** em PDF.
- **DASN-SIMEI:** preparação dos totais para ela revisar e transmitir.
- **DAS:** reserva virtual e DAS por link ao PGMEI.
- **Mais:** projeções, classificação assistida e exportação.

**Ordem recomendada:**
1. 0 e 1 em paralelo.
2. Depois 2 e 3 em paralelo. O Premium só abre para cobrança quando os dois estiverem prontos e testados em dev.
3. Por último 4, 5 e 6, conforme os contratos.

---

## 5 · Dev antes de produção (regra da fundadora, 17/12/2026)

| Etapa | Onde | Como prova |
|---|---|---|
| Desenvolver | Supabase local | pgTAP e vitest. A cobrança roda contra um PSP simulado |
| **Testar** | banco **dev** `boivrcjvsnrmzbregavl`, preview Vercel do branch (já aponta o diário para dev), **sandbox do PSP**, console apontado para dev | A fundadora executa o roteiro de cada fase: trial, avisos, autorização, cobrança, falha, nova tentativa, cancelamento, reembolso e mudança de preço |
| Produção | `efylyaroluqatqmtuuml` | **Só depois do OK explícito da fundadora sobre dev.** Ela aplica a migração pelo script, faz o merge e o deploy das funções. A tela entra escura (flag de build) e a venda abre pelo console |

**Regras que valem para o Premium:**
- nenhuma migração, função ou segredo de cobrança vai para produção antes do OK em dev;
- a chave de produção do PSP só é criada depois disso;
- segredos do PSP ficam só como secrets do Supabase, por nome, nunca no repositório.

---

## 6 · Decisões da fundadora (tomadas em 17/12/2026)

| | Decisão | Escolha |
|---|---|---|
| D1 | O trial pede autorização Pix no início? | **Não.** Ela usa sem dar dado de pagamento; avisos a partir do 23º dia; sem autorização, o Premium para no 31º dia |
| D2 | Quem tem direito ao trial | **1 vez por empreendedora**, quando ela tocar em "Experimentar Premium". Cortesias não gastam o trial |
| D3 | Mudança de preço | Baixa: vale para todas na próxima cobrança. Sobe: novas assinaturas na hora; quem já assina recebe aviso de 30 dias e pode cancelar sem custo; se passar do limite autorizado no Pix, reautoriza |
| D4 | Planos no lançamento | **Mensal R$ 19,90 e anual R$ 199**, ambos editáveis no console. Desistência em 7 dias com reembolso integral; depois disso o anual segue até o fim, sem reembolso proporcional |
| D5 | PSP da assinatura (Pix A) | **Cotar Asaas e Iugu** (tarifa por cobrança, NFS-e automática, sandbox com Pix Automático, prazo de repasse). Código com adaptador para trocar de PSP. Trava só a fase 2 |
| D6 | Grátis × Premium | Grátis: tudo que existe hoje, dados do negócio, calendário MEI, **alerta de limite**. Premium: RMRB em PDF, DASN, reserva DAS, projeções, exportação; depois Serpro, Pix do negócio, automações, IA |
| D7 | Quando o Premium acaba | Tudo continua dela para leitura (PDFs gerados baixáveis, números congelados no último mês); não gera nada novo; reassinar reativa na hora. **Carência de 7 dias** quando o Pix falha |
| D8 | Premium como recompensa de campanha | **Sim**, cortesia de 30 dias automática por marco, configurada no console; não gasta o trial; conversão medida por coorte. Fora do vault: não é dinheiro, regras do contrato inteligente inalteradas |

---

## 7 · Métricas desde o primeiro dia

- **Conversão:** ativação do trial, autorização Pix até o 30º dia e conversão trial → pago.
- **Retenção:** 30 e 90 dias e churn.
- **Saúde da cobrança:** falhas de cobrança e recuperação por nova tentativa, reembolsos em 7 dias.
- **Uso:** uso de cada função Premium.
- **Custo:** custo por cobrança e margem por assinante.

O documento acrescenta as métricas das fases 4 e 5: DAS gerado e transações conciliadas.

Referências:
- [Guia do Pix Automático (BCB)](https://www.bcb.gov.br/content/estabilidadefinanceira/pix/automatico/guia_pix_automatico.pdf)
- [FAQ do Pix Automático para participantes (BCB)](https://cdn-www.bcb.gov.br/content/estabilidadefinanceira/pix/pix-automatico-FAQ-participantes.pdf)
- [Asaas — Pix Automático](https://blog.asaas.com/pix-automatico/)
- [Iugu — guia do Pix Automático](https://marketing.iugu.com/guiapixautomatico)
