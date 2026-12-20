const axios = require('axios');
const { google } = require('googleapis');
const User = require('../models/userModel');
const aiService = require('./aiService');

const GBP_SCOPES = [
  'https://www.googleapis.com/auth/business.manage',
  'https://www.googleapis.com/auth/userinfo.email'
];

const buildRedirectUri = (req, explicitUri = '') => {
  if (explicitUri) return explicitUri;
  const origin = req?.headers?.origin || req?.headers?.referer;
  if (origin) {
    try {
      return `${new URL(origin).origin}/google-business`;
    } catch (_) {}
  }
  const frontendUrl = (process.env.FRONTEND_URL || 'https://www.dealcloseai.in').replace(/\/+$/, '');
  return `${frontendUrl}/google-business`;
};

const createOAuthClient = (redirectUri) => {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    throw new Error('GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET is missing in server configuration.');
  }
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    redirectUri
  );
};

const buildV1LocationPath = (locationName = '') => {
  const clean = String(locationName || '').trim();
  if (!clean) return '';
  if (clean.includes('/locations/')) {
    return `locations/${clean.split('/locations/').pop()}`;
  }
  return clean.startsWith('locations/') ? clean : `locations/${clean}`;
};

const buildV4LocationPath = (accountName = '', locationName = '') => {
  const loc = String(locationName || '').trim();
  const acc = String(accountName || '').trim();
  if (!loc) return '';
  if (loc.startsWith('accounts/') && loc.includes('/locations/')) return loc;
  const locPart = loc.startsWith('locations/') ? loc : `locations/${loc}`;
  if (!acc) return '';
  const accPart = acc.startsWith('accounts/') ? acc : `accounts/${acc}`;
  return `${accPart}/${locPart}`;
};

const extractCityFromAddress = (address = '', fallbackCity = '') => {
  const cleanFallback = fallbackCity && !/^local\s*city$/i.test(String(fallbackCity).trim())
    ? String(fallbackCity).trim()
    : '';
  const parts = String(address || '')
    .split(',')
    .map((s) => s.replace(/\b\d{6}\b/g, '').trim())
    .filter((s) => s && !/^india$/i.test(s));
  if (parts.length >= 3) return parts[parts.length - 2];
  if (parts.length === 2) return parts[0];
  return parts[0] || cleanFallback || '';
};

const extractCityAndStateFromAddress = (address = '', fallbackCity = '') => {
  const cleanFallback = fallbackCity && !/^local\s*city$/i.test(String(fallbackCity).trim())
    ? String(fallbackCity).trim()
    : '';
  const parts = String(address || '')
    .split(',')
    .map((s) => s.replace(/\b\d{6}\b/g, '').trim())
    .filter((s) => s && !/^india$/i.test(s));
  if (parts.length >= 2) return `${parts[parts.length - 2]}, ${parts[parts.length - 1]}`;
  return parts[0] || cleanFallback || '';
};

exports.extractCityFromAddress = extractCityFromAddress;
exports.extractCityAndStateFromAddress = extractCityAndStateFromAddress;

const classifyGbpApiError = (error) => {
  const status = error?.response?.status || error?.status || 500;
  const msg = error?.response?.data?.error?.message || error?.message || 'Google Business Profile API error';
  const reason = error?.response?.data?.error?.details?.[0]?.reason || error?.response?.data?.error?.status || '';
  const isAuthExpired =
    status === 401 ||
    /UNAUTHENTICATED|Invalid Credentials|invalid_grant|Request had invalid authentication credentials/i.test(`${msg} ${reason}`);
  const isQuotaOrApprovalIssue =
    !isAuthExpired && (
      status === 403 ||
      status === 429 ||
      /PERMISSION_DENIED|RESOURCE_EXHAUSTED|quota|has not been used in project|is disabled/i.test(`${msg} ${reason}`)
    );

  return {
    status: isAuthExpired ? 400 : status,
    rawStatus: status,
    needsGbpReconnect: isAuthExpired,
    message: isAuthExpired
      ? 'Google Business Account ka OAuth token expire ho gaya — upar "Disconnect" dabakar ek baar dobara Google Connect karein.'
      : msg,
    needsGbpApproval: isQuotaOrApprovalIssue,
    helpText: isAuthExpired
      ? 'Google OAuth token 1 ghante baad expire ho jaata hai agar refresh token na mile. Ek baar Disconnect karke Connect Google Business Account karein.'
      : isQuotaOrApprovalIssue
        ? 'Google Cloud par OAuth setup active hai, lekin live Reviews & LocalPosts APIs ke liye Google Business Profile API access (My Business Account Management + Business Information + My Business v4 quota > 0) approve hona zaroori hai.'
        : ''
  };
};

exports.getAuthUrl = ({ req, redirectUri, workspaceId = 'main' }) => {
  const resolvedRedirect = buildRedirectUri(req, redirectUri);
  const oauth2Client = createOAuthClient(resolvedRedirect);
  const statePayload = Buffer.from(JSON.stringify({ workspaceId: workspaceId || 'main', redirectUri: resolvedRedirect })).toString('base64url');
  return oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: GBP_SCOPES,
    state: statePayload
  });
};

exports.decodeState = (rawState = '') => {
  if (!rawState) return {};
  try {
    return JSON.parse(Buffer.from(String(rawState), 'base64url').toString('utf8'));
  } catch (_) {
    return {};
  }
};

exports.exchangeCodeForTokens = async ({ code, redirectUri, req }) => {
  const resolvedRedirect = buildRedirectUri(req, redirectUri);
  const oauth2Client = createOAuthClient(resolvedRedirect);
  const { tokens } = await oauth2Client.getToken(code);
  oauth2Client.setCredentials(tokens);

  let connectedEmail = '';
  try {
    const oauth2 = google.oauth2({ version: 'v2', auth: oauth2Client });
    const info = await oauth2.userinfo.get();
    connectedEmail = info?.data?.email || '';
  } catch (_) {}

  return { tokens, connectedEmail };
};

exports.getValidAccessToken = async (userId, workspaceId = 'main') => {
  const user = await User.findById(userId);
  if (!user) throw new Error('User not found.');

  const isMain = !workspaceId || workspaceId === 'main' || workspaceId === 'ws_main';
  const ws = !isMain
    ? (user.workspaces || []).find((w) => String(w._id) === String(workspaceId))
    : null;
  const cfg = isMain ? user.gbpConfig : ws?.gbpConfig;

  if (!cfg?.accessToken && !cfg?.refreshToken) {
    return { user, ws, cfg: null, accessToken: null };
  }

  let accessToken = cfg.accessToken;
  if (cfg.refreshToken && (!accessToken || (cfg.expiryDate && Date.now() >= cfg.expiryDate - 60000))) {
    try {
      const oauth2Client = createOAuthClient(buildRedirectUri(null, ''));
      oauth2Client.setCredentials({
        access_token: cfg.accessToken,
        refresh_token: cfg.refreshToken
      });
      const res = await oauth2Client.getAccessToken();
      if (res?.token && res.token !== accessToken) {
        accessToken = res.token;
        const setField = isMain ? { 'gbpConfig.accessToken': accessToken } : { 'workspaces.$.gbpConfig.accessToken': accessToken };
        const filter = isMain ? { _id: userId } : { _id: userId, 'workspaces._id': workspaceId };
        await User.updateOne(filter, { $set: setField });
      }
    } catch (err) {
      console.warn('[GBP] Token refresh failed:', err.message);
    }
  }

  return { user, ws, cfg, accessToken };
};

exports.listAccountsAndLocations = async (accessToken) => {
  const headers = { Authorization: `Bearer ${accessToken}` };
  const accountsRes = await axios.get('https://mybusinessaccountmanagement.googleapis.com/v1/accounts', {
    headers,
    timeout: 10000
  });
  const accounts = accountsRes.data?.accounts || [];
  const locations = [];

  for (const acc of accounts.slice(0, 5)) {
    try {
      const locRes = await axios.get(
        `https://mybusinessbusinessinformation.googleapis.com/v1/${acc.name}/locations`,
        {
          headers,
          params: {
            readMask: 'name,title,storefrontAddress,phoneNumbers,websiteUri,regularHours,profile,categories',
            pageSize: 20
          },
          timeout: 10000
        }
      );
      const accLocs = locRes.data?.locations || [];
      for (const loc of accLocs) {
        locations.push({
          accountName: acc.name,
          accountDisplayName: acc.accountName || acc.name,
          locationName: loc.name,
          title: loc.title || '',
          description: loc.profile?.description || '',
          websiteUri: loc.websiteUri || '',
          phone: loc.phoneNumbers?.primaryPhone || '',
          addressLines: loc.storefrontAddress?.addressLines || [],
          locality: loc.storefrontAddress?.locality || '',
          categories: [
            loc.categories?.primaryCategory?.displayName,
            ...(loc.categories?.additionalCategories || []).map((c) => c.displayName)
          ].filter(Boolean),
          regularHours: loc.regularHours || null
        });
      }
    } catch (locErr) {
      console.warn(`[GBP] Failed locations fetch for ${acc.name}:`, locErr.response?.data?.error?.message || locErr.message);
    }
  }

  return { accounts, locations };
};

