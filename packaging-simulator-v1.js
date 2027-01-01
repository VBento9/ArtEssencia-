/* Planeamento local. As regras de encaixe e de escolha acompanham
 * ae_promo_private.catalog_bag_plans_v1 em catalog_bag_sizes_v1.sql.
 * Só recebe a configuração serializada e os dados em memória do editor. */
(function () {
  'use strict';
  const list = a => Array.isArray(a) ? a : [];
  const own = (o,k) => Object.prototype.hasOwnProperty.call(o || {},k);
  const number = n => Number.isFinite(n) && n >= 0;
  const money = n => Number.isSafeInteger(n) && n >= 0;
  const valid = (n,max) => Number.isInteger(n) && n > 0 && n <= max;
  const dimensions = b => ['w','d','h'].every(k => valid(b?.[k],3000)) && valid(b.g,100000);
  const volume = b => b.w * b.d * b.h;
  const small = b => Math.min(b.w,b.d);
  const large = b => Math.max(b.w,b.d);
  const orderBoxes = (a,b) => large(b)-large(a) || small(b)-small(a) || (a.id<b.id ? -1 : a.id>b.id ? 1 : 0);
  const total = (rows,get) => {
    let n=0;
    for(const row of rows) {
      const value=get(row);
      if(!Number.isFinite(value)) return null;
      n+=value;
    }
    return n;
  };
  const cents = n => number(n) ? Math.round((n+Number.EPSILON)*100) : null;
  const euro = new Intl.NumberFormat('pt-PT',{style:'currency',currency:'EUR'});
  const euros = n => n==null ? 'Por confirmar' : euro.format(n/100);
  const decimal = n => n.toLocaleString('pt-PT',{maximumFractionDigits:2});
  const cm = b => [b.w,b.d,b.h].map(n=>decimal(n/10)).join(' × ')+' cm';
  const normalize = s => String(s||'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();

  // As caixas ficam de pé. A área livre por si só não garante que caibam.
  function layout(bag,parcels) {
    for(let pass=0;pass<4;pass++) {
      const width=pass<2?bag.w:bag.d, depth=pass<2?bag.d:bag.w, pieces=[];
      let x=0,y=0,rowDepth=0,ok=true;
      outer: for(const box of parcels) {
        for(let i=0;i<box.qty;i++) {
          let w=small(box), d=large(box);
          if(pass%2) [w,d]=[d,w];
          if(!((x+w<=width && y+d<=depth) || (x+d<=width && y+w<=depth))) {
            y+=rowDepth; x=0; rowDepth=0;
          }
          if(x+w>width || y+d>depth) [w,d]=[d,w];
          if(x+w>width || y+d>depth) { ok=false; break outer; }
          pieces.push(pass<2 ? {id:box.id,x,y,w,d} : {id:box.id,x:y,y:x,w:d,d:w});
          x+=w;
          rowDepth=Math.max(rowDepth,d);
        }
      }
      if(ok) return {pass,pieces};
    }
    return null;
  }

  function fit(bag,boxes,mass) {
    if(!dimensions(bag)) return {issue:'Confirma as medidas e a carga máxima.'};
    const blocked=boxes.find(b=>!list(bag.boxes).includes(b.id));
    if(blocked) return {issue:'Falta validar a caixa «'+blocked.name+'» neste tamanho.'};
    if(mass>bag.g) return {issue:'A carga excede o limite em '+(mass-bag.g)+' g.'};
    const high=boxes.find(b=>b.h>bag.h);
    if(high) return {issue:'A caixa «'+high.name+'» excede a altura útil.'};
    const diagram=layout(bag,boxes);
    return diagram ? {diagram} : {issue:'As bases não cabem em filas sem empilhar.'};
  }

  function inventory(stock,ref,reservations) {
    const matches=ref ? stock.filter(s=>s?.name===ref) : [];
    const row=matches.length===1 ? matches[0] : null;
    const validUnit=['un','uni','unidade','unidades'].includes(String(row?.unit||'').trim().toLowerCase());
    const held=own(reservations,ref) ? reservations[ref] : 0;
    const qty=validUnit && Number.isFinite(row.qty) ? row.qty : null;
    const reserved=reservations && number(held) ? held : null;
    const free=qty!=null && reserved!=null ? qty-reserved : null;
    const cost=validUnit && number(row.unitCost) ? row.unitCost : null;
    const issue=!ref ? 'Sem ligação ao stock.' : matches.length>1 ? 'Nome repetido no stock.' :
      !row ? 'Artigo de stock em falta.' : !validUnit ? 'O stock deve estar em unidades.' :
      qty==null ? 'Quantidade por confirmar.' : reserved==null ? 'Reservas por confirmar.' : '';
    const minimum=number(row?.min)?row.min:null;
    return {ref,qty,reserved,free,cost,issue,minimum};
  }

  // Custos da caixa por produto. A configuração física não cria outra cobrança.
  function costing(ctx,ref,qty,box,issues) {
    const products=list(ctx.products).filter(p=>String(p?.code||'').trim()===ref && !p.archivedV1803 && p.active!==false);
    const p=products.length===1 ? products[0] : null;
    const recipe=own(ctx.recipes,ref) ? list(ctx.recipes[ref]) : [];
    const stock=list(ctx.stock), packaging=list(ctx.packaging);
    const note=s=>issues.add(ref+' · '+s);
    const names=[...new Set(recipe.filter(r=>r?.qty>0 && r.item &&
      (r.item===box.name || /\b(?:caixas?|box(?:es)?)\b/.test(normalize(r.item)) ||
       list(ctx.config?.bag_boxes).some(b=>b.stock_ref===r.item) || packaging.some(pk=>pk.name===r.item))).map(r=>r.item))];
    const linked=box.stock_ref || (names.length===1 ? names[0] : '');
    const info=inventory(stock,linked,ctx.boxReserved);
    const found=recipe.filter(r=>r?.item===linked && r.qty>0);
    const included=found.reduce((s,r)=>s+Number(r.qty),0);
    const ambiguous=names.some(name=>name!==linked) || found.length>1 || (included>0 && included!==1);
    const packs=packaging.filter(pk=>pk?.name===(linked||box.name));
    let boxCost=info.cost;
    if(boxCost==null && !linked && packs.length===1 && number(packs[0].cost)) boxCost=packs[0].cost;
    if(ambiguous) {
      note('Confirma a caixa e a quantidade na ficha técnica.');
      boxCost=null;
    } else if(boxCost==null) note('Falta o custo da caixa «'+box.name+'».');
    else if(boxCost===0) note('Custo da caixa de 0,00 €. Confirma este valor.');
    if(!box.stock_ref && linked) note('Caixa identificada na ficha técnica · '+linked+'. Confirma a correspondência.');
    let productCost=null;
    try {
      if(p) productCost=typeof ctx.productCost==='function' ? ctx.productCost(p) : p.cost;
    } catch { /* Ficha incompleta. Não assumir custo zero. */ }
    if(!number(productCost) || productCost===0 || (ctx.recipes && !recipe.length && p?.manufactured!==false) ||
       recipe.some(r=>!r || !(r.qty>0) || !stock.some(s=>s?.name===r.item && number(s.unitCost)))) {
      note('Custo do produto por confirmar na ficha técnica.');
      productCost=null;
    }
    const price=p && !['from','quote'].includes(p.publicPriceMode) && p.price>0 ? cents(Number(p.price)) : null;
    if(price==null) note('Preço do produto por confirmar.');
    return {ref,qty,box,stock:info,included:included===1 && !ambiguous,boxCost,productCost,price};
  }

  function assess(ctx,variants,mode,parcels,mass,base) {
    const picked=new Map(), drawings=[];
    const targets=mode==='joint' ? [{boxes:parcels,weight:mass,count:1}]
      : parcels.map(b=>({boxes:[{...b,qty:1}],weight:b.g,count:b.qty}));
    for(const {boxes,count,weight} of targets) {
      const failures=[];
      let chosen=null;
      for(const row of variants) {
        const {issue,diagram}=fit(row.bag,boxes,weight);
        if(issue) { failures.push(row.bag.size+' · '+issue); continue; }
        chosen=row;
        picked.set(row.id,(picked.get(row.id)||0)+count);
        drawings.push({bag:row.bag,diagram,count,weight});
        break;
      }
      if(!chosen) return {mode,ok:false,items:[],drawings:[],issues:[...new Set(failures)]};
    }

    // Tal como no servidor, a rutura do menor tamanho não seleciona um maior.
    const items=[], issues=[], warnings=[], needs=new Map();
    for(const row of variants) if(picked.has(row.id)) {
      const qty=picked.get(row.id), inv=inventory(list(ctx.stock),row.stock_ref,ctx.reserved);
      const size=row.bag.size;
      const needsQty=(needs.get(row.stock_ref)||0)+qty;
      needs.set(row.stock_ref,needsQty);
      if(inv.issue) issues.push(size+' · '+inv.issue);
      else if(inv.free<needsQty) issues.push(size+' · Stock insuficiente. São necessárias '+decimal(needsQty)+' un.');
      if(!valid(row.max_qty,99) || qty>row.max_qty) issues.push(size+' · Limite por encomenda de '+(row.max_qty??'?')+' un.');
      if(!money(row.price_cents)) issues.push(size+' · Falta o preço do saco.');
      if(!money(row.cost_cents)) warnings.push(size+' · Falta o custo do saco.');
      else if(row.cost_cents===0) warnings.push(size+' · Custo interno de 0,00 €. Confirma este valor.');
      if(inv.cost!=null && money(row.cost_cents) && cents(inv.cost)!==row.cost_cents)
        warnings.push(size+' · O custo em stock é '+euros(cents(inv.cost))+'. O cálculo usa o custo interno do editor.');
      if(row.replaces_box) warnings.push(size+' · Substitui apenas a embalagem adicional da encomenda. As caixas dos produtos mantêm-se.');
      items.push({id:row.id,name:row.name,description:row.description,image:row.image,size,qty,price_cents:row.price_cents,cost_cents:row.cost_cents,
        active:row.active===true,stock:inv,bag:row.bag,max_qty:row.max_qty});
    }
    const price=total(items,i=>money(i.price_cents)?i.price_cents*i.qty:null);
    const cost=total(items,i=>money(i.cost_cents)?i.cost_cents*i.qty:null);
    const revenue=price!=null && base.revenue!=null ? price+base.revenue : null;
    const expense=cost!=null && base.cost!=null ? cost+base.cost : null;
    return {mode,items,issues,warnings,drawings,ok:!issues.length,price,cost,revenue,expense,
      bagMargin:price!=null && cost!=null ? price-cost : null,
      margin:revenue!=null && expense!=null ? revenue-expense : null};
  }

  function simulate(ctx,lines,{includeInactive=false}={}) {
    const options=list(ctx?.config?.options), boxes=list(ctx?.config?.bag_boxes);
    const result={errors:[],warnings:[],products:[],checks:[],plans:[],units:0,mass:0,boxes:[]};
    const reject=msg=>{result.errors.push(msg);return result;};
    if(!valid(list(lines).length,50)) return reject('Escolhe entre 1 e 50 linhas de produtos.');
    if(options.length>30 || boxes.length>50) return reject('A configuração excede 30 opções ou 50 caixas.');
    const amounts=new Map(), grouped=new Map(), costs=new Set();
    for(const line of lines) {
      const ref=line?.product_ref;
      if(typeof ref!=='string' || !ref.trim() || !valid(line.quantity,99)) return reject('Usa uma referência e uma quantidade inteira de 1 a 99 em cada linha.');
      amounts.set(ref,(amounts.get(ref)||0)+line.quantity);
      result.units+=line.quantity;
    }
    if(result.units>99) return reject('A escolha automática permite até 99 unidades por encomenda.');
    for(const [ref,qty] of amounts) {
      const matches=boxes.filter(b=>list(b?.refs).includes(ref));
      if(matches.length!==1) {
        result.errors.push(ref+(matches.length ? ' · Referência ligada a mais de uma caixa.' : ' · Associa uma caixa a este produto no editor.'));
        continue;
      }
      const b=matches[0], g=own(b.weights,ref) ? b.weights[ref] : b.g, box={...b,g};
      if(!b.id || !dimensions(box)) {result.errors.push(ref+' · Confirma as medidas e o peso embalado.');continue;}
      result.mass+=g*qty;
      const key=JSON.stringify([b.id,g]);
      if(!grouped.has(key)) grouped.set(key,{...box,qty:0});
      grouped.get(key).qty+=qty;
      result.products.push(costing(ctx,ref,qty,box,costs));
    }
    if(result.errors.length) return result;
    result.parcels=[...grouped.values()].sort(orderBoxes);
    const stockByBox=new Map();
    for(const line of result.products) {
      const key=line.stock.ref || line.box.id;
      if(!stockByBox.has(key)) stockByBox.set(key,{name:line.stock.ref||line.box.name,qty:0,stock:line.stock});
      stockByBox.get(key).qty+=line.qty;
    }
    result.boxes=[...stockByBox.values()];
    result.warnings=[...costs];
    const revenue=total(result.products,p=>p.price==null ? null : p.price*p.qty);
    const boxCost=cents(total(result.products,p=>p.boxCost==null ? null : p.boxCost*p.qty));
    const extraCost=total(result.products,p=>p.included ? 0 : p.boxCost==null ? null : p.boxCost*p.qty);
    const productsCost=total(result.products,p=>p.productCost==null ? null : p.productCost*p.qty);
    const cost=extraCost!=null && productsCost!=null ? cents(productsCost+extraCost) : null;
    const base=result.base={revenue,cost,boxCost,extraCost:cents(extraCost)};
    const families=new Map();
    for(const row of options) {
      if(!row?.bag || (!includeInactive && row.active!==true)) continue;
      const style=row.bag.style;
      if(!families.has(style)) families.set(style,[]);
      families.get(style).push(row);
    }
    if(!families.size) return reject('Não há tamanhos para este ensaio. Adiciona um saco ou inclui os tamanhos inativos.');
    for(const [style,variants] of families) {
      // Array.sort é estável, mantendo a ordem do editor nos empates.
      variants.sort((a,b)=>volume(a.bag)-volume(b.bag) || a.price_cents-b.price_cents);
      for(const mode of result.units===1 ? ['joint'] : ['joint','individual']) {
        const check={style,...assess(ctx,variants,mode,result.parcels,result.mass,base)};
        result.checks.push(check);
        if(check.ok) result.plans.push({style,mode,items:check.items.map(({id,name,description,image,qty,size,price_cents})=>
          ({id,name,description,image,qty,size,price_cents}))});
      }
    }
    return result;
  }

  function node(tag,text,cls) {
    const n=document.createElement(tag);
    if(text!=null) n.textContent=text;
    if(cls) n.className=cls;
    return n;
  }
  function button(label,fn,cls) {
    const b=node('button',label,cls);
    b.type='button'; b.onclick=fn;
    return b;
  }
  function field(text,input) {
    const label=node('label',text);
    label.append(input);
    return label;
  }
  function stockText(inv) {
    if(inv.issue) return inv.issue;
    const free=Math.max(0,inv.free);
    return decimal(inv.qty)+' em stock · '+decimal(inv.reserved)+(inv.reserved===1?' un. reservada':' un. reservadas')+
      ' · '+decimal(free)+(free===1?' livre':' livres');
  }
  function projected(root,inv,required) {
    if(inv.issue||inv.free==null)return;
    const left=inv.free-required;
    if(left<0)return;
    const minimum=inv.minimum;
    const warning=left===0||(minimum!=null&&left<=minimum);
    const note=left===0?' · Esgotado':warning?' · Repor stock':'';
    root.append(node('p','Após esta encomenda · '+decimal(left)+(left===1?' un. livre':' un. livres')+
      (minimum>0?' · Mínimo '+decimal(minimum):'')+note,warning?'ps-warn':'ps-ok'));
  }
  function value(root,term,amount,negative=false) {
    const line=node('div',null,'ps-value');
    line.append(node('span',term),node('strong',amount,negative?'ps-error':''));
    root.append(line);
  }
  function figure({diagram,bag,count,weight},products) {
    const figure=node('figure'), floor=node('div',null,'ps-floor');
    floor.style.aspectRatio=bag.w+' / '+bag.d;
    floor.style.maxWidth=Math.min(260,230*bag.w/bag.d)+'px';
    floor.setAttribute('aria-hidden','true');
    const labels=new Map();
    for(const piece of diagram.pieces) {
      if(!labels.has(piece.id)) labels.set(piece.id,labels.size+1);
      const index=labels.get(piece.id);
      const rect=node('span',String(index));
      rect.style.left=100*piece.x/bag.w+'%';
      rect.style.top=100*piece.y/bag.d+'%';
      rect.style.width=100*piece.w/bag.w+'%';
      rect.style.height=100*piece.d/bag.d+'%';
      rect.style.background=['#f1d8ac','#d0dfce','#e8c8bc','#d9d4e9'][(index-1)%4];
      floor.append(rect);
    }
    const names=[...labels].map(([id,index])=>index+' · '+products.find(p=>p.box.id===id).box.name);
    figure.append(node('strong',count+' × '+bag.size+' · '+cm(bag)),floor,
      node('figcaption',names.join(' / ')+' · '+weight+' de '+bag.g+' g por saco'));
    return figure;
  }
  function renderPlan(plan,products) {
    const card=node('section',null,'ps-card');
    const inactive=plan.items.some(i=>!i.active);
    const mode=plan.mode==='joint'?'Saco conjunto':'Sacos individuais';
    card.append(node('h4',mode),node('p',!plan.ok?'Indisponível':inactive?'Ensaio com tamanhos inativos':'Encaixe previsto',
      !plan.ok?'ps-error':inactive?'ps-warn':'ps-ok'));
    for(const item of plan.items) {
      card.append(node('strong',item.qty+' × '+item.size+' · '+item.name+(!item.active?' · Inativo':'')),
        node('p',euros(item.price_cents)+' / un. · Custo '+euros(item.cost_cents)+' / un.'),
        node('p',stockText(item.stock)+' · Limite de '+item.max_qty+' un.'));
      projected(card,item.stock,item.qty);
    }
    for(const reason of plan.issues) card.append(node('p',reason,'ps-error'));
    if(!plan.items.length) return card;
    if(!plan.ok) card.append(node('p','O cálculo mantém o tamanho adequado, mesmo em caso de rutura.'));
    const prices=node('div',null,'ps-values');
    value(prices,plan.ok?'Acréscimo dos sacos':'Preço teórico dos sacos',euros(plan.price));
    value(prices,'Custo dos sacos',euros(plan.cost));
    value(prices,'Margem dos sacos',euros(plan.bagMargin),plan.bagMargin<0);
    value(prices,'Total da encomenda',euros(plan.revenue));
    value(prices,'Custo estimado',euros(plan.expense));
    const pct=plan.margin!=null && plan.revenue>0 ? ' · '+decimal(100*plan.margin/plan.revenue)+'%' : '';
    value(prices,'Margem estimada',euros(plan.margin)+pct,plan.margin<0);
    card.append(prices);
    for(const note of plan.warnings) card.append(node('p',note,'ps-warn'));
    const layoutInfo=node('details');
    layoutInfo.append(node('summary','Ver disposição na base do saco'));
    // Só construir esquemas quando pedidos, mesmo com 99 caixas.
    layoutInfo.addEventListener('toggle',()=>{
      if(layoutInfo.open && !layoutInfo.querySelector('figure'))
        for(const drawing of plan.drawings) layoutInfo.append(figure(drawing,products));
    });
    card.append(layoutInfo);
    return card;
  }
  function renderReport(output,report) {
    output.replaceChildren();
    for(const error of report.errors) output.append(node('p',error,'ps-error'));
    if(!report.base) return;
    const base=node('section',null,'ps-card ps-boxes');
    base.append(node('h3',report.units+(report.units===1?' caixa':' caixas')+' · '+report.mass+' g'));
    for(const p of report.products) {
      base.append(node('strong',p.ref+' · '+p.qty+' × '+p.box.name),
        node('p','Artigo · Preço '+euros(p.price)+' / un. · Custo '+euros(cents(p.productCost))+' / un.'),
        node('p',cm(p.box)+' · '+p.box.g+' g por unidade · '+euros(cents(p.boxCost))+' / caixa'+(p.included?' · Já na ficha':'')));
    }
    for(const row of report.boxes) {
      const shortage=row.stock.free!=null && row.stock.free<row.qty;
      base.append(node('p',row.name+' · '+row.qty+(row.qty===1?' necessária':' necessárias')+' · '+stockText(row.stock),
        row.stock.issue?'ps-warn':shortage?'ps-error':''));
      if(shortage) {
        const missing=row.qty-Math.max(0,row.stock.free);
        base.append(node('p',(missing===1?'Falta ':'Faltam ')+decimal(missing)+' un. para preparar a encomenda.','ps-error'));
      }
      projected(base,row.stock,row.qty);
    }
    const values=node('div',null,'ps-values');
    value(values,'Preço dos artigos',euros(report.base.revenue));
    value(values,'Custo das caixas',euros(report.base.boxCost));
    value(values,'Custo das caixas fora das fichas',euros(report.base.extraCost));
    const {revenue,cost}=report.base;
    const margin=revenue!=null && cost!=null ? revenue-cost : null;
    value(values,'Margem sem sacos',euros(margin),margin<0);
    base.append(values,node('p','As caixas não acrescem ao preço. Só se soma ao custo o que falta nas fichas.'));
    for(const warning of report.warnings) base.append(node('p',warning,'ps-warn'));
    output.append(base);
    if(!report.checks.length) return;
    const styles=new Map();
    for(const check of report.checks) {
      if(!styles.has(check.style)) {
        const grid=node('div',null,'ps-plans');
        output.append(node('h3',check.style),grid);
        styles.set(check.style,grid);
      }
      styles.get(check.style).append(renderPlan(check,report.products));
    }
    if(!report.plans.some(p=>p.mode==='joint')) output.append(node('p','Sem saco conjunto disponível. Avalia a embalagem antes de confirmar.','ps-warn'));
    output.append(node('p','Estimativas sem promoções, ofertas ou entrega. A simulação usa os valores locais do editor. O Catálogo volta a verificar o stock.'),
      node('p','Antes de ativar, confirma o encaixe com as caixas decoradas, sem empilhar. Verifica a resistência das pegas e pesa cada artigo já embalado.','ps-note'));
  }

  let current=null;
  function close() {
    const dlg=current;
    if(!dlg) return;
    current=null;
    if(dlg.open && typeof dlg.close==='function') dlg.close();
    dlg.remove();
  }
  function open(ctx) {
    close();
    const dlg=current=node('dialog');
    dlg.id='packagingSimulatorV1';
    dlg.setAttribute('aria-labelledby','ps-title-v1');
    dlg.onclose=()=>{ if(current===dlg) current=null; dlg.remove(); };
    const head=node('header'), title=node('h2','Simular sacos e caixas');
    title.id='ps-title-v1';
    head.append(title,button('Fechar',close));
    const area=node('div',null,'ps-area'), setup=node('section',null,'ps-setup'), output=node('div',null,'ps-report');
    const search=node('input'), select=node('select'), amount=node('input');
    const selected=node('div'), status=node('p',null,'ps-error'), include=node('input');
    const rows=new Map(), products=new Map(), duplicate=new Set();
    for(const p of list(ctx.products)) {
      const ref=String(p?.code||'').trim();
      if(!ref || p.archivedV1803 || p.active===false) continue;
      if(products.has(ref)) duplicate.add(ref);
      products.set(ref,p.name || ref);
    }
    search.type='search'; search.autocomplete='off'; search.placeholder='Nome ou referência';
    amount.type='number'; amount.min='1'; amount.max='99'; amount.step='1'; amount.value='1'; amount.inputMode='numeric';
    include.type='checkbox';
    const bags=list(ctx.config?.options).filter(r=>r?.bag);
    include.checked=!!bags.length && !bags.some(r=>r.active);
    const toggle=field('Incluir tamanhos inativos',include);
    toggle.className='ps-toggle';
    const run=()=>{
      status.textContent='';
      if(!rows.size) {
        output.replaceChildren(node('h3','Escolhe os artigos a embalar'),node('p','Compara o saco conjunto com um saco por unidade. Podes testar tamanhos inativos sem os mostrar no Catálogo.'));
        return;
      }
      const lines=[...rows].map(([product_ref,qty])=>({product_ref,quantity:Number(qty.value)}));
      const report=simulate(ctx,lines,{includeInactive:include.checked});
      renderReport(output,report);
    };
    function addItem() {
      const ref=select.value, qty=Number(amount.value);
      if(!products.has(ref) || duplicate.has(ref)) return;
      if(!valid(qty,99)) {status.textContent='Indica de 1 a 99 unidades.';amount.focus();return;}
      if(!rows.has(ref) && rows.size>=50) {status.textContent='Máximo de 50 referências.';return;}
      if(rows.has(ref)) {
        const input=rows.get(ref);
        if(Number(input.value)+qty>99) {status.textContent='Máximo de 99 unidades por encomenda.';return;}
        input.value=String(Number(input.value)+qty);
      } else {
        const row=node('div',null,'ps-product'), input=amount.cloneNode();
        input.value=String(qty);
        input.setAttribute('aria-label','Quantidade de '+ref);
        input.oninput=run;
        const remove=button('Retirar',()=>{rows.delete(ref);row.remove();run();search.focus();});
        remove.setAttribute('aria-label','Retirar '+ref);
        row.append(node('strong',ref+' · '+products.get(ref)),input,remove);
        rows.set(ref,input);
        selected.append(row);
      }
      amount.value='1'; run();
    }
    const add=button('Adicionar',addItem,'ps-primary');
    const refresh=()=>{
      const q=normalize(search.value);
      select.replaceChildren();
      for(const [ref,name] of products) {
        if(!normalize(ref+' '+name).includes(q)) continue;
        const option=node('option',ref+' · '+name+(duplicate.has(ref)?' · Referência repetida':''));
        option.value=ref; option.disabled=duplicate.has(ref);
        select.append(option);
      }
      add.disabled=!select.value || duplicate.has(select.value);
      if(!select.options.length) {
        const blank=node('option','Sem correspondências');
        blank.disabled=true; blank.value=''; select.append(blank);
      }
    };
    search.oninput=refresh;
    select.onchange=()=>{ add.disabled=!select.value || duplicate.has(select.value); };
    include.onchange=run;
    status.setAttribute('role','alert');
    output.setAttribute('aria-live','polite');
    const entry=node('div',null,'ps-entry');
    entry.append(field('Quantidade',amount),add);
    setup.append(node('h3','Artigos'),field('Pesquisar',search),field('Produto',select),entry,status,selected,toggle);
    area.append(setup,output);
    dlg.append(head,node('p','Simulação privada · Não publica, não reserva stock e não cria encomendas.','ps-banner'),area);
    refresh();run();
    document.body.append(dlg);
    if(typeof dlg.showModal==='function') dlg.showModal();
    else dlg.setAttribute('open','');
    search.focus();
    return dlg;
  }

  const api=Object.freeze({simulate,open,close});
  if(typeof window!=='undefined') window.packagingSimulatorV1=api;
  if(typeof module!=='undefined' && module.exports) module.exports=api;
})();
