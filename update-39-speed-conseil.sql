-- ORG-Central — mise à jour 39 : speeds, déroulé (phases) et conseils (votes, bulletins, dépouillement)
-- À coller dans Supabase > SQL Editor > New query, puis "Run" (après les mises à jour 35 à 38).
-- Ne touche qu'aux tables speed_*.

-- 1. Déroulé de la speed : la phase que voient les joueurs
alter table public.speed_events add column if not exists phase text not null default 'pregame';
alter table public.speed_events add column if not exists phase_data jsonb not null default '{}'::jsonb;  -- ex. { "ends_at": …, "eliminated": [ids] }
alter table public.speed_events add column if not exists round integer not null default 0;              -- numéro du conseil en cours
alter table public.speed_events drop constraint if exists speed_events_phase_check;
alter table public.speed_events add constraint speed_events_phase_check
  check (phase in ('pregame','trial','immunity','talk','vote','reveal','result'));

-- 2. Votes du conseil (un bulletin par votant et par conseil ; les votes en plus sont des bulletins sans votant)
create table if not exists public.speed_votes (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.speed_events(id) on delete cascade,
  round integer not null,
  team text,                                     -- conseil de l'équipe (vide après le merge)
  voter_id uuid references public.speed_players(id) on delete cascade,
  target_id uuid not null references public.speed_players(id) on delete cascade,
  ballot text,                                   -- nom écrit à la main (image PNG en data URL)
  kind text not null default 'vote' check (kind in ('vote','extra')),
  created_at timestamptz not null default now(),
  revealed_at timestamptz,
  reveal_order integer
);
create unique index if not exists speed_votes_one_per_voter on public.speed_votes(event_id, round, voter_id) where voter_id is not null;
create index if not exists speed_votes_round on public.speed_votes(event_id, round);

alter table public.speed_votes enable row level security;
drop policy if exists "speed staff" on public.speed_votes;
create policy "speed staff" on public.speed_votes for all using (public.speed_is_staff()) with check (public.speed_is_staff());

-- 3. Petit portrait public d'un joueur (pour les listes envoyées aux joueurs)
create or replace function public.speed_card(p public.speed_players) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'character', p.character, 'photo_v', p.photo_v,
    'character_v', coalesce((select c.photo_v from public.speed_characters c where c.name = p.character), 0),
    'status', p.status, 'team', p.team, 'immune', p.immune, 'extra_votes', p.extra_votes)
$$;

