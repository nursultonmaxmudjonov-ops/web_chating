# WEB CHAT — Firebase'siz, haqiqiy backend

HTML + CSS + JavaScript frontend, Node.js + Express + Socket.IO backend, SQLite ma'lumotlar bazasi.

## 1. Kerak bo‘ladi
- Node.js 18 yoki yangiroq
- VS Code yoki terminal
- Brauzer (Chrome tavsiya etiladi)

## 2. Ishga tushirish (Windows)
1. ZIPni oching.
2. Papkani VS Code'da oching.
3. Terminalda:
   ```bash
   npm install
   ```
4. `.env.example` faylidan nusxa olib `.env` deb nomlang. `JWT_SECRET` qiymatini uzun, tasodifiy maxfiy kalitga almashtiring.
5. Serverni ishga tushiring:
   ```bash
   npm start
   ```
6. Brauzerda `http://localhost:3000` ni oching.

Bitta kompyuterda server ishga tushiriladi. Boshqa qurilmalardan ulanish uchun kompyuteringizning lokal IP manzilidan foydalaning (masalan `http://192.168.x.x:3000`) va firewall ruxsatini sozlang. Internet orqali ommaga chiqarish uchun HTTPS domen va hosting kerak.

## 3. GIF qidiruvini yoqish
Tenor API key oling, `.env` faylida `TENOR_API_KEY=...` deb yozing va serverni qayta ishga tushiring. API kalitsiz ham to‘g‘ridan-to‘g‘ri GIF havolasini xabar sifatida yuborish mumkin.

## Funksiyalar
- Username/parol bilan ro‘yxatdan o‘tish va kirish (parol bcrypt bilan xeshlanadi)
- SQLite doimiy ma'lumotlar bazasi
- Real-time shaxsiy chat va guruhlar
- Foydalanuvchi qidiruvi
- Online/offline holati, typing indikatori, o‘qilganlik belgisi
- Rasm, GIF, audio, video va PDF/fayl yuborish
- Emoji va stikerlar
- Ovozli xabar yozish (brauzer mikrofon ruxsati kerak)
- Profil nomi va bio tahriri
- WebRTC audio/video qo‘ng‘iroq signaling (kamera/mikrofon, HTTPS yoki localhost va STUN; TURN server sozlanmasa ayrim tarmoqlarda ulanmasligi mumkin)
- Responsive mobil/desktop dizayn

## Muhim xavfsizlik eslatmalari
Bu to‘liq self-hosted starter loyiha, ammo ommaviy production xizmat sifatida chiqarishdan oldin mustaqil xavfsizlik auditi qiling. `.env` maxfiylarini hech qachon GitHub'ga yubormang. Reverse proxy orqali HTTPS yoqing, kuchli JWT_SECRET ishlating, upload limitlarini va MIME tekshiruvini kuchaytiring, spam/rate limiting qo‘shing, backup va log monitoring sozlang. SQLite bitta server uchun mos; katta yuklama uchun PostgreSQL va object storage'ga ko‘chiring. Audio/video qo‘ng‘iroqlarda TURN server talab qilinishi mumkin.
# web_chating
