\set ON_ERROR_STOP on
-- Apenas Postgres efémero do CI; não ligar à Cloud de produção.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.store_owner(user_id uuid PRIMARY KEY,active boolean DEFAULT true,created_at timestamptz DEFAULT now());
CREATE TABLE public.store_products(code text PRIMARY KEY,name text NOT NULL,active boolean DEFAULT true);
CREATE TABLE public.store_settings(key text PRIMARY KEY,value jsonb);
INSERT INTO public.store_settings VALUES ('catalog_status','{"mode":"open","enabled":true}'),('store_status','{"mode":"closed","enabled":false,"accepting_orders":false}');
CREATE TABLE public.artessencia_shop_event_requests(
 request_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL,
 customer_name text NOT NULL,phone text,email text,event_type text,event_date date,
 unidade_qty integer,products jsonb NOT NULL DEFAULT '[]',personalization jsonb NOT NULL DEFAULT '{}',
 notes text,status text NOT NULL DEFAULT 'new',created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.artessencia_shop_event_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY owner_only ON public.artessencia_shop_event_requests FOR ALL TO authenticated
 USING (auth.uid()=user_id) WITH CHECK (auth.uid()=user_id);
GRANT USAGE ON SCHEMA auth TO authenticated;
GRANT SELECT ON public.artessencia_shop_event_requests TO authenticated;
INSERT INTO public.store_owner(user_id) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
INSERT INTO public.store_products(code,name) VALUES ('AE-TEST-001','Vela de ensaio');
CREATE FUNCTION public.store_public_catalog_v1() RETURNS jsonb LANGUAGE sql STABLE AS $catalog_fixture$
 SELECT '{"products":[{"code":"AE-TEST-001","name":"Vela de ensaio","price_direct":8.5,"customizable":true,"personalization":{"colors":{"max":2,"palette":[{"name":"Bege"},{"name":"Branco"}]},"fragrance":{"enabled":true,"options":["Baunilha","Lavanda"]},"pricing":{"mode":"fixed"}}},{"code":"AE-TEST-002","name":"Base","price_direct":4,"personalization":{"pricing":{"mode":"fixed"}}}]}'::jsonb
$catalog_fixture$;
\i migrations/catalog_contact_requests_v1.sql
BEGIN;
SET ROLE anon;
SELECT set_config('test.request_id', public.catalog_submit_contact_request_v1(
 '{"name":"Cliente Sintético","phone":"912345678","email":"teste@example.invalid",
 "message":"Gostaria de informações sobre esta vela.","kind":"information",
 "product_ref":"AE-TEST-001","client_request_id":"11111111-1111-4111-8111-111111111111",
 "privacy_consent":true,"website":""}'::jsonb)::text,true);
DO $$
DECLARE again uuid; denied boolean:=false; rejected boolean:=false; err text;
BEGIN
 again:=public.catalog_submit_contact_request_v1(
 '{"name":"Cliente Sintético","phone":"912345678","email":"teste@example.invalid",
 "message":"Gostaria de informações sobre esta vela.","kind":"information",
 "product_ref":"AE-TEST-001","client_request_id":"11111111-1111-4111-8111-111111111111",
 "privacy_consent":true,"website":""}'::jsonb);
 IF again::text<>current_setting('test.request_id') THEN RAISE EXCEPTION 'Non-idempotent request';END IF;
 BEGIN
  PERFORM count(*) FROM public.artessencia_shop_event_requests;
 EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Anonymous request can read private contacts';END IF;
 BEGIN
  PERFORM public.catalog_submit_contact_request_v1(jsonb_build_object(
   'message',repeat('x',6000),'privacy_consent',true));
 EXCEPTION WHEN OTHERS THEN
  rejected:=true;
  GET STACKED DIAGNOSTICS err=MESSAGE_TEXT; END;
 IF NOT rejected OR err<>'Pedido demasiado extenso' THEN
  RAISE EXCEPTION 'Size limit not enforced: %',err; END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
 IF (SELECT count(*) FROM public.artessencia_shop_event_requests)<>1 THEN
  RAISE EXCEPTION 'Duplicate request inserted';END IF;
 IF NOT EXISTS(
  SELECT 1 FROM public.artessencia_shop_event_requests
  WHERE request_id=current_setting('test.request_id')::uuid
   AND status='new' AND personalization->>'request_kind'='catalog_contact'
   AND products @> '["AE-TEST-001 — Vela de ensaio"]'::jsonb
 ) THEN RAISE EXCEPTION 'Persisted payload invalid';END IF;
END $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
DO $$ BEGIN
 IF (SELECT count(*) FROM public.artessencia_shop_event_requests)<>1 THEN
  RAISE EXCEPTION 'Owner cannot read contact'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
DO $$ BEGIN
 IF (SELECT count(*) FROM public.artessencia_shop_event_requests)<>0 THEN
  RAISE EXCEPTION 'Cross-account read'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
\echo 'PASS: public RPC, deduplication, data persistence and RLS'

-- Confirmation transaction: same disposable database; no production credentials.
CREATE TABLE public.artessencia_v1_orders(
 id uuid PRIMARY KEY,user_id uuid NOT NULL,client_id uuid,status text,order_date date,
 due_at timestamptz,subtotal numeric,total numeric,notes text,data jsonb);
ALTER TABLE public.artessencia_v1_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_orders ON public.artessencia_v1_orders TO authenticated
 USING(auth.uid()=user_id) WITH CHECK(auth.uid()=user_id);
GRANT SELECT,INSERT,UPDATE ON public.artessencia_v1_orders TO authenticated;
GRANT UPDATE ON public.artessencia_shop_event_requests TO authenticated;
\i sql/catalog_order_confirmation_once_v1.sql
BEGIN;
SET ROLE anon;
SELECT set_config('test.order_request_id', public.catalog_submit_contact_request_v1(
 '{"name":"Cliente Sintético","phone":"912345679","message":"Pretendo encomendar duas velas.","kind":"order","product_ref":"AE-TEST-001","client_request_id":"22222222-2222-4222-8222-222222222222","privacy_consent":true,"website":""}'::jsonb)::text,true);
DO $$ DECLARE denied boolean:=false; BEGIN
 BEGIN PERFORM public.artessencia_confirm_catalog_order_v1(current_setting('test.order_request_id')::uuid,'{}'); 
 EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Anonymous confirmation allowed'; END IF;
END $$;
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
DO $$ DECLARE denied boolean:=false; BEGIN
 BEGIN PERFORM public.artessencia_confirm_catalog_order_v1(current_setting('test.order_request_id')::uuid,'{}');
 EXCEPTION WHEN raise_exception THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Cross-account confirmation allowed'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
DO $$
DECLARE
 req uuid:=current_setting('test.order_request_id')::uuid;
 p jsonb:=jsonb_build_object('id','AS-2026-9001','delivery',current_date+7,'payment','MB Way','notes','Notas sintéticas',
 'items',jsonb_build_array(jsonb_build_object('code','AE-TEST-001','name','Vela de ensaio','qty',2,'price',8.5,'color','Bege','fragrance','Baunilha')));
 first_order jsonb; repeated jsonb; denied boolean:=false;
BEGIN
 BEGIN PERFORM public.artessencia_confirm_catalog_order_v1(req,p||jsonb_build_object('items','[]'::jsonb));
 EXCEPTION WHEN raise_exception THEN denied:=true; END;
 IF NOT denied OR EXISTS(SELECT 1 FROM public.artessencia_v1_orders) THEN RAISE EXCEPTION 'Invalid order created'; END IF;
 first_order:=public.artessencia_confirm_catalog_order_v1(req,p);
 repeated:=public.artessencia_confirm_catalog_order_v1(req,p||'{"id":"AS-2026-9002"}'::jsonb);
 IF first_order->'order' IS DISTINCT FROM repeated->'order' OR repeated->>'reused'<>'true' THEN RAISE EXCEPTION 'Duplicate or inconsistent response'; END IF;
 IF (SELECT count(*) FROM public.artessencia_v1_orders)<>1 THEN RAISE EXCEPTION 'Duplicate order'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.artessencia_v1_orders WHERE total=17 AND status='Confirmada' AND data->>'paid'='0' AND data->>'sourceCatalogRequestId'=req::text AND data->'items'->0->>'fragrance'='Baunilha') THEN RAISE EXCEPTION 'Incorrect saved order'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.artessencia_shop_event_requests WHERE request_id=req AND status='converted' AND personalization->>'linked_order_id'='AS-2026-9001') THEN RAISE EXCEPTION 'Missing source link'; END IF;
 BEGIN INSERT INTO public.artessencia_v1_orders(id,user_id,data) VALUES(gen_random_uuid(),auth.uid(),jsonb_build_object('sourceCatalogRequestId',req)); 
 RAISE EXCEPTION 'Missing uniqueness guard'; EXCEPTION WHEN unique_violation THEN NULL; END;
