/**
 * tripPlannerRedis.js
 * ----------------------------------------------------------------------------
 * Mêmes cas d'usage que tripPlannerMongo.js, mais implémentés avec les
 * structures de données Redis (HASH, ZSET, SET, GEO). Permet une comparaison
 * applicative directe, requête par requête, entre les deux bases.
 * ----------------------------------------------------------------------------
 */

const { getClient } = require('./redisConnection');

/** Convertit un entier HHMMSS (ex: 70000) en chaîne "HH:MM:SS" (ex: "07:00:00") */
function intToTime(intTime) {
  const str = String(intTime).padStart(6, '0');
  return `${str.slice(0, 2)}:${str.slice(2, 4)}:${str.slice(4, 6)}`;
}

/** 1) Arrêts à proximité d'un point GPS — GEOSEARCH (rayon en mètres) */
async function findNearbyStops(lon, lat, radiusMeters = 1000, limit = 10) {
  const client = getClient();
  const members = await client.geoSearch(
    'geo:stops',
    { longitude: lon, latitude: lat },
    { radius: radiusMeters, unit: 'm' },
    { SORT: 'ASC', COUNT: limit }
  );
  const results = [];
  for (const stopId of members) {
    const stop = await client.hGetAll(`stop:${stopId}`);
    if (stop && stop.stop_id) results.push(stop);
  }
  return results;
}

/** 2) Détail complet d'un trip — HASH (métadonnées) + ZSET (stop_times ordonnés) */
async function getTripDetails(tripId) {
  const client = getClient();
  const [meta, stopTimesRaw] = await Promise.all([
    client.hGetAll(`trip:${tripId}`),
    client.zRangeWithScores(`trip:${tripId}:stoptimes`, 0, -1),
  ]);
  if (!meta || !meta.trip_id) return null;
  const stop_times = stopTimesRaw.map(({ value, score }) => {
    const [stop_id, arrival_time, departure_time] = value.split('|');
    return { stop_id, arrival_time, departure_time, stop_sequence: score };
  });
  return { ...meta, stop_times };
}

/** 3) Tous les trips d'une route — SET route:{id}:trips, puis HGETALL par trip */
async function getTripsForRoute(routeId) {
  const client = getClient();
  const tripIds = await client.sMembers(`route:${routeId}:trips`);
  const pipeline = client.multi();
  tripIds.forEach((id) => pipeline.hGetAll(`trip:${id}`));
  const trips = await pipeline.exec();
  return trips
    .filter((t) => t && t.trip_id)
    .sort((a, b) => (a.trip_id > b.trip_id ? 1 : -1));
}

/**
 * 4) Prochains départs depuis un arrêt — ZSET stop:{id}:departures
 *    Score = heure de départ en entier (HHMMSS) -> ZRANGEBYSCORE natif et O(log N)
 */
async function getNextDeparturesFromStop(stopId, afterTime = '00:00:00', limit = 5) {
  const client = getClient();
  const afterInt = parseInt(afterTime.replace(/:/g, ''), 10);
  const members = await client.zRangeByScoreWithScores(
    `stop:${stopId}:departures`,
    afterInt,
    '+inf',
    { LIMIT: { offset: 0, count: limit } }
  );
  return members.map(({ value, score }) => {
    const [trip_id, route_id] = value.split('|');
    return { stop_id: stopId, trip_id, route_id, departure_time: intToTime(score) };
  });
}

/**
 * 5) Recherche de trajet direct entre deux arrêts sur la même ligne.
 *    Stratégie Redis : on récupère, pour CHAQUE trip candidat (ceux dont le
 *    ZSET stoptimes contient l'arrêt origine), son ZSET complet, puis on
 *    vérifie en mémoire l'ordre origine -> destination. Redis n'ayant pas de
 *    "secondary index" natif sur le contenu d'un ZSET, on doit d'abord
 *    identifier les trips candidats via route:*:trips (ou un index dédié).
 *    Ici on illustre l'approche avec un index supplémentaire stop:{id}:trips
 *    construit à la volée si besoin (voir buildStopTripIndex ci-dessous).
 */
async function findDirectTrips(originStopId, destinationStopId, afterTime = '00:00:00', candidateTripIds = []) {
  const client = getClient();
  const results = [];

  for (const tripId of candidateTripIds) {
    const stopTimes = await client.zRangeWithScores(`trip:${tripId}:stoptimes`, 0, -1);
    let originEntry = null;
    let destEntry = null;
    let originSeq = -1;
    let destSeq = -1;

    for (const { value, score } of stopTimes) {
      const [stop_id, arrival_time, departure_time] = value.split('|');
      if (stop_id === originStopId) { originEntry = { arrival_time, departure_time }; originSeq = score; }
      if (stop_id === destinationStopId) { destEntry = { arrival_time, departure_time }; destSeq = score; }
    }

    if (originEntry && destEntry && destSeq > originSeq && originEntry.departure_time >= afterTime) {
      const meta = await client.hGetAll(`trip:${tripId}`);
      results.push({
        trip_id: tripId,
        route_id: meta.route_id,
        departure_time: originEntry.departure_time,
        arrival_time: destEntry.arrival_time,
        headsign: meta.trip_headsign,
      });
    }
  }

  results.sort((a, b) => (a.departure_time > b.departure_time ? 1 : -1));
  return results;
}

/**
 * Construit (si absent) un index SET stop:{stopId}:trips listant tous les
 * trip_id passant par cet arrêt, en scannant route:*:trips puis chaque ZSET.
 * Cet index est nécessaire pour findDirectTrips ; on le construit une fois
 * lors de l'ingestion dans un vrai projet — ici on l'expose comme utilitaire.
 */
async function buildStopTripIndexForStop(stopId, allTripIds) {
  const client = getClient();
  const key = `stop:${stopId}:trips`;
  const exists = await client.exists(key);
  if (exists) return client.sMembers(key);

  const pipeline = client.multi();
  for (const tripId of allTripIds) {
    pipeline.zScore(`trip:${tripId}:stoptimes`, '');
  }
  // Approche correcte : on vérifie l'appartenance via une requête par trip
  const matching = [];
  for (const tripId of allTripIds) {
    const members = await client.zRange(`trip:${tripId}:stoptimes`, 0, -1);
    if (members.some((m) => m.startsWith(`${stopId}|`))) {
      matching.push(tripId);
    }
  }
  if (matching.length) await client.sAdd(key, matching);
  return matching;
}

/** 6) Statistiques d'une ligne — calculées en mémoire à partir des ZSET */
async function getRouteStatistics(routeId) {
  const client = getClient();
  const tripIds = await client.sMembers(`route:${routeId}:trips`);
  if (!tripIds.length) return null;
  let totalStops = 0;
  for (const tripId of tripIds) {
    const count = await client.zCard(`trip:${tripId}:stoptimes`);
    totalStops += count;
  }
  return {
    _id: routeId,
    total_trips: tripIds.length,
    avg_stops_per_trip: totalStops / tripIds.length,
  };
}

module.exports = {
  findNearbyStops,
  getTripDetails,
  getTripsForRoute,
  getNextDeparturesFromStop,
  findDirectTrips,
  buildStopTripIndexForStop,
  getRouteStatistics,
};
