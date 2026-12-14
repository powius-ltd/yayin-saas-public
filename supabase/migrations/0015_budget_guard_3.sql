-- YAY bütçe fix 3 (bütçe/harcama güvenlik incelemesi, 7 Ara). Önceki migration'lar düzenlenmedi; düzeltmeler burada.

-- Y1) İstemci rakip satırını doğrudan ekleyemez: ekleme yalnız server eylemi + service rolüyle
--     (hız sınırı competitor_add ve bütçe kapısı orada). Neden: next_run_at default now() ile cron, istemcinin
--     eklediği satırı kapısız ücretli çekerdi. Insert politikası da kalkar (service rolü RLS'i aşar).
revoke insert on public.competitors from authenticated;
drop policy if exists competitors_insert_member on public.competitors;

-- O3/D1) Global günlük sigortaya KOŞULSUZ artımlı yazım (atomik). Harcanmış tutarın düzeltmesi ve iadesi bununla:
--     tavana yakınken pozitif düzeltme reddedilip yutulmaz; iade de tavan üstündeyken reddedilmez. 0'ın altına inmez.
create function public.global_spend_add(p_day date, p_usd numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.global_spend (day, usd) values (p_day, greatest(0, p_usd))
  on conflict (day) do update set usd = greatest(0, public.global_spend.usd + p_usd);
end;
$$;
revoke all on function public.global_spend_add(date, numeric) from public, anon, authenticated;
grant execute on function public.global_spend_add(date, numeric) to service_role;

-- D6) purge_old_dokum: search_path boş (0014'te public idi); gövde zaten şema nitelikli.
create or replace function public.purge_old_dokum(p_gun int default 90)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare n int;
begin
  update public.post_analysis set dokum = null, dokum_at = null
   where dokum is not null and coalesce(dokum_at, created_at) < now() - make_interval(days => p_gun);
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.purge_old_dokum(int) from public, anon, authenticated;
grant execute on function public.purge_old_dokum(int) to service_role;
