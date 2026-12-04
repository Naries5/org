-- ORG-Central — mise à jour 38 : speeds, équipes, immunités et votes en plus
-- À coller dans Supabase > SQL Editor > New query, puis "Run" (après les mises à jour 35 à 37).
-- Ne touche qu'aux tables speed_*.

alter table public.speed_players add column if not exists team text;                              -- équipe (vide après le merge)
alter table public.speed_players add column if not exists immune boolean not null default false;   -- immunisé pour le conseil en cours
alter table public.speed_players add column if not exists extra_votes integer not null default 0;  -- votes en plus au conseil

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
    'starts_at', ev.starts_at,
    'now', clock_timestamp(),
    'started', exists(select 1 from public.speed_trials x where x.event_id = ev.id and x.status <> 'draft')
               or (ev.starts_at is not null and ev.starts_at <= clock_timestamp()),
    'me', jsonb_build_object('id', me.id, 'name', me.name, 'character', me.character, 'photo_v', me.photo_v,
                             'character_v', coalesce(cv, 0), 'status', me.status,
                             'team', me.team, 'immune', me.immune, 'extra_votes', me.extra_votes),
    'roster', case when ev.cast_revealed then coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'character', p.character, 'photo_v', p.photo_v,
                                          'character_v', coalesce(c.photo_v, 0), 'status', p.status,
                                          'team', p.team, 'immune', p.immune, 'extra_votes', p.extra_votes) order by p.team nulls last, p.created_at)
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

grant execute on function public.speed_state(text) to anon, authenticated;
