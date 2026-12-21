# Ofertas e ocasiões · Preparação da base de dados

Os dois ficheiros em `supabase/sql` são propostas de revisão manual, fora das migrações automáticas. A integração do código não instala as funções. As pré-visualizações com dados fictícios usam a ligação própria do ensaio.

## O que muda

- A consulta privada `artessencia_offers_editor_v1()` fornece fichas, causas de exclusão e a revisão da seleção ao titular autenticado. A função `artessencia_save_offers_v1(p_revision, p_groups, p_plaster, p_navigation)` verifica a revisão, preserva os itens inativos e grava só os cartões alterados. Ambas exigem a identidade do titular e respeitam as políticas de acesso por linha.
- O filtro de `store_public_content_v3()` passa a devolver apenas a designação, a referência e a indicação de atividade de cada sugestão elegível. O corpo da função existente é ajustado apenas se corresponder à versão de referência. Os restantes campos da página, o identificador da função e os seus privilégios são conservados.
- A prioridade de uma edição exclusiva decorre da configuração da edição. As janelas de atividade distinguem uma edição futura, em curso ou já terminada. Uma etiqueta sazonal isolada nunca define uma data. A disponibilidade e visibilidade continuam a depender das fichas e do Catálogo.
- A possibilidade de classificar gesso é calculada em cada leitura do editor. Exige a categoria ativa com identificador `gesso`, a assinatura e a definição conhecidas de `artessencia_save_catalog_classifications_v1` e permissão para a executar. Sem essa capacidade o painel nativo oculta o controlo. Um pedido que inclua uma alteração a gesso é recusado por inteiro antes de escrever. A gravação das oito ocasiões é independente desta capacidade.
- A instalação não cria categorias, funções de classificação ou atribuições de produtos. Também não substitui os filtros comerciais atuais.

## Compatibilidade verificada em 21 de dezembro de 2026

A consulta técnica em leitura confirmou uma diferença na função de Catálogo face ao primeiro ensaio. A versão de referência atual exclui entradas associadas a fichas de Backoffice inexistentes. O instalador exige essa definição e não a substitui. A função de conteúdo e os restantes contratos obrigatórios foram conferidos separadamente.

Para validar o arranque sem configuração anterior foram ensaiadas a ausência de sugestões, a ausência da estrutura de categorias e a indisponibilidade da função de classificação. A pré-visualização isolada continua a permitir o ensaio de gesso com uma configuração fictícia completa. A sua existência não significa que a atribuição esteja disponível no destino.

Uma gravação posterior do mesmo conteúdo por outra sessão pode ser indistinguível após perda de resposta. A releitura confirma o estado guardado, sem atribuir autoria.

## Antes de qualquer aplicação futura

1. Confirmar a versão das aplicações, a cópia de segurança recuperável e as definições e privilégios atuais das funções. Verificar a conta titular, as políticas de acesso a produtos e definições e os direitos de leitura de edições e produtos do Catálogo. Validar também a visibilidade das linhas sob os papéis de leitura e edição. Os privilégios de tabela isolados não provam essa visibilidade.
2. Rever a forma das entradas já guardadas em `homepage.catalogGiftIdeasV1`, eventuais duplicados, os oito nomes das ocasiões e a presença de gesso na taxonomia. Manter as condições comerciais e as definições dos produtos. Uma configuração divergente precisa de análise própria.
3. Ensaiar a versão preparada de `catalog_offers_v1.sql` numa cópia descartável. O ficheiro contém uma transação e bloqueia se detetar funções homónimas, assinaturas ou corpos incompatíveis, falta de proteção de revisões ou de direitos necessários. Uma diferença de formatação no corpo SQL também pode causar o bloqueio. Rever a nova definição e repetir o ensaio antes de atualizar a referência.
4. Confirmar anonimato da leitura pública, recusa de edição a terceiros, edição de várias ocasiões, leituras concorrentes, gesso oculto e preservação dos restantes campos antes de considerar qualquer aplicação. A instalação e a publicação dependem de autorização própria.

## Reversão

Suspender as gravações desta funcionalidade e confirmar a compatibilidade das aplicações anteriores. O ficheiro `catalog_offers_v1_rollback.sql` remove os dois RPC novos e recupera o corpo anterior da função de conteúdo. Não apaga seleções nem repõe alterações de negócio posteriores. Recusa a reversão se as definições já mudaram ou se a leitura anterior voltaria a mostrar itens ou metadados filtrados. Neste caso, conservar a proteção pública e preparar uma reversão compatível. Não apagar as seleções para forçar a reversão.

## Evidência e limites

O comando `node --test tests/catalog-offers-migration.test.cjs` verifica os contratos estáticos, incluindo os corpos das duas funções privadas esperados na reversão. O ensaio adicional em PostgreSQL local com PGlite e dados fictícios validou a instalação, as recusas por divergência, a reversão protegida, a reinstalação e as gravações. Foi possível repetir os doze cenários de regressão na base local. As permissões e as condições de acesso por linha foram consultadas em leitura. Os testes de escrita usaram exclusivamente políticas e sessões fictícias em memória. Falta a confirmação funcional no destino após autorização, incluindo duas sessões físicas simultâneas.

Os ensaios adicionais cobriram a primeira gravação das oito ocasiões, a releitura anónima na ordem pedida, a recusa integral de pedidos mistos, a reversão com preservação das seleções e a reinstalação. Sem a função de classificação, também foram testadas uma categoria ativa e a ausência da linha de definições. Com a função presente, a falta de privilégios, a categoria inativa e uma definição divergente impediram a classificação.

## Comportamento das compilações

O ramo de integração fornece um ensaio autónomo e restrito a dados fictícios. A página só permite a sessão de ensaio com a configuração isolada. A ligação «Ver guardado» exige uma pré-visualização do Catálogo especificada em `AE_OFFERS_PREVIEW_URL` no próprio ramo. Sem a configuração da base de ensaio, a página só conserva alterações em memória.

O editor nativo fica desativado por omissão. O construtor só o compõe em `main` com `VERCEL_ENV=production` e `AE_CATALOG_OFFERS_V1=1`. Não ativar antes da aprovação, da validação dos contratos e da confirmação de que o Catálogo está compatível. Para desativar numa publicação autorizada, retirar a opção e recompilar. Desativar a interface não reverte a base de dados.

Para verificar os contratos e o editor sem rede, executar `node --test tests/catalog-offers-migration.test.cjs tests/catalog-offers-native.test.cjs` e `node tests/ofertas-ensaio.cjs`. Com Playwright e Chromium disponíveis, acrescentar `--browser` ao último comando para percorrer a página de ensaio com sessões simuladas.
