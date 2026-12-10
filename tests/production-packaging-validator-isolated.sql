-- Synthetic regression only. Replace public function with pg_temp for this transaction.
do $test$
declare
 s jsonb:='{"packaging":[{"name":"Original","capacity":6},{"name":"Alternative","capacity":6},{"name":"Small","capacity":3}],"stock":[{"name":"Original","qty":0,"unit":"un","unitCost":1},{"name":"Alternative","qty":4,"unit":"un","unitCost":2.55},{"name":"Small","qty":8,"unit":"un","unitCost":1}]}'::jsonb;
 o jsonb:='{"id":"ENS-PACK","box":"Original","boxes":2,"price":12,"boxCostSnapshot":1}'::jsonb;
 c jsonb:='{"orderId":"ENS-PACK","original":"Original","actual":"Alternative","qty":2,"confirmed":true}'::jsonb;
 a jsonb; v record; passed integer:=0;
begin
 a:=pg_temp.artessencia_validate_production_packaging_v1(s,o,c);
 if a->>'actual'<>'Alternative' or (a->>'totalCost')::numeric<>5.10 or (a->>'qty')::numeric<>2 then raise exception 'AUDIT_MISMATCH'; end if;
 passed:=passed+1;
 for v in select * from (values
 ('missing confirmation',s,o,c-'confirmed','INVALID_PACKAGING_CHOICE'),
 ('wrong order',s,o,c||'{"orderId":"OTHER"}','INVALID_PACKAGING_CHOICE'),
 ('wrong original',s,o,c||'{"original":"Other"}','INVALID_PACKAGING_CHOICE'),
 ('wrong quantity',s,o,c||'{"qty":1}','INVALID_PACKAGING_QUANTITY'),
 ('unknown alternative',s,o,c||'{"actual":"Unknown"}','ALTERNATIVE_PACKAGING_UNKNOWN'),
 ('small alternative',s,o,c||'{"actual":"Small"}','INCOMPATIBLE_PACKAGING_CAPACITY'),
 ('insufficient stock',jsonb_set(s,'{stock,1,qty}','1'),o,c,'INSUFFICIENT_ALTERNATIVE_STOCK'),
 ('wrong unit',jsonb_set(s,'{stock,1,unit}','"g"'),o,c,'INVALID_ALTERNATIVE_STOCK'),
 ('unknown cost',jsonb_set(s,'{stock,1,unitCost}','null'),o,c,'INVALID_ALTERNATIVE_STOCK'),
 ('duplicate stock',jsonb_set(s,'{stock}',(s->'stock')||jsonb_build_array(s#>'{stock,1}')),o,c,'INVALID_ALTERNATIVE_STOCK'),
 ('thematic order',s,o||'{"thematicBoxes":[{"id":"ENS"}]}',c,'THEMATIC_PACKAGING_REQUIRES_REVIEW')
 ) as cases(label,ss,oo,cc,expected) loop
  begin
   perform pg_temp.artessencia_validate_production_packaging_v1(v.ss,v.oo,v.cc);
   raise exception 'EXPECTED_REJECTION_NOT_RAISED: %',v.label;
  exception when others then
   if sqlerrm<>v.expected then raise exception 'CASE %: expected %, got %',v.label,v.expected,sqlerrm; end if;
  end;
  passed:=passed+1;
 end loop;
 if passed<>12 then raise exception 'TEST_COUNT_MISMATCH'; end if;
end;
$test$;
