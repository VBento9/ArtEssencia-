# Continuidade — Campanhas e Códigos Promocionais

Atualizado em 29/11/2026. Desenvolvimento integrado e validado com dados sintéticos; não publicado em produção. Não confundir os testes descritos com validação física da impressora ou dos aparelhos Honor.

## Estado e identificação

- Repositório: VBento9/ArtEssencia-.
- Branch: feature/promo-campaigns-20261129.
- Base confirmada ao iniciar: ad4f543a0b50ff2c044df953b4c4af726ef77dfb, então igual a main.
- Último commit funcional remoto: cf46671f3f63d2f68e949ce8248b283af834b2a4. O commit documental deste relatório é posterior; consultar HEAD ao retomar.
- PR #287 (rascunho): https://github.com/VBento9/ArtEssencia-/pull/287.
- Preview Vercel confirmado READY para o commit funcional: dpl_FXmAUvc2PLBfPLFekGAw8MiPjq7w, https://art-essencia-9552m7h4y-vascobento9-4541.vercel.app. É preview, não produção nem ensaio autenticado completo.
- Versão candidata: 1.9.205. Não publicada em produção.
- Supabase isolado: thqhyetvxledlgjdtmzp. Principal: ihtsonqnnlrxvorfrarl, sem migrações promocionais.
- Sem merge para main, alteração do Intelligence, abertura da loja ou contratação de serviços.
- O push Git não dispõe de credenciais. A transferência usa objetos Git pelo conector GitHub, com comparação de SHA do index.html e da árvore completa antes de mover a referência. Árvore funcional validada: aef0cd56be5d5730298d668a30f256991568a280.

## Funcionalidades implementadas

- Módulo na área Marketing com oito separadores, pesquisa, filtros e seleção múltipla; criação, duplicação, edição de rascunho sem códigos, ativação, encerramento e arquivo.
- Sete tipos de prémios; produtos existentes, quantidades, opções estruturadas de cor/fragrância/tamanho e snapshot de custos técnicos. Custos e margens apresentados como estimativas.
- Geração Cloud individual/lotes até 500, capacidade até 10 000 por campanha, códigos de prefixo e 12 dígitos hexadecimais aleatórios derivados de UUID criptográfico, chave única e repetição em colisão.
- Recibo de lote com UUID persistido no dispositivo antes da chamada: repetir uma resposta perdida recupera os mesmos códigos e não gera novo lote.
- Distribuição manual ou aleatória sem reposição das quotas. Distribuição aleatória e ativação de campanhas com prémios diferentes exigem confirmação explícita de revisão externa, referência, entidade e validade. Alterar a especificação invalida essa declaração; revogar suspende a campanha. A aplicação não verifica autenticidade nem concede autorização legal. Nenhuma campanha real foi validada nos testes.
- Histórico permanente, operador, estados, expiração persistida idempotente e reimpressão sem regressão de estado. Entrega ligada à encomenda de origem e identidade normalizada do cliente, separada do resgate.
- PDF vetorial A4 com métricas reais Helvetica: 46×13 mm, intervalos 2 mm, margens 10 mm, 4×18 = 72 etiquetas. Paginação, seleção/todos/por imprimir, reimpressão, pré-visualização, linhas de corte, calibração 100 mm, modelos Cloud e dimensões configuráveis. Instrução de impressão a 100%.
- Campo promocional no formulário existente e cartão na encomenda: consultar/aplicar, preparação de oferta personalizada, entrega de várias raspadinhas e listagem das entregas associadas.
- Criação de encomenda e reserva promocional numa só transação Cloud. Journal persistente permite reconciliação após interrupção, resposta perdida e reinício; não grava uma encomenda descontada sem reserva confirmada. Preserva os códigos antigos.
- Venda direta sem ficha de cliente: validação, apresentação do benefício/total líquido e commit transacional de encomenda, pagamento, Caixa e stock pronto. Telemóvel é exigido se a campanha impuser limite por cliente.
- Ofertas em encomendas entram na produção com a ficha técnica e variantes; ofertas em POS retiram stock pronto rastreado e recusam stock insuficiente ou não rastreado. Não voltam a descontar matérias-primas de artigos prontos.
- Portes gratuitos descontam apenas a taxa efetivamente cobrada em encomendas com origem online. Oferta personalizada exige confirmação de preparação antes de pronta/entregue.
- Acumulação sequencial com desconto anterior quando configurada, incidindo sobre o valor restante. Um código desta nova campanha por encomenda; não admite vários códigos novos na mesma encomenda.
- Consumo definitivo no pagamento/conclusão. Cancelamento liberta apenas reserva não consumida e restaura o desconto anterior; oferta já produzida/preparada consome o direito para não duplicar custos. Reembolso mantém código consumido e repõe stock só com confirmação física; venda/refundo de valor zero suportados.
- Relatórios por campanha/período: utilização, retorno de clientes identificados, faturação associada, estimativas de custos/margem, orçamento usado/reservado/restante. Não afirma lucro incremental demonstrado.
- Assets e versão adicionados à atualização normal da PWA, sem reinstalação prevista pelo mecanismo existente.

