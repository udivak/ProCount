alter table public.workout_session_exercises
 drop constraint workout_session_exercises_next_workout_action_check,
 add constraint workout_session_exercises_next_workout_action_check check (next_workout_action in (
   'increase_weight','decrease_weight','more_reps','fewer_reps',
   'increase_weight_more_reps','increase_weight_fewer_reps',
   'decrease_weight_more_reps','decrease_weight_fewer_reps'
 ));
