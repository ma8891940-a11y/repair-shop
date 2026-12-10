import { describe, expect, it } from 'vitest';
import itemLists from '../data/itemLists.json';
import { FALLBACK_TILE, partIcon, partTile } from './partIcons';

describe('partTile', () => {
  it('covers every seeded part and accessory type', () => {
    for (const ty of [...itemLists.part_types, ...itemLists.accessory_types]) {
      expect(partTile(ty), ty).not.toBe(FALLBACK_TILE);
    }
  });

  it('resolves the Arabic type and its English name to the same icon', () => {
    expect(partTile('بطارية')).toBe('02');
    expect(partTile('Battery')).toBe('02');
    expect(partTile('شاشة')).toBe('29');
    expect(partTile('Screen')).toBe('29');
    expect(partTile('حامل موبايل')).toBe('36');
    expect(partTile('Phone holder')).toBe('36');
  });

  it('normalises spelling differences (ة/ه, تشكيل, مسافات)', () => {
    expect(partTile('بطاريه')).toBe('02');
    expect(partTile('  بطَارِيَة  ')).toBe('02');
  });

  it('groups the flex types and the IC types', () => {
    for (const ty of ['فلاتة شحن', 'فلاتة باور', 'فلاتة صوت', 'فلاتة بصمة', 'فلاتة شاشة']) expect(partTile(ty), ty).toBe('08');
    for (const ty of ['IC باور', 'IC صوت', 'IC شبكة']) expect(partTile(ty), ty).toBe('10');
    expect(partTile('IC شحن')).toBe('30');
  });

  it('falls back to 01 for unknown, empty or missing types', () => {
    expect(FALLBACK_TILE).toBe('01');
    expect(partTile('')).toBe(FALLBACK_TILE);
    expect(partTile(null)).toBe(FALLBACK_TILE);
    expect(partTile(undefined)).toBe(FALLBACK_TILE);
    expect(partTile('نوع جديد من عندنا')).toBe(FALLBACK_TILE);
  });
});

describe('partIcon', () => {
  it('returns a 96 image for the detail box and a 48 one for the list', () => {
    expect(partIcon('بطارية', 'light', 96)).toContain('/tile-02.png');
    expect(partIcon('بطارية', 'light', 48)).toContain('/tile-02-48.png');
    expect(partIcon('Battery', 'light', 48)).toContain('/tile-02-48.png');
  });

  it('uses the dark variant only when it exists', () => {
    expect(partIcon('IC باور', 'dark', 96)).toContain('/tile-10-dark.png');
    expect(partIcon('جراب', 'dark', 48)).toContain('/tile-22-dark-48.png');
    // البطارية والشاشة والسماعة الداخلية ملهمش نسخة غامقة، فبيرجعوا العادية
    expect(partIcon('بطارية', 'dark', 96)).toContain('/tile-02.png');
    expect(partIcon('شاشة', 'dark', 96)).toContain('/tile-29.png');
    expect(partIcon('سماعة داخلية', 'dark', 96)).toContain('/tile-07.png');
  });

  it('gives an unknown type the fallback icon', () => {
    expect(partIcon('حاجة تانية', 'light', 96)).toContain('/tile-01.png');
    expect(partIcon(null, 'dark', 48)).toContain('/tile-01');
  });
});
