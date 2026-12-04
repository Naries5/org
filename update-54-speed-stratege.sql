-- ORG-Central — mise à jour 54 : speeds, épreuve « Le Stratège » (tribu contre tribu, 5 postes, un coffre).
-- À coller dans Supabase > SQL Editor > New query, puis "Run" (après les mises à jour 35 à 53).
--
-- Déroulé côté serveur, par tribu : camp de base (tous prêts) → répartition (2 min) → décompte (5 s) → course → coffre.
-- Les transitions se font à chaque appel des joueurs (ils interrogent le serveur toutes les secondes).

-- 1. Tables
create table if not exists public.speed_st_team (
  trial_id uuid not null references public.speed_trials(id) on delete cascade,
  team text not null default '',
  phase text not null default 'camp',          -- camp | repartition | course | open | time
  rep_end timestamptz,
  course_start timestamptz,
  lock_until timestamptz,
  opened_at timestamptz,
  bonus boolean not null default false,
  attempts integer not null default 0,
  primary key (trial_id, team)
);
create table if not exists public.speed_st_member (
  trial_id uuid not null references public.speed_trials(id) on delete cascade,
  player_id uuid not null references public.speed_players(id) on delete cascade,
  team text not null default '',
  ready boolean not null default false,
  pick text,              -- poste choisi, 'random' ou null
  station text,           -- poste attribué
  primary key (trial_id, player_id)
);
create table if not exists public.speed_st_done (
  trial_id uuid not null references public.speed_trials(id) on delete cascade,
  team text not null default '',
  station text not null,
  player_id uuid references public.speed_players(id) on delete set null,
  done_at timestamptz not null default clock_timestamp(),
  primary key (trial_id, team, station)
);
alter table public.speed_st_team enable row level security;
alter table public.speed_st_member enable row level security;
alter table public.speed_st_done enable row level security;
drop policy if exists "speed staff" on public.speed_st_team;
drop policy if exists "speed staff" on public.speed_st_member;
drop policy if exists "speed staff" on public.speed_st_done;
create policy "speed staff" on public.speed_st_team for all using ((select public.speed_is_staff())) with check ((select public.speed_is_staff()));
create policy "speed staff" on public.speed_st_member for all using ((select public.speed_is_staff())) with check ((select public.speed_is_staff()));
create policy "speed staff" on public.speed_st_done for all using ((select public.speed_is_staff())) with check ((select public.speed_is_staff()));

-- Remettre une épreuve en brouillon efface sa partie en cours
create or replace function public.speed_st_clear() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'draft' and old.status <> 'draft' then
    delete from public.speed_st_team where trial_id = new.id;
    delete from public.speed_st_member where trial_id = new.id;
    delete from public.speed_st_done where trial_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists speed_st_clear on public.speed_trials;
create trigger speed_st_clear after update of status on public.speed_trials
  for each row execute function public.speed_st_clear();

-- 2. Joueur + épreuve à partir du code
create or replace function public.speed_st_ctx(p_code text, p_trial uuid, out me public.speed_players, out t public.speed_trials)
language plpgsql security definer set search_path = public as $$
begin
  select * into me from public.speed_players where code = upper(trim(coalesce(p_code, '')));
  if not found then raise exception 'Code inconnu.'; end if;
  select * into t from public.speed_trials where id = p_trial and event_id = me.event_id;
  if not found or t.status <> 'live' then raise exception 'L’épreuve n’est pas en cours.'; end if;
  if t.type <> 'stratege' then raise exception 'Mauvaise épreuve.'; end if;
  if not (me.id = any(t.participants)) then raise exception 'Tu ne participes pas à cette épreuve.'; end if;
  -- Première fois : on inscrit les tribus et leurs membres (joueurs en vie au lancement)
  if not exists(select 1 from public.speed_st_member where trial_id = t.id) then
    insert into public.speed_st_member (trial_id, player_id, team)
    select t.id, p.id, coalesce(p.team, '') from public.speed_players p where p.id = any(t.participants)
    on conflict do nothing;
    insert into public.speed_st_team (trial_id, team)
    select distinct t.id, m.team from public.speed_st_member m where m.trial_id = t.id
    on conflict do nothing;
  end if;
end $$;

-- 3. Avance la partie d'une tribu (appelée à chaque action)
create or replace function public.speed_st_tick(p_trial uuid, p_team text) returns void
language plpgsql security definer set search_path = public as $$
declare
  tm public.speed_st_team;
  t public.speed_trials;
  n int; n_ready int; picked int; randoms int;
  free text[];
  m record;
  i int := 1;
