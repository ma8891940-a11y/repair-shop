import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BookOpen } from 'lucide-react';
import { matchFaults, type FaultKey } from '../lib/faultGuide';
import { Panel, PanelHeader } from '../ui/Panel';
import { Button } from '../ui/Button';

/** دليل الأعطال المدمج في صفحة الجهاز: أسباب وخطوات فحص مكتوبة جاهزة، شغال من غير نت */
export function FaultGuidePanel({ issue }: { issue: string }) {
  const { t } = useTranslation();
  const [guide, setGuide] = useState<FaultKey[] | null>(null);
  return (
    <Panel>
      <PanelHeader title={t('faultGuide.title')} />
      <div className="flex flex-col gap-3 p-4">
        <Button size="sm" className="self-start" icon={<BookOpen className="size-4" />} onClick={() => setGuide(matchFaults(issue).slice(0, 2))} data-testid="fault-guide-show">
          {t('faultGuide.show')}
        </Button>
        {guide && (
          <div className="flex flex-col gap-3" data-testid="fault-guide">
            {guide.length === 0 && <p className="text-sm text-fg-3">{t('faultGuide.noMatch')}</p>}
            {guide.map((k) => (
              <div key={k} className="rounded-md border border-glass-border p-3 text-sm">
                <div className="font-semibold text-fg">{t(`guide.${k}.title`)}</div>
                <div className="mt-1 text-2xs font-medium text-fg-3">{t('faultGuide.causes')}</div>
                <p className="text-fg-2">{t(`guide.${k}.causes`)}</p>
                <div className="mt-1 text-2xs font-medium text-fg-3">{t('faultGuide.steps')}</div>
                <p className="whitespace-pre-wrap text-fg-2">{t(`guide.${k}.steps`)}</p>
                {t(`guide.${k}.warn`, { defaultValue: '' }) && <p className="mt-1 text-2xs text-warn">{t(`guide.${k}.warn`)}</p>}
              </div>
            ))}
          </div>
        )}
      </div>
    </Panel>
  );
}
