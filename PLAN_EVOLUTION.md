# Plano de evolução — metas no Diário, vault das empreendedoras e saúde financeira

**Para:** a fundadora e quem for implementar. **Data:** 23/12/2026.
**Fontes:** *EmpowerFI — Evolução do Modelo de Negócios e Indicadores v3.3* (22/12/2026), o pitch *Colosseum v26* e o *Plano da Jornada — Desafio 30 Dias, Janeiro 2027 (v1.0)*, comparados com o código de hoje (credit-forge-x até a migração `20270215`, empowerfi-dashboard até o PR #58).

**Decisão de 23/12/2026:** o vault continua funcionando como hoje. Quem conclui a jornada recebe a recompensa no vault dela, e o dinheiro fica lá. O ciclo completo (resgatar ou guardar como poupança) é a fase 5. Onde o documento v3.3 descreve o vault guardando só o fee de desempenho da EmpowerFI, este plano não segue o documento.

Primeiro sai o Premium (ramo `premium`, tudo de uma vez, depois dos testes em dev). A exceção é o Desafio de Janeiro (seção 3), que precisa estar em produção antes do D1. Cada fase abaixo vira um ou mais PRs e segue as mesmas regras:

- Tudo é testado em dev (`boivrcjvsnrmzbregavl`) antes de ir para produção.
- As regras de recompensa e conclusão precisam bater com o que o vault na Solana liquida.
- A interface não ganha frases explicativas.
- As decisões que dependem da fundadora são feitas uma de cada vez.

---

## 1. Onde estamos e o que falta

| Tema do documento | O que já existe | Lacuna |
|---|---|---|
| Diário disponível após a jornada | Já é assim: o Diário é permanente e a campanha "da casa" não tem fim. | nenhuma |
| Registros de vendas e gastos, sem movimento, extrato | `journal_entries`, `journal_days` (closed / no_sales / prepaid), `statement_imports`, vários negócios (`diary_businesses`) | As entradas não têm **natureza**: não dá para separar venda de empréstimo recebido, aporte ou transferência. A deduplicação do extrato acontece só no navegador. |
| Pessoal × empresarial | O gasto pessoal é a categoria `withdrawal`. Entrada pessoal de extrato não é registrada. | Não existe campo de natureza nem nas entradas nem na dívida (principal × juros). |
| Metas flexíveis com pesos | Hoje há só **dias mantidos**: marcos contados do dia 1 da campanha, 1 falta por semana, dias fechados contam. | Falta um motor de metas: pesos, metas essenciais, regra de "não aplicável", regras congeladas por coorte. |
| Eventos persistidos do Diário | `diary_checkins` (cada registro salvo), `diary_reminders.opened_at`, `last_seen_at`, `statement_imports.lines_confirmed` | **Não existe log de eventos.** Abrir o resumo, configurar lembrete e completar o perfil não ficam registrados. |
| Palestras não contam | Já é assim: as lives são só recompensas e não contam para progresso. | Nada a fazer, só manter. |
| Planejamento futuro (agenda) | Só `due_on` e parcelas nos registros, a projeção Premium (`diary_projection`, que não grava nada) e o calendário do DAS (que é calculado). | Falta a tabela de compromissos, a comparação previsto × realizado e os indicadores. |
| Indicadores de saúde (P0) | `impact_live`: mediana de vendas e despesas, `positive_share_bps` (vendas > gastos), crescimento mediano, k-anonimato com grupo mínimo de 5 | Falta o fluxo **operacional** (precisa da natureza), a cobertura de 80% dos dias, a amostra pareada, a transição de saúde e os denominadores explícitos. |
| Vault | `empowerfi-rewards`: no mínimo 100 vagas, divisão 50/50 (casa × empreendedoras), raiz Merkle diária de quem concluiu, `pay_reward` para a carteira de recompensa dela, reembolso das vagas não preenchidas. "Modo Guardar" (`20270117`): ela escolhe guardar no vault ou enviar ao celular, em protótipo (devnet, sem Pix, sem rendimento). | **Fica como está (decisão de 23/12).** Falta o ciclo até o fim: resgatar em reais por Pix ou guardar como poupança com rendimento. |
| Sem provas de atividade on-chain | Raiz diária de concluintes em devnet (é o que permite o vault pagar), crons `passport-anchor`, `dispatch-anchor-jobs` e `reconcile-anchors`, `empowerfi-audit.anchor_checkin` (legado) | A raiz de concluintes fica: é um hash, sem dado pessoal. Desligar só os crons legados, que gravam atividade diária. |
| Stablecoin em BRL | USDC devnet; as campanhas reais são pagas em reais, à mão. | Escolher o parceiro, a stablecoin e a estrutura (é decisão, não só código). |
| Dados públicos (RFB, PGFN) | Busca de CNPJ no navegador (BrasilAPI, Minha Receita, CNPJá) gravada em `diary_business_fiscal` | Situação cadastral e data de abertura não são guardadas nem atualizadas em lote. Não há nada de PGFN. |
| Impact Club, NFT, pontos, loja | Nada | Tudo (opção complementar) |
| Licenciamento | Nada | Multi-organização (M2) |

---

## 2. Melhorias sugeridas ao plano v3.3

1. **Metas só com funções gratuitas.** Uma meta de campanha nunca pode depender do Premium. Senão a participante teria de pagar para concluir, e o patrocinador estaria pagando por uma barreira. Por isso, a agenda financeira (seção 4, fase 4) precisa de uma versão gratuita mínima se for virar meta.
2. **"Classificar 80% das transações" mede pouco hoje.** Todo gasto já exige categoria, e venda não tem categoria. Essa meta só passa a medir algo quando existir a **natureza das entradas** e a confirmação do extrato. Sugestão: trocar por "registros com natureza definida (≥ 80%)" e contar a importação confirmada.
3. **A regra fica congelada por coorte.** Hoje as regras de dias mantidos são SQL em migrações e valem retroativamente para todo mundo. O documento pede, com razão, que fiquem preservadas. Solução: o motor de metas lê uma **versão publicada da regra** (JSON validado) e guarda essa versão junto com o resultado. Uma mudança de código nunca altera uma coorte em andamento.
4. **O vault paga quem conclui, e a regra de conclusão é uma só.** A lista que o vault paga sai do mesmo cálculo que ela vê no Diário e que o patrocinador vê no painel. Quando a regra muda (como no Desafio de Janeiro), muda o cálculo off-chain; o contrato continua igual.
5. **Denominadores sempre visíveis.** Todo indicador mostra "N de M (período)", inclusive o on-track. O on-track hoje não tem piso de k-anonimato: deve usar o mesmo grupo mínimo de 5.
6. **Dados públicos: P1, não P0.** Poucas participantes têm CNPJ, e a PGFN é um CSV trimestral grande que exige cuidado com a LGPD (MEI é pessoa identificável). Sugestão: atualizar o cadastro (situação e abertura) primeiro e deixar a PGFN para a fase M1, com o patrocinador vendo só dados agregados.
7. **Simulação de 3.000 participantes.** É condição antes de operar fundos reais. O plano inclui um gerador de coorte sintética em dev, que mede o tempo do cálculo e confere se o lote agregado bate com o valor liberado.
8. **Impact Club depois do primeiro patrocinador pagante.** Pontos sem conversão em dinheiro, venda de NFT a estrangeiros e loja com frete internacional têm risco jurídico e tributário próprio. O pitch já marca o clube como "proposto". A sugestão é manter assim até a fase M1.

---

## 3. Fase 0 — Metas configuráveis por desafio (primeiro uso: Desafio 30 Dias, D1 = 18/01/2027)

**Decisões de 23/12/2026:**
- As metas mudam a cada desafio. O plano de janeiro é um exemplo; o sistema não pode ter as metas de janeiro fixas no código.
- Toda meta é ligada a uma atividade no webapp e verificada automaticamente. Nada de aferição manual.
- Na sequência de dias, o dia em que o negócio não abre conta sozinho (a regra de hoje, `20270126`).
- A fase 0 começa depois que o Premium for para produção (primeira semana de janeiro, quando acabar o desafio de dezembro). O desafio começa em 18/01/2027.

**Exemplo, o plano de janeiro:** o plano da jornada troca a regra atual (dias mantidos desde o D1, 1 falta por semana, dia fechado conta sozinho) por **quatro metas com prazo**. Quem cumpre as quatro no prazo conclui e recebe no vault. Os pontos (20/15/15/50) só mostram o progresso: não há pagamento parcial. Palestras não contam.

| Meta | O que o Diário já tem | O que falta |
|---|---|---|
| 01 · até D5 (20 pts): cadastro, app instalado, meta de pró-labore | Cadastro: a conta. Pró-labore: `entrepreneurs.monthly_need_cents` (a meta do mês, "Disponível antes do seu pró-labore"). Instalação: `pwa.ts` detecta o modo instalado, mas só no navegador. | Gravar no servidor **quando** cada coisa aconteceu: hoje a meta de pró-labore não tem data, e a instalação não é gravada. Confirmação alternativa da instalação quando a detecção falha. |
| 02 · até D7 (15 pts): dias de funcionamento e horário do lembrete | `diary_businesses.open_days` e `diary_reminder_settings.remind_at` | Os dois têm valor padrão (todos os dias, 19:00), então hoje não dá para saber se ela configurou. Gravar o evento "configurou" com data. |
| 03 · até D15 (15 pts): Conexões com oferta e procura | `match_profiles.offers` e `wants`, com `updated_at` | Registrar a data em que os dois campos ficaram preenchidos pela primeira vez (o `updated_at` muda a cada edição). |
| 04 · até D29 (50 pts): 15 dias corridos com registro válido | `journal_days` (venda, gasto, sem movimento, fechado) e `private.journal_streak` | A sequência já conta o dia fechado sozinho (`20270126`), e assim fica. Falta "N dias seguidos até Dx", que permite recomeçar enquanto ainda dá tempo. |

**O que construir (fase 0, M a G):**
1. **Catálogo de tipos de meta**, cada um ligado a uma atividade do webapp e com parâmetros. É um catálogo fechado, sem SQL livre:
   - cadastro concluído;
   - app instalado;
   - meta de pró-labore definida;
   - dias de funcionamento definidos;
   - horário do lembrete salvo;
   - Conexões com oferta e procura;
   - N dias seguidos com registro até Dx (dia fechado conta);
   - dias mantidos desde o D1 com X faltas por semana (a regra de hoje, para as campanhas atuais).
   
   Tipos novos entram depois, como resumo consultado, extrato importado ou planejamento.
2. **Eventos com data no servidor** para as atividades que hoje não guardam quando aconteceram: instalação, pró-labore, rotina e Conexões. Eles são gravados dentro das funções que ela já usa. É o começo do log de eventos da fase 1.
3. **No console (Campaigns):** montar as metas de cada desafio. Para cada meta: o tipo, os parâmetros, o prazo (Dn), os pontos e se é obrigatória. Também se escolhe a regra de conclusão: todas as obrigatórias no prazo, ou pontos mínimos. Uma prévia mostra quantas concluiriam.
   - As metas **travam no D1**, como o plano pede ("não alterar critérios durante a campanha"). Cada campanha guarda a sua versão.
   - As campanhas atuais continuam na regra de hoje.
4. **Cálculo no servidor:** `private.campaign_progress` passa a ler as metas da campanha. O `campaign-attest` e o vault continuam lendo a mesma lista de concluintes, e o contrato não muda.
5. **No Diário, na tela de progresso que já existe:** cada meta com o estado, os pontos e o prazo. Ela vê o próximo passo, um de cada vez.
6. **Avisos automáticos no celular para metas pendentes:** perto do prazo de cada meta, e quando a sequência quebra enquanto ainda há tempo de recomeçar.
7. **No painel do patrocinador:** o % de cada meta no prazo e a conclusão integral, sempre com o denominador (iniciantes e inscritas), e a continuidade 7 e 30 dias depois.
8. **Apuração:** a lista de elegíveis, sem duplicidade e com registro de pagamento (`program_reward_payments` já existe).

**Prazo:** o Premium vai para produção na primeira semana de janeiro, e o D1 é 18/01. Sobram cerca de 10 dias para construir, testar em dev e publicar. É apertado. Se não couber tudo, priorizar os itens 1 a 5 (sem eles o desafio não roda); os avisos e o painel podem entrar na primeira semana do desafio.

---

## 4. Fases seguintes

O tamanho indica esforço relativo: **P** = alguns dias, **M** = 1 a 2 semanas, **G** = 3 semanas ou mais.

### Fase 1 — Base de dados das metas (M)
*Sem ela nenhuma meta nova pode ser verificada.*

1. **Log de eventos do Diário** (`diary_events`):
   - Colunas: user, business, kind, `occurred_on` (data de São Paulo), `week_start`, `source`.
   - Chave de unicidade por (user, kind, dia) para eventos de consulta, o que impede que cliques repetidos contem como ações novas.
   - Tipos iniciais: `summary_viewed` (só quando o resumo tem dados), `reminder_set`, `profile_completed` (Conexões ou cadastro do negócio com os campos mínimos), `import_confirmed`, `entry_saved` (que reaproveita `diary_checkins`).
   - Gravação **no servidor**, dentro das RPCs que já existem (`diary_month_statement`, a confirmação de importação, os ajustes de lembrete). Uma RPC nova só para o que não tem RPC hoje.
2. **Natureza das entradas e saídas:**
   - Entradas: `operating` (venda), `loan_in` (empréstimo recebido), `owner_in` (aporte), `transfer`.
   - Saídas: `debt_principal` separado de juros e tarifas.
   - O padrão é "venda" e a escolha fica dentro do controle que já existe (sem tela nova). Os registros antigos ficam `operating`, e o indicador mostra a cobertura dessa classificação.
3. **Deduplicação do extrato no servidor:** guardar um hash do FITID ou da linha, sem a descrição, para recusar uma linha repetida mesmo vinda de outro aparelho.

Testes: pgTAP para eventos (unicidade e semana), natureza e deduplicação; testes da interface para a escolha da natureza.

### Fase 2 — Motor de metas, ampliação da fase 0 (G)
A fase 0 já entrega o catálogo, as metas por campanha travadas no D1 e o cálculo. A fase 2 acrescenta pesos com percentual mínimo, a regra de "não se aplica", os tipos de meta que dependem da fase 1 e a fila de exceções.

1. **Definição por campanha:** `campaign_rule_versions` (JSON validado no servidor). Cada meta tem tipo, limiar, janela, peso, se é essencial e a regra de não aplicabilidade. Depois de publicada, a versão é imutável, e a coorte fica presa à versão em que entrou.
2. **Metas iniciais** (catálogo fechado, sem SQL livre):
   - dias válidos em N semanas;
   - resumo consultado em N semanas distintas;
   - % de registros com natureza definida;
   - perfil completo;
   - lembrete configurado;
   - mais tarde, planejamento (fase 4).
   - A regra atual de **dias mantidos vira a versão 1** e a do Desafio de Janeiro a versão 2: as campanhas em andamento continuam exatamente como estão.
3. **Cálculo no servidor**, incremental por dia, com resultado em `campaign_goal_progress`. A conclusão exige ≥ X% dos pesos aplicáveis **e** todas as essenciais. Quando uma meta não se aplica, o percentual é recalculado sobre os pesos restantes.
4. **Para ela, no Diário:** a tela de progresso que já existe mostra as metas e o próximo passo, um de cada vez (sem lista explicativa).
5. **No console (Campaigns):** criar e publicar a regra (os campos do documento), com uma prévia de "quantas concluiriam" usando dados de dev.
6. **Exceções:** uma fila de contestação. O patrocinador aprova o lote consolidado e a revisão humana fica só para as exceções.
7. **Alinhamento com o contrato:** a conclusão calculada aqui alimenta o `campaign-attest` atual (a mesma lista de concluintes). O contrato não muda.

Testes: pgTAP de cada tipo de meta, recálculo de não aplicável, imutabilidade da versão e coorte presa à versão.

### Fase 3 — Indicadores P0 no painel do patrocinador (M)
- Cobertura do diário por negócio: dias com registro ou declaração ÷ dias da janela. Elegível com ≥ 80% (limiar configurável).
- Para negócios elegíveis com natureza classificada:
  - fluxo operacional positivo;
  - resultado operacional mediano (zero, negativo, positivo e N);
  - cobertura de despesas.
- Estado da coorte: positivo / zero / negativo / insuficiente (a barra da página 13 do documento).
- Pareado: os mesmos negócios nos primeiros 7 dias × nos últimos 7 dias completos, e a transição de negativo/zero para positivo.
- Indicadores de organização: ativação, continuidade em semanas distintas e depois de 30/60 dias, revisão financeira (usa `summary_viewed`) e qualidade dos dados.
- Em todos: "N de M" e o período. Grupo mínimo de 5, inclusive no on-track. A contagem é por negócio e por empreendedora, separadas.
- Onde: `private.impact_live_figures` mais novas funções, e `SponsorDashboard` no console e em `/impacto`.

### Fase 4 — Planejamento futuro (M)
- `diary_commitments`: receita ou despesa prevista, valor, categoria, data, negócio, recorrência opcional e estado (aberto / realizado parcial / realizado / cancelado / vencido).
- Visão dos próximos 30 dias. Com saldo conhecido, alerta dos dias apertados; sem saldo, só o fluxo líquido previsto.
- Previsto × realizado: ela associa um registro a um compromisso (com sugestão), sem nunca duplicar o registro.
- O DAS entra como compromisso gerado (já existe o cálculo do vencimento), e os lembretes usam o push que já existe.
- **Fronteira com o Premium:** a projeção de 3 meses e a reserva do DAS continuam Premium. Cadastrar compromissos e ver os próximos 30 dias fica gratuito, porque pode virar meta de campanha.
- Indicadores: adoção, continuidade, previsibilidade e pontualidade (com cobertura).

### Fase 5 — O ciclo completo do vault da empreendedora (G)
O contrato `empowerfi-rewards` continua como está: quem conclui recebe na carteira de recompensa dela. O que falta é o que ela faz com o dinheiro depois.
- **Guardar como poupança:** o "Modo Guardar" deixa de ser protótipo. A reserva passa a render por um parceiro (a divisão 90/10 da estratégia), com o rendimento mostrado de verdade, não simulado.
- **Resgatar:** sacar em reais por Pix, por um parceiro de conversão (stablecoin em BRL ou USDC → real), com as taxas mostradas antes. Resgatar continua sendo direito dela, a qualquer momento.
- **Stablecoin em BRL:** decidir o parceiro e a estrutura (liquidez, taxas, custódia). Até lá, devnet com token de teste.
- **Jurídico antes do dinheiro real:** custódia, rendimento e conversão exigem parecer e parceiro regulado.
- **Desligar as provas legadas:** os crons `passport-anchor`, `dispatch-anchor-jobs` e `reconcile-anchors`; `empowerfi-audit` fica como histórico. A raiz de concluintes do `campaign-attest` continua.
- **Painel do patrocinador:** contratado, pago às concluintes, guardado, resgatado e o reembolso das vagas não preenchidas.
- **Simulação de 3.000** em dev antes de qualquer valor real.

### Fase 6 — Dados públicos (M, M1)
1. Guardar a situação cadastral, a data de abertura, o CNAE e a origem, com data de consulta. Atualizar em lote (Edge Function agendada, fonte aberta). Quando não encontrar, o resultado é "desconhecido", nunca "informal".
2. Indicadores agregados: cobertura cadastral, CNPJs ativos e idade/segmento.
3. PGFN: ingestão trimestral do CSV (só os CNPJs das participantes, só os campos necessários), com status e situação da dívida. **Nunca** serve de veto a educação, recompensa ou conclusão. O patrocinador vê só o agregado.
4. LGPD antes de começar: finalidade, base legal e o texto de consentimento no Diário.

### Fase 7 — Impact Club (G, opcional)
- NFT de membro (150 Genesis), acesso ao painel agregado, Impact Points internos (sem conversão em dinheiro) e loja de artesanato com resgate.
- Só depois de: um patrocinador pagante, parecer jurídico (pontos, NFT, venda a estrangeiros) e um parceiro de logística.

### Fase 8 — Licenciamento (G, M2)
- Várias organizações, cada uma com suas campanhas, regras, marca e painel. As metas e o vault viram produto.
- Depende das fases 2, 3 e 5 provadas com pelo menos duas coortes.

---

## 5. Ordem sugerida

| Ordem | Fase | Marco do documento |
|---|---|---|
| 0 | Premium em produção (1ª semana de janeiro) | — |
| 0 | Fase 0, metas configuráveis, em produção antes de 18/01/2027 | M0 |
| 1 | Fase 1, base de dados das metas | M0 |
| 2 | Fase 2, motor de metas | M0 |
| 3 | Fase 3, indicadores P0 | M0 |
| 4 | Fase 4, planejamento futuro | M0 |
| 5 | Fase 5, ciclo completo do vault e simulação de 3.000 | M1 |
| 6 | Fase 6, dados públicos | M1 |
| 7 | Fase 7, Impact Club | M1 (canal complementar) |
| 8 | Fase 8, licenciamento | M2 |

As fases 3 e 4 podem andar em paralelo depois da fase 2.

---

## 6. Decisões da fundadora (perguntar uma de cada vez, quando a fase começar)

0. **Fase 0:** como a instalação é confirmada quando a detecção falha, e se a regra de conclusão por pontos mínimos entra já ou depois. (Já decidido: metas configuráveis por desafio, só atividades do webapp, dia fechado conta, começa depois do Premium, D1 em 18/01/2027.)
1. **Fase 1:** quais naturezas de entrada aparecem para ela (lista curta) e se a escolha é obrigatória.
2. **Fase 2:** os pesos, limiares e metas essenciais da primeira coorte com metas (o exemplo do documento: 40/25/15/10/10, conclusão com 80%).
3. **Fase 2:** as campanhas em andamento ficam na versão 1 (dias mantidos) até o fim? (recomendado: sim)
4. **Fase 3:** o limiar de cobertura (80%?) e a janela padrão (30 dias?).
5. **Fase 4:** a fronteira entre gratuito e Premium do planejamento.
6. **Fase 5:** o parceiro de rendimento e de conversão para Pix, e a stablecoin em BRL.
7. **Fase 6:** se a PGFN entra, e com qual texto de consentimento.

---

## 7. Ajustes sugeridos ao pitch (v26) e ao documento v3.3

- **Documento v3.3:** a parte do vault (fee de desempenho, valor não ganho devolvido, aprovação dupla) não vale mais. O vault guarda a recompensa de quem concluiu.
- **Slide 6:** "Held in a vault, released on verified milestones" continua certo. Sugestão: dizer que a recompensa fica no vault dela, para resgatar ou guardar.
- **Slide 7:** "Personal and financial data stay off-chain" fica verdadeiro quando os crons legados forem desligados. A raiz de concluintes é só um hash.
- **Slide 4:** "Rewards: financial or non-financial, to be validated" está coerente com o orçamento separado.
- **Slide 9:** os números do piloto (83% e 58%) devem citar o período e o N, como o próprio documento pede para o patrocinador.