## Migrações

Todas as seguintes já foram aplicadas APENAS no isolado, pela ordem indicada. Para a principal é necessária aprovação expressa e validação prévia das dependências; não copiar cegamente a migração de paridade de teste.

1. sql/promotional-campaigns-v1.sql
2. sql/promotional-redemptions-v1.sql
3. sql/promotional-campaign-management-v2.sql
4. sql/promotional-report-v1.sql
5. sql/promotional-campaign-hardening-v1.sql
6. sql/promotional-pos-v1.sql
7. sql/promotional-benefits-v2.sql
8. sql/promotional-lifecycle-v2.sql
9. sql/promotional-stacking-v1.sql
10. sql/promotional-cancellation-v2.sql
11. sql/promotional-cost-snapshots-v1.sql
12. sql/promotional-order-create-v1.sql
13. sql/promotional-final-hardening-v1.sql
14. sql/promotional-legal-random-batches-v1.sql
15. sql/promotional-order-eligibility-v2.sql
16. sql/promotional-legal-change-guard-v1.sql

Entre 5 e 6, foi aplicada no isolado a migração TESTE promotional_pos_isolated_parity, composta por tests/fixtures/promotional-pos-isolated-parity.sql e os SQL existentes register-ready-stock-v1, commit-ready-sale-v1 e ready-stock-write-guards-v1. Não aplicar essa paridade à principal: são dependências preexistentes ali. Os corpos de commit_ready_sale, ready_balance e complete_production foram comparados por MD5 com a principal, sem ler dados reais. O isolado conserva tabelas de negócio simplificadas; não é uma réplica integral de produção.

A revisão automática bloqueou inicialmente a migração de reservas por integrar encomendas. O proprietário autorizou expressamente a operação apenas no isolado; foi então instalada. Essa autorização não inclui migração principal, merge ou publicação.

## Ficheiros

- promotions/core.cjs e core.js: regras e PDF; campaigns.js e campaigns.css: gestão; order-integration.js: integração das encomendas.
- index.html, direct-sale-pos.js: criação, reconciliação, detalhe, POS e reembolso; sw.js e version.json: versão/cache.
- package.json e package-lock.json: comandos e dependências de teste PGlite 0.3.14 / jsdom 26.1.0.
- Os 16 SQL acima; fixture de paridade apenas para testes.
- tests/promotional-*.test.cjs: regras, UI, formulário, reconciliação e POS; promotional-redemptions-local.cjs, promotional-pos-local.cjs, promotional-production-local.cjs: PostgreSQL descartável.
- tests/promotional-{campaigns,redemptions,order-create,pos,benefits,legal-random}-cloud.sql: testes Cloud revertidos.
- Fixtures HTML de campanhas e POS, sem conta real.
- docs/PROMOCOES_ENQUADRAMENTO_LEGAL_20261129.md e este relatório.
- Lista exata da última implementação: git show --stat cf46671f3f63d2f68e949ce8248b283af834b2a4 (37 ficheiros).

## Testes executados e resultados

