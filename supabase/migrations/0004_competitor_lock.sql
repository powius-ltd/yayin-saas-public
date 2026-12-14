-- YAY-10 R5: eşzamanlı çekimi engelleyen kilit (status='running' + locked_at) ve çalışma süresi.
-- Kilit tek UPDATE ile alınır (service.ts): Postgres satır kilidi ikinci çağrıyı bekletir, koşul yeniden değerlendirilir.

alter table public.competitors drop constraint competitors_status_check;
alter table public.competitors
  add constraint competitors_status_check check (status in ('pending', 'ok', 'error', 'running'));
alter table public.competitors add column locked_at timestamptz;

alter table public.runs add column duration_ms integer;
