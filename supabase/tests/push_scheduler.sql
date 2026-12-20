begin;
do $$
begin
 if private.push_tick() is not null then raise exception 'empty project should not dispatch'; end if;
 if has_function_privilege('authenticated','private.push_tick()','execute') then raise exception 'untrusted scheduler'; end if;
 if exists(select from cron.job where jobname='procount-push' and active) then raise exception 'unexpected automatic activation'; end if;
end $$;
rollback;