- 63 testes Node passaram, zero falhas: node --test tests/promotional-*.test.cjs tests/direct-sale-pos.test.cjs tests/order-sync-inflight-19170.test.cjs tests/ready-stock.test.cjs tests/direct-order-options-19158.test.cjs tests/order-price-edit-19168.test.cjs.
- npm run test:promotions:sql passou: descontos/vales, ofertas, reserva/consumo/libertação, idempotência, rejeição de reutilização, proteção financeira, orçamento, anonimato, portes, preparação, retorno, expiração permanente, acumulação/restauro, sorteio 70/30, revisão legal invalidada por edição, cancelamento após produção e reimpressão.
- npm run test:promotions:pos passou: total líquido, pagamento/Caixa, stock pronto e ofertas, insuficiência com rollback, replay, reembolso/reposição sem reativação, quote desatualizada, confirmação de oferta personalizada, desconto de 100% e reembolso zero. Mapa de fundos distribuiu exatamente 20€ e apurou 8€ de margem estimada no caso sintético, sem custo de oferta duplicado.
- npm run test:promotions:production passou: criação/reserva atómicas, replay, falha sem encomenda residual; produto comprado e oferta consumiram 300 g uma só vez; plano incoerente/stock insuficiente revertidos; variantes preservadas; pagamento/entrega consumiram uma vez.
- Seis scripts Cloud passaram com fixtures sintéticas e ROLLBACK. Última repetição após endurecimento: lotes 50/100/500, unicidade, quotas, capacidade, RLS, escrita direta, reservas, encomenda atómica, POS/pagamento/Caixa/oferta/reembolso, portes/preparação/retorno/expiração e revisão legal/sorteio. O script de geração termina sem exceções; o conector mostra apenas o último SELECT, não uma tabela de todos os asserts.
- Concorrência real Cloud previamente executada: duas sessões tentaram reservar o mesmo código em encomendas diferentes; uma conseguiu e outra recebeu CODE_UNAVAILABLE; exatamente um evento de reserva. Fixtures removidas após ensaio. Não equivale a teste físico em dois dispositivos.
- Advisors de segurança após última migração: sem ocorrências relativas ao módulo promocional. Consultas explícitas anteriores confirmaram zero tabelas promocionais sem RLS e zero RPC promocionais executáveis anonimamente. Avisos de outros módulos não foram alterados.
- PDF: pdfinfo identificou A4 595,276×841,890 pt e duas páginas para 100 etiquetas; geometria, paginação de 50/100/500 e largura Helvetica verificadas nos testes. Não houve impressão física.
- Versões PWA consistentes em 1.9.205; scripts inline analisados sintaticamente e git diff --check sem erros.
- Navegador: app completa até autenticação; campanhas e POS em fixtures sem rede. POS mostrou 10% e total líquido 9€. Larguras 390/820/1280 px sem overflow de página. Não se entrou em conta real nem se confirmou venda real.
- O servidor local de preview injeta live reload dentro de strings </body> de PDFs existentes. Só a cópia não versionada .preview/index.html foi adaptada, sem alterar o HTML de produção por esse motivo.

## Limites, pendências e autorizações

- Falta ensaio autenticado completo da aplicação no isolado, com as suas políticas/base de negócio integral, e sincronização observada num segundo cliente real. Há testes de RPC sob role authenticated e testes de UI/reconciliação; não afirmar equivalência total.
- Faltam validação na impressora física, atualização da PWA instalada e testes nos Honor Pad 9 / Magic 8 Pro. A responsividade foi verificada por larguras de ecrã.
- Não foi feita regressão manual de todas as áreas do Backoffice; passaram os conjuntos automatizados indicados.
- A revisão legal externa do regulamento concreto continua a cargo do proprietário/entidade competente; a declaração no software não prova autorização. Referências dos ensaios são fictícias e não persistiram.
- Custos e margem são estimativas técnicas congeladas. Faturação associada não demonstra lucro incremental. Retorno considera clientes identificáveis; não presume identidade de vendas anónimas.
- Stock pronto segue a arquitetura existente por produto; variantes são registadas estruturalmente, sem inventar um inventário separado por variante.
- Sem erros conhecidos nos testes listados. Não afirmar operacionalidade em produção antes da instalação autorizada e validação controlada.
- Desenvolvimento reversível e testes isolados autorizados. Migrações na principal, integração definitiva e publicação exigem nova autorização específica do proprietário.

## Próxima operação concreta

Confirmar HEAD remoto e atualização do PR. O preview Vercel do commit cf46671 foi confirmado READY. Concluir a validação autenticada no isolado quando o acesso de teste estiver disponível, sem copiar dados reais. Depois apresentar ao proprietário o resultado e os limites para decisão sobre a instalação das 16 migrações na principal, integração do PR e publicação controlada 1.9.205. Nunca aplicar a migração de paridade de teste na principal.

## Prompt completo para retomar

