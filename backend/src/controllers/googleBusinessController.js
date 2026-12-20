const User = require('../models/userModel');
const Post = require('../models/postModel');
const googleBusinessService = require('../services/googleBusinessService');
const googlePlacesService = require('../services/googlePlacesService');
const { runWorkspaceGbpAutoPilot } = require('../workers/gbpAutomationWorker');

const getWorkspaceScope = (workspaceId = 'main') => {
  const clean = String(workspaceId || 'main').trim();
  const isMain = !clean || clean === 'main' || clean === 'ws_main';
  return { clean, isMain };
};

const updateWorkspaceGbpConfig = async (userId, workspaceId, patch) => {
  const { clean, isMain } = getWorkspaceScope(workspaceId);
  const filter = isMain ? { _id: userId } : { _id: userId, 'workspaces._id': clean };
  const setObj = {};
  for (const [k, v] of Object.entries(patch)) {
    setObj[isMain ? `gbpConfig.${k}` : `workspaces.$.gbpConfig.${k}`] = v;
  }
  await User.updateOne(filter, { $set: setObj });
};

// @route   GET /api/gbp/status
exports.getGbpStatus = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const workspaceId = req.query.workspaceId || 'main';
    const user = await User.findById(userId).lean();
    if (!user) return res.status(404).json({ success: false, message: 'User not found.' });

    const { clean, isMain } = getWorkspaceScope(workspaceId);
    const ws = !isMain ? (user.workspaces || []).find((w) => String(w._id) === clean) : null;
    const gbp = isMain ? user.gbpConfig : ws?.gbpConfig;

    // Recent DealClose/Instagram posts for 1-click cross-posting to GBP
    const recentPosts = await Post.find({
      userId,
      ...(isMain
        ? { $or: [{ workspaceId: 'main' }, { workspaceId: { $exists: false } }, { workspaceId: '' }, { workspaceId: null }] }
        : { workspaceId: clean })
    })
      .sort({ createdAt: -1 })
      .limit(12)
      .select('_id caption mediaUrls platforms status publishedAt createdAt')
      .lean();

    res.json({
      success: true,
      data: {
        connected: Boolean(gbp?.refreshToken || gbp?.accessToken),
        connectedEmail: gbp?.connectedEmail || '',
        accountName: gbp?.accountName || '',
        accountDisplayName: gbp?.accountDisplayName || '',
        locationName: gbp?.locationName || '',
        locationTitle: gbp?.locationTitle || '',
        lastSyncedAt: gbp?.lastSyncedAt || null,
        autoSyncEnabled: gbp?.autoSyncEnabled !== false,
        autoReplyEnabled: Boolean(gbp?.autoReplyEnabled),
        autoPostEnabled: Boolean(gbp?.autoPostEnabled),
        lastAutoAuditAt: gbp?.lastAutoAuditAt || null,
        lastAutoPostAt: gbp?.lastAutoPostAt || null,
        oauthClientHint: process.env.GOOGLE_CLIENT_ID
          ? `${String(process.env.GOOGLE_CLIENT_ID).slice(0, 22)}...`
          : '',
        recentSocialPosts: recentPosts.map((p) => ({
          _id: p._id,
          caption: p.caption || '',
          mediaUrl: p.mediaUrls?.[0]?.url || '',
          mediaType: p.mediaUrls?.[0]?.type || 'image',
          platforms: p.platforms || [],
          status: p.status,
          publishedAt: p.publishedAt || p.createdAt
        }))
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @route   GET /api/gbp/auth-url
exports.getGbpAuthUrl = async (req, res) => {
  try {
    const { redirectUri, workspaceId = 'main' } = req.query;
    const url = googleBusinessService.getAuthUrl({ req, redirectUri, workspaceId });
    res.json({ success: true, url });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

// @route   POST /api/gbp/connect
exports.connectGbpAccount = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { code, redirectUri, state, workspaceId: reqWorkspaceId } = req.body;
    if (!code) return res.status(400).json({ success: false, message: 'Authorization code is required.' });

    const decodedState = googleBusinessService.decodeState(state);
    const workspaceId = reqWorkspaceId || decodedState.workspaceId || 'main';
    const effectiveRedirect = redirectUri || decodedState.redirectUri || '';

    const { tokens, connectedEmail } = await googleBusinessService.exchangeCodeForTokens({
      code,
      redirectUri: effectiveRedirect,
      req
    });

    const gbpPatch = {
      accessToken: tokens.access_token || '',
      refreshToken: tokens.refresh_token || '',
      expiryDate: tokens.expiry_date || (Date.now() + 3500 * 1000),
      connectedEmail: connectedEmail || '',
      lastSyncedAt: new Date()
    };

    // Preserve previous refresh_token if Google omitted it on re-consent
    if (!gbpPatch.refreshToken) {
      const existingUser = await User.findById(userId).lean();
      const { clean, isMain } = getWorkspaceScope(workspaceId);
      const ws = !isMain ? (existingUser?.workspaces || []).find((w) => String(w._id) === clean) : null;
      const prevRefresh = isMain ? existingUser?.gbpConfig?.refreshToken : ws?.gbpConfig?.refreshToken;
      if (prevRefresh) gbpPatch.refreshToken = prevRefresh;
    }

    await updateWorkspaceGbpConfig(userId, workspaceId, gbpPatch);

    let locations = [];
    let apiWarning = null;
    try {
      const listed = await googleBusinessService.listAccountsAndLocations(tokens.access_token);
      locations = listed.locations || [];
      if (locations.length > 0) {
        const first = locations[0];
        await updateWorkspaceGbpConfig(userId, workspaceId, {
          accountName: first.accountName,
          accountDisplayName: first.accountDisplayName,
          locationName: first.locationName,
          locationTitle: first.title,
          lastSyncedAt: new Date()
        });
      }
    } catch (apiErr) {
      apiWarning = googleBusinessService.classifyGbpApiError(apiErr);
    }

    res.json({
      success: true,
      message: locations.length > 0
        ? `Google Business Profile connected (${locations[0].title || connectedEmail})!`
        : 'Google account linked! Select/verify GBP location once Google GBP API access is enabled.',
      connectedEmail,
      locations,
      apiWarning
    });
  } catch (error) {
    console.error('[GBP Connect Error]:', error.response?.data || error.message);
    res.status(500).json({
      success: false,
      message: error.response?.data?.error_description || error.message || 'Failed to connect Google Business Profile.'
    });
  }
};

// @route   GET /api/gbp/locations
exports.listGbpLocations = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const workspaceId = req.query.workspaceId || 'main';
    const { accessToken } = await googleBusinessService.getValidAccessToken(userId, workspaceId);
    if (!accessToken) {
      return res.status(400).json({ success: false, message: 'Google Business Profile connect karein pehle.' });
    }
    const result = await googleBusinessService.listAccountsAndLocations(accessToken);
    res.json({ success: true, locations: result.locations, accounts: result.accounts });
  } catch (error) {
    const info = googleBusinessService.classifyGbpApiError(error);
    const safeHttpStatus = info.status >= 400 && info.status < 500 && info.status !== 401 ? info.status : 400;
    res.status(safeHttpStatus).json({
      success: false,
      message: info.message,
      needsGbpReconnect: Boolean(info.needsGbpReconnect),
      needsGbpApproval: info.needsGbpApproval,
      helpText: info.helpText
    });
  }
};

// @route   POST /api/gbp/select-location
exports.selectGbpLocation = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { workspaceId = 'main', accountName, accountDisplayName = '', locationName, locationTitle = '' } = req.body;
    if (!locationName) return res.status(400).json({ success: false, message: 'locationName is required.' });

    await updateWorkspaceGbpConfig(userId, workspaceId, {
      accountName: accountName || '',
      accountDisplayName,
      locationName,
      locationTitle,
      lastSyncedAt: new Date()
    });
    setImmediate(() => {
      runWorkspaceGbpAutoPilot(userId, workspaceId, { force: true }).catch(() => {});
    });
    res.json({ success: true, message: `Location "${locationTitle || locationName}" selected! Auto-Sync & Keyword Audit background me start ho gaya hai.` });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @route   POST /api/gbp/disconnect
exports.disconnectGbpAccount = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { workspaceId = 'main' } = req.body;
    await updateWorkspaceGbpConfig(userId, workspaceId, {
      accessToken: '',
      refreshToken: '',
      expiryDate: null,
      connectedEmail: '',
      accountName: '',
      accountDisplayName: '',
      locationName: '',
      locationTitle: ''
    });
    res.json({ success: true, message: 'Google Business Profile disconnected.' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @route   POST /api/gbp/audit
exports.auditGbpProfile = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const workspaceId = req.body.workspaceId || 'main';
    const { user, cfg, accessToken } = await googleBusinessService.getValidAccessToken(userId, workspaceId);
    const ctx = googleBusinessService.buildBusinessContext(user, workspaceId);

    let liveLocation = null;
    let liveWarning = null;
    let mediaSummary = null;
    let localPostsCount = 0;
    let reviewsSummary = null;
    const searchQuery = String(req.body.searchQuery || [ctx.businessName, ctx.address].filter(Boolean).join(' ')).trim();

    const [locSettled, mediaSettled, postsSettled, reviewsSettled, placesSettled, socialPostsCount, keywordInsights] = await Promise.all([
      accessToken && cfg?.locationName
        ? googleBusinessService.getLiveLocation(accessToken, cfg.locationName).then((d) => ({ ok: true, d })).catch((e) => ({ ok: false, e }))
        : Promise.resolve({ ok: false }),
      accessToken && cfg?.accountName && cfg?.locationName
        ? googleBusinessService.listLocationMedia(accessToken, cfg.accountName, cfg.locationName).then((d) => ({ ok: true, d })).catch(() => ({ ok: false }))
        : Promise.resolve({ ok: false }),
      accessToken && cfg?.accountName && cfg?.locationName
        ? googleBusinessService.listLocalPosts(accessToken, cfg.accountName, cfg.locationName).then((d) => ({ ok: true, d })).catch(() => ({ ok: false }))
        : Promise.resolve({ ok: false }),
      accessToken && cfg?.accountName && cfg?.locationName
        ? googleBusinessService.listReviews(accessToken, cfg.accountName, cfg.locationName).then((d) => ({ ok: true, d })).catch(() => ({ ok: false }))
        : Promise.resolve({ ok: false }),
      searchQuery
        ? googlePlacesService.searchGoogleBusiness(searchQuery).then((r) => r?.[0] || null).catch(() => null)
        : Promise.resolve(null),
      Post.countDocuments({ userId }).catch(() => 0),
      googleBusinessService.fetchLiveSearchKeywords({
        accessToken,
        locationName: cfg?.locationName || '',
        businessName: ctx.businessName,
        category: ctx.category,
        city: ctx.address,
        products: ctx.products
      }).catch(() => ({ realGbpSearchKeywords: [], googleTrendingKeywords: [] }))
    ]);

    if (locSettled?.ok) {
      liveLocation = locSettled.d;
    } else if (locSettled?.e) {
      liveWarning = googleBusinessService.classifyGbpApiError(locSettled.e);
    }
    if (mediaSettled?.ok) mediaSummary = mediaSettled.d;
    if (postsSettled?.ok && Array.isArray(postsSettled.d)) localPostsCount = postsSettled.d.length;
    if (reviewsSettled?.ok) reviewsSummary = reviewsSettled.d;

    const audit = await googleBusinessService.auditProfileAndGenerateFill({
      userId,
      ctx,
      liveLocation,
      placesMatch: placesSettled,
      mediaSummary,
      localPostsCount,
      socialPostsCount,
      reviewsSummary,
      keywordInsights
    });

    res.json({
      success: true,
      data: {
        ...audit,
        liveLocationConnected: Boolean(liveLocation),
        liveWarning
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @route   POST /api/gbp/apply-profile-fix
exports.applyGbpProfileFix = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const {
      workspaceId = 'main',
      description,
      openingHours,
      category,
      websiteUri,
      primaryPhone,
      secondaryCategories,
      seoKeywords,
      suggestedServices,
      suggestedQaPairs,
      pushToGoogle = true
    } = req.body;
    const { clean, isMain } = getWorkspaceScope(workspaceId);
    const { user, cfg, accessToken } = await googleBusinessService.getValidAccessToken(userId, workspaceId);

    // 1. Always save improvements into DealClose AI DB
    const setObj = {};
    const cleanSecondary = Array.isArray(secondaryCategories) ? secondaryCategories.map((c) => String(c || '').trim()).filter(Boolean) : null;
    const cleanKeywords = Array.isArray(seoKeywords) ? seoKeywords.map((k) => String(k || '').trim()).filter(Boolean) : null;
    const cleanServices = Array.isArray(suggestedServices) ? suggestedServices.map((s) => String(s || '').trim()).filter(Boolean) : null;
    const cleanFaqs = Array.isArray(suggestedQaPairs) ? suggestedQaPairs.filter((qa) => qa?.question && qa?.answer) : null;

    if (isMain) {
      if (description) setObj.businessDescription = description;
      if (openingHours) setObj['digitalCardConfig.openingHours'] = openingHours;
      if (category) {
        setObj.category = category;
        setObj['brandKit.category'] = category;
      }
      if (websiteUri) setObj['digitalCardConfig.website'] = websiteUri;
      if (primaryPhone) setObj.ownerPhone = primaryPhone;
      if (cleanSecondary && cleanSecondary.length > 0) {
        setObj['brandKit.secondaryCategories'] = cleanSecondary;
        setObj['digitalCardConfig.secondaryCategories'] = cleanSecondary;
      }
      if (cleanKeywords && cleanKeywords.length > 0) setObj['digitalCardConfig.seoKeywords'] = cleanKeywords;
      if (cleanServices && cleanServices.length > 0) setObj['digitalCardConfig.suggestedServices'] = cleanServices;
      if (cleanFaqs && cleanFaqs.length > 0) setObj['digitalCardConfig.gbpFaqs'] = cleanFaqs;
      if (Object.keys(setObj).length > 0) await User.updateOne({ _id: userId }, { $set: setObj });
    } else {
      if (description) setObj['workspaces.$.businessDescription'] = description;
      if (openingHours) {
        setObj['workspaces.$.openingHours'] = openingHours;
        setObj['workspaces.$.digitalCardConfig.openingHours'] = openingHours;
      }
      if (category) setObj['workspaces.$.category'] = category;
      if (websiteUri) setObj['workspaces.$.website'] = websiteUri;
      if (primaryPhone) setObj['workspaces.$.phone'] = primaryPhone;
      if (cleanSecondary && cleanSecondary.length > 0) setObj['workspaces.$.digitalCardConfig.secondaryCategories'] = cleanSecondary;
      if (cleanKeywords && cleanKeywords.length > 0) setObj['workspaces.$.digitalCardConfig.seoKeywords'] = cleanKeywords;
      if (cleanServices && cleanServices.length > 0) setObj['workspaces.$.digitalCardConfig.suggestedServices'] = cleanServices;
      if (cleanFaqs && cleanFaqs.length > 0) setObj['workspaces.$.digitalCardConfig.gbpFaqs'] = cleanFaqs;
      if (Object.keys(setObj).length > 0) {
        await User.updateOne({ _id: userId, 'workspaces._id': clean }, { $set: setObj });
      }
    }

    // 2. Push to live Google Business Profile if requested & connected
    let pushedToGoogle = false;
    let googlePushWarning = null;
    if (pushToGoogle && accessToken && cfg?.locationName) {
      try {
        await googleBusinessService.patchLiveLocation(accessToken, cfg.locationName, {
          description,
          websiteUri,
          primaryPhone
        });
        pushedToGoogle = true;
      } catch (err) {
        googlePushWarning = googleBusinessService.classifyGbpApiError(err);
      }
    }

    res.json({
      success: true,
      pushedToGoogle,
      googlePushWarning,
      message: pushedToGoogle
        ? 'AI profile improvements DealClose AI aur Google Business Profile dono par update ho gayi!'
        : 'AI profile improvements DealClose AI me save ho gayi!'
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @route   GET /api/gbp/reviews
exports.getGbpReviews = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const workspaceId = req.query.workspaceId || 'main';
    const { cfg, accessToken } = await googleBusinessService.getValidAccessToken(userId, workspaceId);

    if (!accessToken || !cfg?.locationName || !cfg?.accountName) {
      return res.json({
        success: true,
        connected: Boolean(accessToken),
        hasLocation: Boolean(cfg?.locationName && cfg?.accountName),
        reviews: [],
        averageRating: 0,
        totalReviewCount: 0,
        apiWarning: accessToken
          ? { needsGbpApproval: true, helpText: 'Google account linked hai, lekin live GBP location/reviews load karne ke liye Google Business Profile API access/location select hona zaroori hai.' }
          : null
      });
    }

    const result = await googleBusinessService.listReviews(accessToken, cfg.accountName, cfg.locationName);
    res.json({
      success: true,
      connected: true,
      hasLocation: true,
      ...result
    });
  } catch (error) {
    const info = googleBusinessService.classifyGbpApiError(error);
    res.json({
      success: true,
      connected: true,
      hasLocation: true,
      reviews: [],
      apiWarning: info
    });
  }
};

// @route   POST /api/gbp/reviews/ai-reply
exports.generateAiReviewReply = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { workspaceId = 'main', reviewerName, starRating = 'FIVE', comment = '', language = 'Hinglish' } = req.body;
    const user = await User.findById(userId).lean();
    if (!user) return res.status(404).json({ success: false, message: 'User not found.' });

    const ctx = googleBusinessService.buildBusinessContext(user, workspaceId);
    const replyText = await googleBusinessService.generateAiReviewReply({
      userId,
      ctx,
      reviewerName,
      starRating,
      comment,
      language
    });

    res.json({ success: true, replyText });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || 'Failed to generate AI review reply.' });
  }
};

// @route   POST /api/gbp/reviews/reply
exports.postGbpReviewReply = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { workspaceId = 'main', reviewId, comment } = req.body;
    if (!reviewId || !comment?.trim()) {
      return res.status(400).json({ success: false, message: 'reviewId and reply comment are required.' });
    }

    const { cfg, accessToken } = await googleBusinessService.getValidAccessToken(userId, workspaceId);
    if (!accessToken || !cfg?.accountName || !cfg?.locationName) {
      return res.status(400).json({ success: false, message: 'Google Business Profile location connected nahi hai.' });
    }

    const result = await googleBusinessService.replyToReview(
      accessToken,
      cfg.accountName,
      cfg.locationName,
      reviewId,
      comment
    );
    res.json({ success: true, data: result, message: 'Google Review par reply publish ho gaya! ✅' });
  } catch (error) {
    const info = googleBusinessService.classifyGbpApiError(error);
    const safeHttpStatus = info.status >= 400 && info.status < 500 && info.status !== 401 ? info.status : 400;
    res.status(safeHttpStatus).json({
      success: false,
      message: info.message,
      needsGbpReconnect: Boolean(info.needsGbpReconnect),
      needsGbpApproval: info.needsGbpApproval,
      helpText: info.helpText
    });
  }
};

