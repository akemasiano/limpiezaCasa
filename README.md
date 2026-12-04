# Limpieza — Le ménage à votre rythme

PWA en français et en espagnol d’Espagne pour suivre le ménage de la maison, sans framework.
Le mode local fonctionne sans compte ; une maison partagée utilise Supabase Auth et PostgreSQL.
Compatible avec GitHub Pages et installable sur
iPhone et Android. Casa est une application indépendante, sans affiliation à Qleany.

## Suivre son ménage

Ajouter une tâche avec une pièce, une fréquence et,
facultativement, la date du dernier ménage. Sans date, la tâche est immédiatement
à faire. Le bouton **C’est fait** enregistre la date du jour et relance son compteur.
**Modifier** permet de corriger la date, de changer la pièce ou de supprimer la
tâche. Les exemples sont facultatifs et modifiables. Les filtres permettent de
voir une pièce ou uniquement les tâches à faire.

À la création comme à la modification, choisir **Journalier**, **Chaque X jours**,
**Hebdomadaire**, **Chaque X semaines**, **Mensuel** ou **Chaque X mois**.
Les choix variables affichent une quantité réglable avec **− / +** ou par saisie.
La quantité minimale est 1 ; les limites sont 3650 jours, 521 semaines et 120 mois.
Les tâches déjà enregistrées conservent exactement leur fréquence en jours :
une ancienne fréquence de 30 jours n’est pas transformée en mois calendaire.

Les jours et semaines utilisent les jours de présence (une semaine = 7 jours).
Les mois sont **calendaires**, calculés depuis le dernier ménage ou la dernière
occurrence ignorée, au même numéro de jour ou au dernier jour du mois cible :
le 31 janvier + 1 mois donne le 28 février (29 en année bissextile), et + 2 mois
donne le 31 mars. Les absences repoussent l’échéance d’autant de jours, sans
compter deux fois les absences qui se chevauchent. Une nouvelle validation ou
une occurrence ignorée redémarre le calcul depuis sa propre date. Pour une
fréquence mensuelle, on peut aussi fixer un jour du mois ; s’il n’existe pas,
le dernier jour du mois est retenu.

Chaque tâche a une **durée estimée en minutes**, modifiable entre 1 et 1440 minutes.
Les tâches existantes et les anciennes sauvegardes reçoivent **15 minutes** par
défaut. L’accueil indique le temps **restant aujourd’hui** : somme des durées des
tâches à faire, toutes pièces confondues, indépendamment des filtres. Le total
diminue lorsqu’une tâche est faite ou ignorée ; il vaut zéro pendant une absence.

Quand la liste est vide, **Composer ma routine** ouvre des idées de tâches rangées
par pièce. Le même catalogue reste accessible depuis **Ajouter des suggestions**
dans la liste des tâches ; les suggestions déjà ajoutées sont signalées. Sélectionner
celles qui conviennent puis les ajouter ; elles démarrent sans historique et restent
modifiables comme toute autre tâche.

**Quick Qlean** demande le temps disponible, de 5 à 240 minutes, puis propose une
sélection de tâches qui tient dans cette durée. Les tâches dues et celles dont au
moins la moitié de la fréquence s’est écoulée passent en premier ; le retard est
comparé à la fréquence de chaque tâche. Valider une tâche réduit le temps restant
et actualise les suggestions. Une absence met la session en pause.

**Ignorer cette fois** passe l’occurrence sans enregistrer de ménage : la date du
dernier ménage reste inchangée, et le délai habituel redémarre aujourd’hui selon
la fréquence choisie. Par exemple, une tâche hebdomadaire ignorée le 24 redevient à
faire le 31, sans absence entre-temps. L’occurrence ignorée reste identifiable
dans la liste complète ; **Rétablir cette occurrence** permet d’annuler ce choix
avant la prochaine échéance. On peut aussi effectuer la tâche plus tôt avec
**C’est fait**. Les actions de validation et d’ignorance sont bloquées en vacances.

En **mode local**, les données sont enregistrées dans le stockage du navigateur,
sans synchronisation entre appareils. En **maison partagée**, une copie locale
et les changements en attente sont conservés jusqu’à leur synchronisation.
Supprimer les données du site efface les données locales et les changements
partagés pas encore synchronisés, mais pas les données déjà sur Supabase.
Un échec de lecture bloque les modifications
pour ne pas écraser les données existantes ; un échec d’écriture est affiché
et n’est jamais présenté comme un enregistrement réussi.

