/**
 * Shared helpers to normalize social handles/IDs/URLs (YouTube, Instagram, Facebook, Website),
 * construct valid Google Maps Directions URLs (never treating writereview links as Maps),
 * and route external links safely through Android APK native browser bridge when available.
 */

export const normalizeSocialUrl = (rawValue, platform = 'website') => {
  const val = String(rawValue || '').trim();
  if (!val) return '';

  if (/^https?:\/\//i.test(val)) return val;
  if (/^\/\/.+/.test(val)) return `https:${val}`;

  const clean = val.replace(/^\/+/, '');

  if (platform === 'youtube') {
    if (/^(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(clean)) {
      return `https://${clean}`;
    }
    if (clean.startsWith('@')) {
      return `https://www.youtube.com/${clean}`;
    }
    if (/^UC[a-zA-Z0-9_-]{18,}$/.test(clean)) {
      return `https://www.youtube.com/channel/${clean}`;
    }
    if (/^(?:channel|c|user|shorts)\//i.test(clean) || /^watch\?v=/i.test(clean)) {
      return `https://www.youtube.com/${clean}`;
    }
    return `https://www.youtube.com/@${clean.replace(/^@+/, '')}`;
  }

  if (platform === 'instagram') {
    if (/^(?:www\.)?instagram\.com\//i.test(clean)) {
      return `https://${clean}`;
    }
    return `https://www.instagram.com/${clean.replace(/^@+/, '')}`;
  }

  if (platform === 'facebook') {
    if (/^(?:www\.|m\.)?(?:facebook\.com|fb\.com)\//i.test(clean)) {
      return `https://${clean}`;
    }
    return `https://www.facebook.com/${clean.replace(/^@+/, '')}`;
  }

  return `https://${clean}`;
};

export const resolveMapsDirectionsUrl = ({ mapsUrl = '', googlePlaceId = '', businessName = '', address = '' } = {}) => {
  const rawMaps = String(mapsUrl || '').trim();
  const isReviewOrPlaceholder =
    /local\/writereview/i.test(rawMaps) ||
    /g\.page\/r\/.*-review$/i.test(rawMaps);

  if (rawMaps && !isReviewOrPlaceholder) {
    return /^https?:\/\//i.test(rawMaps) ? rawMaps : `https://${rawMaps}`;
  }

  const cleanQuery = [businessName, address].filter(Boolean).join(', ').trim();
  if (googlePlaceId) {
    const q = encodeURIComponent(cleanQuery || businessName || 'Shop Location');
    return `https://www.google.com/maps/search/?api=1&query=${q}&query_place_id=${encodeURIComponent(googlePlaceId)}`;
  }

  if (cleanQuery) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cleanQuery)}`;
  }

  return '';
};

export const openExternalLink = (rawUrl, event = null) => {
  const url = String(rawUrl || '').trim();
  if (!url || url === '#') return;
  if (event && typeof event.preventDefault === 'function') {
    event.preventDefault();
  }
  try {
    if (typeof window !== 'undefined' && window.AndroidBridge?.openInExternalBrowser) {
      window.AndroidBridge.openInExternalBrowser(url);
      return;
    }
  } catch (_) {}
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
};
