# Catálogo — contrato de integração promocional
Estado: desenho técnico verificado contra metadados e funções da Cloud principal em 02/12/2026; ainda não implementado nem autorizado para produção.

## Dependências verificadas
- catalog_submit_order_v2(jsonb): valida catálogo público, variantes, preço, antecedência, token e receção; devolve UUID do pedido. Não reserva código.
- artessencia_confirm_catalog_order_v1(uuid,jsonb): bloqueia pedido, preserva linhas originais, cria encomenda e liga pedido, com replay. Não transfere promoções.
- ae_promo_private.checkout_v2: valida utilizador, bloqueia campanha e código, verifica elegibilidade, orçamento e cliente, reserva a encomenda real e congela aplicação.
- ae_promo_private.guard_order: controla snapshot, consumo, libertação por cancelamento e proteção de histórico.
- Existem dois sistemas históricos: ae_promo_codes_v1/campaigns/events e artessencia_promo_codes/redemptions. Não confundir códigos nem usar o validador público legado como prova de elegibilidade das campanhas. Determinar origem de cada código sem revelar inventário ou colisões ao público.
- No Supabase isolado existem funções de campanhas mas não as duas RPC do Catálogo; preparar paridade mínima com fixtures sintéticas antes de teste integral, sem copiar dados da produção.

## Requisitos
1. Campo opcional de código no resumo, validação preliminar sem reserva, após contactos necessários. Preço e elegibilidade determinados exclusivamente no servidor; nunca confiar em desconto enviado pelo navegador.
2. Receção e reserva numa única transação. Trancar campanha/código, revalidar artigo e disponibilidade, respeitar orçamento/limite por cliente, persistir benefício e ID do pedido. Se falhar, rollback completo; nunca aceitar pedido com desconto inválido silenciosamente.
3. Reutilizar estado de disponibilidade e bloqueio das campanhas em todos os canais; representar inequivocamente reserva de pedido versus reserva de encomenda (sem usar ID de pedido como ID de encomenda sem distinguir tipo). Incluir reservas pendentes no limite e orçamento; manter ordem de locks consistente. Não criar um segundo inventário de códigos. Para códigos antigos, estender o mecanismo de limite existente e verificar colisões entre motores.
4. Replay do mesmo token e conteúdo: devolver referência original; token reutilizado com conteúdo diferente: rejeitar; token diferente com código de uso único reservado/usado: rejeitar mesmo com telefone/email diferentes. Limitar tentativas inválidas no servidor; não expor tabelas ou dados privados a anon. Resposta pública mínima sem dados de outros clientes, campanhas privadas ou custos.
5. Conversão autenticada: bloquear pedido e reserva, verificar correspondência, transferir ligação para encomenda real na mesma transação e produzir snapshot compatível com checkout_v2 e guard_order, sem consumir/reaplicar duas vezes. Falha de conversão conserva reserva do pedido. Não alterar linhas solicitadas; ofertas separadas. Não confiar em preço de pedido indefinido. Benefício de portes só apurado no Backoffice, sem apresentar entrega/levantamento no Catálogo. Benefícios ainda indeterminados devem ser identificados como sujeitos a confirmação.
6. Rejeição/cancelamento do pedido: libertar reserva só se elegível; nunca reativar código consumido. Código expirado não volta a ficar utilizável. Definir prazo de revisão/expiração de pedidos pendentes com política explícita antes de introduzir libertação automática; nesta fase não assumir prazo nem libertar reservas por mero abandono do formulário. Preservar histórico e eventos.
7. Compatibilidade: pedidos antigos sem código e pedidos novos sem código mantêm funcionamento. A PWA não mostra campo ativo antes de contrato Cloud seguro e confirmado. A loja continua fora do fluxo. Não alterar Intelligence.

## Matriz de aceitação em ambiente isolado
- Duas sessões, tokens e contactos diferentes, mesmo código único: exatamente uma reserva e um pedido; segunda transação revertida.
- Mesmo token: mesmo UUID, um pedido, uma reserva; alteração do payload rejeitada.
- Reserva no Catálogo bloqueia Backoffice/POS e vice-versa; testar concorrência real.
- Código inválido/expirado/inativo, campanha sem orçamento, mínimo/limite de cliente, produtos não elegíveis, preço adulterado: nenhum pedido descontado ou reserva residual.
- Confirmação transfere reserva e snapshot uma vez, replay preserva encomenda; falha provoca rollback.
- Cancelamento de pedido, cancelamento elegível de encomenda e pagamento/conclusão; oferta preparada e reembolso não reativam direito.
- Desconto percentual/fixo/vale, ofertas, benefício personalizado, portes condicionais; preços a confirmar não geram desconto definitivo prematuro.
- RLS/GRANT: nenhum acesso anónimo a tabelas/rotinas privadas; testar tentativas de alteração de desconto, pedido alheio, enumeração e bypass das RPC.
- Chromium móvel/tablet/desktop com rede simulada, sem encomendas reais. Validar atualização PWA e dependência de versão Cloud antes de integração.
- Nenhuma alteração a dados reais; publicação coordenada só após testes e autorização expressa.
