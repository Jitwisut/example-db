# Castle Above Clouds — Phase 1 + Phase 2 (Shared Sky & Build-Off Arena)

เว็บสร้างและแข่งสร้างเกาะปราสาทลอยฟ้า 3D แบบ Real-time PBR เหนือทะเลเมฆ โดยทุกเกาะ อาคาร ของตกแต่ง ตะเกียง ชาวเมือง และเส้นทาง ทำงานอยู่บนฐานข้อมูล **SQLite จริงในเบราว์เซอร์ (`sql.js` WebAssembly Worker)** พร้อมทะเลเมฆรวม 3D, สนามแข่งประจำสัปดาห์, โหวตดวล 1v1, และร้านปลดล็อกของแต่ง Legendary ด้วย Stardust

## ฟีเจอร์ครบทั้ง Phase 1 และ Phase 2

### Phase 1 — Play & Share MVP
- **Click-to-Build Free Placement:** อาคารปราสาท 11 แบบ + ของตกแต่งแฟนซี 16 ชนิด พร้อม Ghost Preview หมุนทิศ (`R`) และย้าย/แก้ไขได้
- **6 สภาพอากาศหลัก:** คืนแสงจันทร์, รุ่งสางสีทอง, ยามสนธยา, พายุฝนฟ้าแลบ, แสงเหนือ (Aurora GLSL), หิมะโปรยเหนือเมฆ
- **Secret Architect Rune Mode (`⌘K`):** คัมภีร์ SQL ลับ สั่งเปลี่ยนสี/เสกทั้งเกาะในคำสั่งเดียว + 3D **JOIN Isle** + Table Guide + Export `.sql` / `.db`
- **Visitor Mode & Guest Lanterns:** ลิงก์ `/visit/:slug` และ `/@username` ให้เพื่อนบินชมเกาะและปล่อยโคมลอยอวยพรได้โดยไม่ต้องล็อกอิน
- **Viral Studio:** ถ่ายโปสการ์ด 9:16 / 16:9 PNG, อัด Auto-Reel 8 วิ (WebM), และเล่น **SQL Creation Time-Lapse Replay**

### Phase 2 — Shared Sky & Build-Off Competition
- **Shared Sky Archipelago (`/sky`) + Crown Horizon ใน `/build`:** ทะเลเมฆรวม 3D แบบ 3-Tier LOD แสดงเกาะผู้เล่นพร้อมกัน 20–30 เกาะ โดย **ความสูงเกาะ = อันดับ Elo จริง** (Top 10 ลอยเป็นวงแหวน Crown Sky ใกล้ดวงจันทร์พร้อมมงกุฎทอง) และในหน้า `/build` ก็มองเห็นเกาะแชมป์ Top 3 ลอยลิบ ๆ บนขอบฟ้าชั้นบน
- **Weekly Theme Build-Off (`/arena`):** โจทย์แข่งประจำสัปดาห์พร้อม **Budget Caps เท่ากันทุกคน**, ตารางอันดับสด และ Hall of Fame
- **Blind 1v1 Cloud Duel (`/duel`):** สนามโหวตแบบปิดชื่อเจ้าของสลับกล้องบิน `A ⇄ B` / `เทียบคู่` คำนวณ **Elo Rating (`K = 32`)**, ดันความสูงเกาะบน Shared Sky ทันที และแจก **+15 Stardust** ต่อโหวต (สูงสุด 150/วัน)
- **Stardust Treasury & Legendary 3D Cosmetics (`/shop`):** ปลดล็อก **มังกรลอยฟ้า (`sky_dragon`)**, **ประภาคารลำแสงขึ้นฟ้า (`sky_beacon`)**, **วงแหวนรูนรอบเกาะ (`rune_ring`)**, **เสาหินรูนลอยฟ้า (`floating_obelisk`)**, **สภาพอากาศสุริยุปราคา (`eclipse`)**, และ **หลังคาคริสตัล / ออโรร่า**
- **Admin Panel (`/admin`):** สร้างโจทย์แข่งใหม่จาก Season Theme Presets, เปลี่ยนสถานะรอบ, ปิดรอบ Finalize แจกมงกุฎ Top 3 + Stardust และดูแลเกาะสาธารณะ

---

## วิธีรันในเครื่อง (Development)

```bash
cd castle-above-clouds
npm install
npm run dev
```

เปิดเบราว์เซอร์ที่ `http://localhost:5180` (ทำงานใน **Local Mode** ทันที — มีเกาะตัวอย่าง 16 เกาะบน Shared Sky, โจทย์แข่งประจำสัปดาห์พร้อม 12 ผลงานให้โหวต 1v1, 1-Click Quick Sign-In รับ 120 ✨ Stardust และสิทธิ์ Dev Admin ทดสอบได้ครบทุกหน้า)

### คำสั่งตรวจสอบและ Build

```bash
npm run typecheck   # ตรวจชนิดข้อมูล TypeScript
npm test            # รันชุดทดสอบอัตโนมัติ (Vitest — 7 ไฟล์ 17 เทสต์)
npm run build       # สร้างไฟล์ production ใน dist/
```

---

## การเชื่อมต่อ Supabase สำหรับเปิดเว็บออนไลน์จริง

1. สร้างโปรเจกต์ฟรีที่ [Supabase](https://supabase.com)
2. รันไฟล์ SQL Migration ตามลำดับใน SQL Editor ของ Supabase:
   - [supabase/migrations/001_phase1_init.sql](supabase/migrations/001_phase1_init.sql)
   - [supabase/migrations/002_phase2_competition.sql](supabase/migrations/002_phase2_competition.sql)
3. คัดลอก `.env.example` เป็น `.env` แล้วใส่ค่า `VITE_SUPABASE_URL` และ `VITE_SUPABASE_ANON_KEY`
4. ตั้งค่า admin ให้บัญชีของคุณใน Supabase SQL: `UPDATE public.profiles SET is_admin = true WHERE username = 'your_username';`
5. Deploy โฟลเดอร์ `dist/` ขึ้น Vercel / Netlify / Cloudflare Pages

---

## เวอร์ชันคลาสสิกเดิม (Legacy Demo + SQL Injection Lab)

ไฟล์เดโม SQL ต้นฉบับและห้องทดลอง SQL Injection Lab ถูกสำรองไว้ครบที่ `/legacy/classic.html`
