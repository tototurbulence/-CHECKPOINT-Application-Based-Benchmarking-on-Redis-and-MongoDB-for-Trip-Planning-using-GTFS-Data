/**
 * generateGtfsData.js
 * ----------------------------------------------------------------------------
 * Génère un jeu de données GTFS synthétique mais structurellement conforme
 * (agency, stops, routes, trips, stop_times, calendar) pour un réseau de
 * transport fictif inspiré de l'axe Dakar - Popenguine - Ndayane (Sénégal).
 *
 * Pourquoi des données synthétiques plutôt qu'un GTFS officiel téléchargé ?
 *  - Permet de contrôler précisément le volume (nombre d'arrêts, de trajets,
 *    de stop_times) pour des comparaisons de benchmark reproductibles.
 *  - Évite toute dépendance réseau / disponibilité d'un flux GTFS tiers.
 *  - Reste 100% conforme à la spécification GTFS (mêmes champs, mêmes types).
 *
 * Les fichiers générés respectent le format CSV standard GTFS :
 *   agency.txt, stops.txt, routes.txt, trips.txt, stop_times.txt, calendar.txt
 * ----------------------------------------------------------------------------
 */

const fs = require('fs');
const path = require('path');
const config = require('../../config/config');

const { numStops, numRoutes, numTripsPerRoute, numStopTimesPerTrip } = config.generation;
const OUT_DIR = config.dataDir;

if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

// ----------------------------------------------------------------------------
// Référentiel de noms de lieux réels de la zone Dakar / Petite Côte / Popenguine
// pour rendre le jeu de données reconnaissable et pédagogiquement pertinent.
// ----------------------------------------------------------------------------
const PLACE_NAMES = [
  'Dakar Plateau', 'Gare de Dakar', 'Petersen', 'Colobane', 'Medina',
  'Fann', 'Point E', 'Mermoz', 'Sacré-Coeur', 'Liberté 6',
  'Grand Yoff', 'Parcelles Assainies', 'Pikine', 'Guédiawaye', 'Thiaroye',
  'Rufisque Centre', 'Rufisque Gare', 'Bargny', 'Sendou', 'Diamniadio',
  'Diamniadio Gare', 'Sébikotane', 'Yene', 'Toubab Dialaw', 'Ndayane',
  'Ndayane Port', 'Popenguine', 'Popenguine Plage', 'La Somone', 'Nguékhokh',
  'Mbour Centre', 'Mbour Gare', 'Saly Portudal', 'Saly Niakh Niakhal', 'Joal-Fadiouth',
  'Thiès Centre', 'Thiès Gare', 'Tivaouane', 'Kayar', 'Bambilor',
  'Keur Massar', 'Yeumbeul', 'Malika', 'Cambérène', 'Ouakam',
  'Yoff', 'Ngor', 'Almadies', 'Mamelles', 'Hann',
];

// Génère des coordonnées plausibles autour de la zone Dakar (14.7N,-17.4E) à
// Mbour (14.4N,-16.9E), pour rester géographiquement cohérent avec l'axe réel.
function generateCoordinates(index, total) {
  const t = index / total;
  const lat = 14.72 - t * 0.33 + (Math.random() - 0.5) * 0.03;
  const lon = -17.45 + t * 0.55 + (Math.random() - 0.5) * 0.03;
  return { lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)) };
}

function pad(n, len = 2) {
  return String(n).padStart(len, '0');
}

