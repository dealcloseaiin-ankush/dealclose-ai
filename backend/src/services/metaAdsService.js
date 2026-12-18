const axios = require('axios');
const crypto = require('crypto');
const Lead = require('../models/leadModel'); // 🚀 NEW: To fetch lead data

// Meta requires user data to be hashed in SHA256 before sending
const hashData = (str) => {
  if (!str) return null;
  return crypto.createHash('sha256').update(str.trim().toLowerCase()).digest('hex');
};

// 1. Send Instagram Direct Message (DM) via Profile ID
exports.sendInstagramDM = async (accessToken, recipientId, messageText, loginType = 'facebook_business') => {
  const isNative = loginType === 'instagram_basic_display' || loginType === 'instagram_business_login';
  const baseUrl = isNative
    ? 'https://graph.instagram.com/v21.0/me/messages'
    : 'https://graph.facebook.com/v19.0/me/messages';
  try {
    const response = await axios.post(
      baseUrl,
      {
        recipient: { id: recipientId },
        message: { text: messageText },
        messaging_type: 'RESPONSE'
      },
      {
        params: { access_token: accessToken },
        timeout: 10000
      }
    );
    return response;
  } catch (error) {
    console.error('❌ Meta Graph API DM Error:', error.response?.data || error.message);
    throw error;
  }
};

// 2. 🚀 FIXED: Send Private DM Reply safely with robust multi-endpoint fallback
exports.sendInstagramCommentPrivateReply = async (accessToken, pageId, commentId, messageText, loginType = 'facebook_business', igUserId = null) => {
  if (!accessToken) {
    throw new Error("[PRIVATE_REPLY] Missing access token");
  }

  const isNative = loginType === 'instagram_basic_display' || loginType === 'instagram_business_login';
  
  // List of candidate endpoints and payloads to attempt in order
  const attempts = [];

  // Attempt A: Native Instagram direct DM to user ID
  if (igUserId) {
    attempts.push({
      name: "Native IG me/messages (User ID)",
      url: `https://graph.instagram.com/v21.0/me/messages`,
      payload: { recipient: { id: igUserId }, message: { text: messageText } }
    });
    attempts.push({
      name: "Facebook Graph me/messages (User ID)",
      url: `https://graph.facebook.com/v21.0/me/messages`,
      payload: { recipient: { id: igUserId }, message: { text: messageText } }
    });
  }

  // Attempt B: Page-level private reply to comment ID (if pageId is present)
  if (pageId && commentId) {
    attempts.push({
      name: "Facebook Page messages (Comment ID)",
      url: `https://graph.facebook.com/v21.0/${pageId}/messages`,
      payload: { recipient: { comment_id: commentId }, message: { text: messageText }, messaging_type: "RESPONSE" }
    });
  }

  // Attempt C: me/messages with comment ID
  if (commentId) {
    attempts.push({
      name: "Facebook Graph me/messages (Comment ID)",
      url: `https://graph.facebook.com/v21.0/me/messages`,
      payload: { recipient: { comment_id: commentId }, message: { text: messageText }, messaging_type: "RESPONSE" }
    });
  }

  let lastError = null;
  for (const attempt of attempts) {
    try {
      console.log(`[PRIVATE REPLY] Attempting: ${attempt.name} -> ${attempt.url}`);
      const response = await axios.post(
        attempt.url,
        attempt.payload,
        {
          params: { access_token: accessToken },
          headers: { Authorization: `Bearer ${accessToken}` }
        }
      );
      console.log(`✅ [PRIVATE REPLY SUCCESS] via ${attempt.name}:`, response.data);
      return response.data;
    } catch (err) {
      lastError = err;
      const metaMsg = err.response?.data?.error?.message || err.message;
      console.warn(`⚠️ [PRIVATE REPLY] Failed attempt (${attempt.name}): ${metaMsg}`);
    }
  }

  if (lastError) {
    console.error("❌ [PRIVATE REPLY] All dispatch strategies failed. Last error:", lastError.response?.data || lastError.message);
    throw lastError;
  }
};

