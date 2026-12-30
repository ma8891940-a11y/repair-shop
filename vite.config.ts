import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';

/** اللوجو الثابت اللي بيظهر من أول لحظة (قبل ما الكود يحمّل) بيتحط جوه index.html نفسه، من غير أي طلب للشبكة */
const bootLogo = () => ({
  name: 'boot-logo',
  transformIndexHtml(html: string) {
    const b64 = readFileSync(new URL('./src/assets/boot-logo.webp', import.meta.url)).toString('base64');
    return html.replace('%BOOT_LOGO%', `data:image/webp;base64,${b64}`);
  },
});

/**
 * الخط العربي الأساسي (عادي وتقيل) بيتطلب من أول لحظة مع الكود، بدل ما المتصفح يكتشفه وهو بيرسم الكلام.
 * كده الكلام ما بيترسمش مرتين وسط الافتتاحية (فرق واضح على الأجهزة الضعيفة). في نسخة الإنتاج بس.
 */
const preloadFonts = () => ({
  name: 'preload-fonts',
  transformIndexHtml(_html: string, ctx: { bundle?: Record<string, unknown> }) {
    if (!ctx.bundle) return [];
    return Object.keys(ctx.bundle)
      .filter((f) => /almarai-arabic-(400|700)-normal-[\w-]+\.woff2$/.test(f))
      .map((f) => ({ tag: 'link', attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: `./${f}`, crossorigin: '' }, injectTo: 'head' as const }));
  },
});

export default defineConfig({
  // مسارات نسبية عشان التطبيق يشتغل جوه Electron/Tauri/Capacitor كمان
  base: './',
  // سيرفر التطوير بيدوّر على المكتبات من صفحة البرنامج بس (index.html في الجذر)، مش من فولدرات البناء القديمة
  // (dist أو dist-e2e). من غير كده، أول تشغيل بعد npm install ممكن يعيد تحميل الصفحة وانت شغال.
  optimizeDeps: { entries: ['index.html'] },
  plugins: [
    react(),
    preloadFonts(),
    tailwindcss(),
    bootLogo(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon-16.png', 'favicon-32.png', 'apple-touch-icon.png'],
      // Web Push: استقبال الإشعارات والضغط عليها (public/push-sw.js)
      // والخط (woff2) وأيقونات قطع الغيار (assets/tile-*.png) لازم تتخزن في الكاش عشان متبقاش ناقصة لو البرنامج فتح من غير نت
      workbox: { importScripts: ['push-sw.js'], globPatterns: ['**/*.{js,css,html}', 'assets/tile-*.png', 'assets/almarai-*.woff2', 'assets/ibm-plex-mono-latin-*.woff2'] },
      manifest: {
        name: 'جوالك | Gawalak',
        short_name: 'جوالك',
        description: 'جوالك: برنامج إدارة محل صيانة الموبايل',
        lang: 'ar',
        dir: 'rtl',
        display: 'standalone',
        start_url: './',
        scope: './',
        background_color: '#dce8ea',
        theme_color: '#dce8ea',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  // النسخة النهائية (npm run preview) على نفس عنوان npm run dev، عشان رابط تأكيد الإيميل (Site URL) يشتغل في الاتنين
  preview: { port: 5173, strictPort: true },
  test: {
    include: ['src/**/*.test.ts', 'tests/db/**/*.test.ts'],
    // قاعدة الاختبار المحلية بتتنضف قبل التشغيل (بس لو TEST_DATABASE_URL على نفس الجهاز)
    globalSetup: ['tests/db/globalSetup.ts'],
  },
});
