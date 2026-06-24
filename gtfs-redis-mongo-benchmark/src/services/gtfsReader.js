/**
 * gtfsReader.js
 * ----------------------------------------------------------------------------
 * Lit les fichiers GTFS (.txt au format CSV) depuis src/data/ et les retourne
 * sous forme de tableaux d'objets JS, avec parsing des types numériques.
 * ----------------------------------------------------------------------------
 */

const fs = require('fs');
const path = require('path');
const csv = require('csv-parser');
const config = require('../../config/config');

function readGtfsFile(filename) {
  return new Promise((resolve, reject) => {
    const filePath = path.join(config.dataDir, filename);
    if (!fs.existsSync(filePath)) {
      return reject(new Error(`Fichier GTFS introuvable: ${filePath}. Lancez d'abord "npm run generate-data".`));
    }
    const rows = [];
    fs.createReadStream(filePath)
      .pipe(csv())
      .on('data', (row) => rows.push(row))
      .on('end', () => resolve(rows))
      .on('error', reject);
  });
}

function toNumber(v) {
  const n = Number(v);
  return Number.isNaN(n) ? v : n;
}

async function loadAllGtfs() {
  const [agency, stops, routes, calendar, trips, stopTimes] = await Promise.all([
    readGtfsFile('agency.txt'),
    readGtfsFile('stops.txt'),
    readGtfsFile('routes.txt'),
    readGtfsFile('calendar.txt'),
    readGtfsFile('trips.txt'),
    readGtfsFile('stop_times.txt'),
  ]);

  // Normalisation des types numériques (le CSV renvoie tout en string)
  stops.forEach((s) => {
    s.stop_lat = toNumber(s.stop_lat);
    s.stop_lon = toNumber(s.stop_lon);
    s.location_type = toNumber(s.location_type);
  });
  routes.forEach((r) => {
    r.route_type = toNumber(r.route_type);
  });
  trips.forEach((t) => {
    t.direction_id = toNumber(t.direction_id);
  });
  stopTimes.forEach((st) => {
    st.stop_sequence = toNumber(st.stop_sequence);
  });

  return { agency, stops, routes, calendar, trips, stopTimes };
}

module.exports = { readGtfsFile, loadAllGtfs };
