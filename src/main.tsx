import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './styles/index.css';
import './i18n';
import { App } from './App';
import { AppErrorBoundary } from './app/AppErrorBoundary';
import { dropOldProject } from './lib/project';
import { wipeLegacyCache } from './offline/legacy';

// جهاز كان على قاعدة قديمة: جلستها ونسخها المحفوظة بتتشال قبل أول رسمة. الشغل اللي ما اتبعتش بيفضل
try {
  dropOldProject(localStorage);
} catch {
  /* التخزين مقفول */
}
void wipeLegacyCache().catch(() => undefined);

// WORKBOARD R4: ملف شاشة ما اتحملش (ديبلوي جديد) = إعادة تحميل مرة واحدة من الـ boundary لما الشاشة تتفتح بس.
// مش من vite:preloadError، لأنه بيحصل كمان وقت التحميل في الخلفية، والتحميل وقتها ممكن يقطع حد وهو بيكتب.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>,
);
