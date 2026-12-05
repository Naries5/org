-- ORG-Central — mise à jour 45 : speeds, chaque joueur démarre l'épreuve quand il veut (bouton « Débuter l'épreuve »)
-- Le temps est compté à partir de son clic, pas du lancement par l'organisateur.
-- À coller dans Supabase > SQL Editor > New query, puis "Run" (après les mises à jour 35 à 44).

create table if not exists public.speed_trial_starts (
  trial_id uuid not null references public.speed_trials(id) on delete cascade,
  player_id uuid not null references public.speed_players(id) on delete cascade,
  started_at timestamptz not null default clock_timestamp(),
  primary key (trial_id, player_id)
);
alter table public.speed_trial_starts enable row level security;
drop policy if exists "speed staff" on public.speed_trial_starts;
create policy "speed staff" on public.speed_trial_starts for all using (public.speed_is_staff()) with check (public.speed_is_staff());

-- 1. Le joueur clique sur « Débuter l'épreuve » (une seule fois ; un second appel garde l'heure du premier)
create or replace function public.speed_trial_start(p_code text, p_trial uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  me public.speed_players;
  t  public.speed_trials;
  at timestamptz;
begin
  select * into me from public.speed_players where code = upper(trim(coalesce(p_code, '')));
  if not found then raise exception 'Code inconnu.'; end if;
  if me.status <> 'alive' then raise exception 'Tu as été éliminé(e).'; end if;
  select * into t from public.speed_trials where id = p_trial and event_id = me.event_id;
  if not found or t.status <> 'live' then raise exception 'Cette épreuve n’est pas ouverte.'; end if;
  if not (me.id = any(t.participants)) then raise exception 'Tu ne participes pas à cette épreuve.'; end if;
  insert into public.speed_trial_starts (trial_id, player_id) values (t.id, me.id) on conflict do nothing;
  select started_at into at from public.speed_trial_starts where trial_id = t.id and player_id = me.id;
  return at;
end $$;

-- 2. Envoi d'une réponse : temps depuis le départ du joueur (ou depuis le lancement s'il n'a pas cliqué)
create or replace function public.speed_submit(p_code text, p_trial uuid, p_answer jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  me public.speed_players;
  t  public.speed_trials;
  st timestamptz;
begin
  select * into me from public.speed_players where code = upper(trim(coalesce(p_code, '')));
  if not found then raise exception 'Code inconnu.'; end if;
  if me.status <> 'alive' then raise exception 'Tu as été éliminé(e).'; end if;
  select * into t from public.speed_trials where id = p_trial and event_id = me.event_id;
  if not found or t.status <> 'live' then raise exception 'Cette épreuve n’est plus ouverte.'; end if;
  if not (me.id = any(t.participants)) then raise exception 'Tu ne participes pas à cette épreuve.'; end if;
  if length(coalesce(p_answer::text, '')) > 20000 then raise exception 'Réponse trop longue.'; end if;
  select started_at into st from public.speed_trial_starts where trial_id = t.id and player_id = me.id;
  insert into public.speed_submissions (trial_id, player_id, answer, time_ms)
  values (t.id, me.id, p_answer, round(extract(epoch from (clock_timestamp() - coalesce(st, t.started_at))) * 1000)::integer)
  on conflict do nothing;
  if not found then raise exception 'Réponse déjà envoyée.'; end if;
end $$;

-- 3. Remettre une épreuve en brouillon efface aussi les départs
create or replace function public.speed_trial_action(p_trial uuid, p_action text, p_results jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  t public.speed_trials;
  alive uuid[];
begin
  if not public.speed_is_staff() then raise exception 'Réservé aux admins.'; end if;
  select * into t from public.speed_trials where id = p_trial for update;
  if not found then raise exception 'Épreuve introuvable.'; end if;
  if p_action = 'launch' then
    if t.status <> 'draft' then raise exception 'Seule une épreuve en brouillon peut être lancée.'; end if;
    if exists (select 1 from public.speed_trials where event_id = t.event_id and status = 'live') then
      raise exception 'Une épreuve est déjà en cours.'; end if;
    alive := array(select id from public.speed_players where event_id = t.event_id and status = 'alive' order by created_at);
    if coalesce(array_length(alive, 1), 0) = 0 then raise exception 'Aucun joueur en vie.'; end if;
    update public.speed_trials set status = 'live', started_at = clock_timestamp(), participants = alive where id = t.id;
  elsif p_action = 'close' then
    if t.status <> 'live' then raise exception 'Cette épreuve n’est pas en cours.'; end if;
    update public.speed_trials set status = 'closed', ended_at = clock_timestamp() where id = t.id;
  elsif p_action = 'publish' then
    if t.status <> 'closed' then raise exception 'Termine l’épreuve avant de publier.'; end if;
    update public.speed_trials set status = 'published', published_at = clock_timestamp(), results = coalesce(p_results, '[]'::jsonb) where id = t.id;
  elsif p_action = 'unpublish' then
    if t.status <> 'published' then raise exception 'Classement non publié.'; end if;
    update public.speed_trials set status = 'closed' where id = t.id;
  elsif p_action = 'reset' then
    delete from public.speed_submissions where trial_id = t.id;
    delete from public.speed_trial_starts where trial_id = t.id;
    update public.speed_trials set status = 'draft', participants = '{}', started_at = null, ended_at = null,
      published_at = null, results = null where id = t.id;
  else
    raise exception 'Action inconnue.';
  end if;
end $$;

-- 4. Remise à zéro de la partie : efface aussi les départs
create or replace function public.speed_reset(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.speed_is_staff() then raise exception 'Réservé aux admins.'; end if;
  delete from public.speed_votes where event_id = p_event;
  delete from public.speed_trial_starts where trial_id in (select id from public.speed_trials where event_id = p_event);
  delete from public.speed_submissions where trial_id in (select id from public.speed_trials where event_id = p_event);
  update public.speed_trials set status = 'draft', participants = '{}', started_at = null, ended_at = null, published_at = null, results = null
  where event_id = p_event;
  update public.speed_players set status = 'alive', team = null, immune = false, extra_votes = 0,
    revealed = false, reveal_order = null, shuffle_order = null
  where event_id = p_event;
  update public.speed_events set tour = 0, phase = 'pregame', phase_data = '{}'::jsonb, round = 0, cast_revealed = false
  where id = p_event;
end $$;

-- 5. État de la page joueur : ajoute « my_start » (heure à laquelle le joueur a débuté l'épreuve)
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
      'my_start', (select st.started_at from public.speed_trial_starts st where st.trial_id = t.id and st.player_id = me.id),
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




-- 6. Droits
revoke all on function public.speed_trial_start(text, uuid) from public;
grant execute on function public.speed_trial_start(text, uuid) to anon, authenticated;
grant execute on function public.speed_submit(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.speed_state(text, boolean) to anon, authenticated;
revoke all on function public.speed_trial_action(uuid, text, jsonb) from public;
grant execute on function public.speed_trial_action(uuid, text, jsonb) to authenticated;
revoke execute on function public.speed_trial_action(uuid, text, jsonb) from anon;
revoke all on function public.speed_reset(uuid) from public;
grant execute on function public.speed_reset(uuid) to authenticated;
revoke execute on function public.speed_reset(uuid) from anon;
