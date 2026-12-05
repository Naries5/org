-- ORG-Central — mise à jour 53 : speeds, bibliothèque d'épreuves commune à toutes les speeds.
-- Une épreuve se crée une seule fois (onglet Épreuves) ; dans le Programme d'une speed, on choisit
-- l'épreuve de chaque tour. La speed en garde sa propre copie (réponses, classement), mise à jour
-- automatiquement tant qu'elle n'a pas été lancée.
-- À coller dans Supabase > SQL Editor > New query, puis "Run" (après les mises à jour 35 à 52).

-- 1. La bibliothèque
create table if not exists public.speed_library (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  type text not null,
  config jsonb not null default '{}'::jsonb,
  public_config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.speed_library enable row level security;
drop policy if exists "speed staff" on public.speed_library;
create policy "speed staff" on public.speed_library for all
  using ((select public.speed_is_staff())) with check ((select public.speed_is_staff()));

alter table public.speed_trials add column if not exists library_id uuid references public.speed_library(id) on delete set null;

-- 2. Les épreuves déjà créées entrent dans la bibliothèque (une seule fois chacune, même si elle a été copiée dans une speed de test)
do $$
declare
  r record;
  lib uuid;
begin
  for r in select * from public.speed_trials where library_id is null order by created_at loop
    select l.id into lib from public.speed_library l
      where l.title = r.title and l.type = r.type and l.config = r.config limit 1;
    if lib is null then
      insert into public.speed_library (title, type, config, public_config, created_at)
      values (r.title, r.type, coalesce(r.config, '{}'::jsonb), coalesce(r.public_config, '{}'::jsonb), r.created_at)
      returning id into lib;
    end if;
    update public.speed_trials set library_id = lib where id = r.id;
    lib := null;
  end loop;
end $$;

-- 3. Les speeds dupliquées gardaient dans leur programme les épreuves de la speed d'origine : on les remet sur leurs propres copies
update public.speed_events e set tours = (
  select jsonb_agg(case
    when t ? 'trial_id' and t->>'trial_id' is not null
      and not exists(select 1 from public.speed_trials x where x.id::text = t->>'trial_id' and x.event_id = e.id)
    then jsonb_set(t, '{trial_id}', coalesce((
      select to_jsonb(mine.id::text) from public.speed_trials orig
      join public.speed_trials mine on mine.event_id = e.id and mine.library_id = orig.library_id
      where orig.id::text = t->>'trial_id' limit 1), 'null'::jsonb))
    else t end order by ord)
  from jsonb_array_elements(e.tours) with ordinality as a(t, ord))
where jsonb_typeof(e.tours) = 'array' and jsonb_array_length(e.tours) > 0;

-- 4. Dupliquer une speed : chaque épreuve copiée garde son lien avec la bibliothèque, et le programme pointe sur les copies
create or replace function public.speed_duplicate(p_event uuid, p_title text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  src public.speed_events;
  new_id uuid;
  p public.speed_players;
  t public.speed_trials;
  c text;
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  ids jsonb := '{}'::jsonb;
  nid uuid;
begin
  if not public.speed_is_staff() then raise exception 'Réservé aux admins.'; end if;
  select * into src from public.speed_events where id = p_event;
  if not found then raise exception 'Speed introuvable.'; end if;
  insert into public.speed_events (title, size, starts_at, tours)
  values (coalesce(nullif(trim(p_title), ''), src.title || ' (test)'), src.size, src.starts_at, src.tours)
  returning id into new_id;
  for p in select * from public.speed_players where event_id = p_event order by created_at loop
    loop
      c := '';
      for i in 1..6 loop c := c || substr(alphabet, 1 + floor(random() * 32)::int, 1); end loop;
      exit when not exists(select 1 from public.speed_players where code = c);
    end loop;
    insert into public.speed_players (event_id, name, character, photo, photo_v, code)
    values (new_id, p.name, p.character, p.photo, p.photo_v, c);
  end loop;
  for t in select * from public.speed_trials where event_id = p_event order by created_at loop
    insert into public.speed_trials (event_id, title, type, config, public_config, library_id)
    values (new_id, t.title, t.type, t.config, t.public_config, t.library_id) returning id into nid;
    ids := ids || jsonb_build_object(t.id::text, nid::text);
  end loop;
  update public.speed_events set tours = (
    select jsonb_agg(case when x ? 'trial_id' and ids ? (x->>'trial_id') then jsonb_set(x, '{trial_id}', ids->(x->>'trial_id')) else x end order by ord)
    from jsonb_array_elements(src.tours) with ordinality as a(x, ord))
  where id = new_id and jsonb_typeof(src.tours) = 'array' and jsonb_array_length(src.tours) > 0;
  return new_id;
end $$;
revoke all on function public.speed_duplicate(uuid, text) from public;
grant execute on function public.speed_duplicate(uuid, text) to authenticated;
revoke execute on function public.speed_duplicate(uuid, text) from anon;

-- 5. Tester un Pédantix de la bibliothèque (onglet Épreuves)
create or replace function public.speed_pedantix_test(p_trial uuid, p_words text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  t public.speed_trials;
  l public.speed_library;
begin
  if not public.speed_is_staff() then raise exception 'Réservé aux admins.'; end if;
  select * into t from public.speed_trials where id = p_trial;
  if not found then
    select * into l from public.speed_library where id = p_trial;
    if not found then raise exception 'Épreuve introuvable.'; end if;
    t.id := l.id; t.type := l.type; t.config := l.config; t.title := l.title;
  end if;
  return public.speed_px_core(t, p_words);
end $$;
revoke all on function public.speed_pedantix_test(uuid, text[]) from public;
grant execute on function public.speed_pedantix_test(uuid, text[]) to authenticated;
revoke execute on function public.speed_pedantix_test(uuid, text[]) from anon;