// 🌟 NEW ADDED: Fires a Public Reply directly on the post comment feed for visibility conversions
exports.sendInstagramPublicCommentReply = async (accessToken, commentId, messageText) => {
  try {
    const response = await axios.post(
      `https://graph.facebook.com/v19.0/${commentId}/replies`,
      { message: messageText },
      {
        headers: { Authorization: `Bearer ${accessToken}` }
      }
    );
    return response.data;
  } catch (error) {
    console.error("❌ Meta Graph API Public Feed Comment Reply Error:", error.response?.data || error.message);
    return null;
  }
};

// 3. Fetch Instagram User Profile (Name, Username)
exports.getInstagramProfile = async (accessToken, igSid) => {
  try {
    const response = await axios.get(
      `https://graph.facebook.com/v19.0/${igSid}?fields=name,username,profile_pic`,
      {
        headers: { Authorization: `Bearer ${accessToken}` }
      }
    );
    return response.data;
  } catch (error) {
    console.error("❌ Meta Graph API Profile Fetch Error:", error.response?.data?.error?.message || error.message);
    return null;
  }
};

// 4. Send Conversion Event
exports.sendConversionEvent = async (pixelId, accessToken, phone, eventName = 'Purchase') => {
  try {
    if (!pixelId || !accessToken || !phone) return;

    const payload = {
      data: [
        {
          event_name: eventName,
          event_time: Math.floor(Date.now() / 1000),
          action_source: "system_generated",
          user_data: {
            ph: [hashData(phone)]
          }
        }
      ]
    };

    const url = `https://graph.facebook.com/v19.0/${pixelId}/events?access_token=${accessToken}`;
    await axios.post(url, payload);
    console.log(`✅ [Meta Ads] Conversion event '${eventName}' successfully synced for lead: ${phone}`);
  } catch (error) {
    console.error(`❌ [Meta Ads] Conversion API Error:`, error.response?.data || error.message);
  }
};

// 6. 🚀 NEW: Get all Ad Accounts linked to a user's Meta token
exports.getAdAccounts = async (accessToken) => {
  try {
    const response = await axios.get(
      `https://graph.facebook.com/v19.0/me/adaccounts`,
      {
        params: {
          fields: 'name,account_id,balance,currency',
          access_token: accessToken,
        }
      }
    );
    return response.data.data;
  } catch (error) {
    console.error("❌ Meta Ad Accounts Fetch Error:", error.response?.data?.error || error.message);
    throw error;
  }
};

// 5. 🚀 NEW: Create a Custom Audience from WhatsApp Leads
exports.createCustomAudience = async (adAccountId, accessToken, audienceName, description, leadStatus) => {
  try {
    // 1. Fetch leads from your database based on status
    // leadStatus can be 'converted', 'hot', 'lost', etc.
    const leads = await Lead.find({ status: leadStatus }).select('phoneNumber email').lean();
    if (leads.length === 0) {
      throw new Error(`No leads found with status '${leadStatus}' to create an audience.`);
    }

    // 2. Prepare the data for hashing (phone numbers and emails)
    const usersData = leads.map(lead => {
      const phone = lead.phoneNumber ? lead.phoneNumber.replace(/\D/g, '') : null;
      // Assuming Indian numbers, add country code if missing
      const formattedPhone = phone && phone.length === 10 ? `91${phone}` : phone;
      return {
        // Meta recommends sending both email and phone for better matching
        email: lead.email ? hashData(lead.email) : null,
        phone: formattedPhone ? hashData(formattedPhone) : null,
      };
    }).filter(u => u.email || u.phone); // Filter out leads with no contact info

    const schema = ['EMAIL', 'PHONE'];
    const dataToUpload = usersData.map(u => [u.email, u.phone]);

    // 3. Create a new Custom Audience on Meta
    const createAudienceResponse = await axios.post(
      `https://graph.facebook.com/v19.0/${adAccountId}/customaudiences`,
      {
        name: audienceName,
        description: description,
        subtype: 'CUSTOM',
        customer_file_source: 'USER_PROVIDED_ONLY',
        access_token: accessToken,
      }
    );
    const audienceId = createAudienceResponse.data.id;

    // 4. Add the hashed user data to this new audience
    await axios.post(
      `https://graph.facebook.com/v19.0/${audienceId}/users`,
      { payload: { schema, data: dataToUpload }, access_token: accessToken }
    );

    return { success: true, audienceId, audienceName, userCount: dataToUpload.length };
  } catch (error) {
    console.error("❌ Meta Custom Audience Error:", error.response?.data?.error || error.message);
    throw error;
  }
};

