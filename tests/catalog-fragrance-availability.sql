do $test$
declare s jsonb:='{"settings":{"manualFragranceLibraryV1":[{"id":"A","name":"Maçã & Canela","catalogMinimumUnitsV1":30000,"movements":[{"type":"correction","delta":30000}]},{"id":"B","name":"Maçã & Canela","catalogMinimumUnitsV1":30000,"movements":[{"type":"correction","delta":10000}]}]},"stock":[{"name":"Fragrância","unit":"ml"}],"productRecipes":{"C":[{"item":"Fragrância","qty":15}]},"productionRuns":[]}'::jsonb;
 orders jsonb:='[{"id":"O1","status":"Confirmada","items":[{"code":"C","qty":1,"fragranceSelectionV1":[{"id":"A","qty":1,"quantityPerUnit":15,"unit":"ml"}]}]}]';
 empty_orders jsonb:='[]'; t jsonb;
begin
 if not public.artessencia_catalog_fragrance_available_v1(s,empty_orders,'C','A',2) then raise exception 'AT_LIMIT';end if;
 if public.artessencia_catalog_fragrance_available_v1(s,empty_orders,'C','A',3) then raise exception 'EXCESS_QUANTITY';end if;
 if public.artessencia_catalog_fragrance_available_v1(s,empty_orders,'C','B',1) then raise exception 'DISTINCT_REFERENCE_BELOW_LIMIT';end if;
 t:=jsonb_set(s,'{settings,manualFragranceLibraryV1,1,movements}', '[{"type":"correction","delta":10000},{"type":"refill","delta":20000}]');
 if not public.artessencia_catalog_fragrance_available_v1(t,empty_orders,'C','B',1) then raise exception 'REFILL_AT_LIMIT';end if;
 if public.artessencia_catalog_fragrance_available_v1(s,orders,'C','A',1) then raise exception 'COMMITMENT_NOT_DEDUCTED';end if;
 if public.artessencia_catalog_fragrance_usable_v1(s,orders,'A') is distinct from 15000::numeric then raise exception 'COMMITMENT_AMOUNT';end if;
 t:=jsonb_set(s,'{productionRuns}','[{"id":"R1","orders":["O1"]}]');
 if not public.artessencia_catalog_fragrance_available_v1(t,orders,'C','A',2) then raise exception 'DOUBLE_DEDUCTION';end if;
 t:=jsonb_set(s,'{settings,manualFragranceLibraryV1,0,movements}','[{"type":"capacity","delta":0}]');
 if public.artessencia_catalog_fragrance_available_v1(t,empty_orders,'C','A',1) then raise exception 'UNKNOWN_BALANCE';end if;
 t:=jsonb_set(s,'{stock,0,unit}','"g"');
 if public.artessencia_catalog_fragrance_available_v1(t,empty_orders,'C','A',1) then raise exception 'UNKNOWN_DENSITY';end if;
 t:=jsonb_set(s,'{settings,manualFragranceLibraryV1,0,archived}','true');
 if public.artessencia_catalog_fragrance_available_v1(t,empty_orders,'C','A',1) then raise exception 'ARCHIVED';end if;
 t:=jsonb_set(s,'{settings,manualFragranceLibraryV1,0,catalogMinimumUnitsV1}','null');
 if public.artessencia_catalog_fragrance_available_v1(t,empty_orders,'C','A',1) then raise exception 'UNCONFIGURED_MINIMUM';end if;
 if public.artessencia_catalog_fragrance_available_v1(s,'[{"id":"O2","status":"Confirmada","items":[{"code":"C","qty":1}]}]','C','A',1) then raise exception 'UNKNOWN_COMMITMENT';end if;
 if not public.artessencia_catalog_fragrance_available_v1(s,jsonb_set(orders,'{0,status}','"Cancelado"'),'C','A',2) then raise exception 'CANCELLED_COMMITMENT';end if;
end $test$;
select 'PASS 13 fragrance availability scenarios' as result;
