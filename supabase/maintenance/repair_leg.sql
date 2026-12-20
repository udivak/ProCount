-- psql -v expected=... from reviewed md5(private.leg_snapshot(item_id)::text)
select private.repair_leg('aaa227c8-6042-44b4-a7cd-85b61faf75a1',
 '46451a95-87a0-4468-817f-ab16e8971fb3', :'expected');
