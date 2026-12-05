# Castle Above Clouds — Phase 1 + Phase 2 + Phase 3 (Live Social Magic)

เว็บสร้างและแข่งสร้างเกาะปราสาทลอยฟ้า 3D แบบ Real-time PBR เหนือทะเลเมฆ โดยทุกเกาะ อาคาร ของตกแต่ง ตะเกียง ชาวเมือง เส้นทาง และ Living Triggers ทำงานอยู่บนฐานข้อมูล **SQLite จริงในเบราว์เซอร์ (`sql.js` WebAssembly Worker)** พร้อมทะเลเมฆรวม 3D, สะพานและกิลด์ลอยฟ้า, โหมดแข่งสด Sky Blitz, AI-to-SQL Magic Wand, และระบบเสียงบรรยากาศ Web Audio

## ฟีเจอร์ครบทั้ง 3 Phase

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

### Phase 3 — Live Social Magic
- **AI-to-SQL Magic Wand (Hybrid 2-Tier):** เสกอาคาร ของตกแต่ง สีหลังคา และสภาพอากาศด้วยภาษาไทยหรืออังกฤษพร้อม SQL Preview และ Undo ได้ ทำงานได้ทันทีโดยไม่ต้องใช้ API Key ผ่าน **Local Smart Thai/EN Spell Engine** และรองรับการต่อ **Gemini API ผ่าน Supabase Edge Function** (`supabase/functions/magic-wand`)
- **10-Minute Sky Blitz (`/blitz` & `/blitz/:roomCode`):** สนามแข่งสร้างปราสาทสดเรียลไทม์ (เลือก `3 นาที Quick` หรือ `10 นาที Standard`) สร้างเกาะตัวเองที่ตรงกลางพร้อมชมเกาะคู่แข่งงอกเงยรอบตัว รองรับ **Supabase Realtime**, **Cross-Tab `BroadcastChannel`** (เปิด 2 แท็บแข่งกันได้ทันทีใน Local Mode), และ **AI Bots 3 สไตล์** พร้อมช่วง **Cinematic Island Tour & Live Voting**
- **Living Triggers (Visual Rule Builder + SQL Mode):** ระบบกฎเวทมนตร์ประจำเกาะในตาราง `world_triggers` ตอบสนองเหตุการณ์อัตโนมัติ (`on_visit`, `on_lantern_click`, `on_weather_change`, `on_guest_lantern`, `on_timer_15s`) พร้อม Cooldown และ Safe DML Allowlist
- **Sky Bridges & Sky Guilds (`/sky`):** เชื่อมสะพานลอยฟ้า 3D (`timber`, `lantern_chain`, `sky_ferry` พร้อมเรือเหาะรับส่งบินไป-กลับ) และก่อตั้ง/เข้าร่วม **Sky Guild (สูงสุด 5 เกาะ)** พร้อมวงแหวนสีประจำกิลด์บนทะเลเมฆรวม
- **Procedural Web Audio Soundscape & SFX:** ระบบเสียงสังเคราะห์ล้วนผ่าน Web Audio API (เสียงลมภูเขา, ฝนและฟ้าร้องในโหมด Storm, Harmonic Pad ในโหมด Aurora/Eclipse, และเสียงกระดิ่ง/เวทมนตร์/ติ๊กจับเวลา) พร้อมปุ่มปิด-เปิดเสียงบน TopBar

### Phase 4 — Top-Up Economy, Island Value & Creator Marketplace
- **Dual-Currency Wallet & Stripe Thailand Top-Up (`/shop`):** ระบบ 2 สกุลเงิน (**Stardust** ฟรีจากการเล่น + **Astral Gems** จากการเติมเงิน) รองรับ **PromptPay QR + Card (THB)** แพ็กเกจ `39 / 99 / 199 / 499 บาท` พร้อมโบนัสเติมครั้งแรก, สมุดบัญชีตรวจสอบย้อนหลัง (`wallet_ledger`), แพ็ก AI Credits / Cloud World Slots, และโค้ดโปรโมชัน (`SKYLAUNCH`)
- **Island Value & Prestige (`/season`, `/embed/:slug`):** **Island Biomes 4 แบบ** (Sakura, Crystal, Volcanic, Cloud Palace), **Mythic 3D Props** (Starlight Orrery, Sky Phoenix, Astral Whale), **Paid Wish Lanterns** (Golden / Fireworks / Dragon ที่ส่ง Stardust ให้เจ้าของเกาะ), **Legacy World Trophies** ถาวร, **Sky Season Pass**, **3D Gift Card Mode**, **3D Link-in-Bio (`world_pins`)**, และ **Embeddable 3D Island (`/embed/:slug`)**
- **Creator Blueprint Marketplace (`/market`) & Server-Authoritative Sky Blitz:** ลงขายและซื้อแบบแปลนเกาะ 3D แบบแบ่งรายได้ **70% Creator / 30% Platform** (พร้อม attribution `@creator`), ระบบ **Content Reports Moderation**, **PDPA Self-Delete**, และระบบแมตช์/โหวต Sky Blitz ฝั่งเซิร์ฟเวอร์

---

## วิธีรันในเครื่อง (Development)