const GRAPH_BASE = 'https://graph.facebook.com/v19.0';

const normalizeAdAccountId = (adAccountId = '') => {
  const clean = String(adAccountId || '').trim();
  if (!clean) return '';
  return clean.startsWith('act_') ? clean : `act_${clean}`;
};

const extractMetaErrorMessage = (error) => {
  const metaErr = error?.response?.data?.error;
  if (!metaErr) return error?.message || 'Unknown Meta API error';
  const detail = metaErr.error_user_msg || metaErr.message || error.message;
  const code = metaErr.code ? ` (Code ${metaErr.code})` : '';
  return `${detail}${code}`;
};

const extractLeadsFromActions = (actions = []) => {
  if (!Array.isArray(actions)) return 0;
  const leadActionTypes = new Set([
    'lead',
    'onsite_conversion.lead_grouped',
    'offsite_conversion.fb_pixel_lead',
    'onsite_conversion.messaging_conversation_started_7d',
    'contact_total',
  ]);
  return actions.reduce((sum, item) => {
    if (leadActionTypes.has(item.action_type)) {
      return sum + (Number(item.value) || 0);
    }
    return sum;
  }, 0);
};

// 7. Send Facebook Page Messenger Reply
exports.sendFacebookMessengerReply = async (pageAccessToken, pageId, recipientId, messageText) => {
  if (!pageAccessToken || !pageId || !recipientId) {
    throw new Error('Missing Facebook Page token, pageId, or recipientId.');
  }
  try {
    const response = await axios.post(
      `${GRAPH_BASE}/${pageId}/messages`,
      {
        recipient: { id: recipientId },
        messaging_type: 'RESPONSE',
        message: { text: messageText },
      },
      { params: { access_token: pageAccessToken } }
    );
    return response.data;
  } catch (error) {
    throw new Error(extractMetaErrorMessage(error));
  }
};

// 8. Geocode City/Shop Area & Search Meta Geo Locations (Supports Strict 5-10 km Hyper-Local Radius)
exports.geocodeLocalArea = async (queryText = '') => {
  const cleanQ = String(queryText || '').trim();
  if (!cleanQ) return null;

  const placesKey = process.env.GOOGLE_PLACES_API_KEY || process.env.GEMINI_API_KEY;
  if (placesKey && !placesKey.includes('dummy')) {
    try {
      const resp = await axios.post(
        'https://places.googleapis.com/v1/places:searchText',
        { textQuery: `${cleanQ}, India` },
        {
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': placesKey,
            'X-Goog-FieldMask': 'places.displayName,places.formattedAddress,places.location'
          },
          timeout: 5000
        }
      );
      const top = resp.data?.places?.[0];
      if (top?.location?.latitude && top?.location?.longitude) {
        return {
          latitude: Number(top.location.latitude),
          longitude: Number(top.location.longitude),
          addressString: top.formattedAddress || cleanQ,
          source: 'google_places'
        };
      }
    } catch (_) {}
  }

  try {
    const nomRes = await axios.get('https://nominatim.openstreetmap.org/search', {
      params: { q: `${cleanQ}, India`, format: 'json', limit: 1 },
      headers: { 'User-Agent': 'DealCloseAI-AdsGeo/1.0' },
      timeout: 5000
    });
    const first = Array.isArray(nomRes.data) ? nomRes.data[0] : null;
    if (first?.lat && first?.lon) {
      return {
        latitude: Number(first.lat),
        longitude: Number(first.lon),
        addressString: first.display_name || cleanQ,
        source: 'nominatim'
      };
    }
  } catch (_) {}

  return null;
};

