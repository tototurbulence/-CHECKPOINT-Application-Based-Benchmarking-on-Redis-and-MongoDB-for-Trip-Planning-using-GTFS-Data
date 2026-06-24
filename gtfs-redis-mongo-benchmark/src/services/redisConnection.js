/**
 * redisConnection.js
 * ----------------------------------------------------------------------------
 * Gère une connexion unique au client Redis (node-redis v4, API basée sur des
 * Promises). Utilisé par tous les services Redis du projet.
 * ----------------------------------------------------------------------------
 */

const { createClient } = require('redis');
const config = require('../../config/config');

let client = null;

async function connectRedis() {
  if (client && client.isOpen) return client;
  client = createClient({ url: config.redis.url });
  client.on('error', (err) => console.error('Redis Client Error', err));
  await client.connect();
  return client;
}

async function closeRedis() {
  if (client && client.isOpen) {
    await client.quit();
    client = null;
  }
}

function getClient() {
  if (!client || !client.isOpen) {
    throw new Error('Redis non connecté. Appelez connectRedis() avant.');
  }
  return client;
}

module.exports = { connectRedis, closeRedis, getClient };
