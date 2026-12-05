-- ORG-Central — mise à jour 41 : speeds, tours, cast reveal joueur par joueur, mélange des équipes
-- À coller dans Supabase > SQL Editor > New query, puis "Run" (après les mises à jour 35 à 40).
-- Ne touche qu'aux tables speed_*.

-- 1. Tours et programme
alter table public.speed_events add column if not exists tour integer not null default 0;         -- 0 = pas commencé
alter table public.speed_events add column if not exists tours jsonb not null default '[]'::jsonb; -- [{ n, block, label, theme, trial }]
alter table public.speed_events drop constraint if exists speed_events_phase_check;
alter table public.speed_events add constraint speed_events_phase_check
  check (phase in ('pregame','cast','shuffle','trial','immunity','talk','vote','reveal','result','ftc'));

-- 2. Cast reveal et mélange
alter table public.speed_players add column if not exists revealed boolean not null default false; -- montré aux autres joueurs
alter table public.speed_players add column if not exists reveal_order integer;
alter table public.speed_players add column if not exists shuffle_order integer;                    -- ordre de tirage du dernier mélange

-- 3. Changer de phase : 'cast' et 'shuffle' notent l'heure de départ (animation synchronisée)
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
  elsif p_phase in ('cast', 'shuffle') then
    update public.speed_events set phase_data = jsonb_build_object('at', clock_timestamp()) where id = ev.id;
  end if;
  update public.speed_events set phase = p_phase where id = ev.id;
end $$;

-- 4. État de la page joueur (remplace la version de la mise à jour 39)
create or replace function public.speed_state(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.speed_players;
  ev public.speed_events;
  t  public.speed_trials;
  r  public.speed_trials;
  out_n integer;
  all_shown boolean;
begin
  select * into me from public.speed_players where code = upper(trim(coalesce(p_code, '')));
  if not found then
    perform pg_sleep(0.3);  -- freine les essais de codes au hasard
    return null;
  end if;
  select * into ev from public.speed_events where id = me.event_id;
  select * into t from public.speed_trials where event_id = ev.id and status = 'live' limit 1;
  select * into r from public.speed_trials where event_id = ev.id and status = 'published' order by published_at desc limit 1;
  select count(*) into out_n from public.speed_players where event_id = ev.id and status = 'eliminated';
  -- Le cast est entièrement connu : révélé d'un coup (réglage) ou joueur par joueur jusqu'au dernier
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
    'tour', ev.tour,
    'tour_info', (select x from jsonb_array_elements(ev.tours) x where (x->>'n')::int = ev.tour limit 1),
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
    'vote', case when ev.phase = 'vote' and me.status = 'alive' then jsonb_build_object(
      'voted', exists(select 1 from public.speed_votes v where v.event_id = ev.id and v.round = ev.round and v.voter_id = me.id),
      'target', (select public.speed_card(p) from public.speed_votes v join public.speed_players p on p.id = v.target_id
                 where v.event_id = ev.id and v.round = ev.round and v.voter_id = me.id),
      'candidates', coalesce((
        select jsonb_agg(public.speed_card(p) order by p.created_at) from public.speed_players p
        where p.event_id = ev.id and p.status = 'alive' and not p.immune and p.id <> me.id
          and (me.team is null or p.team is not distinct from me.team)), '[]'::jsonb)) end,
    'reveal', case when ev.phase in ('reveal','result') then jsonb_build_object(
      'team', me.team,
      'total', (select count(*) from public.speed_votes v where v.event_id = ev.id and v.round = ev.round
                and v.team is not distinct from me.team),
      'ballots', coalesce((
        select jsonb_agg(jsonb_build_object('id', v.id, 'order', v.reveal_order, 'kind', v.kind, 'target', public.speed_card(p)) order by v.reveal_order)
        from public.speed_votes v join public.speed_players p on p.id = v.target_id
        where v.event_id = ev.id and v.round = ev.round and v.team is not distinct from me.team and v.revealed_at is not null), '[]'::jsonb)) end,
    'eliminated_now', case when ev.phase = 'result' then coalesce((
      select jsonb_agg(public.speed_card(p)) from public.speed_players p
      where p.event_id = ev.id and p.id::text in (select jsonb_array_elements_text(coalesce(ev.phase_data->'eliminated', '[]'::jsonb)))), '[]'::jsonb) end
  );
end $$;

-- 5. Photos : la sienne, celles des joueurs révélés
create or replace function public.speed_photo(p_code text, p_player uuid) returns text
language sql stable security definer set search_path = public as $$
  select p.photo from public.speed_players p
  join public.speed_players me on me.event_id = p.event_id
  join public.speed_events ev on ev.id = me.event_id
  where me.code = upper(trim(coalesce(p_code, ''))) and p.id = p_player
    and (p.id = me.id or ev.cast_revealed or p.revealed)
$$;
create or replace function public.speed_character_photo(p_code text, p_name text) returns text
language sql stable security definer set search_path = public as $$
  select c.photo from public.speed_characters c
  join public.speed_players me on me.code = upper(trim(coalesce(p_code, '')))
  join public.speed_events ev on ev.id = me.event_id
  where c.name = p_name
    and (me.character = p_name
         or exists(select 1 from public.speed_players p where p.event_id = ev.id and p.character = p_name and (ev.cast_revealed or p.revealed)))
$$;

-- 6. Droits
revoke all on function public.speed_set_phase(uuid, text, integer) from public;
grant execute on function public.speed_set_phase(uuid, text, integer) to authenticated;
revoke execute on function public.speed_set_phase(uuid, text, integer) from anon;
grant execute on function public.speed_state(text) to anon, authenticated;
grant execute on function public.speed_photo(text, uuid) to anon, authenticated;
grant execute on function public.speed_character_photo(text, text) to anon, authenticated;
