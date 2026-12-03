import { Component, type ErrorInfo, type ReactNode } from 'react';
import i18n from '../i18n';
import { isChunkError, reloadOnce } from './chunkReload';

/**
 * WORKBOARD R4: الصفحة عمرها ما تفضى. لو شاشة وقعت:
 * - ملف شاشة ما اتحملش (ديبلوي جديد): إعادة تحميل مرة واحدة (reloadOnce)، ولو وقع تاني رسالة "فيه نسخة جديدة".
 * - أي خطأ تاني: رسالة "حصلت مشكلة" وزرار تحديث.
 * من غير أي حاجة من البرنامج (لا ثيم ولا ترجمة من الـ providers)، عشان تشتغل حتى لو الغلط فيهم.
 */
export class AppErrorBoundary extends Component<{ children: ReactNode }, { kind: 'chunk' | 'other' | null; reloading: boolean }> {
  state = { kind: null as 'chunk' | 'other' | null, reloading: false };

  static getDerivedStateFromError(e: unknown) {
    return { kind: isChunkError(e) ? ('chunk' as const) : ('other' as const) };
  }

  componentDidCatch(e: unknown, info: ErrorInfo) {
    if (isChunkError(e) && reloadOnce()) {
      this.setState({ reloading: true });
      return;
    }
    console.error('AppErrorBoundary', e, info.componentStack);
  }

  render() {
    const { kind, reloading } = this.state;
    if (!kind) return this.props.children;
    // بيعيد التحميل دلوقتي: من غير ما رسالة تومض
    if (reloading) return null;
    const t = (k: string) => i18n.t(`appError.${kind === 'chunk' ? 'newVersion' : 'other'}.${k}`);
    return (
      <div role="alert" data-testid="app-error" data-kind={kind} dir={i18n.dir()} className="flex min-h-dvh items-center justify-center bg-bg p-6 text-fg">
        <div className="flex max-w-sm flex-col items-center gap-3 text-center">
          <h1 className="text-lg font-semibold">{t('title')}</h1>
          <p className="text-sm text-fg-2">{t('body')}</p>
          <button type="button" onClick={() => window.location.reload()} className="h-11 rounded-md bg-accent px-6 font-semibold text-on-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" data-testid="app-error-reload">
            {i18n.t('appError.reload')}
          </button>
        </div>
      </div>
    );
  }
}
