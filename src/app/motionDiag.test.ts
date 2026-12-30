import { expect, test } from 'vitest';
import { stopReason } from './motionDiag';

const base = { moving: false, reduced: false, autoStill: false, hidden: false } as const;

test('سبب وقوف الخلفية: جوه البرنامج مالهاش خلفية بالتصميم، والافتتاحية من غير سبب', () => {
  expect(stopReason({ ...base, mode: 'off' })).toBe('inside');
  expect(stopReason({ ...base, mode: 'live' })).toBe(null);
  expect(stopReason({ ...base, mode: 'live', hidden: true })).toBe('hidden');
  expect(stopReason({ ...base, mode: 'off', reduced: true })).toBe('reduced');
});
