-- ORG-Central — mise à jour 47 : speeds, l'épreuve d'un tour n'apparaît plus au tour suivant.
-- À coller dans Supabase > SQL Editor > New query, puis "Run" (après les mises à jour 35 à 46).

-- 1. Chaque épreuve retient le tour pendant lequel elle a été lancée
alter table public.speed_trials add column if not exists tour integer;

create or replace function public.speed_trial_set_tour() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'live' and old.status = 'draft' then
    new.tour := (select tour from public.speed_events where id = new.event_id);
  elsif new.status = 'draft' then
    new.tour := null;
  end if;
  return new;
end $$;
drop trigger if exists speed_trial_set_tour on public.speed_trials;
create trigger speed_trial_set_tour before update of status on public.speed_trials
  for each row execute function public.speed_trial_set_tour();

-- 2. État du joueur : le classement affiché est celui du tour en cours
create or replace function public.speed_state(p_code text, p_touch boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.speed_players;
  ev public.speed_events;
  t  public.speed_trials;
  r  public.speed_trials;
  vt public.speed_trials;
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
  -- Seulement le classement d'une épreuve de ce tour-ci (au tour suivant, l'ancienne épreuve disparaît)
  select * into r from public.speed_trials where event_id = ev.id and status = 'published' and tour = ev.tour order by published_at desc limit 1;
  select * into vt from public.speed_trials where event_id = ev.id and status in ('draft', 'live')
    and id::text = ev.phase_data->>'video';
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
      'my_start', (select st.started_at from public.speed_trial_starts st where st.trial_id = t.id and st.player_id = me.id),
      'submitted', exists(select 1 from public.speed_submissions s where s.trial_id = t.id and s.player_id = me.id)) end,
    -- Vidéo d'explication affichée par l'organisateur (épreuve pas encore publiée)
    'video', case when ev.phase = 'trial' and vt.id is not null then jsonb_build_object(
      'trial_id', vt.id, 'title', vt.title, 'url', vt.public_config->>'video', 'rules', vt.public_config->>'rules') end,
    'results', case when r.id is not null then jsonb_build_object(
      'id', r.id, 'title', r.title, 'count', jsonb_array_length(coalesce(r.results, '[]'::jsonb)),
      -- Les erreurs détaillées ne partent que vers le joueur concerné
      'rows', case when all_shown then coalesce((
        select jsonb_agg(case when x->>'id' = me.id::text then x else x - 'mistakes' end order by i)
        from jsonb_array_elements(coalesce(r.results, '[]'::jsonb)) with ordinality as e(x, i)), '[]'::jsonb) else coalesce((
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

grant execute on function public.speed_state(text, boolean) to anon, authenticated;