begin
  select * into tm from public.speed_st_team where trial_id = p_trial and team = p_team for update;
  if not found then return; end if;
  select * into t from public.speed_trials where id = p_trial;
  select count(*), count(*) filter (where ready), count(*) filter (where pick is not null), count(*) filter (where pick = 'random')
    into n, n_ready, picked, randoms from public.speed_st_member where trial_id = p_trial and team = p_team;
  if tm.phase = 'camp' and n > 0 and n_ready = n then
    update public.speed_st_team set phase = 'repartition', rep_end = clock_timestamp() + interval '2 minutes'
    where trial_id = p_trial and team = p_team;
  elsif tm.phase = 'repartition' and (clock_timestamp() >= tm.rep_end or picked = n) then
    -- Postes choisis gardés ; les autres (aléatoire ou rien) tirés au hasard parmi les postes libres
    update public.speed_st_member set station = pick
    where trial_id = p_trial and team = p_team and pick is not null and pick <> 'random';
    free := array(select s from unnest(array['fil','sudoku','mot','meles','memory']) s
                  where s not in (select station from public.speed_st_member where trial_id = p_trial and team = p_team and station is not null)
                  order by random());
    for m in select player_id from public.speed_st_member where trial_id = p_trial and team = p_team and station is null order by random() loop
      exit when i > coalesce(array_length(free, 1), 0);
      update public.speed_st_member set station = free[i] where trial_id = p_trial and player_id = m.player_id;
      i := i + 1;
    end loop;
    update public.speed_st_team set phase = 'course', course_start = clock_timestamp() + interval '5 seconds', bonus = (randoms = n)
    where trial_id = p_trial and team = p_team;
  elsif tm.phase = 'course' and clock_timestamp() > tm.course_start + make_interval(mins => greatest(1, coalesce((t.config->>'minutes')::int, 20))) then
    update public.speed_st_team set phase = 'time' where trial_id = p_trial and team = p_team;
  end if;
end $$;

-- 4. État vu par un joueur
create or replace function public.speed_st_state(p_code text, p_trial uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c record;
  me_m public.speed_st_member;
  tm public.speed_st_team;
begin
  select * into c from public.speed_st_ctx(p_code, p_trial);
  select * into me_m from public.speed_st_member where trial_id = p_trial and player_id = (c.me).id;
  if not found then raise exception 'Tu n’es dans aucune tribu pour cette épreuve.'; end if;
  perform public.speed_st_tick(p_trial, me_m.team);
  select * into me_m from public.speed_st_member where trial_id = p_trial and player_id = (c.me).id;
  select * into tm from public.speed_st_team where trial_id = p_trial and team = me_m.team;
  return jsonb_build_object(
    'now', clock_timestamp(),
    'team', me_m.team, 'phase', tm.phase, 'rep_end', tm.rep_end, 'course_start', tm.course_start,
    'lock_until', tm.lock_until, 'opened_at', tm.opened_at, 'bonus', tm.bonus, 'attempts', tm.attempts,
    'me', jsonb_build_object('id', (c.me).id, 'ready', me_m.ready, 'pick', me_m.pick, 'station', me_m.station),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'ready', m.ready, 'pick', m.pick, 'station', m.station) order by p.name)
      from public.speed_st_member m join public.speed_players p on p.id = m.player_id where m.trial_id = p_trial and m.team = me_m.team), '[]'::jsonb),
    'done', coalesce((select jsonb_agg(jsonb_build_object('station', d.station, 'by', p.name, 'mine', d.player_id = (c.me).id) order by d.done_at)
      from public.speed_st_done d left join public.speed_players p on p.id = d.player_id where d.trial_id = p_trial and d.team = me_m.team), '[]'::jsonb),
    -- Indices : seulement ceux des postes que ce joueur a terminés
    'clues', coalesce((select jsonb_agg(jsonb_build_object('station', d.station, 'text', (c.t).config->'chest'->'clues'->>d.station) order by d.done_at)
      from public.speed_st_done d where d.trial_id = p_trial and d.team = me_m.team and d.player_id = (c.me).id), '[]'::jsonb),
    'others', coalesce((select jsonb_agg(jsonb_build_object('team', o.team, 'phase', o.phase,
        'clues', (select count(*) from public.speed_st_done d where d.trial_id = p_trial and d.team = o.team)) order by o.team)
      from public.speed_st_team o where o.trial_id = p_trial and o.team <> me_m.team), '[]'::jsonb));
end $$;

-- 5. Camp de base : prêt / pas prêt
create or replace function public.speed_st_ready(p_code text, p_trial uuid, p_ready boolean) returns void
language plpgsql security definer set search_path = public as $$
declare c record; m public.speed_st_member;
begin
  select * into c from public.speed_st_ctx(p_code, p_trial);
  select * into m from public.speed_st_member where trial_id = p_trial and player_id = (c.me).id;
  if not exists(select 1 from public.speed_st_team where trial_id = p_trial and team = m.team and phase = 'camp') then return; end if;
  update public.speed_st_member set ready = p_ready where trial_id = p_trial and player_id = (c.me).id;
  perform public.speed_st_tick(p_trial, m.team);
