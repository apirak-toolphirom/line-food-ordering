/**
 * ตรวจสลิปผ่าน EasySlip + บันทึกออเดอร์ (Google Apps Script) สำหรับหน้า liff/index.html
 * วางโค้ดนี้ใน Google Sheet: ส่วนขยาย > Apps Script แล้ว Deploy เป็น Web app
 *   - Execute as: Me   - Who has access: Anyone
 * นำ URL ที่ได้ไปใส่ VERIFY_URL ใน index.html
 *
 * ตั้งค่าที่ Project Settings > Script properties:
 *   EASYSLIP_KEY    API key ของ EasySlip (https://easyslip.com) — จำเป็น
 *   RECEIVER_NAME   ชื่อบัญชีผู้รับบางส่วน เช่น "สมชาย" (ไม่บังคับ แต่แนะนำ กันโอนเข้าบัญชีอื่น)
 *   MATCH_ACCOUNT   "1" = ให้ EasySlip ตรวจว่าโอนเข้าบัญชีที่ลงทะเบียนไว้ใน EasySlip (ไม่บังคับ)
 *   LINE_TOKEN      Channel access token ของ LINE OA (ไม่บังคับ: ใช้แจ้งเตือนออเดอร์ใหม่)
 *   LINE_TO         userId หรือ groupId ของแอดมินที่จะรับแจ้งเตือน (ใช้คู่กับ LINE_TOKEN)
 */
const P = PropertiesService.getScriptProperties();

function doPost(e) {
  let body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return out({ ok: false, reason: 'ข้อมูลไม่ถูกต้อง' }); }
  if (body.action !== 'verify') return out({ ok: false, reason: 'unknown action' });
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try { return out(verify(body)); } finally { lock.releaseLock(); }
}

function verify(b) {
  const amount = Number(b.amount);
  const sh = sheet();
  // กันสลิปซ้ำในระบบเราเอง (นอกเหนือจาก checkDuplicate ของ EasySlip)
  const refs = sh.getLastRow() > 1 ? sh.getRange(2, 8, sh.getLastRow() - 1, 1).getValues().flat().map(String) : [];

  const req = { payload: String(b.payload || '').slice(0, 128), matchAmount: amount, checkDuplicate: true, remark: String(b.phone || '') };
  if (P.getProperty('MATCH_ACCOUNT') === '1') req.matchAccount = true;
  const res = UrlFetchApp.fetch('https://api.easyslip.com/v2/verify/bank', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + P.getProperty('EASYSLIP_KEY') },
    payload: JSON.stringify(req)
  });
  const j = JSON.parse(res.getContentText() || '{}');
  if (!j.success) {
    const code = j.error && j.error.code;
    const reason = code === 'SLIP_NOT_FOUND' ? 'ไม่พบรายการโอนนี้ในระบบธนาคาร (อาจเป็นสลิปปลอม)'
      : code === 'SLIP_PENDING' ? 'ธนาคารยังไม่ยืนยันรายการ รอ 2-3 นาทีแล้วแนบใหม่'
      : 'ตรวจสลิปไม่ผ่าน (' + (code || res.getResponseCode()) + ')';
    return log(sh, b, '', amount, 'ไม่ผ่าน: ' + reason, { ok: false, reason });
  }
  const d = j.data, s = d.rawSlip;
  const paid = Number(s.amount.amount);
  const recv = [s.receiver.account.name.th, s.receiver.account.name.en].filter(String).join(' / ');
  if (d.isDuplicate || refs.indexOf(String(s.transRef)) >= 0)
    return log(sh, b, s.transRef, paid, 'ไม่ผ่าน: สลิปซ้ำ', { ok: false, reason: 'สลิปนี้เคยถูกใช้แล้ว' });
  if (Math.abs(paid - amount) > 0.001)
    return log(sh, b, s.transRef, paid, 'ไม่ผ่าน: ยอดไม่ตรง', { ok: false, reason: 'ยอดในสลิป ' + paid + ' บาท ไม่ตรงกับยอดออเดอร์ ' + amount + ' บาท' });
  const want = P.getProperty('RECEIVER_NAME');
  if (want && recv.indexOf(want) < 0)
    return log(sh, b, s.transRef, paid, 'ไม่ผ่าน: ผู้รับไม่ตรง', { ok: false, reason: 'โอนเข้าบัญชีผู้รับไม่ถูกต้อง' });
  if (req.matchAccount && !d.matchedAccount)
    return log(sh, b, s.transRef, paid, 'ไม่ผ่าน: บัญชีไม่ตรง', { ok: false, reason: 'โอนเข้าบัญชีผู้รับไม่ถูกต้อง' });

  const result = { ok: true, amount: paid, transRef: s.transRef, receiver: recv };
  log(sh, b, s.transRef, paid, 'ชำระแล้ว', result);
  notify(b, paid, s.transRef);
  return result;
}

function sheet() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName('Orders');
  if (!sh) {
    sh = ss.insertSheet('Orders');
    sh.appendRow(['เวลา', 'ชื่อ', 'เบอร์โทร', 'รายการ', 'ยอดออเดอร์', 'ยอดในสลิป', 'สถานะ', 'เลขอ้างอิงสลิป', 'หมายเหตุ']);
    sh.setFrozenRows(1);
  }
  return sh;
}

function itemsText(b) {
  return (b.items || []).map(i => i.n + (i.o ? ' (' + i.o + ')' : '') + ' x' + i.q).join('\n');
}

function log(sh, b, ref, paid, status, result) {
  // ใส่ ' นำหน้าเพื่อกันสูตรใน Sheet จากข้อความที่ลูกค้าพิมพ์
  const t = v => "'" + String(v || '');
  sh.appendRow([new Date(), t(b.name), t(b.phone), t(itemsText(b)), Number(b.amount), paid, status, String(ref || ''), t(b.note)]);
  return result;
}

function notify(b, paid, ref) {
  const token = P.getProperty('LINE_TOKEN'), to = P.getProperty('LINE_TO');
  if (!token || !to) return;
  const text = '🧾 ออเดอร์ใหม่ (ชำระแล้ว)\nชื่อ: ' + b.name + '\nโทร: ' + b.phone + '\n' + itemsText(b) +
    '\nรวม ' + paid + ' บาท\nอ้างอิง ' + ref + (b.note ? '\nหมายเหตุ: ' + b.note : '');
  UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify({ to: to, messages: [{ type: 'text', text: text.slice(0, 4900) }] })
  });
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
