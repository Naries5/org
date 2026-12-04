-- ORG-Central — mise à jour 43 : speeds, remise à zéro, copie de test, joueurs connectés, aperçu admin
-- À coller dans Supabase > SQL Editor > New query, puis "Run" (après les mises à jour 35 à 42).
-- Ne touche qu'aux tables speed_*.

-- 1. Présence des joueurs
alter table public.speed_players add column if not exists last_seen timestamptz;

-- 2. État de la page joueur : p_touch = false pour l'aperçu admin (ne compte pas comme connecté)
drop function if exists public.speed_state(text);
create or replace function public.speed_state(p_code text, p_touch boolean default true) returns jsonb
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
  -- Présence : la page du joueur appelle cette fonction toutes les quelques secondes (pas l'aperçu admin)
  if p_touch then update public.speed_players set last_seen = clock_timestamp() where id = me.id; end if;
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


-- Aperçu admin : l'écran d'un joueur, sans le marquer connecté
create or replace function public.speed_preview(p_player uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not public.speed_is_staff() then raise exception 'Réservé aux admins.'; end if;
  select code into c from public.speed_players where id = p_player;
  return public.speed_state(c, false);
end $$;

-- 3. Remise à zéro de la partie : garde joueurs, photos, codes, épreuves et programme
create or replace function public.speed_reset(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.speed_is_staff() then raise exception 'Réservé aux admins.'; end if;
  delete from public.speed_votes where event_id = p_event;
  delete from public.speed_submissions where trial_id in (select id from public.speed_trials where event_id = p_event);
  update public.speed_trials set status = 'draft', participants = '{}', started_at = null, ended_at = null, published_at = null, results = null
  where event_id = p_event;
  update public.speed_players set status = 'alive', team = null, immune = false, extra_votes = 0,
    revealed = false, reveal_order = null, shuffle_order = null
  where event_id = p_event;
  update public.speed_events set tour = 0, phase = 'pregame', phase_data = '{}'::jsonb, round = 0, cast_revealed = false
  where id = p_event;
end $$;

-- 4. Copie de test : mêmes joueurs (nouveaux codes), mêmes épreuves (en brouillon), même programme
create or replace function public.speed_duplicate(p_event uuid, p_title text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  src public.speed_events;
  new_id uuid;
  p public.speed_players;
  c text;
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  if not public.speed_is_staff() then raise exception 'Réservé aux admins.'; end if;
  select * into src from public.speed_events where id = p_event;
  if not found then raise exception 'Speed introuvable.'; end if;
  insert into public.speed_events (title, size, starts_at, tours)
  values (coalesce(nullif(trim(p_title), ''), src.title || ' (test)'), src.size, src.starts_at, src.tours)
  returning id into new_id;
  for p in select * from public.speed_players where event_id = p_event order by created_at loop
    loop
      c := '';
      for i in 1..6 loop c := c || substr(alphabet, 1 + floor(random() * 32)::int, 1); end loop;
      exit when not exists(select 1 from public.speed_players where code = c);
    end loop;
    insert into public.speed_players (event_id, name, character, photo, photo_v, code)
    values (new_id, p.name, p.character, p.photo, p.photo_v, c);
  end loop;
  insert into public.speed_trials (event_id, title, type, config, public_config)
  select new_id, title, type, config, public_config from public.speed_trials where event_id = p_event order by created_at;
  return new_id;
end $$;

-- 5. Droits
revoke all on function public.speed_state(text, boolean) from public;
grant execute on function public.speed_state(text, boolean) to anon, authenticated;
revoke all on function public.speed_preview(uuid) from public;
revoke all on function public.speed_reset(uuid) from public;
revoke all on function public.speed_duplicate(uuid, text) from public;
grant execute on function public.speed_preview(uuid) to authenticated;
grant execute on function public.speed_reset(uuid) to authenticated;
grant execute on function public.speed_duplicate(uuid, text) to authenticated;
revoke execute on function public.speed_preview(uuid) from anon;
revoke execute on function public.speed_reset(uuid) from anon;
revoke execute on function public.speed_duplicate(uuid, text) from anon;