end $$;

-- 6. Répartition : choisir un poste, ou « random »
create or replace function public.speed_st_pick(p_code text, p_trial uuid, p_station text) returns void
language plpgsql security definer set search_path = public as $$
declare c record; m public.speed_st_member;
begin
  select * into c from public.speed_st_ctx(p_code, p_trial);
  select * into m from public.speed_st_member where trial_id = p_trial and player_id = (c.me).id;
  if not exists(select 1 from public.speed_st_team where trial_id = p_trial and team = m.team and phase = 'repartition') then
    raise exception 'La répartition est terminée.'; end if;
  if p_station is not null and p_station not in ('random','fil','sudoku','mot','meles','memory') then raise exception 'Poste inconnu.'; end if;
  if p_station is not null and p_station <> 'random' and exists(select 1 from public.speed_st_member
      where trial_id = p_trial and team = m.team and pick = p_station and player_id <> (c.me).id) then
    raise exception 'Ce poste est déjà pris.'; end if;
  update public.speed_st_member set pick = p_station where trial_id = p_trial and player_id = (c.me).id;
  perform public.speed_st_tick(p_trial, m.team);
end $$;

-- Le joueur peut jouer ce poste : c'est le sien, ou il a déjà terminé un poste (renfort), ou il n'en a pas
create or replace function public.speed_st_can(p_trial uuid, m public.speed_st_member, p_station text) returns boolean
language sql security definer set search_path = public as $$
  select m.station is null or m.station = p_station
    or exists(select 1 from public.speed_st_done d where d.trial_id = p_trial and d.player_id = m.player_id)
$$;

-- 7. Mot mystère : couleurs d'un essai (v = bien placée, j = mal placée, g = absente)
create or replace function public.speed_st_guess(p_code text, p_trial uuid, p_idx integer, p_guess text) returns text
language plpgsql security definer set search_path = public as $$
declare
  c record; m public.speed_st_member; tm public.speed_st_team;
  w text; g text; res text[]; left_ text[]; i int; k int;
begin
  select * into c from public.speed_st_ctx(p_code, p_trial);
  select * into m from public.speed_st_member where trial_id = p_trial and player_id = (c.me).id;
  select * into tm from public.speed_st_team where trial_id = p_trial and team = m.team;
  if tm.phase <> 'course' or clock_timestamp() < tm.course_start then raise exception 'La course n’a pas commencé.'; end if;
  if not public.speed_st_can(p_trial, m, 'mot') then raise exception 'Ce n’est pas ton poste.'; end if;
  w := lower((c.t).config->'stations'->'mot'->'words'->>p_idx);
  g := lower(coalesce(p_guess, ''));
  if w is null then raise exception 'Mot inconnu.'; end if;
  if length(g) <> length(w) then raise exception 'Le mot fait % lettres.', length(w); end if;
  res := array_fill('g'::text, array[length(w)]);
  left_ := array(select substr(w, x, 1) from generate_series(1, length(w)) x);
  for i in 1..length(w) loop
    if substr(g, i, 1) = substr(w, i, 1) then res[i] := 'v'; left_[i] := null; end if;
  end loop;
  for i in 1..length(w) loop
    if res[i] = 'g' then
      k := array_position(left_, substr(g, i, 1));
      if k is not null then res[i] := 'j'; left_[k] := null; end if;
    end if;
  end loop;
  return array_to_string(res, '');
end $$;

-- 8. Poste terminé : vérifié quand c'est possible, puis l'indice
create or replace function public.speed_st_done(p_code text, p_trial uuid, p_station text, p_answer jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare c record; m public.speed_st_member; tm public.speed_st_team; cfg jsonb;
begin
  select * into c from public.speed_st_ctx(p_code, p_trial);
  cfg := (c.t).config;
  select * into m from public.speed_st_member where trial_id = p_trial and player_id = (c.me).id;
  select * into tm from public.speed_st_team where trial_id = p_trial and team = m.team;
  if tm.phase not in ('course', 'open') or clock_timestamp() < tm.course_start then raise exception 'La course n’a pas commencé.'; end if;
  if p_station not in ('fil','sudoku','mot','meles','memory') then raise exception 'Poste inconnu.'; end if;
  if not public.speed_st_can(p_trial, m, p_station) then raise exception 'Ce n’est pas ton poste.'; end if;
  if p_station = 'sudoku' and (p_answer->'grids') is distinct from (cfg->'stations'->'sudoku'->'solutions') then
    raise exception 'La grille n’est pas encore juste.'; end if;
  if p_station = 'mot' and (select array_agg(lower(x) order by o) from jsonb_array_elements_text(p_answer->'words') with ordinality a(x, o))
      is distinct from (select array_agg(lower(x) order by o) from jsonb_array_elements_text(cfg->'stations'->'mot'->'words') with ordinality a(x, o)) then
    raise exception 'Mots incorrects.'; end if;
  insert into public.speed_st_done (trial_id, team, station, player_id) values (p_trial, m.team, p_station, (c.me).id)
  on conflict do nothing;
  -- L'indice va à celui qui a terminé le poste (si un coéquipier l'a fini avant, il le garde)
  if exists(select 1 from public.speed_st_done where trial_id = p_trial and team = m.team and station = p_station and player_id = (c.me).id) then
    return cfg->'chest'->'clues'->>p_station;
  end if;
  return null;
