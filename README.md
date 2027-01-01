# Bitkub Quant Analytics V2 (Production Ready — Netlify + Supabase Auth)

อัปเกรดครบชุดพร้อมขึ้นเว็บจริง:
- **THB-Only 100%**: ตัดคู่ตลาด `USDT` ออกทั้งหมด และคัดเฉพาะเหรียญที่ดึงแท่งเทียนสำเร็จจริง
- **Smart Screener**: ผสมเหรียญสภาพคล่องสูง + เหรียญที่กำลังวิ่งแรงใน 24 ชม. พร้อมคะแนน **⚡ เทรดสั้น (Scalp Score)**
- **แบ่งไม้ 1–5 ไม้ + สูตรพีระมิด (20/30/50)** และเป้าขาย 3 ระดับ (**TP1 / TP2 / TP3**) หักค่าธรรมเนียม Bitkub 0.25%/ขา (+VAT 7%)
- **UI คลีน รองรับมือถือ/คอม**: สลับธีมสว่าง/มืด, ไทย/อังกฤษ (TH/EN), โหมดมือใหม่ (🎓)
- **สมุดเทรด (Trade Log) + ระบบล็อกอินยืนยันอีเมลจริง** ด้วย Supabase Auth (จำเฉพาะเบราว์เซอร์ที่ใช้ เปิดเครื่องอื่นต้องล็อกอินใหม่)

---

## ส่วนที่ 1: วิธีอัปเดตขึ้นเว็บ Netlify เดิม (ใช้เวลา 1 นาที)
1. แตกไฟล์ `bitkub-quant-analytics-v2-netlify.zip`
2. เปิด Repository `bitkub-quant-analytics` บน GitHub → กด **Add file** → **Upload files**
3. ลากไฟล์และโฟลเดอร์ข้างในโฟลเดอร์ `bitkub-quant-analytics` ทั้งหมดวางทับของเดิม → กด **Commit changes**
4. Netlify จะตรวจจับและ Deploy เวอร์ชัน V2 ให้อัตโนมัติภายใน 30 วินาที

---

## ส่วนที่ 2: วิธีเปิดระบบ "ยืนยันอีเมลจริง + ซิงก์สมุดเทรดส่วนตัว" (ฟรี 100% ผ่าน Supabase)
*(ถ้ายังไม่ทำขั้นตอนนี้ เว็บยังดึงราคาสดและเก็บ Trade Log ในเบราว์เซอร์เครื่องนี้ได้ทันที)*

1. สมัครฟรีที่ [supabase.com](https://supabase.com) → กด **New project** → ตั้งชื่อ เช่น `bitkub-quant` → เลือก Region **Singapore** → กดสร้าง
2. ไปที่เมนูซ้าย **SQL Editor** → กด **New query** → คัดลอกโค้ดทั้งหมดในไฟล์ `supabase_setup.sql` มาวางแล้วกด **Run** (เพื่อสร้างตารางเก็บ Trade Log และล็อกสิทธิ์ให้แต่ละบัญชีเห็นเฉพาะของตัวเอง)
3. ไปที่ **Authentication** → **URL Configuration** → ใส่ลิงก์เว็บ `.netlify.app` ของคุณลงในช่อง **Site URL** (เพื่อให้ลิงก์ยืนยันอีเมลเด้งกลับมาที่เว็บของคุณ)
4. ไปที่ **Project Settings** → **API** แล้วคัดลอก 2 ค่านี้:
   - `Project URL`
   - `anon public` key
5. กลับไปที่หน้าเว็บ Netlify ของคุณ → **Site configuration** → **Environment variables** → กด **Add a variable** เพิ่ม 2 ตัวแปร:
   - `SUPABASE_URL` = *(วาง Project URL)*
   - `SUPABASE_ANON_KEY` = *(วาง anon public key)*
6. ไปที่แท็บ **Deploys** ใน Netlify → กด **Trigger deploy** → **Deploy site** เป็นอันเสร็จสมบูรณ์!
