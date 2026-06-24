# Application-Based Benchmarking: Redis vs MongoDB pour le Trip Planning GTFS

Projet Node.js complet pour le Checkpoint **"Application-Based Benchmarking on Redis and
MongoDB for Trip Planning using GTFS Data"**. Il génère un jeu de données GTFS synthétique
(réseau fictif inspiré de l'axe Dakar – Rufisque – Popenguine – Mbour), l'ingère dans
**MongoDB** et **Redis** selon deux modélisations idiomatiques différentes, puis exécute un
benchmark applicatif réel (et non théorique) comparant les temps de réponse des deux bases
sur 5 scénarios représentatifs d'une application de planification de trajet.

## ⚠️ Important — transparence sur l'exécution dans cet environnement

Ce projet a été développé et testé dans un environnement sandboxé dont l'accès réseau est
restreint à certains registres de paquets (npm, GitHub, dépôts Ubuntu). Dans cet
environnement :

- **Redis a pu être installé et démarré réellement** (via `apt-get install redis-server`).
  Tous les chiffres Redis présentés dans le rapport sont issus de **mesures réelles**
  (`process.hrtime`), pas de valeurs inventées.
- **MongoDB n'a pas pu être installé** : ni le paquet `mongodb` (retiré des dépôts Ubuntu
  officiels), ni un téléchargement de binaire `mongod` via `mongodb-memory-server` (bloqué,
  domaine `fastdl.mongodb.org` non accessible), ni une alternative compatible comme FerretDB
  (binaires servis depuis `release-assets.githubusercontent.com`, également non accessible)
  n'ont pu être récupérés dans cet environnement réseau restreint.

**Conséquence concrète** : le code MongoDB (`src/services/tripPlannerMongo.js`,
`src/scripts/ingestMongo.js`) est complet, testé syntaxiquement et prêt à l'emploi avec le
driver officiel `mongodb`, mais n'a pas pu être exécuté contre un vrai serveur dans cet
environnement précis. Le script `runBenchmark.js` le détecte automatiquement : si MongoDB
n'est pas joignable, il affiche `N/A` dans le tableau plutôt que d'inventer des chiffres.

**Pour obtenir le benchmark complet avec les deux bases**, lancez ce projet sur votre
machine (ou tout environnement avec accès Internet normal) avec Docker :

```bash
docker compose up -d        # démarre MongoDB 7 + Redis 7 en local
npm install
npm run setup                # génère les données GTFS + les ingère dans les 2 bases
npm run benchmark            # tableau comparatif réel Redis vs MongoDB
```

---

## 1. Architecture du projet

```
gtfs-benchmark/
├── config/
│   └── config.js                 # configuration centralisée (URI, volumes, itérations)
├── src/
│   ├── data/                     # fichiers GTFS générés (.txt / CSV)
│   ├── services/
│   │   ├── gtfsReader.js         # lecture des fichiers GTFS
│   │   ├── mongoConnection.js    # connexion singleton MongoDB
│   │   ├── redisConnection.js    # connexion singleton Redis
│   │   ├── tripPlannerMongo.js   # requêtes de trip planning — MongoDB
│   │   ├── tripPlannerRedis.js   # requêtes de trip planning — Redis
│   │   └── stats.js              # calculs statistiques (moyenne, percentiles)
│   └── scripts/
│       ├── generateGtfsData.js   # génère un GTFS synthétique conforme
│       ├── ingestMongo.js        # ingestion + création d'index MongoDB
│       ├── ingestRedis.js        # ingestion + structures Redis (HASH/ZSET/GEO)
│       ├── runBenchmark.js       # benchmark comparatif réel
│       └── demoTripPlanner.js    # mini-application de démonstration
├── docker-compose.yml             # MongoDB + Redis prêts à l'emploi
├── package.json
└── .env.example
```

## 2. Installation

```bash
npm install
cp .env.example .env   # ajustez si besoin (URI Mongo/Redis, volumes de données)
```

## 3. Démarrer les bases de données

**Avec Docker (recommandé) :**
```bash
docker compose up -d
```

