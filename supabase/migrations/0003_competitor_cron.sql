-- YAY-10 R3: 15 dakikada bir vadesi gelen rakipleri çeken zamanlayıcı.
-- pg_cron -> public.invoke_run_due() -> pg_net HTTP POST -> Next.js /api/cron/run-due (CRON_SECRET ile korunur).
-- Adres ve gizli anahtar migration'da yok; Vault'ta durur (aşağıdaki NOTLAR komutu). Vault boşsa fonksiyon bir şey yapmaz.

create extension if not exists pg_net;
create extension if not exists pg_cron;

create function public.invoke_run_due()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  base_url text;
  secret text;
  req_id bigint;
begin
  select decrypted_secret into base_url from vault.decrypted_secrets where name = 'app_base_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'cron_secret';
  if base_url is null or secret is null then
    return null;
  end if;
  select net.http_post(
    url := base_url || '/api/cron/run-due',
    headers := jsonb_build_object('Authorization', 'Bearer ' || secret, 'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  ) into req_id;
  return req_id;
end;
$$;

revoke all on function public.invoke_run_due() from public, anon, authenticated;

select cron.schedule('competitor-run-due', '*/15 * * * *', $$select public.invoke_run_due()$$);
