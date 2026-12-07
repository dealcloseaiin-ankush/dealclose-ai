const Replicate = require('replicate');

/**
 * Checks whether REPLICATE_API_TOKEN is configured with a real value (not a placeholder).
 * @returns {boolean}
 */
function hasValidReplicateToken() {
  const token = String(process.env.REPLICATE_API_TOKEN || '').trim();
  if (!token) return false;
  const lower = token.toLowerCase();
  return !lower.includes('your_') && !lower.includes('placeholder') && !lower.includes('dummy');
}

/**
 * Returns a configured Replicate client when a valid token exists, otherwise null.
 * @returns {Replicate | null}
 */
function getReplicateClient() {
  if (!hasValidReplicateToken()) return null;
  return new Replicate({ auth: process.env.REPLICATE_API_TOKEN.trim() });
}

/**
 * Extracts a usable HTTPS/URL string from Replicate v1.4+ output (string, array, or FileOutput).
 * @param {unknown} output
 * @returns {string | null}
 */
function extractReplicateUrl(output) {
  if (!output) return null;
  const candidate = Array.isArray(output) ? output[0] : output;
  if (!candidate) return null;
  if (typeof candidate === 'string') return candidate;
  if (typeof candidate.url === 'function') {
    const resolved = candidate.url();
    return resolved ? String(resolved) : null;
  }
  if (typeof candidate.url === 'string') return candidate.url;
  const str = String(candidate);
  return /^https?:\/\//i.test(str) ? str : null;
}

module.exports = {
  hasValidReplicateToken,
  getReplicateClient,
  extractReplicateUrl
};
