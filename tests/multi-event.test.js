// รัน: node tests/multi-event.test.js apps-script/Code.gs  (จำลอง Sheets/Lock/Cache ในหน่วยความจำ)
const H=require('./gas-harness.js');const assert=require('assert');
const {api,call,SS,reset}=H;let n=0;const ok=(c,m)=>{assert(c,m);n++};
const setRow=(sheet,key,col,val)=>{const s=SS.sheets[sheet],h=s.d[0];const r=s.d.findIndex(x=>x[0]===key);s.d[r][h.indexOf(col)]=val;reset()};
call('setup');
setRow('Config','PROMPTPAY_ID','value','0812345678');
// 1) แบบเดิม
let m=api({action:'menu'});ok(m.ok&&!m.chooseEvent&&m.menu.length===19,'legacy menu '+m.menu.length);
ok(m.menu.every(x=>x.shop==='ร้านข้าวผัด'),'legacy shop');
let r=api({action:'submitOrder',name:'ก',items:[{id:2,size:'special',qty:1,fried:true}]});ok(!r.ok&&/เบอร์/.test(r.error),'phone required');
r=api({action:'submitOrder',name:'ก',phone:'0811111111',reqId:'a1',items:[{id:2,size:'special',qty:1,fried:true}]});
ok(r.ok&&r.orders.length===1&&r.order.total===70&&r.order.shop==='ร้านข้าวผัด'&&r.order.eventId==='','legacy order '+JSON.stringify(r.order));
// 2) ร้านอบรม
call('addTrainingShops');call('addTrainingShops');
ok(SS.sheets.Menu.d.length-1===19+63,'menu rows '+(SS.sheets.Menu.d.length-1));
ok(SS.sheets.Shops.d.length-1===3&&SS.sheets.Events.d.length-1===1,'shops/events once');
m=api({action:'menu'});ok(m.chooseEvent&&m.events.length===0&&/ยังไม่มี/.test(m.error),'none open');
setRow('Events','EV1','เปิดใช้','TRUE');setRow('Events','EV1','GROUP_ID','G1');
m=api({action:'menu'});ok(m.ok&&m.event.id==='EV1'&&m.menu.length===63&&m.shops.length===3,'ev menu '+m.menu.length);
const latte=m.menu.find(x=>x.name==='ลาเต้');ok(latte.opts.length===3&&latte.opts[1].name==='เย็น'&&latte.opts[1].price===40&&latte.choices.length===3&&latte.noEgg,'opts');
ok(SS.sheets.Shops.d.slice(1).every(r=>r[1]==='0857659669'),'mock pp');SS.sheets.Shops.d[1][1]='';reset();
r=api({action:'submitOrder',name:'ข',phone:'0822222222',reqId:'b1',items:[{id:101,qty:2}]});ok(!r.ok&&/พร้อมเพย์/.test(r.error),'shop pp required: '+r.error);
const shops=SS.sheets.Shops.d;shops[1][1]='0811110001';shops[2][1]='0811110002';shops[3][1]='0811110003';reset();
r=api({action:'submitOrder',name:'ข',phone:'0822222222',reqId:'b1',items:[{id:101,qty:2,fried:true},{id:309,opt:'เย็น',choice:'หวานน้อย',qty:1},{id:201,qty:1,omelet:true},{id:309,opt:'ปั่นมาก',qty:1}]});
ok(!r.ok&&/ตัวเลือก/.test(r.error),'bad opt');
r=api({action:'submitOrder',name:'ข',phone:'0822222222',reqId:'b1',items:[{id:101,qty:2,fried:true},{id:309,opt:'เย็น',choice:'หวานน้อย',qty:1},{id:201,qty:1,omelet:true}]});
ok(r.ok&&r.orders.length===3,'split');
const by=Object.fromEntries(r.orders.map(o=>[o.shop,o]));
ok(by['ร้านขนมปังปิ้ง'].total===40,'toast no egg '+by['ร้านขนมปังปิ้ง'].total);
ok(by['168 Prosper café'].total===40&&by['168 Prosper café'].items[0].size==='เย็น','drink');
ok(by['ร้านข้าวจานเดียว'].total===75,'rice+omelet '+by['ร้านข้าวจานเดียว'].total);
ok(by['168 Prosper café'].promptpay==='0811110003','pp per shop');
let d=api({action:'submitOrder',name:'ข',phone:'0822222222',reqId:'b1',items:[{id:101,qty:1}]});ok(d.duplicate&&d.orders.length===3,'idempotent');
r=api({action:'submitOrder',eventId:'EV9',name:'ข',phone:'0822222222',items:[{id:101,qty:1}]});ok(!r.ok,'bad event');
r=api({action:'submitOrder',name:'ข',phone:'0822222222',items:[{id:2,qty:1}]});ok(!r.ok&&/ไม่พบเมนู/.test(r.error),'item not in event');
// สลิป
const now=new Date(),th=new Date(now.getTime()+7*3600e3);
const M=['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
const dt=`${th.getUTCDate()} ${M[th.getUTCMonth()]} ${th.getUTCFullYear()+543-2500} ${String(th.getUTCHours()).padStart(2,'0')}:${String(th.getUTCMinutes()).padStart(2,'0')}`;
const slip=(amt,ref,l4)=>`โอนเงินสำเร็จ\n${dt}\nจำนวน: ${amt}.00 บาท\nค่าธรรมเนียม: 0.00 บาท\nรหัสอ้างอิง: ${ref}\nxxx-xxx-${l4}`;
let s=call('processSlip_','TEST:ข',slip(40,'REF0000000001','0003'),null,'m1','G1');
ok(s.status==='paid'&&s.shop==='168 Prosper café','pay cafe '+JSON.stringify(s));
s=call('processSlip_','TEST:ข',slip(40,'REF0000000002','0001'),null,'m2','G1');
ok(s.status==='paid'&&s.shop==='ร้านขนมปังปิ้ง','pay toast (same amount, payee decides) '+JSON.stringify(s));
s=call('processSlip_','TEST:ข',slip(75,'REF0000000003','9999'),null,'m3','G1');
ok(s.status==='pending'&&s.shop==='ร้านข้าวจานเดียว','wrong payee pending '+JSON.stringify(s));
s=call('processSlip_','TEST:ข',slip(75,'REF0000000001','0002'),null,'m4','G1');ok(s.status==='dup','dup ref');
s=call('processSlip_','TEST:ข',slip(75,'REF0000000004','0002'),null,'m5','G2');ok(s.status==='noorder','other group');
s=call('processSlip_','TEST:ก',slip(70,'REF0000000005','5678'),null,'m6','');ok(s.status==='paid','legacy slip '+JSON.stringify(s));
// สถานะ + แอดมิน
const ids=d.orders.map(o=>o.orderId);
let st=api({action:'orderStatus',name:'ข',orderIds:ids});ok(st.ok&&st.orders.length===3&&st.orders.filter(o=>o.status==='paid').length===2,'status multi');
H.props.ADMIN_KEY=H.props.ADMIN_KEY;
let ad=api({action:'adminOrders',key:H.props.ADMIN_KEY,eventId:'EV1'});ok(ad.ok&&ad.orders.length===3&&ad.events.length===1,'admin filter');
ad=api({action:'adminOrders',key:H.props.ADMIN_KEY});ok(ad.orders.length===4,'admin all');
setRow('Events','EV1','เปิดใช้','');
r=api({action:'submitOrder',eventId:'EV1',name:'ค',phone:'0833333333',items:[{id:101,qty:1}]});ok(!r.ok&&r.code==='closed','closed event');
// ร้านพร้อมเพย์เดียวกัน คนละวัน: สลิปวันนี้ต้องไปออเดอร์วันนี้ แม้ยอดตรงกับออเดอร์เก่า
{const O=SS.sheets.Orders,h=O.d[0],c=k=>h.indexOf(k);
 const old=['T000101-001','2000-01-01','2000-01-01 10:00:00','TEST:ง','ง',JSON.stringify([{name:'x',qty:1,unit:50,extras:[]}]),50,'unpaid',0,'','','','EV1','ร้านขนมปังปิ้ง','0800000000'];
 const nw=['T999999-002',call('today_'),'2099-01-01 00:00:00','TEST:ง','ง',JSON.stringify([{name:'y',qty:1,unit:60,extras:[]}]),60,'unpaid',0,'','','','EV1','168 Prosper café','0800000000'];
 O.d.push(old,nw);SS.sheets.Shops.d.slice(1).forEach(r=>r[1]='0857659669');reset();
 const s2=call('processSlip_','TEST:ง',slip(50,'REF0000000099','9669'),null,'m9','G1');
 ok(s2.orderId==='T999999-002'&&s2.status==='short','same pp different day -> today '+JSON.stringify(s2));}
console.log('PASS',n);
