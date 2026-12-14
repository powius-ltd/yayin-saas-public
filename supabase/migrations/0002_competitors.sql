-- YAY-10 R1: rakip kutusu. competitors (istemci: select/insert/delete), posts ve runs (istemci yalnız select).
-- Posts/runs ve competitors güncellemesi server/service rolüyle yazılır (RLS'i aşar).

create table public.competitors (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  platform text not null default 'instagram' check (platform = 'instagram'),
  username text not null check (username ~ '^[a-z0-9._]{1,30}$'),
  display_name text,
  followers_count integer,
  media_count integer,
  frequency text not null default 'weekly' check (frequency in ('daily', 'weekly', 'monthly')),
  next_run_at timestamptz not null default now(),
  last_run_at timestamptz,
  status text not null default 'pending' check (status in ('pending', 'ok', 'error')),
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  unique (workspace_id, platform, username)
);

create index competitors_ws_idx on public.competitors (workspace_id);
create index competitors_due_idx on public.competitors (next_run_at);

create table public.competitor_posts (
  id uuid primary key default gen_random_uuid(),
  competitor_id uuid not null references public.competitors (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  external_id text not null,
  permalink text,
  caption text,
  media_type text,
  posted_at timestamptz,
  like_count integer not null default 0,
  comments_count integer not null default 0,
  view_count integer,
  engagement numeric not null default 0,
  outlier_ratio numeric,
  unique (competitor_id, external_id)
);

create index competitor_posts_ws_idx on public.competitor_posts (workspace_id);
create index competitor_posts_comp_idx on public.competitor_posts (competitor_id, posted_at desc);

create table public.runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind in ('competitor_fetch')),
  target_id uuid,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null check (status in ('ok', 'error')),
  summary text,
  error text
);

create index runs_ws_idx on public.runs (workspace_id, started_at desc);

alter table public.competitors enable row level security;
alter table public.competitor_posts enable row level security;
alter table public.runs enable row level security;

-- Yetkiler: istemci rolü yalnız gerekeni yapar; sütun düzeyinde insert (durum alanlarını istemci yazamaz).
revoke all on public.competitors, public.competitor_posts, public.runs from anon, authenticated;
grant select on public.competitors, public.competitor_posts, public.runs to authenticated;
grant insert (workspace_id, username, frequency) on public.competitors to authenticated;
grant delete on public.competitors to authenticated;

create policy competitors_select_member on public.competitors
  for select to authenticated using (public.is_member(workspace_id));
create policy competitors_insert_member on public.competitors
  for insert to authenticated with check (public.is_member(workspace_id));
create policy competitors_delete_member on public.competitors
  for delete to authenticated using (public.is_member(workspace_id));

create policy competitor_posts_select_member on public.competitor_posts
  for select to authenticated using (public.is_member(workspace_id));
create policy runs_select_member on public.runs
  for select to authenticated using (public.is_member(workspace_id));

-- Workspace başına en çok 5 rakip (istemci doğrudan insert etse bile).
create function public.enforce_competitor_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.competitors where workspace_id = new.workspace_id) >= 5 then
    raise exception 'competitor limit reached' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_competitor_limit() from public, anon, authenticated;

create trigger competitors_limit
  before insert on public.competitors
  for each row execute function public.enforce_competitor_limit();
