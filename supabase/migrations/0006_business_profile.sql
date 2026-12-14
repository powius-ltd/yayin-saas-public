-- YAY-13 V4: işletme profili (Instagram hesabından YZ taslağı + kullanıcı onayı). RLS açık.
-- Yetki: istemci (authenticated) YALNIZ select. Yazma yalnız server eylemi + service rolü (oturum + is_member eylemde denetlenir).
-- Neden: field_state/quality/draft_status sunucu hesabıdır; istemci yazabilirse kalite puanı ve "kullanıcı onayladı" işareti sahtelenir.
-- Sağlayıcı ham hata metni bu tabloya YAZILMAZ (istemci görür); yalnız draft_status kodu.

create table public.business_profiles (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  ig_username text check (ig_username ~ '^[a-z0-9._]{1,30}$'),
  follower_band smallint check (follower_band between 0 and 5),
  product_type text check (product_type in ('one_on_one', 'group_program', 'course', 'community', 'consulting')),
  product_text text check (char_length(product_text) <= 200),
  health_segment boolean,
  audience_text text check (char_length(audience_text) <= 200),
  keywords text[] not null default '{}' check (cardinality(keywords) <= 10),
  language text check (language in ('tr', 'en')),
  price_band smallint check (price_band between 0 and 4),
  channel_primary text check (channel_primary in ('whatsapp', 'email', 'site', 'dm')),
  channel_secondary text check (channel_secondary in ('whatsapp', 'email', 'site', 'dm')),
  goal_sales_month integer check (goal_sales_month >= 0),
  goal_follower_band smallint check (goal_follower_band between 0 and 5),
  tone jsonb, -- V1.5; V1'de null
  field_state jsonb not null default '{}'::jsonb, -- {alan: {src: user|ai|empty, at}}
  quality smallint not null default 0 check (quality between 0 and 100),
  draft_status text not null default 'none' check (draft_status in ('none', 'ready', 'fallback')),
  version integer not null default 1,
  updated_at timestamptz not null default now()
);

alter table public.business_profiles enable row level security;

revoke all on public.business_profiles from anon, authenticated;
grant select on public.business_profiles to authenticated;

create policy business_profiles_select_member on public.business_profiles
  for select to authenticated using (public.is_member(workspace_id));

-- runs.kind: BİRLEŞİK liste (uygulama sırasından bağımsız; 0007 aynı listeyi yazar).
alter table public.runs drop constraint if exists runs_kind_check;
alter table public.runs add constraint runs_kind_check
  check (kind in ('competitor_fetch', 'own_content_fetch', 'profile_draft', 'competitor_discovery'));