function csvEscape(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function writeCsv(filename, header, rows) {
  const lines = [header.join(',')];
  for (const row of rows) {
    lines.push(header.map((h) => csvEscape(row[h])).join(','));
  }
  fs.writeFileSync(path.join(OUT_DIR, filename), lines.join('\n') + '\n', 'utf8');
  console.log(`✓ ${filename} (${rows.length} lignes)`);
}

// ----------------------------------------------------------------------------
// 1) agency.txt
// ----------------------------------------------------------------------------
const agencies = [
  {
    agency_id: 'AGENCY_1',
    agency_name: 'Petite Côte Transit (Réseau pédagogique GTFS)',
    agency_url: 'https://example.org/petite-cote-transit',
    agency_timezone: 'Africa/Dakar',
    agency_lang: 'fr',
  },
];

// ----------------------------------------------------------------------------
// 2) stops.txt
// ----------------------------------------------------------------------------
const stops = [];
for (let i = 0; i < numStops; i++) {
  const baseName = PLACE_NAMES[i % PLACE_NAMES.length];
  const suffix = i >= PLACE_NAMES.length ? ` Arrêt ${Math.floor(i / PLACE_NAMES.length) + 1}` : '';
  const { lat, lon } = generateCoordinates(i, numStops);
  stops.push({
    stop_id: `STOP_${pad(i, 4)}`,
    stop_name: `${baseName}${suffix}`,
    stop_lat: lat,
    stop_lon: lon,
    zone_id: `ZONE_${Math.floor(i / 15)}`,
    location_type: 0,
  });
}

// ----------------------------------------------------------------------------
// 3) routes.txt
// ----------------------------------------------------------------------------
const ROUTE_TYPE_BUS = 3;
const routeColors = ['1F8A70', 'E94F37', '393E41', '3F88C5', 'D72638', '140F2D'];
const routes = [];
for (let r = 0; r < numRoutes; r++) {
  routes.push({
    route_id: `ROUTE_${pad(r, 3)}`,
    route_short_name: `L${r + 1}`,
    route_long_name: `Ligne ${r + 1} - ${PLACE_NAMES[r % PLACE_NAMES.length]} / ${PLACE_NAMES[(r + 7) % PLACE_NAMES.length]}`,
    route_type: ROUTE_TYPE_BUS,
    route_color: routeColors[r % routeColors.length],
    agency_id: 'AGENCY_1',
  });
}

// ----------------------------------------------------------------------------
// 4) calendar.txt — services simples : semaine (weekday) et week-end (weekend)
// ----------------------------------------------------------------------------
const calendar = [
  {
    service_id: 'WEEKDAY',
    monday: 1, tuesday: 1, wednesday: 1, thursday: 1, friday: 1, saturday: 0, sunday: 0,
    start_date: '20260101', end_date: '20261231',
  },
  {
    service_id: 'WEEKEND',
    monday: 0, tuesday: 0, wednesday: 0, thursday: 0, friday: 0, saturday: 1, sunday: 1,
    start_date: '20260101', end_date: '20261231',
  },
];

// ----------------------------------------------------------------------------
// 5) trips.txt + 6) stop_times.txt
// Chaque route dessert une séquence d'arrêts consécutifs (sous-ensemble de
// `stops`), et plusieurs départs (trips) sont générés à intervalles réguliers.
// ----------------------------------------------------------------------------
const trips = [];
const stopTimes = [];

function minutesToGtfsTime(totalMinutes) {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${pad(h)}:${pad(m)}:00`;
}

for (let r = 0; r < numRoutes; r++) {
  const routeId = `ROUTE_${pad(r, 3)}`;
  // Chaque ligne dessert entre 6 et 12 arrêts consécutifs choisis dans `stops`
  const routeStopCount = Math.min(numStops, 6 + (r % 7));
  const startIdx = (r * 3) % Math.max(1, numStops - routeStopCount);
  const routeStops = [];
  for (let s = 0; s < routeStopCount; s++) {
    routeStops.push(stops[(startIdx + s) % numStops]);
  }

  for (let t = 0; t < numTripsPerRoute; t++) {
    const serviceId = t % 5 === 4 ? 'WEEKEND' : 'WEEKDAY';
    const tripId = `TRIP_${pad(r, 3)}_${pad(t, 3)}`;
    const direction = t % 2; // alterne aller / retour
    const orderedStops = direction === 0 ? routeStops : [...routeStops].reverse();

    trips.push({
      trip_id: tripId,
      route_id: routeId,
      service_id: serviceId,
      trip_headsign: `${orderedStops[orderedStops.length - 1].stop_name}`,
      direction_id: direction,
    });

    // Premier départ à 05:30, un trip toutes les ~12 minutes, étalé sur la journée
    const departureBase = 330 + t * 12; // minutes depuis minuit
    let currentMinute = departureBase;

    const stopsForThisTrip = orderedStops.slice(0, Math.min(orderedStops.length, numStopTimesPerTrip));
    for (let seq = 0; seq < stopsForThisTrip.length; seq++) {
      const arrival = minutesToGtfsTime(currentMinute);
      currentMinute += 1; // 1 minute d'arrêt
      const departure = minutesToGtfsTime(currentMinute);
      stopTimes.push({
        trip_id: tripId,
        arrival_time: arrival,
        departure_time: departure,
        stop_id: stopsForThisTrip[seq].stop_id,
        stop_sequence: seq + 1,
      });
      // Temps de trajet jusqu'au prochain arrêt : 2 à 6 minutes
      currentMinute += 2 + ((seq + r) % 5);
    }
  }
}

// ----------------------------------------------------------------------------
// Écriture des fichiers CSV
// ----------------------------------------------------------------------------
writeCsv('agency.txt', ['agency_id', 'agency_name', 'agency_url', 'agency_timezone', 'agency_lang'], agencies);
writeCsv('stops.txt', ['stop_id', 'stop_name', 'stop_lat', 'stop_lon', 'zone_id', 'location_type'], stops);
writeCsv('routes.txt', ['route_id', 'route_short_name', 'route_long_name', 'route_type', 'route_color', 'agency_id'], routes);
writeCsv('calendar.txt', ['service_id', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'start_date', 'end_date'], calendar);
writeCsv('trips.txt', ['trip_id', 'route_id', 'service_id', 'trip_headsign', 'direction_id'], trips);
writeCsv('stop_times.txt', ['trip_id', 'arrival_time', 'departure_time', 'stop_id', 'stop_sequence'], stopTimes);

console.log('\n--- Résumé de la génération GTFS ---');
console.log(`Arrêts (stops)        : ${stops.length}`);
console.log(`Lignes (routes)       : ${routes.length}`);
console.log(`Trajets (trips)       : ${trips.length}`);
console.log(`Horaires (stop_times) : ${stopTimes.length}`);
console.log(`Dossier de sortie     : ${OUT_DIR}`);