exports.searchGeoLocations = async (
  accessToken,
  locationNames = [],
  { radiusKm = null, localOnly = false, latitude = null, longitude = null } = {}
) => {
  const parsedRadius = Number(radiusKm);
  const hasRadiusPin = Number.isFinite(parsedRadius) && parsedRadius > 0;
  const clampedRadius = hasRadiusPin ? Math.max(1, Math.min(80, Math.round(parsedRadius))) : 10;

  const parsedLat = (latitude !== null && latitude !== undefined && latitude !== '') ? Number(latitude) : NaN;
  const parsedLng = (longitude !== null && longitude !== undefined && longitude !== '') ? Number(longitude) : NaN;
  const hasExplicitCoords = Number.isFinite(parsedLat) && Number.isFinite(parsedLng) && (parsedLat !== 0 || parsedLng !== 0);

  // Explicit coordinates OR tight hyper-local radius (<= 16 km -> must use custom_locations pin drop, because Meta city targeting minimum is ~17 km)
  if ((hasRadiusPin && clampedRadius <= 16) || hasExplicitCoords) {
    const customLocations = [];
    if (hasExplicitCoords) {
      customLocations.push({
        latitude: parsedLat,
        longitude: parsedLng,
        radius: clampedRadius,
        distance_unit: 'kilometer',
        ...(locationNames?.[0] ? { address_string: String(locationNames[0]).trim() } : {})
      });
    } else {
      for (const rawQuery of (locationNames || []).slice(0, 4)) {
        const q = String(rawQuery || '').trim();
        if (!q || /^india$/i.test(q)) continue;
        const geo = await exports.geocodeLocalArea(q);
        if (geo) {
          customLocations.push({
            latitude: geo.latitude,
            longitude: geo.longitude,
            radius: clampedRadius,
            distance_unit: 'kilometer',
            address_string: geo.addressString
          });
        }
      }
    }

    if (customLocations.length > 0) {
      return {
        custom_locations: customLocations,
        location_types: ['home', 'recent']
      };
    }
    if (localOnly || hasRadiusPin) {
      throw new Error(`Hyper-local ${clampedRadius} km targeting ke liye "${locationNames.join(', ') || 'location'}" ke coordinates nahi mile. Kripya sahi City + Pin / Shop Address daalein taaki ad poore India me na faile.`);
    }
  }

  const geoLocations = {};
  const cities = [];
  const countries = [];

  for (const rawQuery of (locationNames || []).slice(0, 6)) {
    const q = String(rawQuery || '').trim();
    if (!q) continue;
    if (localOnly && /^india$/i.test(q)) continue;
    try {
      const { data } = await axios.get(`${GRAPH_BASE}/search`, {
        params: {
          type: 'adgeolocation',
          location_types: JSON.stringify(['city', 'region', 'country']),
          q,
          limit: 1,
          access_token: accessToken,
        },
        timeout: 8000,
      });
      const match = data?.data?.[0];
      if (!match) continue;
      if (match.type === 'city') {
        const cityRadius = hasRadiusPin ? Math.max(17, Math.min(80, clampedRadius)) : 17;
        cities.push({ key: match.key, radius: cityRadius, distance_unit: 'kilometer' });
      } else if (match.type === 'country' && !localOnly) {
        countries.push(match.country_code || match.key);
      } else if (match.type === 'region') {
        geoLocations.regions = geoLocations.regions || [];
        geoLocations.regions.push({ key: match.key });
      }
    } catch (err) {
      console.warn(`⚠️ [Meta Geo Search] Skipped "${q}":`, extractMetaErrorMessage(err));
    }
  }

  if (cities.length > 0) {
    geoLocations.cities = cities;
    geoLocations.location_types = ['home', 'recent'];
  }
  if (countries.length > 0) geoLocations.countries = [...new Set(countries)];

  if (!geoLocations.cities && !geoLocations.regions && !geoLocations.countries) {
    if (localOnly) {
      throw new Error(`Strict Local Mode: "${locationNames.join(', ')}" city Meta par match nahi hui — exact City + State naam likhein ya 5/10 km Radius Pin chunein.`);
    }
    geoLocations.countries = ['IN'];
  }
  return geoLocations;
};