// @route   GET /api/gbp/posts
exports.getGbpPosts = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const workspaceId = req.query.workspaceId || 'main';
    const { user, cfg, accessToken } = await googleBusinessService.getValidAccessToken(userId, workspaceId);
    const { clean, isMain } = getWorkspaceScope(workspaceId);
    const wsDoc = !isMain ? (user?.workspaces || []).find((w) => String(w._id) === String(clean)) : null;
    const card = wsDoc?.digitalCardConfig || user?.digitalCardConfig || {};
    const savedPosts = Array.isArray(card.savedGbpPosts) ? card.savedGbpPosts : [];

    if (!accessToken || !cfg?.accountName || !cfg?.locationName) {
      return res.json({ success: true, localPosts: [], savedPosts, connected: Boolean(accessToken), hasLocation: false });
    }

    const localPosts = await googleBusinessService.listLocalPosts(accessToken, cfg.accountName, cfg.locationName);
    res.json({ success: true, localPosts, savedPosts, connected: true, hasLocation: true });
  } catch (error) {
    const info = googleBusinessService.classifyGbpApiError(error);
    res.json({ success: true, localPosts: [], savedPosts: [], connected: true, hasLocation: true, apiWarning: info });
  }
};

// @route   POST /api/gbp/posts/ai-draft
exports.generateAiGbpPostDraft = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { workspaceId = 'main', topic = '', sourceCaption = '', language = 'Hinglish' } = req.body;
    const user = await User.findById(userId).lean();
    if (!user) return res.status(404).json({ success: false, message: 'User not found.' });

    const ctx = googleBusinessService.buildBusinessContext(user, workspaceId);
    const summary = await googleBusinessService.generateAiGbpPost({
      userId,
      ctx,
      topic,
      sourceCaption,
      language
    });

    res.json({ success: true, summary, suggestedCtaUrl: ctx.website });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || 'Failed to generate AI Google Post.' });
  }
};

