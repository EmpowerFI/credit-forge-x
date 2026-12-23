# Plano de evolução — metas no Diário, vault de desempenho e saúde financeira

**Para:** a fundadora e quem for implementar. **Data:** 23/12/2026.
**Fontes:** *EmpowerFI — Evolução do Modelo de Negócios e Indicadores v3.3* (22/12/2026) e o pitch *Colosseum v26*, comparados com o código de hoje (credit-forge-x até a migração `20270215`, empowerfi-dashboard até o PR #58).

Este plano não é para executar agora. Primeiro sai o Premium (ramo `premium`, tudo de uma vez, depois dos testes em dev). Cada fase abaixo vira um ou mais PRs e segue as mesmas regras:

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
| Vault: 50% fixo e 50% de desempenho | `empowerfi-rewards`: no mínimo 100 vagas, divisão fixa 50/50 (casa × empreendedoras), raiz Merkle diária de quem concluiu, `pay_reward` por pessoa, reembolso das vagas não preenchidas | **O modelo é outro.** Hoje o vault paga as participantes, e o que elas não resgatam vai para a EmpowerFI. O documento quer o vault guardando só o **fee de desempenho** da EmpowerFI, liberado por conclusões, com teto e com o valor não ganho **devolvido**. Também não há aprovação dupla. |
| Sem provas de atividade on-chain | Raiz diária de concluintes em devnet, crons `passport-anchor`, `dispatch-anchor-jobs` e `reconcile-anchors`, `empowerfi-audit.anchor_checkin` (legado) | Desligar o que grava atividade. Na nova liberação, só totais por lote entram on-chain. |
| Stablecoin em BRL | USDC devnet; as campanhas reais são pagas em reais, à mão. | Escolher o parceiro, a stablecoin e a estrutura (é decisão, não só código). |
| Dados públicos (RFB, PGFN) | Busca de CNPJ no navegador (BrasilAPI, Minha Receita, CNPJá) gravada em `diary_business_fiscal` | Situação cadastral e data de abertura não são guardadas nem atualizadas em lote. Não há nada de PGFN. |
| Impact Club, NFT, pontos, loja | Nada | Tudo (opção complementar) |
| Licenciamento | Nada | Multi-organização (M2) |

---

## 2. Melhorias sugeridas ao plano v3.3

1. **Metas só com funções gratuitas.** Uma meta de campanha nunca pode depender do Premium. Senão a participante teria de pagar para concluir, e o patrocinador estaria pagando por uma barreira. Por isso, a agenda financeira (seção 3, fase 4) precisa de uma versão gratuita mínima se for virar meta.
2. **"Classificar 80% das transações" mede pouco hoje.** Todo gasto já exige categoria, e venda não tem categoria. Essa meta só passa a medir algo quando existir a **natureza das entradas** e a confirmação do extrato. Sugestão: trocar por "registros com natureza definida (≥ 80%)" e contar a importação confirmada.
3. **A regra fica congelada por coorte.** Hoje as regras de dias mantidos são SQL em migrações e valem retroativamente para todo mundo. O documento pede, com razão, que fiquem preservadas. Solução: o motor de metas lê uma **versão publicada da regra** (JSON validado) e guarda essa versão junto com o resultado. Uma mudança de código nunca altera uma coorte em andamento.
4. **O vault não precisa saber quem concluiu.** Se as recompensas das participantes saem do vault (orçamento separado, pago em reais ou em benefício), a liberação depende só de **quantas** conclusões válidas houve, de um teto e de duas aprovações. Isso remove a raiz Merkle por pessoa, que hoje é a única prova de atividade on-chain que sobra, e simplifica o contrato.
5. **O valor não ganho volta ao patrocinador.** Hoje o que não é resgatado vai para a EmpowerFI, e isso contradiz o documento. A versão nova devolve esse valor ou o realoca por acordo, nunca automaticamente para a casa.
6. **Denominadores sempre visíveis.** Todo indicador mostra "N de M (período)", inclusive o on-track. O on-track hoje não tem piso de k-anonimato: deve usar o mesmo grupo mínimo de 5.
7. **Dados públicos: P1, não P0.** Poucas participantes têm CNPJ, e a PGFN é um CSV trimestral grande que exige cuidado com a LGPD (MEI é pessoa identificável). Sugestão: atualizar o cadastro (situação e abertura) primeiro e deixar a PGFN para a fase M1, com o patrocinador vendo só dados agregados.
8. **Simulação de 3.000 participantes.** É condição antes de operar fundos reais. O plano inclui um gerador de coorte sintética em dev, que mede o tempo do cálculo e confere se o lote agregado bate com o valor liberado.
9. **Impact Club depois do primeiro patrocinador pagante.** Pontos sem conversão em dinheiro, venda de NFT a estrangeiros e loja com frete internacional têm risco jurídico e tributário próprio. O pitch já marca o clube como "proposto". A sugestão é manter assim até a fase M1.

---

## 3. Fases de desenvolvimento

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

### Fase 2 — Motor de metas (G)
1. **Definição por campanha:** `campaign_rule_versions` (JSON validado no servidor). Cada meta tem tipo, limiar, janela, peso, se é essencial e a regra de não aplicabilidade. Depois de publicada, a versão é imutável, e a coorte fica presa à versão em que entrou.
2. **Metas iniciais** (catálogo fechado, sem SQL livre):
   - dias válidos em N semanas;
   - resumo consultado em N semanas distintas;
   - % de registros com natureza definida;
   - perfil completo;
   - lembrete configurado;
   - mais tarde, planejamento (fase 4).
   - A regra atual de **dias mantidos vira a versão 1**: as campanhas em andamento continuam exatamente como estão.
3. **Cálculo no servidor**, incremental por dia, com resultado em `campaign_goal_progress`. A conclusão exige ≥ X% dos pesos aplicáveis **e** todas as essenciais. Quando uma meta não se aplica, o percentual é recalculado sobre os pesos restantes.
4. **Para ela, no Diário:** a tela de progresso que já existe mostra as metas e o próximo passo, um de cada vez (sem lista explicativa).
5. **No console (Campaigns):** criar e publicar a regra (os campos do documento), com uma prévia de "quantas concluiriam" usando dados de dev.
6. **Exceções:** uma fila de contestação. O patrocinador aprova o lote consolidado e a revisão humana fica só para as exceções.
7. **Alinhamento com o contrato:** enquanto a fase 5 não sai, a conclusão calculada aqui alimenta o `campaign-attest` atual (a mesma lista de concluintes). Por isso o contrato não muda nesta fase.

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

### Fase 5 — Vault de desempenho v2 (G, contrato novo)
- **Programa novo** (uma versão nova do `empowerfi-rewards`, sem alterar as campanhas antigas):
  - `fund` guarda só a **parcela de desempenho** (o fixo é recebido fora da cadeia, por contrato);
  - os termos ficam gravados na criação: base contratada, valor por conclusão e teto;
  - `release(batch)` recebe **o total de conclusões válidas** e um hash do lote off-chain, e só executa com **duas assinaturas** (EmpowerFI e patrocinador ou parte designada; avaliar Squads multisig ou um par de signatários no próprio programa);
  - não libera acima do saldo nem do teto e não aceita o mesmo lote duas vezes;
  - `return_unearned` devolve ao financiador o que não foi ganho no fim do prazo. Valor em disputa fica bloqueado até a resolução.
- **Sem dados pessoais nem atividade on-chain:** só totais, valores e o hash do lote.
- **Recompensas das participantes** saem do vault: o orçamento fica separado (reais, benefício ou Premium), com controle em `program_reward_payments`, que já existe.
- **Stablecoin em BRL:** decidir o parceiro e a estrutura (conversão só do valor elegível, liquidez e taxas). Até lá, devnet com token de teste.
- **Desligar as provas legadas:** os crons `passport-anchor`, `dispatch-anchor-jobs` e `reconcile-anchors`, e `empowerfi-audit` fica como histórico. O `campaign-attest` por pessoa sai quando o v2 estiver em uso.
- **Painel do patrocinador:** contratado, recebido, convertido, saldo, liberado e residual, que é a "Fluxo do capital" do documento.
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

## 4. Ordem sugerida

| Ordem | Fase | Marco do documento |
|---|---|---|
| 0 | Premium em produção (já em teste) | — |
| 1 | Fase 1, base de dados das metas | M0 |
| 2 | Fase 2, motor de metas | M0 |
| 3 | Fase 3, indicadores P0 | M0 |
| 4 | Fase 4, planejamento futuro | M0 |
| 5 | Fase 5, vault v2 e simulação de 3.000 | M1 |
| 6 | Fase 6, dados públicos | M1 |
| 7 | Fase 7, Impact Club | M1 (canal complementar) |
| 8 | Fase 8, licenciamento | M2 |

As fases 3 e 4 podem andar em paralelo depois da fase 2.

---

## 5. Decisões da fundadora (perguntar uma de cada vez, quando a fase começar)

1. **Fase 1:** quais naturezas de entrada aparecem para ela (lista curta) e se a escolha é obrigatória.
2. **Fase 2:** os pesos, limiares e metas essenciais da primeira coorte com metas (o exemplo do documento: 40/25/15/10/10, conclusão com 80%).
3. **Fase 2:** as campanhas em andamento ficam na versão 1 (dias mantidos) até o fim? (recomendado: sim)
4. **Fase 3:** o limiar de cobertura (80%?) e a janela padrão (30 dias?).
5. **Fase 4:** a fronteira entre gratuito e Premium do planejamento.
6. **Fase 5:** quem assina a segunda aprovação (o patrocinador ou uma parte designada), o parceiro da stablecoin em BRL e o prazo para devolver o valor não ganho.
7. **Fase 6:** se a PGFN entra, e com qual texto de consentimento.

---

## 6. Ajustes sugeridos ao pitch (v26)

- **Slide 6:** "Held in a vault, released on verified milestones" está alinhado com a fase 5. Sugestão: acrescentar "unearned → back to sponsor", que é argumento de venda.
- **Slide 7:** "Personal and financial data stay off-chain" só é verdade hoje para os dados financeiros, porque ainda saem raízes de atividade. Fica plenamente verdadeiro depois da fase 5. Enquanto isso, os crons legados podem ser desligados já.
- **Slide 4:** "Rewards: financial or non-financial, to be validated" está coerente com o orçamento separado.
- **Slide 9:** os números do piloto (83% e 58%) devem citar o período e o N, como o próprio documento pede para o patrocinador.