Retoma o Backoffice existente VBento9/ArtEssencia-, branch feature/promo-campaigns-20261129, PR #287. Lê este relatório e confirma HEAD remoto/local antes de editar. Último commit funcional cf46671f3f63d2f68e949ce8248b283af834b2a4; pode haver commits documentais posteriores. Versão candidata 1.9.205, sem publicação em produção. As 16 migrações promocionais estão instaladas apenas em thqhyetvxledlgjdtmzp; a principal ihtsonqnnlrxvorfrarl não recebeu alterações. A migração adicional de paridade é só de teste e nunca deve ser aplicada à principal. Estão implementados campanhas, PDF físico, códigos Cloud, quotas/sorteio com bloqueio legal, histórico, origem, reservas, encomenda atómica, POS, ofertas/produção/stock, portes, preparação personalizada, cancelamentos/reembolso, acumulação e relatório financeiro. Passaram 63 testes Node, três scripts PostgreSQL locais, seis scripts Cloud com rollback e um ensaio concorrente de reserva. Confirma preview Vercel e pendências de ensaio autenticado integral, aparelhos Honor/PWA instalada e impressora física; não os declares realizados. Não reconstruas a aplicação, não uses dados reais em testes, não alteres Intelligence, mantém loja fechada, não contrates serviços. O proprietário autorizou apenas o ambiente isolado. Não migres a principal, não integres main nem publiques sem autorização específica. Guarda todas as alterações no GitHub e mantém este relatório atualizado.

## Retoma — 29/11/2026, após 16:45 UTC

HEAD confirmado 2e89268a1afe0e0e7f2b17c207eb45e2d10487eb; main ad4f543a0b50ff2c044df953b4c4af726ef77dfb; PR #287 aberto, rascunho, mergeable. Preview do HEAD documental READY (dpl_341woBosPmPdwKGPo4DMPX3XjVam). Confirmadas 16 migrações promocionais mais uma paridade de teste no isolado, seis tabelas promocionais com RLS e onze RPC públicas sem EXECUTE para anon. Advisors sem ocorrência promocional.

Comparação exclusivamente de metadados: no isolado, orders, products e state têm RLS mas não têm grants SELECT/INSERT/UPDATE para authenticated nem políticas próprias; na principal têm grants e políticas de proprietário. A tabela clients não existe no isolado. Não se alterou a principal. Ensaio adicional SQL no isolado com dois utilizadores fictícios e políticas temporárias de SELECT/UPDATE restritas aos seus UUIDs, numa transação com rollback: PASS criação/reserva atómica de duas encomendas, desconto de 20 para 18, leitura pelo proprietário, rejeição de leitura/escrita/RPC por outro utilizador, rejeição de alteração financeira indevida, pagamento consome uma vez, cancelamento liberta uma vez e repõe total 20. Isto não é um ensaio de sessão Auth real nem de sincronização entre navegadores. Não foram reaplicadas migrações. Container sem resolução DNS para GitHub; sem acesso a sessão de navegador remoto nesta conversa. Próxima operação: preparar paridade isolada de negócio limitada a contas de ensaio e sessão Auth sintética num preview explicitamente ligado ao isolado; testar dois clientes independentes, sem dados reais. Continuam pendentes aparelhos físicos, PWA e impressora. Não publicar nem fazer merge.

## Retoma adicional — paridade relacional

O ensaio tests/promotional-relational-parity-cloud.sql foi corrigido (variável v_code não ambígua), executado no isolado e aprovado; commit 2c2071261d2a1c6a342c2538224c9c5404c675d6. Criou temporariamente clients/sales, completou colunas products/quotes e aplicou políticas de proprietário restritas a dois UUIDs fictícios. PASS: seis leituras próprias, seis bloqueios de leitura/escrita cruzada, revisão Cloud e consumo após pagamento observáveis sob role authenticated. Tudo numa transação com rollback. Não é login Auth real, teste HTTP, sincronização entre navegadores nem instalação permanente de paridade. Próxima etapa continua a ser configurar uma sessão de teste real no preview isolado, validar as dependências de arranque e observar dois clientes. Nunca aplicar a fixture à principal.

## Retoma — paridade autenticada persistente

Instalada exclusivamente no projeto isolado thqhyetvxledlgjdtmzp a migração de teste promotional_auth_isolated_parity (20261129171849), a partir de tests/fixtures/promotional-auth-isolated-parity.sql. Nunca aplicar à principal. Fixtures e teste em commits 62679c2 e f217bd7. Seis tabelas relacionais com RLS, sem leitura anon, política de proprietário exige app_metadata.artessencia_promo_test=true. Teste tests/promotional-auth-parity-cloud.sql repetido após instalação: PASS leitura própria, bloqueio cruzado, revisão Cloud, consumo após pagamento e recusa de conta sem marca. Dados sintéticos revertidos. Advisors sem ocorrências promocionais. Nenhuma publicação ou alteração da principal. Próximo passo: provisionar conta sintética marcada através de Auth e testar preview em dois navegadores. Não confundir simulação SQL autenticada com sessão Auth real. Verificar configuração de preview e dependências de arranque; continuam pendentes impressora/PWA/aparelhos físicos.

