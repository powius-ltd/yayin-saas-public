-- YAY-11 İ1: İçerik kutusu (kendi Instagram hesabı). connections, content_items, metrics_daily.
-- Yetki modeli: istemci (authenticated) üç tabloda da YALNIZ select; insert/update/delete yok.
-- Neden: bağlantı durumu, sayılar ve skorlar yalnız sunucu (service rolü, RLS'i aşar) tarafından
-- yazılır; istemci kendi satırını bile değiştiremez (yanlış sayı/durum, başka hesaba bağlama riski).
-- Satır görünürlüğü is_member(workspace_id) kalıbıyla (0001), her tabloda workspace_id tutulur ki
-- politika join gerektirmesin.

create table public.connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  platform text not null default 'instagram' check (platform = 'instagram'),
  provider text not null check (provider in ('zernio', 'meta')),
  external_account_id text,
  external_profile_id text,
  username text,
  status text not null default 'active' check (status in ('active', 'error', 'disconnected')),
  frequency text not null default 'daily' check (frequency = 'daily'),
  next_run_at timestamptz not null default now(),
  last_run_at timestamptz,
  attempts integer not null default 0,
  locked_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  -- V1: workspace başına tek Instagram hesabı.
  unique (workspace_id, platform),
  -- Alt tablolar (connection_id, workspace_id) ile bağlanır: çocuk satır başka workspace'e yazılamaz.
  unique (id, workspace_id)
);

create index connections_due_idx on public.connections (next_run_at) where status <> 'disconnected';

create table public.content_items (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  external_id text not null,
  permalink text,
  caption text check (char_length(caption) <= 200),
  media_type text check (media_type in ('REELS', 'VIDEO', 'IMAGE', 'CAROUSEL')),
  posted_at timestamptz,
  thumbnail_url text,
  -- Eksik metrik NULL (0 değil): "yok" ile "sıfır" ayrı kalır.
  views integer,
  reach integer,
  likes integer,
  comments integer,
  saves integer,
  shares integer,
  avg_watch_ms integer,
  engagement numeric,
  outlier_ratio numeric,
  foreign key (connection_id, workspace_id) references public.connections (id, workspace_id) on delete cascade,
  unique (connection_id, external_id)
);

create index content_items_ws_idx on public.content_items (workspace_id);
create index content_items_conn_idx on public.content_items (connection_id, posted_at desc);

create table public.metrics_daily (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  date date not null,
  reach integer,
  views integer,
  accounts_engaged integer,
  total_interactions integer,
  follows_and_unfollows integer,
  follower_count integer,
  profile_links_taps integer,
  foreign key (connection_id, workspace_id) references public.connections (id, workspace_id) on delete cascade,
  unique (connection_id, date)
);

create index metrics_daily_ws_idx on public.metrics_daily (workspace_id);

alter table public.connections enable row level security;
alter table public.content_items enable row level security;
alter table public.metrics_daily enable row level security;

revoke all on public.connections, public.content_items, public.metrics_daily from anon, authenticated;
grant select on public.connections, public.content_items, public.metrics_daily to authenticated;

create policy connections_select_member on public.connections
  for select to authenticated using (public.is_member(workspace_id));
create policy content_items_select_member on public.content_items
  for select to authenticated using (public.is_member(workspace_id));
create policy metrics_daily_select_member on public.metrics_daily
  for select to authenticated using (public.is_member(workspace_id));

-- runs: yeni tür own_content_fetch (rakip çekimiyle aynı günlük tablosu).
alter table public.runs drop constraint runs_kind_check;
alter table public.runs add constraint runs_kind_check
  check (kind in ('competitor_fetch', 'own_content_fetch'));