exports.getLiveLocation = async (accessToken, locationName) => {
  const v1Loc = buildV1LocationPath(locationName);
  if (!v1Loc) return null;
  const res = await axios.get(`https://mybusinessbusinessinformation.googleapis.com/v1/${v1Loc}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    params: {
      readMask: 'name,title,storefrontAddress,phoneNumbers,websiteUri,regularHours,profile,categories'
    },
    timeout: 10000
  });
  return res.data;
};

exports.patchLiveLocation = async (accessToken, locationName, { description, websiteUri, primaryPhone }) => {
  const v1Loc = buildV1LocationPath(locationName);
  if (!v1Loc) throw new Error('GBP location is not selected.');

  const payload = {};
  const masks = [];
  if (typeof description === 'string' && description.trim()) {
    payload.profile = { description: description.trim().slice(0, 750) };
    masks.push('profile.description');
  }
  if (typeof websiteUri === 'string' && websiteUri.trim()) {
    payload.websiteUri = websiteUri.trim();
    masks.push('websiteUri');
  }
  if (typeof primaryPhone === 'string' && primaryPhone.trim()) {
    payload.phoneNumbers = { primaryPhone: primaryPhone.trim() };
    masks.push('phoneNumbers.primaryPhone');
  }

  if (masks.length === 0) {
    throw new Error('No updatable fields provided for Google Business Profile.');
  }

  const res = await axios.patch(
    `https://mybusinessbusinessinformation.googleapis.com/v1/${v1Loc}`,
    payload,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      params: { updateMask: masks.join(',') },
      timeout: 12000
    }
  );
  return res.data;
};

exports.listReviews = async (accessToken, accountName, locationName) => {
  const v4Path = buildV4LocationPath(accountName, locationName);
  if (!v4Path) throw new Error('GBP account & location are required to fetch reviews.');
  const res = await axios.get(`https://mybusiness.googleapis.com/v4/${v4Path}/reviews`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    params: { pageSize: 50 },
    timeout: 10000
  });
  return {
    reviews: res.data?.reviews || [],
    averageRating: res.data?.averageRating || 0,
    totalReviewCount: res.data?.totalReviewCount || 0
  };
};

exports.replyToReview = async (accessToken, accountName, locationName, reviewId, comment) => {
  const v4Path = buildV4LocationPath(accountName, locationName);
  if (!v4Path) throw new Error('GBP account & location are required to post a review reply.');
  const cleanReviewId = String(reviewId || '').split('/').pop();
  const res = await axios.put(
    `https://mybusiness.googleapis.com/v4/${v4Path}/reviews/${encodeURIComponent(cleanReviewId)}/reply`,
    { comment: String(comment || '').trim() },
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: 10000
    }
  );
  return res.data;
};

exports.listLocalPosts = async (accessToken, accountName, locationName) => {
  const v4Path = buildV4LocationPath(accountName, locationName);
  if (!v4Path) throw new Error('GBP account & location are required to load posts.');
  const res = await axios.get(`https://mybusiness.googleapis.com/v4/${v4Path}/localPosts`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    params: { pageSize: 20 },
    timeout: 10000
  });
  return res.data?.localPosts || [];
};

const PROHIBITED_GBP_PATTERNS = [
  { regex: /\b(casino|satta|matka|betting|gambl(?:e|ing)|rummy\s*cash|teen\s*patti\s*real)\b/i, reason: 'Gambling / betting terms Google Business Profile par restricted hain (account suspend ho sakta hai).' },
  { regex: /\b(escort|adult\s*service|xxx|porn|nude|sex\s*chat)\b/i, reason: 'Adult / NSFW content Google Business Profile par strictly banned hai.' },
  { regex: /\b(first\s*copy|1st\s*copy|replica\s*watch|fake\s*brand|counterfeit)\b/i, reason: 'Counterfeit / first-copy product claims Google profile suspend kar sakte hain.' },
  { regex: /\b(free\s*cash|get\s*rich\s*quick|guaranteed\s*profit|100%\s*sure\s*shot|double\s*your\s*money|lottery\s*winner)\b/i, reason: 'Deceptive / financial scam phrases Google policy ke khilaaf hain.' },
  { regex: /\b(cure\s*cancer|miracle\s*cure|guaranteed\s*weight\s*loss|steroid)\b/i, reason: 'Unsubstantiated medical / miracle health claims Google par reject hote hain.' }
];