## Retoma — build promocional e paridade de arranque

Vercel: criadas duas variáveis PROMO_ISOLATED_SUPABASE_URL e PROMO_ISOLATED_SUPABASE_PUBLISHABLE_KEY exclusivamente para preview da branch promocional. Commit de24c58 corrigiu build para aceitar exclusivamente essa branch com URL isolada e chave pública, e copiar assets promotions; gate Intelligence preservado. Commit 28de3e1 acrescentou seis testes de build. Preview desse commit confirmado READY (dpl_CQsib4FrKh3PMpZ9fboZ7Mwhgeaf, https://art-essencia-6uvqun5jb-vascobento9-4541.vercel.app). READY não comprova autenticação nem acesso HTTP aos assets. Não usar conta real de produção.

Instalada exclusivamente no isolado a migração de teste promotional_startup_isolated_parity (20261129181828), fixture commit 80fb810, teste commit 8f4344e. Acrescenta consulta de encomendas online, contador manual por proprietário protegido por RLS e marca app_metadata, e cinco tabelas na publicação supabase_realtime. Ensaio antes e após instalação PASS: RPCs de arranque, contadores por proprietário, recusa de conta sem marca, publicação Realtime e recusa de anon. Zero utilizadores/contadores residuais, zero contas marcadas persistentes. Advisors sem ocorrências relativas aos novos componentes. Não aplicar esta fixture à principal. Ainda não houve sessão Auth real nem observação de eventos Realtime em dois clientes. Próximo passo: provisionar conta sintética pela API Auth Admin ou Dashboard do isolado, marcar app_metadata e validar preview em navegador. Sem merge, publicação ou alterações à principal e ao Intelligence.

## Preparação de decisão de publicação — sem repetir ensaios aprovados

O proprietário pediu reaproveitar contas de teste e não repetir testes que já passaram. Inspeção do isolado: duas contas confirmadas preexistentes, nenhuma marcada para ensaio promocional e nenhuma identificável com segurança como conta de teste independente; uma tem encomenda e estado associados. Não se modificaram contas nem permissões, não se criou novo utilizador. Não se repetiram testes. PR #287 aberto, rascunho e mergeable; main ad4f543a0b50ff2c044df953b4c4af726ef77dfb. Confirmados os 16 ficheiros SQL promocionais do relatório e a presença na principal das cinco dependências públicas não promocionais diretamente referenciadas (commit_ready_sale_v1, ready_balance_v1, orders, products, state), por consulta de metadados; nenhuma migração com nome promotional na principal. Esta é uma pré-verificação de dependências, não uma aplicação de migrações nem prova de compatibilidade integral. Proposta: conservar evidência dos ensaios aprovados, realizar apenas verificações pendentes quando possível. Se o proprietário optar por publicação controlada com os limites conhecidos, exigir autorização expressa para as 16 migrações, merge e deploy 1.9.205, sem paridades de teste; confirmar recuperação e estado de produção antes de executar. Não declarar login real, sincronização entre dispositivos, atualização PWA ou impressão física como aprovados. Nenhuma alteração à principal, loja ou Intelligence.

## Publicação autorizada — 29/11/2026

O proprietário autorizou expressamente instalação das 16 migrações, integração e publicação. As 16 migrações promocionais foram instaladas na principal ihtsonqnnlrxvorfrarl (versões 20261129183009 a 20261129183048); nenhuma das três paridades exclusivas de teste foi aplicada. Confirmadas seis tabelas RLS, 11 RPC novas sem EXECUTE anon, trigger de encomendas ativo, zero políticas de paridade. RPC store_validate_promo_code_v1 preexistente da loja não alterada. PR #287 integrado em main no commit 9f29958d91b9527f9dd09b65936d999c655aad72. Primeira compilação de produção falhou no gate de autenticação Intelligence; etapa manual residual contradizia worker false e paid release disabled. Corrigida apenas a variável INTELLIGENCE_ACTIVATION_STAGE para vazio na produção, mantendo o executor e faturação desativados e a verificação de autenticação existente. Novo deployment dpl_7henfZQBmbRPKbka9Uu2m5pvs3iz confirmado READY, com alias art-essencia.vercel.app. Versão 1.9.205 publicada. Recuperação anterior dpl_A4zz9C3N14LKntHeDVNxbL4dgDw9. Não foram criadas contas nem repetidos ensaios funcionais. Pendentes confirmação da atualização das PWA físicas, sessão autenticada integral, sincronização observada em dois aparelhos e calibração de impressão. Registo documental na branch histórica para evitar novo deploy de produção.
