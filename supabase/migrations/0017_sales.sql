-- YAY-21 S1: Satış kutusu (elle CSV). sales_rows + sales_daily.
-- Yetki modeli 0005 ile aynı: istemci (authenticated) YALNIZ select; yazma yalnız service rolü
-- (server action üyeliği RLS istemcisiyle doğrular, sonra admin ile yazar). Satır görünürlüğü is_member.
-- Kolon adları YAY-16 SPEC `sales_rows` ile aynı; lead_id / broadcast_id YAY-16 E4'te eklenir.

create table public.sales_rows (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  tarih timestamptz not null,
  email_lower text not null check (email_lower = lower(email_lower) and char_length(email_lower) between 3 and 320),
  tutar numeric(14, 2) not null check (tutar > 0),
  para_birimi text check (para_birimi ~ '^[A-Z]{3}$'),
  urun text check (char_length(urun) <= 200),
  utm_source text check (char_length(utm_source) <= 200),
  utm_campaign text check (char_length(utm_campaign) <= 200),
  kaynak_sablon text not null check (kaynak_sablon in ('stripe', 'shopier', 'skool', 'manual')),
  -- sha256 hex: aynı satır ikinci yüklemede çakışır, eklenmez.
  satir_ozeti text not null check (satir_ozeti ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  unique (workspace_id, satir_ozeti),
  unique (id, workspace_id)
);

create index sales_rows_ws_tarih_idx on public.sales_rows (workspace_id, tarih desc);

alter table public.sales_rows enable row level security;
revoke all on public.sales_rows from anon, authenticated;
grant select on public.sales_rows to authenticated;

create policy sales_rows_select_member on public.sales_rows
  for select to authenticated using (public.is_member(workspace_id));

-- Gün (Europe/Istanbul) × para birimi özeti. security invoker: RLS uygulanır, yalnız üye olunan
-- workspace'lerin satırları toplanır. Toplama DB'de: PostgREST max_rows (1000) satış sayısını kesmesin.
create function public.sales_daily(p_workspace uuid, p_since timestamptz)
returns table (gun date, para_birimi text, adet bigint, toplam numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  select (s.tarih at time zone 'Europe/Istanbul')::date as gun, s.para_birimi, count(*) as adet, sum(s.tutar) as toplam
  from public.sales_rows s
  where s.workspace_id = p_workspace and s.tarih >= p_since
  group by 1, 2
  order by 1, 2;
$$;

revoke all on function public.sales_daily(uuid, timestamptz) from public, anon;
grant execute on function public.sales_daily(uuid, timestamptz) to authenticated, service_role;
