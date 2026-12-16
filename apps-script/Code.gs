/*****************************************************************
 * ระบบสั่งอาหารในกลุ่มไลน์ — Backend (Google Apps Script)
 * ผูกกับ Google Sheet (Extensions > Apps Script)  |  Deploy เป็น Web app
 *
 * หน้าที่
 *  1) API สำหรับหน้าสั่งอาหาร (LIFF) และแดชบอร์ด  → doGet / doPost (action=...)
 *  2) Webhook ของ LINE: รับรูปสลิปจากกลุ่ม → โหลดรูป → iApp OCR → ตรวจ → อัปเดตสถานะ → reply
 *
 * ความลับ (Script Properties ไม่ใช่ในชีต/โค้ด):
 *   LINE_CHANNEL_TOKEN, IAPP_API_KEY, WEBHOOK_SECRET, ADMIN_KEY  (+ SHEET_ID ตั้งอัตโนมัติ)
 * ค่าทั่วไป อยู่หน้า Config ในชีต
 *****************************************************************/

const TZ = 'Asia/Bangkok';

class UserError extends Error {
  constructor(msg, code) { super(msg); this.code = code || ''; }
}
function fail_(msg, code) { throw new UserError(msg, code); }

// ---------------------------------------------------------------
// โครงสร้างชีต
// ---------------------------------------------------------------
// คอลัมน์ใหม่ต่อท้ายเสมอ (setup เติมหัวคอลัมน์ที่ขาดให้ชีตเดิม ตำแหน่งจึงตรงกับลำดับนี้)
const SCHEMA = {
  Config:   { cols: ['key', 'value', 'คำอธิบาย'], num: [] },
  Menu:     { cols: ['id', 'หมวด', 'ชื่อเมนู', 'ราคาธรรมดา', 'ราคาพิเศษ', 'ราคาเดียว', 'ตัวเลือกเนื้อ', 'รูป(ชื่อ/URL)', 'หยุดขาย',
                     'ร้าน', 'ตัวเลือกราคา', 'ไม่มีไข่'], num: ['id', 'ราคาธรรมดา', 'ราคาพิเศษ', 'ราคาเดียว'] },
  Orders:   { cols: ['orderId', 'date', 'createdAt', 'userId', 'name', 'items', 'total', 'status', 'paidAmount', 'reqId', 'updatedAt', 'lastMsg',
                     'eventId', 'shop', 'phone'], num: ['total', 'paidAmount'] },
  Payments: { cols: ['time', 'messageId', 'userId', 'orderId', 'amount', 'ref', 'slipTime', 'payeeOk', 'status', 'msg', 'consumed'], num: ['amount'] },
  // ร้าน: แต่ละร้านรับเงินเข้าพร้อมเพย์ของตัวเอง (ร้านที่ไม่มีในชีตนี้ใช้ PROMPTPAY_ID ในหน้า Config)
  Shops:    { cols: ['ร้าน', 'PROMPTPAY_ID', 'PAYEE_LAST4', 'ชื่อบัญชี', 'หมายเหตุ'], num: [] },
  // กิจกรรม: แต่ละงานอบรมมีสถานที่ ร้าน (คั่นด้วย |) และกลุ่มไลน์ของตัวเอง — ไม่มีแถวเลย = ใช้แบบเดิม (ร้านเดียว)
  Events:   { cols: ['eventId', 'ชื่อกิจกรรม', 'สถานที่', 'วันที่', 'ร้าน', 'GROUP_ID', 'เปิดใช้', 'หมายเหตุ'], num: [] }
};

const CFG_DEFAULTS = [
  ['MODE', 'TEST', 'TEST = ทดสอบ (สั่งได้โดยไม่ล็อกอิน LINE) / PROD = ใช้งานจริง (ต้องล็อกอิน LINE)'],
  ['GROUP_ID', '', 'ID กลุ่มไลน์ที่รับสลิป — พิมพ์ /groupid ในกลุ่ม บอทจะตอบให้'],
  ['LIFF_ID', '', 'LIFF ID ของหน้าสั่งอาหาร'],
  ['LOGIN_CHANNEL_ID', '', 'Channel ID ของ LINE Login channel (ใช้ตรวจโทเค็น ต้องใส่เมื่อ MODE=PROD)'],
  ['PROMPTPAY_ID', '', 'เบอร์พร้อมเพย์ / เลขบัตรประชาชน ของร้าน (ใช้สร้าง QR)'],
  ['PAYEE_LAST4', '', 'เลขท้าย 4 ตัวฝั่งผู้รับที่ขึ้นบนสลิป (ว่าง = ใช้ 4 ตัวท้ายของ PROMPTPAY_ID)'],
  ['SHOP_NAME', 'ร้านข้าวผัด', 'ชื่อร้านหลัก (เมนูที่ช่อง "ร้าน" ว่าง ถือเป็นของร้านนี้)'],
  ['EGG_FRIED', '10', 'ราคาเพิ่มไข่ดาว (บาท)'],
  ['EGG_OMELET', '15', 'ราคาเพิ่มไข่เจียว (บาท)'],
  ['MAX_SLIP_AGE_HOURS', '36', 'สลิปเก่ากว่านี้ (ชั่วโมง) ให้รอแอดมินตรวจ'],
  ['ORDER_MODE', 'OPEN', 'การรับออเดอร์: OPEN = เปิดตลอด / CLOSED = ปิด / AUTO = ตามเวลาด้านล่าง (ตั้งจากแดชบอร์ดได้)'],
  ['ORDER_OPEN_TIME', '', 'โหมด AUTO: เวลาเปิดรับ เช่น 08:00 (ว่าง = ไม่จำกัดต้น)'],
  ['ORDER_CLOSE_TIME', '', 'โหมด AUTO: เวลาปิดรับ เช่น 10:30 (ว่าง = ไม่จำกัดท้าย)'],
  ['ORDER_DAYS', '', 'โหมด AUTO: วันที่เปิดรับ 1=จันทร์ … 7=อาทิตย์ คั่นด้วย , เช่น 2,4 (ว่าง = ทุกวัน)'],
  ['CLOSED_MESSAGE', 'ขณะนี้ปิดรับออเดอร์', 'ข้อความที่แสดงเมื่อปิดรับ']
];

// เมนูตั้งต้น (ตรงกับ menu.csv)  [id, หมวด, ชื่อ, ธรรมดา, พิเศษ, ราคาเดียว, ตัวเลือก(คั่น |), รูป, หยุดขาย]
const MENU_SEED = [
  [1, "ขาหมู / หมูกรอบ / หมูแดง", "ขาหมู (จานละ)", "", "", 60, "", "khakamu", ""],
  [2, "ขาหมู / หมูกรอบ / หมูแดง", "ข้าวขาหมู", 50, 60, "", "", "khakamu", ""],
  [3, "ขาหมู / หมูกรอบ / หมูแดง", "ข้าวหมูกรอบ", 50, 60, "", "", "crispy_red", ""],
  [4, "ขาหมู / หมูกรอบ / หมูแดง", "ข้าวหมูแดง", "", "", 50, "", "redpork", ""],
  [5, "ขาหมู / หมูกรอบ / หมูแดง", "ข้าวหมูกรอบหมูแดง", 50, 60, "", "", "crispy_red", ""],
  [6, "ขาหมู / หมูกรอบ / หมูแดง", "หมูกรอบหมูแดง (จานละ)", "", "", 80, "", "crispy_red", ""],
  [8, "เส้น", "ผัดซีอิ๊วหมู", 50, 60, "", "", "seiw", ""],
  [9, "เส้น", "ราดหน้าหมู", 50, 60, "", "", "seiw", ""],
  [10, "เส้น", "ก๋วยเตี๋ยว", 40, 50, "", "", "noodle", ""],
  [11, "ข้าวผัด / ข้าวจานเดียว", "ข้าวผัด", 40, 50, "", "หมู|กุนเชียง|แหนม", "friedrice_egg", ""],
  [12, "ข้าวผัด / ข้าวจานเดียว", "ข้าวผัดไข่เค็ม / หนำเลี้ยบ", 50, 60, "", "ไข่เค็ม|หนำเลี้ยบ", "friedrice_egg", ""],
  [13, "ข้าวผัด / ข้าวจานเดียว", "ข้าวผัดหมูกรอบ / ข้าวผัดปู", 50, 60, "", "หมูกรอบ|ปู", "friedrice_egg", ""],
  [14, "ข้าวผัด / ข้าวจานเดียว", "ข้าวผัดกุ้ง / หมึก", 50, 60, "", "กุ้ง|หมึก", "friedrice_egg", ""],
  [15, "ข้าวผัด / ข้าวจานเดียว", "ข้าวผัดทะเล", "", "", 60, "", "friedrice_egg", ""],
  [16, "ข้าวผัด / ข้าวจานเดียว", "ข้าวกะเพราหมูกรอบ", 50, 60, "", "", "kapao", ""],
  [17, "ข้าวผัด / ข้าวจานเดียว", "ข้าวคะน้าหมูกรอบ", 50, 60, "", "", "kapao", ""],
  [18, "ข้าวผัด / ข้าวจานเดียว", "ข้าวผัดพริกแกงหมูกรอบ / ข้าวผัดพริกเผา", 50, 60, "", "พริกแกงหมูกรอบ|พริกเผา", "friedrice_egg", ""],
  [19, "ข้าวผัด / ข้าวจานเดียว", "ข้าวไข่เจียวหมูสับ", 50, 60, "", "", "", ""],
  [20, "ข้าวผัด / ข้าวจานเดียว", "ข้าวคลุกกะปิ", 50, 60, "", "", "", ""]
];

