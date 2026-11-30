-- Local fixture. Exact daily totals include days with no entries.
begin;
insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222');
insert into public.entries(user_id, eaten_on, protein_g, calories, source, entry_kind, water_ml) values
  ('11111111-1111-4111-8111-111111111111', '2026-10-21', 40.04, 350.4, 'manual', 'food', null),
  ('11111111-1111-4111-8111-111111111111', '2026-10-22', 59.96, 849.6, 'manual', 'food', null),
  ('11111111-1111-4111-8111-111111111111', '2026-10-23', 0, 0, 'manual', 'water', 800),
  ('22222222-2222-4222-8222-222222222222', '2026-10-21', 100, 5, 'manual', 'food', null);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
do $$
declare totals record;
begin
  select count(*) as days, sum(protein_g) as protein, sum(calories) as calories,
    sum(water_ml) as water, sum(food_entries) as foods, sum(water_entries_count) as waters
  into totals from public.analytics_nutrition_days('2026-10-21', '2026-10-24');
  if totals is distinct from row(4::bigint, 100::numeric, 1200::numeric, 800::numeric, 2::numeric, 1::numeric) then
    raise exception 'unexpected four-day totals %', totals;
  end if;
  if (select protein_g from public.analytics_nutrition_days('2026-10-21', '2026-10-21')) is distinct from 40.04 then
    raise exception 'daily values must be unrounded';
  end if;
  update public.entries set protein_g = 41.04 where eaten_on = '2026-10-21';
  if (select protein_g from public.analytics_nutrition_days('2026-10-21', '2026-10-21')) is distinct from 41.04 then
    raise exception 'amended entry missing from summary';
  end if;
  begin
    perform public.analytics_nutrition_days('2026-01-01','2026-04-03');
    raise exception 'overlong range accepted';
  exception when invalid_parameter_value then null;
  end;
  perform set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated","client_id":"33333333-3333-4333-8333-333333333333"}', true);
  if (select sum(protein_g) from public.analytics_nutrition_days('2026-10-21', '2026-10-24')) is distinct from 100 then
    raise exception 'OAuth read bypassed RLS';
  end if;
end;
$$;
rollback;
