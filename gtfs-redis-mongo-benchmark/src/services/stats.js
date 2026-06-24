/**
 * stats.js — petites fonctions statistiques pour analyser les temps mesurés.
 */

function mean(arr) {
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function percentile(arr, p) {
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(idx);
  const upper = Math.ceil(idx);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (idx - lower);
}

function summarize(samplesMs) {
  if (!samplesMs.length) {
    return { count: 0, meanMs: null, p50Ms: null, p95Ms: null, p99Ms: null, minMs: null, maxMs: null };
  }
  return {
    count: samplesMs.length,
    meanMs: Number(mean(samplesMs).toFixed(3)),
    p50Ms: Number(percentile(samplesMs, 50).toFixed(3)),
    p95Ms: Number(percentile(samplesMs, 95).toFixed(3)),
    p99Ms: Number(percentile(samplesMs, 99).toFixed(3)),
    minMs: Number(Math.min(...samplesMs).toFixed(3)),
    maxMs: Number(Math.max(...samplesMs).toFixed(3)),
  };
}

module.exports = { mean, percentile, summarize };
