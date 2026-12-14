-- YAY-14 A5: video analizi veri modeli.
--   post_analysis: ORTAK önbellek (workspace'siz), istemci erişimi YOK (yalnız service rolü; ig_posts kalıbı).
--   analysis_jobs: workspace'e ait iş kuyruğu + kart izdüşümü; istemci YALNIZ select (is_member), yazma service rolü.
--   usage_monthly.analyses: aylık gerçek analiz sayacı (kota); atomik ayırma/bırakma fonksiyonları yalnız service rolü.
--   runs.kind: BİRLEŞİK liste (0007'nin son hali + post_analysis).

-- ---- Ortak önbellek ----
create table public.post_analysis (
  shortcode text not null check (shortcode ~ '^[A-Za-z0-9_-]{1,64}$'),
  prompt_v integer not null,
  model_v text not null check (char_length(model_v) between 1 and 100),
  format text not null check (format in ('reels', 'carousel')),
  durum text not null check (durum in ('tam', 'kismi')),
  card jsonb not null,
  cost_usd numeric not null default 0,
  created_at timestamptz not null default now(),
  primary key (shortcode, prompt_v, model_v)
);
create index post_analysis_created_idx on public.post_analysis (created_at); -- 90 gün temizliği

-- ---- İş kuyruğu (iki kaynak) ----
create table public.analysis_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  source text not null check (source in ('competitor', 'own')),
  competitor_post_id uuid references public.competitor_posts (id) on delete cascade,
  content_item_id uuid references public.content_items (id) on delete cascade,
  shortcode text not null check (shortcode ~ '^[A-Za-z0-9_-]{1,64}$'),
  format text not null check (format in ('reels', 'carousel')),
  trigger text not null check (trigger in ('manual', 'auto')),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'partial', 'failed', 'skipped_quota')),
  attempts integer not null default 0,
  locked_at timestamptz,
  error text check (char_length(error) <= 80), -- yalnız kod; sağlayıcı ham metni yazılmaz
  card jsonb,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (workspace_id, shortcode),
  -- source'a göre tam biri dolu
  constraint analysis_jobs_source_fk check (
    (source = 'competitor' and competitor_post_id is not null and content_item_id is null)
    or (source = 'own' and content_item_id is not null and competitor_post_id is null)
  )
);
create index analysis_jobs_queue_idx on public.analysis_jobs (created_at) where status in ('queued', 'running');
create index analysis_jobs_post_idx on public.analysis_jobs (competitor_post_id) where competitor_post_id is not null;
create index analysis_jobs_item_idx on public.analysis_jobs (content_item_id) where content_item_id is not null;

alter table public.post_analysis enable row level security; -- politika yok: yalnız service rolü
alter table public.analysis_jobs enable row level security;
revoke all on public.post_analysis, public.analysis_jobs from anon, authenticated;
grant select on public.analysis_jobs to authenticated;
create policy analysis_jobs_select_member on public.analysis_jobs
  for select to authenticated using (public.is_member(workspace_id));

-- ---- Kota sayacı ----
alter table public.usage_monthly add column analyses integer not null default 0 check (analyses >= 0);

-- Atomik kota ayırma: sayaç p_limit'in altındaysa 1 artırır ve true; doluysa hiçbir şey yazmaz, false.
create function public.analysis_quota_reserve(p_ws uuid, p_month date, p_limit integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare ok boolean;
begin
  insert into public.usage_monthly (workspace_id, month) values (p_ws, p_month) on conflict do nothing;
  update public.usage_monthly set analyses = analyses + 1
   where workspace_id = p_ws and month = p_month and analyses < p_limit
  returning true into ok;
  return coalesce(ok, false);
end;
$$;

-- Ayırmayı bırak (yalnız istek ÇIKMADAN oluşan hatada; 0'ın altına inmez).
create function public.analysis_quota_release(p_ws uuid, p_month date)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.usage_monthly set analyses = greatest(0, analyses - 1) where workspace_id = p_ws and month = p_month;
$$;

revoke all on function public.analysis_quota_reserve(uuid, date, integer) from public, anon, authenticated;
revoke all on function public.analysis_quota_release(uuid, date) from public, anon, authenticated;
grant execute on function public.analysis_quota_reserve(uuid, date, integer) to service_role;
grant execute on function public.analysis_quota_release(uuid, date) to service_role;

-- ---- runs.kind: BİRLEŞİK liste ----
alter table public.runs drop constraint if exists runs_kind_check;
alter table public.runs add constraint runs_kind_check
  check (kind in ('competitor_fetch', 'own_content_fetch', 'profile_draft', 'competitor_discovery', 'post_analysis'));
