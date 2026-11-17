# คู่มือตั้งค่า LINE สำหรับระบบสั่งอาหารในกลุ่มไลน์ (ทีละคลิก)

เขียนจากการตั้งค่าจริงเมื่อ 17–18 พ.ย. 2569 ชื่อเมนูอาจเปลี่ยนตามเวอร์ชันของ LINE — ถ้าไม่ตรง ให้ดูคำภาษาอังกฤษในวงเล็บ

> **กฎเหล็ก:** `Channel secret` และ `Channel access token` ห้ามวางในแชท ห้ามแคปหน้าจอที่เห็นค่าเต็ม ห้าม commit ลง Git — เก็บในไฟล์ส่วนตัว แล้วใส่ใน **Script Properties** ของ Apps Script เท่านั้น
> ถ้าเผลอเปิดเผยแล้ว ให้ **Reissue** ทันที (ฟรี) — token เดิมจะใช้ไม่ได้

## ภาพรวมว่าต้องมีอะไรบ้าง

| ชิ้นส่วน | ใช้ทำอะไร | อยู่ที่ไหน |
|---|---|---|
| LINE OA + Messaging API channel | บอทที่เข้ากลุ่ม รับรูปสลิป (webhook) และตอบกลับ | OA Manager / Developers Console |
| LINE Login channel + LIFF | หน้าสั่งอาหารที่เปิดจากปุ่มในกลุ่ม และให้ได้ userId ของคนสั่ง | Developers Console (Provider เดียวกับ OA) |
| กลุ่มทดสอบ | ทดสอบก่อนใช้กลุ่มจริง | แอป LINE |

หลักที่ต้องจำ: **OA (Messaging API) กับ LINE Login channel ต้องอยู่ Provider เดียวกัน** ไม่งั้น `userId` ที่บอทเห็นในกลุ่มจะไม่ตรงกับ `userId` ตอนสั่งผ่าน LIFF → จับคู่สลิปกับออเดอร์ไม่ได้ และเปลี่ยน Provider ภายหลังไม่ได้

---

## ส่วน 1: เข้าบัญชีและเลือก OA

1. เปิด https://manager.line.biz → **ล็อกอินด้วยบัญชี LINE** (สแกน QR ด้วยมือถือ) แล้วใช้ Business ID เดิม
   - ❌ ถ้ากด "สมัครด้วยอีเมล" แล้วเจอ *Phone number verification — An error occurred. Please try again later.* → อย่าสมัครใหม่ ให้ล็อกอินด้วยบัญชี LINE เดิมแทน (ดูหัวข้อแก้ปัญหา)
2. เลือก OA ที่จะใช้ (ใช้ OA ที่ว่างอยู่ได้ ไม่จำเป็นต้องสร้างใหม่) หรือกด **สร้างบัญชี** ถ้าต้องการอันใหม่

## ส่วน 2: เปิด Messaging API

1. ใน OA กด **ตั้งค่า** (Settings) มุมขวาบน → เมนูซ้าย **Messaging API**
2. ดู **Status**
   - **Enabled** แล้ว → ไปส่วน 3 ได้เลย และจด Provider ที่ใช้ (ดูได้ที่ Developers Console)
   - ยังไม่เปิด → กด **เปิดใช้ Messaging API** (Enable Messaging API) → เลือก Provider (สร้างใหม่ได้ ตั้งชื่ออะไรก็ได้) → ยืนยัน

## ส่วน 3: ตั้งค่าการตอบกลับ (OA Manager)

OA Manager → **ตั้งค่า** → **การตอบกลับ** (Response settings → *Toggle responses*)

| รายการ | ตั้งเป็น |
|---|---|
| Chat (แชท) | ปิด |
| Greeting message (ข้อความต้อนรับ) | ปิด |
| Auto-response messages (ตอบกลับอัตโนมัติ) | ปิด |
| Webhooks | **สวิตช์จางกดไม่ได้ จนกว่าจะใส่ Webhook URL** — ข้ามไปก่อน (ดูส่วน 7) |

## ส่วน 4: ให้บอทเข้ากลุ่มได้

1. Developers Console → Provider → channel ของ OA → แท็บ **Messaging API** → หัวข้อ *LINE Official Account features* → **Allow bot to join group chats**
2. ถ้าเป็น **Disabled** → กด **Edit** (เปิดหน้า OA Manager)
3. ในหน้า *Toggle features* เลือก **Allow account to join groups and multi-person chats** (ไม่ใช่ *Prevent…*) แล้วกดบันทึกถ้ามีปุ่ม
   - ช่อง *Allow media and files in chat* ปล่อยเป็น **Allow** ได้ (เกี่ยวกับแชทเดี่ยว ไม่เกี่ยวกับสลิปในกลุ่ม)
4. กลับ Console รีเฟรช (F5) → ต้องเป็น **Enabled** ก่อนค่อยเชิญบอทเข้ากลุ่ม

## ส่วน 5: เก็บ Channel secret และ Channel access token