// 9. Search Meta Detailed Interests
exports.searchInterests = async (accessToken, interestNames = []) => {
  const resolved = [];
  const seen = new Set();

  for (const rawInterest of (interestNames || []).slice(0, 5)) {
    const q = String(rawInterest || '').trim();
    if (!q) continue;
    try {
      const { data } = await axios.get(`${GRAPH_BASE}/search`, {
        params: {
          type: 'adinterest',
          q,
          limit: 1,
          access_token: accessToken,
        },
        timeout: 8000,
      });
      const match = data?.data?.[0];
      if (match?.id && !seen.has(match.id)) {
        seen.add(match.id);
        resolved.push({ id: match.id, name: match.name });
      }
    } catch (err) {
      console.warn(`⚠️ [Meta Interest Search] Skipped "${q}":`, extractMetaErrorMessage(err));
    }
  }
  return resolved;
};

// 10. Upload Ad Image from URL to Meta Ad Account
exports.uploadAdImageFromUrl = async (adAccountId, accessToken, imageUrl) => {
  if (!imageUrl) return null;
  const actId = normalizeAdAccountId(adAccountId);
  try {
    const imgResp = await axios.get(imageUrl, { responseType: 'arraybuffer', timeout: 15000 });
    const base64Bytes = Buffer.from(imgResp.data).toString('base64');
    const uploadResp = await axios.post(`${GRAPH_BASE}/${actId}/adimages`, {
      bytes: base64Bytes,
      access_token: accessToken,
    });
    const imagesObj = uploadResp.data?.images || {};
    const firstKey = Object.keys(imagesObj)[0];
    return firstKey ? imagesObj[firstKey].hash : null;
  } catch (error) {
    console.warn('⚠️ [Meta AdImage Upload] Failed:', extractMetaErrorMessage(error));
    return null;
  }
};