## Interface sur téléphone

Le sélecteur de langue dans l’en-tête permet de choisir **Français** ou
**Español (España)**. Le choix est mémorisé sur cet appareil, séparément des
tâches et des sauvegardes. Le changement recharge Casa dans la même vue ;
les textes de l’interface, les messages et les dates utilisent la langue choisie.
Les noms des tâches et des pièces déjà enregistrés restent inchangés.

Quatre vues distinctes évitent de charger l’accueil : **Maison** affiche uniquement
le résumé, les tâches et leurs filtres ; **Calendrier** affiche les réalisations ;
**Absences** regroupe les pauses et leur
historique ; **Données** regroupe les sauvegardes, la restauration, la protection
du stockage et l’aide à l’installation. Un rappel apparaît sur Maison pendant
une absence active. La navigation conserve les données et les filtres ; les liens
directs (`#maison`, `#calendrier`, `#absences`, `#donnees`) et le retour du navigateur fonctionnent.
Sur téléphone, une barre en bas permet de changer de vue ou d’ajouter une tâche.
Sur ordinateur, la navigation apparaît en haut. Les tâches s’affichent
sur une seule colonne et les contrôles offrent une zone tactile d’au moins
48 pixels. Les formulaires s’ouvrent en panneau bas défilable ; les champs
restent à 16 pixels pour éviter le zoom automatique de saisie sur iPhone.
L’interface tient compte des zones de sécurité de l’écran.

## Consulter le calendrier

La vue **Calendrier** propose un mois complet ou une semaine, du lundi au dimanche.
Les flèches changent de mois ou de semaine ; **Aujourd’hui** revient à la date du jour.
Chaque jour indique le nombre de tâches réalisées. Sélectionner une date affiche
en dessous les tâches, leur pièce, leur durée estimée et leur fréquence au moment
du ménage. Le total des minutes est une estimation, pas une durée chronométrée.
Au clavier, les flèches parcourent les dates ; Début et Fin sélectionnent le lundi
et le dimanche de la semaine.

Chaque clic sur **C’est fait** conserve une réalisation, sans doublon pour une même
tâche le même jour. Les informations historiques ne changent pas si la tâche est
renommée, modifiée ou supprimée. Corriger le champ **Dernier ménage** déplace
l’occurrence correspondante vers la nouvelle date (ou l’efface si le champ est vidé),
sans modifier les autres réalisations. Une occurrence ignorée n’est pas un ménage
réalisé et n’apparaît donc pas dans ce calendrier.

Les données précédentes ne conservaient que la dernière date de ménage de chaque
tâche : cette date est reprise avec les informations connues, mais les réalisations
plus anciennes ne peuvent pas être reconstituées. L’historique est inclus dans les
sauvegardes et, en maison partagée, synchronisé avec les autres membres.

En maison partagée, **C’est fait** conserve aussi le prénom de la personne
connectée, renseigné manuellement dans `public.user_profiles.prenom`.
Le prénom saisi est utilisé tel quel (hors espaces de début et de fin),
sans extraction depuis l’email. Seul ce prénom, pas l’email complet, est ajouté
à la réalisation. Il apparaît sous le dernier ménage dans **Maison** et dans
les détails du **Calendrier**, et reste conservé dans les sauvegardes et après
une correction de date. Une nouvelle validation du même jour ne remplace pas
la personne initiale. Les anciennes réalisations, le mode local et les dates
saisies manuellement sans réalisation existante, ainsi que les comptes sans
prénom renseigné, indiquent **Non renseigné** :
leur auteur ne peut pas être reconstitué.

Pour une installation Supabase existante, réexécuter
[supabase/shared-house.sql](supabase/shared-house.sql) avant d’utiliser cette
fonctionnalité : la migration crée les profils des comptes existants, ajoute
`completed_by` et met à jour les fonctions de lecture et d’écriture,
sans attribuer les anciennes réalisations.

Dans le **Table Editor** Supabase, ouvrir `user_profiles` et remplir `prenom`
pour chaque `user_id` (l’identifiant du compte dans **Authentication → Users**).
Les profils ne sont modifiables que par l’administrateur. Pour identifier
les lignes par email depuis le SQL Editor :

```sql
select u.email, p.user_id, p.prenom
from public.user_profiles p
join auth.users u on u.id = p.user_id
order by u.email;
```

