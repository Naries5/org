-- ORG-Central — mise à jour 59 : speeds, épreuve « Le Détective » (Cluedo à un meurtre commun).
-- À coller dans Supabase > SQL Editor > New query, puis "Run" (après les mises à jour 35 à 58).
--
-- Au lancement de l'enquête, le serveur tire un coupable, une arme et un lieu, et donne à chaque joueur
-- un suspect, une arme et un lieu qui ne sont PAS la solution (il y a exactement une carte de plus que de joueurs
-- par catégorie : tout peut se déduire en parlant). Chaque joueur ne voit que ses 3 cartes.
-- Jusqu'à la fin du temps, il peut changer sa réponse ; 3/3 = immunisé.

create table if not exists public.speed_cl (
  trial_id uuid primary key references public.speed_trials(id) on delete cascade,
  started_at timestamptz not null default clock_timestamp(),
  ends_at timestamptz not null,
  deck jsonb not null,        -- {s:[...], w:[...], r:[...]} cartes en jeu
  solution jsonb not null,    -- {s, w, r}
  hands jsonb not null        -- {player_id: {s, w, r}}
);
create table if not exists public.speed_cl_answer (
  trial_id uuid not null references public.speed_trials(id) on delete cascade,
  player_id uuid not null references public.speed_players(id) on delete cascade,
  s text, w text, r text,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (trial_id, player_id)
);
alter table public.speed_cl enable row level security;
alter table public.speed_cl_answer enable row level security;
drop policy if exists "speed staff" on public.speed_cl;
drop policy if exists "speed staff" on public.speed_cl_answer;
create policy "speed staff" on public.speed_cl for all using ((select public.speed_is_staff())) with check ((select public.speed_is_staff()));
create policy "speed staff" on public.speed_cl_answer for all using ((select public.speed_is_staff())) with check ((select public.speed_is_staff()));

create or replace function public.speed_cl_clear() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'draft' and old.status <> 'draft' then
    delete from public.speed_cl where trial_id = new.id;
    delete from public.speed_cl_answer where trial_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists speed_cl_clear on public.speed_trials;
create trigger speed_cl_clear after update of status on public.speed_trials
  for each row execute function public.speed_cl_clear();

create or replace function public.speed_cl_me(p_code text, p_trial uuid, out me public.speed_players, out t public.speed_trials)
language plpgsql security definer set search_path = public as $$
begin
  select * into me from public.speed_players where code = upper(trim(coalesce(p_code, '')));
  if not found then raise exception 'Code inconnu.'; end if;
  select * into t from public.speed_trials where id = p_trial and event_id = me.event_id;
  if not found or t.status <> 'live' then raise exception 'L’épreuve n’est pas en cours.'; end if;
  if t.type <> 'cluedo' then raise exception 'Mauvaise épreuve.'; end if;
  if not (me.id = any(t.participants)) then raise exception 'Tu ne participes pas à cette épreuve.'; end if;
end $$;

