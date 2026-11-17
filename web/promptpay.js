function crc16(s){let c=0xFFFF;for(let i=0;i<s.length;i++){c^=s.charCodeAt(i)<<8;for(let j=0;j<8;j++)c=(c&0x8000)?((c<<1)^0x1021)&0xFFFF:(c<<1)&0xFFFF;}return c.toString(16).toUpperCase().padStart(4,'0');}
function tlv(t,v){return t+String(v.length).padStart(2,'0')+v;}
function promptPayPayload(id,amount){
  id=String(id).replace(/\D/g,'');
  let acc,sub;
  if(id.length===13){sub='02';acc=id;}                       // เลขบัตรประชาชน / นิติบุคคล
  else{sub='01';acc='0066'+id.replace(/^0/,'');}              // เบอร์โทร 0XXXXXXXXX -> 0066XXXXXXXXX
  const merchant=tlv('00','A000000677010111')+tlv(sub,acc);
  let p=tlv('00','01')+tlv('01',amount>0?'12':'11')+tlv('29',merchant)+tlv('58','TH')+tlv('53','764');
  if(amount>0)p+=tlv('54',amount.toFixed(2));
  p+='6304';
  return p+crc16(p);
}
if(typeof module!=='undefined')module.exports={crc16,promptPayPayload};
