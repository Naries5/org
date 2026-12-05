-- ORG-Central — mise à jour 52 : speeds, Pédantix — les petits mots grammaticaux (elle, il, de, pour, est…)
-- ne sont plus jamais « proches » d'un autre mot, ni comme mot proposé, ni comme mot caché.
-- (Les mots de 1 ou 2 lettres non plus.)
-- À coller dans Supabase > SQL Editor > New query, puis "Run" (après les mises à jour 35 à 51).

create or replace function public.speed_px_core(t public.speed_trials, p_words text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  w  text;
  g  smallint[];
  out jsonb := '{}'::jsonb;
  -- Mots grammaticaux : jamais « proches » (leurs vecteurs ressemblent à tout, ex. « elle » et « peine » dans « elle peine à »)
  stop text[] := array['le','la','les','l','un','une','des','de','du','d','au','aux','a','et','ou','mais','donc','or','ni','car','que','qu','qui','quoi','dont','ce','cet','cette','ces','c','ca','cela','ceci','celui','celle','ceux','celles','il','ils','elle','elles','on','je','j','tu','nous','vous','me','m','te','t','se','s','lui','leur','leurs','eux','moi','toi','soi','y','en','mon','ma','mes','ton','ta','tes','son','sa','ses','notre','nos','votre','vos','ne','n','pas','plus','moins','tres','trop','peu','bien','aussi','encore','deja','toujours','jamais','rien','tout','toute','tous','toutes','est','sont','etait','etaient','ete','etre','ont','avait','avaient','avoir','fait','faire','sera','seront','serait','dans','sur','sous','par','pour','avec','sans','entre','vers','chez','apres','avant','depuis','pendant','contre','selon','comme','si','quand','lorsque','alors','puis','meme','autre','autres','chaque','quelque','quelques','plusieurs','certains','certaines','aucun','aucune','ici','ainsi','cependant'];
begin
  foreach w in array coalesce(p_words[1:300], '{}') loop
    w := lower(trim(w));
    continue when w = '' or length(w) > 40;
    g := null;
    if length(w) > 2 and not (w = any(stop)) then select vec into g from public.speed_vectors where word = w; end if;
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
        where g is not null and not h.exact and length(h.n) > 2 and not (h.n = any(stop))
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
