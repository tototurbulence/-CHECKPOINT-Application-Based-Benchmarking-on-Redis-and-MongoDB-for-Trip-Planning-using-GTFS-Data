/**
 * runBenchmark.js
 * ----------------------------------------------------------------------------
 * Exécute une série de scénarios de trip planning contre Redis ET MongoDB
 * (si MongoDB est joignable), mesure le temps d'exécution réel de chaque
 * requête avec process.hrtime, et affiche un tableau comparatif
 * (moyenne, p50, p95, p99, min, max).
 *
 * IMPORTANT — HONNÊTETÉ DES MESURES :
 *   Ce script ne produit JAMAIS de chiffres inventés. Si MongoDB n'est pas
 *   joignable à l'URI configurée (config/config.js -> mongo.uri), la colonne
 *   MongoDB du tableau affichera "N/A (MongoDB non disponible)" plutôt que
 *   des valeurs fictives. Voir le README pour lancer MongoDB via Docker.
 * ----------------------------------------------------------------------------
 */

const Table = require('cli-table3');
const chalk = require('chalk');

const { connectMongo, closeMongo } = require('../services/mongoConnection');
const { connectRedis, closeRedis } = require('../services/redisConnection');
const mongoPlanner = require('../services/tripPlannerMongo');
const redisPlanner = require('../services/tripPlannerRedis');
const { summarize } = require('../services/stats');
const config = require('../../config/config');

const ITER = config.benchmark.iterations;
const WARMUP = config.benchmark.warmupIterations;

async function timeIt(fn, iterations, warmup) {
  for (let i = 0; i < warmup; i++) {
    await fn();
  }
  const samples = [];
  for (let i = 0; i < iterations; i++) {
    const start = process.hrtime.bigint();
    await fn();
    const end = process.hrtime.bigint();
    samples.push(Number(end - start) / 1e6); // ns -> ms
  }
  return summarize(samples);
}

async function checkMongoAvailable() {
  try {
    await connectMongo();
    return true;
  } catch (err) {
    return false;
  }
}

