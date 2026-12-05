-- ORG-Central — mise à jour 36 : speeds, cast caché, nombre de places, images des personnages
-- À coller dans Supabase > SQL Editor > New query, puis "Run" (après la mise à jour 35).
-- Ne touche qu'aux tables speed_*.

-- 1. Réglages de chaque speed
alter table public.speed_events add column if not exists size integer not null default 16;            -- F16 au départ
alter table public.speed_events add column if not exists cast_revealed boolean not null default false; -- les joueurs voient-ils le cast ?

-- 2. Images des personnages (une par nom, réutilisée d'une speed à l'autre)
create table if not exists public.speed_characters (
  name text primary key,
  photo text not null,            -- image en data URL
  photo_v integer not null default 1,
  updated_at timestamptz not null default now()
);
alter table public.speed_characters enable row level security;
drop policy if exists "speed staff" on public.speed_characters;
create policy "speed staff" on public.speed_characters for all using (public.speed_is_staff()) with check (public.speed_is_staff());

-- 3. État de la page joueur
--    F = nombre de places - joueurs éliminés (F16 même si un seul joueur est inscrit).
--    Tant que le cast n'est pas révélé : pas de liste des joueurs, et seulement sa propre ligne du classement.
create or replace function public.speed_state(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.speed_players;
  ev public.speed_events;
  t  public.speed_trials;
  r  public.speed_trials;
  out_n integer;
  cv integer;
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
  select photo_v into cv from public.speed_characters where name = me.character;
  return jsonb_build_object(
    'title', ev.title,
    'size', ev.size,
    'alive', greatest(ev.size - out_n, 0),
    'revealed', ev.cast_revealed,
    'me', jsonb_build_object('id', me.id, 'name', me.name, 'character', me.character, 'photo_v', me.photo_v,
                             'character_v', coalesce(cv, 0), 'status', me.status),
    'roster', case when ev.cast_revealed then coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'character', p.character, 'photo_v', p.photo_v,
                                          'character_v', coalesce(c.photo_v, 0), 'status', p.status) order by p.created_at)
      from public.speed_players p left join public.speed_characters c on c.name = p.character
      where p.event_id = ev.id), '[]'::jsonb) end,
    'trial', case when t.id is not null and me.id = any(t.participants) then jsonb_build_object(
      'id', t.id, 'title', t.title, 'type', t.type, 'config', t.public_config, 'started_at', t.started_at,
      'submitted', exists(select 1 from public.speed_submissions s where s.trial_id = t.id and s.player_id = me.id)) end,
    'results', case when r.id is not null then jsonb_build_object(
      'id', r.id, 'title', r.title, 'count', jsonb_array_length(coalesce(r.results, '[]'::jsonb)),
      'rows', case when ev.cast_revealed then r.results else coalesce((
        select jsonb_agg(x) from jsonb_array_elements(coalesce(r.results, '[]'::jsonb)) x where x->>'id' = me.id::text), '[]'::jsonb) end) end
  );
end $$;

-- 4. Photo d'un joueur : la sienne, ou celles des autres une fois le cast révélé.
create or replace function public.speed_photo(p_code text, p_player uuid) returns text
language sql stable security definer set search_path = public as $$
  select p.photo from public.speed_players p
  join public.speed_players me on me.event_id = p.event_id
  join public.speed_events ev on ev.id = me.event_id
  where me.code = upper(trim(coalesce(p_code, ''))) and p.id = p_player
    and (p.id = me.id or ev.cast_revealed)
$$;

-- 5. Image d'un personnage : le sien, ou ceux de la speed une fois le cast révélé.
create or replace function public.speed_character_photo(p_code text, p_name text) returns text
language sql stable security definer set search_path = public as $$
  select c.photo from public.speed_characters c
  join public.speed_players me on me.code = upper(trim(coalesce(p_code, '')))
  join public.speed_events ev on ev.id = me.event_id
  where c.name = p_name
    and (me.character = p_name
         or (ev.cast_revealed and exists(select 1 from public.speed_players p where p.event_id = ev.id and p.character = p_name)))
$$;

revoke all on function public.speed_character_photo(text, text) from public;
grant execute on function public.speed_character_photo(text, text) to anon, authenticated;
grant execute on function public.speed_state(text) to anon, authenticated;
grant execute on function public.speed_photo(text, uuid) to anon, authenticated;