-- 4. État de la page joueur (remplace la version de la mise à jour 38)
create or replace function public.speed_state(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.speed_players;
  ev public.speed_events;
  t  public.speed_trials;
  r  public.speed_trials;
  out_n integer;
  in_council boolean;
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
  -- Le conseil de ce joueur : son équipe (ou tout le monde après le merge)
  in_council := me.status = 'alive';

  return jsonb_build_object(
    'title', ev.title,
    'size', ev.size,
    'alive', greatest(ev.size - out_n, 0),
    'revealed', ev.cast_revealed,
    'starts_at', ev.starts_at,
    'now', clock_timestamp(),
    'phase', ev.phase,
    'round', ev.round,
    'ends_at', ev.phase_data->'ends_at',
    'started', ev.phase <> 'pregame'
               or exists(select 1 from public.speed_trials x where x.event_id = ev.id and x.status <> 'draft')
               or (ev.starts_at is not null and ev.starts_at <= clock_timestamp()),
    'me', public.speed_card(me),
    'roster', case when ev.cast_revealed then coalesce((
      select jsonb_agg(public.speed_card(p) order by p.team nulls last, p.created_at)
      from public.speed_players p where p.event_id = ev.id), '[]'::jsonb) end,
    'trial', case when t.id is not null and me.id = any(t.participants) then jsonb_build_object(
      'id', t.id, 'title', t.title, 'type', t.type, 'config', t.public_config, 'started_at', t.started_at,
      'submitted', exists(select 1 from public.speed_submissions s where s.trial_id = t.id and s.player_id = me.id)) end,
    'results', case when r.id is not null then jsonb_build_object(
      'id', r.id, 'title', r.title, 'count', jsonb_array_length(coalesce(r.results, '[]'::jsonb)),
      'rows', case when ev.cast_revealed then r.results else coalesce((
        select jsonb_agg(x) from jsonb_array_elements(coalesce(r.results, '[]'::jsonb)) x where x->>'id' = me.id::text), '[]'::jsonb) end) end,
    -- Immunisés (de l'annonce jusqu'au dépouillement)
    'immune_list', case when ev.phase in ('immunity','talk','vote','reveal') then coalesce((
      select jsonb_agg(public.speed_card(p) order by p.team nulls last, p.created_at)
      from public.speed_players p where p.event_id = ev.id and p.status = 'alive' and p.immune), '[]'::jsonb) end,
    -- Vote : contre qui ce joueur peut voter, et s'il a déjà voté
    'vote', case when ev.phase = 'vote' and in_council then jsonb_build_object(
      'voted', exists(select 1 from public.speed_votes v where v.event_id = ev.id and v.round = ev.round and v.voter_id = me.id),
      'target', (select public.speed_card(p) from public.speed_votes v join public.speed_players p on p.id = v.target_id
                 where v.event_id = ev.id and v.round = ev.round and v.voter_id = me.id),
      'candidates', coalesce((
        select jsonb_agg(public.speed_card(p) order by p.created_at) from public.speed_players p
        where p.event_id = ev.id and p.status = 'alive' and not p.immune and p.id <> me.id
          and (me.team is null or p.team is not distinct from me.team)), '[]'::jsonb)) end,
    -- Dépouillement : bulletins révélés du conseil de ce joueur (jamais qui a voté)
    'reveal', case when ev.phase in ('reveal','result') then jsonb_build_object(
      'team', me.team,
      'total', (select count(*) from public.speed_votes v where v.event_id = ev.id and v.round = ev.round
                and v.team is not distinct from me.team),
      'ballots', coalesce((
        select jsonb_agg(jsonb_build_object('id', v.id, 'order', v.reveal_order, 'kind', v.kind, 'target', public.speed_card(p)) order by v.reveal_order)
        from public.speed_votes v join public.speed_players p on p.id = v.target_id
        where v.event_id = ev.id and v.round = ev.round and v.team is not distinct from me.team and v.revealed_at is not null), '[]'::jsonb)) end,
    -- Résultat : éliminés de ce conseil
    'eliminated_now', case when ev.phase = 'result' then coalesce((
      select jsonb_agg(public.speed_card(p)) from public.speed_players p
      where p.event_id = ev.id and p.id::text in (select jsonb_array_elements_text(coalesce(ev.phase_data->'eliminated', '[]'::jsonb)))), '[]'::jsonb) end
  );
end $$;

-- 5. Voter (une fois par conseil). Le bulletin est le nom écrit à la main.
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

-- 6. Image d'un bulletin révélé du même conseil.
create or replace function public.speed_ballot(p_code text, p_vote uuid) returns text
language sql stable security definer set search_path = public as $$
  select v.ballot from public.speed_votes v
  join public.speed_players me on me.event_id = v.event_id
  where me.code = upper(trim(coalesce(p_code, ''))) and v.id = p_vote and v.revealed_at is not null
$$;

-- 7. Admin : changer de phase.
--    'vote'   : ouvre un nouveau conseil (numéro + 1) si le vote n'était pas déjà ouvert.
--    'talk'   : temps de parole de p_minutes minutes.
--    'reveal' : ferme le vote et ajoute les votes en plus comme bulletins.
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
  end if;
  update public.speed_events set phase = p_phase where id = ev.id;
end $$;

-- 8. Admin : révéler (ou recacher) un bulletin.
create or replace function public.speed_reveal(p_vote uuid, p_show boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare
  v public.speed_votes;
begin
  if not public.speed_is_staff() then raise exception 'Réservé aux admins.'; end if;
  select * into v from public.speed_votes where id = p_vote for update;
  if not found then raise exception 'Bulletin introuvable.'; end if;
  if p_show and v.revealed_at is null then
    update public.speed_votes set revealed_at = clock_timestamp(), reveal_order = coalesce((
      select max(reveal_order) from public.speed_votes
      where event_id = v.event_id and round = v.round and team is not distinct from v.team), 0) + 1
    where id = v.id;
  elsif not p_show then
    update public.speed_votes set revealed_at = null, reveal_order = null where id = v.id;
  end if;
end $$;

-- 9. Droits
revoke all on function public.speed_card(public.speed_players) from public;
revoke all on function public.speed_vote(text, uuid, text) from public;
revoke all on function public.speed_ballot(text, uuid) from public;
revoke all on function public.speed_set_phase(uuid, text, integer) from public;
revoke all on function public.speed_reveal(uuid, boolean) from public;
grant execute on function public.speed_state(text) to anon, authenticated;
grant execute on function public.speed_vote(text, uuid, text) to anon, authenticated;
grant execute on function public.speed_ballot(text, uuid) to anon, authenticated;
grant execute on function public.speed_set_phase(uuid, text, integer) to authenticated;
grant execute on function public.speed_reveal(uuid, boolean) to authenticated;
revoke execute on function public.speed_set_phase(uuid, text, integer) from anon;
revoke execute on function public.speed_reveal(uuid, boolean) from anon;
revoke execute on function public.speed_card(public.speed_players) from anon, authenticated;
