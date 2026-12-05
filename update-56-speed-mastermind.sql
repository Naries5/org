-- ORG-Central — mise à jour 56 : speeds, épreuve « Mastermind » (déduire le code à partir de tentatives déjà faites).
-- Le code secret reste sur le serveur ; chaque réponse est vérifiée ici, une mauvaise réponse bloque le joueur quelques secondes.
-- À coller dans Supabase > SQL Editor > New query, puis "Run" (après les mises à jour 35 à 55).

create table if not exists public.speed_mm (
  trial_id uuid not null references public.speed_trials(id) on delete cascade,
  player_id uuid not null references public.speed_players(id) on delete cascade,
  wrong integer not null default 0,
  lock_until timestamptz,
  primary key (trial_id, player_id)
);
alter table public.speed_mm enable row level security;
drop policy if exists "speed staff" on public.speed_mm;
create policy "speed staff" on public.speed_mm for all using ((select public.speed_is_staff())) with check ((select public.speed_is_staff()));

-- Remettre l'épreuve en brouillon efface les erreurs et blocages
create or replace function public.speed_mm_clear() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'draft' and old.status <> 'draft' then delete from public.speed_mm where trial_id = new.id; end if;
  return new;
end $$;
drop trigger if exists speed_mm_clear on public.speed_trials;
create trigger speed_mm_clear after update of status on public.speed_trials
  for each row execute function public.speed_mm_clear();

-- Réponse d'un joueur : juste → enregistrée (avec son temps depuis « Débuter ») ; fausse → blocage
create or replace function public.speed_mm_answer(p_code text, p_trial uuid, p_guess integer[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.speed_players;
  t public.speed_trials;
  st timestamptz;
  mm public.speed_mm;
  good integer[];
begin
  select * into me from public.speed_players where code = upper(trim(coalesce(p_code, '')));
  if not found then raise exception 'Code inconnu.'; end if;
  if me.status <> 'alive' then raise exception 'Tu as été éliminé(e).'; end if;
  select * into t from public.speed_trials where id = p_trial and event_id = me.event_id;
  if not found or t.status <> 'live' then raise exception 'Cette épreuve n’est plus ouverte.'; end if;
  if t.type <> 'mastermind' then raise exception 'Mauvaise épreuve.'; end if;
  if not (me.id = any(t.participants)) then raise exception 'Tu ne participes pas à cette épreuve.'; end if;
  select started_at into st from public.speed_trial_starts where trial_id = t.id and player_id = me.id;
  if st is null then raise exception 'Clique d’abord sur « Débuter l’épreuve ».'; end if;
  if exists(select 1 from public.speed_submissions where trial_id = t.id and player_id = me.id) then raise exception 'Réponse déjà enregistrée.'; end if;
  insert into public.speed_mm (trial_id, player_id) values (t.id, me.id) on conflict do nothing;
  select * into mm from public.speed_mm where trial_id = t.id and player_id = me.id for update;
  if mm.lock_until is not null and mm.lock_until > clock_timestamp() then
    return jsonb_build_object('ok', false, 'lock_until', mm.lock_until, 'wrong', mm.wrong); end if;
  good := array(select (x)::int from jsonb_array_elements_text(t.config->'secret') x);
  if p_guess = good then
    insert into public.speed_submissions (trial_id, player_id, answer, time_ms)
    values (t.id, me.id, jsonb_build_object('code', to_jsonb(p_guess), 'wrong', mm.wrong),
            round(extract(epoch from (clock_timestamp() - st)) * 1000)::integer)
    on conflict do nothing;
    return jsonb_build_object('ok', true, 'wrong', mm.wrong);
  end if;
  update public.speed_mm set wrong = wrong + 1,
    lock_until = clock_timestamp() + make_interval(secs => greatest(0, coalesce((t.config->>'lock_s')::int, 30)))
  where trial_id = t.id and player_id = me.id returning * into mm;
  return jsonb_build_object('ok', false, 'lock_until', mm.lock_until, 'wrong', mm.wrong);
end $$;
revoke all on function public.speed_mm_answer(text, uuid, integer[]) from public;
grant execute on function public.speed_mm_answer(text, uuid, integer[]) to anon, authenticated;
