-- YAY-13 V8-11 fix (güvenlik incelemesi): bütçe kapısı atomik, hız sınırı, 5 rakip sınırı kilitli.
-- Hepsi yalnız service_role çağırır (istemci rolü execute edemez).

-- 1) Atomik ayırma: tavan (Apify + LLM toplamı) aşılacaksa satır güncellenmez, false döner.
--    "önce oku sonra harca" yarışını kapatır: tek UPDATE koşulu satır kilidi altında yeniden değerlendirilir.
create function public.usage_reserve(p_ws uuid, p_month date, p_apify numeric, p_llm numeric, p_cap numeric, p_estimated boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare ok boolean;
begin
  insert into public.usage_monthly (workspace_id, month) values (p_ws, p_month) on conflict do nothing;
  update public.usage_monthly
     set apify_usd = apify_usd + p_apify, llm_usd = llm_usd + p_llm, estimated = estimated or p_estimated
   where workspace_id = p_ws and month = p_month and apify_usd + llm_usd + p_apify + p_llm <= p_cap
  returning true into ok;
  return coalesce(ok, false);
end;
$$;

-- 2) Koşulsuz artımlı yazım (negatif = ayırmayı bırakma/düzeltme; 0'ın altına inmez). Atomik, okuma-yazma yarışı yok.
create function public.usage_add(p_ws uuid, p_month date, p_apify numeric, p_llm numeric, p_estimated boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.usage_monthly (workspace_id, month, apify_usd, llm_usd, estimated)
  values (p_ws, p_month, greatest(0, p_apify), greatest(0, p_llm), p_estimated)
  on conflict (workspace_id, month) do update
    set apify_usd = greatest(0, public.usage_monthly.apify_usd + p_apify),
        llm_usd = greatest(0, public.usage_monthly.llm_usd + p_llm),
        estimated = public.usage_monthly.estimated or p_estimated;
end;
$$;

-- 3) Workspace başına hız sınırı: pencere içinde p_limit'ten az olay varsa olayı yazar ve true döner (atomik).
create table public.rate_events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null,
  at timestamptz not null default now()
);
create index rate_events_idx on public.rate_events (workspace_id, kind, at desc);
alter table public.rate_events enable row level security; -- politika yok: yalnız service rolü
revoke all on public.rate_events from anon, authenticated;

create function public.rate_check(p_ws uuid, p_kind text, p_limit integer, p_window interval)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext(p_ws::text || ':' || p_kind));
  if (select count(*) from public.rate_events where workspace_id = p_ws and kind = p_kind and at > now() - p_window) >= p_limit then
    return false;
  end if;
  insert into public.rate_events (workspace_id, kind) values (p_ws, p_kind);
  delete from public.rate_events where workspace_id = p_ws and kind = p_kind and at < now() - interval '7 days';
  return true;
end;
$$;

revoke all on function public.usage_reserve(uuid, date, numeric, numeric, numeric, boolean) from public, anon, authenticated;
revoke all on function public.usage_add(uuid, date, numeric, numeric, boolean) from public, anon, authenticated;
revoke all on function public.rate_check(uuid, text, integer, interval) from public, anon, authenticated;
grant execute on function public.usage_reserve(uuid, date, numeric, numeric, numeric, boolean) to service_role;
grant execute on function public.usage_add(uuid, date, numeric, numeric, boolean) to service_role;
grant execute on function public.rate_check(uuid, text, integer, interval) to service_role;

-- 4) 5 rakip sınırı: eşzamanlı eklemeler workspace başına sıraya girer (advisory lock), sonra sayılır.
create or replace function public.enforce_competitor_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext(new.workspace_id::text));
  if (select count(*) from public.competitors where workspace_id = new.workspace_id) >= 5 then
    raise exception 'competitor limit reached' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
