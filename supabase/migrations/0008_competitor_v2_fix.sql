-- YAY-13 V5-fix (güvenlik incelemesi). 0007 düzenlenmedi; düzeltmeler burada.
-- 1) İstemci doğrudan insert'te frequency='auto' veremez: 'auto' yalnız sunucu (service rolü) kararı.
--    Neden: 'auto' sıklığı şemada geçerli; istemci seçerse zamanlayıcı geçersiz tarih hesaplayıp ücretli yeniden deneme döngüsüne girerdi.
--    Politika with check ile; sütun grant'i (workspace_id, username, frequency) aynen kalır, service rolü RLS'i aşar.
drop policy competitors_insert_member on public.competitors;
create policy competitors_insert_member on public.competitors
  for insert to authenticated
  with check (public.is_member(workspace_id) and frequency <> 'auto');

-- 2) competitor_posts, competitors ile aynı workspace'e bağlı kalır (bileşik FK; çapraz workspace satırı mümkün değil).
alter table public.competitors add constraint competitors_id_workspace_key unique (id, workspace_id);
alter table public.competitor_posts
  add constraint competitor_posts_competitor_ws_fkey
  foreign key (competitor_id, workspace_id) references public.competitors (id, workspace_id) on delete cascade;

-- 3) Önbellek gönderisinde arayüz bağlantısı (istemci yalnız https gösterir).
alter table public.ig_posts add column if not exists permalink text;