const sanitizeAndValidateGbpPost = (rawSummary = '') => {
  const original = String(rawSummary || '').trim();
  const warnings = [];
  const reasons = [];

  if (!original) {
    return {
      allowed: false,
      cleanedSummary: '',
      warnings: [],
      reasons: ['Post text khaali hai — kripya valid offer ya update likhein.']
    };
  }

  for (const rule of PROHIBITED_GBP_PATTERNS) {
    if (rule.regex.test(original)) {
      reasons.push(rule.reason);
    }
  }

  const nearMeCount = (original.match(/\bnear\s+me\b/gi) || []).length;
  if (nearMeCount > 1) {
    reasons.push('"near me" keyword stuffing detected — Google spam filter isse suspend/reject kar sakta hai.');
  }

  let cleaned = original;

  if (/https?:\/\/\S+|www\.\S+|wa\.me\/\S+/i.test(cleaned)) {
    cleaned = cleaned.replace(/https?:\/\/\S+|www\.\S+|wa\.me\/\S+/gi, '');
    warnings.push('Raw website/WhatsApp links post text se hata kar CTA button ke liye rakhe gaye (Google Post Policy).');
  }

  const phoneRegex = /(?:\+?\d[\d\s-]{8,14}\d)/g;
  if (phoneRegex.test(cleaned)) {
    cleaned = cleaned
      .replace(/(?:📞|☎️|📱)?\s*(?:call|whatsapp|contact|mob|phone)?\s*[:/-]?\s*(?:\+?\d[\d\s-]{8,14}\d)/gi, 'Tap Call / Order button below')
      .replace(phoneRegex, '');
    warnings.push('Phone numbers post text se hataye gaye (Google GBP Posts me phone number CTA button ke zariye jaata hai).');
  }

  if (/#[\p{L}\p{N}_]+/u.test(cleaned)) {
    cleaned = cleaned.replace(/#([\p{L}\p{N}_]+)/gu, '').trim();
    warnings.push('Instagram #hashtags hataye gaye taaki Google Business Profile spam na maane.');
  }

  if (/@[\w.]+/.test(cleaned)) {
    cleaned = cleaned.replace(/@[\w.]+/g, '').trim();
    warnings.push('Instagram @mentions post text se hataye gaye.');
  }

  const igSpamRegex = /\b(link\s+in\s+(?:the\s+)?bio|tag\s+\d+\s+friends|follow\s+(?:us\s+)?for\s+more|comment\s+["'\w]+\s+to\s+get\s+dm|dm\s+for\s+price)\b/gi;
  if (igSpamRegex.test(cleaned)) {
    cleaned = cleaned.replace(igSpamRegex, 'Visit our store or tap the button below');
    warnings.push('Instagram-only CTA ("link in bio" / "DM" / "tag friends") ko Google-friendly CTA me badla gaya.');
  }

  // Collapse multi-spaces/blank lines and trim cleanly under 1450 chars
  cleaned = cleaned
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^[,.\-:\s]+|[,.\-:\s]+$/g, '')
    .trim()
    .slice(0, 1450);

  // Convert excessive ALL-CAPS shouting lines to normal readable text
  const alphaChars = (cleaned.match(/[A-Za-z]/g) || []).length;
  const upperChars = (cleaned.match(/[A-Z]/g) || []).length;
  if (alphaChars >= 25 && upperChars / alphaChars > 0.8) {
    cleaned = cleaned.toLowerCase().replace(/(^\s*\w|[.!?]\s+\w)/g, (m) => m.toUpperCase());
    warnings.push('Excessive ALL CAPS text ko readable case me badla gaya (anti-spam check).');
  }

  if (cleaned.length < 20) {
    reasons.push('Hashtags/links hatane ke baad post text bahut chhota (20 chars se kam) reh gaya — kam se kam 1-2 meaningful lines likhein.');
  }

  return {
    allowed: reasons.length === 0,
    cleanedSummary: cleaned,
    warnings: Array.from(new Set(warnings)),
    reasons
  };
};

exports.sanitizeAndValidateGbpPost = sanitizeAndValidateGbpPost;

exports.createLocalPost = async (accessToken, accountName, locationName, { summary, topicType = 'STANDARD', mediaUrl = '', ctaType = 'LEARN_MORE', ctaUrl = '' }) => {
  const v4Path = buildV4LocationPath(accountName, locationName);
  if (!v4Path) throw new Error('GBP account & location are required to publish a post.');

  const safety = sanitizeAndValidateGbpPost(summary);
  if (!safety.allowed) {
    const err = new Error(`GBP Anti-Ban Guard blocked this post: ${safety.reasons.join(' ')}`);
    err.status = 400;
    err.blockedBySafetyGuard = true;
    err.safetyReasons = safety.reasons;
    throw err;
  }

  const body = {
    languageCode: 'en-IN',
    summary: safety.cleanedSummary.slice(0, 1500),
    topicType
  };

  if (mediaUrl && /^https?:\/\//i.test(mediaUrl)) {
    body.media = [{
      mediaFormat: /\.(mp4|mov|webm)/i.test(mediaUrl) ? 'VIDEO' : 'PHOTO',
      sourceUrl: mediaUrl.trim()
    }];
  }

  if (ctaUrl && /^https?:\/\//i.test(ctaUrl)) {
    body.callToAction = {
      actionType: ctaType || 'LEARN_MORE',
      url: ctaUrl.trim()
    };
  }

  const res = await axios.post(
    `https://mybusiness.googleapis.com/v4/${v4Path}/localPosts`,
    body,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: 15000
    }
  );
  return res.data;
};

exports.buildBusinessContext = (user, workspaceId = 'main') => {
  const isMain = !workspaceId || workspaceId === 'main' || workspaceId === 'ws_main';
  const ws = !isMain
    ? (user.workspaces || []).find((w) => String(w._id) === String(workspaceId))
    : null;
  const card = ws?.digitalCardConfig || user.digitalCardConfig || {};
  const businessName = ws?.name || user.businessName || user.fullName || 'Our Business';
  const description = ws?.businessDescription || user.businessDescription || '';
  const category = ws?.category || user.category || user.brandKit?.category || ws?.description || '';
  const address = ws?.address || card.address || user.brandKit?.address || [user.area, user.city].filter(Boolean).join(', ');
  const phone = ws?.whatsappConfig?.displayPhoneNumber || ws?.ownerPhone || ws?.phone || user.whatsappConfig?.displayPhoneNumber || user.ownerPhone || user.phone || '';
  const website = ws?.website || ws?.externalApiUrl || card.website || user.externalApiUrl || `https://dealcloseai.in/card/${user._id}${!isMain && ws ? `?ws=${ws._id}` : ''}`;
  const openingHours = ws?.openingHours || card.openingHours || '';
  const googlePlaceId = ws?.googlePlaceId || card.googlePlaceId || '';
  const googleReview = ws?.googleBusinessLink || card.googleReview || card.googleBusiness || '';
  const mapsUrl = ws?.mapsUrl || card.mapsUrl || '';
  const aiName = ws?.aiName || user.aiName || businessName;
  const aiRules = ws?.aiRules || user.aiRules || '';
  const products = Array.isArray(card.products) && card.products.length > 0
    ? card.products
    : (Array.isArray(user.brandKit?.products) ? user.brandKit.products : []);
  const logo = card.logo || card.avatarUrl || ws?.logoUrl || ws?.logo || user.brandKit?.logoUrl || user.brandKit?.logo || user.logoUrl || '';
  const coverPhoto = card.banner || card.coverPhoto || card.coverUrl || '';
  const gbpPhotos = Array.isArray(card.gbpPhotos) ? card.gbpPhotos : [];
  const savedGbpPosts = Array.isArray(card.savedGbpPosts) ? card.savedGbpPosts : [];
  const googleRating = Number(card.googleRating || 0);
  const googleReviewCount = Number(card.googleReviewCount || card.userRatingCount || 0);
  const secondaryCategories = Array.isArray(card.secondaryCategories) && card.secondaryCategories.length > 0
    ? card.secondaryCategories
    : (Array.isArray(ws?.secondaryCategories) && ws.secondaryCategories.length > 0
        ? ws.secondaryCategories
        : (Array.isArray(user.brandKit?.secondaryCategories) ? user.brandKit.secondaryCategories : []));
  const seoKeywords = Array.isArray(card.seoKeywords) ? card.seoKeywords : [];
  const suggestedServices = Array.isArray(card.suggestedServices) ? card.suggestedServices : [];
  const gbpFaqs = Array.isArray(card.gbpFaqs) ? card.gbpFaqs : [];
  const citations = Array.isArray(card.citations) ? card.citations : [];
  const cleanPhoneDigits = String(phone || '').replace(/\D/g, '');
  const whatsappLink = cleanPhoneDigits.length >= 10
    ? `https://wa.me/${cleanPhoneDigits.length === 10 ? `91${cleanPhoneDigits}` : cleanPhoneDigits}`
    : '';

  return {
    isMain,
    ws,
    businessName,
    description,
    category,
    address,
    phone,
    website,
    openingHours,
    googlePlaceId,
    googleReview,
    mapsUrl,
    aiName,
    aiRules,
    products,
    logo,
    coverPhoto,
    gbpPhotos,
    savedGbpPosts,
    googleRating,
    googleReviewCount,
    secondaryCategories,
    seoKeywords,
    suggestedServices,
    gbpFaqs,
    citations,
    whatsappLink
  };
};

exports.fetchLiveSearchKeywords = async ({
  accessToken = null,
  locationName = '',
  businessName = '',
  category = '',
  city = '',
  products = []
}) => {
  const realGbpSearchKeywords = [];
  const googleTrendingKeywords = [];

  // 1. Live Google Business Profile Performance API (Actual queries customers searched to find this profile)
  if (accessToken && locationName) {
    try {
      const v1Loc = buildV1LocationPath(locationName);
      const now = new Date();
      const endYear = now.getUTCFullYear();
      const endMonth = now.getUTCMonth() + 1;
      const startDate = new Date(Date.UTC(endYear, now.getUTCMonth() - 3, 1));
      const perfRes = await axios.get(
        `https://businessprofileperformance.googleapis.com/v1/${v1Loc}/searchkeywords/impressions/monthly`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          params: {
            'monthlyRange.start_month.year': startDate.getUTCFullYear(),
            'monthlyRange.start_month.month': startDate.getUTCMonth() + 1,
            'monthlyRange.end_month.year': endYear,
            'monthlyRange.end_month.month': endMonth,
            pageSize: 20
          },
          timeout: 4000
        }
      );
      const rows = Array.isArray(perfRes.data?.searchKeywordsCounts) ? perfRes.data.searchKeywordsCounts : [];
      rows.forEach((row) => {
        const kw = String(row?.searchKeyword || '').trim();
        if (!kw) return;
        const val = Number(row?.insightsValue?.value || row?.insightsValue?.threshold || 0);
        realGbpSearchKeywords.push({ keyword: kw, impressions: val });
      });
    } catch (_) {
      // GBP Performance API quota/approval pending or offline — fall through cleanly
    }
  }

  // 2. Live Google Search Autocomplete (Real Indian customer search queries around business/city/category)
  const addressParts = String(city || '').split(',').map((s) => s.trim()).filter((s) => s && !/^india$/i.test(s));
  const cleanCity = addressParts.length >= 2 ? addressParts[addressParts.length - 2] : (addressParts[0] || '');
  const cleanCat = String(category || '').split(/[,&/]+/)[0].trim() || 'hardware store';
  const topProd = products
    .map((p) => (typeof p === 'string' ? p : p?.name))
    .filter(Boolean)[0] || '';
  const queries = Array.from(new Set([
    cleanCity ? `${cleanCat} ${cleanCity}`.trim() : '',
    cleanCat ? `${cleanCat} near me`.trim() : '',
    topProd ? `${topProd} dealer near me`.trim() : '',
    cleanCity && businessName ? `${businessName} ${cleanCity}`.trim() : (businessName ? String(businessName).trim() : '')
  ].filter((q) => q.length >= 4))).slice(0, 4);

  await Promise.allSettled(
    queries.map(async (q) => {
      try {
        const res = await axios.get('https://suggestqueries.google.com/complete/search', {
          params: { client: 'firefox', gl: 'in', hl: 'en', q },
          headers: { 'User-Agent': 'Mozilla/5.0' },
          timeout: 3000
        });
        const list = Array.isArray(res.data?.[1]) ? res.data[1] : [];
        list.slice(0, 4).forEach((term) => {
          const clean = String(term || '').trim();
          if (clean && !googleTrendingKeywords.includes(clean)) {
            googleTrendingKeywords.push(clean);
          }
        });
      } catch (_) {}
    })
  );

  return {
    realGbpSearchKeywords: realGbpSearchKeywords.slice(0, 12),
    googleTrendingKeywords: googleTrendingKeywords.slice(0, 12)
  };
};

