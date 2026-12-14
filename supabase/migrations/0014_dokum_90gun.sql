-- YAY-14: ham döküm 90 gün sonra NULL'lanır (kart, anatomi, özet kalır). Hukuki risk sınırı (avukat sorusu SPEC "Açık sorular").
alter table public.post_analysis add column if not exists dokum_at timestamptz;
update public.post_analysis set dokum_at = created_at where dokum is not null and dokum_at is null;

create or replace function public.purge_old_dokum(p_gun int default 90)
returns int
language plpgsql
security definer
set search_path = public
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

select cron.schedule('post-analysis-dokum-purge', '17 3 * * *', $$select public.purge_old_dokum()$$);
