# ระบบสั่งอาหารในกลุ่มไลน์

ระบบสั่งอาหารสำหรับร้านตามสั่งร้านเดียว ผู้สั่งคือกลุ่มผู้เข้าอบรมในกลุ่ม LINE
เลือกเมนูจากรูป → QR พร้อมเพย์ตามยอด → ส่งสลิปในกลุ่ม → บอทอ่านสลิปด้วย OCR แล้วเทียบยอด → แดชบอร์ดสรุปคนค้าง/จ่ายแล้ว

## โครงสร้าง
```
apps-script/   Code.gs (backend: API + LINE webhook), appsscript.json
web/           order-app.js, dashboard.html, promptpay.js, slipParser.js
data/          menu.csv (เมนูตั้งต้น)
docs/          คู่มือติดตั้ง-backend.md, สถานะงาน.md
```

## สถาปัตยกรรม
- **Backend:** Google Apps Script + Google Sheets (Config / Menu / Orders / Payments) — Web app ตัวเดียวรับทั้ง webhook ของ LINE และ API ของหน้าเว็บ
- **หน้าสั่งอาหาร:** HTML + LIFF (เปิดจากปุ่ม Flex Message ในกลุ่ม) โฮสต์บน HTTPS เช่น GitHub Pages
- **ตรวจสลิป:** iApp OCR + เทียบยอด/ผู้รับ/เวลา/รหัสอ้างอิงกันสลิปซ้ำ ; อ่านไม่ครบ = "รอตรวจ" ให้แอดมินกดยืนยัน
- ราคาคิดฝั่งเซิร์ฟเวอร์เสมอ

## เริ่มใช้งาน
ดู [docs/คู่มือติดตั้ง-backend.md](docs/คู่มือติดตั้ง-backend.md) และสถานะล่าสุดใน [docs/สถานะงาน.md](docs/สถานะงาน.md)

## ข้อควรระวัง
- **ห้าม commit ความลับ** (`LINE_CHANNEL_TOKEN`, `IAPP_API_KEY`, `ADMIN_KEY`, `WEBHOOK_SECRET`) — เก็บใน Script Properties ของ Apps Script เท่านั้น
- ค่า `API` ใน `dashboard.html` / `order.html` เป็น URL ของ Web app ใส่ตอนติดตั้ง
- `web/order.html` คือไฟล์ประกอบ (เปลือก HTML + ไลบรารี QR + `promptpay.js` + `order-app.js`) ยังไม่มีรูปเมนูฝังในไฟล์ — ใส่ลิงก์รูปในคอลัมน์รูปของชีต Menu ; ถ้าแก้ `order-app.js` หรือ `promptpay.js` ต้องประกอบ `order.html` ใหม่
- ระบบยังไม่เคยทดสอบกับ LINE/Google/iApp ของจริง
