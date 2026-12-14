-- YAY-13 bütçe fix 2 (ikinci güvenlik incelemesi).
-- 1) Negatif önbellek: bulunamayan hesap ig_accounts'a not_found=true ile yazılır (TTL uygulamada, 7 gün); yeniden denemeler ücretsiz kalır.
alter table public.ig_accounts add column not_found boolean not null default false;

-- 2) Rakip 'paused': 3 ardışık "bulunamadı/gizli" sonrası izleme durur (kullanıcıya kod: last_error).
alter table public.competitors drop constraint competitors_status_check;
alter table public.competitors add constraint competitors_status_check
  check (status in ('pending', 'ok', 'error', 'running', 'paused'));

-- 3) Global günlük harcama sigortası: tüm workspace'lerin gerçek çağrı harcaması günde p_cap'i aşarsa false (atomik).
create table public.global_spend (
  day date primary key,
  usd numeric not null default 0
);
alter table public.global_spend enable row level security; -- politika yok: yalnız service rolü
revoke all on public.global_spend from anon, authenticated;

create function public.global_spend_reserve(p_day date, p_usd numeric, p_cap numeric)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare ok boolean;
begin
  insert into public.global_spend (day) values (p_day) on conflict do nothing;
  update public.global_spend set usd = usd + p_usd where day = p_day and usd + p_usd <= p_cap returning true into ok;
  delete from public.global_spend where day < p_day - 30;
  return coalesce(ok, false);
end;
$$;
revoke all on function public.global_spend_reserve(date, numeric, numeric) from public, anon, authenticated;
grant execute on function public.global_spend_reserve(date, numeric, numeric) to service_role;
