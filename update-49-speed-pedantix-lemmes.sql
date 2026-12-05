-- ORG-Central — mise à jour 49 : speeds, Pédantix comme l'original : un mot révèle toutes les formes de son lemme
-- (« manger » révèle « mangeait », « le » révèle « la », « les », « l' », « mort » révèle « mortes »…).
-- À coller dans Supabase > SQL Editor > New query, puis "Run" (après la mise à jour 48).
-- Les formes sont calculées par la page admin à l'enregistrement de l'épreuve (config.forms, mots.m).

create or replace function public.speed_pedantix(p_code text, p_trial uuid, p_words text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.speed_players;
  t  public.speed_trials;
  w  text;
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
    out := out || jsonb_build_object(w, jsonb_build_object(
      'text', coalesce((
        select jsonb_agg(jsonb_build_array(e.i - 1, e.tok->>'w') order by e.i)
        from jsonb_array_elements(coalesce(t.config->'tokens', '[]'::jsonb)) with ordinality as e(tok, i)
        where e.tok ? 'n' and (e.tok->>'n' = w or exists(
          select 1 from jsonb_array_elements_text(coalesce(e.tok->'m', '[]'::jsonb)) k
          where coalesce(t.config->'forms'->k, '[]'::jsonb) ? w))), '[]'::jsonb),
      'title', coalesce((
        select jsonb_agg(jsonb_build_array(e.i - 1, e.tok->>'w') order by e.i)
        from jsonb_array_elements(coalesce(t.config->'title_tokens', '[]'::jsonb)) with ordinality as e(tok, i)
        where e.tok ? 'n' and (e.tok->>'n' = w or exists(
          select 1 from jsonb_array_elements_text(coalesce(e.tok->'m', '[]'::jsonb)) k
          where coalesce(t.config->'forms'->k, '[]'::jsonb) ? w))), '[]'::jsonb)));
  end loop;
  return out;
end $$;

revoke all on function public.speed_pedantix(text, uuid, text[]) from public;
grant execute on function public.speed_pedantix(text, uuid, text[]) to anon, authenticated;
