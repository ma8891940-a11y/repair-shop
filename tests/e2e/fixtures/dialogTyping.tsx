import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../src/i18n';
import { Dialog } from '../../../src/ui/Dialog';

/** شاشة صغيرة بالنافذة المشتركة نفسها، وتحديث للشاشة اللي وراها بيوصل في نفس لحظة الكتابة (زي بيانات رجعت من السيرفر) */
function App() {
  const [, refresh] = useState(0);
  const [amount, setAmount] = useState('');
  const [box, setBox] = useState('main');
  const [open, setOpen] = useState(true);
  useEffect(() => {
    const on = () => refresh((x) => x + 1);
    const typing = () => window.dispatchEvent(new Event('server-data'));
    window.addEventListener('server-data', on);
    window.addEventListener('input', typing, true);
    return () => {
      window.removeEventListener('server-data', on);
      window.removeEventListener('input', typing, true);
    };
  }, []);
  return (
    <Dialog open={open} onOpenChange={setOpen} title="test">
      <input aria-label="amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
      <select aria-label="box" value={box} onChange={(e) => setBox(e.target.value)}>
        <option value="main">main</option>
        <option value="wallet">wallet</option>
      </select>
      <input aria-label="autosaved" data-autosave />
    </Dialog>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
