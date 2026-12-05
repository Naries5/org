-- ORG-Central — mise à jour 57 : speeds, sorties de page pendant une épreuve (onglet ou application quittés).
-- À coller dans Supabase > SQL Editor > New query, puis "Run" (après les mises à jour 35 à 56).

create table if not exists public.speed_away (
  trial_id uuid not null references public.speed_trials(id) on delete cascade,
  player_id uuid not null references public.speed_players(id) on delete cascade,
  exits integer not null default 0,
  away_ms bigint not null default 0,
  primary key (trial_id, player_id)
);
alter table public.speed_away enable row level security;
drop policy if exists "speed staff" on public.speed_away;
create policy "speed staff" on public.speed_away for all using ((select public.speed_is_staff())) with check ((select public.speed_is_staff()));

-- Remettre l'épreuve en brouillon efface les sorties
create or replace function public.speed_away_clear() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'draft' and old.status <> 'draft' then delete from public.speed_away where trial_id = new.id; end if;
  return new;
end $$;
drop trigger if exists speed_away_clear on public.speed_trials;
create trigger speed_away_clear after update of status on public.speed_trials
  for each row execute function public.speed_away_clear();

-- Le joueur signale une sortie (durée en millisecondes) pendant une épreuve en cours qu'il a commencée
create or replace function public.speed_away(p_code text, p_trial uuid, p_ms integer) returns void
language plpgsql security definer set search_path = public as $$
declare me public.speed_players; t public.speed_trials;
begin
  select * into me from public.speed_players where code = upper(trim(coalesce(p_code, '')));
  if not found then return; end if;
  select * into t from public.speed_trials where id = p_trial and event_id = me.event_id;
  if not found or t.status <> 'live' or not (me.id = any(t.participants)) then return; end if;
  if not exists(select 1 from public.speed_trial_starts where trial_id = t.id and player_id = me.id) then return; end if;
  insert into public.speed_away (trial_id, player_id, exits, away_ms)
  values (t.id, me.id, 1, greatest(0, least(coalesce(p_ms, 0), 3600000)))
  on conflict (trial_id, player_id) do update
    set exits = speed_away.exits + 1, away_ms = speed_away.away_ms + excluded.away_ms;
end $$;
revoke all on function public.speed_away(text, uuid, integer) from public;
grant execute on function public.speed_away(text, uuid, integer) to anon, authenticated;
