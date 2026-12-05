-- ORG-Central — mise à jour 58 : speeds, épreuve « Le maître du temps » (chrono caché à tour de rôle).
-- À coller dans Supabase > SQL Editor > New query, puis "Run" (après les mises à jour 35 à 57).
--
-- Un chrono que personne ne voit. À son tour, chaque joueur le lance puis l'arrête ; le suivant repart du temps atteint.
-- Celui qui fait passer le chrono au-delà de 10 secondes est éliminé de l'épreuve ; le chrono repart à 0 pour les autres,
-- dans un nouvel ordre tiré au hasard. Le dernier en jeu gagne. Les temps sont pris par le serveur.

create table if not exists public.speed_ch (
  trial_id uuid primary key references public.speed_trials(id) on delete cascade,
  phase text not null default 'wait',      -- wait (au tour de quelqu'un) | running (chrono lancé) | done
  round integer not null default 1,
  alive uuid[] not null default '{}',
  "order" uuid[] not null default '{}',
  turn integer not null default 0,
  total_ms integer not null default 0,
  started_at timestamptz,
  turn_since timestamptz not null default now(),
  out jsonb not null default '[]'::jsonb,  -- [{id, ms, round}] dans l'ordre d'élimination
  winner uuid,
  last jsonb
);
alter table public.speed_ch enable row level security;
drop policy if exists "speed staff" on public.speed_ch;
create policy "speed staff" on public.speed_ch for all using ((select public.speed_is_staff())) with check ((select public.speed_is_staff()));

create or replace function public.speed_ch_clear() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'draft' and old.status <> 'draft' then delete from public.speed_ch where trial_id = new.id; end if;
  return new;
end $$;
drop trigger if exists speed_ch_clear on public.speed_trials;
create trigger speed_ch_clear after update of status on public.speed_trials
  for each row execute function public.speed_ch_clear();

-- Élimine un joueur de l'épreuve ; nouvelle manche (chrono à 0, nouvel ordre) ou fin de partie
create or replace function public.speed_ch_bust(p_trial uuid, p_player uuid, p_ms integer, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare c public.speed_ch; rest uuid[];
begin
  select * into c from public.speed_ch where trial_id = p_trial for update;
  rest := array_remove(c.alive, p_player);
  update public.speed_ch set
    out = out || jsonb_build_array(jsonb_build_object('id', p_player, 'ms', p_ms, 'round', c.round, 'reason', p_reason)),
    alive = rest,
    last = jsonb_build_object('type', p_reason, 'id', p_player, 'ms', p_ms, 'at', clock_timestamp()),
    started_at = null, total_ms = 0, turn = 0, turn_since = clock_timestamp(),
    round = case when coalesce(array_length(rest, 1), 0) > 1 then c.round + 1 else c.round end,
    "order" = array(select x from unnest(rest) x order by random()),
    phase = case when coalesce(array_length(rest, 1), 0) > 1 then 'wait' else 'done' end,
    winner = case when coalesce(array_length(rest, 1), 0) = 1 then rest[1] else null end
  where trial_id = p_trial;
end $$;

-- Tour suivant (même ordre tant que personne ne saute)
create or replace function public.speed_ch_next(p_trial uuid, p_last jsonb) returns void
language sql security definer set search_path = public as $$
  update public.speed_ch set phase = 'wait', started_at = null, last = p_last, turn_since = clock_timestamp(),
    turn = case when turn + 1 >= coalesce(array_length("order", 1), 1) then 0 else turn + 1 end
  where trial_id = p_trial;
$$;

-- Chrono laissé tourner au-delà de 10 s : le joueur saute, même sans avoir cliqué
create or replace function public.speed_ch_tick(p_trial uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c public.speed_ch; v integer;
begin
  select * into c from public.speed_ch where trial_id = p_trial for update;
  if not found or c.phase <> 'running' then return; end if;
  v := c.total_ms + round(extract(epoch from (clock_timestamp() - c.started_at)) * 1000)::int;
  if v > 10000 then perform public.speed_ch_bust(p_trial, c."order"[c.turn + 1], v, 'bust'); end if;
end $$;

create or replace function public.speed_ch_me(p_code text, p_trial uuid) returns public.speed_players
language plpgsql security definer set search_path = public as $$
declare me public.speed_players; t public.speed_trials;
begin
  select * into me from public.speed_players where code = upper(trim(coalesce(p_code, '')));
  if not found then raise exception 'Code inconnu.'; end if;
  select * into t from public.speed_trials where id = p_trial and event_id = me.event_id;
  if not found or t.status <> 'live' then raise exception 'L’épreuve n’est pas en cours.'; end if;
  if t.type <> 'chrono' then raise exception 'Mauvaise épreuve.'; end if;
  if not (me.id = any(t.participants)) then raise exception 'Tu ne participes pas à cette épreuve.'; end if;
  return me;
end $$;

-- État vu par un joueur (le temps du chrono n'est jamais envoyé, sauf celui d'un joueur qui a sauté)
create or replace function public.speed_ch_state(p_code text, p_trial uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me public.speed_players; c public.speed_ch;
begin
  me := public.speed_ch_me(p_code, p_trial);
  perform public.speed_ch_tick(p_trial);
  select * into c from public.speed_ch where trial_id = p_trial;
  if not found then return jsonb_build_object('phase', 'lobby', 'me', me.id); end if;
  return jsonb_build_object(
    'now', clock_timestamp(), 'phase', c.phase, 'round', c.round, 'me', me.id, 'turn', c."order"[c.turn + 1],
    'order', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by o.i)
      from unnest(c."order") with ordinality as o(id, i) join public.speed_players p on p.id = o.id), '[]'::jsonb),
    'out', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'ms', (x->>'ms')::int, 'reason', x->>'reason') order by o.i)
      from jsonb_array_elements(c.out) with ordinality as o(x, i) join public.speed_players p on p.id::text = x->>'id'), '[]'::jsonb),
    'winner', (select jsonb_build_object('id', p.id, 'name', p.name) from public.speed_players p where p.id = c.winner),
    'last', case when c.last is null then null else c.last - case when c.last->>'type' = 'stop' then 'ms' else '' end
      || jsonb_build_object('name', (select name from public.speed_players where id::text = c.last->>'id')) end);
