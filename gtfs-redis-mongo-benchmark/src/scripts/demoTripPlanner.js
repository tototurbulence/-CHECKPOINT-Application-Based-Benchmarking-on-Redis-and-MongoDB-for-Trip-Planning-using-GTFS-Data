/**
 * demoTripPlanner.js
 * ----------------------------------------------------------------------------
 * Démonstration applicative simple : étant donné un arrêt de départ, affiche
 * les arrêts proches, les prochains départs, et le détail d'un trip — en
 * utilisant Redis (toujours disponible dans cet environnement) ou MongoDB
 * si disponible. Sert de "mini application" de trip planning, comme demandé
 * dans la partie 7 du Checkpoint (Practical Application).
 * ----------------------------------------------------------------------------
 */

const chalk = require('chalk');
const { connectRedis, closeRedis } = require('../services/redisConnection');
const redisPlanner = require('../services/tripPlannerRedis');

async function main() {
  const client = await connectRedis();

  const stopKeys = (await client.keys('stop:STOP_*')).filter(
    (k) => !k.includes(':departures') && !k.includes(':trips')
  );
  if (!stopKeys.length) {
    console.log(chalk.red('Aucune donnée trouvée. Lancez "npm run setup" d\'abord.'));
    process.exit(1);
  }
  const stopId = stopKeys[0].replace('stop:', '');
  const stopMeta = await client.hGetAll(`stop:${stopId}`);

  console.log(chalk.bold(`\n=== Démo Trip Planner — Arrêt de départ : ${stopMeta.stop_name} (${stopId}) ===\n`));

  console.log(chalk.cyan('Arrêts à proximité (rayon 1.5 km) :'));
  const nearby = await redisPlanner.findNearbyStops(
    parseFloat(stopMeta.stop_lon), parseFloat(stopMeta.stop_lat), 1500, 5
  );
  nearby.forEach((s) => console.log(`  - ${s.stop_name} (${s.stop_id})`));

  console.log(chalk.cyan('\nProchains départs depuis cet arrêt (après 07:00) :'));
  const departures = await redisPlanner.getNextDeparturesFromStop(stopId, '07:00:00', 5);
  departures.forEach((d) => console.log(`  - Trip ${d.trip_id} (ligne ${d.route_id}) à ${d.departure_time}`));

  if (departures.length) {
    console.log(chalk.cyan(`\nDétail complet du trip ${departures[0].trip_id} :`));
    const trip = await redisPlanner.getTripDetails(departures[0].trip_id);
    console.log(`  Ligne: ${trip.route_id} | Destination: ${trip.trip_headsign}`);
    trip.stop_times.forEach((st) => {
      console.log(`    seq ${st.stop_sequence} -> ${st.stop_id} (arrivée ${st.arrival_time}, départ ${st.departure_time})`);
    });
  }

  await closeRedis();
  console.log(chalk.green('\n✓ Démo terminée.\n'));
}

main().catch((err) => {
  console.error(chalk.red('Erreur démo:'), err.message);
  process.exit(1);
});
