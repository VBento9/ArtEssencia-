# Continuidade — Campanhas e Códigos Promocionais

Data: 29/11/2026. Estado: implementação parcial em desenvolvimento, não pronta para produção.

## Identificação
- Repositório: VBento9/ArtEssencia-
- Branch: feature/promo-campaigns-20261129
- Base confirmada: ad4f543a0b50ff2c044df953b4c4af726ef77dfb (igual a main na abertura).
- Pull Request: #287 (rascunho), https://github.com/VBento9/ArtEssencia-/pull/287
- Último commit remoto funcional: c1f554c675daddcf38d0d87b19600d91c898039c. Um commit documental posterior atualiza este relatório; consultar HEAD ao retomar.
- Vercel: pré-visualização automática READY para c1f554c675daddcf38d0d87b19600d91c898039c, dpl_DtpVyShxtTv86EdQFcvSzLXLUXh4. Não é deploy de produção nem teste funcional autenticado.
- Commit local da implementação: 65cbfa3. O commit remoto pode diferir: o push Git não tem credenciais, pelo que a transferência usa o conector GitHub. Conferir HEAD da branch e o PR antes de retomar; comparar os hashes dos blobs.
- Versão candidata: 1.9.204. Não publicada.
- Supabase isolado: thqhyetvxledlgjdtmzp. Principal: ihtsonqnnlrxvorfrarl, sem alterações.

## Implementação
- Marketing recebe o módulo «Campanhas e Códigos Promocionais», mantendo notificações e códigos anteriores.
- Oito separadores; criação/duplicação/edição de rascunhos sem códigos; ativação/encerramento/arquivo.
- Editor assistido de prémios, seleção de produtos, variante textual, quantidade e estimativa de custo pelo effectiveProduct disponível.
- Código Cloud aleatório com 12 dígitos hexadecimais derivados de UUID criptográfico (48 bits), prefixo, chave única e repetição em colisão. Lotes de 1 a 500, capacidade e quantidades controladas pelo servidor.
- Histórico de geração, estados e operador; entrega com referência de encomenda existente; origem distinta do resgate.
- PDF vetorial A4, 46×13 mm, intervalos de 2 mm, margem 10 mm, 4×18 = 72 etiquetas. Pré-visualização PDF, seleção, por imprimir, reimpressão por seleção individual, linhas de corte, calibração de 100 mm, ajustes e modelos Cloud reutilizáveis.
- RPC de reserva lê a encomenda Cloud, valida campanha, datas, mínimo, produtos, limite por cliente, orçamento e conflito com outra promoção. Aplica percentagem, euros, vale de utilização integral ou linhas de oferta de produto(s).
- Trigger protege o snapshot financeiro, consome no pagamento integral/conclusão e liberta reserva no cancelamento ainda não consumido. Consumo nunca é revertido automaticamente. Exclusão de encomenda ligada é bloqueada.
- Integração inicial no formulário existente de encomendas, preservando o validador dos códigos antigos; leitura canónica após alterações e tratamento conservador de respostas Cloud perdidas.
- Relatório Cloud por período com utilização, descontos, estimativas de ofertas/margem, faturação associada e orçamento reservado/utilizado. Não afirma lucro incremental.
- Novos assets na cache PWA e versão candidata alinhada em index/sw/version.

## Migrações (aplicadas APENAS no isolado, nesta ordem)
1. sql/promotional-campaigns-v1.sql — promotional_campaigns_v1
2. sql/promotional-redemptions-v1.sql — promotional_redemptions_v1
3. sql/promotional-campaign-management-v2.sql — promotional_campaign_management_v2
4. sql/promotional-report-v1.sql — promotional_report_v1
5. sql/promotional-campaign-hardening-v1.sql — promotional_campaign_hardening_v1

A revisão automática bloqueou inicialmente a segunda migração por modificar encomendas. O proprietário autorizou expressamente apenas no ambiente isolado, e foi depois instalada com sucesso. Esta autorização NÃO abrange produção, merge ou publicação.