// @route   POST /api/gbp/posts/publish
exports.publishGbpPost = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const {
      workspaceId = 'main',
      topic = '',
      summary,
      topicType = 'STANDARD',
      mediaUrl = '',
      ctaType = 'LEARN_MORE',
      ctaUrl = ''
    } = req.body;
    if (!summary?.trim()) {
      return res.status(400).json({ success: false, message: 'Post text (summary) is required.' });
    }

    const safety = googleBusinessService.sanitizeAndValidateGbpPost(summary);
    if (!safety.allowed) {
      return res.status(400).json({
        success: false,
        blockedBySafetyGuard: true,
        safetyReasons: safety.reasons,
        message: `🛡️ GBP Anti-Ban Guard: ${safety.reasons.join(' ')}`
      });
    }

    const { user, cfg, accessToken } = await googleBusinessService.getValidAccessToken(userId, workspaceId);
    const { clean, isMain } = getWorkspaceScope(workspaceId);
    const wsDoc = !isMain ? (user?.workspaces || []).find((w) => String(w._id) === String(clean)) : null;
    const existingCard = wsDoc?.digitalCardConfig || user?.digitalCardConfig || {};
    const existingSaved = Array.isArray(existingCard.savedGbpPosts) ? existingCard.savedGbpPosts : [];

    let livePost = null;
    let googlePushWarning = null;
    let livePublished = false;

    if (accessToken && cfg?.accountName && cfg?.locationName) {
      try {
        livePost = await googleBusinessService.createLocalPost(
          accessToken,
          cfg.accountName,
          cfg.locationName,
          { summary: safety.cleanedSummary, topicType, mediaUrl, ctaType, ctaUrl }
        );
        livePublished = true;
      } catch (err) {
        googlePushWarning = googleBusinessService.classifyGbpApiError(err);
      }
    } else {
      googlePushWarning = {
        needsGbpApproval: true,
        message: 'Google GBP API Quota (Case 0-5320000042515) approval pending hone ke kaaran abhi live location sync nahi hui hai.'
      };
    }

    const savedEntry = {
      id: `gbp_post_${Date.now()}`,
      topic: String(topic || '').trim() || 'Store Update',
      topicType,
      summary: safety.cleanedSummary,
      mediaUrl: String(mediaUrl || '').trim(),
      ctaType,
      ctaUrl: String(ctaUrl || '').trim(),
      status: livePublished ? 'published' : 'queued',
      googlePostName: livePost?.name || '',
      createdAt: new Date()
    };

    const nextSaved = [savedEntry, ...existingSaved].slice(0, 25);
    if (isMain) {
      await User.updateOne({ _id: userId }, { $set: { 'digitalCardConfig.savedGbpPosts': nextSaved } });
    } else {
      await User.updateOne({ _id: userId, 'workspaces._id': clean }, { $set: { 'workspaces.$.digitalCardConfig.savedGbpPosts': nextSaved } });
    }

    res.json({
      success: true,
      livePublished,
      queued: !livePublished,
      post: livePost || savedEntry,
      savedPost: savedEntry,
      googlePushWarning,
      sanitizedWarnings: safety.warnings,
      message: livePublished
        ? (safety.warnings.length > 0
            ? 'Google Business Profile par post policy-safe clean karke live publish ho gaya! 🛡️🎉'
            : 'Google Business Profile par post live publish ho gaya! 🎉')
        : 'Post Anti-Ban check pass karke DealClose Queue me save ho gaya! ✅ (Google GBP Quota approve hote hi 1-click me live Google par publish ho jayega)'
    });
  } catch (error) {
    const info = googleBusinessService.classifyGbpApiError(error);
    const safeHttpStatus = info.status >= 400 && info.status < 500 && info.status !== 401 ? info.status : 400;
    res.status(safeHttpStatus).json({
      success: false,
      blockedBySafetyGuard: Boolean(error.blockedBySafetyGuard),
      safetyReasons: error.safetyReasons || [],
      message: info.message,
      needsGbpReconnect: Boolean(info.needsGbpReconnect),
      needsGbpApproval: info.needsGbpApproval,
      helpText: info.helpText
    });
  }
};

