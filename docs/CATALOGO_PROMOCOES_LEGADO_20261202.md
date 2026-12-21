# Compatibilidade dos códigos históricos — condição de publicação

Auditoria de leitura em 02/12/2026, sem recolher códigos nem identificadores de clientes.

- Sistema artessencia_promo_codes: 2 registos, 1 ativo e não expirado, 0 utilizações em artessencia_promo_redemptions, 0 coincidências normalizadas com ae_promo_codes_v1.
- O registo ativo é FIXED, limite global 1, limite por cliente 1, não limitado à primeira compra, atribuído a cliente específico.
- A validação histórica usa assigned_customer_key (p:telefone normalizado ou e:email); não é equivalente à chave PHONE: do motor atual.
- artessencia_redeem_promo_direct_v1 usa o advisory lock artessencia-promo-<código> e regista DIRECT na tabela histórica. store_submit_order_v2 é outro consumidor histórico. A validação interna apenas contabiliza utilizações com encomenda não cancelada; não contabiliza reservas de pedidos de catálogo.
- Os candidatos do novo catálogo usam exclusivamente ae_promo_codes_v1. Não se pode considerar o código histórico ativo suportado no catálogo.

## Condições de integração
1. Não duplicar nem regenerar o código ativo, não alterar a atribuição ao cliente, não desativar nem migrar dados reais sem autorização expressa.
2. Se a compatibilidade for implementada diretamente no motor histórico, reserva e utilização devem partilhar o lock histórico e os limites globais e por cliente. A reserva deve contar na validação histórica em todos os canais, ser transferida atomicamente para a encomenda real e manter o histórico. Proteger contra combinação involuntária dos dois motores na mesma encomenda.
3. Alternativa: migração controlada para o motor atual, apenas após demonstrar paridade de atribuição, validade, limites, mínimos, montantes, cancelamento e comportamento dos emissores históricos. Não criar um segundo direito promocional com o mesmo código.
4. Caso haja colisão de códigos, não escolher silenciosamente um dos motores; bloquear e resolver antes de ativar.
5. O teste de concorrência deve usar códigos sintéticos atribuídos a cliente e duas ligações independentes. Cobrir Catálogo/Backoffice nos dois sentidos, cancelamento, titular errado, repetição, dois contactos e eventual colisão. Manter a loja encerrada.
6. Antes de publicar, repetir a auditoria agregada; não publicar alegando compatibilidade total enquanto o código histórico ativo estiver excluído.

## Consulta agregada de pré-publicação (apenas leitura)
```sql
select
 (select count(*) from public.artessencia_promo_codes) legacy_total,
 (select count(*) from public.artessencia_promo_codes where active and (ends_at is null or ends_at>=now())) legacy_active_not_expired,
 (select count(*) from public.artessencia_promo_redemptions) legacy_redemptions,
 (select count(*) from public.artessencia_promo_codes l join public.ae_promo_codes_v1 c on c.user_id=l.owner_id and upper(btrim(c.code))=upper(btrim(l.code))) overlaps;
```

Estado: compatibilidade histórica ainda bloqueante; nenhuma alteração em produção.