import type { ProofKind } from '../app/proof';
import type { DeviceStatus, Role } from './status';

export interface Shop {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  receipt_terms: string;
  warranty_days: number;
  country: string;
  currency: string;
  payment_methods: string[];
  logo_path: string | null;
  theme: 'dark' | 'light';
  locale: 'ar' | 'en';
  setup_completed_at: string | null;
  default_margin_pct?: number;
  /** أقصى خصم للاستقبال عن التكلفة التقديرية من غير صاحب المحل */
  max_discount_pct?: number;
  /** مفاتيح الميزات الإضافية (lib/extras) */
  extras?: unknown;
}

export const SHOP_COLUMNS = 'id, name, phone, address, receipt_terms, warranty_days, country, currency, payment_methods, logo_path, theme, locale, setup_completed_at, default_margin_pct, max_discount_pct, extras';

export interface Profile {
  id: string;
  shop_id: string;
  full_name: string;
  email: string;
  role: Role;
  deleted_at: string | null;
  /** إذن تصحيح العمليات والحذف (صاحب المحل بيديه) */
  can_correct?: boolean;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  area: string | null;
}

/** 0094: ميعاد استلام سليم (سنة 20xx)، عشان سنة ناقصة وانت بتكتب ما تتحفظش */
export const PICKUP_OK = /^20\d\d-\d\d-\d\d$/;

export interface Device {
  id: string;
  shop_id: string;
  branch_id?: string;
  transfer_to?: string | null;
  transfer_at?: string | null;
  customer_id: string;
  order_no: string;
  brand: string;
  model: string;
  imei: string | null;
  color: string | null;
  accessories: string[];
  issue: string;
  cosmetic_condition: string | null;
  status: DeviceStatus;
  received_by: string | null;
  received_at: string;
  delivered_at: string | null;
  tracking_token: string;
  warranty_days: number | null;
  warranty_until: string | null;
  intake_signature?: string | null;
  delivery_signature?: string | null;
  /** 0106: طريقة الإثبات. الاسم المكتوب مش هنا: في device_proof_names (صاحب المحل والاستقبال بس) */
  intake_attestation?: ProofKind | null;
  delivery_attestation?: ProofKind | null;
  priority?: 'urgent' | 'normal' | 'warranty';
  route_id?: string | null;
  est_minutes?: number | null;
  /** 0094: ميعاد الاستلام المتوقع (yyyy-mm-dd، سنة 20xx: PICKUP_OK) */
  pickup_on?: string | null;
  return_of_tech?: string | null;
  /** تفصيل تحت الحالة الأساسية (من قوايم صاحب المحل) */
  sub_status?: string | null;
}

/** صف من عرض devices_list (الأجهزة + اسم العميل + الأسعار لو مسموح) */
export interface DeviceListRow {
  id: string;
  order_no: string;
  brand: string;
  model: string;
  imei: string | null;
  color: string | null;
  status: DeviceStatus;
  received_at: string;
  delivered_at: string | null;
  customer_id: string;
  customer_name: string | null;
  customer_phone: string | null;
  estimated_cost: number | null;
  final_cost: number | null;
  warranty_until?: string | null;
  /** B: الفرع، والفرع اللي الجهاز في الطريق له */
  branch_id?: string;
  transfer_to?: string | null;
}

export interface DeviceCost {
  id: string;
  device_id: string;
  estimated_cost: number | null;
  final_cost: number | null;
}
