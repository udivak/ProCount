-- Only after configuring the dedicated credentials and testing delivery.
do $$
begin
 if (select count(*) from vault.decrypted_secrets where name in ('procount_push_token','procount_push_origin'))<>2
 then raise exception 'configure push secrets first'; end if;
 perform cron.schedule('procount-push','* * * * *','select private.push_tick()');
end $$;
