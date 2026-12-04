-- ORG-Central — mise à jour 55 : speeds, Le Stratège — Mot mystère avec une réserve de mots :
-- un mot raté passe au suivant, il faut en trouver 3.
-- À coller dans Supabase > SQL Editor > New query, puis "Run" (après la mise à jour 54).

create or replace function public.speed_st_done(p_code text, p_trial uuid, p_station text, p_answer jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare c record; m public.speed_st_member; tm public.speed_st_team; cfg jsonb;
begin
  select * into c from public.speed_st_ctx(p_code, p_trial);
  cfg := (c.t).config;
  select * into m from public.speed_st_member where trial_id = p_trial and player_id = (c.me).id;
  select * into tm from public.speed_st_team where trial_id = p_trial and team = m.team;
  if tm.phase not in ('course', 'open') or clock_timestamp() < tm.course_start then raise exception 'La course n’a pas commencé.'; end if;
  if p_station not in ('fil','sudoku','mot','meles','memory') then raise exception 'Poste inconnu.'; end if;
  if not public.speed_st_can(p_trial, m, p_station) then raise exception 'Ce n’est pas ton poste.'; end if;
  if p_station = 'sudoku' and (p_answer->'grids') is distinct from (cfg->'stations'->'sudoku'->'solutions') then
    raise exception 'La grille n’est pas encore juste.'; end if;
  -- Mot mystère : au moins 3 mots différents de la réserve (un mot raté passe au suivant)
  if p_station = 'mot' and (select count(distinct lower(x)) from jsonb_array_elements_text(coalesce(p_answer->'words', '[]'::jsonb)) x
      where lower(x) in (select lower(y) from jsonb_array_elements_text(cfg->'stations'->'mot'->'words') y))
      < least(coalesce((cfg->'stations'->'mot'->>'need')::int, 3), jsonb_array_length(cfg->'stations'->'mot'->'words')) then
    raise exception 'Mots incorrects.'; end if;
  insert into public.speed_st_done (trial_id, team, station, player_id) values (p_trial, m.team, p_station, (c.me).id)
  on conflict do nothing;
  -- L'indice va à celui qui a terminé le poste (si un coéquipier l'a fini avant, il le garde)
  if exists(select 1 from public.speed_st_done where trial_id = p_trial and team = m.team and station = p_station and player_id = (c.me).id) then
    return cfg->'chest'->'clues'->>p_station;
  end if;
  return null;
end $$;

