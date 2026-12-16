const EMOJI={'ขาหมู / หมูกรอบ / หมูแดง':'🍖','เส้น':'🍜','ข้าวผัด / ข้าวจานเดียว':'🍛','ขนมปังปิ้ง':'🍞','ข้าวจานเดียว':'🍛','น้ำดื่ม':'💧'};
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let cart=[],cat='ทั้งหมด',cur=null,cats=['ทั้งหมด'],BYSHOP=false;
let ORDERS=[],reqId=null,busy=false,poll=null,ACTOR='';
let LIFFON=false,GROUPID=null,USERNAME='',EVENT='',EVINFO=null;
let ORDERING={open:true};
const total=()=>cart.reduce((s,l)=>s+l.unit*l.qty,0), count=()=>cart.reduce((s,l)=>s+l.qty,0);
const token=()=>LIFFON?liff.getAccessToken():null;
const IM=window.IMGS||{};
const imgSrc=m=>!m.img?'':(/^https?:\/\//.test(m.img)?m.img:(IM[m.img]||(/[\/.]/.test(m.img)?m.img:'')));
function store(k,v){try{localStorage.setItem(k,v)}catch(e){}}
function load_(k){try{return localStorage.getItem(k)||''}catch(e){return ''}}

// ?event=EV1 — เปิดผ่าน LIFF ค่าจะมาใน liff.state
function eventParam(){
 const q=new URLSearchParams(location.search);let e=q.get('event');
 if(!e&&q.get('liff.state')){try{e=new URLSearchParams(q.get('liff.state').replace(/^[^?]*\?/,'')).get('event')}catch(x){}}
 return (e||'').trim();
}

// ---------- เรียก API (ส่งเป็น text/plain เพื่อไม่ให้เบราว์เซอร์ทำ preflight กับ Apps Script) ----------
async function api(action,body){
  const ac=new AbortController(),tm=setTimeout(()=>ac.abort(),25000);
  try{
    const r=await fetch(API,{method:'POST',body:JSON.stringify(Object.assign({action},body||{})),signal:ac.signal});
    return await r.json();
  }catch(e){return {ok:false,error:'เชื่อมต่อระบบไม่ได้ ลองใหม่อีกครั้ง'};}
  finally{clearTimeout(tm);}
}
function fatal(msg){
  document.querySelectorAll('.page,.chips,.bar').forEach(x=>x.style.display='none');
  const f=$('fatal');f.style.display='block';f.textContent=msg;
}
function showClosed(){const b=$('closed');b.style.display=ORDERING.open?'none':'block';b.textContent='⛔ '+(ORDERING.message||'ขณะนี้ปิดรับออเดอร์')}
function showErr(msg){const e=$('err');e.style.display=msg?'block':'none';e.textContent=msg||''}

// หลายกิจกรรมเปิดพร้อมกัน → ให้เลือก
function chooseEvent(r){
 $('shop').textContent='🍳 เลือกกิจกรรม';
 const L=r.events||[];
 $('grid').innerHTML=L.length?L.map(e=>`<button class="item ev" data-ev="${esc(e.id)}"><div class="ph">📍</div><span><b>${esc(e.name)}</b><span class="pr">${esc([e.place,e.date].filter(Boolean).join(' · '))}</span></span></button>`).join(''):`<div class="sub">${esc(r.error||'ยังไม่มีกิจกรรมที่เปิดรับออเดอร์')}</div>`;
 $('grid').querySelectorAll('[data-ev]').forEach(b=>b.onclick=()=>{EVENT=b.dataset.ev;const u=new URL(location.href);u.searchParams.set('event',EVENT);u.searchParams.delete('liff.state');history.replaceState(null,'',u);init()});
 $('chips').innerHTML='';$('barbtn').disabled=true;$('barbtn').innerHTML='<span>เลือกกิจกรรมก่อน</span><span></span>';
}

async function init(){
  let r;
  try{
    if(!API||API.indexOf('PASTE_')===0)throw new Error('ยังไม่ได้ใส่ URL ของ API (ค่า API บรรทัดแรกของสคริปต์ในไฟล์นี้)');
    EVENT=EVENT||eventParam();
    try{r=await (await fetch(API+'?action=menu&event='+encodeURIComponent(EVENT))).json();}catch(e){throw new Error('โหลดเมนูไม่ได้ — ตรวจสอบอินเทอร์เน็ตหรือ URL ของ API');}
    if(!r.ok)throw new Error(r.error||'โหลดเมนูไม่สำเร็จ');
    if(r.liffId&&window.liff&&!LIFFON){
      await liff.init({liffId:r.liffId});
      if(!liff.isLoggedIn()){liff.login();return;}
      LIFFON=true;USERNAME=(await liff.getProfile()).displayName;
      try{GROUPID=(liff.getContext()||{}).groupId||null;}catch(e){}
    }
    if(!LIFFON&&r.mode==='PROD')throw new Error('กรุณาเปิดหน้านี้จากปุ่มในกลุ่มไลน์');
  }catch(e){fatal(e.message||String(e));return;}
  if(r.chooseEvent){chooseEvent(r);return}
  ORDERING=r.ordering||{open:true};MENU=r.menu;EVINFO=r.event;if(EVINFO)EVENT=EVINFO.id;
  CONFIG={PROMPTPAY_ID:r.promptpay,EGG_FRIED:r.egg.fried,EGG_OMELET:r.egg.omelet,MODE:r.mode,SHOPS:r.shops||[]};
  const title=EVINFO?EVINFO.name:(r.shopName||'สั่งอาหาร');
  $('shop').textContent='🍳 '+title;document.title=title;
  $('place').textContent=EVINFO?[EVINFO.place,EVINFO.date].filter(Boolean).join(' · '):'';
  const shops=[...new Set(MENU.map(m=>m.shop))];BYSHOP=shops.length>1;
  cats=['ทั้งหมด',...(BYSHOP?shops:new Set(MENU.map(m=>m.cat)))];cat='ทั้งหมด';
  $('who').textContent=LIFFON?'ผู้สั่ง: '+USERNAME:'ผู้สั่ง: (โหมดทดสอบ ไม่ได้ล็อกอิน LINE)';
  $('nmbox').style.display=LIFFON?'none':'block';
  if(!$('nm').value)$('nm').value=load_('nm');if(!$('ph').value)$('ph').value=load_('ph');
  const tb=$('testbar');tb.style.display=CONFIG.MODE==='PROD'?'none':'block';
  tb.textContent='โหมดทดสอบ — ออเดอร์นี้ไม่ใช่ของจริง'+(LIFFON?'':' (ไม่ได้ล็อกอิน LINE จึงตรวจสลิปจากกลุ่มอัตโนมัติไม่ได้ ให้แอดมินกดยืนยัน)');
  showClosed();drawChips();drawGrid();bar();
}

function drawChips(){$('chips').innerHTML=cats.map(c=>`<button class="chip ${c===cat?'on':''}" data-c="${esc(c)}">${esc(c)}</button>`).join('');
 $('chips').querySelectorAll('button').forEach(b=>b.onclick=()=>{cat=b.dataset.c;drawChips();drawGrid()});}
function priceText(m){
 if(m.opts)return m.opts.map(o=>`${esc(o.name)} <strong>${o.price}</strong>`).join(' · ');
 if(m.single)return `ราคา <strong>${m.single}</strong>`;
 return `ธรรมดา <strong>${m.normal??'–'}</strong> · พิเศษ <strong>${m.special}</strong>`;}
function drawGrid(){
 const L=MENU.filter(m=>cat==='ทั้งหมด'||(BYSHOP?m.shop:m.cat)===cat);
 let h='',last='';
 L.forEach(m=>{
  const head=BYSHOP?m.shop+' · '+m.cat:m.cat;
  if(head!==last){h+=`<div class="ghead">${esc(head)}</div>`;last=head}
  const s=imgSrc(m),im=s?`<img src="${esc(s)}" alt="" loading="lazy">`:`<div class="ph">${EMOJI[m.cat]||'🍽️'}</div>`;
  h+=`<button class="item" ${(m.unavailable||!ORDERING.open)?'disabled':''} data-id="${m.id}">${im}<span><b>${esc(m.name)}</b><span class="pr">${priceText(m)}</span>${m.unavailable?'<br><span class="tag">หมดชั่วคราว</span>':''}</span></button>`});
 $('grid').innerHTML=h;
 $('grid').querySelectorAll('button[data-id]').forEach(b=>b.onclick=()=>openSheet(+b.dataset.id));}

function openSheet(id){const m=MENU.find(x=>x.id===id);
 cur={m,size:m.opts?'opt':(m.single?'single':(m.normal!=null?'normal':'special')),opt:m.opts?m.opts[0].name:null,choice:m.choices?m.choices[0]:null,fried:false,omelet:false,note:'',qty:1};renderSheet();$('sheet').classList.add('on');}
function unitOf(c){const m=c.m;let p=m.opts?m.opts.find(o=>o.name===c.opt).price:(m.single||(c.size==='special'?m.special:m.normal));
 if(!m.noEgg){if(c.fried)p+=CONFIG.EGG_FRIED;if(c.omelet)p+=CONFIG.EGG_OMELET}return p}
function renderSheet(){const c=cur,m=c.m;let h=`<h2>${esc(m.name)}</h2>${BYSHOP?`<div class="sub">${esc(m.shop)}</div>`:''}`;
 const s=imgSrc(m);if(s)h+=`<img src="${esc(s)}" style="width:100%;max-height:200px;object-fit:contain;background:#fff;border-radius:12px;margin:6px 0">`;
 if(m.opts){h+='<div class="lbl">เลือกแบบ</div>'+m.opts.map(o=>`<label class="opt"><span>${esc(o.name)}</span><span>${o.price} บาท</span><input type="radio" name="op" value="${esc(o.name)}" ${c.opt===o.name?'checked':''}></label>`).join('')}
 if(m.choices){h+=`<div class="lbl">${m.opts?'ระดับความหวาน':'เลือกชนิด'}</div>`+m.choices.map(x=>`<label class="opt"><span>${esc(x)}</span><input type="radio" name="ch" value="${esc(x)}" ${c.choice===x?'checked':''}></label>`).join('')}
 if(!m.single&&!m.opts){h+='<div class="lbl">ขนาด</div>'+
  `<label class="opt ${m.normal==null?'dis':''}"><span>ธรรมดา</span><span>${m.normal==null?'รอยืนยันราคา':m.normal+' บาท'}</span><input type="radio" name="sz" value="normal" ${c.size==='normal'?'checked':''} ${m.normal==null?'disabled':''}></label>`+
  `<label class="opt"><span>พิเศษ</span><span>${m.special} บาท</span><input type="radio" name="sz" value="special" ${c.size==='special'?'checked':''}></label>`}
 if(!m.noEgg)h+=`<div class="lbl">เพิ่มไข่</div><label class="opt"><span>ใส่ไข่ดาว</span><span>+${CONFIG.EGG_FRIED}</span><input type="checkbox" id="eg" ${c.fried?'checked':''}></label>
 <label class="opt"><span>ใส่ไข่เจียว</span><span>+${CONFIG.EGG_OMELET}</span><input type="checkbox" id="om" ${c.omelet?'checked':''}></label>`;
 h+=`<div class="lbl">หมายเหตุ${m.noEgg?'':' (ไม่เผ็ด, ไม่ผัก ฯลฯ)'}</div><input type="text" id="nt" maxlength="80" value="${esc(c.note)}">
 <div class="qty"><button id="mn">−</button><span>${c.qty}</span><button id="pl">+</button></div>
 <button class="btn" id="add"><span>เพิ่มลงตะกร้า</span><span>${unitOf(c)*c.qty} บาท</span></button>
 <div style="height:8px"></div><button class="btn alt" id="cx">ยกเลิก</button>`;
 $('sheetbody').innerHTML=h;const b=$('sheetbody'),nt=$('nt');
 b.querySelectorAll('[name=ch]').forEach(e=>e.onchange=()=>{c.choice=e.value});
 b.querySelectorAll('[name=op]').forEach(e=>e.onchange=()=>{c.opt=e.value;c.note=nt.value;renderSheet()});
 b.querySelectorAll('[name=sz]').forEach(e=>e.onchange=()=>{c.size=e.value;c.note=nt.value;renderSheet()});
 if($('eg')){$('eg').onchange=()=>{c.fried=$('eg').checked;c.note=nt.value;renderSheet()};$('om').onchange=()=>{c.omelet=$('om').checked;c.note=nt.value;renderSheet()};}
 $('mn').onclick=()=>{c.note=nt.value;if(c.qty>1)c.qty--;renderSheet()};$('pl').onclick=()=>{c.note=nt.value;if(c.qty<50)c.qty++;renderSheet()};
 $('cx').onclick=()=>$('sheet').classList.remove('on');
 $('add').onclick=()=>{c.note=nt.value.trim();const sz=m.opts?c.opt:(m.single?'':(c.size==='special'?'พิเศษ':'ธรรมดา'));
  const fr=c.fried&&!m.noEgg,om=c.omelet&&!m.noEgg,ex=[fr?'ไข่ดาว':'',om?'ไข่เจียว':''].filter(Boolean);
  const key=[m.id,c.size,c.opt,c.choice,ex.join('+'),c.note].join('|');const f=cart.find(l=>l.key===key);
  if(f)f.qty+=c.qty;else cart.push({key,id:m.id,shop:m.shop,sizeCode:c.size,opt:c.opt,fried:fr,omelet:om,name:m.name,choice:c.choice,size:sz,extras:ex,note:c.note,unit:unitOf(c),qty:c.qty});
  reqId=null;$('sheet').classList.remove('on');bar();};}

function bar(){const p=document.querySelector('.page.on').id,b=$('barbtn');
 if(!ORDERING.open&&(p==='p-menu'||p==='p-cart')){b.disabled=true;b.innerHTML='<span>⛔ ปิดรับออเดอร์</span><span></span>';b.onclick=null;return}
 if(p==='p-menu'){b.disabled=!cart.length;b.innerHTML=`<span>🛒 ตะกร้า (${count()} รายการ)</span><span>${total()} บาท</span>`;b.onclick=()=>go('cart')}
 else if(p==='p-cart'){b.disabled=!cart.length||busy;b.innerHTML=`<span>${busy?'กำลังส่งออเดอร์…':'สั่งและชำระเงิน'}</span><span>${total()} บาท</span>`;b.onclick=()=>pay()}
 else{b.disabled=true;const due=ORDERS.filter(o=>o.status!=='paid');
  b.innerHTML=ORDERS.length?`<span>${ORDERS.length>1?ORDERS.length+' ออเดอร์':'ออเดอร์ '+esc(ORDERS[0].orderId)}</span><span>${due.length?'รอชำระ '+due.reduce((s,o)=>s+o.total-o.paidAmount,0)+' บาท':'✅ ชำระครบแล้ว'}</span>`:'<span>รอชำระเงิน</span><span></span>';b.onclick=null}}
function go(n){document.querySelectorAll('.page').forEach(x=>x.classList.remove('on'));$('p-'+n).classList.add('on');if(n==='cart'){showErr('');drawCart()}bar();scrollTo(0,0)}
function drawCart(){
 const shops=[...new Set(cart.map(l=>l.shop))];
 $('cartlist').innerHTML=cart.length?shops.map(sh=>{const L=cart.map((l,i)=>[l,i]).filter(x=>x[0].shop===sh),st=L.reduce((s,x)=>s+x[0].unit*x[0].qty,0);
  return (shops.length>1?`<div class="ghead">${esc(sh)} · ${st} บาท</div>`:'')+L.map(([l,i])=>`<div class="line"><div><b>${esc(l.name)}</b>${l.choice?' ('+esc(l.choice)+')':''}<div class="sub">${[l.size,...l.extras,l.note].filter(Boolean).map(esc).join(' · ')||'—'}</div><div class="sub">${l.unit} บาท × ${l.qty}</div></div><div style="text-align:right"><b>${l.unit*l.qty}</b><br><button class="chip" onclick="rm(${i})">ลบ</button></div></div>`).join('')}).join('')+
  `<div class="tot"><span>รวม</span><span>${total()} บาท</span></div>`+(shops.length>1?`<div class="sub">สั่งจาก ${shops.length} ร้าน ระบบจะแยกเป็นออเดอร์ละร้าน แต่ละร้านมี QR ของตัวเอง โอนแยกและส่งสลิปแยกกัน</div>`:''):'<div class="sub">ตะกร้าว่าง</div>';}
function rm(i){cart.splice(i,1);reqId=null;drawCart();bar()}
function qrSvg(text){const q=qrcode(0,'M');q.addData(text);q.make();const n=q.getModuleCount(),m=2;let d='';
 for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(q.isDark(r,c))d+=`M${c+m},${r+m}h1v1h-1z`;
 return `<svg viewBox="0 0 ${n+2*m} ${n+2*m}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`}

// ---------- ส่งออเดอร์ ----------
async function pay(){
 if(busy||!cart.length)return;
 showErr('');
 const nm=LIFFON?'':($('nm').value||'').trim(),ph=($('ph').value||'').replace(/\D/g,'');
 if(!LIFFON&&!nm){showErr('กรุณาใส่ชื่อผู้สั่ง');return;}
 if(!/^0\d{8,9}$/.test(ph)){showErr('กรุณากรอกเบอร์โทรให้ถูกต้อง (เช่น 0812345678)');$('ph').focus();return;}
 store('nm',nm);store('ph',ph);
 busy=true;bar();
 reqId=reqId||('r'+Date.now().toString(36)+Math.random().toString(36).slice(2,8));   // กดซ้ำ/เน็ตสะดุด ไม่เกิดออเดอร์ซ้ำ
 const items=cart.map(l=>({id:l.id,size:l.sizeCode,opt:l.opt,choice:l.choice,fried:l.fried,omelet:l.omelet,note:l.note,qty:l.qty}));
 const r=await api('submitOrder',{token:token(),name:nm,phone:ph,eventId:EVENT,groupId:GROUPID,reqId,items});
 busy=false;
 if(!r.ok){
  if(r.code==='closed'){ORDERING={open:false,message:r.error};showClosed();drawGrid();}
  showErr(r.error||'ส่งออเดอร์ไม่สำเร็จ');bar();return;}
 const mine=total();
 ORDERS=r.orders||[r.order];ACTOR=nm;cart=[];reqId=null;
 const sum=ORDERS.reduce((s,o)=>s+o.total,0);
 $('oid').textContent=(ORDERS.length>1?ORDERS.length+' ออเดอร์':'ออเดอร์ '+ORDERS[0].orderId)+' · '+ORDERS[0].name;
 $('payamt').textContent=sum.toFixed(2);
 $('qrnote').textContent=(mine!==sum?`ราคาในระบบอัปเดตเป็น ${sum} บาท · `:'')+(ORDERS.length>1?'โอนแยกตาม QR ของแต่ละร้าน แล้วส่งสลิปทุกใบในกลุ่ม':'แคปหน้าจอ QR นี้ไปเปิดในแอปธนาคาร ยอดถูกใส่ให้แล้ว');
 drawPay();go('pay');
 postToGroup(ORDERS);startPoll();
}
function drawPay(){
 $('qr').innerHTML=ORDERS.map(o=>`<div class="qrbox"><div class="qrh"><b>${esc(o.shop||'')}</b><span>${o.total} บาท</span></div>${o.status==='paid'?'<div class="res ok">✅ ชำระแล้ว</div>':qrSvg(promptPayPayload(o.promptpay||CONFIG.PROMPTPAY_ID,Math.round((o.total-o.paidAmount)*100)/100))}<div class="sub">ออเดอร์ ${esc(o.orderId)}${o.account?' · '+esc(o.account):''}</div><div id="st-${esc(o.orderId)}"></div></div>`).join('');
 ORDERS.forEach(renderStatus);
}
function summaryText(L){
 const head=EVINFO?`📍 ${EVINFO.name}${EVINFO.place?' · '+EVINFO.place:''}\n`:'';
 return head+L.map(o=>{const I=o.items.map(l=>{const x=[l.size,...l.extras,l.note].filter(Boolean);
  return `• ${l.name}${l.choice?' ('+l.choice+')':''}${x.length?' ['+x.join(' · ')+']':''} ×${l.qty} = ${l.unit*l.qty}`});
  return `🍳 ออเดอร์ ${o.orderId} · ${o.name}${L.length>1||o.shop?' · '+o.shop:''}\n${I.join('\n')}\nรวม ${o.total} บาท`}).join('\n\n')+'\nโอนแล้วส่งสลิปในกลุ่มนี้ได้เลย';
}
async function postToGroup(L){      // โพสต์สรุปลงกลุ่มในนามผู้สั่ง (ใช้ได้เมื่อเปิดจากแชทและ LIFF เปิดสิทธิ์ chat_message.write)
 try{if(LIFFON&&liff.isInClient())await liff.sendMessages([{type:'text',text:summaryText(L).slice(0,4900)}]);}catch(e){}
}

// ---------- สถานะการชำระ ----------
function renderStatus(o){
 let c='warn',s;
 switch(o.status){
  case 'paid':c='ok';s='✅ ชำระแล้ว '+o.total+' บาท';break;
  case 'short':s='⚠️ โอนแล้ว '+o.paidAmount+' บาท ขาดอีก '+(Math.round((o.total-o.paidAmount)*100)/100)+' บาท — โอนส่วนที่ขาดแล้วส่งสลิปในกลุ่มอีกใบ';break;
  case 'over':s='⚠️ โอนเกินออเดอร์ '+(Math.round((o.paidAmount-o.total)*100)/100)+' บาท รอแอดมินตรวจ';break;
  case 'pending':s='🔍 '+(o.msg||'รอแอดมินตรวจสลิป');break;
  case 'dup':c='bad';s='❌ สลิปนี้เคยถูกใช้แล้ว — ส่งสลิปที่ถูกต้องในกลุ่มอีกครั้ง';break;
  default:s='⏳ ยังไม่พบสลิป — โอนแล้วส่งรูปสลิปในกลุ่มไลน์ บอทจะตรวจให้เอง';
 }
 const el=$('st-'+o.orderId);if(el)el.innerHTML=`<div class="res ${c}">${esc(s)}</div>`;
 const all=ORDERS.every(x=>x.status==='paid');
 $('result').innerHTML=all?'<div class="res ok">✅ ชำระครบทุกออเดอร์แล้ว ขอบคุณครับ</div>':'';
}
async function checkStatus(manual){
 if(!ORDERS.length)return false;
 const r=await api('orderStatus',{token:token(),name:ACTOR||USERNAME,orderIds:ORDERS.map(o=>o.orderId)});
 if(r.ok){const L=r.orders||[r.order];L.forEach(n=>{const o=ORDERS.find(x=>x.orderId===n.orderId);if(o){const was=o.status;Object.assign(o,n);if(was!==n.status&&n.status==='paid')drawPay();else renderStatus(o)}});
  if(document.querySelector('.page.on').id==='p-pay')bar();return ORDERS.every(o=>o.status==='paid');}
 if(manual)$('result').innerHTML=`<div class="res bad">${esc(r.error||'เช็กสถานะไม่สำเร็จ')}</div>`;
 return false;
}
function stopPoll(){if(poll){clearInterval(poll);poll=null}}
function startPoll(){stopPoll();let n=0;poll=setInterval(async()=>{
 if(document.hidden)return;
 if(++n>60||!ORDERS.length){stopPoll();return}          // เช็กทุก 10 วินาที นานสุด ~10 นาที (หลังจากนั้นกดเช็กเอง)
 if(await checkStatus())stopPoll();
},10000)}
$('sheet').onclick=e=>{if(e.target.id==='sheet')$('sheet').classList.remove('on')};
init();