END $$;
RESET ROLE;
ROLLBACK;
\echo 'PASS: owner-only confirmation, invalid payload rejection, order uniqueness, zero paid and linked request'

BEGIN;
SET ROLE anon;
DO $$
DECLARE p jsonb:='{"name":"Cliente Sintético","phone":"912345680","message":"Pretendo encomendar três velas.","kind":"order","product_ref":"AE-TEST-001","client_request_id":"33333333-3333-4333-8333-333333333333","privacy_consent":true,"website":"","requested_order":{"version":1,"quantity":3,"colors":["Bege","Branco"],"fragrance":"Baunilha","price_mode":"fixed","unit_price":8.5}}';
 bad jsonb; blocked boolean;
BEGIN
 FOR bad IN SELECT value FROM jsonb_array_elements('[{"quantity":0},{"quantity":2.5},{"colors":["Cor inexistente"]},{"colors":["Bege","Bege"]},{"fragrance":"Inexistente"},{"unit_price":0.01}]') LOOP
  blocked:=false;
  BEGIN PERFORM public.catalog_submit_contact_request_v1(jsonb_set(p,'{requested_order}',(p->'requested_order')||bad)); EXCEPTION WHEN raise_exception THEN blocked:=true; END;
  IF NOT blocked THEN RAISE EXCEPTION 'Invalid customer order accepted: %',bad; END IF;
 END LOOP;
 PERFORM set_config('test.structured_request',public.catalog_submit_contact_request_v1(p)::text,true);
 IF public.catalog_submit_contact_request_v1(p)::text<>current_setting('test.structured_request') THEN RAISE EXCEPTION 'Structured request duplicated'; END IF;