exports.auditProfileAndGenerateFill = async ({
  userId,
  ctx,
  liveLocation = null,
  placesMatch = null,
  mediaSummary = null,
  localPostsCount = 0,
  socialPostsCount = 0,
  reviewsSummary = null,
  keywordInsights = { realGbpSearchKeywords: [], googleTrendingKeywords: [] },
  skipAiRewrite = false
}) => {
  const effectiveName = liveLocation?.title || placesMatch?.name || ctx.businessName || '';
  const effectiveDesc = liveLocation?.profile?.description || ctx.description || '';
  const effectivePhone = liveLocation?.phoneNumbers?.primaryPhone || placesMatch?.phoneNumber || ctx.phone || '';
  const effectiveWebsite = liveLocation?.websiteUri || placesMatch?.website || ctx.website || '';
  const effectiveAddress = (liveLocation?.storefrontAddress?.addressLines || []).join(', ') || placesMatch?.address || ctx.address || '';
  const hasHours = Boolean((liveLocation?.regularHours?.periods || []).length > 0 || ctx.openingHours);
  const effectivePlaceId = ctx.googlePlaceId || placesMatch?.placeId || '';
  const hasPlaceId = Boolean(effectivePlaceId);
  const effectiveMapsUrl = ctx.mapsUrl || placesMatch?.googleMapsUri || (effectivePlaceId ? `https://maps.google.com/?q=place_id:${effectivePlaceId}` : '');
  const effectiveReviewLink = ctx.googleReview || (effectivePlaceId ? `https://search.google.com/local/writereview?placeid=${effectivePlaceId}` : '');
  const effectivePrimaryCategory = liveLocation?.categories?.primaryCategory?.displayName || ctx.category || '';
  const effectiveSecondaryCategories = (liveLocation?.categories?.additionalCategories || []).map((c) => c.displayName).filter(Boolean);
  const mergedSecondaryCats = effectiveSecondaryCategories.length > 0 ? effectiveSecondaryCategories : (ctx.secondaryCategories || []);
  const localityToken = String(effectiveAddress || '').split(',')[0]?.trim().toLowerCase() || '';
  const hasLocalKeywordInDesc = Boolean(
    effectiveDesc.trim() && (
      (localityToken && effectiveDesc.toLowerCase().includes(localityToken)) ||
      effectiveAddress.split(/[,\s]+/).some((w) => w.length >= 4 && effectiveDesc.toLowerCase().includes(w.toLowerCase()))
    )
  );
  const productsList = Array.isArray(ctx.products) ? ctx.products : [];
  const savedServicesCount = Array.isArray(ctx.suggestedServices) ? ctx.suggestedServices.length : 0;
  const catalogTotalCount = productsList.length + savedServicesCount;
  const liveGooglePostsCount = Number(localPostsCount || 0);
  const queuedPostsCount = Array.isArray(ctx.savedGbpPosts) ? ctx.savedGbpPosts.length : 0;
  const totalPosts = liveGooglePostsCount;
  const liveGooglePhotosCount = Math.max(Number(mediaSummary?.totalPhotos || 0), Number(placesMatch?.photoCount || 0));
  const totalReviews = Number(reviewsSummary?.totalReviewCount || placesMatch?.userRatingCount || ctx.googleReviewCount || 0);
  const avgRating = Number(reviewsSummary?.averageRating || placesMatch?.rating || ctx.googleRating || 0);
  const repliedReviewsCount = Array.isArray(reviewsSummary?.reviews)
    ? reviewsSummary.reviews.filter((r) => Boolean(r.reviewReply?.comment)).length
    : 0;
  const hasReviews = Array.isArray(reviewsSummary?.reviews) && reviewsSummary.reviews.length > 0;

  // Grexa-Style 22-Point Core GBP Checklist (Distilled actionable points across 108 Local SEO factors)
  const checks = [
    { key: 'business_name', pillar: 'NAP & Basics', aiAutoFill: false, label: '1. Exact Store / Business Name (NAP)', ok: Boolean(effectiveName.trim()), value: effectiveName || 'Missing' },
    { key: 'primary_category', pillar: 'Categories', aiAutoFill: true, label: '2. Primary Google Business Category', ok: Boolean(effectivePrimaryCategory.trim()), value: effectivePrimaryCategory || 'Missing' },
    { key: 'secondary_categories', pillar: 'Categories', aiAutoFill: true, label: '3. Secondary Niche Categories', ok: mergedSecondaryCats.length > 0, value: mergedSecondaryCats.length > 0 ? mergedSecondaryCats.join(', ') : 'Missing (AI can suggest 3-5)' },
    { key: 'description', pillar: 'Content & SEO', aiAutoFill: true, label: '4. SEO Business Description (150-750 chars)', ok: effectiveDesc.trim().length >= 120, value: effectiveDesc ? `${effectiveDesc.trim().length} chars: ${effectiveDesc.slice(0, 60)}...` : 'Missing / Short' },
    { key: 'local_keywords', pillar: 'Content & SEO', aiAutoFill: true, label: '5. City & Area Keywords in Description', ok: hasLocalKeywordInDesc, value: hasLocalKeywordInDesc ? 'Locality keyword present' : 'Locality keyword missing' },
    { key: 'address', pillar: 'NAP & Basics', aiAutoFill: false, label: '6. Complete Shop / Street Address', ok: Boolean(effectiveAddress.trim()), value: effectiveAddress || 'Missing' },
    { key: 'phone', pillar: 'NAP & Basics', aiAutoFill: true, label: '7. Primary Contact Number', ok: Boolean(effectivePhone.trim()), value: effectivePhone || 'Missing' },
    { key: 'hours', pillar: 'NAP & Basics', aiAutoFill: true, label: '8. Regular Business Opening Hours', ok: hasHours, value: ctx.openingHours || ((liveLocation?.regularHours?.periods || []).length ? 'Synced from GBP' : 'Missing') },
    { key: 'website', pillar: 'Digital Links', aiAutoFill: true, label: '9. Website / Digital Card Link', ok: Boolean(effectiveWebsite.trim()), value: effectiveWebsite || 'Missing' },
    { key: 'whatsapp_cta', pillar: 'Digital Links', aiAutoFill: true, label: '10. WhatsApp Instant Inquiry CTA', ok: Boolean(ctx.whatsappLink), value: ctx.whatsappLink || 'Add Business Phone' },
    { key: 'placeId', pillar: 'Google Linking', aiAutoFill: 'partial', label: '11. Google Place ID Linked', ok: hasPlaceId, value: effectivePlaceId || 'Not Linked' },
    { key: 'maps_url', pillar: 'Google Linking', aiAutoFill: 'partial', label: '12. Google Maps Direction Pin', ok: Boolean(effectiveMapsUrl), value: effectiveMapsUrl ? 'Maps Pin Active' : 'Missing' },
    { key: 'review_link', pillar: 'Reviews & Trust', aiAutoFill: true, label: '13. Direct Google Review Booster Link', ok: Boolean(effectiveReviewLink), value: effectiveReviewLink ? 'Booster Link Ready' : 'Needs Place ID / Link' },
    {
      key: 'logo_photo',
      pillar: 'Photos & Media',
      aiAutoFill: false,
      label: '14. Business Logo Uploaded',
      ok: liveGooglePhotosCount > 0,
      savedInDealClose: Boolean(ctx.logo),
      value: liveGooglePhotosCount > 0
        ? 'Live on Google ✅'
        : ctx.logo
          ? '⏳ DealClose me saved hai — Live Google par upload quota approval ke baad jayega'
          : 'Upload Real Logo'
    },
    {
      key: 'cover_photo',
      pillar: 'Photos & Media',
      aiAutoFill: false,
      label: '15. Shop Front / Cover Photo',
      ok: liveGooglePhotosCount > 0,
      savedInDealClose: Boolean(ctx.coverPhoto),
      value: liveGooglePhotosCount > 0
        ? 'Live on Google ✅'
        : ctx.coverPhoto
          ? '⏳ DealClose me saved hai — Live Google Maps par push pending hai'
          : 'Upload Real Shop Exterior Photo'
    },
    { key: 'product_catalog', pillar: 'Catalog & Services', aiAutoFill: true, label: '16. Products / Services Catalog (>=3 items)', ok: catalogTotalCount >= 3, value: catalogTotalCount > 0 ? `${catalogTotalCount} item(s)/service(s) listed` : '0 items (AI can draft catalog)' },
    { key: 'service_highlights', pillar: 'Catalog & Services', aiAutoFill: true, label: '17. Services & Wholesale/Retail USP', ok: Boolean(ctx.aiRules || effectiveDesc.length >= 150 || (ctx.seoKeywords || []).length > 0), value: (ctx.aiRules || effectiveDesc.length >= 150 || (ctx.seoKeywords || []).length > 0) ? 'Configured' : 'Needs Services Summary' },
    {
      key: 'weekly_posts',
      pillar: 'Posts & Activity',
      aiAutoFill: true,
      label: '18. Active Google Business Updates/Posts',
      ok: liveGooglePostsCount > 0,
      savedInDealClose: queuedPostsCount > 0 || Number(socialPostsCount || 0) > 0,
      value: liveGooglePostsCount > 0
        ? `${liveGooglePostsCount} live post(s) on Google ✅`
        : queuedPostsCount > 0
          ? `⏳ ${queuedPostsCount} post DealClose Queue me saved (Live Google publish pending)`
          : '0 live Google posts (Posts tab me AI Draft banayein)'
    },
    { key: 'post_cta', pillar: 'Posts & Activity', aiAutoFill: true, label: '19. Post Call-to-Action Button Ready', ok: Boolean(effectiveWebsite || effectivePhone), value: effectiveWebsite ? 'Learn More / Order CTA Ready' : 'Needs Link' },
    { key: 'review_strength', pillar: 'Reviews & Trust', aiAutoFill: 'partial', label: '20. Customer Review Count & Rating', ok: totalReviews >= 10 && avgRating >= 4.0, value: totalReviews > 0 ? `${avgRating || '-'}★ (${totalReviews} reviews)` : 'No synced reviews yet' },
    { key: 'review_replies', pillar: 'Reviews & Trust', aiAutoFill: true, label: '21. Owner Replies to Reviews', ok: hasReviews ? repliedReviewsCount === reviewsSummary.reviews.length : false, value: hasReviews ? `${repliedReviewsCount}/${reviewsSummary.reviews.length} replied` : 'Pending Live GBP Sync / Auto-Reply Ready' },
    { key: 'qa_seeded', pillar: 'Engagement & Q&A', aiAutoFill: true, label: '22. Profile Q&A / Customer FAQs Ready', ok: Boolean((ctx.gbpFaqs || []).length > 0 || (ctx.aiRules && ctx.openingHours && catalogTotalCount > 0)), value: (ctx.gbpFaqs || []).length > 0 ? `${ctx.gbpFaqs.length} FAQ Q&A saved` : 'AI can generate FAQ Q&A seed' }
  ];

  const completed = checks.filter((c) => c.ok).length;
  const dealCloseReadyCompleted = checks.filter((c) => c.ok || c.savedInDealClose).length;
  const score = Math.round((completed / checks.length) * 100);
  const dealCloseReadyScore = Math.round((dealCloseReadyCompleted / checks.length) * 100);
  const missingItems = checks.filter((c) => !c.ok).map((c) => c.label);
  const aiAutoCompletableMissing = checks.filter((c) => !c.ok && (c.aiAutoFill === true || c.aiAutoFill === 'partial')).map((c) => c.label);
  const manualOnlyMissing = checks.filter((c) => !c.ok && c.aiAutoFill === false).map((c) => c.label);

  const cityGuess = extractCityFromAddress(effectiveAddress) || 'your city';
  const baseCat = effectivePrimaryCategory || 'Hardware, Paints, Pipes & Building Materials';
  const liveSearchedList = (keywordInsights?.realGbpSearchKeywords || []).map((k) => k.keyword).filter(Boolean);
  const autocompleteList = (keywordInsights?.googleTrendingKeywords || []).filter(Boolean);
  const mergedSeoSeed = Array.from(new Set([
    ...liveSearchedList,
    ...autocompleteList,
    effectiveName,
    `${effectiveName} ${cityGuess}`,
    baseCat,
    `${baseCat} near ${cityGuess}`,
    `wholesale ${cityGuess}`
  ].filter(Boolean))).slice(0, 10);

  let aiSuggestions = {
    aiDescription: effectiveDesc && effectiveDesc.length >= 120
      ? effectiveDesc.slice(0, 740)
      : `${effectiveName} in ${effectiveAddress || cityGuess} is your trusted destination for quality ${baseCat.toLowerCase()}, branded products, wholesale & retail pricing, and fast local delivery. Call or WhatsApp ${effectivePhone || 'us'} for instant quotes and genuine stock.`,
    suggestedHours: ctx.openingHours || 'Mon - Sat: 9:30 AM - 8:30 PM, Sun: 10:00 AM - 2:00 PM',
    suggestedCategory: effectivePrimaryCategory || 'Building Materials Supplier / Hardware Store',
    secondaryCategories: mergedSecondaryCats.length > 0 ? mergedSecondaryCats : ['Paint Store', 'Pipe & Sanitaryware Supplier', 'Cement & Steel Dealer'],
    seoKeywords: mergedSeoSeed,
    realGbpSearchKeywords: keywordInsights?.realGbpSearchKeywords || [],
    googleTrendingKeywords: autocompleteList,
    recommendedPostIdea: `Visit ${effectiveName}${effectiveAddress ? ` (${effectiveAddress})` : ''} today for genuine branded stock, wholesale rates, and instant WhatsApp support!`,
    weeklyPostDrafts: [
      {
        title: 'Fresh Stock & Wholesale Rate Update',
        topicType: 'STANDARD',
        summary: `🏗️ ${effectiveName}${effectiveAddress ? ` — ${effectiveAddress}` : ''}\nGenuine branded materials at competitive wholesale & retail rates! Ready stock available for immediate billing & site delivery. Tap the button below for today's rate card.`
      },
      {
        title: 'Festival / Contractor Bulk Offer',
        topicType: 'OFFER',
        summary: `🎉 Special Contractor & Bulk Buyer Deals at ${effectiveName}!\nGet genuine brands, accurate billing & reliable delivery across ${cityGuess}. Visit our store or tap the Call / Order button below for best quote.`
      },
      {
        title: 'Customer Trust & Quality Guarantee',
        topicType: 'STANDARD',
        summary: `⭐ Why customers trust ${effectiveName}?\n✅ 100% Genuine Branded Products\n✅ Transparent Billing & Instant Quotations\n✅ Visit us in ${cityGuess} or tap below to connect.`
      }
    ],
    suggestedQaPairs: [
      {
        question: `Does ${effectiveName} provide wholesale rates and GST billing?`,
        answer: `Yes! ${effectiveName} provides competitive wholesale & retail pricing with transparent billing for both home builders and contractors. Contact ${effectivePhone || 'our store'} on WhatsApp with your material list.`
      },
      {
        question: `What are the shop timings of ${effectiveName}?`,
        answer: `We are open ${ctx.openingHours || 'Mon - Sat: 9:30 AM - 8:30 PM'}. You can also send your inquiry anytime on WhatsApp ${effectivePhone || ''}.`
      },
      {
        question: `Can I get quotations on WhatsApp before visiting ${effectiveName}?`,
        answer: `Yes, simply message your item list on WhatsApp${effectivePhone ? ` (${effectivePhone})` : ''} and get a fast itemized quotation and availability confirmation.`
      }
    ],
    suggestedServices: productsList.length > 0
      ? productsList.slice(0, 6).map((p) => typeof p === 'string' ? p : [p.name, p.price].filter(Boolean).join(' - '))
      : ['Retail & Wholesale Material Supply', 'Contractor & Site Delivery', 'Instant WhatsApp Quotations', 'Authorized Branded Hardware & Pipes'],
    sampleReviewReply: `Namaste! ${effectiveName} par aapke bharose aur 5-Star review ke liye dil se dhanyavaad 🙏 Aage bhi aapko best genuine quality aur rate milte rahenge!`
  };

  if (!skipAiRewrite) {
  try {
    const prompt = `You are a Google Business Profile (Local SEO) specialist for Indian businesses (similar to Grexa 22-point GBP optimization).
Business Name: ${effectiveName}
Category: ${effectivePrimaryCategory || 'Local Store / Hardware / Supplier'}
Address: ${effectiveAddress || 'India'}
Phone: ${effectivePhone || 'N/A'}
Products: ${productsList.slice(0, 8).map((p) => (typeof p === 'string' ? p : p.name)).filter(Boolean).join(', ') || 'Not listed yet'}
Real Google Search Keywords Found: ${mergedSeoSeed.join(', ') || 'None'}
Current Description: ${effectiveDesc || 'NONE'}
Missing items: ${missingItems.slice(0, 12).join(', ') || 'None'}

Note: NEVER keyword-stuff the business title (violates Google policy). Weave real search keywords naturally inside aiDescription, secondaryCategories, weeklyPostDrafts, and suggestedServices.
Return STRICT valid JSON only (no markdown fences) with keys:
{
  "aiDescription": "Under 720 chars crisp SEO-rich Google Business Profile description in English/Hinglish mentioning products, city/locality keywords, and trust",
  "suggestedHours": "Clean opening hours string like Mon-Sat 9:30 AM - 8:30 PM",
  "suggestedCategory": "Best primary Google Business category name",
  "secondaryCategories": ["3 relevant secondary Google categories"],
  "seoKeywords": ["6 high-intent local search keywords"],
  "recommendedPostIdea": "1 crisp Google Post idea",
  "weeklyPostDrafts": [
    { "title": "Post 1 Title", "topicType": "STANDARD", "summary": "Ready policy-safe GBP post 150-450 chars with location mention & Call/Visit CTA (NO phone numbers, NO URLs, NO #hashtags)" },
    { "title": "Post 2 Title", "topicType": "OFFER", "summary": "Ready policy-safe GBP offer post 150-450 chars with location mention (NO phone numbers, NO URLs, NO #hashtags)" },
    { "title": "Post 3 Title", "topicType": "STANDARD", "summary": "Ready policy-safe GBP trust post 150-450 chars with location mention (NO phone numbers, NO URLs, NO #hashtags)" }
  ],
  "suggestedQaPairs": [
    { "question": "Customer FAQ 1", "answer": "Helpful SEO answer" },
    { "question": "Customer FAQ 2", "answer": "Helpful SEO answer" },
    { "question": "Customer FAQ 3", "answer": "Helpful SEO answer" }
  ],
  "suggestedServices": ["4 key products/services to list on GBP"]
}`;
    const raw = await aiService.generateAIResponse(prompt, 'Return strict JSON only.', 'whatsapp', userId, 'gbp-audit', { maxTokens: 1500, rawSystem: true });
    const cleanedRaw = String(raw || '').replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
    const jsonMatch = cleanedRaw.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const safeJsonStr = jsonMatch[0].replace(/,\s*([}\]])/g, '$1');
      const parsed = JSON.parse(safeJsonStr);
      const parsedDrafts = Array.isArray(parsed.weeklyPostDrafts) && parsed.weeklyPostDrafts.length
        ? parsed.weeklyPostDrafts.map((d) => ({
            ...d,
            summary: sanitizeAndValidateGbpPost(d?.summary || '').cleanedSummary || d?.summary || ''
          }))
        : aiSuggestions.weeklyPostDrafts;

      aiSuggestions = {
        ...aiSuggestions,
        ...parsed,
        secondaryCategories: Array.isArray(parsed.secondaryCategories) && parsed.secondaryCategories.length ? parsed.secondaryCategories : aiSuggestions.secondaryCategories,
        seoKeywords: Array.isArray(parsed.seoKeywords) && parsed.seoKeywords.length ? parsed.seoKeywords : aiSuggestions.seoKeywords,
        weeklyPostDrafts: parsedDrafts,
        suggestedQaPairs: Array.isArray(parsed.suggestedQaPairs) && parsed.suggestedQaPairs.length ? parsed.suggestedQaPairs : aiSuggestions.suggestedQaPairs,
        suggestedServices: Array.isArray(parsed.suggestedServices) && parsed.suggestedServices.length ? parsed.suggestedServices : aiSuggestions.suggestedServices
      };
    }
  } catch (err) {
    console.warn('[GBP Audit AI Fallback]:', err.message);
  }
  }

  return {
    score,
    completed,
    dealCloseReadyScore,
    dealCloseReadyCompleted,
    total: checks.length,
    auditStandard: '22-Point Grexa-Style GBP Audit (108-Factor Core)',
    checks,
    missingItems,
    aiAutoCompletableMissing,
    manualOnlyMissing,
    capabilitiesSummary: {
      totalChecks: checks.length,
      passed: completed,
      aiCanFixCount: aiAutoCompletableMissing.length,
      manualActionCount: manualOnlyMissing.length
    },
    placesMatch: placesMatch || null,
    aiSuggestions
  };
};

