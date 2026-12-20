const axios = require('axios');
const User = require('../models/userModel');

let lastPlacesLookupError = '';

exports.getLastPlacesLookupError = () => lastPlacesLookupError;

const cleanEnvKey = (v) => String(v || '').trim().replace(/^['"]|["']$/g, '');

/**
 * Search Google Places by text query (e.g. "Ganesh Traders Sarangarh")
 * Uses Google Places API (New) -> Legacy Text Search -> SerpAPI fallback
 */
exports.searchGoogleBusiness = async (query) => {
  if (!query) throw new Error('Search query is required.');

  const rawPlacesKey = cleanEnvKey(process.env.GOOGLE_PLACES_API_KEY);
  const rawGeminiKey = cleanEnvKey(process.env.GEMINI_API_KEY);
  const apiKey = rawPlacesKey || rawGeminiKey;
  const keySource = rawPlacesKey ? 'GOOGLE_PLACES_API_KEY' : (rawGeminiKey ? 'GEMINI_API_KEY_FALLBACK' : 'NONE');
  const keyHint = apiKey.length >= 12 ? `${apiKey.slice(0, 8)}...${apiKey.slice(-4)}` : 'INVALID';
  lastPlacesLookupError = '';
  console.log(`[GooglePlacesService] 🔍 Searching Google Places for: "${query}" (keySource=${keySource}, key=${keyHint}, len=${apiKey.length})`);

  // 1. Try Google Places API (New) Text Search
  if (apiKey && !apiKey.includes('dummy')) {
    try {
      const url = 'https://places.googleapis.com/v1/places:searchText';
      const response = await axios.post(
        url,
        { textQuery: query },
        {
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': apiKey,
            'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.rating,places.userRatingCount,places.googleMapsUri,places.websiteUri,places.nationalPhoneNumber,places.photos,places.regularOpeningHours,places.primaryTypeDisplayName'
          },
          timeout: 6000
        }
      );

      const places = response.data?.places || [];
      if (places.length > 0) {
        console.log(`✅ [GooglePlacesService] Found ${places.length} places via Places API (New)`);
        return places.map(p => ({
          placeId: p.id,
          name: p.displayName?.text || '',
          address: p.formattedAddress || '',
          rating: p.rating || 0,
          userRatingCount: p.userRatingCount || 0,
          googleMapsUri: p.googleMapsUri || '',
          phoneNumber: p.nationalPhoneNumber || '',
          website: p.websiteUri || '',
          photoCount: Array.isArray(p.photos) ? p.photos.length : 0,
          primaryType: p.primaryTypeDisplayName?.text || '',
          weekdayHours: Array.isArray(p.regularOpeningHours?.weekdayDescriptions) ? p.regularOpeningHours.weekdayDescriptions : [],
          source: 'google_places_api'
        }));
      }
    } catch (err) {
      const gErrObj = err?.response?.data?.error || {};
      const gErr = gErrObj.message || err.message;
      const gReason = (Array.isArray(gErrObj.details) && gErrObj.details[0]?.reason) || gErrObj.status || '';
      const gMeta = Array.isArray(gErrObj.details) && gErrObj.details[0]?.metadata
        ? JSON.stringify(gErrObj.details[0].metadata)
        : '';
      lastPlacesLookupError = `${keySource} (${keyHint}): ${gReason ? `${gReason} - ` : ''}${gErr}${gMeta ? ` ${gMeta}` : ''}`;
      console.warn(`⚠️ [GooglePlacesService] Places API (New) failed (${lastPlacesLookupError}). Trying Legacy / SerpAPI.`);

      // 1b. Try Legacy Google Places Text Search (in case key uses legacy Places API — gives exact human-readable error_message)
      try {
        const legacyRes = await axios.get('https://maps.googleapis.com/maps/api/place/textsearch/json', {
          params: { query, key: apiKey },
          timeout: 5000
        });
        if (legacyRes.data?.status === 'OK' && Array.isArray(legacyRes.data.results) && legacyRes.data.results.length > 0) {
          console.log(`✅ [GooglePlacesService] Found ${legacyRes.data.results.length} places via Legacy Places API`);
          lastPlacesLookupError = '';
          return legacyRes.data.results.map(p => ({
            placeId: p.place_id || '',
            name: p.name || '',
            address: p.formatted_address || '',
            rating: p.rating || 0,
            userRatingCount: p.user_ratings_total || 0,
            googleMapsUri: p.place_id ? `https://maps.google.com/?q=place_id:${p.place_id}` : '',
            phoneNumber: '',
            website: '',
            photoCount: Array.isArray(p.photos) ? p.photos.length : 0,
            primaryType: Array.isArray(p.types) && p.types[0] ? String(p.types[0]).replace(/_/g, ' ') : '',
            weekdayHours: [],
            source: 'google_places_api'
          }));
        } else if (legacyRes.data?.status && legacyRes.data.status !== 'ZERO_RESULTS') {
          const legacyDetail = `${legacyRes.data.status}${legacyRes.data.error_message ? `: ${legacyRes.data.error_message}` : ''}`;
          lastPlacesLookupError = `${lastPlacesLookupError} | Legacy -> ${legacyDetail}`;
          console.warn(`⚠️ [GooglePlacesService] Legacy Places API failed (${legacyDetail})`);
        }
      } catch (legErr) {
        console.warn(`⚠️ [GooglePlacesService] Legacy Places request error:`, legErr.message);
      }
    }
  } else {
    lastPlacesLookupError = 'GOOGLE_PLACES_API_KEY missing on server';
  }

  // 2. Fallback to SerpAPI Google Maps Engine
  if (process.env.SERP_API_KEY) {
    try {
      const serpUrl = `https://serpapi.com/search.json?engine=google_maps&q=${encodeURIComponent(query)}&gl=in&hl=en&type=search&api_key=${process.env.SERP_API_KEY}`;
      const serpRes = await axios.get(serpUrl, { timeout: 9000 });
      const data = serpRes.data;

      if (data.local_results && data.local_results.length > 0) {
        console.log(`✅ [GooglePlacesService] Found ${data.local_results.length} places via SerpAPI fallback for "${query}"`);
        return data.local_results.map(r => {
          const pid = r.place_id || r.data_id || '';
          const fallbackMaps = r.link || (r.title
            ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([r.title, r.address].filter(Boolean).join(', '))}${r.place_id ? `&query_place_id=${encodeURIComponent(r.place_id)}` : ''}`
            : '');
          return {
            placeId: pid,
            name: r.title || '',
            address: r.address || '',
            rating: Number(r.rating || 0),
            userRatingCount: Number(r.reviews || 0),
            googleMapsUri: fallbackMaps,
            phoneNumber: r.phone || '',
            website: r.website || '',
            primaryType: r.type || (Array.isArray(r.types) ? r.types[0] : '') || '',
            weekdayHours: r.hours ? [r.hours] : [],
            photoCount: r.thumbnail ? 1 : 0,
            source: 'serp_maps_fallback'
          };
        });
      } else if (data.place_results) {
        const p = data.place_results;
        console.log(`✅ [GooglePlacesService] Found exact place_results via SerpAPI fallback for "${query}"`);
        return [{
          placeId: p.place_id || p.data_id || '',
          name: p.title || '',
          address: p.address || '',
          rating: Number(p.rating || 0),
          userRatingCount: Number(p.reviews || 0),
          googleMapsUri: p.link || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([p.title, p.address].filter(Boolean).join(', '))}`,
          phoneNumber: p.phone || '',
          website: p.website || '',
          primaryType: p.type || '',
          weekdayHours: p.hours ? [p.hours] : [],
          photoCount: Array.isArray(p.images) ? p.images.length : (p.thumbnail ? 1 : 0),
          source: 'serp_maps_fallback'
        }];
      }
    } catch (serpErr) {
      console.error(`❌ [GooglePlacesService] SerpAPI fallback error:`, serpErr.message);
    }
  }

  return [];
};