-- État vu par un joueur : ses 3 cartes, les cartes en jeu, sa réponse, le temps restant (jamais la solution ni les autres mains)
create or replace function public.speed_cl_state(p_code text, p_trial uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c record; g public.speed_cl; a public.speed_cl_answer;
begin
  select * into c from public.speed_cl_me(p_code, p_trial);
  select * into g from public.speed_cl where trial_id = p_trial;
  if not found then return jsonb_build_object('phase', 'lobby', 'now', clock_timestamp()); end if;
  select * into a from public.speed_cl_answer where trial_id = p_trial and player_id = (c.me).id;
  return jsonb_build_object(
    'phase', case when clock_timestamp() < g.ends_at then 'running' else 'done' end,
    'now', clock_timestamp(), 'ends_at', g.ends_at, 'deck', g.deck,
    'hand', g.hands->((c.me).id::text),
    'players', (select count(*) from jsonb_object_keys(g.hands)),
    'answer', case when a.player_id is null then null else jsonb_build_object('s', a.s, 'w', a.w, 'r', a.r) end,
    'solution', case when clock_timestamp() >= g.ends_at then g.solution end);
end $$;

-- Réponse (modifiable jusqu'à la fin du temps)
create or replace function public.speed_cl_answer(p_code text, p_trial uuid, p_s text, p_w text, p_r text) returns void
language plpgsql security definer set search_path = public as $$
declare c record; g public.speed_cl;
begin
  select * into c from public.speed_cl_me(p_code, p_trial);
  select * into g from public.speed_cl where trial_id = p_trial;
  if not found then raise exception 'L’enquête n’a pas commencé.'; end if;
  if clock_timestamp() >= g.ends_at then raise exception 'Le temps est écoulé.'; end if;
  if not (g.deck->'s' ? p_s and g.deck->'w' ? p_w and g.deck->'r' ? p_r) then raise exception 'Carte inconnue.'; end if;
  insert into public.speed_cl_answer (trial_id, player_id, s, w, r) values (p_trial, (c.me).id, p_s, p_w, p_r)
  on conflict (trial_id, player_id) do update set s = excluded.s, w = excluded.w, r = excluded.r, updated_at = clock_timestamp();
end $$;

-- Admin : lancer l'enquête (distribution des cartes) ; la terminer plus tôt
create or replace function public.speed_cl_admin(p_trial uuid, p_action text) returns void
language plpgsql security definer set search_path = public as $$
declare
  t public.speed_trials; ps uuid[]; n int; mins int;
  ss text[]; ww text[]; rr text[]; hands jsonb := '{}'::jsonb; i int;
begin
  if not public.speed_is_staff() then raise exception 'Réservé aux admins.'; end if;
  select * into t from public.speed_trials where id = p_trial;
  if not found or t.status <> 'live' then raise exception 'Lance d’abord l’épreuve.'; end if;
  if p_action = 'stop' then update public.speed_cl set ends_at = least(ends_at, clock_timestamp()) where trial_id = p_trial; return; end if;
  if p_action <> 'start' then raise exception 'Action inconnue.'; end if;
  if exists(select 1 from public.speed_cl where trial_id = p_trial) then return; end if;
  ps := array(select p.id from public.speed_players p where p.id = any(t.participants) and p.status = 'alive' order by random());
  n := coalesce(array_length(ps, 1), 0);
  if n < 2 then raise exception 'Il faut au moins 2 joueurs.'; end if;
  -- n + 1 cartes par catégorie : une pour la solution, une par joueur
  ss := array(select x from jsonb_array_elements_text(t.config->'suspects') x order by random() limit n + 1);
  ww := array(select x from jsonb_array_elements_text(t.config->'weapons') x order by random() limit n + 1);
  rr := array(select x from jsonb_array_elements_text(t.config->'rooms') x order by random() limit n + 1);
  if array_length(ss, 1) < n + 1 or array_length(ww, 1) < n + 1 or array_length(rr, 1) < n + 1 then
    raise exception 'Pas assez de cartes : il en faut % par catégorie pour % joueurs.', n + 1, n; end if;
  for i in 1..n loop
    hands := hands || jsonb_build_object(ps[i]::text, jsonb_build_object('s', ss[i + 1], 'w', ww[i + 1], 'r', rr[i + 1]));
  end loop;
  mins := greatest(1, coalesce((t.config->>'minutes')::int, 10));
  insert into public.speed_cl (trial_id, ends_at, deck, solution, hands)
  values (p_trial, clock_timestamp() + make_interval(mins => mins),
    jsonb_build_object('s', (select jsonb_agg(x order by x) from unnest(ss) x), 'w', (select jsonb_agg(x order by x) from unnest(ww) x), 'r', (select jsonb_agg(x order by x) from unnest(rr) x)),
    jsonb_build_object('s', ss[1], 'w', ww[1], 'r', rr[1]), hands);
end $$;

revoke all on function public.speed_cl_me(text, uuid) from public;
revoke execute on function public.speed_cl_me(text, uuid) from anon, authenticated;
revoke all on function public.speed_cl_state(text, uuid) from public;
revoke all on function public.speed_cl_answer(text, uuid, text, text, text) from public;
grant execute on function public.speed_cl_state(text, uuid) to anon, authenticated;
grant execute on function public.speed_cl_answer(text, uuid, text, text, text) to anon, authenticated;
revoke all on function public.speed_cl_admin(uuid, text) from public;
grant execute on function public.speed_cl_admin(uuid, text) to authenticated;
revoke execute on function public.speed_cl_admin(uuid, text) from anon;
