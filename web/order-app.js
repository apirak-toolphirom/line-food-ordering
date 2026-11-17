const EMOJI={'ขาหมู / หมูกรอบ / หมูแดง':'🍖','เส้น':'🍜','ข้าวผัด / ข้าวจานเดียว':'🍛'};
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let cart=[],cat='ทั้งหมด',cur=null,cats=['ทั้งหมด'];
let ORDER=null,reqId=null,busy=false,poll=null,ACTOR='';
let LIFFON=false,GROUPID=null,USERNAME='';
let ORDERING={open:true};
const total=()=>cart.reduce((s,l)=>s+l.unit*l.qty,0), count=()=>cart.reduce((s,l)=>s+l.qty,0);
const token=()=>LIFFON?liff.getAccessToken():null;
const imgSrc=m=>!m.img?'':(/^https?:\/\//.test(m.img)?m.img:(IMGS[m.img]||''));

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

async function init(){
  try{
    if(!API||API.indexOf('PASTE_')===0)throw new Error('ยังไม่ได้ใส่ URL ของ API (ค่า API บรรทัดแรกของสคริปต์ในไฟล์นี้)');
    let r;
    try{r=await (await fetch(API+'?action=menu')).json();}catch(e){throw new Error('โหลดเมนูไม่ได้ — ตรวจสอบอินเทอร์เน็ตหรือ URL ของ API');}
    if(!r.ok)throw new Error(r.error||'โหลดเมนูไม่สำเร็จ');
    ORDERING=r.ordering||{open:true};MENU=r.menu;CONFIG={PROMPTPAY_ID:r.promptpay,EGG_FRIED:r.egg.fried,EGG_OMELET:r.egg.omelet,MODE:r.mode};
    $('shop').textContent='🍳 '+(r.shopName||'สั่งอาหาร');document.title=r.shopName||'สั่งอาหาร';
    if(r.liffId&&window.liff){
      await liff.init({liffId:r.liffId});
      if(!liff.isLoggedIn()){liff.login();return;}
      LIFFON=true;USERNAME=(await liff.getProfile()).displayName;
      try{GROUPID=(liff.getContext()||{}).groupId||null;}catch(e){}
    }
    if(!LIFFON&&CONFIG.MODE==='PROD')throw new Error('กรุณาเปิดหน้านี้จากปุ่มในกลุ่มไลน์');
  }catch(e){fatal(e.message||String(e));return;}
  cats=['ทั้งหมด',...new Set(MENU.map(m=>m.cat))];
  $('who').textContent=LIFFON?'ผู้สั่ง: '+USERNAME:'ผู้สั่ง: (โหมดทดสอบ ไม่ได้ล็อกอิน LINE)';
  $('nmbox').style.display=LIFFON?'none':'block';
  const tb=$('testbar');tb.style.display=CONFIG.MODE==='PROD'?'none':'block';
  tb.textContent='โหมดทดสอบ — ออเดอร์นี้ไม่ใช่ของจริง'+(LIFFON?'':' (ไม่ได้ล็อกอิน LINE จึงตรวจสลิปจากกลุ่มอัตโนมัติไม่ได้ ให้แอดมินกดยืนยัน)');
  showClosed();drawChips();drawGrid();bar();
}

function drawChips(){$('chips').innerHTML=cats.map(c=>`<button class="chip ${c===cat?'on':''}" data-c="${esc(c)}">${esc(c)}</button>`).join('');
 $('chips').querySelectorAll('button').forEach(b=>b.onclick=()=>{cat=b.dataset.c;drawChips();drawGrid()});}
function priceText(m){if(m.single)return `ราคา <strong>${m.single}</strong>`;
 return `ธรรมดา <strong>${m.normal??'–'}</strong> · พิเศษ <strong>${m.special}</strong>`;}
function drawGrid(){
 $('grid').innerHTML=MENU.filter(m=>cat==='ทั้งหมด'||m.cat===cat).map(m=>{
  const s=imgSrc(m),im=s?`<img src="${esc(s)}" alt="" loading="lazy">`:`<div class="ph">${EMOJI[m.cat]||'🍽️'}</div>`;
  return `<button class="item" ${(m.unavailable||!ORDERING.open)?'disabled':''} data-id="${m.id}">${im}<span><b>${esc(m.name)}</b><span class="pr">${priceText(m)}</span>${m.unavailable?'<br><span class="tag">หมดชั่วคราว</span>':''}</span></button>`}).join('');
 $('grid').querySelectorAll('button').forEach(b=>b.onclick=()=>openSheet(+b.dataset.id));}

function openSheet(id){const m=MENU.find(x=>x.id===id);
 cur={m,size:m.single?'single':(m.normal!=null?'normal':'special'),choice:m.choices?m.choices[0]:null,fried:false,omelet:false,note:'',qty:1};renderSheet();$('sheet').classList.add('on');}
function unitOf(c){const m=c.m;let p=m.single||(c.size==='special'?m.special:m.normal);if(c.fried)p+=CONFIG.EGG_FRIED;if(c.omelet)p+=CONFIG.EGG_OMELET;return p}
function renderSheet(){const c=cur,m=c.m;let h=`<h2>${esc(m.name)}</h2>`;
 const s=imgSrc(m);if(s)h+=`<img src="${esc(s)}" style="width:100%;max-height:170px;object-fit:cover;border-radius:12px;margin:6px 0">`;
 if(m.choices){h+='<div class="lbl">เลือกชนิด</div>'+m.choices.map(x=>`<label class="opt"><span>${esc(x)}</span><input type="radio" name="ch" value="${esc(x)}" ${c.choice===x?'checked':''}></label>`).join('')}
 if(!m.single){h+='<div class="lbl">ขนาด</div>'+
  `<label class="opt ${m.normal==null?'dis':''}"><span>ธรรมดา</span><span>${m.normal==null?'รอยืนยันราคา':m.normal+' บาท'}</span><input type="radio" name="sz" value="normal" ${c.size==='normal'?'checked':''} ${m.normal==null?'disabled':''}></label>`+
  `<label class="opt"><span>พิเศษ</span><span>${m.special} บาท</span><input type="radio" name="sz" value="special" ${c.size==='special'?'checked':''}></label>`}
 h+=`<div class="lbl">เพิ่มไข่</div><label class="opt"><span>ใส่ไข่ดาว</span><span>+${CONFIG.EGG_FRIED}</span><input type="checkbox" id="eg" ${c.fried?'checked':''}></label>
 <label class="opt"><span>ใส่ไข่เจียว</span><span>+${CONFIG.EGG_OMELET}</span><input type="checkbox" id="om" ${c.omelet?'checked':''}></label>
 <div class="lbl">หมายเหตุ (ไม่เผ็ด, ไม่ผัก ฯลฯ)</div><input type="text" id="nt" maxlength="80" value="${esc(c.note)}">
 <div class="qty"><button id="mn">−</button><span>${c.qty}</span><button id="pl">+</button></div>
 <button class="btn" id="add"><span>เพิ่มลงตะกร้า</span><span>${unitOf(c)*c.qty} บาท</span></button>
 <div style="height:8px"></div><button class="btn alt" id="cx">ยกเลิก</button>`;
 $('sheetbody').innerHTML=h;const b=$('sheetbody');
 b.querySelectorAll('[name=ch]').forEach(e=>e.onchange=()=>{c.choice=e.value});
 b.querySelectorAll('[name=sz]').forEach(e=>e.onchange=()=>{c.size=e.value;c.note=$('nt').value;renderSheet()});
 const eg=$('eg'),om=$('om'),nt=$('nt');
 eg.onchange=()=>{c.fried=eg.checked;c.note=nt.value;renderSheet()};om.onchange=()=>{c.omelet=om.checked;c.note=nt.value;renderSheet()};
 $('mn').onclick=()=>{c.note=nt.value;if(c.qty>1)c.qty--;renderSheet()};$('pl').onclick=()=>{c.note=nt.value;if(c.qty<50)c.qty++;renderSheet()};
 $('cx').onclick=()=>$('sheet').classList.remove('on');
 $('add').onclick=()=>{c.note=nt.value.trim();const sz=m.single?'':(c.size==='special'?'พิเศษ':'ธรรมดา');
  const ex=[c.fried?'ไข่ดาว':'',c.omelet?'ไข่เจียว':''].filter(Boolean);
  const key=[m.id,c.size,c.choice,ex.join('+'),c.note].join('|');const f=cart.find(l=>l.key===key);
  if(f)f.qty+=c.qty;else cart.push({key,id:m.id,sizeCode:c.size,fried:c.fried,omelet:c.omelet,name:m.name,choice:c.choice,size:sz,extras:ex,note:c.note,unit:unitOf(c),qty:c.qty});
  reqId=null;$('sheet').classList.remove('on');bar();};}

function bar(){const p=document.querySelector('.page.on').id,b=$('barbtn');
 if(!ORDERING.open&&(p==='p-menu'||p==='p-cart')){b.disabled=true;b.innerHTML='<span>⛔ ปิดรับออเดอร์</span><span></span>';b.onclick=null;return}
 if(p==='p-menu'){b.disabled=!cart.length;b.innerHTML=`<span>🛒 ตะกร้า (${count()} จาน)</span><span>${total()} บาท</span>`;b.onclick=()=>go('cart')}
 else if(p==='p-cart'){b.disabled=!cart.length||busy;b.innerHTML=`<span>${busy?'กำลังส่งออเดอร์…':'สั่งและชำระเงิน'}</span><span>${total()} บาท</span>`;b.onclick=()=>pay()}
 else{b.disabled=true;b.innerHTML=ORDER?`<span>ออเดอร์ ${esc(ORDER.orderId)}</span><span>${ORDER.status==='paid'?'✅ ชำระแล้ว':'รอชำระ '+ORDER.total+' บาท'}</span>`:'<span>รอชำระเงิน</span><span></span>';b.onclick=null}}
function go(n){document.querySelectorAll('.page').forEach(x=>x.classList.remove('on'));$('p-'+n).classList.add('on');if(n==='cart'){showErr('');drawCart()}bar();scrollTo(0,0)}
function drawCart(){
 $('cartlist').innerHTML=cart.length?cart.map((l,i)=>`<div class="line"><div><b>${esc(l.name)}</b>${l.choice?' ('+esc(l.choice)+')':''}<div class="sub">${[l.size,...l.extras,l.note].filter(Boolean).map(esc).join(' · ')||'—'}</div><div class="sub">${l.unit} บาท/จาน × ${l.qty}</div></div><div style="text-align:right"><b>${l.unit*l.qty}</b><br><button class="chip" onclick="rm(${i})">ลบ</button></div></div>`).join('')+`<div class="tot"><span>รวม</span><span>${total()} บาท</span></div>`:'<div class="sub">ตะกร้าว่าง</div>';}
function rm(i){cart.splice(i,1);reqId=null;drawCart();bar()}
function qrSvg(text){const q=qrcode(0,'M');q.addData(text);q.make();const n=q.getModuleCount(),m=2;let d='';
 for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(q.isDark(r,c))d+=`M${c+m},${r+m}h1v1h-1z`;
 return `<svg viewBox="0 0 ${n+2*m} ${n+2*m}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`}

// ---------- ส่งออเดอร์ ----------
async function pay(){
 if(busy||!cart.length)return;
 showErr('');
 const nm=LIFFON?'':($('nm').value||'').trim();
 if(!LIFFON&&!nm){showErr('กรุณาใส่ชื่อผู้สั่ง');return;}
 if(!CONFIG.PROMPTPAY_ID){showErr('ร้านยังไม่ได้ตั้งเลขพร้อมเพย์ในระบบ แจ้งแอดมินก่อนครับ');return;}
 busy=true;bar();
 reqId=reqId||('r'+Date.now().toString(36)+Math.random().toString(36).slice(2,8));   // กดซ้ำ/เน็ตสะดุด ไม่เกิดออเดอร์ซ้ำ
 const items=cart.map(l=>({id:l.id,size:l.sizeCode,choice:l.choice,fried:l.fried,omelet:l.omelet,note:l.note,qty:l.qty}));
 const r=await api('submitOrder',{token:token(),name:nm,groupId:GROUPID,reqId,items});
 busy=false;
 if(!r.ok){
  if(r.code==='closed'){ORDERING={open:false,message:r.error};showClosed();drawGrid();}
  showErr(r.error||'ส่งออเดอร์ไม่สำเร็จ');bar();return;}
 const mine=total();
 ORDER=r.order;ACTOR=nm;cart=[];reqId=null;
 $('oid').textContent='ออเดอร์ '+ORDER.orderId+' · '+ORDER.name;
 $('payamt').textContent=ORDER.total.toFixed(2);
 $('qr').innerHTML=qrSvg(promptPayPayload(CONFIG.PROMPTPAY_ID,ORDER.total));
 $('qrnote').textContent=(mine!==ORDER.total?`ราคาในระบบอัปเดตเป็น ${ORDER.total} บาท · `:'')+'แคปหน้าจอ QR นี้ไปเปิดในแอปธนาคาร ยอดถูกใส่ให้แล้ว';
 renderStatus(ORDER);go('pay');
 postToGroup(ORDER);startPoll();
}
function summaryText(o){
 const L=o.items.map(l=>{const x=[l.size,...l.extras,l.note].filter(Boolean);
  return `• ${l.name}${l.choice?' ('+l.choice+')':''}${x.length?' ['+x.join(' · ')+']':''} ×${l.qty} = ${l.unit*l.qty}`});
 return `🍳 ออเดอร์ ${o.orderId} · ${o.name}\n${L.join('\n')}\nรวม ${o.total} บาท — โอนแล้วส่งสลิปในกลุ่มนี้ได้เลย`;
}
async function postToGroup(o){      // โพสต์สรุปลงกลุ่มในนามผู้สั่ง (ใช้ได้เมื่อเปิดจากแชทและ LIFF เปิดสิทธิ์ chat_message.write)
 try{if(LIFFON&&liff.isInClient())await liff.sendMessages([{type:'text',text:summaryText(o)}]);}catch(e){}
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
 $('result').innerHTML=`<div class="res ${c}">${esc(s)}</div>`;
}
async function checkStatus(manual){
 if(!ORDER)return false;
 const r=await api('orderStatus',{token:token(),name:ACTOR||USERNAME,orderId:ORDER.orderId});
 if(r.ok){Object.assign(ORDER,r.order);renderStatus(r.order);if(document.querySelector('.page.on').id==='p-pay')bar();return r.order.status==='paid';}
 if(manual)$('result').innerHTML=`<div class="res bad">${esc(r.error||'เช็กสถานะไม่สำเร็จ')}</div>`;
 return false;
}
function stopPoll(){if(poll){clearInterval(poll);poll=null}}
function startPoll(){stopPoll();let n=0;poll=setInterval(async()=>{
 if(document.hidden)return;
 if(++n>60||!ORDER){stopPoll();return}          // เช็กทุก 10 วินาที นานสุด ~10 นาที (หลังจากนั้นกดเช็กเอง)
 if(await checkStatus())stopPoll();
},10000)}
$('sheet').onclick=e=>{if(e.target.id==='sheet')$('sheet').classList.remove('on')};
init();
