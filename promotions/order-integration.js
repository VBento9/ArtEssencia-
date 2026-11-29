/* Uses existing sale voucher controls. Server confirmation is authoritative. */
(()=>{'use strict';
const original=window.validateSalePromoV1813;
if(typeof original!=='function')return;
window.validateSalePromoV1813=async function(){
 const code=String(document.getElementById('salePromoCodeV1813')?.value||'').trim().toUpperCase();
 // New codes have 12 hexadecimal characters; existing store/launch codes keep their validator.
 if(!/^[A-Z0-9]{2,10}-[A-F0-9]{12}$/.test(code))return original();
 try{
  const cl=initCloudClient(),u=cloudUser||await ensureCloudSession();if(!cl||!u||!navigator.onLine)throw Error('É necessária ligação Cloud.');
  const {data:r,error}=await cl.from('ae_promo_codes_v1').select('*').eq('code',code).maybeSingle();if(error){if(['PGRST205','42P01'].includes(String(error.code)))return original();throw error;}if(!r)return original();
  const {data:c,error:ce}=await cl.from('ae_promo_campaigns_v1').select('*').eq('id',r.campaign_id).single();if(ce)throw ce;
  const today=todayISO();if(c.data.state!=='active'||today<c.data.start||today>r.expires||!['generated','printed','delivered'].includes(r.state))throw Error('Código indisponível ou fora de validade.');
  const subtotal=saleSubtotalV1813();if(subtotal<c.data.minimumCents/100)throw Error('Compra mínima: '+euro(c.data.minimumCents/100));
  const eligible=cart.filter(l=>!c.data.eligibleProducts?.length||c.data.eligibleProducts.includes(l.code)).reduce((n,l)=>n+Math.round(l.price*100)*l.qty,0);if(eligible<=0)throw Error('Sem produtos elegíveis.');
  if(['shipping','custom'].includes(r.prize.kind))throw Error('Este benefício ainda exige tratamento manual; resgate automático indisponível.');
  const discount=AEPromoCore.discount(r.prize.kind,Number(r.prize.value||0),eligible)/100;
  salePromoV1813={code,label:r.prize.label,discount_total:discount,_campaign:true,_context:salePromoContextV1813()};renderSalePromoV1813();return salePromoV1813;
 }catch(e){clearSalePromoV1813(false,String(e.message||e));toast('Código: '+String(e.message||e));return null;}
};
})();
