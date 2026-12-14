# Backoffice 1.9.242 · validação e recuperação do PR 329

Base 1.9.241, commit bb193f37d82c271562cd1800073f9a40f7654f7c.
Ensaio de 14 de dezembro de 2026 no projeto thqhyetvxledlgjdtmzp. A instrumentação temporária do commit cd8ffc3d foi removida.

## Comparação de leituras

Com a mesma sessão, nove produtos e estado na revisão 31, comparar uma reconciliação de regresso sem alterações. Aquecer a cache uma vez, excluir o aquecimento, comparar a sequência anterior de duas consultas completas de produtos e três do estado com a leitura do índice de produtos e três amostras do estado, duas apenas com metadados. O ensaio reproduziu as consultas no servidor isolado. Exclui outros módulos, autenticação, OPTIONS, imagens e cabeçalhos.

| Corpos HTTP descodificados | Anterior | Otimizado |
|---|---:|---:|
| Produtos | 34 688 B | 866 B |
| Estado | 75 576 B | 25 482 B |
| Pedidos GET | 5 | 4 |
| Gravações e eventos recebidos | 0 | 0 |

Os logs do servidor confirmaram dez GET incluindo o aquecimento. Sem Content-Length para estes GET. A redução de 76,1% aplica-se aos corpos medidos neste cenário. Não extrapolar para Egress mensal nem para Cached Egress.

Duas sessões autenticadas e independentes. Criação de ENS-329-1412 oculto, vela de 120 g, Velas / Decorativas, edição inativa A. A função de edição não existia no ensaio. Uma função temporária restrita ao produto e à edição simulou esse contrato. A recuperação manual terminou sem pendências. Edição inversa de 12,50 € para 13,75 €, um evento por sessão. Origem com 12 pedidos e 15 737 bytes, destino com 4 e 3 936 bytes, incluindo 3 consultas de eventos eliminadas depois fora de Orçamentos. Os seis pedidos não GET na origem incluem RPC de leitura. Uma revisão de produto observada por sessão. Não contar todos os POST como gravações.

JPEG sintético de 359 711 B. WebP de 129 590 B e miniatura de 47 134 B. Antes do ajuste dos seletores, sete GET de capa, incluindo seis HIT, e um de miniatura. Comparar por percurso e por estado de cache. Não somar armazenamento e tráfego.

## Integração condicionada a autorização expressa

1. Confirmar main, PR em rascunho, verificações, versão, URL do projeto oficial e implementação de recuperação 1.9.241 na Vercel. Se main avançar, reconciliar e repetir apenas os testes afetados. Combinar janela sem gravações com Dot e confirmar que os dispositivos estão sincronizados.
2. Antes de alterar SQL, guardar definições, proprietário e privilégios das funções, gatilhos existentes e políticas. Verificar a assinatura e a validação de acesso da função de edições. Confirmar que os produtos têm id único, updated_at finito e não nulo, que todas as escritas passam pelos gatilhos e que não há gatilho equivalente ou posterior que anule a revisão. Parar se houver divergências. Confirmar a disponibilidade da cópia de recuperação.
3. Aplicar primeiro supabase/sql/product_revision_guard_v1.sql se faltar o gatilho. Depois aplicar supabase/sql/product_public_characteristics_noop_v1.sql se a assinatura, os privilégios e a autorização forem compatíveis. Cada ficheiro contém a sua transação. Não executar ficheiros de ensaio. Confirmar definições e ativação no servidor sem modificar registos. Não instalar a função temporária de edições.
4. Apenas após validação SQL, integrar o commit aprovado e confirmar na Vercel o SHA, a versão, o service worker e a ausência da instrumentação e da configuração de ensaio. Verificar acesso e leitura em dois dispositivos. Nunca criar produtos de teste na produção.
5. Comparar em 24 h, 72 h e sete dias, com dias de utilização comparável, Egress e Cached Egress da organização e por projeto, pedidos por sessão, HIT/MISS de imagens, erros e repetições. Verificar a projeção até 7 de janeiro de 2027. Interromper caso falhem sincronização, proteção de conflitos ou visibilidade.

## Recuperação

Suspender gravações e preservar alterações locais pendentes. Repor a implementação anterior na Vercel, confirmar versão em cada cliente, incluindo PWA, e preparar reversão do merge. Restaurar a função anterior a partir da definição e permissões guardadas se necessário. Só remover o gatilho criado nesta instalação após retirar todos os clientes dependentes da cache de revisões. Numa transação, remover primeiro o gatilho artessencia_product_revision_guard_v1 em public.artessencia_v1_products e depois a função public.artessencia_product_revision_guard_v1() sem CASCADE. Preservar dados e revisões existentes. Se a atualização SQL falhar antes do merge, não avançar para o cliente.