// 11. End-to-End Campaign -> AdSet -> Creative -> Ad Launch on Meta
exports.launchFullMetaAdCampaign = async ({
  adAccountId,
  accessToken,
  pageId,
  instagramAccountId = '',
  campaignName,
  objective = 'OUTCOME_LEADS',
  status = 'PAUSED',
  dailyBudgetInr = 500,
  headline,
  primaryText,
  description = '',
  hashtags = [],
  callToAction = 'LEARN_MORE',
  destinationUrl = '',
  mediaUrl = '',
  ageMin = 18,
  ageMax = 55,
  gender = 'All',
  locations = [],
  radiusKm = null,
  localOnly = false,
  latitude = null,
  longitude = null,
  interests = [],
  customAudienceIds = [],
}) => {
  const actId = normalizeAdAccountId(adAccountId);
  if (!actId || !accessToken) {
    throw new Error('Meta Ad Account ID and Access Token are required.');
  }
  if (!pageId) {
    throw new Error('Connected Facebook Page ID is required to publish Meta Ads.');
  }

  try {
    const safeStatus = status === 'ACTIVE' ? 'ACTIVE' : 'PAUSED';
    const validObjectives = new Set([
      'OUTCOME_AWARENESS',
      'OUTCOME_TRAFFIC',
      'OUTCOME_ENGAGEMENT',
      'OUTCOME_LEADS',
      'OUTCOME_SALES',
    ]);
    const safeObjective = validObjectives.has(objective) ? objective : 'OUTCOME_TRAFFIC';

    // Step 1: Create Campaign
    const campaignRes = await axios.post(`${GRAPH_BASE}/${actId}/campaigns`, {
      name: campaignName || `DealClose AI - ${new Date().toLocaleDateString('en-IN')}`,
      objective: safeObjective,
      status: safeStatus,
      special_ad_categories: [],
      access_token: accessToken,
    });
    const metaCampaignId = campaignRes.data?.id;
    if (!metaCampaignId) throw new Error('Meta did not return a Campaign ID.');

    // Step 2: Resolve Targeting & Create Ad Set
    const geoLocations = await exports.searchGeoLocations(accessToken, locations, {
      radiusKm,
      localOnly,
      latitude,
      longitude
    });
    const resolvedInterests = await exports.searchInterests(accessToken, interests);

    const targeting = {
      geo_locations: geoLocations,
      age_min: Math.max(18, Math.min(65, Number(ageMin) || 18)),
      age_max: Math.max(18, Math.min(65, Number(ageMax) || 55)),
    };
    if (targeting.age_max < targeting.age_min) targeting.age_max = targeting.age_min;
    if (gender === 'Men') targeting.genders = [1];
    if (gender === 'Women') targeting.genders = [2];
    if (resolvedInterests.length > 0) {
      targeting.flexible_spec = [{ interests: resolvedInterests }];
    }
    if (Array.isArray(customAudienceIds) && customAudienceIds.length > 0) {
      targeting.custom_audiences = customAudienceIds.map((id) => ({ id }));
    }

    const budgetMinorUnits = Math.max(100, Math.round(Number(dailyBudgetInr) || 500)) * 100;
    const adSetRes = await axios.post(`${GRAPH_BASE}/${actId}/adsets`, {
      name: `${campaignName || 'DealClose'} - AdSet`,
      campaign_id: metaCampaignId,
      daily_budget: budgetMinorUnits,
      billing_event: 'IMPRESSIONS',
      optimization_goal: 'LINK_CLICKS',
      bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
      targeting,
      status: safeStatus,
      access_token: accessToken,
    });
    const metaAdSetId = adSetRes.data?.id;
    if (!metaAdSetId) throw new Error('Meta did not return an Ad Set ID.');

    // Step 3: Build Ad Creative
    const hashtagStr = Array.isArray(hashtags) && hashtags.length > 0
      ? `\n\n${hashtags.map((h) => (String(h).startsWith('#') ? h : `#${h}`)).join(' ')}`
      : '';
    const fullMessage = `${primaryText || ''}${hashtagStr}`.trim();
    const fallbackUrl = destinationUrl || `https://facebook.com/${pageId}`;
    const imageHash = mediaUrl ? await exports.uploadAdImageFromUrl(actId, accessToken, mediaUrl) : null;

    const linkData = {
      message: fullMessage,
      link: fallbackUrl,
      name: headline || campaignName || 'Special Offer',
      description: description || 'Tap below to connect with us directly.',
      call_to_action: {
        type: callToAction || 'LEARN_MORE',
        value: { link: fallbackUrl },
      },
    };
    if (imageHash) {
      linkData.image_hash = imageHash;
    } else if (mediaUrl) {
      linkData.picture = mediaUrl;
    }

    const objectStorySpec = {
      page_id: pageId,
      link_data: linkData,
    };
    if (instagramAccountId) {
      objectStorySpec.instagram_actor_id = instagramAccountId;
    }

    const creativeRes = await axios.post(`${GRAPH_BASE}/${actId}/adcreatives`, {
      name: `${campaignName || 'DealClose'} - Creative`,
      object_story_spec: objectStorySpec,
      access_token: accessToken,
    });
    const metaCreativeId = creativeRes.data?.id;
    if (!metaCreativeId) throw new Error('Meta did not return an Ad Creative ID.');

    // Step 4: Create Ad
    const adRes = await axios.post(`${GRAPH_BASE}/${actId}/ads`, {
      name: `${campaignName || 'DealClose'} - Ad`,
      adset_id: metaAdSetId,
      creative: { creative_id: metaCreativeId },
      status: safeStatus,
      access_token: accessToken,
    });
    const metaAdId = adRes.data?.id;

    return {
      success: true,
      metaCampaignId,
      metaAdSetId,
      metaCreativeId,
      metaAdId,
      metaStatus: safeStatus,
      resolvedLocations: geoLocations,
      resolvedInterests,
    };
  } catch (error) {
    throw new Error(extractMetaErrorMessage(error));
  }
};

