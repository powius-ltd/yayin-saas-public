-- YAY-14 güvenlik düzeltmesi (D1): analysis_jobs gönderi bağları bileşik FK (id, workspace_id).
-- 0011'deki tek sütunlu FK, başka workspace'in gönderisine bağlı iş satırına izin veriyordu (service rolü yazsa bile tutarlılık DB'de zorlanır).
-- 0011 zaten uygulandı; bu dosya onu değiştirmeden düzeltir.

alter table public.competitor_posts add constraint competitor_posts_id_ws_key unique (id, workspace_id);
alter table public.content_items add constraint content_items_id_ws_key unique (id, workspace_id);

alter table public.analysis_jobs drop constraint analysis_jobs_competitor_post_id_fkey;
alter table public.analysis_jobs drop constraint analysis_jobs_content_item_id_fkey;
alter table public.analysis_jobs
  add constraint analysis_jobs_competitor_post_fkey
    foreign key (competitor_post_id, workspace_id) references public.competitor_posts (id, workspace_id) on delete cascade,
  add constraint analysis_jobs_content_item_fkey
    foreign key (content_item_id, workspace_id) references public.content_items (id, workspace_id) on delete cascade;