exports.generateAiReviewReply = async ({ userId, ctx, reviewerName = 'Customer', starRating = 'FIVE', comment = '', language = 'English' }) => {
  const ratingMap = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };
  const numericRating = Number(ratingMap[String(starRating).toUpperCase()] || starRating || 5);

  const prompt = `Write a polite, authentic Google Business Profile owner reply to a customer review.
Business Name: ${ctx.businessName}
Address: ${ctx.address || ''}
Contact Phone: ${ctx.phone || ''}
Reviewer Name: ${reviewerName}
Star Rating: ${numericRating}/5
Customer Review Text: "${comment || '(Rating only without text)'}"
Preferred Language: ${language}

Rules:
- Keep it 2 to 4 crisp sentences, natural and human (not robotic).
- Thank the customer by name if available.
- If rating <= 3, apologize sincerely, acknowledge the concern, and invite them to call/WhatsApp on ${ctx.phone || 'our support number'} so we can fix it immediately.
- If rating >= 4, express genuine gratitude and invite them back while subtly mentioning ${ctx.businessName}.
- Return ONLY the reply text ready to publish on Google.`;

  const sysContext = `You are the owner/representative of ${ctx.businessName}. ${ctx.aiRules || ''}`;
  try {
    const replyText = await aiService.generateAIResponse(prompt, sysContext, 'whatsapp', userId, 'gbp-review-reply');
    if (replyText && String(replyText).trim()) {
      return String(replyText).trim();
    }
  } catch (err) {
    console.warn('[GBP Review Reply AI Fallback]:', err.message);
  }

  const nameGreeting = reviewerName && reviewerName !== 'Customer' ? ` ${reviewerName} ji` : '';
  if (numericRating <= 3) {
    return language === 'English'
      ? `Thank you for your feedback${reviewerName && reviewerName !== 'Customer' ? `, ${reviewerName}` : ''}. We sincerely apologize for any inconvenience at ${ctx.businessName}. Please call or WhatsApp us at ${ctx.phone || 'our store'} so we can resolve this for you right away.`
      : `Namaste${nameGreeting}, aapke feedback ke liye dhanyavaad. ${ctx.businessName} par aapko jo bhi asuvidha hui uske liye hume khed hai — kripya hume ${ctx.phone || 'hamare number'} par call ya WhatsApp karein taaki hum isse turant sahi kar sakein.`;
  }
  return language === 'English'
    ? `Thank you so much${reviewerName && reviewerName !== 'Customer' ? `, ${reviewerName}` : ''}, for your wonderful ${numericRating}-star review! We are delighted to serve you at ${ctx.businessName} and look forward to welcoming you again.`
    : `Namaste${nameGreeting}! Aapke ${numericRating}-Star review ke liye dil se dhanyavaad 🙏 ${ctx.businessName} par aapka vishwas hamare liye sabse zaroori hai — aage bhi hum aapko best quality aur service dete rahenge!`;
};

