/**
 * ingestRedis.js
 * ----------------------------------------------------------------------------
 * Ingère les fichiers GTFS dans Redis en utilisant des structures de données
 * idiomatiques, pensées pour des accès en O(1)/O(log N) :
 *
 *   stop:{stop_id}                  HASH   -> détails de l'arrêt (nom, lat, lon)
 *   route:{route_id}                HASH   -> détails de la ligne
 *   trip:{trip_id}                  HASH   -> métadonnées du trip (route_id, headsign...)
 *   trip:{trip_id}:stoptimes        ZSET   -> membre = stop_id|arrival|departure
 *                                              score = stop_sequence (ordre du parcours)
 *   route:{route_id}:trips          SET    -> ensemble des trip_id de la ligne
 *   stop:{stop_id}:departures       ZSET   -> membre = trip_id|route_id
 *                                              score = departure_time (HHMMSS en entier)
 *                                              -> permet "prochains départs depuis cet arrêt"
 *   geo:stops                       GEO    -> index géospatial (GEOADD) pour
 *                                              trouver les arrêts proches d'un point
 *
 * Ingestion réalisée via des pipelines pour limiter les allers-retours réseau.
 * ----------------------------------------------------------------------------
 */

const { connectRedis, closeRedis } = require('../services/redisConnection');
const { loadAllGtfs } = require('../services/gtfsReader');

function timeToInt(hhmmss) {
  // "08:05:00" -> 80500 (entier triable, gère aussi les heures > 24h du GTFS)
  return parseInt(hhmmss.replace(/:/g, ''), 10);
}

async function main() {
  console.log('--- Ingestion GTFS -> Redis ---');
  const client = await connectRedis();
  const { stops, routes, trips, stopTimes } = await loadAllGtfs();

  console.log('Nettoyage de la base Redis courante (FLUSHDB)...');
  await client.flushDb();

  // 1) stops — HASH + index géospatial GEOADD
  let pipeline = client.multi();
  for (const s of stops) {
    pipeline.hSet(`stop:${s.stop_id}`, {
      stop_id: s.stop_id,
      stop_name: s.stop_name,
      stop_lat: String(s.stop_lat),
      stop_lon: String(s.stop_lon),
      zone_id: s.zone_id,
    });
    pipeline.geoAdd('geo:stops', { longitude: s.stop_lon, latitude: s.stop_lat, member: s.stop_id });
  }
  await pipeline.exec();
  console.log(`✓ stops (HASH + GEO) : ${stops.length}`);

  // 2) routes — HASH
  pipeline = client.multi();
  for (const r of routes) {
    pipeline.hSet(`route:${r.route_id}`, {
      route_id: r.route_id,
      route_short_name: r.route_short_name,
      route_long_name: r.route_long_name,
      route_type: String(r.route_type),
      route_color: r.route_color,
    });
  }
  await pipeline.exec();
  console.log(`✓ routes (HASH) : ${routes.length}`);

  // 3) trips — HASH + ajout au SET route:{route_id}:trips
  pipeline = client.multi();
  for (const t of trips) {
    pipeline.hSet(`trip:${t.trip_id}`, {
      trip_id: t.trip_id,
      route_id: t.route_id,
      service_id: t.service_id,
      trip_headsign: t.trip_headsign,
      direction_id: String(t.direction_id),
    });
    pipeline.sAdd(`route:${t.route_id}:trips`, t.trip_id);
  }
  await pipeline.exec();
  console.log(`✓ trips (HASH) + route:trips (SET) : ${trips.length}`);

  // 4) stop_times — ZSET trip:{trip_id}:stoptimes (score = stop_sequence)
  //    + ZSET stop:{stop_id}:departures (score = departure_time en entier)
  // Regroupement par trip pour retrouver route_id rapidement
  const tripToRoute = new Map(trips.map((t) => [t.trip_id, t.route_id]));

  const BATCH = 1000;
  for (let i = 0; i < stopTimes.length; i += BATCH) {
    const batch = stopTimes.slice(i, i + BATCH);
    pipeline = client.multi();
    for (const st of batch) {
      const member = `${st.stop_id}|${st.arrival_time}|${st.departure_time}`;
      pipeline.zAdd(`trip:${st.trip_id}:stoptimes`, [{ score: st.stop_sequence, value: member }]);

      const routeId = tripToRoute.get(st.trip_id) || '';
      const depMember = `${st.trip_id}|${routeId}`;
      pipeline.zAdd(`stop:${st.stop_id}:departures`, [{ score: timeToInt(st.departure_time), value: depMember }]);
    }
    await pipeline.exec();
  }
  console.log(`✓ stop_times (ZSET trip:*:stoptimes + stop:*:departures) : ${stopTimes.length}`);

  // 5) Compteurs globaux utiles (méta)
  await client.set('meta:num_stops', String(stops.length));
  await client.set('meta:num_routes', String(routes.length));
  await client.set('meta:num_trips', String(trips.length));
  await client.set('meta:num_stop_times', String(stopTimes.length));

  await closeRedis();
  console.log('--- Ingestion Redis terminée ---');
}

main().catch((err) => {
  console.error('Erreur ingestion Redis:', err.message);
  process.exit(1);
});
