-- Local fixture. Exercises the current goal, history gaps and OAuth RLS.
begin;
insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222');
insert into public.profile(user_id, protein_goal_g) values ('11111111-1111-4111-8111-111111111111', 100);
insert into public.entries(user_id, eaten_on, protein_g, calories, source)
select '11111111-1111-4111-8111-111111111111', date '2026-10-23' - n, 100, 500, 'manual'
from generate_series(0, 39) as series(n);
insert into public.entries(user_id, eaten_on, protein_g, calories, source) values
  ('11111111-1111-4111-8111-111111111111', '2026-10-24', 99, 500, 'manual'),
  ('11111111-1111-4111-8111-111111111111', '2026-09-12', 120, 500, 'manual'),
  ('22222222-2222-4222-8222-222222222222', '2026-10-23', 160, 500, 'manual');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","client_id":"33333333-3333-4333-8333-333333333333"}', true);
do $$
begin
  if public.analytics_protein_streak('2026-10-24','2026-10-25') is distinct from 0 then raise exception 'historical low day'; end if;
  if public.analytics_protein_streak('2026-10-23','2026-10-25') is distinct from 40 then raise exception 'long historical streak'; end if;
  if public.analytics_protein_streak('2026-10-24','2026-10-24') is distinct from 40 then raise exception 'today falls back to yesterday'; end if;
  if public.analytics_protein_streak('2026-10-25','2026-10-25') is distinct from 0 then raise exception 'today cannot bridge yesterday'; end if;
  perform set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}',true);
  if public.analytics_protein_streak('2026-10-23','2026-10-23') is distinct from 1 then raise exception 'missing profile and RLS'; end if;
end;
$$;
rollback;
