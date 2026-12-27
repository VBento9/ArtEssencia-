-- Aplicar numa transação após catalog_bag_sizes_v1.sql. Sem alteração de dados.
-- Recuo antes de usar os novos campos: na mesma transação, definir
-- SET LOCAL artessencia.undo_bag_profiles_v2 = 'on' e executar este ficheiro.
-- Depois de gravar pesos ou ligações, manter as funções ao recuar a interface.
set local lock_timeout='5s';

do $profiles$
declare
 undo boolean:=coalesce(current_setting('artessencia.undo_bag_profiles_v2',true),'')='on';
 item record; fn regproc; original text; revised text; previous text; replacement text;
begin
 if undo then
  lock table ae_promo_private.catalog_extras_config_v1 in share row exclusive mode;
  if exists(select from ae_promo_private.catalog_extras_config_v1 c
            cross join lateral jsonb_array_elements(c.config->'bag_boxes') b
            where b ?| array['weights','stock_ref'])
  then raise exception 'BAG_PROFILES_IN_USE';end if;
 end if;

 -- Só modificar as definições validadas. CREATE OR REPLACE preserva os privilégios
 -- e não cria uma segunda rotina para o cesto ou a confirmação da encomenda.
 for item in select * from (values
 ('ae_promo_private.catalog_bag_validate_v1', '755f5c0bc7ba0886511741d1840d838a',
 $old$  if b-array['id','name','refs','w','d','h','g']<>'{}'::jsonb$old$,
 $new$  if b?'weights' then
   if jsonb_typeof(b->'weights') is distinct from 'object' then raise exception 'EXTRAS_INVALID';end if;
   if exists(select from jsonb_each(b->'weights') wt
       where (b->'refs' ? wt.key) is not true
          or jsonb_typeof(wt.value) is distinct from 'number'
          or wt.value::text !~ '^([1-9][0-9]{0,4}|100000)$')
   then raise exception 'EXTRAS_INVALID';end if;
  end if;
  if b?'stock_ref' and (jsonb_typeof(b->'stock_ref') is distinct from 'string'
     or length(b->>'stock_ref') not between 1 and 200
     or btrim(b->>'stock_ref')<>b->>'stock_ref' or (b->>'stock_ref')~'[[:cntrl:]]')
  then raise exception 'EXTRAS_INVALID';end if;
  if b-array['id','name','refs','w','d','h','g','weights','stock_ref']<>'{}'::jsonb$new$),

 ('ae_promo_private.catalog_bag_plans_v1', 'f93bf6a84afa9d4df7b92ff0478cfe92',
 $old$     select (jsonb_agg(v)->0) b from jsonb_array_elements(p_config->'bag_boxes') t(v)$old$,
 $new$     -- Aplicar o peso antes de agrupar. A mesma caixa pode exigir dois
     -- tamanhos de saco individual e a carga conjunta soma cada unidade.
     select (jsonb_agg(jsonb_set(v-array['weights','stock_ref'],'{g}',
                    coalesce(v->'weights'->a.ref,v->'g')))->0) b
     from jsonb_array_elements(p_config->'bag_boxes') t(v)$new$),

 ('public.catalog_extras_save_v1', '1ac01f3977b9f0a7011da524b432197c',
 $old$ if jsonb_typeof(p_config) is distinct from 'object' or octet_length(p_config::text)>90000$old$,
 $new$ if jsonb_typeof(p_config) is distinct from 'object'
    or (p_config?'bag_boxes' and jsonb_typeof(p_config->'bag_boxes') is distinct from 'array')
 then raise exception 'EXTRAS_INVALID';end if;
 -- O marcador é do editor. Não fica no perfil nem é exposto no Catálogo.
 if p_config?'bag_profiles_version' then
  if p_config->'bag_profiles_version' is distinct from '2'::jsonb then raise exception 'EXTRAS_INVALID';end if;
  p_config:=p_config-'bag_profiles_version';
 elsif exists(select from ae_promo_private.catalog_extras_config_v1 c
              cross join lateral jsonb_array_elements(c.config->'bag_boxes') b
              where c.user_id=u and b ?| array['weights','stock_ref'])
    or exists(select from jsonb_array_elements(p_config->'bag_boxes') b where b ?| array['weights','stock_ref'])
 then raise exception 'EXTRAS_CHANGED';end if;
 if jsonb_typeof(p_config) is distinct from 'object' or octet_length(p_config::text)>90000$new$)
 ) changes(routine,original_hash,old_part,new_part)
 loop
  fn:=item.routine::regproc;
  original:=pg_get_functiondef(fn);
  previous:=case when undo then item.new_part else item.old_part end;
  replacement:=case when undo then item.old_part else item.new_part end;
  revised:=replace(original,previous,replacement);
  if revised=original or md5(case when undo then revised else original end) is distinct from item.original_hash
  then raise exception 'REVIEW_BAG_FUNCTION: %',item.routine;end if;
  execute revised;
  if pg_get_functiondef(fn) is distinct from revised then raise exception 'REVIEW_INSTALLED_FUNCTION: %',item.routine;end if;
 end loop;
end $profiles$;