```bash
cd castle-above-clouds
npm install
npm run dev
```

เปิดเบราว์เซอร์ที่ `http://localhost:5180` (ทำงานใน **Local Mode** ทันที — มีเกาะตัวอย่าง 16 เกาะบน Shared Sky พร้อมสะพานลอยฟ้า 3 เส้นและ 2 กิลด์, โจทย์แข่งประจำสัปดาห์, โหมด Sky Blitz แบบ AI Bots หรือเปิด 2 แท็บเล่นแข่งกันผ่านรหัสห้องเดียวกันได้ทันที!)

### คำสั่งตรวจสอบและ Build

```bash
npm run typecheck      # ตรวจชนิดข้อมูล TypeScript
npm test               # รันชุดทดสอบอัตโนมัติ (Vitest — 12 ไฟล์ 42 เทสต์)
npm run build          # Production build (บังคับต้องตั้ง VITE_SUPABASE_URL + ANON_KEY เพื่อป้องกัน CAC-023)
npm run build:offline  # สร้าง Offline Demo build โดยตั้งใจ (VITE_ALLOW_OFFLINE_BUILD=true)
```

---

## การเชื่อมต่อ Supabase + Stripe สำหรับเปิดเว็บออนไลน์จริง

1. สร้างโปรเจกต์ที่ [Supabase](https://supabase.com)
2. รันไฟล์ SQL Migration ตามลำดับใน SQL Editor ของ Supabase (มีไฟล์ Rollback ครบใน `supabase/rollback/`):
   - [supabase/migrations/001_phase1_init.sql](supabase/migrations/001_phase1_init.sql)
   - [supabase/migrations/002_phase2_competition.sql](supabase/migrations/002_phase2_competition.sql)
   - [supabase/migrations/003_phase3_social.sql](supabase/migrations/003_phase3_social.sql)
   - [supabase/migrations/004_security_hardening.sql](supabase/migrations/004_security_hardening.sql)
   - [supabase/migrations/005_security_hardening_part2.sql](supabase/migrations/005_security_hardening_part2.sql)
   - [supabase/migrations/006_production_scale_and_trust.sql](supabase/migrations/006_production_scale_and_trust.sql)
   - [supabase/migrations/007_wallet_and_topup.sql](supabase/migrations/007_wallet_and_topup.sql)
   - [supabase/migrations/008_island_value_and_season_pass.sql](supabase/migrations/008_island_value_and_season_pass.sql)
   - [supabase/migrations/009_creator_marketplace_and_blitz.sql](supabase/migrations/009_creator_marketplace_and_blitz.sql)
   - [supabase/migrations/010_castle_repairs.sql](supabase/migrations/010_castle_repairs.sql)
3. คัดลอก `.env.example` เป็น `.env` แล้วใส่ค่า `VITE_SUPABASE_URL` และ `VITE_SUPABASE_ANON_KEY`
4. ตั้งค่า Secrets และ Deploy Edge Functions:
   ```bash
   supabase secrets set ALLOWED_ORIGINS="https://your-production-domain.example"
   supabase secrets set PUBLIC_APP_URL="https://your-production-domain.example"
   supabase secrets set STRIPE_SECRET_KEY="sk_live_..."
   supabase secrets set STRIPE_WEBHOOK_SECRET="whsec_..."
   supabase secrets set GEMINI_API_KEY="your-gemini-api-key" # optional สำหรับ Tier 2 AI Magic Wand
   supabase functions deploy magic-wand
   supabase functions deploy topup-checkout
   supabase functions deploy topup-webhook --no-verify-jwt
   supabase functions deploy world-og --no-verify-jwt
   ```
   และผูก Stripe Webhook endpoint ชี้ไปที่ `https://<project-ref>.supabase.co/functions/v1/topup-webhook` สำหรับอีเวนต์ `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded` และ `charge.dispute.closed`
5. ตั้งค่า admin ให้บัญชีของคุณใน Supabase SQL: `UPDATE public.profiles SET is_admin = true WHERE username = 'your_username';`
6. สำหรับพรีวิวลิงก์เกาะ ให้ deploy โปรเจกต์จากไดเรกทอรี `castle-above-clouds` เพื่อรวมฟังก์ชัน `/api/share` ของโฮสต์ ตั้ง `VITE_SUPABASE_URL` ใน runtime ของฟังก์ชันและ `PUBLIC_APP_URL` ใน Supabase ให้ตรงกับโดเมนเว็บไซต์
7. Deploy โฟลเดอร์ `dist/` ขึ้น Vercel / Netlify / Cloudflare Pages (พร้อม GitHub Actions CI ใน `.github/workflows/ci.yml`)

---

## เวอร์ชันคลาสสิกเดิม (Legacy Demo + SQL Injection Lab)

หลัง clone ให้รัน `python3 dev.py` จากราก repository เพื่อเปิดเดโม Classic ได้ทันทีเมื่อยังไม่มี build ระบบเก็บ SQLite ในเบราว์เซอร์ กด **SAVE .DB** เพื่อดาวน์โหลด `castle.db`

ไฟล์เดโม SQL ต้นฉบับและห้องทดลอง SQL Injection Lab ถูกสำรองไว้ครบที่ `/legacy/classic.html`