async function main() {
  console.log(chalk.bold('\n=== Benchmark applicatif Redis vs MongoDB — Trip Planning GTFS ===\n'));
  console.log(`Itérations par scénario : ${ITER} (+ ${WARMUP} en warm-up, non comptabilisées)\n`);

  const redisClient = await connectRedis();
  const mongoAvailable = await checkMongoAvailable();

  if (!mongoAvailable) {
    console.log(chalk.yellow(
      '⚠ MongoDB non joignable à l\'URI configurée (' + config.mongo.uri + ').\n' +
      '  Les résultats Redis seront mesurés réellement ; la colonne MongoDB\n' +
      '  affichera "N/A" pour ne jamais présenter de chiffres inventés.\n' +
      '  Voir le README pour lancer MongoDB (ex: docker run -p 27017:27017 mongo).\n'
    ));
  }

  // Récupération de quelques identifiants réels pour paramétrer les scénarios
  const sampleStopId = await redisClient.randomKey().then(async () => {
    const keys = await redisClient.keys('stop:STOP_*');
    const pureStopKeys = keys.filter((k) => !k.includes(':departures') && !k.includes(':trips'));
    const sample = pureStopKeys[Math.floor(Math.random() * pureStopKeys.length)];
    return sample.replace('stop:', '');
  });
  const sampleRouteId = await redisClient.sRandMember ? null : null;
  const routeKeys = await redisClient.keys('route:ROUTE_*:trips');
  const sampleRoute = routeKeys[Math.floor(Math.random() * routeKeys.length)].split(':')[1];
  const sampleTripIds = await redisClient.sMembers(`route:${sampleRoute}:trips`);
  const sampleTrip = sampleTripIds[0];

  const stopMeta = await redisClient.hGetAll(`stop:${sampleStopId}`);
  const lon = parseFloat(stopMeta.stop_lon);
  const lat = parseFloat(stopMeta.stop_lat);

  console.log(chalk.gray(`Paramètres d'échantillon : stop=${sampleStopId}, route=${sampleRoute}, trip=${sampleTrip}\n`));

  const scenarios = [];

  // Scénario 1 : arrêts à proximité (géospatial)
  scenarios.push({
    name: '1. Arrêts à proximité (géo, rayon 2km)',
    redis: () => redisPlanner.findNearbyStops(lon, lat, 2000, 10),
    mongo: () => mongoPlanner.findNearbyStops(lon, lat, 2000, 10),
  });

  // Scénario 2 : détail complet d'un trip
  scenarios.push({
    name: '2. Détail complet d\'un trip (avec stop_times)',
    redis: () => redisPlanner.getTripDetails(sampleTrip),
    mongo: () => mongoPlanner.getTripDetails(sampleTrip),
  });

  // Scénario 3 : tous les trips d'une ligne
  scenarios.push({
    name: '3. Tous les trips d\'une ligne donnée',
    redis: () => redisPlanner.getTripsForRoute(sampleRoute),
    mongo: () => mongoPlanner.getTripsForRoute(sampleRoute),
  });

  // Scénario 4 : prochains départs depuis un arrêt
  scenarios.push({
    name: '4. Prochains départs depuis un arrêt (après 08:00)',
    redis: () => redisPlanner.getNextDeparturesFromStop(sampleStopId, '08:00:00', 5),
    mongo: () => mongoPlanner.getNextDeparturesFromStop(sampleStopId, '08:00:00', 5),
  });

  // Scénario 5 : statistiques d'une ligne (agrégation)
  scenarios.push({
    name: '5. Statistiques d\'une ligne (agrégation)',
    redis: () => redisPlanner.getRouteStatistics(sampleRoute),
    mongo: () => mongoPlanner.getRouteStatistics(sampleRoute),
  });

  const results = [];
  for (const scenario of scenarios) {
    console.log(chalk.cyan(`→ Exécution : ${scenario.name}`));
    const redisStats = await timeIt(scenario.redis, ITER, WARMUP);
    let mongoStats = null;
    if (mongoAvailable) {
      mongoStats = await timeIt(scenario.mongo, ITER, WARMUP);
    }
    results.push({ name: scenario.name, redisStats, mongoStats });
  }

  // --- Affichage du tableau comparatif ---
  const table = new Table({
    head: [
      chalk.bold('Scénario'),
      chalk.bold('Redis — moy (ms)'),
      chalk.bold('Redis — p95 (ms)'),
      chalk.bold('MongoDB — moy (ms)'),
      chalk.bold('MongoDB — p95 (ms)'),
      chalk.bold('Gagnant'),
    ],
    colWidths: [42, 18, 18, 20, 20, 12],
    wordWrap: true,
  });

  for (const r of results) {
    const mongoMean = r.mongoStats ? r.mongoStats.meanMs : null;
    const redisMean = r.redisStats.meanMs;
    let winner = 'N/A';
    if (mongoMean !== null) {
      winner = redisMean < mongoMean ? chalk.green('Redis') : chalk.green('MongoDB');
    }
    table.push([
      r.name,
      r.redisStats.meanMs,
      r.redisStats.p95Ms,
      mongoMean !== null ? mongoMean : chalk.gray('N/A'),
      r.mongoStats ? r.mongoStats.p95Ms : chalk.gray('N/A'),
      winner,
    ]);
  }

  console.log('\n' + table.toString() + '\n');

  if (process.argv.includes('--save')) {
    const fs = require('fs');
    const path = require('path');
    const outDir = path.join(__dirname, '..', '..', 'results');
    if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
    const outFile = path.join(outDir, `benchmark_${Date.now()}.json`);
    fs.writeFileSync(outFile, JSON.stringify({
      timestamp: new Date().toISOString(),
      iterations: ITER,
      mongoAvailable,
      results,
    }, null, 2));
    console.log(chalk.green(`✓ Résultats sauvegardés dans ${outFile}`));
  }

  await closeRedis();
  if (mongoAvailable) await closeMongo();
}

main().catch((err) => {
  console.error(chalk.red('Erreur benchmark:'), err);
  process.exit(1);
});
