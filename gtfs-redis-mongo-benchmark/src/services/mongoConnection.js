/**
 * mongoConnection.js
 * ----------------------------------------------------------------------------
 * Gère une connexion unique (singleton) au client MongoDB, réutilisée par
 * tous les services. Utilise le driver officiel `mongodb` (pas mongoose),
 * pour rester proche des performances brutes du moteur lors du benchmark.
 * ----------------------------------------------------------------------------
 */

const { MongoClient } = require('mongodb');
const config = require('../../config/config');

let client = null;
let db = null;

async function connectMongo() {
  if (db) return db;
  client = new MongoClient(config.mongo.uri, {
    maxPoolSize: 20,
    serverSelectionTimeoutMS: 2000,
    connectTimeoutMS: 2000,
  });
  try {
    await client.connect();
    // Force une vérification immédiate de la connexion (ping), pour échouer
    // rapidement et proprement si aucun serveur MongoDB n'est joignable.
    await client.db('admin').command({ ping: 1 });
    db = client.db(config.mongo.dbName);
    return db;
  } catch (err) {
    await client.close().catch(() => {});
    client = null;
    db = null;
    throw err;
  }
}

async function closeMongo() {
  if (client) {
    await client.close();
    client = null;
    db = null;
  }
}

function getDb() {
  if (!db) {
    throw new Error('MongoDB non connecté. Appelez connectMongo() avant.');
  }
  return db;
}

module.exports = { connectMongo, closeMongo, getDb };
