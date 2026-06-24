/**
 * ingestMongo.js
 * ----------------------------------------------------------------------------
 * Ingère les fichiers GTFS dans MongoDB selon un modèle de collections
 * documentaire dénormalisé pour la planification de trajets :
 *
 *   - stops          : un document par arrêt (avec coordonnées géo)
 *   - routes         : un document par ligne
 *   - trips          : un document par trajet, avec stop_times EMBARQUÉS
 *                       (dénormalisation volontaire : un trip planner lit
 *                       presque toujours tous les stop_times d'un trip en
 *                       une seule fois → les embarquer évite les jointures)
 *   - stops_by_route : vue dénormalisée arrêt -> liste des trips qui le
 *                       desservent, pour les requêtes "quels trips partent
 *                       de cet arrêt après telle heure ?"
 *
 * Index créés :
 *   - stops: index géospatial 2dsphere sur location (GeoJSON)
 *   - trips: index sur route_id, et sur stop_times.stop_id + stop_sequence
 *   - stops_by_route: index sur stop_id
 * ----------------------------------------------------------------------------
 */

const { connectMongo, closeMongo } = require('../services/mongoConnection');
const { loadAllGtfs } = require('../services/gtfsReader');

async function main() {
  console.log('--- Ingestion GTFS -> MongoDB ---');
  const db = await connectMongo();
  const { stops, routes, trips, stopTimes, calendar } = await loadAllGtfs();

  // Nettoyage préalable (ré-exécutable sans accumulation)
  await Promise.all([
    db.collection('stops').deleteMany({}),
    db.collection('routes').deleteMany({}),
    db.collection('trips').deleteMany({}),
    db.collection('calendar').deleteMany({}),
    db.collection('stops_by_route').deleteMany({}),
  ]);

  // 1) stops — avec un champ GeoJSON "location" pour les requêtes géospatiales
  const stopDocs = stops.map((s) => ({
    _id: s.stop_id,
    stop_name: s.stop_name,
    zone_id: s.zone_id,
    location: { type: 'Point', coordinates: [s.stop_lon, s.stop_lat] },
  }));
  if (stopDocs.length) await db.collection('stops').insertMany(stopDocs);

  // 2) routes
  const routeDocs = routes.map((r) => ({
    _id: r.route_id,
    route_short_name: r.route_short_name,
    route_long_name: r.route_long_name,
    route_type: r.route_type,
    route_color: r.route_color,
    agency_id: r.agency_id,
  }));
  if (routeDocs.length) await db.collection('routes').insertMany(routeDocs);

  // 3) calendar
  if (calendar.length) await db.collection('calendar').insertMany(
    calendar.map((c) => ({ _id: c.service_id, ...c }))
  );

  // 4) trips — avec stop_times EMBARQUÉS (regroupement par trip_id)
  const stopTimesByTrip = new Map();
  for (const st of stopTimes) {
    if (!stopTimesByTrip.has(st.trip_id)) stopTimesByTrip.set(st.trip_id, []);
    stopTimesByTrip.get(st.trip_id).push({
      stop_id: st.stop_id,
      stop_sequence: st.stop_sequence,
      arrival_time: st.arrival_time,
      departure_time: st.departure_time,
    });
  }

  const tripDocs = trips.map((t) => {
    const sts = (stopTimesByTrip.get(t.trip_id) || []).sort((a, b) => a.stop_sequence - b.stop_sequence);
    return {
      _id: t.trip_id,
      route_id: t.route_id,
      service_id: t.service_id,
      trip_headsign: t.trip_headsign,
      direction_id: t.direction_id,
      stop_times: sts,
      first_departure: sts[0]?.departure_time || null,
      last_arrival: sts[sts.length - 1]?.arrival_time || null,
    };
  });

  // Insertion par lots de 500 pour rester raisonnable en mémoire
  const BATCH = 500;
  for (let i = 0; i < tripDocs.length; i += BATCH) {
    await db.collection('trips').insertMany(tripDocs.slice(i, i + BATCH));
  }

  // 5) stops_by_route — vue dénormalisée : pour chaque arrêt desservi,
  //    liste des (trip_id, route_id, stop_sequence, departure_time)
  //    => permet "quels trips partent de cet arrêt après 8h ?" sans scanner trips
  const stopsByRouteDocs = [];
  for (const st of stopTimes) {
    const trip = trips.find((t) => t.trip_id === st.trip_id);
    stopsByRouteDocs.push({
      stop_id: st.stop_id,
      trip_id: st.trip_id,
      route_id: trip ? trip.route_id : null,
      stop_sequence: st.stop_sequence,
      departure_time: st.departure_time,
      arrival_time: st.arrival_time,
    });
  }
  for (let i = 0; i < stopsByRouteDocs.length; i += BATCH) {
    await db.collection('stops_by_route').insertMany(stopsByRouteDocs.slice(i, i + BATCH));
  }

  // --- Index ---
  await db.collection('stops').createIndex({ location: '2dsphere' });
  await db.collection('trips').createIndex({ route_id: 1 });
  await db.collection('trips').createIndex({ 'stop_times.stop_id': 1 });
  await db.collection('stops_by_route').createIndex({ stop_id: 1, departure_time: 1 });
  await db.collection('stops_by_route').createIndex({ route_id: 1 });

  console.log(`✓ stops          : ${stopDocs.length}`);
  console.log(`✓ routes         : ${routeDocs.length}`);
  console.log(`✓ trips          : ${tripDocs.length} (avec stop_times embarqués)`);
  console.log(`✓ stops_by_route : ${stopsByRouteDocs.length}`);
  console.log('✓ Index créés (2dsphere, route_id, stop_times.stop_id, stop_id+departure_time)');

  await closeMongo();
  console.log('--- Ingestion MongoDB terminée ---');
}

main().catch((err) => {
  console.error('Erreur ingestion MongoDB:', err.message);
  process.exit(1);
});
