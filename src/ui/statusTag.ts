import type { DeviceStatus } from '../lib/status';

/** مجموعة لون علامة الحالة (--tag-* في tokens.css). الاسم دايمًا مكتوب، واللون مساعد بس */
export type StatusTag = 'wait' | 'ready' | 'work' | 'late' | 'done';
export const STATUS_TAG: Record<DeviceStatus, StatusTag> = {
  received: 'work',
  inspecting: 'work',
  awaiting_approval: 'wait',
  awaiting_part: 'work',
  in_repair: 'work',
  repaired: 'work',
  ready: 'ready',
  delivered: 'done',
  warranty_return: 'late',
  unrepairable: 'late',
};
