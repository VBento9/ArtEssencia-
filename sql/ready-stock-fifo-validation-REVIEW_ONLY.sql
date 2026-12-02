-- REVIEW ONLY: install together with the updated POS after integration tests.
-- Pure FIFO calculation: inputs are the canonical state/order history, not client estimates.
CREATE OR REPLACE FUNCTION public.artessencia_fifo_cost_v20261202(p_runs jsonb,p_orders jsonb,p_code text,p_qty numeric)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $fifo$
WITH raw_events AS (
 SELECT r->>'createdAt' AS stamp,
 CASE WHEN r->>'mode' IN ('loss','damage','correct_down') THEN 'out' ELSE 'in' END AS kind,
 (p->>'qty')::numeric AS qty,r->>'id' AS id,r->'readyCostSnapshotV20261202' AS snap,
 r->>'mode' AS mode,rn*100000+pn AS seq
 FROM jsonb_array_elements(coalesce(p_runs,'[]'::jsonb)) WITH ORDINALITY AS rr(r,rn)
 CROSS JOIN LATERAL jsonb_array_elements(coalesce(r->'products','[]'::jsonb)) WITH ORDINALITY AS pp(p,pn)
 WHERE r->>'kind'='ready_stock' AND p->>'code'=p_code
 UNION ALL
 SELECT o->>'deliveredAt','out',(l->>'qty')::numeric,o->>'id',NULL::jsonb,NULL::text,1000000000+onum*100000+ln
 FROM jsonb_array_elements(coalesce(p_orders,'[]'::jsonb)) WITH ORDINALITY AS oo(o,onum)
 CROSS JOIN LATERAL jsonb_array_elements(coalesce(o->'items','[]'::jsonb)) WITH ORDINALITY AS ll(l,ln)
 WHERE o->>'source'='direct_sale' AND l->>'code'=p_code AND l->'readyStockTracked'='true'::jsonb
 UNION ALL
 SELECT o->>'voidedAt','in',(l->>'qty')::numeric,o->>'id',NULL::jsonb,NULL::text,2000000000+onum*100000+ln
 FROM jsonb_array_elements(coalesce(p_orders,'[]'::jsonb)) WITH ORDINALITY AS oo(o,onum)
 CROSS JOIN LATERAL jsonb_array_elements(coalesce(o->'items','[]'::jsonb)) WITH ORDINALITY AS ll(l,ln)
 WHERE o->>'source'='direct_sale' AND l->>'code'=p_code AND l->'readyStockTracked'='true'::jsonb
 AND coalesce(o->>'voidedAt','')<>'' AND o->'readyRestocked'='true'::jsonb
), events AS (
 SELECT *, CASE WHEN stamp ~ '^\d{4}-\d{2}-\d{2}T' THEN stamp::timestamptz END AS ts,
 CASE WHEN kind='in' AND mode='consume' AND snap->>'version'='1'
 AND NOT EXISTS (SELECT 1 FROM unnest(ARRAY['materials','waste','labor','energy','fixed','other','unitCost']) k
 WHERE CASE WHEN jsonb_typeof(snap->k)='number' THEN (snap->>k)::numeric<0 ELSE true END)
 AND abs((snap->>'unitCost')::numeric-((snap->>'materials')::numeric+(snap->>'waste')::numeric+(snap->>'labor')::numeric+(snap->>'energy')::numeric+(snap->>'fixed')::numeric+(snap->>'other')::numeric))<0.0000001
 THEN (snap->>'unitCost')::numeric END AS cost FROM raw_events
), flow AS (
 SELECT *,sum(CASE WHEN kind='in' THEN qty ELSE -qty END) OVER (ORDER BY ts,seq ROWS UNBOUNDED PRECEDING) AS balance,
 sum(CASE WHEN kind='in' THEN qty ELSE 0 END) OVER (ORDER BY ts,seq ROWS UNBOUNDED PRECEDING) AS cumulative_in FROM events
), totals AS (
 SELECT coalesce(sum(qty) FILTER(WHERE kind='out'),0) AS outgoing,
 coalesce(sum(CASE WHEN kind='in' THEN qty ELSE -qty END),0) AS available,
 coalesce(bool_or(ts IS NULL OR qty IS NULL OR qty<1 OR qty<>trunc(qty) OR balance<0 OR coalesce(id,'')=''),false)
 OR EXISTS(SELECT 1 FROM events GROUP BY ts HAVING count(DISTINCT kind)>1 OR count(*) FILTER(WHERE kind='in')>1) AS uncertain FROM flow
), remaining AS (
 SELECT f.*,greatest(0,least(f.qty,f.cumulative_in-t.outgoing)) AS left_qty FROM flow f CROSS JOIN totals t WHERE kind='in'
), allocated AS (
 SELECT *,greatest(0,least(left_qty,p_qty-(sum(left_qty) OVER(ORDER BY ts,seq ROWS UNBOUNDED PRECEDING)-left_qty))) AS take FROM remaining
), result AS (
 SELECT coalesce(sum(take),0) AS units,coalesce(bool_or(cost IS NULL) FILTER(WHERE take>0),false) AS unknown,
 sum(take*cost) FILTER(WHERE take>0) AS total_cost,
 sum(take*(snap->>'materials')::numeric) FILTER(WHERE take>0 AND cost IS NOT NULL) AS materials,
 sum(take*(snap->>'labor')::numeric) FILTER(WHERE take>0 AND cost IS NOT NULL) AS labor,
 sum(take*(snap->>'fixed')::numeric) FILTER(WHERE take>0 AND cost IS NOT NULL) AS fixed,
 sum(take*((snap->>'waste')::numeric+(snap->>'energy')::numeric+(snap->>'other')::numeric)) FILTER(WHERE take>0 AND cost IS NOT NULL) AS other,
 coalesce(jsonb_agg(jsonb_build_object('runId',id,'qty',take,'unitCost',cost) ORDER BY ts,seq) FILTER(WHERE take>0),'[]'::jsonb) AS lots FROM allocated
), checked AS (
 SELECT *,NOT t.uncertain AND NOT r.unknown AND p_qty>0 AND p_qty=trunc(p_qty) AND r.units=p_qty AS known FROM result r CROSS JOIN totals t
)
SELECT jsonb_build_object('available',available,'uncertain',uncertain,
 'cost',CASE WHEN known THEN total_cost/p_qty END,
 'materials',CASE WHEN known THEN materials/p_qty END,'labor',CASE WHEN known THEN labor/p_qty END,
 'fixed',CASE WHEN known THEN fixed/p_qty END,'other',CASE WHEN known THEN other/p_qty END,
 'lots',CASE WHEN uncertain THEN '[]'::jsonb ELSE lots END) FROM checked;
