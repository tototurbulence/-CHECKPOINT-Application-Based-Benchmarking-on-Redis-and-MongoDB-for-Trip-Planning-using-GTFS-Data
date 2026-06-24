require('dotenv').config();

module.exports = {
  mongo: {
    uri: process.env.MONGO_URI || 'mongodb://localhost:27017',
    dbName: process.env.MONGO_DB_NAME || 'gtfs_benchmark',
  },
  redis: {
    url: process.env.REDIS_URL || 'redis://localhost:6379',
  },
  generation: {
    numStops: parseInt(process.env.NUM_STOPS || '150', 10),
    numRoutes: parseInt(process.env.NUM_ROUTES || '25', 10),
    numTripsPerRoute: parseInt(process.env.NUM_TRIPS_PER_ROUTE || '40', 10),
    numStopTimesPerTrip: parseInt(process.env.NUM_STOP_TIMES_PER_TRIP || '12', 10),
  },
  benchmark: {
    iterations: parseInt(process.env.BENCHMARK_ITERATIONS || '50', 10),
    warmupIterations: parseInt(process.env.BENCHMARK_WARMUP_ITERATIONS || '5', 10),
  },
  dataDir: require('path').join(__dirname, '..', 'src', 'data'),
};
