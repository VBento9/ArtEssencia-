# ArtEssencia — controlo de publicação e recuperação (Fase 7)
 
Estado: preparação; não constitui autorização de publicação. Referência: 6 de dezembro de 2026.
 
## Pontos de recuperação verificados
- Backoffice: produção commit c6aef4a8c8d23d49a35765a96007c908b144a42e, deployment dpl_6M3StczGkiWZn47cfhsQJ5pfmZmG.
- Catálogo: produção commit 20840ddd9d23aa584c2a5d39917bd978d3073b52, deployment dpl_9hyimnE1iMCM3ymZTGpYGnpwfrGZ.
- Candidatos de referência: PR #319 d4f2645; PR #321 04474ce; Catálogo #64 c395e94. Reconfirmar heads, base, versões e deployments antes de qualquer ação.
- Executar scripts/launch-release-recovery-check.sql em modo consulta. Não executar migrações automaticamente. Oito hashes de baseline confirmados na produção em 06/12/2026.
 
## Portas de autorização
1. Teste autenticado em navegador na Cloud isolada: pedido fictício, confirmação, personalizações, PDF, sincronização, desktop, tablet e telemóvel. Sem envio real de email ou WhatsApp. Não considerar simulações como teste físico.
2. Cópia de segurança consistente dos dados e esquema, capacidade efetiva de restauro, confirmação dos pontos de recuperação. Não contratar serviços adicionais.
3. Aprovação expressa para integrar o PR #321 no ramo do #319; repetir testes do candidato combinado. Não integrar em main nem disparar produção nesta etapa.
4. Aprovação expressa da primeira migração, separadamente da segunda. Registar hashes, estado da campanha e estado das reservas. Não iniciar emissão nova entre etapas.
5. Janela controlada sem novas emissões ou reservas durante a transição. Associação de campanha existente apenas com orçamento, quantidade, condições e validade expressamente aprovados. Se não houver associação compatível, interromper.
6. Segunda migração só após verificação de todos os vínculos e revisão de permissões. Reconfirmar integridade financeira.
7. Publicar apenas após autorização expressa. Verificar que o build de produção usa a configuração de produção, nunca promover diretamente os previews isolados. Validar domínios, versões, PWA e sincronização sem dados fictícios em produção.
 
## Recuperação
- Falha antes da preparação: manter versões atuais; nenhum rollback de base necessário.
- Falha após preparação: interromper a transição, conservar colunas e vínculos, avaliar estado; não executar DROP ou reverse migration automaticamente.
- Falha após transição: suspender novas emissões mediante autorização; preservar códigos, reservas, encomendas e eventos. Preferir correção progressiva da base. Não repor snapshot antigo sobre novas encomendas.
- Recuperação do frontend: confirmar compatibilidade do frontend anterior com o esquema vigente e identificar os deployments de recuperação acima; requer autorização. Não limpar armazenamento local/PWA e não restaurar dados automaticamente.
- Se houver qualquer código de lançamento do motor novo, desafio associado ou evento de emissão, bloquear downgrade destrutivo. Mesmo sem estes dados, a consulta NÃO autoriza rollback. Rever associação, hashes e diferença de esquema.
- Se ocorrer perda de resposta ou falha parcial, recolher evidências e reconciliar encomendas antes de tentar de novo. Nunca repetir uma migração às cegas.
 
## Evidência e limitações
- 56/56 workflows de referência (30+25+1); não são 56 testes independentes.
- Concorrência 4/4 em PostgreSQL descartável; migrações 5/5 em transação revertida; percurso promocional 10/10 em Cloud isolada com papéis SQL simulados.
- A validação autenticada real, o restauro de backup e a recuperação real Vercel continuam pendentes. Não foram efetuados em produção.