// @route   POST /api/gbp/auto-pilot
exports.updateGbpAutoPilot = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { workspaceId = 'main', autoSyncEnabled, autoReplyEnabled, autoPostEnabled } = req.body;
    const patch = {};
    if (typeof autoSyncEnabled === 'boolean') patch.autoSyncEnabled = autoSyncEnabled;
    if (typeof autoReplyEnabled === 'boolean') patch.autoReplyEnabled = autoReplyEnabled;
    if (typeof autoPostEnabled === 'boolean') patch.autoPostEnabled = autoPostEnabled;

    if (Object.keys(patch).length > 0) {
      await updateWorkspaceGbpConfig(userId, workspaceId, patch);
    }
    res.json({ success: true, message: 'GBP Auto-Pilot settings saved! ⚡' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @route   POST /api/gbp/auto-pilot/run-now
exports.runGbpAutoPilotNow = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { workspaceId = 'main' } = req.body;
    const result = await runWorkspaceGbpAutoPilot(userId, workspaceId, { force: true });
    res.json({
      success: true,
      summary: result.summary,
      message: result.summary?.ratingSynced
        ? `Live Sync Complete: ${result.summary.rating || '-'}★ (${result.summary.reviewCount || 0} reviews) & ${result.summary.keywordsFound || 0} SEO keywords refreshed!`
        : `GBP Audit & ${result.summary?.keywordsFound || 0} SEO keywords refreshed!`
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || 'Auto-pilot sync failed.' });
  }
};