exports.generateAiGbpPost = async ({ userId, ctx, topic = '', sourceCaption = '', language = 'Hinglish' }) => {
  const prompt = `Convert the following business topic or Instagram caption into an engaging Google Business Profile Update/Offer Post.
Business Name: ${ctx.businessName}
Category: ${ctx.category || ''}
Location: ${ctx.address || ''}
Phone/WhatsApp: ${ctx.phone || ''}
Topic / Request: ${topic || 'Showcase our products & special offer'}
Original Instagram Caption (if any): ${sourceCaption || 'None'}
Language: ${language}

Rules:
- Length: 120 to 600 characters (under Google's 1500 char limit).
- STRICT GOOGLE POLICY: ZERO hashtags (#), ZERO @mentions, ZERO URLs/links inside post text, ZERO phone numbers in post text (Google CTA button handles call/link!).
- Convert any Instagram casual phrases ("link in bio", "DM us") into local Google Business copy ("Visit our showroom" or "Tap button below").
- Include clear benefit, location (${ctx.address || 'our city'}) mention, and natural SEO terms.
- Return ONLY the clean ready-to-publish Google Post text.`;

  try {
    const postText = await aiService.generateAIResponse(prompt, `You write policy-safe local SEO posts for ${ctx.businessName}. Never include hashtags, phone numbers, URLs, or spam words.`, 'whatsapp', userId, 'gbp-post-writer', { maxTokens: 700, rawSystem: true });
    if (postText && String(postText).trim()) {
      const checked = sanitizeAndValidateGbpPost(String(postText).trim());
      if (checked.allowed && checked.cleanedSummary) {
        return checked.cleanedSummary;
      }
    }
  } catch (err) {
    console.warn('[GBP Post Writer AI Fallback]:', err.message);
  }

  const baseCopy = String(sourceCaption || topic || 'Special offers & genuine products now available!').trim();
  const locLine = ctx.address ? `\n📍 Visit us: ${ctx.address}` : '';
  const fallbackRaw = `${ctx.businessName}: ${baseCopy}${locLine}\nTap the button below to call or view our catalog.`.trim();
  return sanitizeAndValidateGbpPost(fallbackRaw).cleanedSummary || `${ctx.businessName}: Genuine products & local service available now${locLine}. Tap below to connect.`;
};

exports.createLocationMedia = async (accessToken, accountName, locationName, { sourceUrl, category = 'ADDITIONAL' }) => {
  const v4Path = buildV4LocationPath(accountName, locationName);
  if (!v4Path) throw new Error('GBP account & location are required to upload photo to Google.');
  if (!sourceUrl || !/^https?:\/\//i.test(sourceUrl)) throw new Error('Valid public image URL is required.');
  const allowedCats = ['LOGO', 'COVER', 'EXTERIOR', 'INTERIOR', 'PRODUCT', 'ADDITIONAL'];
  const safeCat = allowedCats.includes(String(category || '').toUpperCase()) ? String(category).toUpperCase() : 'ADDITIONAL';
  const res = await axios.post(
    `https://mybusiness.googleapis.com/v4/${v4Path}/media`,
    {
      mediaFormat: 'PHOTO',
      locationAssociation: { category: safeCat },
      sourceUrl: sourceUrl.trim()
    },
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: 15000
    }
  );
  return res.data;
};

exports.listLocationMedia = async (accessToken, accountName, locationName) => {
  const v4Path = buildV4LocationPath(accountName, locationName);
  if (!v4Path) throw new Error('GBP account & location are required to load media.');
  const res = await axios.get(`https://mybusiness.googleapis.com/v4/${v4Path}/media`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    params: { pageSize: 50 },
    timeout: 10000
  });
  const items = Array.isArray(res.data?.mediaItems) ? res.data.mediaItems : [];
  const totalPhotos = Number(res.data?.totalMediaItemCount || items.length || 0);

  // Ignore Unix epoch (1970-01-01) quirk returned by GBP v4 API for /media/profile
  const MIN_VALID_TS = new Date('2005-01-01T00:00:00Z').getTime();
  const validDates = items
    .map((m) => (m?.createTime ? new Date(m.createTime).getTime() : 0))
    .filter((ts) => Number.isFinite(ts) && ts >= MIN_VALID_TS)
    .sort((a, b) => b - a);

  const lastTs = validDates[0] || null;
  const daysSinceLastPhoto = lastTs ? Math.max(0, Math.floor((Date.now() - lastTs) / (24 * 60 * 60 * 1000))) : null;

  return {
    totalPhotos,
    lastPhotoUploadedAt: lastTs ? new Date(lastTs).toISOString() : null,
    daysSinceLastPhoto,
    samplePhotos: items.slice(0, 6).map((m) => ({
      name: m.name,
      category: m.locationAssociation?.category || 'ADDITIONAL',
      thumbnailUrl: m.thumbnailUrl || m.googleUrl || '',
      createTime: m.createTime || null
    }))
  };
};