END $$;
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
DO $$
DECLARE req uuid:=current_setting('test.structured_request')::uuid;
 item jsonb:='{"code":"AE-TEST-001","name":"Vela de ensaio","qty":3,"price":8.5,"color":"Bege, Branco","fragrance":"Baunilha"}';
 p jsonb:=jsonb_build_object('id','AS-2026-9003','delivery',current_date+7,'payment','MB Way','notes','Ensaio');
 bad jsonb; blocked boolean; confirmed jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.artessencia_shop_event_requests WHERE request_id=req AND unidade_qty=3 AND personalization->'requested_order'->'colors'='["Bege","Branco"]'::jsonb AND personalization->'requested_order'->>'fragrance'='Baunilha' AND personalization->'requested_order'->'unit_price'='8.5'::jsonb) THEN RAISE EXCEPTION 'Original customer selections not persisted'; END IF;
 FOR bad IN SELECT value FROM jsonb_array_elements('[{"qty":2},{"price":9},{"color":"Branco"},{"fragrance":"Lavanda"},{"code":"OTHER"}]') LOOP
  blocked:=false;
  BEGIN PERFORM public.artessencia_confirm_catalog_order_v1(req,p||jsonb_build_object('items',jsonb_build_array(item||bad))); EXCEPTION WHEN raise_exception THEN blocked:=true; END;
  IF NOT blocked THEN RAISE EXCEPTION 'Changed customer order confirmed: %',bad; END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM public.artessencia_v1_orders) THEN RAISE EXCEPTION 'Rejected confirmation created an order'; END IF;
 confirmed:=public.artessencia_confirm_catalog_order_v1(req,p||jsonb_build_object('items',jsonb_build_array(item)));
 IF (confirmed#>>'{order,total}')::numeric IS DISTINCT FROM 25.5 THEN RAISE EXCEPTION 'Incorrect total';END IF;
 IF confirmed#>>'{order,requestedCatalogOrder,fragrance}' IS DISTINCT FROM 'Baunilha' OR confirmed#>>'{order,items,0,color}' IS DISTINCT FROM 'Bege, Branco' THEN RAISE EXCEPTION 'Original preferences lost';END IF;
END $$;
RESET ROLE;
ROLLBACK;
\echo 'PASS: structured customer order preserved, price and variants verified, changes rejected'

BEGIN;
SET ROLE anon;
DO $$
DECLARE
 line jsonb:='{"version":1,"product_ref":"AE-TEST-001","quantity":2,"colors":["Bege"],"fragrance":"Baunilha","price_mode":"fixed","unit_price":8.5}';
 payload jsonb:='{"kind":"order","name":"Ensaio multiartigo","phone":"912345681","message":"Encomenda de ensaio isolado","privacy_consent":true,"client_request_id":"41111111-1111-4111-8111-111111111111"}';
 req uuid;
BEGIN
 payload:=payload||jsonb_build_object('requested_order',jsonb_build_object('version',2,'items',jsonb_build_array(line,line||'{"quantity":1,"fragrance":"Lavanda"}'::jsonb,line||'{"product_ref":"AE-TEST-002","quantity":1,"colors":[],"fragrance":"","unit_price":4}'::jsonb)));
 req:=public.catalog_submit_contact_request_v1(payload);
 IF public.catalog_submit_contact_request_v1(payload)<>req THEN RAISE EXCEPTION 'Pedido duplicado'; END IF;
 PERFORM set_config('test.cart_request',req::text,true);
END $$;
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
DO $$
DECLARE req uuid:=current_setting('test.cart_request')::uuid;
 item jsonb:='{"code":"AE-TEST-001","name":"Vela","qty":2,"price":8.5,"color":"Bege","fragrance":"Baunilha"}';
 payload jsonb:=jsonb_build_object('id','AS-2026-9004','delivery',current_date+7,'payment','MB Way');
 second_item jsonb:=item||'{"qty":1,"fragrance":"Lavanda"}'::jsonb;
 invalid jsonb; blocked boolean; result jsonb;
BEGIN
 FOR invalid IN SELECT value FROM jsonb_array_elements(jsonb_build_array(jsonb_build_array(item),jsonb_build_array(second_item,item),jsonb_build_array(item,item))) LOOP
  blocked:=false;
  BEGIN PERFORM public.artessencia_confirm_catalog_order_v1(req,payload||jsonb_build_object('items',invalid));
  EXCEPTION WHEN raise_exception THEN blocked:=true;END;
  IF NOT blocked THEN RAISE EXCEPTION 'Linhas alteradas aceites';END IF;
 END LOOP;
 payload:=payload||jsonb_build_object('items',jsonb_build_array(item,second_item,item||'{"code":"AE-TEST-002","name":"Base","qty":1,"price":4,"color":"","fragrance":""}'::jsonb));
 result:=public.artessencia_confirm_catalog_order_v1(req,payload);
 IF result#>'{order,items}' IS DISTINCT FROM payload->'items' OR (result#>>'{order,total}')::numeric IS DISTINCT FROM 29.5 THEN RAISE EXCEPTION 'Encomenda incompleta';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.artessencia_shop_event_requests WHERE request_id=req AND status='converted') THEN RAISE EXCEPTION 'Pedido por converter';END IF;
 IF public.artessencia_confirm_catalog_order_v1(req,payload)->>'reused' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Conversão duplicada';END IF;
END $$;
RESET ROLE;
ROLLBACK;

\i sql/catalog_submit_order_v2.sql
BEGIN;
SET ROLE anon;
DO $date_test$
DECLARE
 p jsonb:=jsonb_build_object('kind','order','name','Ensaio data','phone','912345682','message','Encomenda de ensaio isolado','privacy_consent',true,'client_request_id','51111111-1111-4111-8111-111111111111','requested_order',jsonb_build_object('version',2,'items',jsonb_build_array('{"version":1,"product_ref":"AE-TEST-001","quantity":2,"colors":["Bege"],"fragrance":"Baunilha","price_mode":"fixed","unit_price":8.5}'::jsonb)));
 d date:=(now() at time zone 'Europe/Lisbon')::date+7;
 bad text; blocked boolean; req uuid;
BEGIN
 FOREACH bad IN ARRAY ARRAY['','2026-02-30','not-a-date',((now() at time zone 'Europe/Lisbon')::date-1)::text] LOOP
  blocked:=false;
  BEGIN PERFORM public.catalog_submit_order_v2(p||jsonb_build_object('delivery_date',bad)); EXCEPTION WHEN raise_exception THEN blocked:=true; END;
  IF NOT blocked THEN RAISE EXCEPTION 'Invalid date accepted: %',bad; END IF;
 END LOOP;
 req:=public.catalog_submit_order_v2(p||jsonb_build_object('delivery_date',d));
 IF public.catalog_submit_order_v2(p||jsonb_build_object('delivery_date',d))<>req THEN RAISE EXCEPTION 'Duplicate date order'; END IF;
 PERFORM set_config('test.date_request',req::text,true);
END $date_test$;
RESET ROLE;
DO $persist$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.artessencia_shop_event_requests WHERE request_id=current_setting('test.date_request')::uuid AND event_date=(now() at time zone 'Europe/Lisbon')::date+7 AND personalization->>'requested_delivery_date'=event_date::text AND status='new') THEN RAISE EXCEPTION 'Requested date not persisted'; END IF;
END $persist$;
ROLLBACK;
\echo 'PASS: mandatory date, invalid dates, retry and persistence'

