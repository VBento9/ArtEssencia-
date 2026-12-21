# Ofertas e ocasiões · Preparação da base de dados

Os dois ficheiros em `supabase/sql` são propostas de revisão manual, fora das migrações automáticas. A integração do código não instala as funções. As pré-visualizações com dados fictícios usam a ligação própria do ensaio.

## O que muda

- A consulta privada `artessencia_offers_editor_v1()` fornece fichas, causas de exclusão e a revisão da seleção ao titular autenticado. A função `artessencia_save_offers_v1(p_revision, p_groups, p_plaster, p_navigation)` verifica a revisão, preserva os itens inativos e grava só os cartões alterados. Ambas exigem a identidade do titular e respeitam as políticas de acesso por linha.
- O filtro de `store_public_content_v3()` passa a devolver apenas a designação, a referência e a indicação de atividade de cada sugestão elegível. O corpo da função existente é ajustado apenas se corresponder à versão de referência. Os restantes campos da página, o identificador da função e os seus privilégios são conservados.
- A prioridade de uma edição exclusiva decorre da configuração da edição. As janelas de atividade distinguem uma edição futura, em curso ou já terminada. Uma etiqueta sazonal isolada nunca define uma data. A disponibilidade e visibilidade continuam a depender das fichas e do Catálogo.
- A classificação de gesso está suspensa mesmo quando a categoria já está ativa e a função de classificação existe. O editor recebe `canClassifyPlaster=false`. A assinatura da gravação mantém-se, exige `p_plaster=[]` e recusa pedidos mistos antes de escrever. A operação não requer permissão para atualizar fichas.
- O filtro comum exclui gesso das sugestões públicas e impede novas associações. Em cada leitura verifica o nome, os materiais e o recipiente, a categoria, a subcategoria, o grupo e o subgrupo da ficha, bem como o nome, o identificador de ligação e a descrição pública. Distingue resina e pó de cerâmica. Uma menção explícita a gesso, gessos, gypsum, plaster ou estuque bloqueia a sugestão por precaução.
- A revisão privada mantém as associações antigas. Ao substituir uma lista, o editor conserva as referências ocultas que já pertenciam a essa ocasião. O servidor só admite essas referências anteriores na mesma lista. A alteração da ordem ou a gravação de outra ocasião não as expõe.
- O filtro SQL incide sobre `homepage.catalogGiftIdeasV1`. A consulta geral de produtos, a navegação e os dados de edições mantêm o contrato anterior. A ocultação nessas vistas da aplicação depende do código correspondente do Catálogo Digital. Não usar a ocultação na interface como controlo de acesso à ficha de um produto.
- O material pode vir de `publicCharacteristics` ou de `personalization.public_info.characteristics`. O filtro verifica também o nome da categoria em `store_categories`. Uma categoria associada inativa ou que o titular não consiga ler impede a inclusão da ficha. A instalação exige leitura e proteção por linha nessa tabela, sem alterar permissões.
- A instalação não cria categorias, funções de classificação ou atribuições de produtos. Também não substitui os filtros comerciais atuais.

## Compatibilidade verificada em 21 de dezembro de 2026

A consulta técnica em leitura confirmou uma diferença na função de Catálogo face ao primeiro ensaio. A versão de referência atual exclui entradas associadas a fichas de Backoffice inexistentes. O instalador exige essa definição e não a substitui. A função de conteúdo e os restantes contratos obrigatórios foram conferidos separadamente.

Para validar o arranque sem configuração anterior foram ensaiadas a ausência de sugestões, a ausência da estrutura de categorias e a indisponibilidade da função de classificação. Os mesmos bloqueios de gesso aplicam-se com a configuração fictícia completa.

Uma gravação posterior do mesmo conteúdo por outra sessão pode ser indistinguível após perda de resposta. A releitura confirma o estado guardado, sem atribuir autoria.

## Seleção inicial

A seleção comercial aprovada em 21 de dezembro de 2026 reúne 27 sugestões de 18 artigos. As três primeiras ocasiões têm quatro sugestões e cada uma das cinco listas de lembrancinhas tem três. O ficheiro de referências fica em privado. O repositório contém apenas a soma de verificação da data do Catálogo e dos oito pares de designação e lista, na ordem do editor. Não colocar a seleção real nos ambientes de ensaio.

Na futura ativação autorizada, importar o JSON com o estado «seleção aprovada». O editor confere os códigos e a ordem em cada ocasião e verifica a revisão da conta antes de preparar o rascunho. Uma cópia editável com o estado «proposta privada» não recebe o sinal de aprovação. O sinal confirma a correspondência editorial e não atribui permissões. Uma alteração posterior do rascunho exige nova revisão comercial.