Après une modification, utiliser **Actualiser l’accès** dans Casa, ou attendre
la prochaine synchronisation de la maison. Le prénom est conservé dans le cache
du compte pour les validations hors ligne. Changer un prénom n’altère pas les
réalisations déjà enregistrées. Pour un compte créé après la migration,
ajouter son `user_id` dans `user_profiles` ou réexécuter la migration :
les prénoms déjà saisis ne sont pas écrasés.

## Partager une maison avec Supabase

### Configuration

1. Dans Supabase, créer les tables initiales `households`, `household_members`,
   `tasks` et `vacations`, avec les contraintes de fréquence/durée et les politiques
   RLS d’appartenance. `household_members` doit autoriser chaque utilisateur à lire
   uniquement sa propre inscription ; `households` uniquement ses maisons.
   Les clients ne peuvent pas créer/modifier les maisons ni leurs membres.
2. Dans **Authentication**, désactiver les inscriptions publiques. Créer les deux
   comptes e-mail/mot de passe manuellement avec **Auto Confirm** ; aucun SMTP
   n’est nécessaire. Chacun utilise son compte, sans accès administrateur Supabase.
3. Créer une maison et ajouter les deux identifiants Auth dans `household_members`,
   depuis le SQL Editor administrateur.
4. Exécuter [supabase/shared-house.sql](supabase/shared-house.sql). Cette migration
   complète les tables existantes avec l’historique et une révision. Les lectures
   et écritures passent par `casa_read` et `casa_save`, avec vérification explicite
   de l’utilisateur et de son appartenance. Une écriture est transactionnelle :
   tâches, absences et réalisations changent ensemble ou pas du tout.
   Les écritures REST directes sur les tâches/absences sont retirées pour ne pas
   contourner la révision. Les deux fonctions refusent les appels anonymes.
5. Configurer l’URL du projet et sa **clé publishable** dans
   [supabase-config.js](supabase-config.js). Ce fichier est public : ne jamais y
   mettre de clé `service_role`/secrète, de mot de passe ou d’identifiant PostgreSQL.
   Le site attendu est `https://akemasiano.github.io/limpiezaCasa/`.

La migration n’efface pas les données lors de son installation et peut être
réexécutée. Elle suppose les quatre tables initiales et leurs politiques/grants
de lecture déjà en place. Toute nouvelle maison ou modification des membres
reste une action administrateur, pas une action offerte par l’application.

### Utilisation

- Dans **Données → Maison partagée**, se connecter. La maison unique s’ouvre
  automatiquement ; sinon choisir une maison puis **Ouvrir la maison**.
  Le bandeau indique toujours si les données sont locales ou partagées.
- Sur l’appareil contenant les anciennes données, utiliser **Importer mes données
  locales dans cette maison** et confirmer. Cela ajoute une copie avec de nouveaux
  identifiants, y compris l’historique de tâches supprimées, sans écraser les
  données partagées ni modifier l’original local. Importer une seule fois pour
  éviter les doublons ; l’application mémorise l’importation pour ce compte/maison
  tant que sa copie partagée sur cet appareil n’est pas effacée, notamment à la
  déconnexion. Après une déconnexion, ne réimportez pas la même copie locale.
- L’autre personne se connecte avec son propre compte et voit la même maison.
  La synchronisation s’effectue après chaque changement, toutes les **15 secondes**
  lorsque Casa est visible, au retour dans l’application et après reconnexion.
  **Synchroniser maintenant** permet de la déclencher manuellement.
- Hors ligne, une maison déjà chargée reste utilisable avec un statut explicite.
  Les changements sont conservés séparément pour chaque compte/maison. Une première
  connexion et une première lecture de la maison nécessitent Internet.
  Ne pas effacer les données du site avant que le bandeau affiche **Synchronisé**.
- Les changements concernant des tâches/absences différentes sont fusionnés.
  Si le même élément change sur les deux appareils, aucune version n’est écrasée
  automatiquement : comparer puis choisir dans **Données**. Une tâche et tout son
  historique constituent un seul élément pour conserver les corrections de dates
  cohérentes. Les autres changements sont conservés quel que soit le choix.
  Si la version distante change à nouveau pendant la résolution, il faut la revoir.
- Une réponse réseau perdue n’entraîne pas de double réalisation : la prochaine
  lecture reconnaît une écriture déjà appliquée. Les changements en attente ne
  disparaissent pas si la synchronisation échoue.