// 12. Fetch Campaign Insights (Spend, Impressions, Clicks, Leads, CPL, CTR, CPC)
exports.getCampaignInsightsAndAnalytics = async (adAccountId, accessToken, datePreset = 'last_30d') => {
  const actId = normalizeAdAccountId(adAccountId);
  if (!actId || !accessToken) {
    throw new Error('Meta Ad Account ID and Access Token are required.');
  }
  try {
    const { data } = await axios.get(`${GRAPH_BASE}/${actId}/campaigns`, {
      params: {
        fields: `id,name,status,objective,daily_budget,created_time,insights.date_preset(${datePreset}){spend,impressions,reach,clicks,ctr,cpc,cpm,actions,cost_per_action_type}`,
        limit: 50,
        access_token: accessToken,
      },
      timeout: 15000,
    });

    const campaigns = (data?.data || []).map((camp) => {
      const ins = camp.insights?.data?.[0] || {};
      const spend = Number(ins.spend || 0);
      const impressions = Number(ins.impressions || 0);
      const reach = Number(ins.reach || 0);
      const clicks = Number(ins.clicks || 0);
      const ctr = Number(ins.ctr || 0);
      const cpc = Number(ins.cpc || 0);
      const cpm = Number(ins.cpm || 0);
      const leadsCount = extractLeadsFromActions(ins.actions);
      const cpl = leadsCount > 0 ? Number((spend / leadsCount).toFixed(2)) : 0;

      return {
        metaCampaignId: camp.id,
        name: camp.name,
        status: camp.status,
        objective: camp.objective,
        dailyBudget: camp.daily_budget ? Number(camp.daily_budget) / 100 : 0,
        createdTime: camp.created_time,
        spend,
        impressions,
        reach,
        clicks,
        ctr,
        cpc,
        cpm,
        leadsCount,
        cpl,
      };
    });

    return campaigns;
  } catch (error) {
    throw new Error(extractMetaErrorMessage(error));
  }
};

// 13. Fetch a single Meta Lead Ad submission by leadgen_id
exports.fetchLeadByLeadgenId = async (leadgenId, accessToken) => {
  try {
    const { data } = await axios.get(`${GRAPH_BASE}/${leadgenId}`, {
      params: {
        fields: 'id,created_time,field_data,ad_id,adset_id,campaign_id,form_id',
        access_token: accessToken,
      },
      timeout: 10000,
    });
    return data;
  } catch (error) {
    throw new Error(extractMetaErrorMessage(error));
  }
};

// 14. Fetch all recent Lead Ads from Page Leadgen Forms
exports.fetchPageLeadgenLeads = async (pageId, accessToken) => {
  try {
    const formsRes = await axios.get(`${GRAPH_BASE}/${pageId}/leadgen_forms`, {
      params: { fields: 'id,name,leads_count,status', limit: 25, access_token: accessToken },
      timeout: 10000,
    });
    const forms = formsRes.data?.data || [];
    const collectedLeads = [];

    for (const form of forms) {
      const leadsRes = await axios.get(`${GRAPH_BASE}/${form.id}/leads`, {
        params: {
          fields: 'id,created_time,field_data,ad_id,adset_id,campaign_id,campaign_name,ad_name',
          limit: 50,
          access_token: accessToken,
        },
        timeout: 10000,
      });
      for (const lead of leadsRes.data?.data || []) {
        collectedLeads.push({ ...lead, formId: form.id, formName: form.name });
      }
    }
    return collectedLeads;
  } catch (error) {
    throw new Error(extractMetaErrorMessage(error));
  }
};

// 15. Create Lookalike Audience from an existing Custom Audience
exports.createLookalikeAudience = async (adAccountId, accessToken, sourceAudienceId, name, country = 'IN', ratio = 0.01) => {
  const actId = normalizeAdAccountId(adAccountId);
  try {
    const { data } = await axios.post(`${GRAPH_BASE}/${actId}/customaudiences`, {
      name: name || `Lookalike (${Math.round(ratio * 100)}%)`,
      subtype: 'LOOKALIKE',
      origin_audience_id: sourceAudienceId,
      lookalike_spec: JSON.stringify({
        type: 'similarity',
        country: String(country || 'IN').toUpperCase(),
        ratio: Number(ratio) || 0.01,
      }),
      access_token: accessToken,
    });
    return { success: true, audienceId: data.id };
  } catch (error) {
    throw new Error(extractMetaErrorMessage(error));
  }
};

exports.normalizeAdAccountId = normalizeAdAccountId;