BEGIN;
SET ROLE anon;
DO $lead_time$
DECLARE
 n int; days int; blocked boolean; req uuid; err text;
 today date:=(now() at time zone 'Europe/Lisbon')::date;
 line jsonb:='{"version":1,"product_ref":"AE-TEST-001","quantity":1,"colors":["Bege"],"fragrance":"Baunilha","price_mode":"fixed","unit_price":8.5}';
 p jsonb;
BEGIN
 FOREACH n IN ARRAY ARRAY[1,4,5,10,11,25] LOOP
  days:=CASE WHEN n<=4 THEN 2 WHEN n<=10 THEN 6 ELSE 7 END;
  p:=jsonb_build_object('kind','order','name','Ensaio prazo','phone','913000'||lpad(n::text,3,'0'),'message','Encomenda de ensaio isolado','privacy_consent',true,'client_request_id',gen_random_uuid(),'requested_order',jsonb_build_object('version',2,'items',CASE WHEN n=1 THEN jsonb_build_array(line) ELSE jsonb_build_array(line,line||jsonb_build_object('quantity',n-1)) END));
  blocked:=false;
  BEGIN
   PERFORM public.catalog_submit_order_v2(p||jsonb_build_object('delivery_date',today+days-1));
  EXCEPTION WHEN raise_exception THEN
   GET STACKED DIAGNOSTICS err=MESSAGE_TEXT;
   IF err NOT LIKE 'A data pretendida não respeita a antecedência mínima%' THEN RAISE; END IF;
   blocked:=true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Premature date accepted for % units',n; END IF;
  req:=public.catalog_submit_order_v2(p||jsonb_build_object('delivery_date',today+days));
  IF req IS NULL THEN RAISE EXCEPTION 'Missing request for % units',n; END IF;
  IF public.catalog_submit_order_v2(p||jsonb_build_object('delivery_date',today+days))<>req THEN RAISE EXCEPTION 'Duplicate retry for % units',n; END IF;
 END LOOP;