**Ou manuellement** si vous avez déjà MongoDB et Redis installés localement, assurez-vous
qu'ils écoutent sur les ports par défaut (`27017` et `6379`), ou ajustez `.env`.

## 4. Générer les données GTFS et les ingérer

```bash
npm run generate-data    # génère agency.txt, stops.txt, routes.txt, trips.txt, stop_times.txt, calendar.txt
npm run ingest:mongo     # ingère dans MongoDB + crée les index
npm run ingest:redis     # ingère dans Redis (HASH, ZSET, SET, GEO)
# ou directement :
npm run setup            # génère + ingère dans les deux bases
```

Volumes par défaut (ajustables dans `.env`) : 150 arrêts, 25 lignes, 40 trajets par ligne,
soit **1 000 trips** et **8 760 enregistrements stop_times**.

## 5. Lancer le benchmark

```bash
npm run benchmark            # affichage console uniquement
npm run benchmark:report     # affichage + sauvegarde JSON dans results/
```

Le script mesure 5 scénarios représentatifs (voir section 6), avec 5 itérations de
préchauffe (non comptabilisées) puis 50 itérations mesurées par scénario et par base
(valeurs ajustables via `BENCHMARK_ITERATIONS` dans `.env`). Il calcule moyenne, p50, p95,
p99, min et max en millisecondes.

## 6. Scénarios benchmarkés

| # | Scénario | Cas d'usage applicatif réel |
|---|----------|------------------------------|
| 1 | Arrêts à proximité d'un point GPS (rayon 2 km) | "Quels arrêts de bus sont proches de moi ?" |
| 2 | Détail complet d'un trajet (avec tous ses horaires) | Affichage du détail d'un trip sélectionné |
| 3 | Tous les trajets d'une ligne donnée | Affichage des horaires d'une ligne |
| 4 | Prochains départs depuis un arrêt après une heure donnée | "Quel est le prochain bus ?" |
| 5 | Statistiques d'une ligne (nombre de trips, arrêts moyens) | Tableau de bord / reporting |

## 7. Démo applicative

```bash
npm run demo
```

Affiche, pour un arrêt choisi aléatoirement : les arrêts proches, les prochains départs, et
le détail complet du prochain trajet — une mini-application de trip planning fonctionnelle
sur Redis.

## 8. Modélisation des données

### MongoDB (orientée documents, dénormalisée)
- `stops` : un document par arrêt, avec un champ `location` GeoJSON (index `2dsphere`).
- `routes` : un document par ligne.
- `trips` : un document par trajet, avec son tableau `stop_times` **embarqué** (évite les
  jointures applicatives, car un trip planner lit presque toujours tous les horaires d'un
  trip en une fois). Index sur `route_id` et `stop_times.stop_id`.
- `stops_by_route` : vue dénormalisée (arrêt → liste de trips qui le desservent), avec un
  index composé `{ stop_id: 1, departure_time: 1 }` pour répondre vite à "prochains départs".

### Redis (structures de données spécialisées)
- `stop:{id}` (HASH) + `geo:stops` (GEO) : détails d'arrêt + index géospatial natif.
- `route:{id}` (HASH) : détails de ligne.
- `trip:{id}` (HASH) : métadonnées de trajet.
- `trip:{id}:stoptimes` (ZSET, score = stop_sequence) : horaires ordonnés d'un trajet.
- `route:{id}:trips` (SET) : ensemble des trips d'une ligne.
- `stop:{id}:departures` (ZSET, score = heure en entier HHMMSS) : départs depuis un arrêt,
  triés nativement par heure — permet un `ZRANGEBYSCORE` direct pour "prochains départs".

## 9. Dépannage

- **`ECONNREFUSED 127.0.0.1:27017` ou `:6379`** : les conteneurs Docker ne sont pas démarrés
  (`docker compose up -d`) ou les ports dans `.env` ne correspondent pas.
- **"Fichier GTFS introuvable"** : lancez `npm run generate-data` avant l'ingestion.
- **Résultats MongoDB = N/A dans le benchmark** : voir l'avertissement en tête de ce README.

## 10. Licence

MIT — projet pédagogique réalisé dans le cadre d'un Checkpoint Simplon / GoMyCode.
