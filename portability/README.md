# ArtEssencia — portabilidade (fase 1)

Estado: experimental. Não é um instalador de produção.

## Inventário reproduzível
Com Node.js 22 e cópias locais dos dois repositórios:
```sh
node --test tests/portability-preflight.test.cjs
node portability/preflight.cjs /caminho/backoffice /caminho/catalogo > inventario-portabilidade.json
```
O inventário não inicia as aplicações, não contacta serviços externos e não lê ficheiros ocultos de ambiente. Não é uma auditoria completa de segredos.

## Contrato de arquitetura
- Manter origens públicas e privadas distintas e os endereços atuais; não fundir service workers de âmbito raiz.
- Uma fonte de verdade operacional, com projeção pública restrita e coerente. Nunca expor custos, receitas, clientes ou documentos internos no catálogo.
- Configuração explícita do ambiente, sem fallback para produção. Produção e ensaio com credenciais e armazenamento separados.
- Construir imagens/artefactos versionados e imutáveis; configuração e segredos fora do Git.
- Preservar autenticação, políticas RLS, RPCs, funções, storage, scheduler, emails, push e recuperação local.
- Não reintroduzir Intelligence, Google Maps ou a antiga Loja Online.
- GitHub serve para desenvolvimento e histórico, não para o funcionamento diário.
- Preservar dados locais antes de qualquer mudança de origem ou de service worker.

## Bloqueios antes de alojamento alternativo
1. Auditar os oito handlers API e adaptar contratos HTTP, autenticação e variáveis de ambiente.
2. Simulador de estimativas por localidade retirado por decisão do proprietário; endpoint legado responde 410 sem contactar a antiga loja. Validar regressões das entregas e não confundir com portes operacionais. Um futuro simulador terá contrato independente.
3. Substituir referências rígidas ao projeto Supabase por configuração validada e fail-closed.
4. Inventariar esquema, migrações, funções, triggers, permissões, storage, utilizadores e tarefas agendadas. Não presumir que o ensaio contém tudo.
5. Validar restauração de base de dados e objetos em ambiente isolado.
6. Ensaiar instalação portátil e atualizações com dados fictícios; medir RAM, CPU, disco e tráfego.
7. Definir orçamento, manutenção, backups externos, recuperação e rollback antes de contratar.
8. Coordenar com PR #329; não duplicar a implementação de sincronização.
9. Só migrar com autorização expressa e validação integral. Não alterar Natal 2026.

## Critério de saída da fase
Inventário completo dos dois checkouts, testes executados e matriz de dependências classificada. Não implica autorização para publicação, integração ou contratação.
