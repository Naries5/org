-- ORG-Central — mise à jour 35 : speeds (pages /speed et /speed/admin)
-- À coller dans Supabase > SQL Editor > New query, puis "Run".
-- Crée 4 tables vides (préfixe speed_) et leurs fonctions. Ne touche à rien d'autre.
--
-- Sécurité :
--   - Les tables ne sont lisibles et modifiables QUE par les admins et le propriétaire du site.
--   - Les joueurs n'ont pas de compte : ils passent par 3 fonctions qui vérifient leur code
--     (speed_state, speed_photo, speed_submit). Ils ne voient jamais les solutions des épreuves.

-- 1. Tables ---------------------------------------------------------------

create table if not exists public.speed_events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.speed_players (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.speed_events(id) on delete cascade,
  name text not null,                              -- pseudo Discord
  character text not null default '',              -- personnage incarné
  photo text,                                      -- image carrée en data URL (~40 Ko)
  photo_v integer not null default 0,              -- change à chaque nouvelle photo (0 = pas de photo)
  code text not null unique,                       -- code de connexion du joueur
  status text not null default 'alive' check (status in ('alive','eliminated')),
  created_at timestamptz not null default now()
);

create table if not exists public.speed_trials (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.speed_events(id) on delete cascade,
  title text not null,
  type text not null,
  config jsonb not null default '{}'::jsonb,         -- avec les solutions : admins seulement
  public_config jsonb not null default '{}'::jsonb,  -- ce que reçoivent les joueurs
  status text not null default 'draft' check (status in ('draft','live','closed','published')),
  participants uuid[] not null default '{}',         -- joueurs en vie au lancement
  started_at timestamptz,
  ended_at timestamptz,
  published_at timestamptz,
  results jsonb,                                     -- classement publié (copie figée)
  created_at timestamptz not null default now()
);
-- Une seule épreuve en cours par speed
create unique index if not exists speed_trials_one_live on public.speed_trials(event_id) where status = 'live';

create table if not exists public.speed_submissions (
  trial_id uuid not null references public.speed_trials(id) on delete cascade,
  player_id uuid not null references public.speed_players(id) on delete cascade,
  answer jsonb,
  submitted_at timestamptz not null default now(),
  time_ms integer,                                   -- temps depuis le lancement de l'épreuve
  primary key (trial_id, player_id)
);

create index if not exists speed_players_event on public.speed_players(event_id);
create index if not exists speed_trials_event on public.speed_trials(event_id);

-- 2. Qui gère les speeds : admins et propriétaire du site -------------------

create or replace function public.speed_is_staff() returns boolean
language sql stable security definer set search_path = public as
$$ select public.is_admin() or public.is_owner() $$;

alter table public.speed_events      enable row level security;
alter table public.speed_players     enable row level security;
alter table public.speed_trials      enable row level security;
alter table public.speed_submissions enable row level security;

drop policy if exists "speed staff" on public.speed_events;
drop policy if exists "speed staff" on public.speed_players;
drop policy if exists "speed staff" on public.speed_trials;
drop policy if exists "speed staff" on public.speed_submissions;
create policy "speed staff" on public.speed_events      for all using (public.speed_is_staff()) with check (public.speed_is_staff());
create policy "speed staff" on public.speed_players     for all using (public.speed_is_staff()) with check (public.speed_is_staff());
create policy "speed staff" on public.speed_trials      for all using (public.speed_is_staff()) with check (public.speed_is_staff());
create policy "speed staff" on public.speed_submissions for all using (public.speed_is_staff()) with check (public.speed_is_staff());

-- 3. Fonctions des joueurs (avec leur code) ---------------------------------

