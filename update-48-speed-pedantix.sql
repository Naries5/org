-- ORG-Central — mise à jour 48 : speeds, épreuve Pédantix (texte caché, vérifié côté serveur).
-- À coller dans Supabase > SQL Editor > New query, puis "Run" (après les mises à jour 35 à 47).

-- Le joueur propose des mots (déjà mis en minuscules, sans accents par la page) ;
-- la fonction renvoie, pour chaque mot, les positions trouvées dans le texte et dans le titre.
-- Même règle que dans types.js : mot identique, ou même mot au singulier/pluriel (s, x) au-delà de 3 lettres.
create or replace function public.speed_pedantix(p_code text, p_trial uuid, p_words text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.speed_players;
  t  public.speed_trials;
  w  text;
  st text;
  out jsonb := '{}'::jsonb;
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

  foreach w in array coalesce(p_words[1:300], '{}') loop
    w := lower(trim(w));
    continue when w = '' or length(w) > 40;
    st := case when length(w) > 3 then regexp_replace(w, '[sx]$', '') end;
    out := out || jsonb_build_object(w, jsonb_build_object(
      'text', coalesce((
        select jsonb_agg(jsonb_build_array(e.i - 1, e.tok->>'w') order by e.i)
        from jsonb_array_elements(coalesce(t.config->'tokens', '[]'::jsonb)) with ordinality as e(tok, i)
        where e.tok ? 'n' and (e.tok->>'n' = w or (st is not null and length(e.tok->>'n') > 3 and regexp_replace(e.tok->>'n', '[sx]$', '') = st))), '[]'::jsonb),
      'title', coalesce((
        select jsonb_agg(jsonb_build_array(e.i - 1, e.tok->>'w') order by e.i)
        from jsonb_array_elements(coalesce(t.config->'title_tokens', '[]'::jsonb)) with ordinality as e(tok, i)
        where e.tok ? 'n' and (e.tok->>'n' = w or (st is not null and length(e.tok->>'n') > 3 and regexp_replace(e.tok->>'n', '[sx]$', '') = st))), '[]'::jsonb)));
  end loop;
  return out;
end $$;

revoke all on function public.speed_pedantix(text, uuid, text[]) from public;
grant execute on function public.speed_pedantix(text, uuid, text[]) to anon, authenticated;