// เมนูร้านชุดอบรม (ตรงกับ data/menu-ร้านอบรม.csv) — เติมด้วย addTrainingShops()
// [id, หมวด, ชื่อ, ธรรมดา, พิเศษ, ราคาเดียว, ตัวเลือก(คั่น |), รูป, หยุดขาย, ร้าน, ตัวเลือกราคา(ชื่อ:ราคา|…), ไม่มีไข่]
const TRAINING_MOCK_PROMPTPAY = '0857659669';
const TRAINING_MENU_SEED = [
  [101, "ขนมปังปิ้ง", "ขนมปังปิ้งเนยนม", "", "", 20, "", "img/t0.jpg", "", "ร้านขนมปังปิ้ง", "", "TRUE"],
  [102, "ขนมปังปิ้ง", "ขนมปังปิ้งเนยน้ำตาล", "", "", 20, "", "img/t1.jpg", "", "ร้านขนมปังปิ้ง", "", "TRUE"],
  [103, "ขนมปังปิ้ง", "ขนมปังปิ้งเนยช็อคโกแลต", "", "", 25, "", "img/t2.jpg", "", "ร้านขนมปังปิ้ง", "", "TRUE"],
  [104, "ขนมปังปิ้ง", "ขนมปังปิ้งนมคาราเมล", "", "", 25, "", "img/t3.jpg", "", "ร้านขนมปังปิ้ง", "", "TRUE"],
  [105, "ขนมปังปิ้ง", "ขนมปังปิ้งกล้วยหอมช็อกโกแลต", "", "", 39, "", "img/t4.jpg", "", "ร้านขนมปังปิ้ง", "", "TRUE"],
  [106, "ขนมปังปิ้ง", "ขนมปังปิ้งนูเทลล่า", "", "", 39, "", "img/t5.jpg", "", "ร้านขนมปังปิ้ง", "", "TRUE"],
  [107, "ขนมปังปิ้ง", "ขนมปังปิ้งวิปครีม", "", "", 39, "", "img/t6.jpg", "", "ร้านขนมปังปิ้ง", "", "TRUE"],
  [201, "ข้าวจานเดียว", "ข้าวพะแนงหมู", "", "", 60, "", "img/r0.jpg", "", "ร้านข้าวจานเดียว", "", ""],
  [202, "ข้าวจานเดียว", "ข้าวมันไก่", "", "", 60, "", "img/r1.jpg", "", "ร้านข้าวจานเดียว", "", ""],
  [203, "ข้าวจานเดียว", "ข้าวผัดหมู", "", "", 50, "", "img/r2.jpg", "", "ร้านข้าวจานเดียว", "", ""],
  [204, "ข้าวจานเดียว", "ข้าวกะเพราหมูสับ", "", "", 50, "", "img/r3.jpg", "", "ร้านข้าวจานเดียว", "", ""],
  [205, "ข้าวจานเดียว", "ข้าวไข่เจียวหมูสับ", "", "", 50, "", "img/r4.jpg", "", "ร้านข้าวจานเดียว", "", ""],
  [301, "Americano", "อเมริกาโน่", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/am0.jpg", "", "168 Prosper café", "ร้อน:30|เย็น:40", "TRUE"],
  [302, "Americano", "อเมริกาโน่มะพร้าว", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/am1.jpg", "", "168 Prosper café", "เย็น:50", "TRUE"],
  [303, "Americano", "อเมริกาโน่น้ำผึ้ง", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/am2.jpg", "", "168 Prosper café", "เย็น:50", "TRUE"],
  [304, "Americano", "อเมริกาโน่น้ำผึ้งมะนาว", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/am3.jpg", "", "168 Prosper café", "เย็น:50", "TRUE"],
  [305, "Americano", "อเมริกาโน่น้ำผึ้งมะนาวโซดา", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/am4.jpg", "", "168 Prosper café", "เย็น:50", "TRUE"],
  [306, "Americano", "อเมริกาโน่ส้ม", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/am5.jpg", "", "168 Prosper café", "เย็น:50", "TRUE"],
  [307, "กาแฟ", "เอสเปรสโซ่", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/co0.jpg", "", "168 Prosper café", "ร้อน:30|เย็น:40|ปั่น:50", "TRUE"],
  [308, "กาแฟ", "คาปูชิโน่", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/co1.jpg", "", "168 Prosper café", "ร้อน:30|เย็น:40|ปั่น:50", "TRUE"],
  [309, "กาแฟ", "ลาเต้", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/co2.jpg", "", "168 Prosper café", "ร้อน:30|เย็น:40|ปั่น:50", "TRUE"],
  [310, "กาแฟ", "มอคค่า", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/co3.jpg", "", "168 Prosper café", "ร้อน:40|เย็น:50|ปั่น:60", "TRUE"],
  [311, "กาแฟ", "คาราเมลมัคคิอาโต้", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/co4.jpg", "", "168 Prosper café", "ร้อน:40|เย็น:50|ปั่น:60", "TRUE"],
  [312, "มัทฉะ", "เพียวมัทฉะ", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/ma0.jpg", "", "168 Prosper café", "เย็น:60|ปั่น:70", "TRUE"],
  [313, "มัทฉะ", "มัทฉะนูเทลล่า", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/ma1.jpg", "", "168 Prosper café", "เย็น:70", "TRUE"],
  [314, "มัทฉะ", "มัทฉะลาเต้", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/ma2.jpg", "", "168 Prosper café", "เย็น:60|ปั่น:70", "TRUE"],
  [315, "มัทฉะ", "มัทฉะมะพร้าว", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/ma3.jpg", "", "168 Prosper café", "เย็น:70", "TRUE"],
  [316, "มัทฉะ", "มัทฉะน้ำผึ้งมะนาว", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/ma4.jpg", "", "168 Prosper café", "เย็น:70", "TRUE"],
  [317, "มัทฉะ", "มัทฉะสตรอเบอร์รี่", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/ma5.jpg", "", "168 Prosper café", "เย็น:70", "TRUE"],
  [318, "ชา", "ชาไทย", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/te0.jpg", "", "168 Prosper café", "เย็น:40|ปั่น:50", "TRUE"],
  [319, "ชา", "ชาไทยชีส", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/te1.jpg", "", "168 Prosper café", "เย็น:50", "TRUE"],
  [320, "ชา", "ชาไทยมะพร้าว", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/te2.jpg", "", "168 Prosper café", "เย็น:50", "TRUE"],
  [321, "ชา", "ชาเขียวนมสด", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/te3.jpg", "", "168 Prosper café", "ร้อน:30|เย็น:40|ปั่น:50", "TRUE"],
  [322, "ชา", "ชาเขียวนมสดสตรอเบอร์รี่", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/te4.jpg", "", "168 Prosper café", "เย็น:40", "TRUE"],
  [323, "ชา", "ชานมไต้หวัน", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/te5.jpg", "", "168 Prosper café", "เย็น:30|ปั่น:40", "TRUE"],
  [324, "ชา", "ชาเขียวมะนาว", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/te6.jpg", "", "168 Prosper café", "เย็น:40", "TRUE"],
  [325, "ชา", "ชาเขียวน้ำผึ้งมะนาว", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/te7.jpg", "", "168 Prosper café", "เย็น:40", "TRUE"],
  [326, "ชา", "ชามะลิ", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/te8.jpg", "", "168 Prosper café", "เย็น:30", "TRUE"],
  [327, "ชา", "ชาพีช", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/te9.jpg", "", "168 Prosper café", "เย็น:30", "TRUE"],
  [328, "นม / โกโก้", "นมสด", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/mi0.jpg", "", "168 Prosper café", "ร้อน:40|เย็น:50|ปั่น:60", "TRUE"],
  [329, "นม / โกโก้", "นมสดคาราเมล", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/mi1.jpg", "", "168 Prosper café", "ร้อน:40|เย็น:50|ปั่น:60", "TRUE"],
  [330, "นม / โกโก้", "นมชมพู", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/mi2.jpg", "", "168 Prosper café", "เย็น:50", "TRUE"],
  [331, "นม / โกโก้", "ช็อคโกแลต", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/mi3.jpg", "", "168 Prosper café", "ร้อน:30|เย็น:40|ปั่น:50", "TRUE"],
  [332, "นม / โกโก้", "โกโก้", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/mi4.jpg", "", "168 Prosper café", "ร้อน:30|เย็น:40|ปั่น:50", "TRUE"],
  [333, "นม / โกโก้", "ดาร์กโกโก้", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/mi5.jpg", "", "168 Prosper café", "ร้อน:40|เย็น:50|ปั่น:60", "TRUE"],
  [334, "นม / โกโก้", "โกโก้มิ้นท์", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/mi6.jpg", "", "168 Prosper café", "เย็น:50", "TRUE"],
  [335, "นม / โกโก้", "โกโก้สตรอเบอร์รี่", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/mi7.jpg", "", "168 Prosper café", "เย็น:50", "TRUE"],
  [336, "นม / โกโก้", "โกโก้นูเทลล่า", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/mi8.jpg", "", "168 Prosper café", "เย็น:50", "TRUE"],
  [337, "นม / โกโก้", "โกโก้นมชมพู", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/mi9.jpg", "", "168 Prosper café", "เย็น:50", "TRUE"],
  [338, "โซดา", "ยูสุโซดา", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/so0.jpg", "", "168 Prosper café", "เย็น:30", "TRUE"],
  [339, "โซดา", "องุ่นโซดา", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/so1.jpg", "", "168 Prosper café", "เย็น:30", "TRUE"],
  [340, "โซดา", "ราสเบอร์รี่โซดา", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/so2.jpg", "", "168 Prosper café", "เย็น:30", "TRUE"],
  [341, "โซดา", "เลม่อนโซดา", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/so3.jpg", "", "168 Prosper café", "เย็น:30", "TRUE"],
  [342, "โซดา", "บลูฮาวายโซดา", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/so4.jpg", "", "168 Prosper café", "เย็น:30", "TRUE"],
  [343, "โซดา", "สตรอเบอร์รี่โซดา", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/so5.jpg", "", "168 Prosper café", "เย็น:30", "TRUE"],
  [344, "โซดา", "แดงโซดา", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/so6.jpg", "", "168 Prosper café", "เย็น:30", "TRUE"],
  [345, "โซดา", "แดงมะนาวโซดา", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/so7.jpg", "", "168 Prosper café", "เย็น:30", "TRUE"],
  [346, "โซดา", "บลูเบอร์รี่โซดา", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/so8.jpg", "", "168 Prosper café", "เย็น:30", "TRUE"],
  [347, "โซดา", "น้ำผึ้งมะนาวโซดา", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/so9.jpg", "", "168 Prosper café", "เย็น:30", "TRUE"],
  [348, "โซดา", "ลิ้นจี่โซดา", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/so10.jpg", "", "168 Prosper café", "เย็น:30", "TRUE"],
  [349, "โซดา", "พีชโซดา", "", "", "", "หวานปกติ|หวานน้อย|ไม่หวาน", "img/so11.jpg", "", "168 Prosper café", "เย็น:30", "TRUE"],
  [350, "น้ำดื่ม", "น้ำเปล่า", "", "", 10, "", "", "", "168 Prosper café", "", "TRUE"],
  [351, "น้ำดื่ม", "เป๊ปซี่กระป๋อง", "", "", 15, "", "", "", "168 Prosper café", "", "TRUE"]
];

// ---------------------------------------------------------------
// ตัวช่วยพื้นฐาน
// ---------------------------------------------------------------
function props_() { return PropertiesService.getScriptProperties(); }
function ss_() {
  const id = props_().getProperty('SHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}
function sh_(name) {
  const s = ss_().getSheetByName(name);
  if (!s) fail_('ยังไม่ได้รัน setup() — ไม่พบชีต ' + name);
  return s;
}
function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function round2_(x) { return Math.round(x * 100) / 100; }
function isTrue_(v) { return v === true || String(v).toUpperCase() === 'TRUE'; }
function num_(v) {
  if (v === '' || v == null) return null;
  const n = Number(v);
  return isNaN(n) ? null : n;
}
function fmt_(d, p) { return Utilities.formatDate(d, TZ, p); }
function nowStr_() { return fmt_(new Date(), 'yyyy-MM-dd HH:mm:ss'); }
function today_() { return fmt_(new Date(), 'yyyy-MM-dd'); }

function readTable_(name) {
  const v = sh_(name).getDataRange().getValues();
  if (v.length < 2) return [];
  const h = v[0], out = [];
  for (let i = 1; i < v.length; i++) {
    const r = v[i];
    if (r.every(function (x) { return x === '' || x == null; })) continue;
    const o = { _row: i + 1 };
    h.forEach(function (k, j) { o[k] = (r[j] instanceof Date) ? fmt_(r[j], 'yyyy-MM-dd HH:mm:ss') : r[j]; });
    out.push(o);
  }
  return out;
}
function appendRow_(name, obj) {
  const cols = SCHEMA[name].cols;
  sh_(name).appendRow(cols.map(function (c) { return obj[c] == null ? '' : obj[c]; }));
}
function updateRow_(name, row, obj) {
  const cols = SCHEMA[name].cols, s = sh_(name);
  Object.keys(obj).forEach(function (k) {
    const j = cols.indexOf(k);
    if (j >= 0) s.getRange(row, j + 1).setValue(obj[k]);
  });
}

let _cfg = null;
function cfg_() {
  if (_cfg) return _cfg;
  const o = {};
  readTable_('Config').forEach(function (r) { if (r.key !== '') o[String(r.key).trim()] = r.value; });
  _cfg = o;
  return o;
}
function isProd_() { return String(cfg_().MODE || 'TEST').toUpperCase() === 'PROD'; }
function last4Of_(last4, pp) {
  const v = String(last4 || '').trim();
  if (v) return v;
  const p = String(pp || '').replace(/\D/g, '');
  return p.length >= 4 ? p.slice(-4) : '';
}
function payeeLast4_() { const c = cfg_(); return last4Of_(c.PAYEE_LAST4, c.PROMPTPAY_ID); }

// ---------------------------------------------------------------
// ร้าน + กิจกรรม
// ---------------------------------------------------------------
function hasSheet_(name) { return !!ss_().getSheetByName(name); }
function defaultShop_() { return String(cfg_().SHOP_NAME || '').trim() || 'ร้านหลัก'; }
function splitBar_(v) { return String(v == null ? '' : v).split('|').map(function (x) { return x.trim(); }).filter(Boolean); }

// ข้อมูลรับเงินของร้าน — ร้านที่ไม่ได้ลงในชีต Shops ใช้ค่าในหน้า Config
let _shops = null;
function shopInfo_(name) {
  if (!_shops) {
    _shops = {};
    if (hasSheet_('Shops')) readTable_('Shops').forEach(function (r) {
      const n = String(r['ร้าน'] || '').trim();
      if (n) _shops[n] = { promptpay: String(r.PROMPTPAY_ID || '').trim(), last4: String(r.PAYEE_LAST4 || '').trim(), account: String(r['ชื่อบัญชี'] || '').trim() };
    });
  }
  const c = cfg_(), s = _shops[name];
  if (s) return { name: name, promptpay: s.promptpay, last4: last4Of_(s.last4, s.promptpay), account: s.account };  // ลงชีตไว้แล้ว: ไม่ใช้ค่ากลาง กันเงินเข้าผิดบัญชี
  const pp = String(c.PROMPTPAY_ID || '').trim();
  return { name: name, promptpay: pp, last4: last4Of_(c.PAYEE_LAST4, pp), account: '' };
}

function loadEvents_() {
  if (!hasSheet_('Events')) return [];
  return readTable_('Events').filter(function (r) { return String(r.eventId || '').trim(); }).map(function (r) {
    return { id: String(r.eventId).trim(), name: String(r['ชื่อกิจกรรม'] || ''), place: String(r['สถานที่'] || ''), date: String(r['วันที่'] || ''),
             shops: splitBar_(r['ร้าน']), groupId: String(r.GROUP_ID || '').trim(), open: isTrue_(r['เปิดใช้']) };
  });
}
function pubEvent_(e) { return e ? { id: e.id, name: e.name, place: e.place, date: e.date, shops: e.shops, open: e.open } : null; }

// เลือกกิจกรรมของคำขอ: ไม่มีชีต/แถว Events = แบบเดิม (คืน null) · ไม่ระบุ id แต่เปิดอยู่งานเดียว = ใช้งานนั้น
function eventFor_(id, events) {
  events = events || loadEvents_();
  if (!events.length) return null;
  id = String(id || '').trim();
  if (id) {
    const e = events.filter(function (x) { return x.id === id; })[0];
    if (!e) fail_('ไม่พบกิจกรรม ' + id, 'event');
    return e;
  }
  const open = events.filter(function (x) { return x.open; });
  if (open.length === 1) return open[0];
  fail_(open.length ? 'กรุณาเลือกกิจกรรม' : 'ยังไม่มีกิจกรรมที่เปิดรับออเดอร์', 'event');
}
function groupOf_(eventId, events) {
  const e = events.filter(function (x) { return x.id === String(eventId || ''); })[0];
  return (e && e.groupId) || String(cfg_().GROUP_ID || '');
}
function menuFor_(ev) {
  const all = loadMenu_(), def = defaultShop_();
  if (!ev) return all.filter(function (m) { return m.shop === def; });   // แบบเดิม: เฉพาะร้านหลัก
  if (!ev.shops.length) return all;
  return all.filter(function (m) { return ev.shops.indexOf(m.shop) >= 0; });
}

// ---------------------------------------------------------------
// เปิด/ปิดรับออเดอร์ (ปิดเอง หรือตามตารางเวลา) — เซิร์ฟเวอร์เป็นผู้ตัดสินเสมอ
// ---------------------------------------------------------------
function hm_(v) {
  const m = String(v == null ? '' : v).match(/^\s*(\d{1,2}):(\d{2})/);
  return m ? String(m[1]).padStart(2, '0') + ':' + m[2] : '';
}
function daysOf_(v) {
  return String(v == null ? '' : v).split(',').map(function (x) { return x.trim(); }).filter(function (x) { return /^[1-7]$/.test(x); });
}
function orderingState_() {
  const c = cfg_();
  const mode = ['OPEN', 'CLOSED', 'AUTO'].indexOf(String(c.ORDER_MODE || 'OPEN').toUpperCase()) >= 0 ? String(c.ORDER_MODE || 'OPEN').toUpperCase() : 'OPEN';
  const base = String(c.CLOSED_MESSAGE || 'ขณะนี้ปิดรับออเดอร์');
  if (mode === 'CLOSED') return { open: false, mode: mode, message: base };
  if (mode === 'OPEN') return { open: true, mode: mode };
  const o = hm_(c.ORDER_OPEN_TIME), cl = hm_(c.ORDER_CLOSE_TIME), days = daysOf_(c.ORDER_DAYS);
  const now = new Date(), hm = fmt_(now, 'HH:mm'), dow = fmt_(now, 'u');
  let inTime = true;
  if (o && cl) inTime = (o <= cl) ? (hm >= o && hm < cl) : (hm >= o || hm < cl);   // ข้ามเที่ยงคืนได้
  else if (o) inTime = hm >= o;
  else if (cl) inTime = hm < cl;
  const dayOk = !days.length || days.indexOf(dow) >= 0;
  const open = inTime && dayOk;
  let hint = '';
  if (o || cl) hint = ' (เปิดรับ ' + (o || '00:00') + '–' + (cl || '24:00') + ' น.' + (days.length ? ' เฉพาะวันที่เลือก' : '') + ')';
  else if (days.length) hint = ' (เปิดรับเฉพาะวันที่กำหนด)';
  return open ? { open: true, mode: mode, note: hint.trim() } : { open: false, mode: mode, message: base + hint };
}
function setCfg_(key, val) {
  const r = readTable_('Config').filter(function (x) { return String(x.key).trim() === key; })[0];
  if (r) updateRow_('Config', r._row, { value: val });
  else appendRow_('Config', { key: key, value: val, 'คำอธิบาย': '' });
  _cfg = null;
}

// ---------------------------------------------------------------
// ติดตั้งครั้งแรก — รันฟังก์ชันนี้จากตัวแก้ไข Apps Script
// ---------------------------------------------------------------
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  props_().setProperty('SHEET_ID', ss.getId());

  Object.keys(SCHEMA).forEach(function (name) {
    const def = SCHEMA[name];
    let s = ss.getSheetByName(name);
    if (!s) s = ss.insertSheet(name);
    if (s.getLastRow() === 0) {
      s.getRange(1, 1, 1, def.cols.length).setValues([def.cols]).setFontWeight('bold');
      s.setFrozenRows(1);
    } else {
      // ชีตจากเวอร์ชันก่อน: เติมหัวคอลัมน์ใหม่ที่ยังไม่มี (ต่อท้าย ไม่ย้ายของเดิม)
      const head = s.getRange(1, 1, 1, Math.max(s.getLastColumn(), 1)).getValues()[0].map(String);
      def.cols.forEach(function (c, j) {
        if (head.indexOf(c) < 0 && !head[j]) { s.getRange(1, j + 1).setValue(c).setFontWeight('bold'); head[j] = c; }
      });
    }
    // คอลัมน์ที่ไม่ใช่ตัวเลข = ข้อความล้วน กัน Sheets แปลงเลขอ้างอิง/เบอร์ (0 นำหน้า) เป็นตัวเลข
    const rows = Math.max(s.getMaxRows() - 1, 1);
    def.cols.forEach(function (c, j) {
      if (def.num.indexOf(c) < 0 && name !== 'Menu') s.getRange(2, j + 1, rows, 1).setNumberFormat('@');
    });
  });

  // Config: เติมเฉพาะคีย์ที่ยังไม่มี (ไม่ทับค่าที่ตั้งไว้แล้ว)
  const have = {};
  readTable_('Config').forEach(function (r) { have[String(r.key).trim()] = true; });
  CFG_DEFAULTS.forEach(function (r) { if (!have[r[0]]) appendRow_('Config', { key: r[0], value: r[1], 'คำอธิบาย': r[2] }); });

  // Menu: เติมให้เมื่อว่างเท่านั้น
  if (readTable_('Menu').length === 0) {
    const ms = sh_('Menu');
    ms.getRange(2, 1, MENU_SEED.length, SCHEMA.Menu.cols.length).setValues(MENU_SEED);
  }

  // ลบชีตเปล่าตั้งต้น
  ['Sheet1', 'ชีต1'].forEach(function (n) {
    const d = ss.getSheetByName(n);
    if (d && d.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(d);
  });

  initSecrets();
  Logger.log('setup เสร็จแล้ว — ถัดไป: ตั้ง LINE_CHANNEL_TOKEN และ IAPP_API_KEY ใน Project Settings > Script properties แล้วกรอกหน้า Config');
}

// เติมเมนู 3 ร้านชุดอบรม (ขนมปังปิ้ง / ข้าวจานเดียว / 168 Prosper café) + แถวร้านในชีต Shops + ตัวอย่างกิจกรรม (ปิดไว้)
// รันซ้ำได้: ข้าม id เมนู/ร้าน/กิจกรรมที่มีอยู่แล้ว
function addTrainingShops() {
  setup();
  const have = {};
  readTable_('Menu').forEach(function (r) { have[Number(r['id'])] = true; });
  const rows = TRAINING_MENU_SEED.filter(function (r) { return !have[r[0]]; });
  if (rows.length) sh_('Menu').getRange(sh_('Menu').getLastRow() + 1, 1, rows.length, SCHEMA.Menu.cols.length).setValues(rows);

  const shops = TRAINING_MENU_SEED.map(function (r) { return r[9]; }).filter(function (x, i, a) { return a.indexOf(x) === i; });
  // พร้อมเพย์จำลองสำหรับทดสอบ (ทั้ง 3 ร้าน) — เปลี่ยนเป็นของจริงในชีต Shops ก่อนใช้งานจริง
  const known = readTable_('Shops');
  shops.forEach(function (n) {
    const r = known.filter(function (x) { return String(x['ร้าน']) === n; })[0];
    if (!r) appendRow_('Shops', { 'ร้าน': n, PROMPTPAY_ID: TRAINING_MOCK_PROMPTPAY, 'หมายเหตุ': 'เลขทดสอบ — เปลี่ยนเป็นพร้อมเพย์จริงของร้าน' });
    else if (!String(r.PROMPTPAY_ID || '').trim()) updateRow_('Shops', r._row, { PROMPTPAY_ID: TRAINING_MOCK_PROMPTPAY, 'หมายเหตุ': 'เลขทดสอบ — เปลี่ยนเป็นพร้อมเพย์จริงของร้าน' });
  });

  if (!readTable_('Events').some(function (r) { return String(r.eventId) === 'EV1'; }))
    appendRow_('Events', { eventId: 'EV1', 'ชื่อกิจกรรม': 'อบรมตัวอย่าง', 'สถานที่': 'ใส่สถานที่', 'วันที่': '', 'ร้าน': shops.join('|'),
                           GROUP_ID: '', 'เปิดใช้': '', 'หมายเหตุ': 'ตั้ง เปิดใช้ = TRUE เมื่อพร้อม' });
  _shops = null;
  Logger.log('เพิ่มเมนู ' + rows.length + ' รายการ · ร้าน: ' + shops.join(', ') + ' — กรอก PROMPTPAY_ID ในชีต Shops และแก้ชีต Events');
}

// สร้างรหัสลับสำหรับ webhook และแอดมิน (ถ้ายังไม่มี) — ดู/แก้ค่าได้ที่ Script properties
function initSecrets() {
  const p = props_();
  ['WEBHOOK_SECRET', 'ADMIN_KEY'].forEach(function (k) {
    if (!p.getProperty(k)) {
      const v = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, k === 'ADMIN_KEY' ? 16 : 32);
      p.setProperty(k, v);
    }
  });
}

// รันหลัง Deploy: แสดง URL ที่ต้องใส่ใน LINE Developers (Webhook URL)
function showWebhookUrl() {
  const base = ScriptApp.getService().getUrl();
  Logger.log('Webhook URL: ' + base + '?secret=' + props_().getProperty('WEBHOOK_SECRET'));
  Logger.log('API URL (ใส่ในหน้าสั่งอาหาร/แดชบอร์ด): ' + base);
  Logger.log('รหัสแอดมินแดชบอร์ด (ADMIN_KEY): ดูที่ Script properties');
}

// ---------------------------------------------------------------
// Entry points
// ---------------------------------------------------------------
function doGet(e) {
  const prm = (e && e.parameter) || {}, a = prm.action || '';
  if (a === 'menu') return api_({ action: 'menu', eventId: prm.event || '' });
  return json_({ ok: true, service: 'line-food-order' });
}

function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'bad json' }); }
  if (b && b.events) {                       // webhook ของ LINE
    const secret = props_().getProperty('WEBHOOK_SECRET');
    if (!secret || ((e.parameter || {}).secret) !== secret) return json_({ ok: false });
    try { handleWebhook_(b); } catch (err) { console.error('webhook: ' + (err && err.stack || err)); }
    return json_({ ok: true });
  }
  return api_(b || {});
}

function api_(b) {
  try {
    switch (b.action) {
      case 'menu':         return json_(getMenu_(b));
      case 'submitOrder':  return json_(submitOrder_(b));
      case 'orderStatus':  return json_(orderStatus_(b));
      case 'adminOrders':  return json_(adminOrders_(b));
      case 'adminConfirm': return json_(adminConfirm_(b));
      case 'adminSettings':     return json_(adminSettings_(b));
      case 'adminSaveSettings': return json_(adminSaveSettings_(b));
      case 'adminSetMenu':      return json_(adminSetMenu_(b));
      default: fail_('ไม่รู้จักคำสั่ง');
    }
  } catch (err) {
    if (err instanceof UserError) return json_({ ok: false, error: err.message, code: err.code });
    console.error('api ' + b.action + ': ' + (err && err.stack || err));
    return json_({ ok: false, error: 'ระบบขัดข้อง ลองใหม่อีกครั้ง' });
  }
}

// ---------------------------------------------------------------
// เมนู + ราคา
// ---------------------------------------------------------------
function loadMenu_() {
  return readTable_('Menu').filter(function (r) { return r['id'] !== '' && r['ชื่อเมนู'] !== ''; }).map(function (r) {
    const m = { id: Number(r['id']), cat: String(r['หมวด']), name: String(r['ชื่อเมนู']) };
    const n = num_(r['ราคาธรรมดา']), s = num_(r['ราคาพิเศษ']), one = num_(r['ราคาเดียว']);
    if (n != null) m.normal = n;
    if (s != null) m.special = s;
    if (one != null) m.single = one;
    const ch = String(r['ตัวเลือกเนื้อ'] || '').split('|').map(function (x) { return x.trim(); }).filter(Boolean);
    if (ch.length) m.choices = ch;
    if (r['รูป(ชื่อ/URL)'] !== '' && r['รูป(ชื่อ/URL)'] != null) m.img = String(r['รูป(ชื่อ/URL)']).trim();
    if (isTrue_(r['หยุดขาย'])) m.unavailable = true;
    m.shop = String(r['ร้าน'] || '').trim() || defaultShop_();
    // ตัวเลือกราคา เช่น "ร้อน:30|เย็น:40|ปั่น:50" — ใช้แทนธรรมดา/พิเศษ/ราคาเดียว
    const opts = splitBar_(r['ตัวเลือกราคา']).map(function (x) {
      const k = x.lastIndexOf(':');
      return k > 0 ? { name: x.slice(0, k).trim(), price: num_(x.slice(k + 1)) } : null;
    }).filter(function (o) { return o && o.name && o.price != null; });
    if (opts.length) m.opts = opts;
    if (isTrue_(r['ไม่มีไข่'])) m.noEgg = true;
    return m;
  });
}

function getMenu_(b) {
  const c = cfg_(), events = loadEvents_();
  const base = { ok: true, mode: String(c.MODE || 'TEST').toUpperCase(), shopName: String(c.SHOP_NAME || ''), liffId: String(c.LIFF_ID || '') };
  let ev;
  try { ev = eventFor_(b && b.eventId, events); }
  catch (err) {
    if (!(err instanceof UserError)) throw err;
    // มีหลายกิจกรรมเปิดอยู่ / id ผิด → ให้ผู้สั่งเลือกเอง
    return Object.assign(base, { chooseEvent: true, error: err.message,
      events: events.filter(function (x) { return x.open; }).map(pubEvent_) });
  }
  const menu = menuFor_(ev);
  const names = ev && ev.shops.length ? ev.shops : menu.map(function (m) { return m.shop; }).filter(function (x, i, a) { return a.indexOf(x) === i; });
  const st = orderingState_();
  return Object.assign(base, {
    event: pubEvent_(ev),
    shops: names.map(function (n) { const s = shopInfo_(n); return { name: n, promptpay: s.promptpay, account: s.account }; }),
    promptpay: shopInfo_(defaultShop_()).promptpay,                     // หน้าเว็บรุ่นเก่า
    egg: { fried: Number(c.EGG_FRIED) || 0, omelet: Number(c.EGG_OMELET) || 0 },
    ordering: ev && !ev.open && st.open ? { open: false, mode: st.mode, message: 'กิจกรรมนี้ปิดรับออเดอร์แล้ว' } : st,
    menu: menu
  });
}

// คิดราคาฝั่งเซิร์ฟเวอร์เสมอ — ไม่เชื่อราคาที่หน้าเว็บส่งมา
function priceLine_(byId, c, l) {
  const m = byId[Number(l.id)];
  if (!m) fail_('ไม่พบเมนูที่เลือก ลองโหลดหน้าใหม่');
  if (m.unavailable) fail_('เมนู "' + m.name + '" หมดชั่วคราว');
  const qty = Math.floor(Number(l.qty));
  if (!(qty >= 1 && qty <= 50)) fail_('จำนวนไม่ถูกต้อง');
  let base, size = '';
  if (m.opts) {
    const o = m.opts.filter(function (x) { return x.name === String(l.opt || m.opts[0].name); })[0];
    if (!o) fail_('ตัวเลือกของ "' + m.name + '" ไม่ถูกต้อง');
    base = o.price; size = o.name;
  }
  else if (m.single != null) { base = m.single; }
  else if (l.size === 'special') { base = m.special; size = 'พิเศษ'; }
  else { base = m.normal; size = 'ธรรมดา'; }
  if (base == null) fail_('เมนู "' + m.name + '" ยังไม่มีราคาขนาดนี้');
  let choice = null;
  if (m.choices) {
    choice = String(l.choice || m.choices[0]);
    if (m.choices.indexOf(choice) < 0) fail_('ตัวเลือกของ "' + m.name + '" ไม่ถูกต้อง');
  }
  let unit = base;
  const extras = [];
  if (l.fried && !m.noEgg) { unit += Number(c.EGG_FRIED) || 0; extras.push('ไข่ดาว'); }
  if (l.omelet && !m.noEgg) { unit += Number(c.EGG_OMELET) || 0; extras.push('ไข่เจียว'); }
  return { id: m.id, name: m.name, shop: m.shop, choice: choice, size: size, extras: extras, note: String(l.note || '').slice(0, 80), unit: unit, qty: qty };
}

// ---------------------------------------------------------------
// ผู้ใช้ (LIFF access token → ตรวจกับ LINE)
// ---------------------------------------------------------------
function lineProfile_(token) {
  const cache = CacheService.getScriptCache();
  const ck = 'tk_' + token.slice(-60);
  const hit = cache.get(ck);
  if (hit) return JSON.parse(hit);

  const cid = String(cfg_().LOGIN_CHANNEL_ID || '').trim();
  if (isProd_() && !cid) fail_('ยังไม่ได้ตั้ง LOGIN_CHANNEL_ID ในหน้า Config');
  const v = UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/verify?access_token=' + encodeURIComponent(token), { muteHttpExceptions: true });
  if (v.getResponseCode() !== 200) fail_('การล็อกอิน LINE หมดอายุ — ปิดแล้วเปิดหน้านี้ใหม่', 'login');
  const vj = JSON.parse(v.getContentText());
  if (cid && String(vj.client_id) !== cid) fail_('โทเค็นไม่ตรงกับระบบนี้', 'login');
  const p = UrlFetchApp.fetch('https://api.line.me/v2/profile', { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  if (p.getResponseCode() !== 200) fail_('อ่านโปรไฟล์ LINE ไม่ได้ (ต้องเปิดสิทธิ์ profile ใน LIFF)', 'login');
  const pj = JSON.parse(p.getContentText());
  const u = { userId: String(pj.userId), name: String(pj.displayName || '').slice(0, 40) };
  cache.put(ck, JSON.stringify(u), 300);
  return u;
}

function identify_(b) {
  if (b.token) return lineProfile_(String(b.token));
  if (isProd_()) fail_('ต้องเปิดจากปุ่มในกลุ่มไลน์ (ล็อกอิน LINE) ก่อน', 'login');
  const nm = String(b.name || '').trim().slice(0, 40);
  if (!nm) fail_('กรุณาใส่ชื่อผู้สั่ง');
  return { userId: 'TEST:' + nm, name: nm };       // โหมดทดสอบเท่านั้น
}

// ---------------------------------------------------------------
// ออเดอร์
// ---------------------------------------------------------------
function ordFromRow_(r) {
  let items = [];
  try { items = JSON.parse(r.items || '[]'); } catch (e) { items = []; }
  return {
    row: r._row, orderId: String(r.orderId), date: String(r.date), createdAt: String(r.createdAt),
    userId: String(r.userId), name: String(r.name), items: items,
    total: Number(r.total) || 0, status: String(r.status || 'unpaid'), paidAmount: Number(r.paidAmount) || 0,
    reqId: String(r.reqId || ''), updatedAt: String(r.updatedAt || ''), lastMsg: String(r.lastMsg || ''),
    eventId: String(r.eventId || ''), shop: String(r.shop || '') || defaultShop_(), phone: String(r.phone || '')
  };
}
function pubOrder_(o) {
  const s = shopInfo_(o.shop);
  return { orderId: o.orderId, name: o.name, items: o.items, total: o.total, status: o.status, paidAmount: o.paidAmount, msg: o.lastMsg, createdAt: o.createdAt,
           eventId: o.eventId, shop: o.shop, phone: o.phone, promptpay: s.promptpay, account: s.account };
}
function newOrderId_(orders) {
  const pre = (isProd_() ? 'O' : 'T') + fmt_(new Date(), 'yyMMdd') + '-';
  let mx = 0;
  orders.forEach(function (o) {
    if (o.orderId.indexOf(pre) === 0) { const n = parseInt(o.orderId.slice(pre.length), 10); if (n > mx) mx = n; }
  });
  return pre + String(mx + 1).padStart(3, '0');
}

function submitOrder_(b) {
  const c = cfg_();
  const st = orderingState_();
  if (!st.open) fail_(st.message, 'closed');
  const events = loadEvents_();
  const ev = eventFor_(b.eventId, events);
  if (ev && !ev.open) fail_('กิจกรรมนี้ปิดรับออเดอร์แล้ว', 'closed');
  const user = identify_(b);
  const group = ev ? (ev.groupId || String(c.GROUP_ID || '')) : String(c.GROUP_ID || '');
  if (b.groupId && group && String(b.groupId) !== group) fail_('ออเดอร์นี้ส่งมาจากกลุ่มอื่น');
  const phone = String(b.phone || '').replace(/\D/g, '');
  if (!/^0\d{8,9}$/.test(phone)) fail_('กรุณากรอกเบอร์โทรให้ถูกต้อง');
  const lines = Array.isArray(b.items) ? b.items : [];
  if (!lines.length || lines.length > 30) fail_('ตะกร้าว่างหรือมีรายการมากเกินไป');

  const byId = {};
  menuFor_(ev).forEach(function (m) { byId[m.id] = m; });
  const items = lines.map(function (l) { return priceLine_(byId, c, l); });

  // แยกเป็นออเดอร์ละร้าน — แต่ละร้านรับเงินเข้าพร้อมเพย์ของตัวเอง
  const byShop = {}, shopOrder = [];
  items.forEach(function (l) { if (!byShop[l.shop]) { byShop[l.shop] = []; shopOrder.push(l.shop); } byShop[l.shop].push(l); });
  shopOrder.forEach(function (n) { if (!shopInfo_(n).promptpay) fail_('ร้าน "' + n + '" ยังไม่ได้ตั้งเลขพร้อมเพย์ แจ้งแอดมินก่อนครับ'); });

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const orders = readTable_('Orders').map(ordFromRow_);
    const reqId = String(b.reqId || '').slice(0, 40);
    if (reqId) {                                // กดซ้ำ/ส่งซ้ำ → คืนออเดอร์เดิม
      const dup = orders.filter(function (o) { return (o.reqId === reqId || o.reqId.indexOf(reqId + '#') === 0) && o.userId === user.userId; });
      if (dup.length) return { ok: true, order: pubOrder_(dup[0]), orders: dup.map(pubOrder_), duplicate: true };
    }
    const t = nowStr_(), out = [];
    shopOrder.forEach(function (n, k) {
      const its = byShop[n];
      const o = { orderId: newOrderId_(orders), date: today_(), createdAt: t, userId: user.userId, name: user.name,
                  items: JSON.stringify(its), total: its.reduce(function (sum, l) { return sum + l.unit * l.qty; }, 0),
                  status: 'unpaid', paidAmount: 0, reqId: reqId ? (shopOrder.length > 1 ? reqId + '#' + k : reqId) : '',
                  updatedAt: t, lastMsg: '', eventId: ev ? ev.id : '', shop: n, phone: phone };
      appendRow_('Orders', o);
      const po = ordFromRow_(Object.assign({ _row: 0 }, o));
      orders.push(po); out.push(pubOrder_(po));
    });
    return { ok: true, order: out[0], orders: out };
  } finally { lock.releaseLock(); }
}

function orderStatus_(b) {
  const user = identify_(b);
  const ids = (Array.isArray(b.orderIds) ? b.orderIds : [b.orderId]).map(String).slice(0, 10);
  const mine = readTable_('Orders').map(ordFromRow_).filter(function (x) { return ids.indexOf(x.orderId) >= 0 && x.userId === user.userId; });
  if (!mine.length) fail_('ไม่พบออเดอร์');
  return { ok: true, order: pubOrder_(mine[0]), orders: mine.map(pubOrder_) };
}

// ---------------------------------------------------------------
// แอดมิน (แดชบอร์ด)
// ---------------------------------------------------------------
function requireAdmin_(b) {
  const k = props_().getProperty('ADMIN_KEY');
  if (!k || String(b.key || '') !== k) fail_('รหัสแอดมินไม่ถูกต้อง', 'auth');
}

function adminOrders_(b) {
  requireAdmin_(b);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(b.date || '')) ? String(b.date) : today_();
  const evId = String(b.eventId || '');
  const list = readTable_('Orders').map(ordFromRow_)
    .filter(function (o) { return o.date === date && (!evId || o.eventId === evId); })
    .sort(function (a, z) { return a.createdAt < z.createdAt ? -1 : 1; });
  return { ok: true, date: date, today: today_(), mode: String(cfg_().MODE || 'TEST').toUpperCase(), shopName: String(cfg_().SHOP_NAME || ''),
           ordering: orderingState_(), events: loadEvents_().map(pubEvent_), eventId: evId, orders: list.map(pubOrder_) };
}

function adminConfirm_(b) {
  requireAdmin_(b);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const o = readTable_('Orders').map(ordFromRow_).filter(function (x) { return x.orderId === String(b.orderId); })[0];
    if (!o) fail_('ไม่พบออเดอร์');
    updateRow_('Orders', o.row, { status: 'paid', paidAmount: Math.max(o.paidAmount, o.total), updatedAt: nowStr_(), lastMsg: 'แอดมินยืนยันรับเงิน' });
    // สลิปที่ค้าง "รอตรวจ" ของออเดอร์นี้ ถือว่าใช้แล้ว (กันเอาไปใช้ซ้ำ)
    readTable_('Payments').forEach(function (p) {
      if (String(p.orderId) === o.orderId && p.status === 'pending' && !isTrue_(p.consumed) && p.ref) updateRow_('Payments', p._row, { consumed: 'TRUE' });
    });
    return { ok: true };
  } finally { lock.releaseLock(); }
}

function settingsView_() {
  const c = cfg_();
  return {
    ok: true,
    settings: {
      mode: orderingState_().mode, openTime: hm_(c.ORDER_OPEN_TIME), closeTime: hm_(c.ORDER_CLOSE_TIME),
      days: daysOf_(c.ORDER_DAYS), message: String(c.CLOSED_MESSAGE || 'ขณะนี้ปิดรับออเดอร์')
    },
    ordering: orderingState_(),
    menu: loadMenu_().map(function (m) { return { id: m.id, name: m.name, cat: m.cat, shop: m.shop, unavailable: !!m.unavailable }; })
  };
}
function adminSettings_(b) { requireAdmin_(b); return settingsView_(); }

// บันทึกเฉพาะช่องที่ส่งมา (ปุ่มปิด/เปิดด่วนส่งแค่ mode)
function adminSaveSettings_(b) {
  requireAdmin_(b);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (b.mode !== undefined) {
      const m = String(b.mode).toUpperCase();
      if (['OPEN', 'CLOSED', 'AUTO'].indexOf(m) < 0) fail_('โหมดไม่ถูกต้อง');
      setCfg_('ORDER_MODE', m);
    }
    ['openTime', 'closeTime'].forEach(function (k) {
      if (b[k] === undefined) return;
      const v = String(b[k]).trim();
      if (v && !/^\d{1,2}:\d{2}$/.test(v)) fail_('เวลาต้องเป็นรูปแบบ 08:30');
      const h = v ? hm_(v) : '';
      if (v && (Number(h.slice(0, 2)) > 23 || Number(h.slice(3)) > 59)) fail_('เวลาไม่ถูกต้อง');
      setCfg_(k === 'openTime' ? 'ORDER_OPEN_TIME' : 'ORDER_CLOSE_TIME', h);
    });
    if (b.days !== undefined) {
      const d = Array.isArray(b.days) ? b.days.map(String) : [];
      if (d.some(function (x) { return !/^[1-7]$/.test(x); })) fail_('วันไม่ถูกต้อง');
      setCfg_('ORDER_DAYS', d.filter(function (x, i) { return d.indexOf(x) === i; }).sort().join(','));
    }
    if (b.message !== undefined) setCfg_('CLOSED_MESSAGE', String(b.message).trim().slice(0, 100) || 'ขณะนี้ปิดรับออเดอร์');
  } finally { lock.releaseLock(); }
  return settingsView_();
}

// สลับเมนูหมด/มีขาย
function adminSetMenu_(b) {
  requireAdmin_(b);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const r = readTable_('Menu').filter(function (x) { return Number(x['id']) === Number(b.id); })[0];
    if (!r) fail_('ไม่พบเมนู');
    updateRow_('Menu', r._row, { 'หยุดขาย': b.unavailable ? 'TRUE' : '' });
  } finally { lock.releaseLock(); }
  return settingsView_();
}

// ---------------------------------------------------------------
// LINE webhook
// ---------------------------------------------------------------
function handleWebhook_(body) {
  (body.events || []).forEach(function (ev) {
    try { handleEvent_(ev); } catch (err) { console.error('event: ' + (err && err.stack || err)); }
  });
}

// กลุ่มที่ระบบรับสลิป: GROUP_ID ในหน้า Config + GROUP_ID ของทุกกิจกรรม
function knownGroups_() {
  const g = loadEvents_().map(function (e) { return e.groupId; });
  g.push(String(cfg_().GROUP_ID || ''));
  return g.filter(Boolean);
}

function handleEvent_(ev) {
  const c = cfg_(), src = ev.source || {};
  if (ev.type === 'join') {
    if (src.groupId && knownGroups_().indexOf(src.groupId) < 0)
      reply_(ev.replyToken, 'สวัสดีครับ บอทเข้ากลุ่มแล้ว\nGroupId: ' + src.groupId + '\n(นำไปใส่ช่อง GROUP_ID ของกิจกรรมในชีต Events หรือหน้า Config)');
    return;
  }
  if (ev.type !== 'message' || !ev.message) return;
  const m = ev.message;
  if (m.type === 'text') {
    if (/^\/groupid\b/i.test(String(m.text || '').trim()) && src.groupId) reply_(ev.replyToken, 'GroupId: ' + src.groupId);
    return;
  }
  if (m.type !== 'image') return;
  if (!src.groupId || knownGroups_().indexOf(src.groupId) < 0) return;  // รับเฉพาะกลุ่มที่ตั้งไว้
  handleSlipImage_(ev);
}

function handleSlipImage_(ev) {
  const uid = ev.source.userId, mid = ev.message.id;
  if (!uid) return;                                                     // LINE ไม่ส่ง userId (ผู้ใช้ยังไม่ยินยอม) → แอดมินตรวจเอง
  const cache = CacheService.getScriptCache();
  if (cache.get('m_' + mid)) return;                                    // webhook ซ้ำ
  cache.put('m_' + mid, '1', 21600);

  // ไม่มีออเดอร์ค้างชำระ = ไม่ใช่สลิปของระบบนี้ → เงียบ ไม่เสียค่า OCR (กันรูปอาหาร/รูปอื่นในกลุ่ม)
  const gid = ev.source.groupId;
  const mine = candidates_(readTable_('Orders').map(ordFromRow_), uid, gid);
  if (!mine.length) return;

  let text;
  try { text = ocr_(lineContent_(mid)); }
  catch (err) {
    console.error('OCR: ' + err.message);
    markPending_(uid, mid, 'ระบบอ่านสลิปขัดข้อง', ev.replyToken, gid);
    return;
  }
  processSlip_(uid, text, ev.replyToken, mid, gid);
}

// ออเดอร์ที่ยังรับสลิปได้ของผู้ใช้ (ใหม่สุดก่อน) — "over" รอแอดมินอยู่แล้ว จึงไม่รับเพิ่ม
// groupId: รับเฉพาะออเดอร์ของกิจกรรมที่ผูกกับกลุ่มนี้ (ไม่ระบุ = ทุกกลุ่ม ใช้ตอนทดสอบ)
function candidates_(orders, uid, groupId) {
  const events = groupId ? loadEvents_() : [];
  return orders.filter(function (o) {
    return o.userId === uid && o.status !== 'paid' && o.status !== 'over' && (!groupId || groupOf_(o.eventId, events) === groupId);
  })
    .sort(function (a, z) { return a.createdAt < z.createdAt ? 1 : -1; });
}

// แกนตรวจสลิป: แยกจากการโหลดรูป เพื่อทดสอบได้ (ดู testSlipText)
function processSlip_(uid, text, replyToken, messageId, groupId) {
  const parsed = parseSlipText(text, { payeeLast4: '' });            // ผู้รับตรวจทีหลัง ตามร้านของออเดอร์ที่จับคู่ได้
  if (parsed.amount == null && !parsed.ref) {
    reply_(replyToken, '🔍 อ่านรูปนี้ไม่ได้ ถ้าเป็นสลิปโอนเงิน ลองส่งรูปที่ชัดขึ้นอีกครั้ง หรือรอแอดมินตรวจให้');
    return { status: 'unreadable' };
  }
  const maxAge = Number(cfg_().MAX_SLIP_AGE_HOURS) || 36;
  let result;
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const pays = readTable_('Payments');
    if (messageId && pays.some(function (p) { return String(p.messageId) === String(messageId); })) return { status: 'dupmsg' };
    const usedRefs = pays.filter(function (p) { return isTrue_(p.consumed) && p.ref; }).map(function (p) { return String(p.ref); });
    const open = candidates_(readTable_('Orders').map(ordFromRow_), uid, groupId);
    if (!open.length) return { status: 'noorder' };

    // มีหลายออเดอร์ (หลายร้าน/หลายวัน) → ให้คะแนน: ผู้รับตรงร้าน +4, วันที่โอนตรงวันที่สั่ง +2, ยอดตรงยอดค้าง +1
    // (ร้านที่ใช้พร้อมเพย์เดียวกันแต่ขายคนละวัน จะแยกกันด้วยวันที่บนสลิป)
    const payeeHit = function (o) { const l4 = shopInfo_(o.shop).last4; return !!l4 && text.indexOf(l4) >= 0; };
    const slipDay = parsed.datetime ? fmt_(parsed.datetime, 'yyyy-MM-dd') : today_();
    let ord = open[0], best = -1;
    open.forEach(function (o) {
      const sc = (payeeHit(o) ? 4 : 0) + (o.date === slipDay ? 2 : 0) + (parsed.amount != null && round2_(o.total - o.paidAmount) === parsed.amount ? 1 : 0);
      if (sc > best) { best = sc; ord = o; }
    });
    parsed.payeeOk = payeeHit(ord);
    const remaining = round2_(ord.total - ord.paidAmount);
    const j = judgeSlip(parsed, remaining, usedRefs, new Date(), { maxAgeHours: maxAge });

    const t = nowStr_();
    const upd = { status: j.status, updatedAt: t };
    let msg = j.msg, consumed = false;
    if (j.status === 'paid') { upd.paidAmount = round2_(ord.paidAmount + parsed.amount); msg = 'จ่ายครบ ' + ord.total + ' บาท'; consumed = true; }
    else if (j.status === 'short' || j.status === 'over') { upd.paidAmount = round2_(ord.paidAmount + parsed.amount); consumed = true; }
    upd.lastMsg = msg;
    updateRow_('Orders', ord.row, upd);
    appendRow_('Payments', {
      time: t, messageId: messageId || '', userId: uid, orderId: ord.orderId,
      amount: parsed.amount == null ? '' : parsed.amount, ref: parsed.ref || '',
      slipTime: parsed.datetime ? fmt_(parsed.datetime, 'yyyy-MM-dd HH:mm:ss') : '',
      payeeOk: parsed.payeeOk ? 'TRUE' : 'FALSE', status: j.status, msg: msg, consumed: consumed ? 'TRUE' : 'FALSE'
    });
    result = { status: j.status, orderId: ord.orderId, name: ord.name, shop: ord.shop, msg: msg };
  } finally { lock.releaseLock(); }

  const ICON = { paid: '✅', short: '⚠️', over: '⚠️', pending: '🔍', dup: '❌' };
  let line = (ICON[result.status] || '') + ' ' + result.name + ' — ' + result.msg + ' (ออเดอร์ ' + result.orderId + (result.shop ? ' · ' + result.shop : '') + ')';
  if (result.status === 'short') line += '\nโอนส่วนที่ขาดแล้วส่งสลิปอีกใบได้เลย';
  reply_(replyToken, line);
  return result;
}

// OCR ใช้ไม่ได้ → ตั้งออเดอร์ใหม่สุดเป็น "รอตรวจ" ให้แอดมินดูรูปในกลุ่มเอง
function markPending_(uid, messageId, why, replyToken, groupId) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let ord;
  try {
    ord = candidates_(readTable_('Orders').map(ordFromRow_), uid, groupId)[0];
    if (!ord) return;
    const t = nowStr_();
    updateRow_('Orders', ord.row, { status: 'pending', updatedAt: t, lastMsg: why + ' รอแอดมินตรวจ' });
    appendRow_('Payments', { time: t, messageId: messageId, userId: uid, orderId: ord.orderId, amount: '', ref: '', slipTime: '',
                             payeeOk: 'FALSE', status: 'pending', msg: why, consumed: 'FALSE' });
  } finally { lock.releaseLock(); }
  reply_(replyToken, '🔍 ' + ord.name + ' — ' + why + ' รอแอดมินตรวจ (ออเดอร์ ' + ord.orderId + ')');
}

function lineContent_(messageId) {
  const t = props_().getProperty('LINE_CHANNEL_TOKEN');
  if (!t) throw new Error('ยังไม่ได้ตั้ง LINE_CHANNEL_TOKEN');
  const r = UrlFetchApp.fetch('https://api-data.line.me/v2/bot/message/' + messageId + '/content',
    { headers: { Authorization: 'Bearer ' + t }, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('โหลดรูปจาก LINE ไม่ได้ (' + r.getResponseCode() + ')');
  return r.getBlob().setName('slip.jpg');
}

// iApp OCR → คืนข้อความ (ช่อง markdown)
function ocr_(blob) {
  const key = props_().getProperty('IAPP_API_KEY');
  if (!key) throw new Error('ยังไม่ได้ตั้ง IAPP_API_KEY');
  const r = UrlFetchApp.fetch('https://api.iapp.co.th/v3/store/ocr/document/markdown?apikey=' + encodeURIComponent(key),
    { method: 'post', payload: { file: blob }, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('iApp OCR ตอบ ' + r.getResponseCode());
  const raw = r.getContentText();
  let j;
  try { j = JSON.parse(raw); } catch (e) { return raw; }
  return String(j.markdown != null ? j.markdown : raw);
}

function reply_(replyToken, text) {
  if (!replyToken) return;
  const t = props_().getProperty('LINE_CHANNEL_TOKEN');
  if (!t) { console.error('ไม่มี LINE_CHANNEL_TOKEN'); return; }
  try {
    UrlFetchApp.fetch('https://api.line.me/v2/bot/message/reply', {
      method: 'post', contentType: 'application/json', headers: { Authorization: 'Bearer ' + t },
      payload: JSON.stringify({ replyToken: replyToken, messages: [{ type: 'text', text: String(text).slice(0, 4900) }] }),
      muteHttpExceptions: true
    });
  } catch (err) { console.error('reply: ' + err.message); }
}

// ---------------------------------------------------------------
// ทดสอบจากตัวแก้ไข Apps Script โดยไม่ต้องมี LINE: ใส่ userId + ข้อความที่ OCR ได้ แล้วกด Run
// ---------------------------------------------------------------
function testSlipText() {
  const uid = 'TEST:สมชาย';                                   // ให้ตรงกับ userId ในชีต Orders
  const text = 'โอนเงินสำเร็จ\n15 พ.ย. 69 12:05\nจำนวน: 60.00 บาท\nค่าธรรมเนียม: 0.00 บาท\nรหัสอ้างอิง: 015319120512ABC12345\nxxx-xxx-6358';
  Logger.log(JSON.stringify(processSlip_(uid, text, null, 'test-' + Date.now())));
}

// ===== โค้ดอ่านสลิป (slipParser.js) วางตามต้นฉบับ ไม่แก้ =====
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
