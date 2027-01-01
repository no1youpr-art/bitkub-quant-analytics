# Bitkub Quant Analytics (Production Ready for Netlify)

เว็บแอปพลิเคชันคัดกรองเหรียญคริปโต วิเคราะห์ Multi-Timeframe (`15m`, `30m`, `1H`, `1D`) และคำนวณขนาดไม้พร้อมหักค่าธรรมเนียม Bitkub (0.25%/ขา + VAT 7%) โดยดึงข้อมูลราคาและแท่งเทียนจริงจาก **Bitkub Public API** ผ่าน **Netlify Serverless Functions** (แก้ปัญหา CORS 100% และไม่ต้องใช้ API Key)

## โครงสร้างโปรเจกต์
```
bitkub-quant-analytics/
├── netlify.toml                  # ตั้งค่า Routing (/api/* -> Netlify Functions)
├── package.json
├── netlify/
│   └── functions/
│       ├── _ta.js                # ฟังก์ชันคำนวณ EMA, RSI, ATR, 5-Zone และดึง Bitkub API
│       ├── screener.js           # คัดกรองเหรียญวอลุ่มสูงทั้งกระดาน + คำนวณ 7D/24H
│       └── analyze.js            # ดึงแท่งเทียน 15m, 30m, 1H, 1D ของเหรียญที่เลือก
└── public/
    └── index.html                # หน้าเว็บหลัก (Scatter Plot 5 โซน, กราฟ 4 TF, คำนวณวางไม้)
```

## วิธีเอาขึ้นเว็บจริงบน Netlify (เลือกได้ 2 วิธี)

### วิธีที่ 1: ผ่าน GitHub + Netlify (แนะนำ — อัปเดตง่าย ฟรี 100%)
1. แตกไฟล์ ZIP นี้ แล้วสร้าง Repository ใหม่บน GitHub (เช่น `bitkub-quant-analytics`)
2. อัปโหลดไฟล์ทั้งหมดในโฟลเดอร์ `bitkub-quant-analytics` ขึ้น GitHub
3. เข้าเว็บ [app.netlify.com](https://app.netlify.com) กด **Add new site** → **Import an existing project** → เลือก **GitHub**
4. เลือก Repository ที่เพิ่งสร้าง แล้วกด **Deploy site** (ไม่ต้องตั้งค่า Build command เพิ่ม เพราะ `netlify.toml` ตั้งค่าให้ครบแล้ว)
5. รอประมาณ 30 วินาที จะได้ลิงก์ `.netlify.app` ใช้งานจริงทันที

### วิธีที่ 2: อัปขึ้นตรงจากเครื่องด้วย Netlify CLI (ไม่ต้องใช้ GitHub)
1. ติดตั้ง Node.js (เวอร์ชัน 18 ขึ้นไป)
2. เปิด Terminal ในโฟลเดอร์ `bitkub-quant-analytics`
3. รันคำสั่ง:
   ```bash
   npx netlify-cli login
   npx netlify-cli deploy --prod
   ```
4. ทดสอบรันบนเครื่องก่อนอัปจริงได้ด้วยคำสั่ง:
   ```bash
   npx netlify-cli dev
   ```

> **หมายเหตุสำคัญ:** ห้ามใช้วิธีลากโฟลเดอร์วาง (Netlify Drop) เพราะ Netlify Drop รองรับเฉพาะไฟล์ HTML ธรรมดา จะไม่รันโฟลเดอร์ `netlify/functions` ทำให้ดึงข้อมูล Bitkub ไม่ได้ครับ
