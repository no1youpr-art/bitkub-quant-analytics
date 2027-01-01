-- =========================================================================
-- Bitkub Quant Analytics V2 — Supabase Database & Row Level Security (RLS)
-- วิธีใช้: คัดลอกโค้ดทั้งหมดนี้ไปวางใน Supabase -> SQL Editor -> กด Run
-- =========================================================================

create table if not exists public.trade_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  coin text not null,
  pair_label text not null,
  style text not null default 'day',
  tranches integer not null default 2,
  tranche_mode text not null default 'equal',
  budget_thb numeric not null,
  avg_entry numeric not null,
  stop_loss numeric not null,
  tp1 numeric not null,
  tp2 numeric not null,
  tp3 numeric not null,
  qty numeric not null default 0,
  status text not null default 'OPEN', -- OPEN | WIN | LOSS | CLOSED
  exit_price numeric,
  net_pnl_thb numeric,
  note text default '',
  created_at timestamptz not null default now()
);

-- เปิดระบบ Row Level Security (ผู้ใช้แต่ละคนเห็นเฉพาะข้อมูลของตัวเองเท่านั้น)
alter table public.trade_logs enable row level security;

drop policy if exists "Users can view own trade logs" on public.trade_logs;
create policy "Users can view own trade logs"
  on public.trade_logs for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own trade logs" on public.trade_logs;
create policy "Users can insert own trade logs"
  on public.trade_logs for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own trade logs" on public.trade_logs;
create policy "Users can update own trade logs"
  on public.trade_logs for update
  using (auth.uid() = user_id);

drop policy if exists "Users can delete own trade logs" on public.trade_logs;
create policy "Users can delete own trade logs"
  on public.trade_logs for delete
  using (auth.uid() = user_id);
