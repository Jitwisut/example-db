# Castle Above Clouds — Phase 1 (Play & Share Online MVP)

เว็บสร้างเกาะและปราสาทลอยฟ้า 3D แบบ Real-time PBR เหนือทะเลเมฆ โดยทุกเกาะ อาคาร ของตกแต่ง ตะเกียง ชาวเมือง และเส้นทาง ทำงานอยู่บนฐานข้อมูล **SQLite จริงในเบราว์เซอร์ (`sql.js` WebAssembly Worker)** พร้อมระบบล็อกอิน เซฟขึ้นคลาวด์ และแชร์ลิงก์ให้เพื่อนบินมาเยี่ยมชมและปล่อยโคมลอยอวยพรได้

## ฟีเจอร์หลักใน Phase 1

- **Click-to-Build Free Placement:** คลิกวางอาคารปราสาท 11 แบบ (Great Keep, Spire Tower, Observatory หอดูดาวหมุนได้, Sky Windmill กังหันลม, Gatehouse, Castle Wall, Grand Hall, Town House, Cottage, Barn, Stall) และของตกแต่งแฟนซี 16 ชนิด (น้ำตกขอบเกาะ, ต้นซากุระ, ต้นไม้เรืองแสง, คริสตัลลอยฟ้า, สวนดอกไม้ & บ่อน้ำ, ต้นสน, น้ำพุเวทมนตร์, ซุ้มประตูโค้ง, สะพานโค้ง, เสาธง, กระถางคบเพลิง, รูปปั้นผู้พิทักษ์, เรือเหาะบินวน, บอลลูน, ฝูงนก, ฝูงหิ่งห้อย) พร้อม Ghost Preview หมุนทิศ (`R`) และย้าย/แก้ไขได้
- **6 Dynamic Weather Presets:** คืนแสงจันทร์, รุ่งสางสีทอง, ยามสนธยา, พายุฝนฟ้าแลบ, แสงเหนือ (Aurora GLSL Shader), และหิมะโปรยเหนือเมฆ
- **Secret Architect Rune Mode (`⌘K` / ปุ่ม `Rune SQL`):** คัมภีร์ SQL ลับสำหรับสายเทพ สั่งเปลี่ยนสีทั้งเกาะในคำสั่งเดียว ดูความสัมพันธ์ตารางแบบ 3D (**JOIN Isle**), Table Guide, Live SQL Ticker และส่งออกเป็น `.sql` หรือ `.db`
- **Save, Share & Guest Lanterns:** รองรับ **Supabase (Auth + Postgres + RLS)** พร้อม **Local Mode Fallback** (ทำงานทันทีโดยไม่ต้องตั้งค่า env) แชร์ลิงก์ `/visit/:slug` หรือ `/@username` ให้เพื่อนบินชมเกาะและปล่อยโคมลอยอวยพรได้โดยไม่ต้องล็อกอิน
- **Viral Tools:** ถ่ายโปสการ์ด 9:16 / 16:9 PNG, อัดคลิป Auto-Reel 8 วิ (WebM), และเล่น **SQL Creation Time-Lapse Replay** ย้อนหลังตั้งแต่คำสั่งแรก

---

## วิธีรันในเครื่อง (Development)

```bash
cd castle-above-clouds
npm install
npm run dev
```

เปิดเบราว์เซอร์ที่ `http://localhost:5180` (ทำงานใน **Local Mode** ทันที — มี 1-Click Quick Sign-In และเกาะตัวอย่างให้ลองเยี่ยมชมในหน้า Explore)

### คำสั่งอื่น ๆ

```bash
npm run typecheck   # ตรวจชนิดข้อมูล TypeScript
npm test            # รันชุดทดสอบอัตโนมัติ (Vitest)
npm run build       # สร้างไฟล์ production ใน dist/
```

หากต้องการเสิร์ฟไฟล์หลัง build ด้วยสคริปต์ Python เดิมจากโฟลเดอร์บน:

```bash
python3 dev.py
```

---

## การเชื่อมต่อ Supabase สำหรับเปิดเว็บออนไลน์จริง

1. สร้างโปรเจกต์ฟรีที่ [Supabase](https://supabase.com)
2. นำไฟล์ [supabase/migrations/001_phase1_init.sql](supabase/migrations/001_phase1_init.sql) ไปรันใน SQL Editor ของ Supabase (สร้างตาราง `profiles`, `worlds`, `guest_lanterns` + Row Level Security + RPC)
3. คัดลอก `.env.example` เป็น `.env` แล้วใส่ค่าของโปรเจกต์:

```bash
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_ANON_KEY
```

4. รีสตาร์ต `npm run dev` หรือ deploy โฟลเดอร์ `dist/` ขึ้น Vercel / Netlify / Cloudflare Pages

---

## เวอร์ชันคลาสสิกเดิม (Legacy Demo + SQL Injection Lab)

ไฟล์เดโม SQL ต้นฉบับและห้องทดลอง SQL Injection Lab ในหอคอย Moon Tower ถูกสำรองไว้ครบถ้วนที่ `/legacy/classic.html` (เปิดได้จากปุ่ม **Classic Lab** ในโหมด `Rune SQL`)