Console → channel ของ OA
- แท็บ **Basic settings** → **Channel ID**, **Channel secret** (กดไอคอนตาเพื่อแสดง) → copy เก็บเอง
  - ระบบนี้ **ไม่ได้ใช้ Channel secret** (Apps Script อ่านลายเซ็น `X-Line-Signature` ไม่ได้ จึงใช้รหัสลับใน URL ของ webhook แทน) แต่เก็บไว้เผื่อย้าย backend ไปที่อื่น
- แท็บ **Messaging API** → ล่างสุด **Channel access token (long-lived)** → **Issue** → copy → ใส่ Script Properties ชื่อ `LINE_CHANNEL_TOKEN`
  - ถ้าเผลอแคปให้เห็นค่า → กด **Reissue** (ตอนถามให้เลือกหมดอายุทันที)

## ส่วน 6: สร้าง LINE Login channel + LIFF

ทำใน **Provider เดียวกับ OA** (ส่วนที่ต้องระวังที่สุด)

### 6.1 สร้าง channel
1. Developers Console → คลิกชื่อ Provider (ในแถบนำทาง *TOP > <Provider> > <channel>*)
2. แท็บ **Channels** → **Create a new channel** → **LINE Login**
3. กรอก
   - Region: **Thailand**
   - Channel name: เช่น `UBU Food Order`
   - Channel description: อะไรก็ได้
   - App types: ติ๊ก **Web app**
   - ติ๊กยอมรับข้อตกลง → **Create**