- Pour éviter les courses de stockage entre fenêtres, un seul onglet par
  compte/maison peut utiliser sa copie partagée dans un même navigateur (**Web
  Locks**, HTTPS/localhost et navigateur récent requis). Les deux téléphones
  peuvent évidemment fonctionner simultanément. Un formulaire de tâche devenu
  périmé est bloqué à l’enregistrement, sans perdre la saisie silencieusement.
- **Utiliser les données locales** conserve la session et les changements partagés
  en attente, mais affiche la collection locale séparée. **Se déconnecter** demande
  confirmation avant d’effacer les copies partagées de ce compte sur cet appareil,
  y compris les changements non synchronisés. Exporter d’abord si nécessaire.
  Une expiration de session masque la maison sans effacer son journal en attente.

Le service worker ne met en cache que les fichiers publics de Casa, jamais les
réponses Supabase. Une clé publique n’accorde pas l’accès aux données :
l’authentification et les contrôles côté PostgreSQL restent indispensables.
Un accès refusé bloque les modifications ; hors ligne, une révocation ne peut
être connue qu’à la prochaine connexion. Les appareils doivent donc rester
protégés par leur verrouillage système. Sauvegardes et copies partagées contiennent
des informations privées sur votre maison.

## Protéger ses données et changer d’iPhone

La section **Protéger mes données** propose trois actions :

- **Protéger le stockage local** appelle `navigator.storage.persist()` après
  un clic, si disponible. Le statut indique si la protection est accordée,
  refusée, indisponible ou impossible à vérifier. Elle n’est jamais garantie :
  le navigateur décide, et elle ne protège pas d’un effacement volontaire.
- **Sauvegarder dans un fichier** produit un fichier JSON versionné contenant
  toutes les tâches, pièces, fréquences, durées estimées, dates de dernier ménage,
  dernières occurrences ignorées, absences et historique des réalisations.
  Le format de sauvegarde v4 conserve les instantanés du calendrier ainsi que
  les unités jours/semaines/mois. Les sauvegardes v1 à v3 restent importables ;
  les v1 et v2 conservent leurs fréquences d’origine en jours.
  Si le partage de fichiers est disponible, choisir **Enregistrer dans Fichiers**
  puis iCloud Drive dans la feuille de partage iOS. Sinon, récupérer le fichier
  dans les téléchargements. Vérifier sa présence : Casa ne peut pas vérifier
  que le fichier a effectivement été conservé. Un partage annulé est signalé.
- **Restaurer une sauvegarde**, disponible uniquement en mode local, lit et valide entièrement un fichier Casa
  (10 Mo maximum), puis demande confirmation avec sa date et son contenu.
  La restauration **remplace** les données actuelles, sans fusion. Une annulation,
  un fichier invalide ou une erreur d’écriture ne remplace pas les données.
  Une sauvegarde valide peut aussi remplacer un stockage illisible après
  confirmation explicite ; les autres modifications restent bloquées.

Sur iPhone, installer Casa sur l’écran d’accueil et l’utiliser depuis son icône,
hors navigation privée. Le stockage peut différer entre Safari et l’application
installée : exporter puis restaurer permet de transférer le suivi si nécessaire.
Conserver une copie hors du stockage de Casa, idéalement dans iCloud Drive, et la
renouveler après les changements importants. Avant un changement d’iPhone,
exporter sur l’ancien puis restaurer le fichier sur le nouveau.
Les sauvegardes contiennent les noms des pièces et les dates d’absence :
les conserver dans un emplacement privé. Aucun fichier n’est envoyé à un serveur
par Casa ; un partage ou un enregistrement dans iCloud Drive dépend du choix de
l’utilisateur. Les sauvegardes restent manuelles ; la synchronisation automatique
concerne uniquement la maison partagée choisie.

## Vacances : deux façons de mettre en pause

- **Je pars aujourd’hui** suspend le suivi jusqu’au clic sur **Je suis de retour**.
- **Programmer une absence** définit un départ et un retour ; la pause et la
  reprise sont calculées automatiquement, même sans ouvrir l’application.

Le jour du départ est exclu du décompte ; le jour du retour compte normalement.
Les calculs utilisent des dates calendaires locales, pas des durées de 24 heures,
pour éviter les décalages liés aux changements d’heure.
Par exemple, un ménage effectué le 1er, un départ le 4 et un retour le 11 donnent
**3 jours de présence écoulés** le 11, et non 10. Les retards déjà présents au
départ sont conservés, pas effacés. Les absences qui se chevauchent ne sont
déduites qu’une fois.

