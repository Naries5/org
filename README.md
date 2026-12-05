# ORG-Central

Wiki communautaire des ORGs et speeds françaises : saisons, classements, tableaux des votes, awards, inscriptions.

Site statique (un seul `index.html`) + [Supabase](https://supabase.com) pour la base de données, la connexion Discord et les images.

## Mise en ligne

### 1. Base de données (Supabase)
1. Ouvre ton projet Supabase → **SQL Editor** → **New query**.
2. Colle tout le contenu de `supabase/schema.sql`, puis **Run**.

### 2. Connexion Discord
1. Va sur <https://discord.com/developers/applications> → **New Application** → nom « ORG-Central ».
2. Onglet **OAuth2** : copie le **Client ID** et clique **Reset Secret** pour obtenir le **Client Secret**.
3. Dans **Redirects**, ajoute l'adresse donnée par Supabase (Supabase → **Authentication → Providers → Discord**, champ « Callback URL », du type `https://xxxx.supabase.co/auth/v1/callback`).
4. Dans Supabase → **Authentication → Providers → Discord** : active-le, colle le Client ID et le Client Secret, enregistre.

### 3. Configuration du site
Dans `config.js`, remplace les deux valeurs par celles de Supabase → **Project Settings → API** :
- `supabaseUrl` = « Project URL »
- `supabaseAnonKey` = clé « anon public »

(La clé « anon » est faite pour être publique : la sécurité est assurée par les règles de `schema.sql`.)

### 4. Mise en ligne (Vercel)
1. <https://vercel.com> → connexion avec GitHub → **Add New → Project** → choisis ce dépôt → **Deploy** (aucun réglage à changer).
2. Copie l'adresse du site (ex. `https://org-central.vercel.app`) et ajoute-la dans Supabase → **Authentication → URL Configuration** : « Site URL » et « Redirect URLs ».

### 5. Devenir admin et importer les données
1. Ouvre le site, clique **Se connecter avec Discord**.
2. Dans Supabase → SQL Editor, lance :
   `update public.profiles set role = 'admin' where discord_name = 'TON_PSEUDO_DISCORD';`
3. Recharge le site : un bouton **Admin** apparaît. Dans **Admin → Importer des données**, choisis le fichier `org-central-export.json` téléchargé depuis l'ancien site (bouton « Exporter les données » sur son accueil).

## Rôles
- **Admin** : tout, y compris rôles, hosts, validation des « C'est moi ».
- **Host** : crée des joueurs, modifie uniquement les ORGs qui lui sont attribuées (Admin → Comptes et rôles).
- **Joueur** : s'inscrit aux saisons ouvertes, demande à relier sa fiche (« C'est moi »), modifie sa photo, sa bio et ses pronoms une fois reliée.

## Speeds (`/speed`)
Mini-site pour les survivor speeds Discord : profils joueurs avec code, épreuves, éliminations, classements.
- **Mise en place** : lancer `update-35-speed.sql`, `update-36-speed-cast.sql`, `update-37-speed-debut.sql`, `update-38-speed-equipes.sql`, `update-39-speed-conseil.sql`, `update-40-speed-resultat.sql`, `update-41-speed-tours.sql`, `update-42-speed-tour-secret.sql`, `update-43-speed-pilotage.sql`, `update-44-speed-conseils.sql`, `update-45-speed-depart.sql`, `update-46-speed-video.sql`, `update-47-speed-tour-epreuve.sql`, `update-48-speed-pedantix.sql`, `update-49-speed-pedantix-lemmes.sql`, `update-50-speed-pedantix-proximite.sql`, `update-51-speed-vocabulaire.sql`, `update-52-speed-pedantix-mots-outils.sql`, `update-53-speed-bibliotheque.sql`, `update-54-speed-stratege.sql`, `update-55-speed-stratege-mots.sql`, `update-56-speed-mastermind.sql`, `update-57-speed-sorties.sql`, `update-58-speed-chrono.sql` puis `update-59-speed-cluedo.sql` dans Supabase (dans l'ordre ; ne pas relancer les anciens fichiers ensuite) (une seule fois).
- **Cast secret** : tant qu'il n'est pas révélé (réglages de la speed), chaque joueur ne voit que son profil et sa propre place. Le compteur F part du nombre de places (16 par défaut) moins les éliminés.
- **Images des personnages** : choisies sur AniList (ou importées) depuis le formulaire joueur, une fois, puis réutilisées (table `speed_characters`).
- **Équipes et conseil** : tirage au sort des équipes (début, swap), merge, immunités et votes en plus par joueur ; classements par équipe.
- **Admin** : Préparation (Joueurs, Épreuves, Programme, Réglages) et En direct (frise des tours, bouton « Étape suivante », aperçu de l'écran joueur, joueurs connectés). Réglages : réinitialiser la partie, dupliquer en speed de test.
- **Tours** : « Commencer le tour N » ; au tour 1, cast reveal joueur par joueur puis mélange animé des équipes ; swap au premier tour d'un nouveau bloc ; programme des tours modifiable.
- **Déroulé** (menu admin) : la phase que voient les joueurs — avant le début, épreuve, immunisés, temps de parole (compte à rebours), conseil (vote avec bulletin écrit à la main), dépouillement (bulletins révélés un par un par l'organisateur), résultat.
- **Date de début** : facultative ; les joueurs voient « La speed n'a pas encore commencé » et un décompte.
- **Joueurs** : `/speed`, connexion avec le code envoyé par l'organisateur (pas de compte nécessaire).
- **Organisation** : `/speed/admin`, réservé aux admins et au propriétaire du site (connexion Discord).
- Fichiers dans `speed-files/`. Les types d'épreuves sont dans `speed-files/types.js` (un objet par type : formulaire admin, affichage joueur, correction).