### 6.2 เพิ่ม LIFF
1. เข้า channel ที่สร้าง → แท็บ **LIFF** → **Add**
2. กรอก
   - LIFF app name: `สั่งอาหาร`
   - Size: **Tall**
   - Endpoint URL: ต้องเป็น **https** — ตอนแรกใส่ `https://example.com` ก่อน แล้วแก้เป็นลิงก์หน้าสั่งอาหารจริง (ที่โฮสต์บน GitHub Pages ฯลฯ) ทีหลัง
   - Scopes: ติ๊ก **profile** และ **chat_message.write** (ถ้าไม่เห็นให้กด *View all*)
   - Add friend option (Bot link feature): เลือก **Off** (เป็นช่องบังคับ ถ้าไม่เลือกจะขึ้น *Don't leave this empty*) — ระบบนี้ไม่ต้องให้ผู้สั่งเพิ่ม OA เป็นเพื่อน
   - Scan QR: ปิด
3. กด **Add** → ได้ **LIFF ID** (หน้าตา `1234567890-AbcdEfgh`) และ **LIFF URL** `https://liff.line.me/<LIFF ID>` → จดไว้ (ไม่ใช่ความลับ)

### 6.3 Publish (อย่าลืม)
1. หน้าบนสุดของ Login channel → สถานะ **Developing** → เปลี่ยนเป็น **Published**
   - ถ้าไม่ทำ คนที่ไม่ใช่ผู้ดูแล/ผู้ทดสอบจะเปิดหน้าสั่งอาหารไม่ได้
2. แท็บ **Basic settings** → จด **Channel ID** ของ Login channel

### 6.4 ใส่ค่าลงระบบ (Sheet หน้า Config)
- `LIFF_ID` = LIFF ID ข้างบน
- `LOGIN_CHANNEL_ID` = Channel ID ของ Login channel

### 6.5 แก้ Endpoint URL เมื่อโฮสต์หน้าเว็บแล้ว
Console → Login channel → LIFF → แก้ Endpoint URL เป็นลิงก์หน้าสั่งอาหารจริง (https, ห้ามมี `#fragment`)

> หมายเหตุ `chat_message.write`: `liff.sendMessages()` (โพสต์สรุปออเดอร์ลงกลุ่ม) ใช้ได้เมื่อเปิดหน้าผ่าน **LIFF URL** (`https://liff.line.me/<LIFF ID>`) จากแชท ถ้าไปหน้าผ่าน Endpoint URL ตรงๆ สิทธิ์นี้อาจใช้ไม่ได้ — ปุ่มใน Flex Message ต้องชี้ไป LIFF URL เสมอ

## ส่วน 7: Webhook (ทำหลัง deploy Apps Script)

1. ทำส่วน A ของ [คู่มือติดตั้ง-backend.md](คู่มือติดตั้ง-backend.md) จนได้ Web app URL แล้วรัน `showWebhookUrl` → ได้ URL ที่มี `?secret=…`
2. Console → channel ของ OA → แท็บ **Messaging API** → ช่อง **Webhook URL** → วาง → **Update** → เปิด **Use webhook**
   - (หรือวางที่ OA Manager → Messaging API ก็ได้ — พอมี URL แล้วสวิตช์ Webhooks ในหน้าการตอบกลับจะกดได้)
3. ปุ่ม **Verify** อาจขึ้น error เพราะ Apps Script ตอบ POST ด้วย redirect (302) ไม่ใช่ปัญหาเสมอไป — ทดสอบจริงโดยพิมพ์ในกลุ่มแล้วดู Executions ใน Apps Script

## ส่วน 8: กลุ่มทดสอบและเชิญบอท (แอป LINE มือถือ)

1. เพิ่ม OA เป็นเพื่อน: Console → แท็บ Messaging API → สแกน **QR code** ด้วยมือถือ
2. แท็บ **แชท** → ไอคอนสร้างกลุ่ม → **กลุ่ม** → เลือกเพื่อนร่วมงาน 1–2 คน (หรือบัญชี LINE ที่สอง) → ตั้งชื่อ เช่น `ทดสอบสั่งอาหาร` → สร้าง
3. เข้ากลุ่ม → เมนู (☰) → **เชิญ** → ติ๊ก OA
   - ถ้าไม่เจอ OA ในรายชื่อให้เลือก → ส่วน 4 ยังไม่ Enabled
4. หลัง webhook ใช้ได้ พิมพ์ **`/groupid`** ในกลุ่ม → บอทตอบ Group ID → ใส่ Config `GROUP_ID`

## ส่วน 9: ย้ายไปกลุ่มจริง

เชิญบอทเข้ากลุ่มจริง → พิมพ์ `/groupid` → เปลี่ยน `GROUP_ID` ใน Config → `MODE=PROD` → ล้างแถวทดสอบ (เก็บหัวตาราง) → ใส่ `PROMPTPAY_ID` จริง

---

## ตารางค่าของระบบ (กรอกเอง — ห้ามใส่ secret/token ในไฟล์นี้)

| ค่า | เก็บที่ไหน | ค่า |
|---|---|---|
| Provider | Console | |
| Channel ID (Messaging API) | Console / Config | |
| Channel ID (LINE Login) | Config `LOGIN_CHANNEL_ID` | |
| LIFF ID | Config `LIFF_ID` | |
| GROUP_ID (กลุ่มทดสอบ) | Config `GROUP_ID` | |
| Channel secret | ไฟล์ส่วนตัว | *(ไม่ใช้ในระบบ)* |
| Channel access token | Script Properties `LINE_CHANNEL_TOKEN` | *(ห้ามเขียนที่นี่)* |

## แก้ปัญหาที่เจอ

| อาการ | สาเหตุ / วิธีแก้ |
|---|---|
| Business ID ขึ้น *Phone number verification — An error occurred. Please try again later.* | สมัครด้วยอีเมลแล้วยืนยันเบอร์ไม่ผ่าน → หยุดกดซ้ำ 15–30 นาที, ลอง Incognito/ปิด VPN, **ล็อกอินด้วยบัญชี LINE เดิม (สแกน QR) แทนการสมัครใหม่**, หรือสร้าง OA ผ่านแอป LINE Official Account บนมือถือ, ถ้าเกิน 24 ชม. ติดต่อ LINE ผ่านลิงก์ Help |
| สวิตช์ **Webhooks** ในหน้าการตอบกลับเป็นสีจาง กดไม่ได้ | ปกติ — ต้องใส่ Webhook URL ที่หน้า Messaging API ก่อน |
| *Add friend option* ขึ้น *Don't leave this empty* | เลือก **Off** |
| *Allow bot to join group chats* ยังเป็น Disabled หลังกด Edit | ในหน้า OA Manager ต้องเลือก *Allow account to join groups…* และบันทึก แล้วรีเฟรช Console |
| เชิญบอทเข้ากลุ่มไม่ได้ / ไม่เจอบอทในรายชื่อ | ยังไม่ได้เพิ่ม OA เป็นเพื่อน หรือยังไม่ Enabled ส่วน 4 |
| ผู้ใช้อื่นเปิด LIFF ไม่ได้ | Login channel ยังเป็น **Developing** → เปลี่ยนเป็น **Published** |
| บอทจับคู่สลิปกับออเดอร์ไม่ได้ | Login channel กับ OA อยู่คนละ Provider (userId ไม่ตรง) — แก้ไม่ได้ ต้องสร้าง Login channel ใหม่ใน Provider ของ OA |
| `sendMessages` โพสต์ลงกลุ่มไม่ได้ | ไม่ได้ติ๊ก `chat_message.write`, หรือเปิดหน้าผ่าน Endpoint URL ตรงๆ แทน LIFF URL, หรือไม่ได้เปิดจากแชท |
| เผลอแคป/วาง token ให้คนอื่นเห็น | Console → Messaging API → **Reissue** token แล้วอัปเดต Script Properties |

## ข้อมูลอ้างอิง

- Messaging API: https://developers.line.biz/en/docs/messaging-api/getting-started/
- เพิ่ม LIFF app ใน channel: https://developers.line.biz/en/docs/liff/registering-liff-apps/
- โควตา OA แพ็กเกจฟรี ~300 ข้อความ/เดือน (push นับโควตา, reply ไม่นับ) — ตรวจกับ LINE ก่อนตัดสินใจ
