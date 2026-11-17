// slipParser.js — ใช้ได้ทั้ง Google Apps Script (.gs) และ Node
// อ่านข้อความที่ได้จาก iApp OCR (ช่อง "markdown") แล้วแยก ยอด / รหัสอ้างอิง / วันเวลา / ผู้รับ
const TH_MONTHS={'ม.ค.':1,'ก.พ.':2,'มี.ค.':3,'เม.ย.':4,'พ.ค.':5,'มิ.ย.':6,'ก.ค.':7,'ส.ค.':8,'ก.ย.':9,'ต.ค.':10,'พ.ย.':11,'ธ.ค.':12};

function parseSlipText(text, cfg){            // cfg.payeeLast4 = เลขท้ายพร้อมเพย์ผู้รับ เช่น '6358'
  const t=String(text||'').replace(/\r/g,'');
  const out={amount:null,ref:null,datetime:null,payeeOk:false};
  // ยอด: ตัวเลขทศนิยม 2 ตำแหน่งตัวแรกที่มากกว่า 0 (0.00 คือค่าธรรมเนียม)
  const nums=[...t.matchAll(/(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})(?!\d)/g)].map(m=>parseFloat(m[0].replace(/,/g,'')));
  const amt=nums.find(n=>n>0); out.amount=(amt===undefined)?null:amt;
  // รหัสอ้างอิง: คำนำหน้าต่างกันตามธนาคาร
  const r=t.match(/(?:รหัสอ้างอิง|รหัสทำรายการ|เลขที่รายการ)\s*:?\s*([A-Za-z0-9]{10,})/);
  out.ref=r?r[1]:null;
  // วันเวลา: "15 พ.ย. 69 12:05", "15 พ.ย. 2569 - 12:08", "15 พ.ย. 2569 12:06:08"
  const mon=Object.keys(TH_MONTHS).map(s=>s.replace(/\./g,'\\.')).join('|');
  const d=t.match(new RegExp('(\\d{1,2})\\s*('+mon+')\\s*(\\d{2,4})\\D{0,4}?(\\d{1,2}):(\\d{2})(?::(\\d{2}))?'));
  if(d){let y=+d[3]; y=(y<100)?2500+y-543:(y>=2400?y-543:y);
    out.datetime=new Date(Date.UTC(y,TH_MONTHS[d[2]]-1,+d[1],+d[4]-7,+d[5],+(d[6]||0)));}   // เวลาไทย UTC+7
  out.payeeOk=!!cfg.payeeLast4 && t.indexOf(cfg.payeeLast4)>=0;
  return out;
}

// ตัดสินสถานะเทียบกับออเดอร์ (รหัสสถานะตรงกับแดชบอร์ด)
function judgeSlip(p, orderTotal, usedRefs, now, cfg){
  const maxAgeH=cfg.maxAgeHours||36;
  if(p.amount==null||!p.ref||!p.datetime) return {status:'pending',msg:'อ่านสลิปไม่ครบ รอแอดมินตรวจ'};
  if(!p.payeeOk) return {status:'pending',msg:'ผู้รับไม่ตรงบัญชีร้าน รอแอดมินตรวจ'};
  if(usedRefs.indexOf(p.ref)>=0) return {status:'dup',msg:'สลิปนี้เคยถูกใช้แล้ว'};
  const ageH=(now-p.datetime)/3600000;
  if(ageH>maxAgeH||ageH<-0.17) return {status:'pending',msg:'วันเวลาสลิปผิดปกติ รอแอดมินตรวจ'};
  const diff=Math.round((p.amount-orderTotal)*100)/100;
  if(diff===0) return {status:'paid',msg:'จ่ายครบ '+orderTotal+' บาท'};
  if(diff<0)  return {status:'short',msg:'ยอด '+p.amount+' ขาดอีก '+(-diff)+' บาท'};
  return {status:'over',msg:'ยอด '+p.amount+' เกินออเดอร์ '+diff+' บาท รอแอดมินตรวจ'};
}
if(typeof module!=='undefined')module.exports={parseSlipText,judgeSlip};
