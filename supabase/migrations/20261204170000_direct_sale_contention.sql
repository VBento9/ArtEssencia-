-- Preserve the existing RPC identities, privileges and transaction guards.
CREATE OR REPLACE FUNCTION public.artessencia_commit_ready_sale_v2(p_revision bigint, p_order jsonb, p_device text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
 a uuid:=auth.uid(); s public.artessencia_v1_state%rowtype; o public.artessencia_v1_orders%rowtype;
 rid uuid; saleid text; line jsonb; pay jsonb; result_data jsonb; cash jsonb; movement jsonb;
 refund boolean; found_order boolean; code text; qty numeric; price numeric; total_amount numeric:=0;
 product_data jsonb; available numeric; tracked boolean; paymentid text; method text; day date;
 canonical_orders jsonb; fifo jsonb;
 stamp timestamptz:=clock_timestamp();
BEGIN
 IF a IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
 IF jsonb_typeof(p_order) IS DISTINCT FROM 'object' OR p_order->>'source' IS DISTINCT FROM 'direct_sale'
 OR coalesce(p_order->>'id','') NOT LIKE 'VD-%' OR jsonb_typeof(p_order->'items') IS DISTINCT FROM 'array'
 OR jsonb_array_length(p_order->'items')=0 OR jsonb_typeof(p_order->'paymentHistory') IS DISTINCT FROM 'array'
 OR coalesce(p_order->>'status','') NOT IN ('Entregue','Cancelado') THEN RAISE EXCEPTION 'INVALID_SALE'; END IF;
 rid:=(p_order->>'_rid')::uuid; saleid:=p_order->>'id'; refund:=p_order->>'status'='Cancelado';
 IF rid IS NULL THEN RAISE EXCEPTION 'INVALID_ID'; END IF;
 SELECT * INTO s FROM public.artessencia_v1_state WHERE user_id=a FOR UPDATE NOWAIT;
 IF NOT FOUND THEN RAISE EXCEPTION 'CANONICAL_STATE_REQUIRED'; END IF;
 SELECT * INTO o FROM public.artessencia_v1_orders WHERE user_id=a AND id=rid FOR UPDATE NOWAIT;
 found_order:=FOUND;
 IF found_order THEN
   IF o.data->>'source' IS DISTINCT FROM 'direct_sale' OR o.data->>'id' IS DISTINCT FROM saleid
   OR o.data->'items' IS DISTINCT FROM p_order->'items' THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
   IF (NOT refund AND o.data->'paymentHistory'->0=p_order->'paymentHistory'->0)
    OR (refund AND o.status='Cancelado' AND o.data->'paymentHistory'=p_order->'paymentHistory'
       AND coalesce(o.data->'readyRestocked','false'::jsonb)=coalesce(p_order->'readyRestocked','false'::jsonb)) THEN
    RETURN jsonb_build_object('state',to_jsonb(s),'orders',jsonb_build_array(to_jsonb(o)),'replayed',true);
   END IF;
   IF NOT refund OR o.status IS DISTINCT FROM 'Entregue' THEN RAISE EXCEPTION 'SALE_ALREADY_RECORDED'; END IF;
 ELSE
   IF refund THEN RAISE EXCEPTION 'SALE_NOT_FOUND'; END IF;
 END IF;
 IF s.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION USING errcode='40001',message='cloud_revision_conflict'; END IF;
 IF NOT refund THEN
   IF jsonb_array_length(p_order->'paymentHistory')<>1 OR p_order->>'clientId' IS NOT NULL
     OR coalesce(p_order->>'client','')<>'' OR coalesce(p_order->>'delivery','')<>''
     OR coalesce(p_order->>'voidedAt','')<>'' THEN RAISE EXCEPTION 'INVALID_NEW_SALE'; END IF;
   IF (SELECT count(DISTINCT x->>'code') FROM jsonb_array_elements(p_order->'items') x)<>jsonb_array_length(p_order->'items') THEN RAISE EXCEPTION 'DUPLICATE_PRODUCT'; END IF;
   FOR line IN SELECT value FROM jsonb_array_elements(p_order->'items') LOOP
     code:=line->>'code';qty:=(line->>'qty')::numeric;price:=(line->>'price')::numeric;
     IF coalesce(code,'')='' OR qty IS NULL OR qty='NaN'::numeric OR qty<1 OR qty>100000 OR qty<>trunc(qty)
      OR price IS NULL OR price='NaN'::numeric OR price<0 OR price<>round(price,2) THEN RAISE EXCEPTION 'INVALID_LINE'; END IF;
     BEGIN
       SELECT p.data INTO STRICT product_data FROM public.artessencia_v1_products p
         WHERE p.user_id=a AND p.data->>'code'=code FOR SHARE NOWAIT;
     EXCEPTION WHEN no_data_found OR too_many_rows THEN RAISE EXCEPTION 'PRODUCT_CHANGED';
     END;
     IF product_data->'active'='false'::jsonb OR product_data->'archivedV1803'='true'::jsonb
       OR round((product_data->>'price')::numeric,2) IS DISTINCT FROM price THEN RAISE EXCEPTION 'PRODUCT_CHANGED'; END IF;
     available:=public.artessencia_ready_balance_v1(s.data,code);
     tracked:=available IS NOT NULL;
     IF coalesce(line->'readyStockTracked'='true'::jsonb,false) IS DISTINCT FROM tracked THEN RAISE EXCEPTION 'READY_STOCK_CHANGED'; END IF;
     IF tracked AND available<qty THEN RAISE EXCEPTION 'INSUFFICIENT_READY_STOCK'; END IF;
     IF tracked THEN
       IF canonical_orders IS NULL THEN
        SELECT coalesce(jsonb_agg(h.data ORDER BY h.created_at,h.id),'[]'::jsonb) INTO canonical_orders FROM public.artessencia_v1_orders h WHERE h.user_id=a AND h.data->>'source'='direct_sale';
       END IF;
       fifo:=public.artessencia_fifo_cost_v20261202(s.data->'productionRuns',canonical_orders,code,qty);
       IF (fifo->>'available')::numeric IS DISTINCT FROM available THEN RAISE EXCEPTION 'FIFO_BALANCE_MISMATCH'; END IF;
     ELSE fifo:=jsonb_build_object('cost',NULL); END IF;
     IF NOT public.artessencia_validate_fifo_line_v20261202(fifo,line) THEN RAISE EXCEPTION 'FIFO_COST_MISMATCH'; END IF;
     total_amount:=total_amount+qty*price;
   END LOOP;
   pay:=p_order->'paymentHistory'->0;paymentid:='PAY-'||rid::text||'-SALE';
   IF total_amount<=0 OR (p_order->>'total')::numeric IS DISTINCT FROM total_amount
    OR (p_order->>'subtotal')::numeric IS DISTINCT FROM total_amount OR (p_order->>'paid')::numeric IS DISTINCT FROM total_amount
    OR (pay->>'amount')::numeric IS DISTINCT FROM total_amount OR pay->>'type' IS DISTINCT FROM 'payment' THEN RAISE EXCEPTION 'INVALID_TOTAL'; END IF;
   result_data:=p_order||jsonb_build_object('readySaleVersion',1);
 ELSE
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(o.data->'items') x WHERE x->'readyStockTracked'='true'::jsonb)
    AND jsonb_typeof(p_order->'readyRestocked') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'INVALID_RESTOCK'; END IF;
   total_amount:=o.total;pay:=p_order->'paymentHistory'->1;paymentid:='PAY-'||rid::text||'-REFUND';
   IF jsonb_array_length(o.data->'paymentHistory')<>1 OR jsonb_array_length(p_order->'paymentHistory')<>2
    OR o.data->'paymentHistory'->0 IS DISTINCT FROM p_order->'paymentHistory'->0
    OR (pay->>'amount')::numeric IS DISTINCT FROM -total_amount OR pay->>'type' IS DISTINCT FROM 'correction'
    OR (o.data->>'paid')::numeric IS DISTINCT FROM total_amount OR coalesce(p_order->>'voidedAt','')='' THEN RAISE EXCEPTION 'INVALID_REFUND'; END IF;
   result_data:=o.data||jsonb_build_object('readySaleVersion',1,'status','Cancelado','paid',0,'voidedAt',p_order->>'voidedAt','voidedFrom','Entregue','voidedPaid',total_amount,'readyRestocked',coalesce(p_order->'readyRestocked','false'::jsonb),'paymentHistory',p_order->'paymentHistory');
 END IF;
 method:=pay->>'method';day:=(pay->>'localDate')::date;
 IF pay->>'id' IS DISTINCT FROM paymentid OR method IS NULL OR method NOT IN ('Dinheiro','MB Way','Multibanco','Transferência','Outro')
  OR method IS DISTINCT FROM result_data->>'payment' OR day IS NULL THEN RAISE EXCEPTION 'INVALID_PAYMENT'; END IF;
 cash:=coalesce(s.data->'cash','[]');
 IF jsonb_typeof(cash) IS DISTINCT FROM 'array' OR EXISTS(SELECT 1 FROM jsonb_array_elements(cash) x WHERE x->>'paymentId'=paymentid OR x->>'id'='CASH-'||paymentid) THEN RAISE EXCEPTION 'DUPLICATE_PAYMENT'; END IF;
 movement:=jsonb_build_object('id','CASH-'||paymentid,'date',day,'type',CASE WHEN refund THEN 'Saída' ELSE 'Entrada' END,
  'desc',CASE WHEN refund THEN 'Devolução venda direta ' ELSE 'Venda direta ' END||saleid,'method',method,'value',total_amount,
  'source',CASE WHEN refund THEN 'order_payment_correction' ELSE 'order_payment' END,'orderId',saleid,'paymentId',paymentid);
 PERFORM set_config('artessencia.ready_writer','sale',true);
 IF refund THEN
   UPDATE public.artessencia_v1_orders SET status='Cancelado',data=result_data,updated_at=stamp WHERE user_id=a AND id=rid RETURNING * INTO o;
 ELSE
   INSERT INTO public.artessencia_v1_orders(id,user_id,client_id,status,order_date,due_at,subtotal,total,notes,data,created_at,updated_at)
    VALUES(rid,a,NULL,'Entregue',(p_order->>'created')::date,NULL,total_amount,total_amount,p_order->>'notes',result_data,stamp,stamp) RETURNING * INTO o;
 END IF;
 UPDATE public.artessencia_v1_state SET data=jsonb_set(s.data,'{cash}',cash||jsonb_build_array(movement)),revision=s.revision+1,updated_at=stamp,device_id=p_device,app_version='1.9.191' WHERE user_id=a RETURNING * INTO s;
 PERFORM set_config('artessencia.ready_writer','',true);
 RETURN jsonb_build_object('state',to_jsonb(s),'orders',jsonb_build_array(to_jsonb(o)),'replayed',false);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.artessencia_commit_fragrance_sale_v1(p_revision bigint, p_order jsonb, p_device text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  receipt jsonb;
  saved jsonb;
  working jsonb;
  original jsonb;
  entry record;
  item jsonb;
  run jsonb;
  policy text;
  snapshot public.artessencia_v1_state%rowtype;
begin
  if auth.uid() is null or p_order->'fragranceContractV1' is distinct from 'true'::jsonb
     or p_order->>'status' is distinct from 'Entregue' then raise exception 'INVALID_SALE'; end if;
  if nullif(p_order->>'promoCode','') is not null then
    receipt:=public.artessencia_commit_promo_ready_sale_v2(p_revision,p_order,p_device);
  else
    receipt:=public.artessencia_commit_ready_sale_v2(p_revision,p_order,p_device);
  end if;
  saved:=receipt#>'{orders,0,data}';
  if receipt->'replayed'='true'::jsonb then
    original:=coalesce(saved->'promoPOSRequest',saved-'readySaleVersion');
    if original is distinct from p_order then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    return receipt;
  end if;
  working:=receipt#>'{state,data}';
  for entry in select value,ordinality as pos from jsonb_array_elements(saved->'items') with ordinality loop
    item:=entry.value;
    if item?'promoGiftCode' and p_order?'fragranceGiftV1' then
      if p_order#>>'{fragranceGiftV1,code}' is distinct from item->>'code'
        or p_order#>'{fragranceGiftV1,qty}' is distinct from item->'qty'
        or p_order#>'{fragranceGiftV1,fragranceSelectionV1}' is distinct from item->'fragranceSelectionV1'
        or p_order#>'{fragranceGiftV1,fragranceLibraryPolicyV1}' is distinct from item->'fragranceLibraryPolicyV1'
      then raise exception 'FRAGRANCE_GIFT_CONTRACT_MISMATCH'; end if;
    end if;
    policy:=item->>'fragranceLibraryPolicyV1';
    if policy is not null and policy not in ('already_accounted','consume_on_sale') then raise exception 'INVALID_FRAGRANCE_POLICY'; end if;
    run:=jsonb_build_object('id','VD/'||(p_order->>'_rid')||'/'||entry.pos,'date',p_order->>'created',
      'mode',case when policy='already_accounted' then 'already' else 'consume' end,
      'products',jsonb_build_array(item),'fragranceSelectionV1',coalesce(item->'fragranceSelectionV1','[]'::jsonb),
      'fragranceLibraryPolicyV1',case policy when 'consume_on_sale' then 'consume_on_production' else policy end);
    working:=public.artessencia_fragrance_ready_ledger_v1(working,run);
  end loop;
  if working is distinct from receipt#>'{state,data}' then
    update public.artessencia_v1_state set data=working, revision=revision+1 where user_id=auth.uid() and revision=(receipt#>>'{state,revision}')::bigint returning * into strict snapshot;
    receipt:=jsonb_set(receipt,'{state}',to_jsonb(snapshot));
  end if;
  return receipt;
end;
$function$
;
-- Fail fast on the promotional path as well, keeping the campaign/state/order lock order.
DO $migration$
DECLARE
  def text := pg_get_functiondef('ae_promo_private.commit_pos_v2(bigint,jsonb,text)'::regprocedure);
  anchor text;
BEGIN
  FOREACH anchor IN ARRAY ARRAY[
    'where id=campaign and user_id=a for update',
    'where user_id=a for update',
    'where user_id=a and id=rid for update'
  ] LOOP
    IF strpos(def,anchor || ';')=0 AND strpos(def,anchor || ' nowait;')=0 THEN
      RAISE EXCEPTION 'Unexpected promotional POS lock: %',anchor;
    END IF;
    def:=replace(def,anchor || ';',anchor || ' nowait;');
  END LOOP;
  EXECUTE def;
END $migration$;
