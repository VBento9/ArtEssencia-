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