## Ficheiros
- promotions/core.cjs e core.js: regras puras e PDF.
- promotions/campaigns.js e campaigns.css: interface e gestão Cloud.
- promotions/order-integration.js: adaptação do validador existente.
- index.html: integração de reserva, confirmação/reconciliação Cloud e versão.
- sw.js, version.json: cache/versão candidata.
- package.json/package-lock.json: scripts, PGlite 0.3.14 e jsdom 26.1.0 apenas para desenvolvimento.
- Cinco SQL acima.
- tests/promotional-campaigns-v1.test.cjs, promotional-ui.test.cjs, promotional-redemptions-local.cjs, promotional-campaigns-cloud.sql, promotional-redemptions-cloud.sql, promotional-ui-fixture.html.
- docs/PROMOCOES_ENQUADRAMENTO_LEGAL_20261129.md e este relatório.

## Validação executada
- 42 testes Node passaram: 12 novos (geração 50/100/500, datas, cálculo, PDF/paginação e UI), mais 30 dos conjuntos existentes de venda direta, stock pronto, personalização de encomendas, preços e sincronização durante edição.
- npm run test:promotions:sql passou em PostgreSQL/WASM descartável: reserva, desconto de 10%, replay idempotente, rejeição de segundo resgate, proteção de totais, consumo por pagamento, libertação/restauro por cancelamento; descontos fixos e vales; ofertas de 2 produtos com custo estimado; limite orçamental com rollback; rejeição anónima; relatório financeiro.
- tests/promotional-campaigns-cloud.sql passou no isolado após endurecimento: lotes 50/100/500, unicidade, distribuição de dois prémios, capacidade, estado impresso, escrita direta bloqueada e RLS entre utilizadores. Fixtures em transação com ROLLBACK.
- tests/promotional-redemptions-cloud.sql passou no isolado: reserva, desconto, replay, reutilização rejeitada, consumo por pagamento e cancelamento. ROLLBACK.
- Concorrência real: dois execute_sql iniciados em paralelo contra o mesmo código e encomendas diferentes; uma sessão reservou, outra recebeu CODE_UNAVAILABLE; consulta confirmou exatamente 1 evento de reserva. Fixtures sintéticas persistidas só durante este ensaio e removidas após cancelar/libertar a reserva. Não eram dados reais.
- pdfinfo reconheceu PDF 1.4 A4 595.276×841.890 pt, duas páginas para 100 etiquetas. Geometria 46×13 mm confirmada nos operadores PDF.
- Scripts inline passaram análise sintática; check_pwa_release_versions passou para 1.9.204; git diff --check passou.
- Navegador: aplicação completa carregou até autenticação, sem entrar em conta real. Interface de campanhas testada com fixture sem rede: formulário, seleção de códigos e impressão. Iframes de 390/820/1280 px sem overflow de página. Isto NÃO equivale a testes nos aparelhos Honor nem da PWA instalada.
- O servidor de pré-visualização injetava live reload dentro de strings </body> dos PDFs existentes. Só a cópia .preview/index.html foi adaptada; não é um defeito do ficheiro de produção e não foi «corrigido» no código versionado.
- Advisors de segurança do isolado não apontaram o novo módulo; mostraram avisos preexistentes de Intelligence e tabelas sem políticas. Nada nesses módulos foi alterado.

