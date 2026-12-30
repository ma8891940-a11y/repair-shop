-- ============================================================
-- 0111: رد السيرفر ضاع، والمستخدم غيّر البيانات وداس تاني بنفس رقم العملية (K4 في docs/DEFECTS.md)
-- - قبل كده: ledger_idem بترجّع القيد القديم، فالشاشة بتقول «اتسجلت 20» والمتسجل 10.
-- - دلوقتي: التطبيق بيبعت بصمة لبيانات العملية في الهيدر x-op-print. نفس الرقم ببصمة تانية = E_OP_CHANGED ومفيش أي تسجيل.
-- - من غير هيدر (نسخة أقدم، أو طابور الأوفلاين): زي الأول بالظبط.
-- ============================================================
create table if not exists public.op_prints (
  id uuid primary key,                       -- رقم العملية (p_id)
  shop_id uuid not null references public.shops(id),
  print text not null check (length(print) between 1 and 64),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists op_prints_shop on public.op_prints(shop_id);
alter table public.op_prints enable row level security;
-- ledger_idem بس اللي بتلمسه
revoke all on public.op_prints from public, anon, authenticated;

drop trigger if exists block_delete on public.op_prints;
create trigger block_delete before delete on public.op_prints for each row execute function public.tg_block_delete();

-- ledger_idem: (src: 0067_idem_lock.sql) + البصمة
create or replace function public.ledger_idem(p uuid) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare r uuid; s uuid := public.current_shop_id(); h text; old text;
begin
  if p is null then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended(p::text, 0));
  begin
    h := left(nullif(nullif(current_setting('request.headers', true), '')::json ->> 'x-op-print', ''), 64);
  exception when others then h := null;
  end;
  if h is not null and s is not null then
    select print into old from public.op_prints where id = p and shop_id = s;
    if old is null then
      insert into public.op_prints(id, shop_id, print) values (p, s, h) on conflict (id) do nothing;
    elsif old <> h then
      raise exception 'E_OP_CHANGED';
    end if;
  end if;
  select id into r from public.journal_entries where idem_key = p and shop_id = s;
  return r;
end $$;
revoke execute on function public.ledger_idem(uuid) from public, anon, authenticated;