Le retour manuel termine **toutes les absences en cours** aujourd’hui, y compris
une absence programmée ; il conserve les absences futures. Partir et revenir le
même jour annule simplement cette pause. Le bouton de validation du ménage est
désactivé pendant une absence ; une date de ménage peut toujours être corrigée
dans le formulaire de modification. Les absences passées sont conservées pour
les calculs. Les supprimer recalcule les compteurs, et demande confirmation.
On peut aussi saisir une absence passée pour corriger le suivi.

## Publier sur GitHub Pages

Le workflow `.github/workflows/pages.yml` publie les fichiers web uniquement
lors d’un envoi sur `main` ou `master`. Dans **Settings > Pages > Build and
deployment > Source**, choisir **GitHub Actions** (déjà configuré si la démo
fonctionne). Le workflow peut aussi être lancé manuellement depuis **Actions**.

Adresse attendue : `https://akemasiano.github.io/limpiezaCasa/`.
Tous les chemins sont relatifs pour fonctionner dans ce sous-répertoire.
Les fichiers de développement et la migration SQL ne sont pas publiés.
La configuration publique Supabase et le SDK compilé font partie de la PWA.

## Installer et utiliser hors ligne

Sur iPhone : ouvrir le site HTTPS dans Safari, puis **Partager > Sur l’écran
d’accueil** (activer **Ouvrir comme app web** si proposé).
Sur Android : utiliser **Installer l’application** dans le menu du navigateur.
Le logo représente une maison blanche sur fond vert sombre. Le même dessin est
utilisé dans l’en-tête, le favicon et les icônes d’installation iPhone et Android.
Les icônes PNG sont déclinées en 180, 192 et 512 pixels à partir de `icons/icon.svg`,
avec un fond opaque et une maison centrée dans la zone de sécurité du masque.
Une icône déjà installée sur iPhone peut rester en cache au niveau du système,
même après la mise à jour de l’application.
Ouvrir l’application une première fois avec une connexion. Dans **Données**,
attendre que la section des mises à jour indique que les mises à jour sont
recherchées à l’ouverture et au retour dans Casa avant de passer en mode avion.
Le cache et le stockage restent soumis aux politiques de conservation du
navigateur et du système.

## Développement

Utiliser **Node.js 24 LTS**, également utilisé par le workflow GitHub Pages.
La version est indiquée dans `.nvmrc` et `package.json`.
Node.js sert aux tests et à la compilation du SDK Supabase : la PWA reste
statique, sans serveur Node.js en production. Le SDK officiel est compilé avec
esbuild ; aucun chargement depuis un CDN n’est nécessaire.
Les configurations locales IntelliJ (`.idea/`, `*.iml`) sont ignorées par Git ;
aucun projet Java n’est nécessaire.

Installer les dépendances verrouillées et compiler le client avant de servir le
dossier avec un serveur HTTP statique sur `localhost`, par exemple :

```sh
npm ci
npm run build
python -m http.server 8000
```

Ouvrir `http://localhost:8000`. Le service worker nécessite HTTPS ou localhost,
pas une ouverture directe de `index.html` ni une adresse HTTP du réseau local.

Les tests de calcul et de validation utilisent uniquement le runner intégré de
Node.js. Les tests de partage utilisent un serveur simulé pour les courses de
révision, conflits, perte de réponse, erreurs de stockage et reprises hors ligne :

```sh
npm test
npm run check
```

Après toute modification des fichiers web, incrémenter `CACHE_NAME` dans `sw.js`.
Le déploiement GitHub Pages attribue aussi un nom de cache unique à chaque commit.
Casa recherche une mise à jour à l’ouverture, au retour dans l’application et au
retour de la connexion. Dans **Données**, **Rechercher une mise à jour** permet
de lancer cette vérification manuellement. Les fichiers de la nouvelle version
sont téléchargés sans réutiliser le cache HTTP.

Lorsqu’une version est prête, **Mettre à jour** l’active et recharge Casa.
Les autres fenêtres proposent un rechargement sans interrompre leurs formulaires.
Les anciens caches de Casa sont supprimés à l’activation ; les tâches et absences
dans le stockage local ne sont jamais effacées. Hors ligne ou en cas d’échec de
téléchargement, la version déjà installée reste utilisable.
Une ancienne version ne disposant pas encore de ces boutons doit être fermée
dans toutes ses fenêtres puis rouverte une première fois après le déploiement.