// @route   GET /api/gbp/overview-hud
exports.getGbpOverviewHud = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const workspaceId = req.query.workspaceId || 'main';
    const { user, cfg, accessToken } = await googleBusinessService.getValidAccessToken(userId, workspaceId);
    const ctx = googleBusinessService.buildBusinessContext(user, workspaceId);

    let liveLocation = null;
    let mediaSummary = null;
    let localPosts = [];
    let reviewsSummary = null;
    let perfMetrics = null;
    let placesMatch = null;
    const warnings = [];
    const apiStatus = {
      placesApiActive: false,
      gbpInfoApiActive: false,
      gbpPerformanceApiActive: false,
      gbpReviewsPostsActive: false,
      warnings
    };

    const searchQuery = [ctx.businessName, ctx.address].filter(Boolean).join(' ').trim();

    const [placesSettled, locSettled, mediaSettled, postsSettled, reviewsSettled, perfSettled, socialCount] = await Promise.all([
      searchQuery
        ? googlePlacesService.searchGoogleBusiness(searchQuery).then((r) => r[0] || null).catch((e) => {
            warnings.push(`Places API: ${e.message}`);
            return null;
          })
        : Promise.resolve(null),
      accessToken && cfg?.locationName
        ? googleBusinessService.getLiveLocation(accessToken, cfg.locationName).then((d) => ({ ok: true, d })).catch((e) => ({ ok: false, e }))
        : Promise.resolve({ ok: false }),
      accessToken && cfg?.accountName && cfg?.locationName
        ? googleBusinessService.listLocationMedia(accessToken, cfg.accountName, cfg.locationName).then((d) => ({ ok: true, d })).catch((e) => ({ ok: false, e }))
        : Promise.resolve({ ok: false }),
      accessToken && cfg?.accountName && cfg?.locationName
        ? googleBusinessService.listLocalPosts(accessToken, cfg.accountName, cfg.locationName).then((d) => ({ ok: true, d })).catch((e) => ({ ok: false, e }))
        : Promise.resolve({ ok: false }),
      accessToken && cfg?.accountName && cfg?.locationName
        ? googleBusinessService.listReviews(accessToken, cfg.accountName, cfg.locationName).then((d) => ({ ok: true, d })).catch((e) => ({ ok: false, e }))
        : Promise.resolve({ ok: false }),
      accessToken && cfg?.locationName
        ? googleBusinessService.fetchPerformanceMetrics(accessToken, cfg.locationName, 30).then((d) => ({ ok: true, d })).catch((e) => ({ ok: false, e }))
        : Promise.resolve({ ok: false }),
      Post.countDocuments({ userId }).catch(() => 0)
    ]);

    if (placesSettled) {
      placesMatch = placesSettled;
      apiStatus.placesApiActive = placesSettled.source === 'google_places_api';
      if (placesSettled.source !== 'google_places_api') {
        const errHint = googlePlacesService.getLastPlacesLookupError?.() || 'Permission denied';
        warnings.push(`Google Places API Key (${errHint}) — abhi SerpAPI backup active hai.`);
      }
    } else if (searchQuery) {
      const errHint = googlePlacesService.getLastPlacesLookupError?.();
      if (errHint) warnings.push(`Places API: ${errHint}`);
    }
    if (locSettled?.ok) {
      liveLocation = locSettled.d;
      apiStatus.gbpInfoApiActive = true;
    } else if (locSettled?.e) {
      warnings.push(`GBP Business Info API: ${googleBusinessService.classifyGbpApiError(locSettled.e).message}`);
    }
    if (mediaSettled?.ok) {
      mediaSummary = mediaSettled.d;
      apiStatus.gbpReviewsPostsActive = true;
    }
    if (postsSettled?.ok) {
      localPosts = Array.isArray(postsSettled.d) ? postsSettled.d : [];
      apiStatus.gbpReviewsPostsActive = true;
    } else if (postsSettled?.e) {
      warnings.push(`GBP Posts/Reviews v4 API: ${googleBusinessService.classifyGbpApiError(postsSettled.e).message}`);
    }
    if (reviewsSettled?.ok) {
      reviewsSummary = reviewsSettled.d;
      apiStatus.gbpReviewsPostsActive = true;
    }
    if (perfSettled?.ok) {
      perfMetrics = perfSettled.d;
      apiStatus.gbpPerformanceApiActive = true;
    } else if (perfSettled?.e) {
      warnings.push(`GBP Performance API: ${googleBusinessService.classifyGbpApiError(perfSettled.e).message}`);
    }

    const audit = await googleBusinessService.auditProfileAndGenerateFill({
      userId,
      ctx,
      liveLocation,
      placesMatch,
      mediaSummary,
      localPostsCount: localPosts.length,
      socialPostsCount: socialCount,
      reviewsSummary,
      skipAiRewrite: true
    });

    const hud = googleBusinessService.buildRankCommandSummary({
      ctx,
      liveLocation,
      placesMatch,
      mediaSummary,
      localPosts,
      reviewsSummary,
      perfMetrics,
      audit,
      apiStatus
    });

    res.json({ success: true, data: hud });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || 'Failed to load GBP overview HUD.' });
  }
};