end $$;

-- À mon tour : lancer, puis arrêter le chrono
create or replace function public.speed_ch_go(p_code text, p_trial uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me public.speed_players; c public.speed_ch; add_ms integer;
begin
  me := public.speed_ch_me(p_code, p_trial);
  select * into c from public.speed_ch where trial_id = p_trial for update;
  -- Mon chrono tourne : on l'arrête (et je saute si on a dépassé 10 s) avant toute autre vérification
  if not (found and c.phase = 'running' and c."order"[c.turn + 1] = me.id) then
    perform public.speed_ch_tick(p_trial);
    select * into c from public.speed_ch where trial_id = p_trial for update;
  end if;
  if not found or c.phase = 'done' then raise exception 'La partie n’est pas en cours.'; end if;
  if c."order"[c.turn + 1] is distinct from me.id then raise exception 'Ce n’est pas ton tour.'; end if;
  if c.phase = 'wait' then
    update public.speed_ch set phase = 'running', started_at = clock_timestamp() where trial_id = p_trial;
  else
    add_ms := round(extract(epoch from (clock_timestamp() - c.started_at)) * 1000)::int;
    if c.total_ms + add_ms > 10000 then perform public.speed_ch_bust(p_trial, me.id, c.total_ms + add_ms, 'bust');
    else
      update public.speed_ch set total_ms = c.total_ms + add_ms where trial_id = p_trial;
      perform public.speed_ch_next(p_trial, jsonb_build_object('type', 'stop', 'id', me.id, 'ms', add_ms, 'at', clock_timestamp()));
    end if;
  end if;
end $$;

-- Admin : commencer la partie, passer le joueur dont c'est le tour, l'éliminer de l'épreuve
create or replace function public.speed_ch_admin(p_trial uuid, p_action text) returns void
language plpgsql security definer set search_path = public as $$
declare t public.speed_trials; c public.speed_ch; who uuid;
begin
  if not public.speed_is_staff() then raise exception 'Réservé aux admins.'; end if;
  select * into t from public.speed_trials where id = p_trial;
  if not found or t.status <> 'live' then raise exception 'Lance d’abord l’épreuve.'; end if;
  if p_action = 'start' then
    insert into public.speed_ch (trial_id, alive, "order")
    select t.id, array(select p.id from public.speed_players p where p.id = any(t.participants) and p.status = 'alive'),
                 array(select p.id from public.speed_players p where p.id = any(t.participants) and p.status = 'alive' order by random())
    on conflict (trial_id) do nothing;
    return;
  end if;
  perform public.speed_ch_tick(p_trial);
  select * into c from public.speed_ch where trial_id = p_trial for update;
  if not found or c.phase = 'done' then raise exception 'La partie n’est pas en cours.'; end if;
  who := c."order"[c.turn + 1];
  if p_action = 'skip' then
    perform public.speed_ch_next(p_trial, jsonb_build_object('type', 'skip', 'id', who, 'at', clock_timestamp()));
  elsif p_action = 'out' then
    perform public.speed_ch_bust(p_trial, who, null, 'out');
  else raise exception 'Action inconnue.'; end if;
end $$;

revoke all on function public.speed_ch_bust(uuid, uuid, integer, text) from public;
revoke all on function public.speed_ch_next(uuid, jsonb) from public;
revoke all on function public.speed_ch_tick(uuid) from public;
revoke all on function public.speed_ch_me(text, uuid) from public;
revoke execute on function public.speed_ch_bust(uuid, uuid, integer, text) from anon, authenticated;
revoke execute on function public.speed_ch_next(uuid, jsonb) from anon, authenticated;
revoke execute on function public.speed_ch_tick(uuid) from anon, authenticated;
revoke execute on function public.speed_ch_me(text, uuid) from anon, authenticated;
revoke all on function public.speed_ch_state(text, uuid) from public;
revoke all on function public.speed_ch_go(text, uuid) from public;
grant execute on function public.speed_ch_state(text, uuid) to anon, authenticated;
grant execute on function public.speed_ch_go(text, uuid) to anon, authenticated;
revoke all on function public.speed_ch_admin(uuid, text) from public;
grant execute on function public.speed_ch_admin(uuid, text) to authenticated;
revoke execute on function public.speed_ch_admin(uuid, text) from anon;
