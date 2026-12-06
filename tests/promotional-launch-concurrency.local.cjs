// Issue #320 — opt-in real PostgreSQL concurrency test. No remote database or credentials.
// Run as an unprivileged user: node tests/promotional-launch-concurrency.local.cjs
// Requires PostgreSQL binaries (initdb, pg_ctl, psql). PG_BINDIR may select their directory.
// Schema-only fixture from the isolated database; actual reward functions are loaded
// from the PR migrations. Not a complete Supabase clone; only fixed-discount paths.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const cp=require('node:child_process');
const root=path.resolve(__dirname,'..');
const fixture="create role anon;\ncreate role authenticated;\ncreate role service_role;\ncreate schema auth;\ncreate schema ae_promo_private;\ncreate schema artessencia_private;\ncreate table auth.users(id uuid primary key,email text);\ncreate function auth.uid() returns uuid language sql stable set search_path='' as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;\ncreate table public.store_owner (\nuser_id uuid not null,\nactive boolean default true not null,\ncreated_at timestamp with time zone default now() not null,\nPRIMARY KEY (user_id)\n);\ncreate table public.ae_promo_campaigns_v1 (\nid uuid default gen_random_uuid() not null,\nuser_id uuid not null,\ndata jsonb not null,\ncreated_at timestamp with time zone default now() not null,\nPRIMARY KEY (id),\nFOREIGN KEY (user_id) REFERENCES auth.users(id),\nUNIQUE (user_id, id)\n);\ncreate table public.ae_promo_codes_v1 (\ncode text not null,\nuser_id uuid not null,\ncampaign_id uuid not null,\nprize jsonb not null,\nexpires date not null,\nstate text default 'generated'::text not null,\norigin_order_id text,\ncustomer_id text,\nredemption_order_id text,\ncreated_at timestamp with time zone default now() not null,\nupdated_at timestamp with time zone default now() not null,\napplication jsonb,\norigin_customer_key text,\ndelivered_at timestamp with time zone,\nPRIMARY KEY (code),\nCHECK ((state = ANY (ARRAY['generated'::text, 'printed'::text, 'delivered'::text, 'reserved'::text, 'used'::text, 'expired'::text, 'void'::text]))),\nFOREIGN KEY (user_id, campaign_id) REFERENCES ae_promo_campaigns_v1(user_id, id)\n);\ncreate table public.ae_promo_events_v1 (\nid bigint generated always as identity not null,\nuser_id uuid not null,\ncode text,\ncampaign_id uuid not null,\naction text not null,\noperator_id uuid not null,\ndetails jsonb default '{}'::jsonb not null,\ncreated_at timestamp with time zone default now() not null,\nFOREIGN KEY (code) REFERENCES ae_promo_codes_v1(code),\nPRIMARY KEY (id)\n);\ncreate table public.artessencia_promo_codes (\nid uuid default gen_random_uuid() not null,\nowner_id uuid not null,\ncode text not null,\nlabel text,\ndiscount_type text not null,\ndiscount_value numeric not null,\nmax_discount numeric,\nmin_order numeric default 0 not null,\nfirst_purchase_only boolean default false not null,\nusage_limit integer,\nper_customer_limit integer default 1 not null,\nstarts_at timestamp with time zone,\nends_at timestamp with time zone,\nactive boolean default true not null,\ncreated_at timestamp with time zone default now() not null,\nupdated_at timestamp with time zone default now() not null,\nassigned_customer_key text,\nUNIQUE (owner_id, code),\nCHECK (((ends_at IS NULL) OR (starts_at IS NULL) OR (ends_at > starts_at))),\nCHECK ((discount_type = ANY (ARRAY['PERCENT'::text, 'FIXED'::text]))),\nCHECK ((discount_value > (0)::numeric)),\nCHECK (((max_discount IS NULL) OR (max_discount > (0)::numeric))),\nCHECK ((min_order >= (0)::numeric)),\nCHECK ((per_customer_limit > 0)),\nPRIMARY KEY (id),\nCHECK (((usage_limit IS NULL) OR (usage_limit > 0)))\n);\ncreate table public.artessencia_catalog_launch_config (\nowner_id uuid not null,\nenabled boolean default false not null,\nlabel text default 'Lançamento do Catálogo'::text not null,\ndiscount_type text default 'FIXED'::text not null,\ndiscount_value numeric default 3 not null,\nmax_discount numeric,\nmin_order numeric default 25 not null,\nvalidity_days integer default 60 not null,\nrequired_favorites integer default 3 not null,\nrequire_install boolean default true not null,\nrequire_share boolean default true not null,\nrequire_notifications boolean default true not null,\nstarts_at timestamp with time zone,\nends_at timestamp with time zone,\ncreated_at timestamp with time zone default now() not null,\nupdated_at timestamp with time zone default now() not null,\npublic_content jsonb default '{\"intro\": \"Completa o desafio de lançamento e recebe um código individual ArtEssencia para utilizares numa compra elegível.\", \"title\": \"Completa os 4 passos e recebe o teu código\", \"eyebrow\": \"DESAFIO DE LANÇAMENTO ARTESSENCIA\", \"codeText\": \"Guarda este código. Podes utilizá-lo numa compra direta ArtEssencia ou, quando disponível, na Loja Online.\", \"shareText\": \"Partilha o Catálogo ArtEssencia através do botão de partilha.\", \"conditions\": \"O código é individual, só pode ser reclamado uma vez e fica sujeito às condições da campanha.\", \"shareTitle\": \"Partilhar o Catálogo\", \"claimButton\": \"Reclamar o meu código\", \"installText\": \"Adiciona o Catálogo ArtEssencia ao ecrã principal e abre-o a partir daí.\", \"installTitle\": \"Instalar a app\", \"completedText\": \"Indica o teu telemóvel para receberes o teu código individual ArtEssencia.\", \"favoritesText\": \"Escolhe e guarda {count} artigos de que gostas.\", \"completedTitle\": \"Desafio concluído\", \"favoritesTitle\": \"Guardar {count} favoritos\", \"notificationsText\": \"Ativa as notificações para receberes novidades e lançamentos ArtEssencia.\", \"notificationsTitle\": \"Ativar notificações\"}'::jsonb not null,\nengine_campaign_id uuid,\nCHECK ((discount_type = ANY (ARRAY['FIXED'::text, 'PERCENT'::text]))),\nCHECK ((discount_value > (0)::numeric)),\nFOREIGN KEY (engine_campaign_id) REFERENCES ae_promo_campaigns_v1(id) ON DELETE RESTRICT,\nCHECK ((min_order >= (0)::numeric)),\nPRIMARY KEY (owner_id),\nCHECK (((required_favorites >= 1) AND (required_favorites <= 20))),\nCHECK (((validity_days >= 1) AND (validity_days <= 365)))\n);\ncreate table public.artessencia_catalog_launch_challenges (\nid uuid default gen_random_uuid() not null,\nowner_id uuid not null,\nvisitor_id uuid not null,\ninstalled boolean default false not null,\nshared boolean default false not null,\nfavorites_count integer default 0 not null,\nnotifications boolean default false not null,\ncompleted_at timestamp with time zone,\nclaimed_at timestamp with time zone,\ncustomer_phone text,\ncustomer_key text,\npromo_id uuid,\ncreated_at timestamp with time zone default now() not null,\nupdated_at timestamp with time zone default now() not null,\nengine_code text,\nFOREIGN KEY (engine_code) REFERENCES ae_promo_codes_v1(code) ON DELETE RESTRICT,\nUNIQUE (engine_code),\nCHECK ((favorites_count >= 0)),\nUNIQUE (owner_id, visitor_id),\nPRIMARY KEY (id),\nFOREIGN KEY (promo_id) REFERENCES artessencia_promo_codes(id) ON DELETE RESTRICT,\nCHECK (((promo_id IS NULL) OR (engine_code IS NULL)))\n);\ncreate table public.artessencia_shop_event_requests (\nuser_id uuid,\nrequest_id uuid default gen_random_uuid() not null,\nstatus text,\ncreated_at timestamp with time zone,\npersonalization jsonb,\ncustomer_name text,\nphone text,\nemail text,\nevent_type text,\nevent_date date,\nunidade_qty integer,\nproducts jsonb default '[]'::jsonb,\nnotes text,\nupdated_at timestamp with time zone default now(),\nguest_count integer,\npackaging text,\nPRIMARY KEY (request_id)\n);\ncreate table public.artessencia_v1_orders (\nuser_id uuid,\nid uuid not null,\nstatus text,\ntotal numeric,\ndata jsonb,\nclient_id uuid,\norder_date date,\ndue_at timestamp with time zone,\nsubtotal numeric,\nnotes text,\ncreated_at timestamp with time zone default now(),\nupdated_at timestamp with time zone default now(),\nPRIMARY KEY (id)\n);\ncreate table public.artessencia_v1_products (\nuser_id uuid,\nid uuid not null,\ndata jsonb,\nupdated_at timestamp with time zone default now(),\nname text default ''::text not null,\ncategory text,\nprice numeric(12,2) default 0 not null,\ncost numeric(12,2) default 0 not null,\nactive boolean default true not null,\ncreated_at timestamp with time zone default now() not null,\nPRIMARY KEY (id)\n);\ncreate table public.artessencia_v1_state (\nuser_id uuid not null,\ndata jsonb,\nrevision bigint,\nupdated_at timestamp with time zone,\ndevice_id text,\napp_version text,\nPRIMARY KEY (user_id)\n);\ncreate table artessencia_private.public_action_attempts (\nid bigint generated always as identity not null,\nscope text not null,\nactor_key text not null,\ncreated_at timestamp with time zone default now() not null,\nPRIMARY KEY (id)\n);\nCREATE OR REPLACE FUNCTION ae_promo_private.capture_origin()\n RETURNS trigger\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO ''\nAS $function$\ndeclare d jsonb; phone text;\nbegin\n if NEW.state='delivered' then\n  if OLD.delivered_at is not null then\n   if OLD.origin_order_id is distinct from NEW.origin_order_id then raise exception 'ORIGIN_ALREADY_LINKED';end if;\n   NEW.delivered_at:=OLD.delivered_at; NEW.origin_customer_key:=OLD.origin_customer_key; return NEW;\n  end if;\n  if OLD.origin_order_id is not null and OLD.origin_order_id is distinct from NEW.origin_order_id then raise exception 'ORIGIN_ALREADY_LINKED';end if;\n  if NEW.origin_order_id is not null then\n   begin\n    select data into strict d from public.artessencia_v1_orders where user_id=NEW.user_id and data->>'id'=NEW.origin_order_id;\n   exception when no_data_found then raise exception 'ORIGIN_ORDER_NOT_FOUND';when too_many_rows then raise exception 'ORIGIN_ORDER_AMBIGUOUS';end;\n   phone:=regexp_replace(coalesce(d->>'contact',''),'[^0-9]','','g');\n   if left(phone,2)='00' then phone:=substr(phone,3);end if;if length(phone)=9 then phone:='351'||phone;end if;\n   NEW.origin_customer_key:=case when phone<>'' then 'PHONE:'||phone when coalesce(d->>'clientId','')<>'' then 'ID:'||(d->>'clientId') else null end;\n  else\n   NEW.origin_customer_key:=null;\n  end if;\n  NEW.delivered_at:=clock_timestamp();\n end if;\n return NEW;\nend $function$\n;\nCREATE OR REPLACE FUNCTION artessencia_private.check_public_action_rate_v1(p_scope text, p_actor_key text, p_max integer, p_window interval)\n RETURNS boolean\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO 'artessencia_private', 'public', 'pg_temp'\nAS $function$\ndeclare\n  v_scope text:=nullif(trim(coalesce(p_scope,'')),'');\n  v_actor text:=nullif(trim(coalesce(p_actor_key,'')),'');\n  v_count integer;\nbegin\n  if v_scope is null or v_actor is null then return false; end if;\n  if p_max is null or p_max<1 then return false; end if;\n  if p_window is null or p_window<=interval '0 seconds' then return false; end if;\n\n  delete from artessencia_private.public_action_attempts\n   where created_at < now()-interval '24 hours';\n\n  perform pg_advisory_xact_lock(hashtext('ae-rate-'||v_scope||'-'||v_actor));\n\n  select count(*) into v_count\n  from artessencia_private.public_action_attempts\n  where scope=v_scope and actor_key=v_actor\n    and created_at>now()-p_window;\n\n  if v_count>=p_max then return false; end if;\n\n  insert into artessencia_private.public_action_attempts(scope,actor_key)\n  values(v_scope,v_actor);\n  return true;\nend\n$function$\n;\n";
const files=['20261206005609_launch_reward_engine_consolidated.sql','20261206010005_launch_reward_engine_cutover.sql'];
const migration=files.map(n=>fs.readFileSync(path.join(root,'supabase/migrations',n),'utf8')).join('\n');
const required=['ae_promo_private.launch_reward_guard_v1','ae_promo_private.checkout_v2','ae_promo_private.reserve_catalog_money_v1','ae_promo_private.guard_order','ae_promo_private.validate_launch_config_v1','ae_promo_private.guard_launch_config_v1','public.artessencia_catalog_launch_claim_v1'];
const definitions=required.map(name=>{
 const start=migration.indexOf('CREATE OR REPLACE FUNCTION '+name+'(');
 assert.ok(start>=0,'Missing '+name);
 const match=migration.slice(start).match(/^[\s\S]*?\$function\$\s*;/);
 assert.ok(match,'Incomplete '+name);
 return match[0];
}).join('\n');
const uid='00000000-0000-4000-8000-000000000221',cid='00000000-0000-4000-8000-000000000222';
const v=n=>'00000000-0000-4000-8000-000000000'+n;
const p=n=>'+351000000'+n;
const bin=process.env.PG_BINDIR||cp.execFileSync('pg_config',['--bindir'],{encoding:'utf8'}).trim();
for(const name of ['initdb','pg_ctl','psql'])fs.accessSync(path.join(bin,name),fs.constants.X_OK);
assert.notEqual(process.getuid?.(),0,'Run as an unprivileged user, not root.');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ae-promo-race-'));
const data=path.join(tmp,'db'),socket=path.join(tmp,'socket');
fs.mkdirSync(socket,{mode:0o700});
const port='55432';
const env={...process.env};
// Clear all inherited libpq settings, including credentials and service overrides.
for(const k of Object.keys(env))if(k.startsWith('PG'))delete env[k];
Object.assign(env,{PGHOST:socket,PGPORT:port,PGUSER:'postgres',PGDATABASE:'postgres',PGCONNECT_TIMEOUT:'3'});
const args=['-X','-qAt','-v','ON_ERROR_STOP=1','-h',socket,'-p',port,'-U','postgres','-d','postgres'];
function query(sql){
 return cp.execFileSync(path.join(bin,'psql'),args,{env,input:sql+'\n',encoding:'utf8',timeout:15000}).trim();
}
function session(label){
 const child=cp.spawn(path.join(bin,'psql'),args,{env:{...env,PGAPPNAME:label},stdio:['pipe','pipe','pipe']});
 let output='',errors='';
 child.stdout.on('data',d=>output+=d);
 child.stderr.on('data',d=>errors+=d);
 child.stdin.on('error',()=>{});
 const done=new Promise((resolve,reject)=>{
  child.on('error',reject);child.on('close',code=>resolve({code,output,errors}));
 });
 return {child,done,get output(){return output;},get errors(){return errors;}};
}
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(predicate,description){
 const deadline=Date.now()+7000;
 while(Date.now()<deadline){if(predicate())return;await delay(80);}
 throw Error('Timed out: '+description);
}
async function race(label,a,b,expected){
 const left=session('ae_race_a'),right=session('ae_race_b');
 try{
  left.child.stdin.write("begin; set local lock_timeout='10s'; set local statement_timeout='15s';\n"+a+";\n\\echo LOCK_HELD\n");
  await until(()=>left.output.includes('LOCK_HELD'),'first transaction: '+label+' '+left.errors);
  right.child.stdin.end("begin; set local lock_timeout='10s'; set local statement_timeout='15s';\n"+b+";\ncommit;\n");
  await until(()=>query("select exists(select 1 from pg_stat_activity b cross join pg_stat_activity a where b.application_name='ae_race_b' and a.application_name='ae_race_a' and a.pid=any(pg_blocking_pids(b.pid)));") === 't','observed lock: '+label+' '+right.errors);
  left.child.stdin.end('commit;\n');
  const [l,r]=await Promise.all([left.done,right.done]);
  assert.equal(l.code,0,l.errors);
  assert.notEqual(r.code,0,'Second operation unexpectedly succeeded: '+label);
  assert.ok(r.errors.includes(expected),r.errors);
  console.log('PASS (observed separate-session blocking): '+label);
 }finally{
  for(const s of [left,right])if(s.child.exitCode===null)s.child.kill('SIGTERM');
  await Promise.allSettled([left.done,right.done]);
 }
}
const claim=(n,phone)=>"set local role anon; select public.artessencia_catalog_launch_claim_v1('"+v(n)+"','"+phone+"')";
const checkout=(code,n)=>"select set_config('request.jwt.claim.sub','"+uid+"',true); select ae_promo_private.checkout_v2('"+code+"','"+v(n)+"','reserve',null)";
const catalog=(code,n,phone)=>"select ae_promo_private.reserve_catalog_money_v1('"+uid+"','"+v(n)+"','"+code+"','"+phone+"','[{\"price_mode\":\"fixed\",\"product_ref\":\"SYNTH\",\"quantity\":1,\"unit_price\":30}]')";
let started=false;
(async()=>{
 try{
  cp.execFileSync(path.join(bin,'initdb'),['-D',data,'-U','postgres','-A','trust','--no-locale'],{env,stdio:'pipe',timeout:60000});
  cp.execFileSync(path.join(bin,'pg_ctl'),['-D',data,'-l',path.join(tmp,'postgres.log'),'-o',"-c listen_addresses='' -c unix_socket_directories="+socket+" -c port="+port,'-w','start'],{env,timeout:30000});
  started=true;
  query(fixture+'\n'+definitions+`
  revoke all on function public.artessencia_catalog_launch_claim_v1(uuid,text) from public;
  grant execute on function public.artessencia_catalog_launch_claim_v1(uuid,text) to anon;
  create trigger ae_launch_config_guard_v1 before insert or update on public.artessencia_catalog_launch_config for each row execute function ae_promo_private.guard_launch_config_v1();
  create trigger ae_promo_capture_origin before update on public.ae_promo_codes_v1 for each row execute function ae_promo_private.capture_origin();
  create trigger ae_promo_order_guard before delete or update on public.artessencia_v1_orders for each row execute function ae_promo_private.guard_order();
  insert into auth.users(id,email) values ('${uid}','concurrency@example.invalid');
  insert into public.store_owner(user_id,active) values ('${uid}',true);
  insert into public.ae_promo_campaigns_v1(id,user_id,data) values ('${cid}','${uid}',jsonb_build_object('state','active','distribution','manual','start',current_date-1,'end',current_date+90,'perCustomer',1,'minimumCents',2500,'budgetCents',600,'quantity',10,'stackable',false,'eligibleProducts','[]'::jsonb,'prizes',jsonb_build_array(jsonb_build_object('kind','fixed','value',300,'costCents',0,'quantity',10))));
  insert into public.artessencia_catalog_launch_config(owner_id,enabled,validity_days,engine_campaign_id) values ('${uid}',true,60,'${cid}');
  insert into public.artessencia_catalog_launch_challenges(owner_id,visitor_id,completed_at) select '${uid}',x,now() from unnest(array[${[223,224,225,226].map(n=>"'"+v(n)+"'::uuid").join(',')}]) x;
  insert into public.artessencia_v1_orders(user_id,id,status,total,subtotal,data)
  select '${uid}',x,'Pedido',30,30,jsonb_build_object('id',x::text,'source','manual','contact',phone,'status','Pedido','subtotal',30,'total',30,'paid',0,'items',jsonb_build_array(jsonb_build_object('code','SYNTH','qty',1,'price',30))) from (values ('${v(227)}'::uuid,'${p(221)}'),('${v(228)}'::uuid,'${p(221)}'),('${v(229)}'::uuid,'${p(222)}')) t(x,phone);
  insert into public.artessencia_shop_event_requests(user_id,request_id,status,customer_name,phone,email,personalization) values ('${uid}','${v(230)}','new','Synthetic','${p(222)}','concurrency@example.invalid','{}');
  `);
  await race('same customer, different visitors',claim(223,p(221)),claim(224,p(221)),'reward already claimed');
  await race('last budget allocation',claim(225,p(222)),claim(226,p(223)),'launch campaign budget exhausted');
  const getCode=n=>query("select code from public.ae_promo_codes_v1 where prize->>'assignedCustomerKey'='PHONE:351000000"+n+"';");
  const a=getCode(221),b=getCode(222);
  assert.match(a,/^AE-LANC-[A-F0-9]+$/);assert.match(b,/^AE-LANC-[A-F0-9]+$/);
  await race('same code, two Backoffice orders',checkout(a,227),checkout(a,228),'CODE_UNAVAILABLE');
  await race('same code, Catalog versus Backoffice',catalog(b,230,p(222)),checkout(b,229),'CODE_UNAVAILABLE');
  const result=JSON.parse(query("select json_build_object('issued',count(*),'reserved',count(*) filter(where state='reserved'),'customers',count(distinct prize->>'assignedCustomerKey'),'committed',sum((prize->>'maxDiscountCents')::numeric)/100,'discount',sum((application->>'discount')::numeric)) from public.ae_promo_codes_v1;"));
  assert.deepEqual(result,{issued:2,reserved:2,customers:2,committed:6,discount:6});
  assert.equal(query("select count(*) from public.ae_promo_events_v1 where action='reserved';"),'2');
  assert.equal(query("select count(*) from public.artessencia_v1_orders where total=27;"),'1');
  console.log('PASS: 4 races, exactly 2 issued and reserved, EUR 6 maximum exposure, no duplicate reservation.');
  // Exercise an actual logical backup and restore, after rewards and reservations
  // exist. Both databases are in the private disposable Unix-socket cluster.
  // Never connect to a managed project or upload an archive.
  for(const name of ['pg_dump','pg_restore'])fs.accessSync(path.join(bin,name),fs.constants.X_OK);
  const archive=path.join(tmp,'synthetic-recovery.dump');
  const restoreDb='ae_restore_fixture';
  const restoredArgs=args.map((v,i)=>i===args.length-1?restoreDb:v);
  const restoredQuery=sql=>cp.execFileSync(path.join(bin,'psql'),restoredArgs,{env,input:sql+'\n',encoding:'utf8',timeout:15000}).trim();
  const tables=['auth.users','public.store_owner','public.ae_promo_campaigns_v1','public.ae_promo_codes_v1','public.ae_promo_events_v1','public.artessencia_catalog_launch_config','public.artessencia_catalog_launch_challenges','public.artessencia_shop_event_requests','public.artessencia_v1_orders','public.artessencia_v1_products','public.artessencia_v1_state','public.artessencia_promo_codes','artessencia_private.public_action_attempts'];
  // Canonical row content, including IDs, amounts, timestamps and JSON; no row values logged.
  const snapshotSql='select jsonb_build_object('+tables.map(t=>"'"+t+"',(select jsonb_build_object('count',count(*),'hash',md5(coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text)::text,'[]'))) from "+t+" t)").join(',')+');';
  const schemaSql=`select jsonb_build_object(
   'functions',(select jsonb_object_agg(n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')',md5(pg_get_functiondef(p.oid)||coalesce(p.proacl::text,''))) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('auth','ae_promo_private','artessencia_private','public')),
   'constraints',(select jsonb_agg(n.nspname||'.'||c.relname||':'||x.conname||':'||pg_get_constraintdef(x.oid) order by n.nspname,c.relname,x.conname) from pg_constraint x join pg_class c on c.oid=x.conrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('auth','public','artessencia_private')),
   'triggers',(select jsonb_agg(n.nspname||'.'||c.relname||':'||t.tgname||':'||pg_get_triggerdef(t.oid)||':'||t.tgenabled::text order by n.nspname,c.relname,t.tgname) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname in ('auth','public','artessencia_private')),
   'privileges',jsonb_build_array(has_function_privilege('anon','public.artessencia_catalog_launch_claim_v1(uuid,text)','EXECUTE'),has_function_privilege('anon','ae_promo_private.checkout_v2(text,uuid,text,jsonb)','EXECUTE')),
   'event_sequence',(select last_value from public.ae_promo_events_v1_id_seq));`;
  const before=JSON.parse(query(snapshotSql)),schemaBefore=JSON.parse(query(schemaSql));
  cp.execFileSync(path.join(bin,'pg_dump'),['-h',socket,'-p',port,'-U','postgres','-d','postgres','-Fc','-f',archive],{env,timeout:30000,stdio:'pipe'});
  assert.ok(fs.statSync(archive).size>0,'Backup archive is empty');
  query('create database '+restoreDb+';');
  cp.execFileSync(path.join(bin,'pg_restore'),['-h',socket,'-p',port,'-U','postgres','-d',restoreDb,'--exit-on-error','--single-transaction',archive],{env,timeout:30000,stdio:'pipe'});
  assert.deepEqual(JSON.parse(restoredQuery(snapshotSql)),before,'Restored rows differ from source');
  assert.deepEqual(JSON.parse(restoredQuery(schemaSql)),schemaBefore,'Restored schema or grants differ');
  assert.equal(restoredQuery("select count(*) from public.ae_promo_codes_v1 where state='reserved';"),'2');
  assert.equal(restoredQuery("select sum((application->>'discount')::numeric)=6::numeric from public.ae_promo_codes_v1;"),'t');
  assert.equal(restoredQuery("select count(*) from public.ae_promo_events_v1 where action='reserved';"),'2');
  // Verify a restored public RPC can replay an existing reward without creating a third one.
  const recovered=JSON.parse(restoredQuery("set role anon; select public.artessencia_catalog_launch_claim_v1('"+v(223)+"','"+p(221)+"');"));
  assert.equal(recovered.code,a);
  assert.equal(recovered.already_claimed,true);
  assert.equal(restoredQuery('select count(*) from public.ae_promo_codes_v1;'),'2');
  assert.deepEqual(JSON.parse(query(snapshotSql)),before,'Source database mutated during restore');
  console.log('PASS: actual pg_dump/pg_restore, 13 tables, functions, grants, constraints, triggers, event sequence, 2 reservations / EUR 6 and idempotent restored claim; source unchanged.');

 }finally{
  if(started)cp.execFileSync(path.join(bin,'pg_ctl'),['-D',data,'-m','immediate','-w','stop'],{env,timeout:20000});
  fs.rmSync(tmp,{recursive:true,force:true});
 }
})().catch(err=>{console.error(err);process.exitCode=1;});