end $$;

-- 9. Le coffre : un mauvais code le bloque pour toute la tribu
create or replace function public.speed_st_chest(p_code text, p_trial uuid, p_order text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c record; m public.speed_st_member; tm public.speed_st_team; good text[];
begin
  select * into c from public.speed_st_ctx(p_code, p_trial);
  select * into m from public.speed_st_member where trial_id = p_trial and player_id = (c.me).id;
  perform public.speed_st_tick(p_trial, m.team);
  select * into tm from public.speed_st_team where trial_id = p_trial and team = m.team for update;
  if tm.phase = 'open' then return jsonb_build_object('ok', true); end if;
  if tm.phase <> 'course' or clock_timestamp() < tm.course_start then raise exception 'Le coffre n’est pas accessible.'; end if;
  if tm.lock_until is not null and tm.lock_until > clock_timestamp() then
    return jsonb_build_object('ok', false, 'lock_until', tm.lock_until); end if;
  good := array(select jsonb_array_elements_text((c.t).config->'chest'->'order'));
  if p_order = good then
    update public.speed_st_team set phase = 'open', opened_at = clock_timestamp(), attempts = attempts + 1 where trial_id = p_trial and team = m.team;
    return jsonb_build_object('ok', true);
  end if;
  update public.speed_st_team set attempts = attempts + 1,
    lock_until = clock_timestamp() + make_interval(secs => greatest(1, coalesce(((c.t).config->>'lock_s')::int, 10)))
  where trial_id = p_trial and team = m.team returning lock_until into tm.lock_until;
  return jsonb_build_object('ok', false, 'lock_until', tm.lock_until);
end $$;

-- 10. Admin : faire avancer une tribu bloquée (joueur absent au camp, répartition trop longue)
create or replace function public.speed_st_force(p_trial uuid, p_team text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.speed_is_staff() then raise exception 'Réservé aux admins.'; end if;
  update public.speed_st_team set
    phase = case when phase = 'camp' then 'repartition' else phase end,
    rep_end = case when phase = 'camp' then clock_timestamp() + interval '2 minutes' when phase = 'repartition' then clock_timestamp() else rep_end end
  where trial_id = p_trial and team = p_team;
  perform public.speed_st_tick(p_trial, p_team);
end $$;

-- 11. Droits
revoke all on function public.speed_st_ctx(text, uuid) from public;
revoke all on function public.speed_st_tick(uuid, text) from public;
revoke all on function public.speed_st_can(uuid, public.speed_st_member, text) from public;
revoke execute on function public.speed_st_ctx(text, uuid) from anon, authenticated;
revoke execute on function public.speed_st_tick(uuid, text) from anon, authenticated;
revoke execute on function public.speed_st_can(uuid, public.speed_st_member, text) from anon, authenticated;
revoke all on function public.speed_st_state(text, uuid) from public;
revoke all on function public.speed_st_ready(text, uuid, boolean) from public;
revoke all on function public.speed_st_pick(text, uuid, text) from public;
revoke all on function public.speed_st_guess(text, uuid, integer, text) from public;
revoke all on function public.speed_st_done(text, uuid, text, jsonb) from public;
revoke all on function public.speed_st_chest(text, uuid, text[]) from public;
grant execute on function public.speed_st_state(text, uuid) to anon, authenticated;
grant execute on function public.speed_st_ready(text, uuid, boolean) to anon, authenticated;
grant execute on function public.speed_st_pick(text, uuid, text) to anon, authenticated;
grant execute on function public.speed_st_guess(text, uuid, integer, text) to anon, authenticated;
grant execute on function public.speed_st_done(text, uuid, text, jsonb) to anon, authenticated;
grant execute on function public.speed_st_chest(text, uuid, text[]) to anon, authenticated;
revoke all on function public.speed_st_force(uuid, text) from public;
grant execute on function public.speed_st_force(uuid, text) to authenticated;
revoke execute on function public.speed_st_force(uuid, text) from anon;
