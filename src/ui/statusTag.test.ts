import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STATUSES } from '../lib/status';
import { STATUS_TAG } from './statusTag';

describe('علامة الحالة', () => {
  it('كل حالة ليها مجموعة لونها موجودة في tokens.css، والمستني والجاهز والمسلّم والمشكلة كل واحد بلونه', () => {
    const css = readFileSync(new URL('../styles/tokens.css', import.meta.url), 'utf8');
    expect(Object.keys(STATUS_TAG).sort()).toEqual([...STATUSES].sort());
    for (const s of STATUSES) expect(css, s).toContain(`--tag-${STATUS_TAG[s]}-bg:`);
    expect(new Set([STATUS_TAG.awaiting_approval, STATUS_TAG.ready, STATUS_TAG.in_repair, STATUS_TAG.delivered, STATUS_TAG.unrepairable]).size).toBe(5);
  });
});
