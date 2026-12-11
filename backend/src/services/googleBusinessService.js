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

const classifyGbpApiError = (error) => {
  const status = error?.response?.status || error?.status || 500;
  const msg = error?.response?.data?.error?.message || error?.message || 'Google Business Profile API error';
  const reason = error?.response?.data?.error?.details?.[0]?.reason || error?.response?.data?.error?.status || '';
  const isQuotaOrApprovalIssue =
    status === 403 ||
    status === 429 ||
    /PERMISSION_DENIED|RESOURCE_EXHAUSTED|quota|has not been used in project|is disabled/i.test(`${msg} ${reason}`);

  return {
    status,
    message: msg,
    needsGbpApproval: isQuotaOrApprovalIssue,
    helpText: isQuotaOrApprovalIssue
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

exports.createLocalPost = async (accessToken, accountName, locationName, { summary, topicType = 'STANDARD', mediaUrl = '', ctaType = 'LEARN_MORE', ctaUrl = '' }) => {
  const v4Path = buildV4LocationPath(accountName, locationName);
  if (!v4Path) throw new Error('GBP account & location are required to publish a post.');

  const body = {
    languageCode: 'en-IN',
    summary: String(summary || '').trim().slice(0, 1500),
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
    aiRules
  };
};

exports.auditProfileAndGenerateFill = async ({ userId, ctx, liveLocation = null }) => {
  const effectiveName = liveLocation?.title || ctx.businessName;
  const effectiveDesc = liveLocation?.profile?.description || ctx.description || '';
  const effectivePhone = liveLocation?.phoneNumbers?.primaryPhone || ctx.phone || '';
  const effectiveWebsite = liveLocation?.websiteUri || ctx.website || '';
  const effectiveAddress = (liveLocation?.storefrontAddress?.addressLines || []).join(', ') || ctx.address || '';
  const hasHours = Boolean((liveLocation?.regularHours?.periods || []).length > 0 || ctx.openingHours);
  const hasPlaceId = Boolean(ctx.googlePlaceId);
  const hasCategories = Boolean(liveLocation?.categories?.primaryCategory?.displayName || ctx.category);

  const checks = [
    { key: 'description', label: 'SEO Business Description', ok: effectiveDesc.trim().length >= 80, value: effectiveDesc ? `${effectiveDesc.slice(0, 70)}...` : 'Missing / Short' },
    { key: 'address', label: 'Shop / Office Full Address', ok: Boolean(effectiveAddress.trim()), value: effectiveAddress || 'Missing' },
    { key: 'phone', label: 'Primary Business Phone', ok: Boolean(effectivePhone.trim()), value: effectivePhone || 'Missing' },
    { key: 'hours', label: 'Opening Hours / Timings', ok: hasHours, value: ctx.openingHours || ((liveLocation?.regularHours?.periods || []).length ? 'Synced from GBP' : 'Missing') },
    { key: 'website', label: 'Website / Digital Card URL', ok: Boolean(effectiveWebsite.trim()), value: effectiveWebsite || 'Missing' },
    { key: 'category', label: 'Business Category & Keywords', ok: hasCategories, value: ctx.category || liveLocation?.categories?.primaryCategory?.displayName || 'Missing' },
    { key: 'placeId', label: 'Google Place ID & Review Booster', ok: hasPlaceId, value: ctx.googlePlaceId || 'Not Linked' }
  ];

  const completed = checks.filter((c) => c.ok).length;
  const score = Math.round((completed / checks.length) * 100);
  const missingItems = checks.filter((c) => !c.ok).map((c) => c.label);

  let aiSuggestions = {
    aiDescription: effectiveDesc || `${effectiveName} offers trusted products and customer service${effectiveAddress ? ` at ${effectiveAddress}` : ''}. Contact us${effectivePhone ? ` on ${effectivePhone}` : ''} for inquiries, fast support, and best local pricing.`,
    suggestedHours: ctx.openingHours || 'Mon - Sat: 10:00 AM - 8:30 PM, Sun: 11:00 AM - 5:00 PM',
    suggestedCategory: ctx.category || 'Local Business & Service Provider',
    seoKeywords: [effectiveName, ctx.category, ctx.address?.split(',')[0]].filter(Boolean),
    recommendedPostIdea: `Visit ${effectiveName} today for quality service, verified offers, and instant WhatsApp support!`
  };

  try {
    const prompt = `You are a Google Business Profile (Local SEO) specialist for Indian businesses.
Business Name: ${effectiveName}
Category: ${ctx.category || 'Local Store / Service'}
Address: ${effectiveAddress || 'India'}
Phone: ${effectivePhone || 'N/A'}
Current Description: ${effectiveDesc || 'NONE'}
Missing items: ${missingItems.join(', ') || 'None'}

Return STRICT valid JSON only (no markdown fences) with keys:
{
  "aiDescription": "Under 700 chars crisp, natural English/Hinglish SEO-rich Google Business Profile description highlighting products, city/locality keywords, and trust",
  "suggestedHours": "Clean opening hours string like Mon-Sat 10 AM - 8 PM",
  "suggestedCategory": "Best Google Business category name",
  "seoKeywords": ["5 local search keywords"],
  "recommendedPostIdea": "1 engaging 2-line Google Update post idea with call-to-action"
}`;
    const raw = await aiService.generateAIResponse(prompt, 'Return strict JSON only.', 'whatsapp', userId, 'gbp-audit');
    const jsonMatch = String(raw || '').match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      aiSuggestions = {
        ...aiSuggestions,
        ...parsed,
        seoKeywords: Array.isArray(parsed.seoKeywords) ? parsed.seoKeywords : aiSuggestions.seoKeywords
      };
    }
  } catch (err) {
    console.warn('[GBP Audit AI Fallback]:', err.message);
  }

  return { score, completed, total: checks.length, checks, missingItems, aiSuggestions };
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
- No excessive hashtags (Google Business Posts perform best with 0-2 clean hashtags max, unlike Instagram).
- Include clear benefit, location mention, and polite call-to-action (Visit shop or WhatsApp ${ctx.phone || 'us'}).
- Return ONLY the ready-to-publish Google Post text.`;

  try {
    const postText = await aiService.generateAIResponse(prompt, `You write crisp local SEO posts for ${ctx.businessName}.`, 'whatsapp', userId, 'gbp-post-writer');
    if (postText && String(postText).trim()) {
      return String(postText).trim().slice(0, 1500);
    }
  } catch (err) {
    console.warn('[GBP Post Writer AI Fallback]:', err.message);
  }

  const baseCopy = String(sourceCaption || topic || 'Special offers & genuine products now available!').replace(/#\S+/g, '').trim();
  const locLine = ctx.address ? `\n📍 Visit us: ${ctx.address}` : '';
  const contactLine = ctx.phone ? `\n📞 Call / WhatsApp: ${ctx.phone}` : '';
  return `${ctx.businessName}: ${baseCopy}${locLine}${contactLine}`.trim().slice(0, 1500);
};

exports.classifyGbpApiError = classifyGbpApiError;
exports.buildV1LocationPath = buildV1LocationPath;
exports.buildV4LocationPath = buildV4LocationPath;