// @route   GET /api/gbp/phase2-insights
exports.getGbpPhase2Insights = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const workspaceId = req.query.workspaceId || 'main';
    const user = await User.findById(userId).lean();
    if (!user) return res.status(404).json({ success: false, message: 'User not found.' });

    const ctx = googleBusinessService.buildBusinessContext(user, workspaceId);
    const cityPart = googleBusinessService.extractCityAndStateFromAddress(ctx.address, user.city);
    const rawCatPart = String(ctx.category || 'Hardware Store').split(/[,&/]+/)[0].trim();
    const normalizedCat = /(store|shop|dealer|supplier|showroom|center|centre|clinic|salon|restaurant|agency)/i.test(rawCatPart)
      ? rawCatPart
      : `${rawCatPart} store`;
    const compQuery = String(req.query.query || (cityPart ? `${normalizedCat} in ${cityPart}` : normalizedCat)).trim() || ctx.businessName;

    const competitorPlaces = compQuery
      ? await googlePlacesService.searchGoogleBusiness(compQuery).catch(() => [])
      : [];

    const data = googleBusinessService.buildPhase2CompetitorsAndRank({
      ctx,
      competitorPlaces,
      keywords: ctx.seoKeywords
    });

    res.json({
      success: true,
      queryUsed: compQuery,
      competitorSource: competitorPlaces[0]?.source || 'none',
      data
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || 'Failed to load Phase 2 competitor insights.' });
  }
};