exports.fetchPerformanceMetrics = async (accessToken, locationName, days = 30) => {
  const v1Loc = buildV1LocationPath(locationName);
  if (!v1Loc) throw new Error('GBP location is required to load performance metrics.');

  const end = new Date();
  const start = new Date(Date.now() - Math.max(7, days) * 24 * 60 * 60 * 1000);
  const metrics = [
    'BUSINESS_IMPRESSIONS_DESKTOP_MAPS',
    'BUSINESS_IMPRESSIONS_MOBILE_MAPS',
    'BUSINESS_IMPRESSIONS_DESKTOP_SEARCH',
    'BUSINESS_IMPRESSIONS_MOBILE_SEARCH',
    'CALL_CLICKS',
    'WEBSITE_CLICKS',
    'BUSINESS_DIRECTION_REQUESTS'
  ];

  const qp = new URLSearchParams();
  metrics.forEach((m) => qp.append('dailyMetrics', m));
  qp.append('dailyRange.start_date.year', String(start.getUTCFullYear()));
  qp.append('dailyRange.start_date.month', String(start.getUTCMonth() + 1));
  qp.append('dailyRange.start_date.day', String(start.getUTCDate()));
  qp.append('dailyRange.end_date.year', String(end.getUTCFullYear()));
  qp.append('dailyRange.end_date.month', String(end.getUTCMonth() + 1));
  qp.append('dailyRange.end_date.day', String(end.getUTCDate()));

  const res = await axios.get(
    `https://businessprofileperformance.googleapis.com/v1/${v1Loc}:fetchMultiDailyMetricsTimeSeries?${qp.toString()}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: 8000
    }
  );

  const seriesList = Array.isArray(res.data?.multiDailyMetricTimeSeries)
    ? res.data.multiDailyMetricTimeSeries
    : [];

  const totals = {
    views30d: 0,
    mapsViews30d: 0,
    searchViews30d: 0,
    calls30d: 0,
    websiteClicks30d: 0,
    directions30d: 0
  };

  for (const wrapper of seriesList) {
    const innerList = Array.isArray(wrapper?.dailyMetricTimeSeries) ? wrapper.dailyMetricTimeSeries : [wrapper];
    for (const entry of innerList) {
      const metricName = entry?.dailyMetric || '';
      const dated = Array.isArray(entry?.timeSeries?.datedValues) ? entry.timeSeries.datedValues : [];
      const sum = dated.reduce((acc, pt) => acc + Number(pt?.value || 0), 0);
      if (metricName.includes('MAPS')) {
        totals.mapsViews30d += sum;
        totals.views30d += sum;
      } else if (metricName.includes('SEARCH')) {
        totals.searchViews30d += sum;
        totals.views30d += sum;
      } else if (metricName === 'CALL_CLICKS') {
        totals.calls30d += sum;
      } else if (metricName === 'WEBSITE_CLICKS') {
        totals.websiteClicks30d += sum;
      } else if (metricName === 'BUSINESS_DIRECTION_REQUESTS') {
        totals.directions30d += sum;
      }
    }
  }

  return {
    metricsAvailable: true,
    periodDays: days,
    ...totals
  };
};

exports.buildRankCommandSummary = ({
  ctx = {},
  liveLocation = null,
  placesMatch = null,
  mediaSummary = null,
  localPosts = [],
  reviewsSummary = null,
  perfMetrics = null,
  audit = null,
  apiStatus = {}
}) => {
  const title = liveLocation?.title || placesMatch?.name || ctx.businessName || 'Your Business';
  const category = liveLocation?.categories?.primaryCategory?.displayName || placesMatch?.primaryType || ctx.category || 'Local Business';
  const address = (liveLocation?.storefrontAddress?.addressLines || []).join(', ') || placesMatch?.address || ctx.address || '';
  const phone = liveLocation?.phoneNumbers?.primaryPhone || placesMatch?.phoneNumber || ctx.phone || '';
  const website = liveLocation?.websiteUri || placesMatch?.website || ctx.website || '';
  const rating = Number(reviewsSummary?.averageRating || placesMatch?.rating || ctx.googleRating || 0);
  const reviewCount = Number(reviewsSummary?.totalReviewCount || placesMatch?.userRatingCount || ctx.googleReviewCount || 0);
  const placeId = ctx.googlePlaceId || placesMatch?.placeId || '';
  const mapsUrl = ctx.mapsUrl || placesMatch?.googleMapsUri || (placeId ? `https://maps.google.com/?q=place_id:${placeId}` : '');
  const reviewUrl = ctx.googleReview || (placeId ? `https://search.google.com/local/writereview?placeid=${placeId}` : '');
  const openingHours = ctx.openingHours || (placesMatch?.weekdayHours?.[0] || '') || ((liveLocation?.regularHours?.periods || []).length ? 'Active on Google' : '');

  const reviewsList = Array.isArray(reviewsSummary?.reviews) ? reviewsSummary.reviews : [];
  const unrepliedReviewsCount = reviewsList.filter((r) => !r.reviewReply?.comment).length;

  const sortedPostTs = (Array.isArray(localPosts) ? localPosts : [])
    .map((p) => new Date(p.updateTime || p.createTime || 0).getTime())
    .filter((ts) => Number.isFinite(ts) && ts > 0)
    .sort((a, b) => b - a);
  const lastPostTs = sortedPostTs[0] || null;
  const daysSinceLastPost = lastPostTs ? Math.max(0, Math.floor((Date.now() - lastPostTs) / (24 * 60 * 60 * 1000))) : null;

  const localSavedPhotos = (Array.isArray(ctx.gbpPhotos) ? ctx.gbpPhotos.length : 0) + (ctx.coverPhoto ? 1 : 0) + (ctx.logo ? 1 : 0);
  const totalPhotos = Math.max(
    Number(mediaSummary?.totalPhotos || 0),
    Number(placesMatch?.photoCount || 0)
  );
  const daysSinceLastPhoto = mediaSummary?.daysSinceLastPhoto ?? null;

  const aiAutoTasks = [];
  const ownerActionTasks = [];

  (audit?.checks || []).forEach((chk) => {
    if (chk.ok) return;
    if (chk.aiAutoFill === true) {
      aiAutoTasks.push({
        key: chk.key,
        title: chk.label,
        detail: chk.value,
        tab: ['weekly_posts', 'post_cta'].includes(chk.key) ? 'posts' : chk.key === 'review_replies' ? 'reviews' : 'audit'
      });
    } else if (chk.aiAutoFill === false) {
      ownerActionTasks.push({
        key: chk.key,
        severity: ['business_name', 'address', 'logo_photo', 'cover_photo'].includes(chk.key) ? 'high' : 'medium',
        title: chk.label,
        detail: chk.value
      });
    }
  });

  if (totalPhotos < 5 || (daysSinceLastPhoto !== null && daysSinceLastPhoto > 30)) {
    ownerActionTasks.unshift({
      key: 'photo_freshness',
      severity: 'high',
      title: daysSinceLastPhoto !== null && daysSinceLastPhoto > 30
        ? `📸 Last Photo ${daysSinceLastPhoto} din pehle dali thi (Rank Drop Alert!)`
        : `📸 Sirf ${totalPhotos} Google Photo(s) hain (Kam se kam 5+ dalein)`,
      detail: 'Google fresh storefront, interior aur product photos dekh kar Maps ranking boost karta hai.'
    });
  }

  if (lastPostTs === null || (daysSinceLastPost !== null && daysSinceLastPost > 7)) {
    aiAutoTasks.unshift({
      key: 'post_recency',
      title: daysSinceLastPost !== null
        ? `📢 Last Google Post ${daysSinceLastPost} din pehle hua tha`
        : '📢 Abhi koi active Google Business Post nahi mila',
      detail: 'AI Guarded Weekly Offer Post 1-click me publish karke profile ko active rakhein.',
      tab: 'posts'
    });
  }

  if (unrepliedReviewsCount > 0) {
    aiAutoTasks.unshift({
      key: 'pending_review_replies',
      title: `💬 ${unrepliedReviewsCount} Customer Review(s) par Reply Pending hai`,
      detail: 'Reviews tab me jaakar AI Reply 1-click me publish karein.',
      tab: 'reviews'
    });
  }

  if (reviewCount < 10) {
    ownerActionTasks.push({
      key: 'review_velocity',
      severity: 'high',
      title: `⭐ Review Goal: ${reviewCount}/10 Reviews (${Math.max(1, 10 - reviewCount)} aur chahiye)`,
      detail: 'Dukaan par Review Booster QR lagayein aur bill ke baad WhatsApp par bhejein.'
    });
  }

  return {
    profileMirror: {
      title,
      category,
      address,
      phone,
      website,
      rating,
      reviewCount,
      placeId,
      mapsUrl,
      reviewUrl,
      openingHours,
      totalPhotos,
      localSavedPhotos,
      lastPhotoUploadedAt: mediaSummary?.lastPhotoUploadedAt || null,
      daysSinceLastPhoto,
      samplePhotos: mediaSummary?.samplePhotos || [],
      localPostsCount: Array.isArray(localPosts) ? localPosts.length : 0,
      lastPostAt: lastPostTs ? new Date(lastPostTs).toISOString() : null,
      daysSinceLastPost,
      unrepliedReviewsCount,
      auditScore: Number(audit?.score || 0)
    },
    rankSignals: perfMetrics || {
      metricsAvailable: false,
      periodDays: 30,
      views30d: 0,
      mapsViews30d: 0,
      searchViews30d: 0,
      calls30d: 0,
      websiteClicks30d: 0,
      directions30d: 0
    },
    smartTasks: {
      aiAutoTasks: aiAutoTasks.slice(0, 6),
      ownerActionTasks: ownerActionTasks.slice(0, 6)
    },
    liveApiStatus: {
      placesApiActive: Boolean(apiStatus.placesApiActive),
      gbpInfoApiActive: Boolean(apiStatus.gbpInfoApiActive),
      gbpPerformanceApiActive: Boolean(apiStatus.gbpPerformanceApiActive),
      gbpReviewsPostsActive: Boolean(apiStatus.gbpReviewsPostsActive),
      warnings: Array.isArray(apiStatus.warnings) ? apiStatus.warnings : []
    }
  };
};

const DEFAULT_INDIAN_DIRECTORIES = [
  { key: 'google_maps', name: 'Google Maps / GBP', searchBase: 'https://www.google.com/maps/search/' },
  { key: 'justdial', name: 'Justdial', searchBase: 'https://www.justdial.com/' },
  { key: 'indiamart', name: 'IndiaMART', searchBase: 'https://dir.indiamart.com/search.mp?ss=' },
  { key: 'sulekha', name: 'Sulekha Business', searchBase: 'https://www.sulekha.com/' },
  { key: 'tradeindia', name: 'TradeIndia', searchBase: 'https://www.tradeindia.com/search.html?keyword=' },
  { key: 'facebook_page', name: 'Facebook Business Page', searchBase: 'https://www.facebook.com/' },
  { key: 'dealclose_card', name: 'DealClose Digital Card (Live)', autoVerified: true }
];

exports.buildPhase2CompetitorsAndRank = ({
  ctx = {},
  competitorPlaces = [],
  keywords = []
}) => {
  const cleanSelfName = String(ctx.businessName || '').trim().toLowerCase();
  const selfPlaceId = String(ctx.googlePlaceId || '').trim();
  const selfRating = Number(ctx.googleRating || 0);
  const selfReviews = Number(ctx.googleReviewCount || 0);
  const selfDesc = String(ctx.description || '').toLowerCase();
  const selfCity = extractCityFromAddress(ctx.address);

  const selfCityLower = String(selfCity || '').trim().toLowerCase();
  const filteredPlaces = (Array.isArray(competitorPlaces) ? competitorPlaces : [])
    .filter((p) => {
      if (!p?.name) return false;
      if (selfPlaceId && p.placeId && String(p.placeId) === selfPlaceId) return false;
      if (cleanSelfName && String(p.name).trim().toLowerCase() === cleanSelfName) return false;
      return true;
    })
    .sort((a, b) => {
      const aCityHit = selfCityLower && `${a.address || ''} ${a.name || ''}`.toLowerCase().includes(selfCityLower) ? 1 : 0;
      const bCityHit = selfCityLower && `${b.address || ''} ${b.name || ''}`.toLowerCase().includes(selfCityLower) ? 1 : 0;
      if (bCityHit !== aCityHit) return bCityHit - aCityHit;
      return Number(b.userRatingCount || 0) - Number(a.userRatingCount || 0);
    });

  const competitors = filteredPlaces
    .slice(0, 6)
    .map((p, idx) => {
      const compReviews = Number(p.userRatingCount || 0);
      const compRating = Number(p.rating || 0);
      const fallbackMaps = p.googleMapsUri || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([p.name, p.address || selfCity].filter(Boolean).join(', '))}`;
      return {
        rank: idx + 1,
        placeId: p.placeId || '',
        name: p.name,
        address: p.address || '',
        category: p.primaryType || '',
        openingHours: Array.isArray(p.weekdayHours) ? p.weekdayHours[0] || '' : '',
        rating: compRating,
        reviewCount: compReviews,
        photoCount: Number(p.photoCount || 0),
        website: p.website || '',
        phoneNumber: p.phoneNumber || '',
        mapsUrl: fallbackMaps,
        source: p.source || 'serp_maps_fallback',
        reviewsDiff: compReviews - selfReviews,
        ratingDiff: Number((compRating - selfRating).toFixed(1))
      };
    });

  const topCompetitorReviews = competitors.reduce((mx, c) => Math.max(mx, c.reviewCount), 0);
  const avgTop3Reviews = competitors.length > 0
    ? Math.round(competitors.slice(0, 3).reduce((s, c) => s + c.reviewCount, 0) / Math.min(3, competitors.length))
    : 10;

  const kwSource = Array.isArray(keywords) && keywords.length > 0
    ? keywords
    : (Array.isArray(ctx.seoKeywords) ? ctx.seoKeywords : []);

  const targetKeywords = (kwSource.length > 0
    ? kwSource
    : [
        [String(ctx.category || 'Hardware Store').split(/[,&]+/)[0].trim(), selfCity].filter(Boolean).join(' '),
        `${ctx.businessName || 'Shop'} ${selfCity}`.trim(),
        `${String(ctx.category || 'Supplier').split(/[,&]+/)[0].trim()} near me`
      ].filter(Boolean)
  ).slice(0, 6);

  const keywordRankEstimates = targetKeywords.map((kw) => {
    const cleanKw = String(kw || '').trim();
    const tokens = cleanKw.toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
    const matchesInProfile = tokens.filter(
      (t) => selfDesc.includes(t) || String(ctx.category || '').toLowerCase().includes(t) || cleanSelfName.includes(t)
    ).length;
    const relevancePct = tokens.length > 0 ? Math.round((matchesInProfile / tokens.length) * 100) : 50;

    let score = 0;
    if (selfRating >= 4.2) score += 30;
    else if (selfRating >= 3.5) score += 18;
    else if (selfRating > 0) score += 8;

    if (selfReviews >= Math.max(10, avgTop3Reviews)) score += 35;
    else if (selfReviews >= Math.max(5, Math.floor(avgTop3Reviews / 2))) score += 20;
    else if (selfReviews > 0) score += 8;

    score += Math.round((relevancePct / 100) * 25);
    if (ctx.googlePlaceId) score += 10;

    const tier = score >= 75
      ? 'Top-3 Maps Pack Likely 🟢'
      : score >= 45
        ? 'Page-1 / Top-5 Contender 🟡'
        : 'Needs Reviews & SEO Boost 🔴';

    const actionTip = selfReviews < Math.max(10, avgTop3Reviews)
      ? `Top-3 ke liye kam se kam ${Math.max(1, Math.max(10, avgTop3Reviews) - selfReviews)} aur Google reviews + weekly posts lagayein.`
      : relevancePct < 70
        ? `Yeh keyword apni Description aur Weekly Google Post me zaroor likhein.`
        : 'Strong match! Weekly photo aur post dalte rahein.';

    return {
      keyword: cleanKw,
      estimatedScore: Math.min(100, score),
      relevancePct,
      tier,
      actionTip
    };
  });

  const savedMap = new Map((Array.isArray(ctx.citations) ? ctx.citations : []).map((c) => [c.key, c]));
  const citations = DEFAULT_INDIAN_DIRECTORIES.map((dir) => {
    const saved = savedMap.get(dir.key);
    const autoDone = dir.autoVerified
      || (dir.key === 'google_maps' && Boolean(ctx.googlePlaceId))
      || Boolean(saved?.listed && saved?.napMatched);
    return {
      key: dir.key,
      name: dir.name,
      listed: Boolean(saved?.listed ?? autoDone),
      napMatched: Boolean(saved?.napMatched ?? autoDone),
      profileUrl: saved?.profileUrl || (dir.key === 'dealclose_card' ? (ctx.website || '') : ''),
      searchUrl: dir.searchBase
        ? `${dir.searchBase}${encodeURIComponent([ctx.businessName, selfCity].filter(Boolean).join(' '))}`
        : (ctx.website || '')
    };
  });

  const completedCitations = citations.filter((c) => c.listed && c.napMatched).length;

  return {
    selfBenchmark: {
      businessName: ctx.businessName,
      rating: selfRating,
      reviewCount: selfReviews,
      topCompetitorReviews,
      reviewsNeededForTopSpot: Math.max(0, topCompetitorReviews - selfReviews + 2)
    },
    competitors,
    keywordRankEstimates,
    citations,
    citationsScorePct: Math.round((completedCitations / citations.length) * 100)
  };
};

exports.classifyGbpApiError = classifyGbpApiError;
exports.buildV1LocationPath = buildV1LocationPath;
exports.buildV4LocationPath = buildV4LocationPath;
