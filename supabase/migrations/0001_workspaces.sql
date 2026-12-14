-- B1: workspaces + members, RLS, yeni kullanıcı için otomatik workspace.

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table public.members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'owner' check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create index members_user_id_idx on public.members (user_id);

alter table public.workspaces enable row level security;
alter table public.members enable row level security;

-- Üyelik kontrolü: politikalarda özyineleme olmasın diye security definer.
create function public.is_member(ws uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members m
    where m.workspace_id = ws and m.user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_member(uuid) from public, anon;
grant execute on function public.is_member(uuid) to authenticated;

create policy workspaces_select_member on public.workspaces
  for select to authenticated
  using (public.is_member(id));

create policy members_select_own on public.members
  for select to authenticated
  using (user_id = (select auth.uid()));

-- İstemci yazması yok (insert/update/delete politikası yok): workspace ve üyelik yalnız
-- aşağıdaki tetikleyiciyle oluşur.

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  ws_id uuid;
begin
  insert into public.workspaces (name)
  values (coalesce(nullif(split_part(new.email, '@', 1), ''), 'Workspace'))
  returning id into ws_id;

  insert into public.members (workspace_id, user_id, role)
  values (ws_id, new.id, 'owner');

  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