Preparar o rascunho não grava a seleção. A gravação é uma ação distinta do titular. Confirmar no Catálogo as oito listas visíveis, os preços, a ausência de gesso e as duas ocasiões de aniversário separadas. A aplicação volta a verificar a disponibilidade das sugestões sempre que lê os dados. A instalação de SQL, por si só, não introduz artigos.

## Antes de qualquer aplicação futura

1. Confirmar a versão das aplicações, a cópia de segurança recuperável e as definições e privilégios atuais das funções. Usar a instalação e a reversão da mesma revisão do PR e verificar as duas somas SHA-256. Verificar a conta titular, as políticas de acesso a produtos e definições e os direitos de leitura de edições e produtos do Catálogo. Validar também a visibilidade das linhas sob os papéis de leitura e edição. Os privilégios de tabela isolados não provam essa visibilidade.
2. Rever a forma das entradas já guardadas em `homepage.catalogGiftIdeasV1`, eventuais duplicados, os oito nomes das ocasiões e a presença de gesso na taxonomia. Manter as condições comerciais e as definições dos produtos. Uma configuração divergente precisa de análise própria.
3. Ensaiar a versão preparada de `catalog_offers_v1.sql` numa cópia descartável. O ficheiro contém uma transação e bloqueia se detetar funções homónimas, assinaturas ou corpos incompatíveis, falta de proteção de revisões ou de direitos necessários. Uma diferença de formatação no corpo SQL também pode causar o bloqueio. Rever a nova definição e repetir o ensaio antes de atualizar a referência.
4. Confirmar anonimato da leitura pública, recusa de edição a terceiros, edição de várias ocasiões, leituras concorrentes, gesso oculto e preservação dos restantes campos antes de considerar qualquer aplicação. A instalação e a publicação dependem de autorização própria.

## Reversão

Suspender as gravações desta funcionalidade e confirmar a compatibilidade das aplicações anteriores. O ficheiro `catalog_offers_v1_rollback.sql` remove os dois RPC novos e recupera o corpo anterior da função de conteúdo. Não apaga seleções nem repõe alterações de negócio posteriores. Recusa a reversão se as definições já mudaram ou se a leitura anterior voltaria a mostrar itens ou metadados filtrados. Neste caso, conservar a proteção pública e preparar uma reversão compatível. Não apagar as seleções para forçar a reversão.

## Evidência e limites

O comando `node --test tests/catalog-offers-migration.test.cjs` verifica os contratos estáticos, incluindo os corpos das duas funções privadas esperados na reversão. O ensaio adicional em PostgreSQL local com PGlite e dados fictícios validou a instalação, as recusas por divergência, a reversão protegida, a reinstalação e as gravações. Os testes de escrita usaram exclusivamente políticas e sessões fictícias em memória. Falta a confirmação funcional no destino após autorização, incluindo duas sessões físicas simultâneas.

Os ensaios adicionais cobriram as oito ocasiões com 27 posições visíveis, duas associações antigas a gesso preservadas na revisão privada, a releitura anónima na ordem pedida, a recusa integral de pedidos mistos e a proteção contra conflitos. Foram verificadas doze variantes de menção a gesso. A reversão foi recusada quando uma mudança posterior de material faria reaparecer um artigo oculto. Também foram testadas a ausência da linha de definições, a falta de taxonomia e a indisponibilidade do classificador.

## Comportamento das compilações

O ramo de integração fornece um ensaio autónomo e restrito a dados fictícios. A página só permite a sessão de ensaio com a configuração isolada. A ligação «Ver guardado» exige uma pré-visualização do Catálogo especificada em `AE_OFFERS_PREVIEW_URL` no próprio ramo. Sem a configuração da base de ensaio, a página só conserva alterações em memória.

O editor nativo fica desativado por omissão. O construtor só o compõe em `main` com `VERCEL_ENV=production` e `AE_CATALOG_OFFERS_V1=1`. Não ativar antes da aprovação, da validação dos contratos e da confirmação de que o Catálogo está compatível. Para desativar numa publicação autorizada, retirar a opção e recompilar. Desativar a interface não reverte a base de dados.

Para verificar os contratos e o editor sem rede, executar `node --test tests/catalog-offers-migration.test.cjs tests/catalog-offers-native.test.cjs` e `node tests/ofertas-ensaio.cjs`. Com Playwright e Chromium disponíveis, acrescentar `--browser` ao último comando para percorrer a página de ensaio com sessões simuladas.
