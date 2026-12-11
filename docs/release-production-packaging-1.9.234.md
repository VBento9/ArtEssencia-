# ArtEssencia 1.9.236 — procedimento de publicação e recuperação
Estado: candidato PR #335, não autorizado para produção. Não executar os passos de produção sem autorização expressa. Os ensaios manuais e a sincronização bidirecional foram concluídos com AS-ENS335 no projeto isolado; não repetir em dados reais.
 
## Pré-condições
- Confirmar HEAD, main, versão publicada, workflows do HEAD e ausência de conflitos. Congelar novas alterações durante a janela.
- Consultar exclusivamente metadados do projeto oficial autorizado: colunas e tipos usados pelas funções, RLS e políticas por proprietário, privilégios, assinatura e hash da dependência artessencia_fragrance_ready_ledger_v1, RPCs existentes e eventuais diferenças em relação ao isolado. Se divergir, parar; não alterar dependências existentes.
- Confirmar cópia recuperável recente, registar identificador/data e deployment anterior, confirmar ausência de operações pendentes e sessões antigas em utilização. Não exportar dados de clientes para ensaio.
- Ativar somente com autorização: variável Vercel ARTESSENCIA_PACKAGING_RELEASE_1934=1, exclusivamente ambiente Production, build main. Não criar variável em Preview. Código fonte mantém false. Confirmar que main usa o script de build.
 
## Ordem de publicação
1. Após autorização e pré-condições aprovadas, aplicar sql/release-production-packaging-1.9.234.sql pelo mecanismo de migração Supabase; o ficheiro inclui limites de transação para execução direta, retirar apenas esses limites se o executor gerir a transação. As duas funções mutadoras ficam sem EXECUTE para authenticated/anon/public. Confirmar o estado e manter RPC antigo intacto.
2. Integrar PR autorizado e publicar 1.9.236 com a variável ausente; verificar artefacto/cache, fluxo normal, leitura de histórico e funções existentes, sem criar transações fictícias na produção.
3. Numa janela controlada, conceder EXECUTE ao papel authenticated nas duas funções novas, verificar ausência de permissões para anon/public e security invoker. Configurar a variável Production e publicar o build main. Não deixar a aplicação ativa antes das permissões estarem confirmadas.
4. Verificar HTML publicado, versão, cache, projeto esperado, ligação e leitura das encomendas. Não concluir encomendas reais para testes. Validar a primeira utilização comercial legítima apenas quando o operador decidir concluir a produção real.
 
## Recuperação
- Antes de qualquer publicação: retirar a variável, manter PR separado, não executar a migração.
- Após instalação dormente: não remover funções nem restaurar dados; manter as permissões bloqueadas. A aplicação antiga continua a utilizar as funções anteriores.
- Após ativação: suspender temporariamente novas conclusões, desativar a variável e reconstruir a mesma 1.9.236 (preservando leituras financeiras e auditoria). Confirmar que clientes receberam o novo cache; bloquear novas chamadas às duas funções mutadoras através de REVOKE após resolver operações pendentes. Se houver risco imediato de corrupção, revogar de imediato e reconciliar pedidos pendentes antes de reativar. Nunca reenviar manualmente uma conclusão cujo resultado seja desconhecido.
- Não voltar automaticamente à 1.9.235 quando já houver sessões com embalagens alternativas: a versão anterior pode não interpretar os respetivos custos. Preservar productionRuns, stockMoves, settings.productionPackagingReversalsV1, revisões e histórico das encomendas. Não fazer DROP de funções nem restauração global da base sem análise e autorização.
- A reversão de uma sessão é uma correção de registo, nunca uma devolução física de materiais consumidos. Só usar após confirmação física e validação de stock, encomendas e movimentos posteriores. Se os materiais tiverem sido consumidos, tratar por correção contabilística/operacional apropriada, não por reposição fictícia.
- Se a funcionalidade estiver bloqueada, manter as operações normais que não dependam dela; encaminhar rupturas de embalagens para decisão manual, sem alterar fichas técnicas ou PVP.
 
## SQL de ativação (apenas autorizado; transação)
```sql
begin;
grant execute on function public.artessencia_complete_production_packaging_v1(bigint,jsonb,jsonb,jsonb,text) to authenticated;
grant execute on function public.artessencia_reverse_production_packaging_v1(bigint,text,text,boolean,text) to authenticated;
commit;
```
## SQL de bloqueio (apenas em recuperação autorizada)
```sql
begin;
revoke execute on function public.artessencia_complete_production_packaging_v1(bigint,jsonb,jsonb,jsonb,text) from authenticated;
revoke execute on function public.artessencia_reverse_production_packaging_v1(bigint,text,text,boolean,text) from authenticated;
commit;
```
Ambos os procedimentos exigem confirmação do estado efetivo das permissões por catálogo e preservação dos dados; a desativação é preferível a reverter o esquema ou os dados.
