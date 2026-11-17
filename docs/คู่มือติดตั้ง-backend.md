# คู่มือติดตั้ง backend ระบบสั่งอาหารในกลุ่มไลน์ (อัปเดต 17 พ.ย. 2569)

ไฟล์: `apps-script/Code.gs`, `apps-script/appsscript.json`, `order.html`, `web/dashboard.html`
ทดสอบในเครื่องแล้ว: backend 59 ข้อ + หน้าเว็บต่อ backend 30 ข้อ (ใช้ตัวจำลอง Apps Script/LIFF — **ยังไม่ได้ลองกับ LINE/Google ของจริง** ดู "สิ่งที่ต้องตรวจตอนลองจริง" ท้ายเอกสาร)

## ส่วน A — Google Sheet + Apps Script (ไม่ต้องมี LINE ก็ทำได้)
1. สร้าง Google Sheet ใหม่ (ชุดทดสอบ) → เมนู **Extensions > Apps Script**
2. วาง `Code.gs` ทับของเดิมทั้งหมด · ที่ Project Settings ติ๊ก "Show appsscript.json manifest file" แล้ววางเนื้อหา `appsscript.json` (ตั้งเขตเวลาไทย)
3. เลือกฟังก์ชัน **`setup`** → Run → อนุญาตสิทธิ์ (ถ้าขึ้น "Google hasn't verified this app" → Advanced → Go to … (unsafe) — เป็นสคริปต์ของคุณเอง)
   ผล: ได้ชีต Config / Menu (19 รายการ) / Orders / Payments และสร้างรหัส WEBHOOK_SECRET กับ ADMIN_KEY ให้
4. **Project Settings > Script properties** เพิ่ม 2 ค่า (ห้ามวางในแชท/ชีต):
   - `LINE_CHANNEL_TOKEN` = Channel access token ของ OA ใหม่
   - `IAPP_API_KEY` = API key ของ iApp
   (ดู/แก้ `ADMIN_KEY` — รหัสเข้าแดชบอร์ด — ที่นี่ด้วย)
5. หน้า **Config** กรอก: `PROMPTPAY_ID` (เบอร์/เลขบัตรของร้าน), `SHOP_NAME` · ที่เหลือกรอกเมื่อมี OA (`GROUP_ID`, `LIFF_ID`, `LOGIN_CHANNEL_ID`)
6. **Deploy > New deployment > Web app** → Execute as: **Me** · Who has access: **Anyone** → Deploy → คัดลอก URL (ลงท้าย `/exec`)
7. รัน **`showWebhookUrl`** → ดูผลใน Execution log (ได้ Webhook URL ที่มี `?secret=…` สำหรับ LINE)
8. ทุกครั้งที่แก้ `Code.gs`: Deploy > Manage deployments > ✏️ > Version: New version (URL เดิมไม่เปลี่ยน)

## ส่วน B — หน้าเว็บ
1. เปิด `order.html` และ `dashboard.html` แก้บรรทัดเดียวในแต่ละไฟล์: `const API='PASTE_WEB_APP_URL_HERE'` → ใส่ URL จากข้อ A6
2. อัปขึ้นโฮสต์ที่เป็น **HTTPS** (เช่น GitHub Pages) — ลิงก์ของ `dashboard.html` อย่าส่งในกลุ่ม
3. **ทดสอบโดยยังไม่มี LINE:** ตั้ง `MODE=TEST` เปิด `order.html` ในเบราว์เซอร์ → สั่ง → ดูแถวใน Orders → เปิด `dashboard.html` ใส่ ADMIN_KEY → กด "ยืนยันรับเงิน"
   ทดสอบตรวจสลิป: แก้ `uid`/`text` ใน `testSlipText()` (uid ในโหมดนี้คือ `TEST:ชื่อที่กรอก`) แล้ว Run → ดูผลใน Payments

## ส่วน C — ต่อ LINE (ต้องมี OA ใหม่ก่อน)
1. LINE Developers: **Login channel อยู่ Provider เดียวกับ OA** (ถ้าคนละ Provider userId จะไม่ตรง บอทจับคู่สลิปกับออเดอร์ไม่ได้)
2. สร้าง LIFF ในส่วน Login channel: Endpoint URL = ลิงก์ `order.html` · Scope: `profile` และ `chat_message.write` → ได้ LIFF ID → ใส่ Config `LIFF_ID` และ `LOGIN_CHANNEL_ID` (Channel ID ของ Login channel)
3. Messaging API: Webhook URL = ผลจากข้อ A7 · เปิด Use webhook · ปิด Auto-reply · เปิด Allow bot to join group chats
4. เชิญบอทเข้ากลุ่มทดสอบ → พิมพ์ **`/groupid`** บอทตอบ ID → ใส่ Config `GROUP_ID`
5. ปุ่มเปิดหน้าสั่งอาหารในกลุ่ม = Flex Message ลิงก์ `https://liff.line.me/<LIFF ID>` (ขั้นตอนถัดไปของผม)

