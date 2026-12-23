import {catalogExtrasEmail} from './catalog-order-receipt.mjs';
// Confirmation generated only from an already committed linked order.
export function buildCatalogConfirmation(snapshot){
 const r=snapshot?.request,o=snapshot?.order;
 if(r?.personalization?.source!=="catalog"||r.personalization.intent!=="order"||r.personalization.request_kind!=="catalog_contact"||r.status!=="converted"||o?.sourceCatalogRequestId!==r.request_id||o.id!==r.personalization.linked_order_id||o.status!=="Confirmada")throw Error("invalid_confirmation");
 const id=String(r.request_id??""),to=String(r.email??"").trim().toLowerCase();
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)||!/^AS-\d{4}-\d{4,}$/.test(o.id))throw Error("invalid_reference");
 if(to.length>180||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)||String(o.email??"").trim().toLowerCase()!==to)throw Error("invalid_email");
 const clean=(v,max=200)=>String(v??"").replace(/[\u0000-\u001f]+/g," ").trim().slice(0,max);
 const money=c=>new Intl.NumberFormat("pt-PT",{style:"currency",currency:"EUR"}).format(c/100);
 const cents=v=>{if(typeof v!=="number"||!Number.isFinite(v)||v<0||!Number.isSafeInteger(Math.round(v*100)))throw Error("invalid_amount");return Math.round(v*100)};
 if(!Array.isArray(o.items)||o.items.length<1||o.items.length>100)throw Error("invalid_items");
 const lines=["Olá "+clean(r.customer_name,120)+",","","A tua encomenda foi confirmada pela ArtEssencia.","","Encomenda: "+o.id,"Referência do pedido: "+id.slice(0,8).toUpperCase(),"Estado: Confirmada","","Artigos:"];
 let subtotal=0;
 for(const item of o.items){
  if(["quote_discount","quote_adjustment"].includes(item.type))throw Error("unexpected_adjustment");
  const qty=item.qty,unit=cents(item.price);
  if(!Number.isInteger(qty)||qty<1||qty>10000||!clean(item.name))throw Error("invalid_item");
  const amount=unit*qty;subtotal+=amount;if(!Number.isSafeInteger(subtotal))throw Error("invalid_total");
  lines.push("",qty+" × "+clean(item.name), "Preço unitário: "+money(unit)+" | Subtotal: "+money(amount));
  if(clean(item.color))lines.push("Cores: "+clean(item.color));
  if(clean(item.fragrance))lines.push("Fragrância: "+clean(item.fragrance));
 }
 const total=cents(o.total),discount=cents(o.discountTotal??0);
 const extras=catalogExtrasEmail(o.catalogExtrasV1,money);
 if(r.personalization.catalogExtrasV1!=null&&!o.catalogExtrasV1)throw Error("missing_extras");
 if(discount>subtotal||subtotal-discount+extras.total!==total)throw Error("inconsistent_total");
 lines.push("",(extras.lines.length?"Subtotal dos artigos · ":"Subtotal: ")+money(subtotal));
 if(discount)lines.push("Desconto: "+money(discount));
 lines.push(...extras.lines);
 lines.push("Total confirmado: "+money(total));
 if(!/^\d{4}-\d{2}-\d{2}$/.test(String(o.delivery??"")))throw Error("invalid_date");
 lines.push("Data acordada: "+o.delivery.split("-").reverse().join("/"));
 if(["Dinheiro","MB Way","Transferência","Outro"].includes(o.payment))lines.push("Forma de pagamento: "+o.payment);
 lines.push("","Este email confirma a encomenda; não constitui comprovativo de pagamento.","","ArtEssencia — Ateliê Artesanal");
 return {to,subject:"ArtEssencia | Encomenda confirmada "+o.id,text:lines.join("\n"),requestId:id,idempotencyKey:"catalog-confirmation/"+id,templateKind:"catalog_order_confirmed"};
}