// @route   POST /api/gbp/citations
exports.saveGbpCitations = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { workspaceId = 'main', citations = [] } = req.body;
    const { clean, isMain } = getWorkspaceScope(workspaceId);
    const cleanCitations = (Array.isArray(citations) ? citations : [])
      .filter((c) => c?.key)
      .map((c) => ({
        key: String(c.key),
        name: String(c.name || c.key),
        listed: Boolean(c.listed),
        napMatched: Boolean(c.napMatched),
        profileUrl: String(c.profileUrl || '').trim()
      }));

    if (isMain) {
      await User.updateOne({ _id: userId }, { $set: { 'digitalCardConfig.citations': cleanCitations } });
    } else {
      await User.updateOne(
        { _id: userId, 'workspaces._id': clean },
        { $set: { 'workspaces.$.digitalCardConfig.citations': cleanCitations } }
      );
    }

    res.json({ success: true, citations: cleanCitations, message: 'Business Directory Citations save ho gayi! ✅' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || 'Failed to save citations.' });
  }
};

// @route   POST /api/gbp/upload-photo
exports.uploadGbpPhoto = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const workspaceId = req.body?.workspaceId || 'main';
    const photoType = String(req.body?.photoType || 'gallery').toLowerCase(); // 'logo' | 'cover' | 'gallery'
    const gbpCategory = String(req.body?.category || (photoType === 'logo' ? 'LOGO' : photoType === 'cover' ? 'COVER' : 'EXTERIOR')).toUpperCase();
    const { clean, isMain } = getWorkspaceScope(workspaceId);

    const incomingFiles = [
      ...(req.file ? [req.file] : []),
      ...(Array.isArray(req.files?.image) ? req.files.image : []),
      ...(Array.isArray(req.files?.images) ? req.files.images : [])
    ];

    let uploadedUrls = [];
    if (incomingFiles.length > 0) {
      const { uploadToCloudinary } = require('../services/cloudinaryService');
      for (const file of incomingFiles) {
        if (!file?.buffer) continue;
        if (!String(file.mimetype || '').startsWith('image/')) {
          return res.status(400).json({ success: false, message: 'Sirf image files (JPG, PNG, WEBP) allow hain.' });
        }
        const uploaded = await uploadToCloudinary(file.buffer, 'gbp_photos');
        const url = uploaded?.secure_url || uploaded?.url || '';
        if (url) uploadedUrls.push(url);
      }
    } else if (req.body?.imageUrl) {
      const rawUrl = String(req.body.imageUrl).trim();
      if (/^https?:\/\//i.test(rawUrl)) uploadedUrls.push(rawUrl);
    }

    if (uploadedUrls.length === 0) {
      return res.status(400).json({ success: false, message: 'Valid photo file ya image URL zaroori hai.' });
    }

    const userDoc = await User.findById(userId).lean();
    if (!userDoc) return res.status(404).json({ success: false, message: 'User not found.' });

    const photoEntries = uploadedUrls.map((url) => ({ url, category: gbpCategory, uploadedAt: new Date() }));

    if (isMain) {
      const setObj = {};
      if (photoType === 'logo') {
        setObj['brandKit.logoUrl'] = uploadedUrls[0];
        setObj['brandKit.logo'] = uploadedUrls[0];
        setObj['digitalCardConfig.logo'] = uploadedUrls[0];
        setObj['digitalCardConfig.avatarUrl'] = uploadedUrls[0];
      } else if (photoType === 'cover') {
        setObj['digitalCardConfig.banner'] = uploadedUrls[0];
        setObj['digitalCardConfig.coverPhoto'] = uploadedUrls[0];
        setObj['digitalCardConfig.coverUrl'] = uploadedUrls[0];
      } else if (photoType === 'gallery') {
        const existing = Array.isArray(userDoc?.digitalCardConfig?.gbpPhotos) ? userDoc.digitalCardConfig.gbpPhotos : [];
        setObj['digitalCardConfig.gbpPhotos'] = [...existing, ...photoEntries];
      }
      if (Object.keys(setObj).length > 0) {
        await User.updateOne({ _id: userId }, { $set: setObj });
      }
    } else {
      const wsDoc = (userDoc.workspaces || []).find((w) => String(w._id) === String(clean));
      const setObj = {};
      if (photoType === 'logo') {
        setObj['workspaces.$.logoUrl'] = uploadedUrls[0];
        setObj['workspaces.$.logo'] = uploadedUrls[0];
        setObj['workspaces.$.digitalCardConfig.logo'] = uploadedUrls[0];
        setObj['workspaces.$.digitalCardConfig.avatarUrl'] = uploadedUrls[0];
      } else if (photoType === 'cover') {
        setObj['workspaces.$.digitalCardConfig.banner'] = uploadedUrls[0];
        setObj['workspaces.$.digitalCardConfig.coverPhoto'] = uploadedUrls[0];
        setObj['workspaces.$.digitalCardConfig.coverUrl'] = uploadedUrls[0];
      } else if (photoType === 'gallery') {
        const existing = Array.isArray(wsDoc?.digitalCardConfig?.gbpPhotos) ? wsDoc.digitalCardConfig.gbpPhotos : [];
        setObj['workspaces.$.digitalCardConfig.gbpPhotos'] = [...existing, ...photoEntries];
      }
      if (Object.keys(setObj).length > 0) {
        await User.updateOne({ _id: userId, 'workspaces._id': clean }, { $set: setObj });
      }
    }

    let pushedToGoogleCount = 0;
    let googlePushWarning = null;
    try {
      const { cfg, accessToken } = await googleBusinessService.getValidAccessToken(userId, workspaceId);
      if (accessToken && cfg?.accountName && cfg?.locationName) {
        for (const url of uploadedUrls) {
          await googleBusinessService.createLocationMedia(accessToken, cfg.accountName, cfg.locationName, {
            sourceUrl: url,
            category: gbpCategory
          });
          pushedToGoogleCount += 1;
        }
      }
    } catch (err) {
      googlePushWarning = googleBusinessService.classifyGbpApiError(err);
    }

    res.json({
      success: true,
      url: uploadedUrls[0],
      urls: uploadedUrls,
      uploadedCount: uploadedUrls.length,
      photoType,
      pushedToGoogle: pushedToGoogleCount > 0,
      googlePushWarning,
      message: pushedToGoogleCount > 0
        ? `${uploadedUrls.length} photo(s) DealClose AI aur Google Business Profile dono par upload ho gaye! ✅`
        : `${uploadedUrls.length} photo(s) DealClose AI & Digital Card me save ho gaye! ✅ (GBP Quota approve hote hi live push bhi active ho jayega)`
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || 'Photo upload fail hua.' });
  }
};

