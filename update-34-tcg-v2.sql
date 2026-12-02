-- ORG-Central — mise à jour 34 : nouveau TCG (v2), entièrement géré par le serveur.
-- À coller dans Supabase > SQL Editor > New query, puis "Run". Peut être relancé sans risque.
--
-- Ne modifie AUCUNE table existante. Crée seulement :
--   • des tables public.tcg2_* (catalogue, parties, cartes possédées, marché, échanges, tchat, grands tirages, réglages) ;
--   • un schéma privé tcg2x (fonctions internes, inaccessibles depuis le site) ;
--   • des fonctions public.tcg2_* : la SEULE façon de modifier une partie.
-- Les anciennes tables tcg_* ne sont plus utilisées par le jeu, mais restent en place.
--
-- Principe : le navigateur ne fait que demander (« ouvrir un booster », « acheter cette annonce »…).
-- Chaque demande verrouille la partie du joueur le temps de l'opération : dix onglets ouverts en même temps
-- ne peuvent pas ouvrir plus de boosters que la réserve, ni donner deux fois la même carte.
-- Une seule partie par compte, la même sur PC et sur téléphone.
-- Aucune carte n'est retirée automatiquement : les retraits (refus d'un joueur) se font à la main dans l'admin du jeu.
-- Le jeu reste fermé aux joueurs (tcg2_config.open = false) : seuls les admins peuvent jouer tant qu'il n'est pas ouvert.

create schema if not exists tcg2x;
revoke all on schema tcg2x from public;

-- ───────────────────────── Tables ─────────────────────────

create table if not exists public.tcg2_config (
  id int primary key default 1 check (id = 1),
  open boolean not null default false,
  launch_at timestamptz,
  cat text,
  updated_at timestamptz default now()
);
insert into public.tcg2_config (id) values (1) on conflict (id) do nothing;
alter table public.tcg2_config add column if not exists cat text;

-- Catalogue : une ligne par carte. Généré par un admin depuis le wiki (bouton dans le jeu).
-- k : identifiant stable (J:<joueur>, O:<org>, R:<saison>, P:<saison>:<joueur>, S:<joueur>, X:<spéciale>)
create table if not exists public.tcg2_cards (
  k text primary key,
  r text not null check (r in ('C','PC','R','E','L','M','S')),
  r_auto text,
  r_fixed boolean not null default false,
  t text not null check (t in ('J','O','R','P','X')),
  player_id text,
  org_id text,
  season_id text,
  no text,
  d jsonb not null default '{}',
  active boolean not null default true,
  sync text,
  updated_at timestamptz default now()
);
-- removed : carte retirée À LA MAIN par un admin (rien n'est retiré automatiquement).
alter table public.tcg2_cards add column if not exists removed boolean not null default false;
-- art : image de la carte choisie par un admin (art_fixed : choisie à la main dans le nouveau jeu, jamais écrasée par une mise à jour).
alter table public.tcg2_cards add column if not exists art text;
alter table public.tcg2_cards add column if not exists art_fixed boolean not null default false;
create index if not exists tcg2_cards_draw on public.tcg2_cards (r) where active;
create index if not exists tcg2_cards_pl on public.tcg2_cards (player_id);
create index if not exists tcg2_cards_se on public.tcg2_cards (season_id);
create index if not exists tcg2_cards_og on public.tcg2_cards (org_id);

create table if not exists public.tcg2_players (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text not null default 'Joueur',
  avatar text,
  coins int not null default 100 check (coins >= 0),
  stock int not null default 10 check (stock >= 0),
  stock_at timestamptz not null default now(),
  gold int not null default 0 check (gold >= 0),
  sceau int not null default 0 check (sceau >= 0),
  opened int not null default 0,
  since_gold int not null default 0,
  since_myth int not null default 0,
  recycled int not null default 0,
  bought int not null default 0,
  troll int not null default 0,
  trades int not null default 0,
  deals int not null default 0,
  daily_date date,
  daily_day int not null default 0,
  day_date date,
  day_open int not null default 0,
  day_recycle int not null default 0,
  day_rare int not null default 0,
  day_done text[] not null default '{}',
  day_bonus boolean not null default false,
  week_start date,
  wk_open int not null default 0,
  wk_recycle int not null default 0,
  wk_epic int not null default 0,
  wk_done text[] not null default '{}',
  wk_bonus boolean not null default false,
  firsts text[] not null default '{}',
  ach jsonb not null default '{}',
  albums jsonb not null default '{}',
  fav text[] not null default '{}',
  wish text[] not null default '{}',
  fortrade text[] not null default '{}',
  show text[] not null default '{}',
  uniq int not null default 0,
  myth int not null default 0,
  nalb int not null default 0,
  nach int not null default 0,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- force_r : rareté garantie au prochain booster (outil de test des admins).
alter table public.tcg2_players add column if not exists force_r text;
-- gift_at : cadeau d'ouverture reçu (20 boosters et un Sceau mythique, une fois par joueur).
alter table public.tcg2_players add column if not exists gift_at timestamptz;

create table if not exists public.tcg2_owned (
  user_id uuid not null references public.tcg2_players(user_id) on delete cascade,
  k text not null references public.tcg2_cards(k),
  n int not null check (n > 0),
  first_at timestamptz default now(),
  primary key (user_id, k)
);
create index if not exists tcg2_owned_k on public.tcg2_owned (k);

create table if not exists public.tcg2_market (
  id bigserial primary key,
  seller uuid references public.tcg2_players(user_id) on delete set null,
  seller_name text not null default 'ORG-Central',
  k text not null references public.tcg2_cards(k),
  mode text not null check (mode in ('direct','auction')),
  price int check (price between 1 and 1000000),
  bid_user uuid references public.tcg2_players(user_id) on delete set null,
  bid_name text,
  bid int,
  nb int not null default 0,
  end_at timestamptz,
  status text not null default 'open' check (status in ('open','sold','unsold','cancelled')),
  buyer uuid,
  buyer_name text,
  daily date,
  slot int,
  created_at timestamptz default now(),
  closed_at timestamptz
);
create index if not exists tcg2_market_open on public.tcg2_market (status, end_at);
create unique index if not exists tcg2_market_daily on public.tcg2_market (daily, slot) where daily is not null;

create table if not exists public.tcg2_trades (
  id bigserial primary key,
  sender uuid not null references public.tcg2_players(user_id) on delete cascade,
  recipient uuid not null references public.tcg2_players(user_id) on delete cascade,
  give text[] not null default '{}',
  want text[] not null default '{}',
  give_coins int not null default 0 check (give_coins >= 0),
  want_coins int not null default 0 check (want_coins >= 0),
  note text check (length(note) <= 200),
  status text not null default 'pending' check (status in ('pending','accepted','declined','cancelled')),
  created_at timestamptz default now(),
  decided_at timestamptz
);
create index if not exists tcg2_trades_s on public.tcg2_trades (sender, status);
create index if not exists tcg2_trades_r on public.tcg2_trades (recipient, status);

create table if not exists public.tcg2_chat (
  id bigserial primary key,
  user_id uuid not null references public.tcg2_players(user_id) on delete cascade,
  name text not null,
  body text not null check (length(body) between 1 and 300),
  created_at timestamptz default now()
);

create table if not exists public.tcg2_drops (
  id bigserial primary key,
  user_id uuid references public.tcg2_players(user_id) on delete cascade,
  name text,
  k text not null,
  r text not null,
  created_at timestamptz default now()
);

-- Lecture : tout le monde (le jeu affiche classements, collections des autres, marché, tchat).
-- Écriture : aucune directe. Tout passe par les fonctions plus bas.
do $$ declare t text; begin
  foreach t in array array['tcg2_config','tcg2_cards','tcg2_players','tcg2_owned','tcg2_market','tcg2_trades','tcg2_chat','tcg2_drops'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke insert, update, delete, truncate on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to anon, authenticated', t);
  end loop;
end $$;
drop policy if exists "lecture" on public.tcg2_config;  create policy "lecture" on public.tcg2_config  for select using (true);
drop policy if exists "lecture" on public.tcg2_cards;   create policy "lecture" on public.tcg2_cards   for select using (true);
drop policy if exists "lecture" on public.tcg2_players; create policy "lecture" on public.tcg2_players for select using (auth.uid() is not null);
drop policy if exists "lecture" on public.tcg2_owned;   create policy "lecture" on public.tcg2_owned   for select using (auth.uid() is not null);
drop policy if exists "lecture" on public.tcg2_market;  create policy "lecture" on public.tcg2_market  for select using (auth.uid() is not null);
drop policy if exists "lecture" on public.tcg2_chat;    create policy "lecture" on public.tcg2_chat    for select using (auth.uid() is not null);
drop policy if exists "lecture" on public.tcg2_drops;   create policy "lecture" on public.tcg2_drops   for select using (true);
drop policy if exists "lecture" on public.tcg2_trades;  create policy "lecture" on public.tcg2_trades  for select using (auth.uid() in (sender, recipient) or public.is_admin());

-- ───────────────────────── Règles du jeu ─────────────────────────

create or replace function tcg2x.ri(r text) returns int language sql immutable as
$$ select array_position(array['C','PC','R','E','L','M','S'], r) - 1 $$;
create or replace function tcg2x.recycle_value(r text) returns int language sql immutable as
$$ select case r when 'C' then 2 when 'PC' then 5 when 'R' then 15 when 'E' then 60 when 'L' then 250 when 'M' then 1000 when 'S' then 1500 else 0 end $$;
create or replace function tcg2x.rate(r text) returns numeric language sql immutable as
$$ select case r when 'C' then 62 when 'PC' then 25 when 'R' then 11.4 when 'E' then 1.4 when 'L' then 0.15 when 'M' then 0.025 when 'S' then 0.012 else 0 end $$;
create or replace function tcg2x.paris_day() returns date language sql stable as
$$ select (now() at time zone 'Europe/Paris')::date $$;
create or replace function tcg2x.max_stock() returns int language sql stable as
$$ select case when c.launch_at is not null and now() < c.launch_at + interval '2 days' then 15 else 10 end from public.tcg2_config c where id = 1 $$;

create or replace function public.tcg2_can_play() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select open from tcg2_config where id = 1), false) or public.is_admin() $$;

-- Nom et photo affichés dans le jeu : fiche du wiki reliée au compte, sinon le pseudo Discord.
create or replace function tcg2x.ident(uid uuid, out name text, out avatar text) language sql stable security definer set search_path = public as $$
  select coalesce((select p.data->>'pseudo' from players p where p.data->>'ownerUid' = uid::text limit 1),
                  (select discord_name from profiles where id = uid), 'Joueur'),
         coalesce((select p.data->>'avatar' from players p where p.data->>'ownerUid' = uid::text and p.data->>'avatar' like 'http%' limit 1),
                  (select avatar_url from profiles where id = uid))
$$;

-- Partie du joueur connecté, verrouillée jusqu'à la fin de l'opération. Recharge la réserve, change de jour / de semaine.
create or replace function tcg2x.me() returns public.tcg2_players language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); p tcg2_players; mx int := tcg2x.max_stock(); n int; d date := tcg2x.paris_day(); w date;
begin
  if uid is null then raise exception 'Connecte-toi pour jouer.'; end if;
  if not public.tcg2_can_play() then raise exception 'Le TCG est fermé pour le moment.'; end if;
  insert into tcg2_players (user_id, name, avatar) select uid, i.name, i.avatar from tcg2x.ident(uid) i on conflict (user_id) do nothing;
  select * into p from tcg2_players where user_id = uid for update;
  if p.stock >= mx then p.stock_at := now();
  else
    n := floor(extract(epoch from (now() - p.stock_at)) / 600);
    if n > 0 then
      p.stock := least(mx, p.stock + n);
      p.stock_at := case when p.stock >= mx then now() else p.stock_at + n * interval '10 minutes' end;
    end if;
  end if;
  if p.day_date is distinct from d then
    p.day_date := d; p.day_open := 0; p.day_recycle := 0; p.day_rare := 0; p.day_done := '{}'; p.day_bonus := false;
  end if;
  w := d - ((extract(isodow from d))::int - 1);
  if p.week_start is distinct from w then
    p.week_start := w; p.wk_open := 0; p.wk_recycle := 0; p.wk_epic := 0; p.wk_done := '{}'; p.wk_bonus := false;
  end if;
  update tcg2_players set stock = p.stock, stock_at = p.stock_at, day_date = p.day_date, day_open = p.day_open, day_recycle = p.day_recycle,
    day_rare = p.day_rare, day_done = p.day_done, day_bonus = p.day_bonus, week_start = p.week_start, wk_open = p.wk_open,
    wk_recycle = p.wk_recycle, wk_epic = p.wk_epic, wk_done = p.wk_done, wk_bonus = p.wk_bonus, updated_at = now()
  where user_id = uid;
  return p;
