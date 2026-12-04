-- ORG-Central — mise à jour 40 : speeds, l'élimination n'est appliquée qu'à l'étape « Résultat »
-- À coller dans Supabase > SQL Editor > New query, puis "Run" (après les mises à jour 35 à 39).
-- Pendant le dépouillement, l'organisateur marque le ou les joueurs éliminés (phase_data.eliminated) ;
-- ils ne passent « éliminé » qu'au passage à « Résultat », pour ne rien dévoiler avant l'annonce.

create or replace function public.speed_set_phase(p_event uuid, p_phase text, p_minutes integer default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  ev public.speed_events;
begin
  if not public.speed_is_staff() then raise exception 'Réservé aux admins.'; end if;
  select * into ev from public.speed_events where id = p_event for update;
  if not found then raise exception 'Speed introuvable.'; end if;
  if p_phase = 'vote' and ev.phase <> 'vote' then
    update public.speed_events set round = round + 1, phase_data = '{}'::jsonb where id = ev.id;
  elsif p_phase = 'talk' then
    update public.speed_events set phase_data = jsonb_set(phase_data, '{ends_at}',
      to_jsonb(clock_timestamp() + make_interval(mins => greatest(1, least(coalesce(p_minutes, 10), 120))))) where id = ev.id;
  elsif p_phase = 'reveal' and ev.round > 0 and not exists(
      select 1 from public.speed_votes where event_id = ev.id and round = ev.round and kind = 'extra') then
    insert into public.speed_votes (event_id, round, team, target_id, kind)
    select ev.id, ev.round, p.team, p.id, 'extra'
    from public.speed_players p, generate_series(1, p.extra_votes)
    where p.event_id = ev.id and p.status = 'alive' and p.extra_votes > 0;
  elsif p_phase = 'result' then
    update public.speed_players set status = 'eliminated', immune = false, extra_votes = 0
    where event_id = ev.id and status = 'alive'
      and id::text in (select jsonb_array_elements_text(coalesce(ev.phase_data->'eliminated', '[]'::jsonb)));
  end if;
  update public.speed_events set phase = p_phase where id = ev.id;
end $$;

revoke all on function public.speed_set_phase(uuid, text, integer) from public;
grant execute on function public.speed_set_phase(uuid, text, integer) to authenticated;
revoke execute on function public.speed_set_phase(uuid, text, integer) from anon;