// @route   DELETE /api/gbp/photo
exports.deleteGbpPhoto = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const workspaceId = req.body?.workspaceId || req.query?.workspaceId || 'main';
    const urlToRemove = String(req.body?.url || req.query?.url || '').trim();
    if (!urlToRemove) return res.status(400).json({ success: false, message: 'Photo URL required.' });

    const { clean, isMain } = getWorkspaceScope(workspaceId);
    const userDoc = await User.findById(userId).lean();
    if (!userDoc) return res.status(404).json({ success: false, message: 'User not found.' });

    if (isMain) {
      const existing = Array.isArray(userDoc?.digitalCardConfig?.gbpPhotos) ? userDoc.digitalCardConfig.gbpPhotos : [];
      const next = existing.filter((p) => String(p?.url || p) !== urlToRemove);
      await User.updateOne({ _id: userId }, { $set: { 'digitalCardConfig.gbpPhotos': next } });
    } else {
      const wsDoc = (userDoc.workspaces || []).find((w) => String(w._id) === String(clean));
      const existing = Array.isArray(wsDoc?.digitalCardConfig?.gbpPhotos) ? wsDoc.digitalCardConfig.gbpPhotos : [];
      const next = existing.filter((p) => String(p?.url || p) !== urlToRemove);
      await User.updateOne({ _id: userId, 'workspaces._id': clean }, { $set: { 'workspaces.$.digitalCardConfig.gbpPhotos': next } });
    }

    res.json({ success: true, message: 'Store photo hata diya gaya.' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || 'Photo delete fail hua.' });
  }
};