END $lead_time$;
RESET ROLE;
DO $check$
BEGIN
 IF (SELECT count(*) FROM public.artessencia_shop_event_requests)<>6 THEN RAISE EXCEPTION 'Incorrect lead time order count'; END IF;
 IF EXISTS(SELECT 1 FROM public.artessencia_shop_event_requests WHERE event_date<>(now() at time zone 'Europe/Lisbon')::date+(CASE WHEN unidade_qty<=4 THEN 2 WHEN unidade_qty<=10 THEN 6 ELSE 7 END)) THEN RAISE EXCEPTION 'Incorrect persisted minimum'; END IF;
END $check$;
ROLLBACK;
\echo 'PASS: lead time thresholds 1/4/5/10/11/25, summed units, invalid date rejection and retry'

-- Separate channel controls; new requests are blocked only by catalogue closure.
BEGIN;
DO $channel$
DECLARE
 state jsonb; shop jsonb; endpoint text; err text; blocked boolean;
 seq integer:=0; req uuid; payload jsonb;
 line jsonb:='{"version":1,"product_ref":"AE-TEST-001","quantity":1,"colors":["Bege"],"fragrance":"Baunilha","price_mode":"fixed","unit_price":8.5}';
BEGIN
 FOR shop IN SELECT value FROM jsonb_array_elements('[{"mode":"closed","enabled":false,"accepting_orders":false},{"mode":"updating","enabled":false,"accepting_orders":false},{"mode":"open","enabled":true,"accepting_orders":true}]') LOOP
  UPDATE public.store_settings SET value=shop WHERE key='store_status';
  FOR state IN SELECT value FROM jsonb_array_elements('[{"mode":"open","enabled":true},{"mode":"updating","enabled":true},{"mode":"closed","enabled":true},{"mode":"open","enabled":false},{"mode":"closed","enabled":false}]') LOOP
   UPDATE public.store_settings SET value=state WHERE key='catalog_status';
   FOREACH endpoint IN ARRAY ARRAY['catalog_submit_order_v2','catalog_submit_contact_request_v1'] LOOP
    seq:=seq+1;
    payload:=jsonb_build_object('kind','order','name','Ensaio estado canal','phone','914000'||lpad(seq::text,3,'0'),'message','Encomenda de ensaio isolado','privacy_consent',true,'client_request_id',gen_random_uuid(),'delivery_date',(now() at time zone 'Europe/Lisbon')::date+7,'requested_order',jsonb_build_object('version',2,'items',jsonb_build_array(line)));
    blocked:=false; req:=null;
    BEGIN
     EXECUTE 'SELECT public.'||quote_ident(endpoint)||'($1)' INTO req USING payload;
    EXCEPTION WHEN raise_exception THEN
     GET STACKED DIAGNOSTICS err=MESSAGE_TEXT;
     IF err<>'Catálogo temporariamente fechado a novas encomendas' THEN RAISE; END IF;
     blocked:=true;
    END;
    IF blocked IS DISTINCT FROM (state->>'mode'='closed' OR state->'enabled'='false'::jsonb) THEN
     RAISE EXCEPTION 'Incorrect channel guard: % / % / %',endpoint,state,shop;
    END IF;
    IF NOT blocked THEN
     IF req IS NULL THEN RAISE EXCEPTION 'Missing request'; END IF;
     UPDATE public.store_settings SET value='{"mode":"closed","enabled":false}' WHERE key='catalog_status';
     IF endpoint='catalog_submit_order_v2' THEN
      IF public.catalog_submit_order_v2(payload)<>req THEN RAISE EXCEPTION 'Retry lost after closure'; END IF;
     ELSE
      IF public.catalog_submit_contact_request_v1(payload)<>req THEN RAISE EXCEPTION 'Legacy retry lost after closure'; END IF;
     END IF;
     UPDATE public.store_settings SET value=state WHERE key='catalog_status';
    END IF;
   END LOOP;
  END LOOP;
 END LOOP;
 IF (SELECT count(*) FROM public.artessencia_shop_event_requests)<>12 THEN RAISE EXCEPTION 'Incorrect count of accepted requests'; END IF;
END $channel$;
-- The closed catalogue does not block a general contact.
SET ROLE anon;
SELECT public.catalog_submit_contact_request_v1(jsonb_build_object('kind','general','name','Ensaio contacto','phone','914999999','message','Pedido de informação sintético','privacy_consent',true,'client_request_id',gen_random_uuid()));
RESET ROLE;
ROLLBACK;
\echo 'PASS: 30 channel combinations, retries after closure and independent information contact'

\i tests/catalog-requested-delivery-ci.sql
