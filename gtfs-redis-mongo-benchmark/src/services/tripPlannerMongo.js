/**
 * tripPlannerMongo.js
 * ----------------------------------------------------------------------------
 * Requêtes de planification de trajet implémentées avec le driver MongoDB.
 * Chaque méthode correspond à un cas d'usage réel d'une application de trip
 * planning, et est celle mesurée par le benchmark.
 * ----------------------------------------------------------------------------
 */

const { getDb } = require('./mongoConnection');

/** 1) Trouver les arrêts à proximité d'un point GPS (rayon en mètres) */
async function findNearbyStops(lon, lat, radiusMeters = 1000, limit = 10) {
  const db = getDb();
  return db.collection('stops').aggregate([
    {
      $geoNear: {
        near: { type: 'Point', coordinates: [lon, lat] },
        distanceField: 'distance_m',
        maxDistance: radiusMeters,
        spherical: true,
      },
    },
    { $limit: limit },
  ]).toArray();
}

/** 2) Récupérer le détail complet d'un trip (avec tous ses stop_times) */
async function getTripDetails(tripId) {
  const db = getDb();
  return db.collection('trips').findOne({ _id: tripId });
}

/** 3) Lister tous les trips d'une route, triés par heure de premier départ */
async function getTripsForRoute(routeId) {
  const db = getDb();
  return db.collection('trips')
    .find({ route_id: routeId })
    .sort({ first_departure: 1 })
    .toArray();
}

/**
 * 4) Prochains départs depuis un arrêt donné, après une heure donnée.
 *    Utilise la collection dénormalisée stops_by_route (évite de scanner
 *    le tableau stop_times embarqué de chaque trip).
 */
async function getNextDeparturesFromStop(stopId, afterTime = '00:00:00', limit = 5) {
  const db = getDb();
  return db.collection('stops_by_route')
    .find({ stop_id: stopId, departure_time: { $gte: afterTime } })
    .sort({ departure_time: 1 })
    .limit(limit)
    .toArray();
}

/**
 * 5) Recherche de trajet direct entre deux arrêts (origine -> destination)
 *    sur la même ligne, sans changement, avec contrainte d'heure de départ.
 *    Stratégie : on cherche, parmi les trips qui desservent l'arrêt origine,
 *    ceux qui desservent aussi l'arrêt destination à une séquence ultérieure.
 */
async function findDirectTrips(originStopId, destinationStopId, afterTime = '00:00:00') {
  const db = getDb();
  const candidates = await db.collection('trips').find({
    'stop_times.stop_id': originStopId,
  }).toArray();

  const results = [];
  for (const trip of candidates) {
    const originIdx = trip.stop_times.findIndex((st) => st.stop_id === originStopId);
    const destIdx = trip.stop_times.findIndex((st) => st.stop_id === destinationStopId);
    if (originIdx !== -1 && destIdx !== -1 && destIdx > originIdx) {
      const departure = trip.stop_times[originIdx].departure_time;
      if (departure >= afterTime) {
        results.push({
          trip_id: trip._id,
          route_id: trip.route_id,
          departure_time: departure,
          arrival_time: trip.stop_times[destIdx].arrival_time,
          headsign: trip.trip_headsign,
        });
      }
    }
  }
  results.sort((a, b) => (a.departure_time > b.departure_time ? 1 : -1));
  return results;
}

/** 6) Statistiques d'une ligne (nombre de trips, arrêts desservis) via agrégation */
async function getRouteStatistics(routeId) {
  const db = getDb();
  const result = await db.collection('trips').aggregate([
    { $match: { route_id: routeId } },
    {
      $group: {
        _id: '$route_id',
        total_trips: { $sum: 1 },
        avg_stops_per_trip: { $avg: { $size: '$stop_times' } },
      },
    },
  ]).toArray();
  return result[0] || null;
}

module.exports = {
  findNearbyStops,
  getTripDetails,
  getTripsForRoute,
  getNextDeparturesFromStop,
  findDirectTrips,
  getRouteStatistics,
};