## เปิด/ปิดรับออเดอร์ + เมนูผู้ดูแล (เพิ่ม 17 พ.ย.)
เข้าแดชบอร์ด → การ์ดบนสุด "🟢 เปิดรับออเดอร์ / 🔴 ปิดรับออเดอร์":
- **ปิดเอง:** ปุ่ม "ปิดรับออเดอร์ตอนนี้" / "เปิดรับออเดอร์ตอนนี้" (กดครั้งเดียวมีผลทันที)
- **ตั้งเวลา:** เปิด "⚙️ เมนูผู้ดูแล" → เลือก "ตามเวลา" → ใส่เวลาเปิด–ปิด (เช่น 08:00–10:30, ข้ามเที่ยงคืนได้) และเลือกวัน (ไม่เลือก = ทุกวัน) + ข้อความตอนปิด → บันทึก
- **เปิดตลอด:** โหมด "เปิดรับตลอด" (ค่าเริ่มต้น)
- **เมนูหมด:** รายการเมนูในเมนูผู้ดูแล กด "ตั้งเป็นหมด" / "คืนเป็นมีขาย" (ตรงกับคอลัมน์ "หยุดขาย" ในชีต Menu)
- เวลาใช้เขตเวลาไทย ตัดสินที่เซิร์ฟเวอร์ — ปิดแล้วสั่งไม่ได้แม้หน้าเว็บเปิดค้างไว้ · **การปิดไม่กระทบสลิป/ยืนยันเงินของออเดอร์ที่สั่งไปแล้ว**
- โหมดนี้เก็บในหน้า Config (`ORDER_MODE`, `ORDER_OPEN_TIME`, `ORDER_CLOSE_TIME`, `ORDER_DAYS` 1=จันทร์…7=อาทิตย์, `CLOSED_MESSAGE`) แก้ในชีตตรงๆ ได้เหมือนกัน
- **ถ้าอัปเดต Code.gs จากเวอร์ชันก่อนหน้า:** วางทับ → รัน `setup` อีกครั้ง (เติมคีย์ใหม่ใน Config ไม่ทับค่าเดิม) → Deploy > Manage deployments > New version

## ย้ายไปกลุ่มจริง
เปลี่ยน `GROUP_ID` เป็นกลุ่มจริง · `MODE=PROD` · ล้างแถวทดสอบใน Orders/Payments (เก็บแถวหัวตาราง) · ใส่ `PROMPTPAY_ID` จริง

## พฤติกรรมของระบบ (สรุป)
- ราคาคิดฝั่งเซิร์ฟเวอร์จากชีต Menu + Config เสมอ แก้ราคาในชีตมีผลทันที เมนูตั้ง "หยุดขาย" = TRUE ปิดการสั่ง
- ผู้สั่งกดซ้ำ/เน็ตสะดุดไม่เกิดออเดอร์ซ้ำ
- สลิป: ตรวจเฉพาะรูปในกลุ่ม GROUP_ID จากคนที่มีออเดอร์ค้างชำระเท่านั้น (รูปอื่นเงียบ ไม่เสียค่า OCR)
- ผู้สั่งมีหลายออเดอร์ค้าง → จับคู่ใบที่ยอดค้างตรงกับสลิป · โอนขาดแล้วโอนเพิ่ม ยอดรวมกันเป็น "จ่ายครบ"
- ยอดเกิน / ผู้รับไม่ตรง / อ่านไม่ครบ / สลิปเก่าเกิน 36 ชม. / iApp ล่ม → "รอตรวจ" ให้แอดมินกดยืนยันที่แดชบอร์ด · สลิปซ้ำ → "สลิปซ้ำ"
- ใช้ reply message เท่านั้น ไม่เรียก push จึงไม่กินโควตา 300 ข้อความ/เดือน

## สิ่งที่ต้องตรวจตอนลองจริง (ผมทดสอบไม่ได้จากที่นี่)
1. **Webhook ไป Apps Script:** Apps Script ตอบ POST ด้วย redirect (302) — ปุ่ม Verify ของ LINE อาจขึ้น error แต่ event มักยังเข้า ถ้าลองส่งรูปในกลุ่มแล้ว Executions ไม่ขึ้น → แจ้งผม จะเสนอตัวคั่น (Cloudflare Worker)
2. **รูปแบบคำตอบ iApp:** โค้ดอ่านช่อง `markdown` ตามที่ทดสอบไว้ ถ้าไม่มีช่องนี้จะใช้ข้อความดิบทั้งก้อน
3. **userId ในอีเวนต์กลุ่ม:** ถ้า LINE ไม่ส่ง userId ของคนส่ง บอทข้ามรูปนั้น (ไม่เปลี่ยนสถานะ) แอดมินต้องกดยืนยันเอง
4. **โพสต์สรุปลงกลุ่มจาก LIFF (`sendMessages`)** ใช้ได้เมื่อเปิดจากแชทและเปิดสิทธิ์ `chat_message.write` ถ้าไม่ได้ ระบบยังบันทึกออเดอร์ตามปกติ
5. **ความปลอดภัย:** กลุ่มที่ส่งออเดอร์ (`groupId`) เป็นค่าที่หน้าเว็บส่งมาเอง ใช้กันพลาดได้ แต่ไม่ใช่การยืนยันสมาชิกกลุ่ม — เหมาะกับกลุ่มผู้อบรมที่ไว้ใจกัน · เลขพร้อมเพย์เปิดเผยผ่าน API เมนูเสมอ (อยู่ใน QR อยู่แล้ว)