-- État de la page joueur. Renvoie null si le code est inconnu.
create or replace function public.speed_state(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.speed_players;
  ev public.speed_events;
  t  public.speed_trials;
  r  public.speed_trials;
begin
  select * into me from public.speed_players where code = upper(trim(coalesce(p_code, '')));
  if not found then
    perform pg_sleep(0.3);  -- freine les essais de codes au hasard
    return null;
  end if;
  select * into ev from public.speed_events where id = me.event_id;
  select * into t from public.speed_trials where event_id = ev.id and status = 'live' limit 1;
  select * into r from public.speed_trials where event_id = ev.id and status = 'published' order by published_at desc limit 1;
  return jsonb_build_object(
    'title', ev.title,
    'me', jsonb_build_object('id', me.id, 'name', me.name, 'character', me.character, 'photo_v', me.photo_v, 'status', me.status),
    'alive', (select count(*) from public.speed_players where event_id = ev.id and status = 'alive'),
    'total', (select count(*) from public.speed_players where event_id = ev.id),
    'roster', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'character', character, 'photo_v', photo_v, 'status', status) order by created_at)
      from public.speed_players where event_id = ev.id), '[]'::jsonb),
    'trial', case when t.id is not null and me.id = any(t.participants) then jsonb_build_object(
      'id', t.id, 'title', t.title, 'type', t.type, 'config', t.public_config, 'started_at', t.started_at,
      'submitted', exists(select 1 from public.speed_submissions s where s.trial_id = t.id and s.player_id = me.id)) end,
    'results', case when r.id is not null then jsonb_build_object('id', r.id, 'title', r.title, 'rows', r.results) end
  );
end $$;

-- Photo d'un participant de la même speed.
create or replace function public.speed_photo(p_code text, p_player uuid) returns text
language sql stable security definer set search_path = public as $$
  select p.photo from public.speed_players p
  join public.speed_players me on me.event_id = p.event_id
  where me.code = upper(trim(coalesce(p_code, ''))) and p.id = p_player
$$;

-- Envoi d'une réponse (une seule par épreuve). Le temps est mesuré par la base.
create or replace function public.speed_submit(p_code text, p_trial uuid, p_answer jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  me public.speed_players;
  t  public.speed_trials;
begin
  select * into me from public.speed_players where code = upper(trim(coalesce(p_code, '')));
  if not found then raise exception 'Code inconnu.'; end if;
  if me.status <> 'alive' then raise exception 'Tu as été éliminé(e).'; end if;
  select * into t from public.speed_trials where id = p_trial and event_id = me.event_id;
  if not found or t.status <> 'live' then raise exception 'Cette épreuve n’est plus ouverte.'; end if;
  if not (me.id = any(t.participants)) then raise exception 'Tu ne participes pas à cette épreuve.'; end if;
  if length(coalesce(p_answer::text, '')) > 20000 then raise exception 'Réponse trop longue.'; end if;
  insert into public.speed_submissions (trial_id, player_id, answer, time_ms)
  values (t.id, me.id, p_answer, round(extract(epoch from (clock_timestamp() - t.started_at)) * 1000)::integer)
  on conflict do nothing;
  if not found then raise exception 'Réponse déjà envoyée.'; end if;
end $$;

-- 4. Fonction admin : faire avancer une épreuve -------------------------------
-- p_action : 'launch' | 'close' | 'publish' (avec p_results) | 'unpublish' | 'reset'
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
    update public.speed_trials set status = 'draft', participants = '{}', started_at = null, ended_at = null,
      published_at = null, results = null where id = t.id;
  else
    raise exception 'Action inconnue.';
  end if;
end $$;

-- 5. Droits d'appel des fonctions -------------------------------------------
revoke all on function public.speed_state(text) from public;
revoke all on function public.speed_photo(text, uuid) from public;
revoke all on function public.speed_submit(text, uuid, jsonb) from public;
revoke all on function public.speed_trial_action(uuid, text, jsonb) from public;
revoke execute on function public.speed_trial_action(uuid, text, jsonb) from anon;
grant execute on function public.speed_state(text) to anon, authenticated;
grant execute on function public.speed_photo(text, uuid) to anon, authenticated;
grant execute on function public.speed_submit(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.speed_trial_action(uuid, text, jsonb) to authenticated;
grant execute on function public.speed_is_staff() to anon, authenticated;