/**
 * Synchronize Google Rating for a user's digital card (Weekly Sync Engine)
 */
exports.syncUserGoogleRating = async (userId, workspaceId = 'main') => {
  const user = await User.findById(userId);
  if (!user) return null;

  let bizName = user.businessName;
  let currentCardConfig = user.digitalCardConfig || {};

  if (workspaceId !== 'main' && Array.isArray(user.workspaces)) {
    const ws = user.workspaces.find(w => String(w._id) === String(workspaceId));
    if (ws) {
      bizName = ws.name || bizName;
      currentCardConfig = ws.digitalCardConfig || {};
    }
  }

  if (!bizName) return null;

  const results = await exports.searchGoogleBusiness(bizName);
  if (results.length > 0) {
    const matched = results[0];
    const reviewLink = matched.placeId
      ? `https://search.google.com/local/writereview?placeid=${matched.placeId}`
      : (matched.googleMapsUri || currentCardConfig.googleBusiness || '');
    const mapsDirUrl = matched.googleMapsUri || currentCardConfig.mapsUrl || (matched.placeId
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([matched.name, matched.address].filter(Boolean).join(', '))}&query_place_id=${encodeURIComponent(matched.placeId)}`
      : '');
    const updatePayload = {
      'digitalCardConfig.googleRating': matched.rating,
      'digitalCardConfig.userRatingCount': matched.userRatingCount,
      'digitalCardConfig.googleReviewCount': matched.userRatingCount,
      'digitalCardConfig.lastRatingSyncedAt': new Date(),
      'digitalCardConfig.googlePlaceId': matched.placeId,
      'digitalCardConfig.googlePhotoCount': Number(matched.photoCount || currentCardConfig.googlePhotoCount || 0),
      'digitalCardConfig.address': matched.address || currentCardConfig.address || '',
      'digitalCardConfig.mapsUrl': mapsDirUrl,
      'digitalCardConfig.googleReview': currentCardConfig.googleReview || reviewLink,
      'digitalCardConfig.googleBusiness': currentCardConfig.googleBusiness || reviewLink
    };

    if (workspaceId === 'main') {
      await User.findByIdAndUpdate(userId, { $set: updatePayload });
    } else {
      await User.updateOne(
        { _id: userId, 'workspaces._id': workspaceId },
        {
          $set: {
            'workspaces.$.address': matched.address || currentCardConfig.address || '',
            'workspaces.$.mapsUrl': mapsDirUrl,
            'workspaces.$.googlePlaceId': matched.placeId,
            'workspaces.$.digitalCardConfig.googleRating': matched.rating,
            'workspaces.$.digitalCardConfig.userRatingCount': matched.userRatingCount,
            'workspaces.$.digitalCardConfig.googleReviewCount': matched.userRatingCount,
            'workspaces.$.digitalCardConfig.lastRatingSyncedAt': new Date(),
            'workspaces.$.digitalCardConfig.googlePlaceId': matched.placeId,
            'workspaces.$.digitalCardConfig.googlePhotoCount': Number(matched.photoCount || currentCardConfig.googlePhotoCount || 0),
            'workspaces.$.digitalCardConfig.address': matched.address || currentCardConfig.address || '',
            'workspaces.$.digitalCardConfig.mapsUrl': mapsDirUrl,
            'workspaces.$.digitalCardConfig.googleReview': currentCardConfig.googleReview || reviewLink,
            'workspaces.$.digitalCardConfig.googleBusiness': currentCardConfig.googleBusiness || reviewLink
          }
        }
      );
    }

    console.log(`⭐ [GoogleRatingSync] Updated rating for "${bizName}": ${matched.rating}★ (${matched.userRatingCount} reviews)`);
    return {
      name: matched.name,
      rating: matched.rating,
      userRatingCount: matched.userRatingCount,
      googleMapsUri: matched.googleMapsUri
    };
  }

  return null;
};
