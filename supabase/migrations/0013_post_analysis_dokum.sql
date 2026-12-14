-- YAY-14 kart v2: zaman damgalı döküm (cümle/segment düzeyi) ortak önbellekte AYRI sütun.
--   Kart (card) küçük kalır; analysis_jobs.card izdüşümüne döküm girmez. post_analysis'in RLS kalıbı aynen: politika yok,
--   anon/authenticated'a hak yok (0011 revoke), yalnız service rolü. 90 gün temizliği satırla birlikte siler.
alter table public.post_analysis add column dokum jsonb;
alter table public.post_analysis add constraint post_analysis_dokum_shape
  check (dokum is null or (jsonb_typeof(dokum) = 'object' and jsonb_typeof(dokum -> 'segmentler') = 'array' and pg_column_size(dokum) <= 262144));
