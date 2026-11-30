create function public.analytics_nutrition_days(p_from date, p_to date)
returns table (date date, protein_g numeric, calories numeric, water_ml numeric, food_entries bigint, water_entries_count bigint)
language plpgsql stable security invoker set search_path = ''
as $$
begin
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
    or p_from > p_to or p_to - p_from >= 92 then
    raise exception using errcode = '22023', message = 'invalid_nutrition_range';
  end if;

  return query
    select p_from + days.offset_days, coalesce(t.protein, 0), coalesce(t.kcal, 0),
      coalesce(t.water, 0), coalesce(t.food_count, 0), coalesce(t.water_count, 0)
    from generate_series(0, p_to - p_from) as days(offset_days)
    left join (
      select e.eaten_on,
        sum(e.protein_g) filter (where e.entry_kind = 'food') as protein,
        sum(e.calories) filter (where e.entry_kind = 'food') as kcal,
        sum(e.water_ml) filter (where e.entry_kind = 'water') as water,
        count(*) filter (where e.entry_kind = 'food') as food_count,
        count(*) filter (where e.entry_kind = 'water') as water_count
      from public.entries e
      where e.user_id = (select auth.uid()) and e.eaten_on between p_from and p_to
      group by e.eaten_on
    ) t on t.eaten_on = p_from + days.offset_days
    order by days.offset_days;
end;
$$;

revoke all on function public.analytics_nutrition_days(date, date) from public, anon;
grant execute on function public.analytics_nutrition_days(date, date) to authenticated;
