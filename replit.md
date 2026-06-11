# WhatsApp Pairing — SM KOBY

أداة ربط واتساب عبر كود الإقران (Pairing Code). أدخل رقم الهاتف، اضغط "توليد كود الربط"، استخدم الكود في واتساب، ثم حمّل ملف `creds.json`.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — تشغيل الخادم (port 5000)
- `pnpm --filter @workspace/whatsapp-pairing run dev` — تشغيل الواجهة
- `pnpm run typecheck` — فحص TypeScript لكل الحزم
- `pnpm run build` — بناء كل الحزم
- `pnpm --filter @workspace/api-spec run codegen` — إعادة توليد الـ API hooks

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- WhatsApp: @whiskeysockets/baileys (github:itsliaaa/baileys)
- Frontend: React + Vite + Tailwind CSS
- DB: PostgreSQL + Drizzle ORM (جاهز للاستخدام)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/whatsapp-pairing/src/App.tsx` — واجهة المستخدم الرئيسية
- `artifacts/api-server/src/routes/pair.ts` — منطق الربط بالـ Baileys
- `artifacts/api-server/sessions/` — مجلد جلسات واتساب المؤقتة
- `lib/api-spec/openapi.yaml` — عقد الـ API

## Architecture decisions

- الجلسات مخزنة في الذاكرة (Map) وعلى القرص في `sessions/<sessionId>/`
- SSE (Server-Sent Events) على `/api/pair/events/:sessionId` للتحديثات اللحظية
- Baileys مُعيّن خارجياً في esbuild لتفادي مشاكل البناء
- الـ creds.json يُحمَّل مباشرة من المتصفح بعد نجاح الربط

## User preferences

- صاحب الموقع: SM KOBY
- اللغة: عربي (RTL)
- لون رئيسي: أخضر واتساب
