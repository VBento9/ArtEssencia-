-- Instalar na mesma transação que a reserva. Recursos privados para a reversão.
-- Mantém o protocolo de reenvio e as permissões das duas funções existentes.
create table ae_promo_private.ready_mixed_def_v1(
 signature text primary key, previous_def text not null, installed_hash text
);
revoke all on ae_promo_private.ready_mixed_def_v1 from public,anon,authenticated;
do $install$
declare
 current_fn regprocedure:='public.artessencia_complete_production_fragrance_v1(bigint,jsonb,jsonb,jsonb,text)'::regprocedure;
 previous_fn regprocedure:=to_regprocedure('public.artessencia_complete_production_backoffice_v1(bigint,jsonb,jsonb,jsonb,text)');
 statement text;
begin
 if not exists(select from pg_proc where oid=current_fn and not prosecdef
   and md5(prosrc)='d639dee444ee0b6d873f3079babeee83') then
  raise exception 'REVIEW_CURRENT_MIXED_PRODUCTION';
 end if;
 insert into ae_promo_private.ready_mixed_def_v1(signature,previous_def)
 values('public.artessencia_complete_production_fragrance_v1(bigint,jsonb,jsonb,jsonb,text)',pg_get_functiondef(current_fn));
 statement:=pg_get_functiondef(current_fn);
 -- Não retirar nem reordenar linhas antes de ler o índice na ficha congelada.
 statement:=replace(statement,'     quantity := (line.data->>''qty'')::numeric;',$new$     if line.data->>'fulfillment'='ready' then
       if line.data->'readyStockTracked' is distinct from 'true'::jsonb
         or line.data->>'fragranceLibraryPolicyV1' is distinct from 'already_accounted'
         or jsonb_typeof(line.data->'qty') is distinct from 'number'
         or (line.data->>'qty') !~ '^[1-9][0-9]{0,8}$'
       then raise exception 'INVALID_READY_ALLOCATION'; end if;
       continue;
     end if;
     quantity := (line.data->>'qty')::numeric;$new$);
 -- A embalagem suplementar da encomenda mantém o seu único movimento.
 -- Se não houver produção nem embalagem, a recolha faz-se na ficha da encomenda.
 statement:=replace(statement,'   expected_order_materials:=jsonb_set(',$new$   if order_needs='{}'::jsonb and jsonb_path_exists(order_row.data,'$.items[*] ? (@.fulfillment == "ready")')
     and not exists(select from jsonb_array_elements(order_row.data->'items') x
       where x->>'fulfillment' is distinct from 'ready' and coalesce(x->>'type','') not in ('quote_discount','quote_adjustment','quote_extra'))
     then raise exception 'READY_ORDER_NO_PRODUCTION'; end if;
   expected_order_materials:=jsonb_set($new$);
 if strpos(statement,'INVALID_READY_ALLOCATION')=0 or strpos(statement,'READY_ORDER_NO_PRODUCTION')=0 then
  raise exception 'REVIEW_CURRENT_MIXED_MARKERS';
 end if;
 execute statement;
 -- A via anterior não trata do consumo da biblioteca. Recusar tentativas de
 -- concluir uma reserva por essa via em vez de voltar a descontar a peça.
 if previous_fn is not null then
  if not exists(select from pg_proc where oid=previous_fn and not prosecdef
    and md5(prosrc)='d6d7cca0e7d4fa92dba0176163f51b52') then
   raise exception 'REVIEW_PREVIOUS_MIXED_PRODUCTION';
  end if;
  insert into ae_promo_private.ready_mixed_def_v1(signature,previous_def)
  values('public.artessencia_complete_production_backoffice_v1(bigint,jsonb,jsonb,jsonb,text)',pg_get_functiondef(previous_fn));
  statement:=replace(pg_get_functiondef(previous_fn),'   if coalesce(order_row.status,',$new$   if jsonb_path_exists(order_row.data,'$.items[*] ? (@.fulfillment == "ready")') then raise exception 'USE_MIXED_PRODUCTION'; end if;
   if coalesce(order_row.status,$new$);
  if strpos(statement,'USE_MIXED_PRODUCTION')=0 then raise exception 'REVIEW_PREVIOUS_MIXED_MARKERS'; end if;
  execute statement;
 end if;
 update ae_promo_private.ready_mixed_def_v1
  set installed_hash=md5(pg_get_functiondef(signature::regprocedure));
end $install$;
