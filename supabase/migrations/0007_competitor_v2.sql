-- YAY-13 V5: rakip analizi v2. Ortak önbellek (workspace'siz), aday havuzu, kullanım defteri, skor sütunları.
-- Yetki modeli:
--   ig_accounts / ig_posts / ig_follower_series: ortak önbellek, workspace'siz. RLS AÇIK, politika YOK, istemciye hiçbir yetki yok
--     (yalnız service rolü). "Kim kimi izliyor" bilgisi yalnız workspace tablolarında (competitors) tutulur; önbellek sızdırmaz.
--   competitor_candidates / usage_monthly: istemci YALNIZ select (is_member); yazma service rolü. İstemci aday durumunu
--     (accepted/rejected) güncelleyemez: eylem sunucuda, limit (5) ve tavan denetlenerek yapılır.
--   competitors / competitor_posts: yeni sütunlar istemciye YAZILAMAZ (insert grant'i 0002'deki gibi 3 sütun, source dahil değil).
-- Sağlayıcı ham hata metni istemciye görünen sütuna yazılmaz; yalnız kod.

-- ---- Ortak önbellek ----
create table public.ig_accounts (
  username text primary key check (username ~ '^[a-z0-9._]{1,30}$'),
  followers integer,
  follows integer,
  posts_count integer,
  bio text check (char_length(bio) <= 300),
  external_url text,
  is_private boolean not null default false,
  related text[] not null default '{}' check (cardinality(related) <= 20),
  top_hashtags text[] not null default '{}',
  language text,
  last_post_at timestamptz,
  last_fetched_at timestamptz
);

create table public.ig_posts (
  id uuid primary key default gen_random_uuid(),
  username text not null references public.ig_accounts (username) on delete cascade,
  external_id text not null unique,
  format text check (format in ('reels', 'carousel', 'image')),
  posted_at timestamptz,
  likes integer, -- null = gizli beğeni
  comments integer not null default 0,
  views integer,
  caption text check (char_length(caption) <= 200),
  hashtags text[] not null default '{}',
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index ig_posts_user_idx on public.ig_posts (username, posted_at desc);

create table public.ig_follower_series (
  username text not null references public.ig_accounts (username) on delete cascade,
  observed_on date not null,
  followers integer not null,
  primary key (username, observed_on)
);

alter table public.ig_accounts enable row level security;
alter table public.ig_posts enable row level security;
alter table public.ig_follower_series enable row level security;
revoke all on public.ig_accounts, public.ig_posts, public.ig_follower_series from anon, authenticated;

-- ---- Workspace tabloları ----
create table public.competitor_candidates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  username text not null check (username ~ '^[a-z0-9._]{1,30}$'),
  score numeric not null,
  grp text not null check (grp in ('similar', 'target')),
  reasons jsonb not null default '[]'::jsonb,
  seeds text[] not null default '{}',
  status text not null default 'suggested' check (status in ('suggested', 'accepted', 'rejected')),
  batch integer not null default 1,
  created_at timestamptz not null default now(),
  unique (workspace_id, username)
);
create index competitor_candidates_ws_idx on public.competitor_candidates (workspace_id, status);

create table public.usage_monthly (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  month date not null, -- ayın ilk günü
  apify_usd numeric not null default 0,
  llm_usd numeric not null default 0,
  estimated boolean not null default false,
  primary key (workspace_id, month)
);

alter table public.competitor_candidates enable row level security;
alter table public.usage_monthly enable row level security;
revoke all on public.competitor_candidates, public.usage_monthly from anon, authenticated;
grant select on public.competitor_candidates, public.usage_monthly to authenticated;
create policy competitor_candidates_select_member on public.competitor_candidates
  for select to authenticated using (public.is_member(workspace_id));
create policy usage_monthly_select_member on public.usage_monthly
  for select to authenticated using (public.is_member(workspace_id));

-- ---- competitors / competitor_posts yeni sütunlar ----
alter table public.competitors
  add column source text not null default 'manual' check (source in ('manual', 'suggested')),
  add column realness smallint check (realness between 0 and 100),
  add column realness_low_conf boolean not null default false,
  add column realness_parts jsonb;
alter table public.competitors drop constraint competitors_frequency_check;
alter table public.competitors add constraint competitors_frequency_check
  check (frequency in ('daily', 'weekly', 'monthly', 'auto'));

alter table public.competitor_posts
  add column format text check (format in ('reels', 'carousel', 'image')),
  add column z numeric,
  add column reach numeric,
  add column quality numeric,
  add column rank_score numeric,
  add column realness smallint check (realness between 0 and 100),
  add column is_outlier boolean not null default false,
  add column flags text[] not null default '{}';
-- outlier_ratio artık medyan kat (anlam değişti; sütun aynı).

-- ---- runs.kind: BİRLEŞİK liste (0006 ile aynı) ----
alter table public.runs drop constraint if exists runs_kind_check;
alter table public.runs add constraint runs_kind_check
  check (kind in ('competitor_fetch', 'own_content_fetch', 'profile_draft', 'competitor_discovery'));
