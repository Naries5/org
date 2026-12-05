-- ORG-Central — mise à jour 51 : speeds, compteur du vocabulaire Pédantix.
-- Corrige la boucle « lance update-50 » / « installe le vocabulaire » : une fois les 60 000 mots installés,
-- les compter en passant par les droits ligne par ligne dépassait le temps autorisé.
-- À coller dans Supabase > SQL Editor > New query, puis "Run" (après la mise à jour 50).

-- Droits vérifiés une seule fois par requête (et non pour chacune des 60 000 lignes)
drop policy if exists "speed staff" on public.speed_vectors;
create policy "speed staff" on public.speed_vectors for all
  using ((select public.speed_is_staff())) with check ((select public.speed_is_staff()));

-- Nombre de mots installés
create or replace function public.speed_vocab_count() returns integer
language plpgsql security definer set search_path = public as $$
begin
  if not public.speed_is_staff() then raise exception 'Réservé aux admins.'; end if;
  return (select count(*) from public.speed_vectors);
end $$;
revoke all on function public.speed_vocab_count() from public;
grant execute on function public.speed_vocab_count() to authenticated;
revoke execute on function public.speed_vocab_count() from anon;