end $$;

-- Verrouille deux parties dans un ordre fixe (évite que deux opérations croisées se bloquent).
create or replace function tcg2x.lock2(a uuid, b uuid) returns void language sql security definer set search_path = public as $$
  select 1 from tcg2_players where user_id in (a, b) order by user_id for update
$$;

-- Ajoute une carte. Une carte retirée du jeu (refus d'un joueur) est remboursée en coquillages à la place.
create or replace function tcg2x.add(uid uuid, key text, cnt int default 1) returns boolean language plpgsql security definer set search_path = public as $$
declare c tcg2_cards; had int;
begin
  if cnt <= 0 then return false; end if;
  select * into c from tcg2_cards where k = key;
  if not found then raise exception 'Carte inconnue : %', key; end if;
  if not c.active then
    update tcg2_players set coins = coins + cnt * tcg2x.recycle_value(c.r) where user_id = uid;
    return false;
  end if;
  select n into had from tcg2_owned where user_id = uid and k = key for update;
  if found then update tcg2_owned set n = n + cnt where user_id = uid and k = key; return false; end if;
  insert into tcg2_owned (user_id, k, n) values (uid, key, cnt);
  update tcg2_players set firsts = case when c.r = any(firsts) then firsts else firsts || c.r end where user_id = uid;
  return true;
end $$;

-- Retire des exemplaires. Erreur (et annulation de toute l'opération) si le joueur ne les a pas.
create or replace function tcg2x.take(uid uuid, key text, cnt int default 1, keep int default 0) returns void language plpgsql security definer set search_path = public as $$
declare had int; act boolean;
begin
  if cnt <= 0 then return; end if;
  select o.n, c.active into had, act from tcg2_owned o join tcg2_cards c on c.k = o.k where o.user_id = uid and o.k = key for update of o;
  if not found or had - cnt < keep then
    raise exception 'Carte « % » : pas assez d''exemplaires.', coalesce((select d->>'n' from tcg2_cards where k = key), key);
  end if;
  if not act then raise exception 'Cette carte a été retirée du jeu.'; end if;
  if had = cnt then delete from tcg2_owned where user_id = uid and k = key;
  else update tcg2_owned set n = n - cnt where user_id = uid and k = key; end if;
end $$;

create or replace function tcg2x.coins(uid uuid, delta int) returns void language plpgsql security definer set search_path = public as $$
begin
  update tcg2_players set coins = coins + delta where user_id = uid and coins + delta >= 0;
  if not found then raise exception 'Pas assez de coquillages.'; end if;
end $$;

-- Rareté tirée au sort, au minimum « mini ».
create or replace function tcg2x.roll(mini text) returns text language plpgsql volatile as $$
declare lad text[] := array['C','PC','R','E','L','M']; ok text[]; tot numeric := 0; x numeric; r text;
begin
  if random() * 100 < tcg2x.rate('S') then return 'S'; end if;
  ok := lad[tcg2x.ri(mini) + 1 : 6];
  foreach r in array ok loop tot := tot + tcg2x.rate(r); end loop;
  x := random() * tot;
  foreach r in array ok loop x := x - tcg2x.rate(r); if x < 0 then return r; end if; end loop;
  return ok[array_length(ok, 1)];
end $$;

-- Une carte au hasard de cette rareté (ou de la rareté en dessous s'il n'y en a pas).
create or replace function tcg2x.pick(r text) returns text language plpgsql volatile security definer set search_path = public as $$
declare lad text[] := array['C','PC','R','E','L','M','S']; i int; key text;
begin
  for i in reverse tcg2x.ri(r) + 1 .. 1 loop
    select k into key from tcg2_cards where active and tcg2_cards.r = lad[i] order by random() limit 1;
    if key is not null then return key; end if;
  end loop;
  return null;
end $$;

-- Missions, succès et compteurs du classement. Renvoie la liste de ce qui vient d'être gagné.
create or replace function tcg2x.grant(uid uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare p tcg2_players; ev jsonb := '[]'; m jsonb; a record; mx int := tcg2x.max_stock();
  n_uniq int; n_leg int; n_myth int; n_x int; n_xall int; se int; pl int; og int; me1 boolean;
begin
  select * into p from tcg2_players where user_id = uid for update;
  -- Missions du jour
  for a in select * from (values ('open','Ouvrir 5 boosters',p.day_open,5,30), ('recycle','Recycler 10 doublons',p.day_recycle,10,30), ('rare','Tirer une carte rare ou mieux',p.day_rare,1,30)) v(id,t,cur,n,rw) loop
    if a.cur >= a.n and not (a.id = any(p.day_done)) then
      p.day_done := p.day_done || a.id; p.coins := p.coins + a.rw;
      ev := ev || jsonb_build_object('t','mission','name',a.t,'coins',a.rw);
    end if;
  end loop;
  if array_length(p.day_done, 1) = 3 and not p.day_bonus then
    p.day_bonus := true; p.stock := least(mx + 5, p.stock + 1);
    ev := ev || jsonb_build_object('t','bonus','name','Toutes les missions du jour','booster',1);
  end if;
  -- Missions de la semaine
  for a in select * from (values ('wopen','Ouvrir 30 boosters',p.wk_open,30,150), ('wrec','Recycler 50 doublons',p.wk_recycle,50,150), ('wepic','Tirer 3 épiques ou mieux',p.wk_epic,3,200)) v(id,t,cur,n,rw) loop
    if a.cur >= a.n and not (a.id = any(p.wk_done)) then
      p.wk_done := p.wk_done || a.id; p.coins := p.coins + a.rw;
      ev := ev || jsonb_build_object('t','mission','name',a.t,'coins',a.rw,'week',true);
    end if;
  end loop;
  if array_length(p.wk_done, 1) = 3 and not p.wk_bonus then
    p.wk_bonus := true; p.gold := p.gold + 1;
    if not ('W' = any(p.firsts)) then p.firsts := p.firsts || 'W'::text; end if;
    ev := ev || jsonb_build_object('t','bonus','name','Toutes les missions de la semaine','gold',1);
  end if;
  -- Compteurs
  select count(*), count(*) filter (where c.r = 'L'), count(*) filter (where c.r = 'M'), count(*) filter (where c.t = 'X')
    into n_uniq, n_leg, n_myth, n_x
    from tcg2_owned o join tcg2_cards c on c.k = o.k where o.user_id = uid and c.active;
  select count(*) into n_xall from tcg2_cards where t = 'X' and active;
  select count(*) filter (where kind = 'se'), count(*) filter (where kind = 'pl'), count(*) filter (where kind = 'og') into se, pl, og from (
    select 'se' kind, c.season_id id, count(*) tot, count(o.k) have from tcg2_cards c left join tcg2_owned o on o.user_id = uid and o.k = c.k
      where c.active and c.r <> 'S' and c.season_id is not null group by c.season_id
    union all
    select 'pl', c.player_id, count(*), count(o.k) from tcg2_cards c left join tcg2_owned o on o.user_id = uid and o.k = c.k
      where c.active and c.r <> 'S' and c.player_id is not null group by c.player_id
    union all
    select 'og', c.org_id, count(*), count(o.k) from tcg2_cards c left join tcg2_owned o on o.user_id = uid and o.k = c.k
      where c.active and c.r <> 'S' and c.org_id is not null group by c.org_id
  ) x where tot >= 5 and have = tot;
  select exists(select 1 from tcg2_owned o join tcg2_cards c on c.k = o.k join players pp on pp.id = c.player_id
    where o.user_id = uid and pp.data->>'ownerUid' = uid::text) into me1;
  m := jsonb_build_object('opened',p.opened,'uniq',n_uniq,'fE',('E' = any(p.firsts))::int,'fL',('L' = any(p.firsts))::int,
    'fM',('M' = any(p.firsts))::int,'fS',('S' = any(p.firsts))::int,'se',se,'pl',pl,'og',og,'recycled',p.recycled,
    'x1',(exists(select 1 from tcg2_owned where user_id = uid and k = 'X:firstboot'))::int,'xall',case when n_xall > 0 and n_x >= n_xall then 1 else 0 end,
    'troll',p.troll,'me1',me1::int,'trades',p.trades,'deals',p.deals,'streak',p.daily_day,'bought',p.bought,'leg',n_leg,'myth',n_myth,'wk1',('W' = any(p.firsts))::int);
  -- Succès
  for a in select * from (values
    ('o1','Premier booster','opened',1,20,false), ('o10','Dix boosters','opened',10,50,false), ('o100','Cent boosters','opened',100,200,true),
    ('o500','Cinq cents boosters','opened',500,500,true), ('o1000','Mille boosters','opened',1000,1000,true),
    ('u100','100 cartes différentes','uniq',100,150,false), ('u500','500 cartes différentes','uniq',500,400,false), ('u1000','1 000 cartes différentes','uniq',1000,800,false),
    ('u2500','2 500 cartes différentes','uniq',2500,2000,false), ('u5000','5 000 cartes différentes','uniq',5000,4000,false),
    ('fE','Première épique','fE',1,40,false), ('fL','Première légendaire','fL',1,150,false), ('fM','Première mythique','fM',1,600,false), ('fS','Shiny !','fS',1,1000,false),
    ('s1','Saison complète','se',1,100,false), ('s10','Dix saisons complètes','se',10,600,true), ('s25','Saisonnier','se',25,1200,true),
    ('p1','Fan numéro un','pl',1,150,false), ('org1','Toute une ORG','og',1,800,false),
    ('r100','Recycleur','recycled',100,100,false), ('r1000','Grand ménage','recycled',1000,500,false),
    ('x1','Maudit','x1',1,150,false), ('xall','Inventaire complet','xall',1,800,true), ('pigeon','Victime du marketing','troll',5,50,false),
    ('me1','C''est moi !','me1',1,250,false), ('tr1','Premier échange','trades',1,100,false), ('tr10','Bon commerçant','trades',10,400,true),
    ('mk1','Première affaire','deals',1,60,false), ('mk10','Marchand','deals',10,300,false), ('d7','Une semaine d''affilée','streak',7,150,true),
    ('buy1','Premier achat','bought',1,20,false), ('leg25','Chasseur de légendes','leg',25,400,false), ('myth10','Panthéon','myth',10,800,true),
    ('wk1','Semaine parfaite','wk1',1,250,false)
  ) v(id,t,metric,n,rw,sc) loop
    if not (p.ach ? a.id) and (m->>a.metric)::int >= a.n then
      p.ach := p.ach || jsonb_build_object(a.id, now()); p.coins := p.coins + a.rw;
      if a.sc then p.sceau := p.sceau + 1; end if;
      ev := ev || jsonb_build_object('t','ach','id',a.id,'name',a.t,'coins',a.rw,'sceau',a.sc);
    end if;
  end loop;
  update tcg2_players set coins = p.coins, stock = p.stock, gold = p.gold, sceau = p.sceau, day_done = p.day_done, day_bonus = p.day_bonus,
    wk_done = p.wk_done, wk_bonus = p.wk_bonus, firsts = p.firsts, ach = p.ach,
    uniq = n_uniq, myth = n_myth, nalb = se + pl + og, nach = (select count(*) from jsonb_object_keys(p.ach)), updated_at = now()
  where user_id = uid;
  return ev;
end $$;

-- Ce que le navigateur reçoit après chaque action.
create or replace function tcg2x.state(uid uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(p) - 'albums' || jsonb_build_object('albums', p.albums, 'now', now(), 'max', tcg2x.max_stock(), 'charge', 600,
    'today', tcg2x.paris_day(), 'admin', public.is_admin(), 'open', (select open from tcg2_config where id = 1))
  from tcg2_players p where p.user_id = uid
$$;

-- ───────────────────────── Actions des joueurs ─────────────────────────

-- Ma partie (créée au premier appel).
create or replace function public.tcg2_hello() returns jsonb language plpgsql security definer set search_path = public as $$
declare p tcg2_players; i record; ev jsonb;
begin
  p := tcg2x.me();
  select * into i from tcg2x.ident(p.user_id);
  update tcg2_players set name = i.name, avatar = i.avatar where user_id = p.user_id and (name, avatar) is distinct from (i.name, i.avatar);
  ev := '[]'::jsonb;
  -- Cadeau d'ouverture : 20 boosters dans la réserve et un Sceau mythique, une seule fois.
  if p.gift_at is null then
    update tcg2_players set gift_at = now(), stock = greatest(stock, 20), sceau = sceau + 1 where user_id = p.user_id;
    ev := ev || jsonb_build_object('t','gift','boosters',20,'sceau',1);
  end if;
  ev := ev || tcg2x.grant(p.user_id);
  return jsonb_build_object('state', tcg2x.state(p.user_id), 'events', ev);
end $$;

-- Toutes les cartes d'un joueur : { "clé": nombre }.
create or replace function public.tcg2_owned_of(uid uuid default null) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(o.k, o.n), '{}') from tcg2_owned o join tcg2_cards c on c.k = o.k
  where o.user_id = coalesce(uid, auth.uid()) and c.active and auth.uid() is not null
$$;

-- Récompense de connexion (une fois par jour, série de 7 jours).
create or replace function public.tcg2_daily() returns jsonb language plpgsql security definer set search_path = public as $$
declare p tcg2_players; d date := tcg2x.paris_day(); day int; rw int; ev jsonb;
begin
  p := tcg2x.me();
  if p.daily_date = d then raise exception 'Tu as déjà récupéré la récompense du jour.'; end if;
  day := case when p.daily_date = d - 1 then (p.daily_day % 7) + 1 else 1 end;
  rw := (array[20,30,40,50,60,80,100])[day];
  update tcg2_players set daily_date = d, daily_day = day, coins = coins + rw, gold = gold + case when day = 7 then 1 else 0 end where user_id = p.user_id;
  ev := jsonb_build_array(jsonb_build_object('t','daily','day',day,'coins',rw,'gold',(day = 7)::int)) || tcg2x.grant(p.user_id);
  return jsonb_build_object('state', tcg2x.state(p.user_id), 'events', ev);
end $$;

-- Ouvrir un booster. kind : free (réserve), gold, sceau (inventaire), mini, prestige (boutique).
create or replace function public.tcg2_open(kind text) returns jsonb language plpgsql security definer set search_path = public as $$
declare p tcg2_players; slots text[]; keys text[] := '{}'; s text; key text; gold boolean := false; res jsonb := '[]';
  isnew boolean; hi int := 0; epics int := 0; i int; ev jsonb; c tcg2_cards; price int := 0;
begin
  p := tcg2x.me();
  if not exists (select 1 from tcg2_cards where active) then raise exception 'Le catalogue de cartes est vide.'; end if;
  if kind = 'free' then
    if p.stock < 1 then raise exception 'Plus de booster en réserve : le prochain arrive bientôt.'; end if;
    gold := p.since_gold >= 9;
    slots := array['C','C','C','C', case when gold then 'E' else 'R' end];
    update tcg2_players set stock = stock - 1, stock_at = case when p.stock >= tcg2x.max_stock() then now() else stock_at end where user_id = p.user_id;
  elsif kind = 'gold' then
    if p.gold < 1 then raise exception 'Tu n''as pas de booster doré.'; end if;
    gold := true; slots := array['C','C','C','C','E'];
    update tcg2_players set gold = gold - 1 where user_id = p.user_id;
  elsif kind = 'sceau' then
    if p.sceau < 1 then raise exception 'Tu n''as pas de Sceau mythique.'; end if;
    slots := array['R','E','L','M'];
    update tcg2_players set sceau = sceau - 1 where user_id = p.user_id;
  elsif kind = 'mini' then price := 100; slots := array['C','PC','R'];
  elsif kind = 'prestige' then price := 575; slots := array['PC','R','R','E','E'];
  else raise exception 'Booster inconnu.';
  end if;
  if price > 0 then
    perform tcg2x.coins(p.user_id, -price);
    update tcg2_players set bought = bought + 1 where user_id = p.user_id;
  end if;
  foreach s in array slots loop
    key := tcg2x.pick(tcg2x.roll(s));
    if key is not null then keys := keys || key; end if;
  end loop;
  -- Outil de test des admins : rareté garantie sur la dernière carte de ce booster.
  if p.force_r is not null then
    if public.is_admin() then key := tcg2x.pick(p.force_r); if key is not null then keys[array_length(keys, 1)] := key; end if; end if;
    update tcg2_players set force_r = null where user_id = p.user_id;
  end if;
  select coalesce(max(tcg2x.ri(r)), 0), count(*) filter (where tcg2x.ri(r) >= 3) into hi, epics from tcg2_cards where k = any(keys);
  if kind <> 'sceau' then
    -- Garantie épique : après 9 boosters sans épique ou mieux, le suivant (réserve) a une épique minimum.
    update tcg2_players set since_gold = case when hi >= 3 then 0 else since_gold + 1 end where user_id = p.user_id;
    -- Garantie mythique : au 250e booster sans mythique, la dernière carte devient mythique.
    if hi >= 5 then update tcg2_players set since_myth = 0 where user_id = p.user_id;
    elsif p.since_myth + 1 >= 250 then
      key := tcg2x.pick('M'); if key is not null then keys[array_length(keys, 1)] := key; hi := 5; end if;
      update tcg2_players set since_myth = 0 where user_id = p.user_id;
    else update tcg2_players set since_myth = since_myth + 1 where user_id = p.user_id;
    end if;
  end if;
  for i in 1 .. coalesce(array_length(keys, 1), 0) loop
    select * into c from tcg2_cards where k = keys[i];
    isnew := tcg2x.add(p.user_id, keys[i], 1);
    res := res || jsonb_build_object('k', keys[i], 'new', isnew);
    if c.r in ('L','M','S') then insert into tcg2_drops (user_id, name, k, r) values (p.user_id, p.name, c.k, c.r); end if;
  end loop;
  select count(*) filter (where tcg2x.ri(r) >= 3) into epics from tcg2_cards where k = any(keys);
  update tcg2_players set opened = opened + 1, day_open = day_open + 1, wk_open = wk_open + 1,
    day_rare = day_rare + case when exists (select 1 from tcg2_cards where k = any(keys) and tcg2x.ri(r) >= 2) then 1 else 0 end,
    wk_epic = wk_epic + epics, updated_at = now()
  where user_id = p.user_id;
  ev := tcg2x.grant(p.user_id);
  return jsonb_build_object('cards', res, 'gold', gold, 'state', tcg2x.state(p.user_id), 'events', ev);
end $$;

-- Recycler des doublons : { "clé": nombre }. On garde toujours au moins un exemplaire.
create or replace function public.tcg2_recycle(items jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare p tcg2_players; it record; total int := 0; cnt int := 0; r text; ev jsonb;
begin
  p := tcg2x.me();
  if jsonb_typeof(items) <> 'object' then raise exception 'Demande invalide.'; end if;
  for it in select key, value::int as n from jsonb_each_text(items) loop
    if it.n <= 0 then continue; end if;
    perform tcg2x.take(p.user_id, it.key, it.n, 1);
    select c.r into r from tcg2_cards c where c.k = it.key;
    total := total + it.n * tcg2x.recycle_value(r); cnt := cnt + it.n;
  end loop;
  if cnt = 0 then raise exception 'Aucun doublon à recycler.'; end if;
  update tcg2_players set coins = coins + total, recycled = recycled + cnt, day_recycle = day_recycle + cnt, wk_recycle = wk_recycle + cnt where user_id = p.user_id;
  ev := jsonb_build_array(jsonb_build_object('t','recycle','n',cnt,'coins',total)) || tcg2x.grant(p.user_id);
  return jsonb_build_object('state', tcg2x.state(p.user_id), 'events', ev);
end $$;

-- Récompense d'un album complété (saison « se », joueur « pl », ORG « og »).
create or replace function public.tcg2_album(kind text, id text) returns jsonb language plpgsql security definer set search_path = public as $$
declare p tcg2_players; tot int; have int; rw int; sc boolean; ev jsonb;
begin
  p := tcg2x.me();
  if kind not in ('se','pl','og') then raise exception 'Album inconnu.'; end if;
  if p.albums ? (kind || ':' || id) then raise exception 'Récompense déjà récupérée.'; end if;
  select count(*), count(o.k) into tot, have from tcg2_cards c left join tcg2_owned o on o.user_id = p.user_id and o.k = c.k
  where c.active and c.r <> 'S' and case kind when 'se' then c.season_id when 'pl' then c.player_id else c.org_id end = id;
  if tot < 5 then raise exception 'Cet album est trop petit pour une récompense (5 cartes minimum).'; end if;
  -- Sceau mythique seulement pour l'album d'une ORG d'au moins 100 cartes.
  sc := kind = 'og' and tot >= 100;
  if have < tot then raise exception 'Album incomplet : % / %.', have, tot; end if;
  rw := least(case kind when 'se' then 400 when 'pl' then 600 else 2000 end,
              round((case kind when 'se' then 5 when 'pl' then 10 else 4 end) * tot / 5.0) * 5);
  update tcg2_players set albums = albums || jsonb_build_object(kind || ':' || id, now()), coins = coins + rw,
    sceau = sceau + case when sc then 1 else 0 end where user_id = p.user_id;
  ev := jsonb_build_array(jsonb_build_object('t','album','coins',rw,'sceau',sc)) || tcg2x.grant(p.user_id);
  return jsonb_build_object('state', tcg2x.state(p.user_id), 'events', ev);
end $$;

-- Favoris, souhaits, cartes proposées à l'échange, vitrine du profil.
create or replace function public.tcg2_tags(fav text[] default null, wish text[] default null, fortrade text[] default null, show text[] default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p tcg2_players;
begin
  p := tcg2x.me();
  if coalesce(array_length(fav,1),0) > 500 or coalesce(array_length(wish,1),0) > 300 or coalesce(array_length(fortrade,1),0) > 300 or coalesce(array_length(show,1),0) > 6 then
    raise exception 'Liste trop longue.'; end if;
  if exists (select 1 from unnest(coalesce(fav,'{}') || coalesce(wish,'{}') || coalesce(fortrade,'{}') || coalesce(show,'{}')) x where length(x) > 120) then
    raise exception 'Carte inconnue.'; end if;
  update tcg2_players set fav = coalesce(tcg2_tags.fav, tcg2_players.fav), wish = coalesce(tcg2_tags.wish, tcg2_players.wish),
    fortrade = coalesce(tcg2_tags.fortrade, tcg2_players.fortrade), show = coalesce(tcg2_tags.show, tcg2_players.show) where user_id = p.user_id;
  return jsonb_build_object('state', tcg2x.state(p.user_id), 'events', '[]'::jsonb);
end $$;

-- La « vraie boutique » (blague) : compte les tentatives d'achat.
create or replace function public.tcg2_troll() returns jsonb language plpgsql security definer set search_path = public as $$
declare p tcg2_players;
begin
  p := tcg2x.me();
  update tcg2_players set troll = least(troll + 1, 99) where user_id = p.user_id;
  return jsonb_build_object('state', tcg2x.state(p.user_id), 'events', tcg2x.grant(p.user_id));
end $$;

-- ───────────────────────── Échanges ─────────────────────────
-- Les cartes et coquillages proposés sont mis de côté dès l'envoi : impossible de les vendre ou de les donner deux fois.

create or replace function tcg2x.give_all(uid uuid, keys text[]) returns void language plpgsql security definer set search_path = public as $$
declare key text; begin foreach key in array coalesce(keys, '{}') loop perform tcg2x.add(uid, key, 1); end loop; end $$;
create or replace function tcg2x.take_all(uid uuid, keys text[]) returns void language plpgsql security definer set search_path = public as $$
declare it record; begin
  for it in select x as key, count(*)::int as n from unnest(coalesce(keys, '{}')) x group by x loop perform tcg2x.take(uid, it.key, it.n, 0); end loop;
end $$;

create or replace function public.tcg2_trade_new(recipient uuid, give text[], want text[], give_coins int default 0, want_coins int default 0, note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p tcg2_players; id bigint;
begin
  p := tcg2x.me();
  if recipient = p.user_id then raise exception 'Tu ne peux pas échanger avec toi-même.'; end if;
  if not exists (select 1 from tcg2_players where user_id = recipient) then raise exception 'Ce joueur n''a pas encore de partie.'; end if;
  if exists (select 1 from blocks where (blocker = p.user_id and blocked = recipient) or (blocker = recipient and blocked = p.user_id)) then
    raise exception 'Échange impossible avec ce joueur.'; end if;
  if coalesce(array_length(give,1),0) + coalesce(give_coins,0) = 0 or coalesce(array_length(want,1),0) + coalesce(want_coins,0) = 0 then
    raise exception 'Il faut proposer quelque chose et demander quelque chose.'; end if;
  if coalesce(array_length(give,1),0) > 10 or coalesce(array_length(want,1),0) > 10 then raise exception '10 cartes maximum de chaque côté.'; end if;
  if give_coins < 0 or want_coins < 0 or give_coins > 1000000 or want_coins > 1000000 then raise exception 'Montant invalide.'; end if;
  if exists (select 1 from unnest(coalesce(want, '{}')) x left join tcg2_cards c on c.k = x where c.k is null or not c.active) then
    raise exception 'Une des cartes demandées n''existe pas.'; end if;
  if (select count(*) from tcg2_trades where sender = p.user_id and status = 'pending') >= 5 then raise exception 'Tu as déjà 5 échanges en attente.'; end if;
  if exists (select 1 from tcg2_trades where sender = p.user_id and created_at > now() - interval '20 seconds') then
    raise exception 'Attends quelques secondes avant de proposer un autre échange.'; end if;
  perform tcg2x.take_all(p.user_id, give);
  if give_coins > 0 then perform tcg2x.coins(p.user_id, -give_coins); end if;
  insert into tcg2_trades (sender, recipient, give, want, give_coins, want_coins, note)
    values (p.user_id, recipient, coalesce(give,'{}'), coalesce(want,'{}'), coalesce(give_coins,0), coalesce(want_coins,0), nullif(left(trim(note), 200), ''))
    returning tcg2_trades.id into id;
  return jsonb_build_object('id', id, 'state', tcg2x.state(p.user_id), 'events', '[]'::jsonb);
end $$;

create or replace function public.tcg2_trade_answer(trade_id bigint, accept boolean) returns jsonb language plpgsql security definer set search_path = public as $$
declare t tcg2_trades; p tcg2_players; ev jsonb;
begin
  select * into t from tcg2_trades where id = trade_id;
  if not found or t.recipient is distinct from auth.uid() then raise exception 'Échange introuvable.'; end if;
  perform tcg2x.lock2(t.sender, t.recipient);
  p := tcg2x.me();
  select * into t from tcg2_trades where id = trade_id for update;
  if t.status <> 'pending' then raise exception 'Cet échange n''est plus en attente.'; end if;
  if accept then
    perform tcg2x.take_all(t.recipient, t.want);
    if t.want_coins > 0 then perform tcg2x.coins(t.recipient, -t.want_coins); end if;
    perform tcg2x.give_all(t.recipient, t.give);
    if t.give_coins > 0 then perform tcg2x.coins(t.recipient, t.give_coins); end if;
    perform tcg2x.give_all(t.sender, t.want);
    if t.want_coins > 0 then perform tcg2x.coins(t.sender, t.want_coins); end if;
    update tcg2_players set trades = trades + 1 where user_id in (t.sender, t.recipient);
    update tcg2_trades set status = 'accepted', decided_at = now() where id = trade_id;
    perform tcg2x.grant(t.sender);
  else
    perform tcg2x.give_all(t.sender, t.give);
    if t.give_coins > 0 then perform tcg2x.coins(t.sender, t.give_coins); end if;
    update tcg2_trades set status = 'declined', decided_at = now() where id = trade_id;
  end if;
  ev := tcg2x.grant(t.recipient);
  return jsonb_build_object('state', tcg2x.state(t.recipient), 'events', ev);
end $$;

create or replace function public.tcg2_trade_cancel(trade_id bigint) returns jsonb language plpgsql security definer set search_path = public as $$
declare t tcg2_trades; p tcg2_players;
begin
  p := tcg2x.me();
  select * into t from tcg2_trades where id = trade_id for update;
  if not found or t.sender <> p.user_id then raise exception 'Échange introuvable.'; end if;
  if t.status <> 'pending' then raise exception 'Cet échange n''est plus en attente.'; end if;
  perform tcg2x.give_all(t.sender, t.give);
  if t.give_coins > 0 then perform tcg2x.coins(t.sender, t.give_coins); end if;
  update tcg2_trades set status = 'cancelled', decided_at = now() where id = trade_id;
  return jsonb_build_object('state', tcg2x.state(p.user_id), 'events', '[]'::jsonb);
end $$;

-- ───────────────────────── Marché et enchères ─────────────────────────
-- Vente directe ou enchère. La carte est mise de côté dès la mise en vente ; les coquillages d'une enchère dès l'offre.
-- Le vendeur touche 95 % (5 % de taxe). Les enchères se règlent toutes seules (tcg2_market_tick, appelé par le jeu).

create or replace function public.tcg2_market_sell(key text, mode text, amount int, hours int default 24) returns jsonb language plpgsql security definer set search_path = public as $$
declare p tcg2_players;
begin
  p := tcg2x.me();
  if mode not in ('direct','auction') then raise exception 'Type de vente inconnu.'; end if;
  if amount is null or amount < 1 or amount > 1000000 then raise exception 'Prix invalide (entre 1 et 1 000 000).'; end if;
  if mode = 'auction' and hours not in (1, 6, 24, 72) then raise exception 'Durée invalide.'; end if;
  if (select count(*) from tcg2_market where seller = p.user_id and status = 'open') >= 5 then raise exception 'Tu as déjà 5 cartes en vente.'; end if;
  if exists (select 1 from tcg2_market where seller = p.user_id and created_at > now() - interval '15 seconds') then
    raise exception 'Attends quelques secondes avant de remettre une carte en vente.'; end if;
  perform tcg2x.take(p.user_id, key, 1, 0);
  insert into tcg2_market (seller, seller_name, k, mode, price, end_at)
    values (p.user_id, p.name, key, mode, amount, case when mode = 'auction' then now() + hours * interval '1 hour' end);
  return jsonb_build_object('state', tcg2x.state(p.user_id), 'events', '[]'::jsonb);
end $$;

create or replace function public.tcg2_market_buy(listing bigint) returns jsonb language plpgsql security definer set search_path = public as $$
declare L tcg2_market; p tcg2_players; ev jsonb; isnew boolean;
begin
  select * into L from tcg2_market where id = listing;
  if not found then raise exception 'Annonce introuvable.'; end if;
  if L.seller is not null then perform tcg2x.lock2(auth.uid(), L.seller); end if;
  p := tcg2x.me();
  select * into L from tcg2_market where id = listing for update;
  if L.status <> 'open' or L.mode <> 'direct' then raise exception 'Cette carte n''est plus en vente.'; end if;
  if L.seller = p.user_id then raise exception 'C''est ta propre annonce.'; end if;
  perform tcg2x.coins(p.user_id, -L.price);
  isnew := tcg2x.add(p.user_id, L.k, 1);
  if L.seller is not null then
    perform tcg2x.coins(L.seller, floor(L.price * 0.95)::int);
    update tcg2_players set deals = deals + 1 where user_id = L.seller;
    perform tcg2x.grant(L.seller);
  end if;
  update tcg2_players set deals = deals + 1 where user_id = p.user_id;
  update tcg2_market set status = 'sold', buyer = p.user_id, buyer_name = p.name, closed_at = now() where id = listing;
  ev := jsonb_build_array(jsonb_build_object('t','bought','k',L.k,'new',isnew)) || tcg2x.grant(p.user_id);
  return jsonb_build_object('state', tcg2x.state(p.user_id), 'events', ev);
end $$;

create or replace function public.tcg2_market_bid(listing bigint, amount int) returns jsonb language plpgsql security definer set search_path = public as $$
declare L tcg2_market; p tcg2_players; mini int;
begin
  select * into L from tcg2_market where id = listing;
  if not found then raise exception 'Annonce introuvable.'; end if;
  if L.bid_user is not null then perform tcg2x.lock2(auth.uid(), L.bid_user); end if;
  p := tcg2x.me();
  select * into L from tcg2_market where id = listing for update;
  if L.status <> 'open' or L.mode <> 'auction' or now() >= L.end_at then raise exception 'Cette enchère est terminée.'; end if;
  if L.seller = p.user_id then raise exception 'C''est ta propre enchère.'; end if;
  if L.bid_user = p.user_id then raise exception 'Tu as déjà la meilleure offre.'; end if;
  mini := case when L.bid is null then L.price else L.bid + greatest(1, ceil(L.bid * 0.05))::int end;
  if amount is null or amount < mini then raise exception 'L''offre minimum est de % coquillages.', mini; end if;
  if amount > 1000000 then raise exception 'Montant invalide.'; end if;
  perform tcg2x.coins(p.user_id, -amount);
  if L.bid_user is not null then perform tcg2x.coins(L.bid_user, L.bid); end if;
  update tcg2_market set bid_user = p.user_id, bid_name = p.name, bid = amount, nb = nb + 1,
    end_at = case when end_at - now() < interval '1 minute' then now() + interval '1 minute' else end_at end
  where id = listing;
  return jsonb_build_object('state', tcg2x.state(p.user_id), 'events', '[]'::jsonb);
end $$;

create or replace function public.tcg2_market_cancel(listing bigint) returns jsonb language plpgsql security definer set search_path = public as $$
declare L tcg2_market; p tcg2_players;
begin
  p := tcg2x.me();
  select * into L from tcg2_market where id = listing for update;
  if not found or L.seller is distinct from p.user_id then raise exception 'Annonce introuvable.'; end if;
  if L.status <> 'open' then raise exception 'Cette annonce est terminée.'; end if;
  if L.bid_user is not null then raise exception 'Il y a déjà une offre : l''enchère doit aller à son terme.'; end if;
  perform tcg2x.add(p.user_id, L.k, 1);
  update tcg2_market set status = 'cancelled', closed_at = now() where id = listing;
  return jsonb_build_object('state', tcg2x.state(p.user_id), 'events', '[]'::jsonb);
end $$;

-- Règle les enchères terminées et met en vente les 3 mythiques du jour (même tirage pour tout le monde).
create or replace function public.tcg2_market_tick() returns void language plpgsql security definer set search_path = public as $$
declare L tcg2_market; d date := tcg2x.paris_day(); i int; key text; fin timestamptz;
begin
  if auth.uid() is null or not public.tcg2_can_play() then return; end if;
  for L in select * from tcg2_market where status = 'open' and mode = 'auction' and end_at <= now() order by id limit 30 loop
    perform tcg2x.lock2(coalesce(L.seller, L.bid_user), coalesce(L.bid_user, L.seller));
    select * into L from tcg2_market where id = L.id and status = 'open' for update skip locked;
    if not found then continue; end if;
    if L.bid_user is not null then
      perform tcg2x.add(L.bid_user, L.k, 1);
      if L.seller is not null then
        perform tcg2x.coins(L.seller, floor(L.bid * 0.95)::int);
        update tcg2_players set deals = deals + 1 where user_id = L.seller;
      end if;
      update tcg2_players set deals = deals + 1 where user_id = L.bid_user;
      update tcg2_market set status = 'sold', buyer = L.bid_user, buyer_name = L.bid_name, closed_at = now() where id = L.id;
    else
      if L.seller is not null then perform tcg2x.add(L.seller, L.k, 1); end if;
      update tcg2_market set status = 'unsold', closed_at = now() where id = L.id;
    end if;
  end loop;
  if not exists (select 1 from tcg2_market where daily = d) then
    perform pg_advisory_xact_lock(hashtext('tcg2-daily'));
    if not exists (select 1 from tcg2_market where daily = d) then
      fin := (d + time '22:00') at time zone 'Europe/Paris';
      if fin < now() + interval '2 hours' then fin := fin + interval '1 day'; end if;
      i := 0;
      for key in select k from tcg2_cards where active and r = 'M' order by random() limit 3 loop
        i := i + 1;
        insert into tcg2_market (seller, seller_name, k, mode, price, end_at, daily, slot) values (null, 'ORG-Central', key, 'auction', 500, fin, d, i);
      end loop;
    end if;
  end if;
  delete from tcg2_market where status in ('sold','unsold','cancelled') and closed_at < now() - interval '30 days';
  delete from tcg2_drops where created_at < now() - interval '30 days';
end $$;

-- ───────────────────────── Tchat ─────────────────────────

-- Un message peut contenir une carte : « offer » (je la propose, il faut l'avoir) ou « want » (je la cherche).
alter table public.tcg2_chat add column if not exists card text;
alter table public.tcg2_chat add column if not exists kind text;
drop function if exists public.tcg2_chat_send(text);
create or replace function public.tcg2_chat_send(body text, card text default null, kind text default null) returns void language plpgsql security definer set search_path = public as $$
declare p tcg2_players; b text := coalesce(trim(body), '');
begin
  p := tcg2x.me();
  if card is not null then
    if kind not in ('offer','want') then raise exception 'Type de carte inconnu.'; end if;
    if not exists (select 1 from tcg2_cards c where c.k = card and c.active) then raise exception 'Carte inconnue.'; end if;
    if kind = 'offer' and not exists (select 1 from tcg2_owned o where o.user_id = p.user_id and o.k = card) then raise exception 'Tu n''as pas cette carte.'; end if;
    if b = '' then b := case kind when 'offer' then 'Je propose cette carte.' else 'Je cherche cette carte.' end; end if;
  else kind := null;
  end if;
  if b = '' then raise exception 'Message vide.'; end if;
  if exists (select 1 from tcg2_chat where user_id = p.user_id and created_at > now() - interval '3 seconds') then
    raise exception 'Doucement : un message toutes les 3 secondes.'; end if;
  insert into tcg2_chat (user_id, name, body, card, kind) values (p.user_id, p.name, left(b, 300), card, kind);
  delete from tcg2_chat where created_at < now() - interval '14 days';
end $$;

create or replace function public.tcg2_chat_delete(msg bigint) returns void language plpgsql security definer set search_path = public as $$
begin
  delete from tcg2_chat where id = msg and (user_id = auth.uid() or public.is_admin());
end $$;

-- ───────────────────────── Classements ─────────────────────────

create or replace function public.tcg2_board(kind text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare col text; res jsonb; mine jsonb;
begin
  col := case kind when 'uniq' then 'uniq' when 'myth' then 'myth' when 'albums' then 'nalb' when 'ach' then 'nach' when 'opened' then 'opened' end;
  if col is null or auth.uid() is null then return '[]'; end if;
  execute format('select coalesce(jsonb_agg(x), ''[]'') from (select user_id as id, name, avatar, %1$I as v, rank() over (order by %1$I desc) as rank from tcg2_players where %1$I > 0 order by %1$I desc, updated_at limit 50) x', col) into res;
  execute format('select to_jsonb(x) from (select user_id as id, name, avatar, %1$I as v, (select count(*) + 1 from tcg2_players q where q.%1$I > p.%1$I) as rank from tcg2_players p where user_id = auth.uid()) x', col) into mine;
  return jsonb_build_object('top', res, 'me', mine);
end $$;

-- ───────────────────────── Admin ─────────────────────────

create or replace function tcg2x.admin() returns void language plpgsql stable security definer set search_path = public as $$
begin if not public.is_admin() then raise exception 'Réservé aux admins.'; end if; end $$;

-- Retire des cartes du jeu : chaque exemplaire possédé est remboursé (valeur de recyclage), les ventes en cours sont annulées.
create or replace function tcg2x.deactivate(keys text[]) returns int language plpgsql security definer set search_path = public as $$
declare L record; o record; n int := 0;
begin
  update tcg2_cards set active = false, updated_at = now() where k = any(keys) and active;
  get diagnostics n = row_count;
  for L in select * from tcg2_market where status = 'open' and k = any(keys) for update loop
    if L.bid_user is not null then perform tcg2x.coins(L.bid_user, L.bid); end if;
    if L.seller is not null then perform tcg2x.add(L.seller, L.k, 1); end if;
    update tcg2_market set status = 'cancelled', closed_at = now() where id = L.id;
  end loop;
  for o in select ow.user_id, ow.k, ow.n, c.r from tcg2_owned ow join tcg2_cards c on c.k = ow.k where ow.k = any(keys) loop
    update tcg2_players set coins = coins + o.n * tcg2x.recycle_value(o.r) where user_id = o.user_id;
    delete from tcg2_owned where user_id = o.user_id and k = o.k;
  end loop;
  return n;
end $$;

-- Envoi du catalogue par paquets (généré dans le jeu à partir du wiki). Les raretés choisies à la main sont gardées,
-- les cartes retirées à la main restent retirées.
create or replace function public.tcg2_admin_cards(rows jsonb, sync text) returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform tcg2x.admin();
  insert into tcg2_cards (k, r, r_auto, t, player_id, org_id, season_id, no, d, art, active, sync, updated_at)
  select x->>'k', x->>'r', x->>'r', x->>'t', x->>'pl', x->>'og', x->>'se', x->>'no', coalesce(x->'d', '{}'), nullif(x->>'art', ''), true, sync, now()
  from jsonb_array_elements(rows) x
  on conflict (k) do update set
    r = case when tcg2_cards.r_fixed then tcg2_cards.r else excluded.r end,
    r_auto = excluded.r_auto, t = excluded.t, player_id = excluded.player_id, org_id = excluded.org_id, season_id = excluded.season_id,
    no = excluded.no, d = excluded.d, sync = excluded.sync, updated_at = now(),
    art = case when tcg2_cards.art_fixed then tcg2_cards.art else excluded.art end,
    active = not tcg2_cards.removed;
  get diagnostics n = row_count;
  return n;
end $$;

-- Fin de l'envoi : seules les cartes qui n'existent plus dans le wiki (fiche, saison ou ORG supprimée) sortent du tirage.
create or replace function public.tcg2_admin_cards_done(sync text) returns jsonb language plpgsql security definer set search_path = public as $$
declare gone text[]; n int;
begin
  perform tcg2x.admin();
  if (select count(*) from tcg2_cards where tcg2_cards.sync = tcg2_admin_cards_done.sync) < 100 then raise exception 'Catalogue incomplet, rien n''a été retiré.'; end if;
  select array_agg(k) into gone from tcg2_cards where active and tcg2_cards.sync is distinct from tcg2_admin_cards_done.sync;
  n := tcg2x.deactivate(coalesce(gone, '{}'));
  update tcg2_config set cat = tcg2_admin_cards_done.sync, updated_at = now() where id = 1;
  return jsonb_build_object('active', (select count(*) from tcg2_cards where active), 'removed', n);
end $$;

-- Retirer (ou remettre) À LA MAIN toutes les cartes d'une fiche joueur. Les exemplaires possédés sont remboursés.
create or replace function public.tcg2_admin_optout(pid text, refuse boolean) returns jsonb language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  perform tcg2x.admin();
  update tcg2_cards set removed = refuse where player_id = pid;
  if refuse then
    n := tcg2x.deactivate(coalesce((select array_agg(k) from tcg2_cards where player_id = pid), '{}'));
  else
    update tcg2_cards set active = true, updated_at = now() where player_id = pid and not active and sync = (select split_part(cat, '~', 1) from tcg2_config where id = 1);
    get diagnostics n = row_count;
  end if;
  update tcg2_config set cat = split_part(coalesce(cat, ''), '~', 1) || '~' || extract(epoch from now())::bigint, updated_at = now() where id = 1;
  return jsonb_build_object('cards', n);
end $$;

-- Retirer (ou remettre) À LA MAIN une seule carte.
create or replace function public.tcg2_admin_remove(key text, refuse boolean) returns jsonb language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  perform tcg2x.admin();
  update tcg2_cards set removed = refuse where k = key;
  if refuse then n := tcg2x.deactivate(array[key]);
  else update tcg2_cards set active = true, updated_at = now() where k = key and not active; get diagnostics n = row_count; end if;
  update tcg2_config set cat = split_part(coalesce(cat, ''), '~', 1) || '~' || extract(epoch from now())::bigint, updated_at = now() where id = 1;
  return jsonb_build_object('cards', n);
end $$;

create or replace function public.tcg2_admin_rarity(key text, rarity text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform tcg2x.admin();
  if rarity is null then update tcg2_cards set r = coalesce(r_auto, r), r_fixed = false where k = key;
  elsif rarity in ('C','PC','R','E','L','M','S') then update tcg2_cards set r = rarity, r_fixed = true where k = key;
  else raise exception 'Rareté inconnue.'; end if;
  update tcg2_config set cat = split_part(coalesce(cat, ''), '~', 1) || '~' || extract(epoch from now())::bigint, updated_at = now() where id = 1;
end $$;

create or replace function public.tcg2_admin_open(on_off boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  perform tcg2x.admin();
  update tcg2_config set open = on_off, launch_at = case when on_off and launch_at is null then now() else launch_at end, updated_at = now() where id = 1;
end $$;

-- Pour tester : garantit une rareté (C, PC, R, E, L, M, S) sur la dernière carte de mon prochain booster. null = annuler.
create or replace function public.tcg2_admin_force(rarity text) returns jsonb language plpgsql security definer set search_path = public as $$
declare p tcg2_players;
begin
  perform tcg2x.admin(); p := tcg2x.me();
  if rarity is not null and rarity not in ('C','PC','R','E','L','M','S') then raise exception 'Rareté inconnue.'; end if;
  update tcg2_players set force_r = rarity where user_id = p.user_id;
  return jsonb_build_object('state', tcg2x.state(p.user_id), 'events', '[]'::jsonb);
end $$;

-- Changer l'image d'une carte (lien https), ou remettre l'image d'origine (null).
create or replace function public.tcg2_admin_art(key text, url text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform tcg2x.admin();
  if url is not null and url !~ '^https://' then raise exception 'Le lien doit commencer par https://'; end if;
  update tcg2_cards set art = url, art_fixed = url is not null, updated_at = now() where k = key;
  update tcg2_config set cat = split_part(coalesce(cat, ''), '~', 1) || '~' || extract(epoch from now())::bigint, updated_at = now() where id = 1;
end $$;

-- Pour tester : remplit ma réserve, 1 000 coquillages, 2 boosters dorés, 1 Sceau.
create or replace function public.tcg2_admin_boost() returns jsonb language plpgsql security definer set search_path = public as $$
declare p tcg2_players;
begin
  perform tcg2x.admin(); p := tcg2x.me();
  update tcg2_players set stock = greatest(stock, tcg2x.max_stock()), coins = coins + 1000, gold = gold + 2, sceau = sceau + 1 where user_id = p.user_id;
  return jsonb_build_object('state', tcg2x.state(p.user_id), 'events', '[]'::jsonb);
end $$;

-- Remet une partie à zéro (la sienne pour tester, ou celle d'un joueur).
create or replace function public.tcg2_admin_reset(uid uuid) returns void language plpgsql security definer set search_path = public as $$
declare L record; t record;
begin
  perform tcg2x.admin();
  for L in select * from tcg2_market where status = 'open' and bid_user = uid for update loop
    update tcg2_market set bid_user = null, bid_name = null, bid = null where id = L.id;
  end loop;
  for t in select * from tcg2_trades where recipient = uid and status = 'pending' for update loop
    perform tcg2x.give_all(t.sender, t.give);
    if t.give_coins > 0 then perform tcg2x.coins(t.sender, t.give_coins); end if;
  end loop;
  delete from tcg2_players where user_id = uid;
end $$;

-- Avant la réouverture : efface TOUTES les parties (le catalogue est gardé). Il faut écrire le texte exact.
create or replace function public.tcg2_admin_wipe(confirm text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform tcg2x.admin();
  if confirm is distinct from 'TOUT EFFACER' then raise exception 'Écris exactement TOUT EFFACER.'; end if;
  delete from tcg2_market; delete from tcg2_trades; delete from tcg2_chat; delete from tcg2_drops; delete from tcg2_owned; delete from tcg2_players;
  update tcg2_config set launch_at = null where id = 1;
end $$;

-- ───────────────────────── Droits ─────────────────────────
-- Les fonctions internes (schéma tcg2x) ne sont appelables par personne depuis le site.
revoke all on all functions in schema tcg2x from public, anon, authenticated;
do $$ declare f text; begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'tcg2\_%' loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
grant execute on function public.tcg2_can_play() to anon;
