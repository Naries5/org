-- ORG-Central — mise à jour 44 : speeds, équipes au conseil, bulletin de l'organisateur
-- À coller dans Supabase > SQL Editor > New query, puis "Run" (après les mises à jour 35 à 43).
-- Ne touche qu'aux tables speed_*.

-- 1. Changer de phase. Pour 'vote', p_data peut donner les équipes au conseil : { "councils": ["Espoir"] }.
drop function if exists public.speed_set_phase(uuid, text, integer);
create or replace function public.speed_set_phase(p_event uuid, p_phase text, p_minutes integer default null, p_data jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  ev public.speed_events;
begin
  if not public.speed_is_staff() then raise exception 'Réservé aux admins.'; end if;
  select * into ev from public.speed_events where id = p_event for update;
  if not found then raise exception 'Speed introuvable.'; end if;
  if p_phase = 'vote' and ev.phase <> 'vote' then
    update public.speed_events set round = round + 1, phase_data = coalesce(p_data, '{}'::jsonb) where id = ev.id;
  elsif p_phase = 'talk' then
    update public.speed_events set phase_data = jsonb_set(phase_data, '{ends_at}',
      to_jsonb(clock_timestamp() + make_interval(mins => greatest(1, least(coalesce(p_minutes, 10), 120))))) where id = ev.id;
  elsif p_phase = 'reveal' and ev.round > 0 and not exists(
      select 1 from public.speed_votes where event_id = ev.id and round = ev.round and kind = 'extra') then
    -- Votes en plus, seulement pour les équipes au conseil
    insert into public.speed_votes (event_id, round, team, target_id, kind)
    select ev.id, ev.round, p.team, p.id, 'extra'
    from public.speed_players p, generate_series(1, p.extra_votes)
    where p.event_id = ev.id and p.status = 'alive' and p.extra_votes > 0
      and (ev.phase_data->'councils' is null or p.team is null or (ev.phase_data->'councils') ? p.team);
  elsif p_phase = 'result' then
    update public.speed_players set status = 'eliminated', immune = false, extra_votes = 0
    where event_id = ev.id and status = 'alive'
      and id::text in (select jsonb_array_elements_text(coalesce(ev.phase_data->'eliminated', '[]'::jsonb)));
  elsif p_phase in ('cast', 'shuffle') then
    update public.speed_events set phase_data = jsonb_build_object('at', clock_timestamp()) where id = ev.id;
  end if;
  update public.speed_events set phase = p_phase where id = ev.id;
end $$;

-- 2. Voter : seulement si son équipe est au conseil
create or replace function public.speed_vote(p_code text, p_target uuid, p_ballot text) returns void
language plpgsql security definer set search_path = public as $$
declare
  me public.speed_players;
  ev public.speed_events;
  tg public.speed_players;
begin
  select * into me from public.speed_players where code = upper(trim(coalesce(p_code, '')));
  if not found then raise exception 'Code inconnu.'; end if;
  select * into ev from public.speed_events where id = me.event_id;
  if ev.phase <> 'vote' then raise exception 'Le vote n’est pas ouvert.'; end if;
  if me.status <> 'alive' then raise exception 'Tu as été éliminé(e).'; end if;
  if ev.phase_data->'councils' is not null and me.team is not null and not ((ev.phase_data->'councils') ? me.team) then
    raise exception 'Ton équipe ne vote pas à ce conseil.'; end if;
  select * into tg from public.speed_players where id = p_target and event_id = ev.id;
  if not found or tg.status <> 'alive' or tg.id = me.id then raise exception 'Vote impossible contre ce joueur.'; end if;
  if tg.immune then raise exception 'Ce joueur est immunisé.'; end if;
  if me.team is not null and tg.team is distinct from me.team then raise exception 'Tu ne peux voter que dans ton équipe.'; end if;
  if p_ballot is null or p_ballot !~ '^data:image/(png|jpeg);base64,' or length(p_ballot) > 300000 then
    raise exception 'Bulletin invalide.'; end if;
  insert into public.speed_votes (event_id, round, team, voter_id, target_id, ballot)
  values (ev.id, ev.round, me.team, me.id, tg.id, p_ballot)
  on conflict do nothing;
  if not found then raise exception 'Tu as déjà voté.'; end if;
end $$;

-- 3. État de la page joueur (remplace la version de la mise à jour 43)
create or replace function public.speed_state(p_code text, p_touch boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.speed_players;
  ev public.speed_events;
  t  public.speed_trials;
  r  public.speed_trials;
  out_n integer;
  all_shown boolean;
  councils jsonb;
  in_council boolean;
  urn_team text;
begin
  select * into me from public.speed_players where code = upper(trim(coalesce(p_code, '')));
  if not found then
    perform pg_sleep(0.3);  -- freine les essais de codes au hasard
    return null;
  end if;
  -- Présence : la page du joueur appelle cette fonction toutes les quelques secondes (pas l'aperçu admin)
  if p_touch then update public.speed_players set last_seen = clock_timestamp() where id = me.id; end if;
  select * into ev from public.speed_events where id = me.event_id;
  select * into t from public.speed_trials where event_id = ev.id and status = 'live' limit 1;
  select * into r from public.speed_trials where event_id = ev.id and status = 'published' order by published_at desc limit 1;
  select count(*) into out_n from public.speed_players where event_id = ev.id and status = 'eliminated';
  -- Le cast est entièrement connu : révélé d'un coup (réglage) ou joueur par joueur jusqu'au dernier
  -- Équipes au conseil (null = toutes). Une équipe hors conseil ne vote pas et suit l'urne d'une équipe au conseil.
  councils := ev.phase_data->'councils';
  in_council := me.status = 'alive' and (councils is null or me.team is null or councils ? me.team);
  urn_team := case when councils is null or me.team is null or councils ? me.team then me.team else councils->>0 end;
  all_shown := ev.cast_revealed or not exists(select 1 from public.speed_players where event_id = ev.id and not revealed);

  return jsonb_build_object(
    'title', ev.title,
    'size', ev.size,
    'alive', greatest(ev.size - out_n, 0),
    'revealed', all_shown,
    'starts_at', ev.starts_at,
    'now', clock_timestamp(),
    'phase', ev.phase,
    'round', ev.round,
    'ends_at', ev.phase_data->'ends_at',
    'started', ev.tour > 0 or ev.phase <> 'pregame',
    'me', public.speed_card(me),
    -- Participants connus : ceux déjà révélés (ou tous si le cast est révélé d'un coup)
    'roster', coalesce((
      select jsonb_agg(public.speed_card(p) order by p.team nulls last, p.reveal_order nulls last, p.created_at)
      from public.speed_players p where p.event_id = ev.id and (ev.cast_revealed or p.revealed)), '[]'::jsonb),
    -- Cast reveal : joueurs révélés dans l'ordre, et nombre total
    'cast', case when ev.phase = 'cast' then jsonb_build_object(
      'total', (select count(*) from public.speed_players where event_id = ev.id),
      'shown', coalesce((select jsonb_agg(public.speed_card(p) order by p.reveal_order)
                         from public.speed_players p where p.event_id = ev.id and p.revealed), '[]'::jsonb)) end,
    -- Mélange : ordre de tirage et équipes, l'animation est calée sur l'heure de départ
    'shuffle', case when ev.phase = 'shuffle' then jsonb_build_object(
      'at', ev.phase_data->'at',
      'teams', coalesce((select jsonb_agg(distinct p.team) from public.speed_players p
                         where p.event_id = ev.id and p.status = 'alive' and p.team is not null), '[]'::jsonb),
      'order', coalesce((select jsonb_agg(public.speed_card(p) order by p.shuffle_order)
                         from public.speed_players p where p.event_id = ev.id and p.status = 'alive' and p.shuffle_order is not null), '[]'::jsonb)) end,
    'trial', case when t.id is not null and me.id = any(t.participants) then jsonb_build_object(
      'id', t.id, 'title', t.title, 'type', t.type, 'config', t.public_config, 'started_at', t.started_at,
      'submitted', exists(select 1 from public.speed_submissions s where s.trial_id = t.id and s.player_id = me.id)) end,
    'results', case when r.id is not null then jsonb_build_object(
      'id', r.id, 'title', r.title, 'count', jsonb_array_length(coalesce(r.results, '[]'::jsonb)),
      'rows', case when all_shown then r.results else coalesce((
        select jsonb_agg(x) from jsonb_array_elements(coalesce(r.results, '[]'::jsonb)) x where x->>'id' = me.id::text), '[]'::jsonb) end) end,
    'immune_list', case when ev.phase in ('immunity','talk','vote','reveal') then coalesce((
      select jsonb_agg(public.speed_card(p) order by p.team nulls last, p.created_at)
      from public.speed_players p where p.event_id = ev.id and p.status = 'alive' and p.immune), '[]'::jsonb) end,
    'vote', case when ev.phase = 'vote' and me.status = 'alive' and not in_council then jsonb_build_object('out_of_council', true, 'voted', false, 'candidates', '[]'::jsonb)
                 when ev.phase = 'vote' and in_council then jsonb_build_object(
      'voted', exists(select 1 from public.speed_votes v where v.event_id = ev.id and v.round = ev.round and v.voter_id = me.id),
      'target', (select public.speed_card(p) from public.speed_votes v join public.speed_players p on p.id = v.target_id
                 where v.event_id = ev.id and v.round = ev.round and v.voter_id = me.id),
      'candidates', coalesce((
        select jsonb_agg(public.speed_card(p) order by p.created_at) from public.speed_players p
        where p.event_id = ev.id and p.status = 'alive' and not p.immune and p.id <> me.id
          and (me.team is null or p.team is not distinct from me.team)), '[]'::jsonb)) end,
    'reveal', case when ev.phase in ('reveal','result') then jsonb_build_object(
      'team', urn_team,
      'total', (select count(*) from public.speed_votes v where v.event_id = ev.id and v.round = ev.round
                and v.team is not distinct from urn_team),
      'ballots', coalesce((
        select jsonb_agg(jsonb_build_object('id', v.id, 'order', v.reveal_order, 'kind', v.kind, 'target', public.speed_card(p)) order by v.reveal_order)
        from public.speed_votes v join public.speed_players p on p.id = v.target_id
        where v.event_id = ev.id and v.round = ev.round and v.team is not distinct from urn_team and v.revealed_at is not null), '[]'::jsonb)) end,
    'eliminated_now', case when ev.phase = 'result' then coalesce((
      select jsonb_agg(public.speed_card(p)) from public.speed_players p
      where p.event_id = ev.id and p.id::text in (select jsonb_array_elements_text(coalesce(ev.phase_data->'eliminated', '[]'::jsonb)))), '[]'::jsonb) end
  );
end $$;



-- 4. Droits
revoke all on function public.speed_set_phase(uuid, text, integer, jsonb) from public;
grant execute on function public.speed_set_phase(uuid, text, integer, jsonb) to authenticated;
revoke execute on function public.speed_set_phase(uuid, text, integer, jsonb) from anon;
grant execute on function public.speed_vote(text, uuid, text) to anon, authenticated;
grant execute on function public.speed_state(text, boolean) to anon, authenticated;
