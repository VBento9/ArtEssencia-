-- Amend only the canonical gift builder before the reservation snapshot is finalized.
-- Keep the existing function identity, privileges, locking and financial guard.
do $migration$
declare
 definition text:=pg_get_functiondef('ae_promo_private.commit_pos_v2(bigint,jsonb,text)'::regprocedure);
 anchor text:=$anchor$  gift:=public.artessencia_fifo_gift_line_v20261202(gift,fifo);$anchor$;
 replacement text:=$replacement$  gift:=public.artessencia_fifo_gift_line_v20261202(gift,fifo);
  if p_order?'fragranceGiftV1' then
   if p_order->'fragranceContractV1' is distinct from 'true'::jsonb
      or p_order#>>'{fragranceGiftV1,code}' is distinct from gift->>'code'
      or p_order#>'{fragranceGiftV1,qty}' is distinct from gift->'qty'
   then raise exception 'FRAGRANCE_GIFT_CONTRACT_MISMATCH';end if;
   gift:=gift||jsonb_build_object(
     'fragranceLibraryPolicyV1',p_order#>'{fragranceGiftV1,fragranceLibraryPolicyV1}',
     'fragranceSelectionV1',p_order#>'{fragranceGiftV1,fragranceSelectionV1}');
  end if;$replacement$;
begin
 if strpos(definition,replacement)>0 then return;end if;
 if array_length(string_to_array(definition,anchor),1)<>2 then
  raise exception 'Unexpected promotional POS function definition';
 end if;
 execute replace(definition,anchor,replacement);
end
$migration$;

-- Preserve the payment, FIFO and campaign writers in the same transaction.
create or replace function public.artessencia_commit_fragrance_sale_v1(p_revision bigint,p_order jsonb,p_device text)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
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
    update public.artessencia_v1_state set data=working where user_id=auth.uid() returning * into strict snapshot;
    receipt:=jsonb_set(receipt,'{state}',to_jsonb(snapshot));
  end if;
  return receipt;
end;
$fn$;
revoke all on function public.artessencia_commit_fragrance_sale_v1(bigint,jsonb,text) from public,anon;
grant execute on function public.artessencia_commit_fragrance_sale_v1(bigint,jsonb,text) to authenticated;
