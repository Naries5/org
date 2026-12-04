-- ORG-Central — mise à jour 50 : speeds, Pédantix — les mots proches s'affichent en gris dans les cases cachées.
-- À coller dans Supabase > SQL Editor > New query, puis "Run" (après les mises à jour 35 à 49).
-- Ensuite : page admin > Réglages > « Installer le vocabulaire » (une seule fois, environ une minute).

-- 1. Vocabulaire : 60 000 mots français et leur vecteur de sens (128 nombres de -127 à 127, normalisés)
create table if not exists public.speed_vectors (
  word text primary key,
  vec smallint[] not null
);
alter table public.speed_vectors enable row level security;
drop policy if exists "speed staff" on public.speed_vectors;
create policy "speed staff" on public.speed_vectors for all using (public.speed_is_staff()) with check (public.speed_is_staff());

-- 2. Cœur du Pédantix : pour chaque mot proposé, les cases révélées (même mot ou même lemme)
--    et les cases « proches » (similarité de sens >= 0,35), avec leur degré de proximité.
create or replace function public.speed_px_core(t public.speed_trials, p_words text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  w  text;
  g  smallint[];
  out jsonb := '{}'::jsonb;
begin
  foreach w in array coalesce(p_words[1:300], '{}') loop
    w := lower(trim(w));
    continue when w = '' or length(w) > 40;
    select vec into g from public.speed_vectors where word = w;
    out := out || jsonb_build_object(w, (
      with toks as (
        select 'text' as part, e.i - 1 as i, e.tok
        from jsonb_array_elements(coalesce(t.config->'tokens', '[]'::jsonb)) with ordinality as e(tok, i)
        union all
        select 'title', e.i - 1, e.tok
        from jsonb_array_elements(coalesce(t.config->'title_tokens', '[]'::jsonb)) with ordinality as e(tok, i)
      ), hits as (
        select k.part, k.i, k.tok->>'w' as word,
          (k.tok->>'n' = w or exists(
            select 1 from jsonb_array_elements_text(coalesce(k.tok->'m', '[]'::jsonb)) m
            where coalesce(t.config->'forms'->m, '[]'::jsonb) ? w)) as exact,
          k.tok->>'n' as n
        from toks k where k.tok ? 'n'
      ), near as (
        select h.part, h.i, round(((select sum(a::int * b::int) from unnest(g, v.vec) as x(a, b)) / 16129.0)::numeric, 2) as sim
        from hits h join public.speed_vectors v on v.word = h.n
        where g is not null and not h.exact
      )
      select jsonb_build_object(
        'text',  coalesce((select jsonb_agg(jsonb_build_array(i, word) order by i) from hits where part = 'text'  and exact), '[]'::jsonb),
        'title', coalesce((select jsonb_agg(jsonb_build_array(i, word) order by i) from hits where part = 'title' and exact), '[]'::jsonb),
        'near_text',  coalesce((select jsonb_agg(jsonb_build_array(i, sim) order by i) from near where part = 'text'  and sim >= 0.35), '[]'::jsonb),
        'near_title', coalesce((select jsonb_agg(jsonb_build_array(i, sim) order by i) from near where part = 'title' and sim >= 0.35), '[]'::jsonb))));
  end loop;
  return out;
end $$;
revoke all on function public.speed_px_core(public.speed_trials, text[]) from public;
revoke execute on function public.speed_px_core(public.speed_trials, text[]) from anon, authenticated;

-- 3. Joueur : mêmes vérifications qu'avant, puis le cœur
create or replace function public.speed_pedantix(p_code text, p_trial uuid, p_words text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.speed_players;
  t  public.speed_trials;
begin
  select * into me from public.speed_players where code = upper(trim(coalesce(p_code, '')));
  if not found then raise exception 'Code inconnu.'; end if;
  select * into t from public.speed_trials where id = p_trial and event_id = me.event_id;
  if not found or t.status <> 'live' then raise exception 'L’épreuve n’est pas en cours.'; end if;
  if t.type <> 'pedantix' then raise exception 'Mauvaise épreuve.'; end if;
  if not (me.id = any(t.participants)) then raise exception 'Tu ne participes pas à cette épreuve.'; end if;
  if not exists(select 1 from public.speed_trial_starts where trial_id = t.id and player_id = me.id) then
    raise exception 'Clique d’abord sur « Débuter l’épreuve ».'; end if;
  if exists(select 1 from public.speed_submissions where trial_id = t.id and player_id = me.id) then
    raise exception 'Tu as déjà terminé.'; end if;
  return public.speed_px_core(t, p_words);
end $$;
revoke all on function public.speed_pedantix(text, uuid, text[]) from public;
grant execute on function public.speed_pedantix(text, uuid, text[]) to anon, authenticated;

-- 4. Admin : tester l'épreuve (onglet Tester), sans joueur ni lancement
create or replace function public.speed_pedantix_test(p_trial uuid, p_words text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  t public.speed_trials;
begin
  if not public.speed_is_staff() then raise exception 'Réservé aux admins.'; end if;
  select * into t from public.speed_trials where id = p_trial;
  if not found then raise exception 'Épreuve introuvable.'; end if;
  return public.speed_px_core(t, p_words);
end $$;
revoke all on function public.speed_pedantix_test(uuid, text[]) from public;
grant execute on function public.speed_pedantix_test(uuid, text[]) to authenticated;
revoke execute on function public.speed_pedantix_test(uuid, text[]) from anon;