$fifo$;
REVOKE ALL ON FUNCTION public.artessencia_fifo_cost_v20261202(jsonb,jsonb,text,numeric) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.artessencia_fifo_cost_v20261202(jsonb,jsonb,text,numeric) TO authenticated;

-- Validate the submitted sale against server-calculated cost and lot quantities.
CREATE OR REPLACE FUNCTION public.artessencia_validate_fifo_line_v20261202(p_expected jsonb,p_line jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path='' AS $validate$
DECLARE k text; a jsonb; b jsonb; i integer;
BEGIN
 IF jsonb_typeof(p_expected) IS DISTINCT FROM 'object' OR NOT (p_expected?'cost') OR jsonb_typeof(p_line) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
 IF p_expected->'cost'='null'::jsonb THEN
  IF NOT coalesce(p_line->'cost'='null'::jsonb AND p_line->>'readyCostStatusV20261202'='unknown' AND NOT (p_line?'costBreakdownSnapshotV1769'),false) THEN RETURN false; END IF;
  -- Untracked pieces have no lot history. For tracked pieces the allocation itself must match, even if a lot cost is unknown.
  RETURN coalesce(p_expected->'lots','[]'::jsonb)=coalesce(p_line->'readyCostLotsV20261202','[]'::jsonb);
 END IF;
 IF jsonb_typeof(p_expected->'cost') IS DISTINCT FROM 'number' THEN RETURN false; END IF;
 IF p_line->>'readyCostStatusV20261202' IS DISTINCT FROM 'fifo_estimated' OR jsonb_typeof(p_line->'cost') IS DISTINCT FROM 'number' THEN RETURN false; END IF;
 IF abs((p_expected->>'cost')::numeric-(p_line->>'cost')::numeric)>0.0000001 THEN RETURN false; END IF;
 b:=p_line->'costBreakdownSnapshotV1769';
 IF b->>'source' IS DISTINCT FROM 'ready_stock_fifo' OR b->'estimated' IS DISTINCT FROM 'true'::jsonb OR b->>'version' IS DISTINCT FROM '1' THEN RETURN false; END IF;
 FOREACH k IN ARRAY ARRAY['materials','labor','fixed','other','total'] LOOP
  IF jsonb_typeof(b->k) IS DISTINCT FROM 'number' THEN RETURN false; END IF;
  IF abs((b->>k)::numeric-(p_expected->>(CASE WHEN k='total' THEN 'cost' ELSE k END))::numeric)>0.0000001 THEN RETURN false; END IF;
 END LOOP;
 a:=p_expected->'lots';b:=p_line->'readyCostLotsV20261202';
 IF jsonb_typeof(a) IS DISTINCT FROM 'array' OR jsonb_typeof(b) IS DISTINCT FROM 'array' THEN RETURN false; END IF;
 IF jsonb_array_length(a)<>jsonb_array_length(b) THEN RETURN false; END IF;
 FOR i IN 0..jsonb_array_length(a)-1 LOOP
  IF a->i->>'runId' IS DISTINCT FROM b->i->>'runId' OR a->i->'qty' IS DISTINCT FROM b->i->'qty' OR jsonb_typeof(b->i->'unitCost') IS DISTINCT FROM 'number' THEN RETURN false; END IF;
  IF abs((a->i->>'unitCost')::numeric-(b->i->>'unitCost')::numeric)>0.0000001 THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
END;
$validate$;
REVOKE ALL ON FUNCTION public.artessencia_validate_fifo_line_v20261202(jsonb,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.artessencia_validate_fifo_line_v20261202(jsonb,jsonb) TO authenticated;

-- Replace the sale RPC only after promotion, refund and older-client compatibility tests.
CREATE OR REPLACE FUNCTION public.artessencia_commit_ready_sale_v1(p_revision bigint,p_order jsonb,p_device text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO ''
AS $fn$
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
 SELECT * INTO s FROM public.artessencia_v1_state WHERE user_id=a FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'CANONICAL_STATE_REQUIRED'; END IF;
 SELECT * INTO o FROM public.artessencia_v1_orders WHERE user_id=a AND id=rid FOR UPDATE;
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
   SELECT coalesce(jsonb_agg(h.data ORDER BY h.created_at,h.id),'[]'::jsonb) INTO canonical_orders FROM public.artessencia_v1_orders h WHERE h.user_id=a AND h.data->>'source'='direct_sale';
   FOR line IN SELECT value FROM jsonb_array_elements(p_order->'items') LOOP
     code:=line->>'code';qty:=(line->>'qty')::numeric;price:=(line->>'price')::numeric;
     IF coalesce(code,'')='' OR qty IS NULL OR qty='NaN'::numeric OR qty<1 OR qty>100000 OR qty<>trunc(qty)
      OR price IS NULL OR price='NaN'::numeric OR price<0 OR price<>round(price,2) THEN RAISE EXCEPTION 'INVALID_LINE'; END IF;
     BEGIN
       SELECT p.data INTO STRICT product_data FROM public.artessencia_v1_products p
         WHERE p.user_id=a AND p.data->>'code'=code FOR SHARE;
     EXCEPTION WHEN no_data_found OR too_many_rows THEN RAISE EXCEPTION 'PRODUCT_CHANGED';
     END;
     IF product_data->'active'='false'::jsonb OR product_data->'archivedV1803'='true'::jsonb
       OR round((product_data->>'price')::numeric,2) IS DISTINCT FROM price THEN RAISE EXCEPTION 'PRODUCT_CHANGED'; END IF;
     available:=public.artessencia_ready_balance_v1(s.data,code);
     tracked:=available IS NOT NULL;
     IF coalesce(line->'readyStockTracked'='true'::jsonb,false) IS DISTINCT FROM tracked THEN RAISE EXCEPTION 'READY_STOCK_CHANGED'; END IF;
     IF tracked AND available<qty THEN RAISE EXCEPTION 'INSUFFICIENT_READY_STOCK'; END IF;
     IF tracked THEN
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
$fn$;
REVOKE ALL ON FUNCTION public.artessencia_commit_ready_sale_v1(bigint,jsonb,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.artessencia_commit_ready_sale_v1(bigint,jsonb,text) TO authenticated;
