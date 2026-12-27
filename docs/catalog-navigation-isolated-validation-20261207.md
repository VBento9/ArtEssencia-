# Hierarquia comercial — validação isolada 2026-12-07

Projeto isolado: `thqhyetvxledlgjdtmzp`. Sem integração ou publicação.

## Projeção pública
Commit `5a199b9e31cd5a432ed6fc302143269db652a591`: migração isolada aplicada; comparação integral do feed antes/depois excluindo apenas `catalog_navigation` aprovada. Quatro cenários SQL sintéticos: classificação explícita com sanitização dos campos, PVP 12,50 preservado, artigo explicitamente não classificado, fallback legado e exclusão de artigo não publicado. Transação revertida, zero artigos NAV-TEST restantes. Primeiro ensaio corrigido por número de argumentos no INSERT.

## Administração da estrutura
Ensaio transacional com role authenticated e claims sintéticos exclusivamente na base isolada, utilizando a autorização de ensaio existente `app_metadata.artessencia_promo_test=true`. PASS: estado inicial vazio, criação, retorno da gravação, leitura administrativa e pública, renomeação, rejeição de versão desatualizada (40001), preservação de estado após conflito, rejeição de eliminação de identificador (22023), desativação, rejeição de utilizador sem app_metadata mesmo com user_metadata equivalente, rejeição de leitura administrativa sem autorização, leitura anónima e rejeição de escrita anónima. Rollback confirmado: zero configurações restantes. Não houve autenticação real de browser, teste simultâneo em duas ligações, persistência após commit, nem ensaio PWA.

## Portas pendentes
- Testar estrutura guardada com commit e limpeza controlada em ambiente exclusivamente isolado, por duas sessões autenticadas legítimas; não utilizar o predicado de ensaio em produção.
- Validar classificação de produto guardada pelo Backoffice e fluxo Cloud completo, interface do Catálogo, filtros Todos, pesquisa, categorias vazias, edições, preços e personalizações.
- Verificar CI, versões/cache PWA, preview isolada e revisão do SQL contra a baseline de produção antes de pedir autorização expressa. Não aplicar a migração isolada cegamente à produção.