## Pendências e limites — NÃO declarar operacional integralmente
1. Venda direta POS sem cliente: ainda NÃO aceita estes códigos. Não alterar só o total no JS: a RPC existente exige coerência entre linhas, pagamento, Caixa e stock pronto. Implementar uma operação transacional que preserve o contrato e testar devoluções.
2. Portes gratuitos e oferta personalizada: configuráveis como prémio, mas a RPC de resgate rejeita com MANUAL_BENEFIT_NOT_YET_SUPPORTED. Não deixar apresentar estes tipos como automáticos.
3. Oferta de produto entra na encomenda como linha a preço zero, mas o percurso completo ficha técnica → produção → movimentos de stock ainda NÃO foi testado com a nova oferta. Custo é explicitamente estimado, não «real comprovado».
4. Variantes são texto livre; falta mapear cor/fragrância/tamanho para directSaleOptionsV19158 e snapshots técnicos estruturados.
5. Acumulação configurável mas servidor rejeita qualquer encomenda com promoção anterior, mesmo se stackable=true. Implementar uma política explícita ou retirar opção até suportada.
6. Retorno de clientes não calculado integralmente. Faltam denominadores e identidade estável entre entrega e resgate, e relatórios consolidados entre campanhas.
7. Expiração é calculada na UI/relatório e impede resgate; não existe ainda transição persistida para expired com evento.
8. Distribuição aleatória continua bloqueada, mesmo com referência legal; não a ativar sem mecanismo e enquadramento aprovados. Ativação de prémios distintos exige referência legal, mas o campo não comprova autenticidade da autorização.
9. Falta ensaio autenticado completo de criar encomenda → reserva → pagamento/cancelamento → pull no segundo dispositivo. O isolado tem tabelas de encomendas simplificadas e sem políticas; as funções foram ensaiadas com fixtures SQL e auth.uid configurado. Não afirmar paridade com produção.
10. A leitura canónica e a reconciliação de resposta perdida nas novas alterações de index precisam de testes específicos adicionais (os testes de sincronização existentes passaram).
11. Falta testar produto oferecido em simultâneo com stock insuficiente, limites cliente sob concorrência, reimpressão de códigos entregues/consumidos, revisão das condições e gestão de vales/refundos.
12. Falta regressão completa do Backoffice, testes reais no computador/Honor Pad 9/Honor Magic 8 Pro, atualização PWA e calibração na impressora física.
13. Nenhum merge, migração principal, alteração Intelligence, reabertura de loja ou deploy de produção foi feito.

## Próxima operação concreta
Criar teste isolado de ponta a ponta para a integração do formulário com encomendas e sincronização, incluindo resposta RPC perdida e cancelamento. Resolver primeiro a paridade mínima de fixtures do isolado, sem copiar dados reais. Depois implementar a RPC do POS com pagamento/Caixa/stock num único commit transacional. Não publicar esta versão parcial.

## Autorizações
O desenvolvimento reversível e os testes isolados estão autorizados. A migração de reservas/trigger no isolado foi expressamente autorizada. Solicitar aprovação sobre resultado completo validado antes de migrar ihtsonqnnlrxvorfrarl, integrar definitivamente ou publicar. Sem serviços adicionais nem alterações de Intelligence.

## Prompt para retomar
Retoma VBento9/ArtEssencia-, branch feature/promo-campaigns-20261129. Lê integralmente docs/PROMOCOES_CONTINUIDADE_20261129.md e o PR em rascunho desta branch. Confirma HEAD remoto/local e não recomeçes. A versão candidata 1.9.204 NÃO está publicada e o sistema ainda NÃO está integralmente operacional. As cinco migrações promocionais foram aplicadas só em thqhyetvxledlgjdtmzp; a principal ihtsonqnnlrxvorfrarl não foi alterada. A reserva, consumo, cancelamento e concorrência passaram em fixtures SQL isoladas; há 42 testes Node passados e um ensaio PostgreSQL local. Começa pelo teste da integração do formulário/sincronização com resposta perdida e cancelamento. Depois termina POS sem cliente, portes/ofertas personalizadas, snapshots de variantes, produção/stock, acumulação, expiração persistida e relatórios de retorno. Nunca uses dados reais em testes, não alteres Intelligence, mantém a loja fechada, não contrates serviços. Não declares pronto nem peças publicação antes de concluir e validar as pendências. Mantém o relatório atualizado e guarda o trabalho no GitHub. A autorização anterior de migração abrange exclusivamente o ambiente isolado.
