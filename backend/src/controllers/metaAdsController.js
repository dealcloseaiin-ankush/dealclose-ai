const metaAdsService = require('../services/metaAdsService');
const aiService = require('../services/aiService');
const User = require('../models/userModel');
const Campaign = require('../models/campaignModel');
const Lead = require('../models/leadModel');
const Post = require('../models/postModel');
const SocialPost = require('../models/SocialPostModel');

const resolveMetaCredentials = (user, workspaceId = 'main') => {
  const workspace = workspaceId && workspaceId !== 'main'
    ? user?.workspaces?.find((w) => String(w._id) === String(workspaceId))
    : null;
  const metaCfg = workspace?.metaAdsConfig?.accessToken ? workspace.metaAdsConfig : user?.metaAdsConfig || {};
  const igCfg = workspace?.instagramConfig?.accessToken ? workspace.instagramConfig : user?.instagramConfig || {};

  return {
    accessToken: metaCfg.accessToken || user?.facebookAccessToken || igCfg.accessToken || '',
    adAccountId: metaCfg.adAccountId || user?.metaAdsConfig?.adAccountId || '',
    pageId: metaCfg.pageId || user?.metaAdsConfig?.pageId || igCfg.facebookPageId || '',
    instagramAccountId: igCfg.instagramBusinessAccountId || igCfg.instagramAccountId || '',
    pixelId: metaCfg.pixelId || user?.metaAdsConfig?.pixelId || '',
    currency: metaCfg.currency || user?.metaAdsConfig?.currency || 'INR',
  };
};

// @desc    Create a Meta Custom Audience from CRM leads
// @route   POST /api/meta-ads/create-audience
exports.createAudience = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { audienceName, description, leadStatus, workspaceId } = req.body;

    if (!audienceName || !leadStatus) {
      return res.status(400).json({ success: false, message: 'Audience Name and Lead Status are required.' });
    }

    const user = await User.findById(userId).lean();
    const { adAccountId, accessToken } = resolveMetaCredentials(user, workspaceId);

    if (!adAccountId || !accessToken) {
      return res.status(400).json({ success: false, message: 'Meta Ads account is not connected.' });
    }

    const result = await metaAdsService.createCustomAudience(adAccountId, accessToken, audienceName, description, leadStatus);
    res.status(201).json(result);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Get all connected Meta Ad Accounts
// @route   GET /api/meta-ads/accounts
exports.getAdAccounts = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const workspaceId = req.query.workspaceId || 'main';
    const user = await User.findById(userId).lean();
    const { accessToken, adAccountId, pageId, pixelId } = resolveMetaCredentials(user, workspaceId);

    const workspacesList = [
      { id: 'main', name: user?.businessName || 'Main Business', hasAdAccount: Boolean(user?.metaAdsConfig?.adAccountId), adAccountId: user?.metaAdsConfig?.adAccountId || '' },
      ...(user?.workspaces || []).map((w) => ({
        id: String(w._id),
        name: w.name,
        hasAdAccount: Boolean(w.metaAdsConfig?.adAccountId),
        adAccountId: w.metaAdsConfig?.adAccountId || ''
      }))
    ];

    if (!accessToken) {
      return res.status(200).json({ success: true, accounts: [], config: { adAccountId, pageId, pixelId }, workspaces: workspacesList });
    }

    const accounts = await metaAdsService.getAdAccounts(accessToken);
    res.status(200).json({
      success: true,
      accounts: accounts || [],
      config: { adAccountId, pageId, pixelId },
      workspaces: workspacesList,
    });
  } catch (error) {
    console.error('Meta Ad Accounts Controller Error:', error.message);
    res.status(200).json({ success: true, accounts: [], warning: error.message });
  }
};

// @desc    Get existing posts from Publisher to turn into Meta Ads
// @route   GET /api/meta-ads/posts
exports.getAvailablePostsForAds = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const workspaceId = req.query.workspaceId;

    const query = { userId };
    if (workspaceId && workspaceId !== 'all') {
      query.workspaceId = workspaceId === 'main' ? { $in: ['main', 'main_business', null] } : workspaceId;
    }

    const [posts, legacyPosts] = await Promise.all([
      Post.find(query).sort({ publishedAt: -1, createdAt: -1 }).limit(30).lean(),
      SocialPost.find(query).sort({ publishedAt: -1, createdAt: -1 }).limit(15).lean(),
    ]);

    const seenIds = new Set();
    const normalized = [];
    for (const p of [...posts, ...legacyPosts]) {
      const idStr = String(p._id);
      if (seenIds.has(idStr)) continue;
      seenIds.add(idStr);
      const mediaUrl = p.mediaUrls?.[0]?.url || p.imageUrl || '';
      const mediaType = p.mediaUrls?.[0]?.type || 'image';
      normalized.push({
        _id: idStr,
        caption: p.caption || '',
        mediaUrl,
        mediaType,
        status: p.status || 'draft',
        platforms: p.platforms || [],
        publishedAt: p.publishedAt || p.createdAt,
      });
    }

    res.status(200).json({ success: true, posts: normalized });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Conversational AI Ad Strategist (turns post + chat into complete ready-to-submit Meta Ad)
// @route   POST /api/meta-ads/ai-prepare
exports.aiPrepareAd = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { message, chatHistory = [], selectedPost = null, currentDraft = null, workspaceId = 'main', campaignId = null } = req.body;

    if (!message && !selectedPost) {
      return res.status(400).json({ success: false, message: 'Message or selected post is required.' });
    }

    const user = await User.findById(userId).lean();
    const workspace = workspaceId && workspaceId !== 'main'
      ? user?.workspaces?.find((w) => String(w._id) === String(workspaceId))
      : null;

    const businessName = workspace?.name || user?.businessName || 'My Business';
    const businessDesc = workspace?.businessDescription || user?.businessDescription || '';
    const cityHint = workspace?.address || user?.digitalCardConfig?.address || user?.city || user?.brandKit?.address || '';
    const websiteHint = workspace?.website || user?.websiteUrl || user?.brandKit?.website || '';
    const phoneHint = workspace?.phone || user?.phone || user?.brandKit?.phone || '';

    const systemPrompt = `You are DealClose AI Meta Ads Strategist — a friendly, sharp digital marketing expert talking to an Indian business owner in natural Hinglish (mix of Hindi + English).
Your job: Turn the user's selected post OR business goal into a complete, ready-to-launch Meta (Facebook & Instagram) Ad through short interactive conversation.

Business Context:
- Business Name: ${businessName}
- Description: ${businessDesc || 'Not specified'}
- City/Address: ${cityHint || 'Not specified'}
- Website: ${websiteHint || 'Not specified'}
- Phone/WhatsApp: ${phoneHint || 'Not specified'}
- Selected Post Caption: ${selectedPost?.caption || 'None selected yet'}
- Selected Post Media URL: ${selectedPost?.mediaUrl || currentDraft?.mediaUrl || 'None'}
- Current Ad Draft JSON: ${JSON.stringify(currentDraft || {})}

Instructions:
1. If user just selected a post or gave an initial instruction, immediately analyze it and pre-fill ALL ad fields (headline, primaryText, hashtags, suggested ageMin/ageMax, gender, locations, radiusKm, localOnly, interests, objective, callToAction, dailyBudgetInr).
2. HYPER-LOCAL SHOP TARGETING RULE: If this is a local shop/showroom/clinic/service business OR user asks for a nearby/5-10 km/city-only ad, set "localOnly": true, "locations": ["${cityHint ? cityHint.split(',')[0].trim() : 'Target City'}"], and "radiusKm": 5 or 10 (never default to all of India when user wants local buyers!).
3. In your conversational "reply" (2-4 crisp Hinglish lines), confirm what you prepared AND ask 1-2 quick clarifying questions if important targeting info (like exact 5 km / 10 km circle, target city/area, exact daily budget in ₹, or offer/WhatsApp number) wasn't confirmed yet.
4. Whenever the user answers or updates anything (e.g. "Sarangarh ke 5 km me 25-45 age ke log, budget 500 rakho"), update the "adDraft" accordingly and mark readyToSubmit = true once core fields (headline, primaryText, locations, dailyBudgetInr) are solid.
5. Respond ONLY with valid JSON (no markdown backticks) matching this exact structure:
{
  "reply": "Short helpful Hinglish response to user",
  "adDraft": {
    "campaignName": "Short campaign title",
    "objective": "OUTCOME_LEADS",
    "headline": "Catchy 4-8 word ad headline",
    "primaryText": "High-converting ad copy with hook + benefits + clear CTA",
    "description": "Short 1-line link description",
    "hashtags": ["#Tag1", "#Tag2", "#Tag3", "#Tag4", "#Tag5"],
    "callToAction": "LEARN_MORE",
    "destinationUrl": "${websiteHint || ''}",
    "ageMin": 21,
    "ageMax": 50,
    "gender": "All",
    "locations": ["${cityHint ? cityHint.split(',')[0].trim() : 'India'}"],
    "radiusKm": 10,
    "localOnly": ${Boolean(cityHint)},
    "interests": ["Business", "Shopping"],
    "dailyBudgetInr": 500,
    "mediaUrl": "${selectedPost?.mediaUrl || currentDraft?.mediaUrl || ''}",
    "aiExplanation": "1-2 line reason why this age, area, and hashtag mix will lower CPL and improve ROI",
    "refinementQuestions": ["Target only 5 km around my shop?", "Target 10 km around my city?", "Set ₹500/day budget"],
    "readyToSubmit": true
  }
}`;

    const historyText = (chatHistory || [])
      .slice(-6)
      .map((m) => `${m.role === 'ai' ? 'AI' : 'User'}: ${m.text}`)
      .join('\n');

    const userPrompt = `${historyText ? `Recent Conversation:\n${historyText}\n\n` : ''}Latest User Input: ${message || 'Please prepare a complete Meta Ad for my selected post with best hashtags, age group, location, and budget.'}`;

    const aiResponseObj = await aiService.generateDashboardAssistantResponse(userPrompt, systemPrompt, userId);
    const rawText = typeof aiResponseObj === 'string' ? aiResponseObj : (aiResponseObj?.content || '');
    const cleaned = rawText.replace(/```json\n?/gi, '').replace(/```\n?/g, '').trim();

    let parsed;
    try {
      parsed = JSON.parse(cleaned);
    } catch (e) {
      const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
      if (!jsonMatch) throw new Error('AI returned an invalid ad format. Please try again.');
      parsed = JSON.parse(jsonMatch[0]);
    }

    const adDraft = {
      ...(currentDraft || {}),
      ...(parsed.adDraft || {}),
      mediaUrl: parsed.adDraft?.mediaUrl || selectedPost?.mediaUrl || currentDraft?.mediaUrl || '',
      sourcePostId: selectedPost?._id || currentDraft?.sourcePostId || '',
    };

    let savedCampaign = null;
    const draftPayload = {
      userId,
      workspaceId,
      prompt: message || selectedPost?.caption || adDraft.campaignName || 'AI Ad Draft',
      mode: 'automatic',
      sourcePostId: adDraft.sourcePostId || '',
      mediaUrl: adDraft.mediaUrl || '',
      objective: adDraft.objective || 'OUTCOME_LEADS',
      dailyBudget: Number(adDraft.dailyBudgetInr) || 500,
      callToAction: adDraft.callToAction || 'LEARN_MORE',
      destinationUrl: adDraft.destinationUrl || '',
      hashtags: Array.isArray(adDraft.hashtags) ? adDraft.hashtags : [],
      targeting: {
        locations: Array.isArray(adDraft.locations) ? adDraft.locations : ['India'],
        radiusKm: adDraft.radiusKm ? Number(adDraft.radiusKm) : null,
        localOnly: Boolean(adDraft.localOnly),
        latitude: adDraft.latitude ? Number(adDraft.latitude) : null,
        longitude: adDraft.longitude ? Number(adDraft.longitude) : null,
        ageMin: Number(adDraft.ageMin) || 18,
        ageMax: Number(adDraft.ageMax) || 55,
        gender: adDraft.gender || 'All',
        interests: Array.isArray(adDraft.interests) ? adDraft.interests.join(', ') : '',
      },
      generatedAd: {
        headline: adDraft.headline,
        primaryText: adDraft.primaryText,
        description: adDraft.description,
        audience: `${(adDraft.locations || ['India']).join(', ')}${adDraft.radiusKm ? ` (${adDraft.radiusKm} km radius)` : ''} | Age ${adDraft.ageMin || 18}-${adDraft.ageMax || 55} | ${adDraft.gender || 'All'} | ${(adDraft.interests || []).join(', ')}`,
        budget: `₹${adDraft.dailyBudgetInr || 500}/day`,
        dailyBudgetInr: Number(adDraft.dailyBudgetInr) || 500,
        objective: adDraft.objective || 'OUTCOME_LEADS',
        callToAction: adDraft.callToAction || 'LEARN_MORE',
        destinationUrl: adDraft.destinationUrl || '',
        hashtags: Array.isArray(adDraft.hashtags) ? adDraft.hashtags : [],
        ageMin: Number(adDraft.ageMin) || 18,
        ageMax: Number(adDraft.ageMax) || 55,
        gender: adDraft.gender || 'All',
        locations: Array.isArray(adDraft.locations) ? adDraft.locations : ['India'],
        radiusKm: adDraft.radiusKm ? Number(adDraft.radiusKm) : null,
        localOnly: Boolean(adDraft.localOnly),
        latitude: adDraft.latitude ? Number(adDraft.latitude) : null,
        longitude: adDraft.longitude ? Number(adDraft.longitude) : null,
        interests: Array.isArray(adDraft.interests) ? adDraft.interests : [],
        aiExplanation: adDraft.aiExplanation || '',
        refinementQuestions: Array.isArray(adDraft.refinementQuestions) ? adDraft.refinementQuestions : [],
        readyToSubmit: Boolean(adDraft.readyToSubmit),
      },
    };

    if (campaignId) {
      savedCampaign = await Campaign.findOneAndUpdate(
        { _id: campaignId, userId },
        { $set: draftPayload },
        { new: true }
      );
    } else {
      savedCampaign = await Campaign.create(draftPayload);
    }

    res.status(200).json({
      success: true,
      reply: parsed.reply || 'Ad draft updated! Check preview and launch when ready.',
      adDraft,
      campaignId: savedCampaign?._id,
    });
  } catch (error) {
    console.error('AI Prepare Ad Error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    1-Click Submit & Launch Prepared Ad to Meta Ads Manager
// @route   POST /api/meta-ads/launch
exports.launchAdCampaign = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { adDraft, status = 'PAUSED', campaignId = null, workspaceId = 'main', customAudienceIds = [] } = req.body;

    if (!adDraft?.headline || !adDraft?.primaryText) {
      return res.status(400).json({ success: false, message: 'Ad headline and primary text are required.' });
    }

    const user = await User.findById(userId).lean();
    if (!user) return res.status(404).json({ success: false, message: 'User not found.' });

    const creds = resolveMetaCredentials(user, workspaceId);
    if (!creds.accessToken || !creds.adAccountId) {
      return res.status(400).json({
        success: false,
        message: 'Meta Ad Account is not connected. Please connect Meta Ads in Settings or Meta Ads Center first.',
      });
    }
    if (!creds.pageId) {
      return res.status(400).json({
        success: false,
        message: 'Facebook Page ID is missing. Connect your Facebook Page via "Connect via Facebook" or select it in Meta Ads Center.',
      });
    }

    const launchResult = await metaAdsService.launchFullMetaAdCampaign({
      adAccountId: creds.adAccountId,
      accessToken: creds.accessToken,
      pageId: creds.pageId,
      instagramAccountId: creds.instagramAccountId,
      campaignName: adDraft.campaignName || adDraft.headline,
      objective: adDraft.objective || 'OUTCOME_LEADS',
      status,
      dailyBudgetInr: adDraft.dailyBudgetInr || 500,
      headline: adDraft.headline,
      primaryText: adDraft.primaryText,
      description: adDraft.description || '',
      hashtags: adDraft.hashtags || [],
      callToAction: adDraft.callToAction || 'LEARN_MORE',
      destinationUrl: adDraft.destinationUrl || user?.websiteUrl || '',
      mediaUrl: adDraft.mediaUrl || '',
      ageMin: adDraft.ageMin || 18,
      ageMax: adDraft.ageMax || 55,
      gender: adDraft.gender || 'All',
      locations: Array.isArray(adDraft.locations) ? adDraft.locations : ['India'],
      radiusKm: adDraft.radiusKm ? Number(adDraft.radiusKm) : null,
      localOnly: Boolean(adDraft.localOnly || (adDraft.radiusKm && Number(adDraft.radiusKm) <= 25)),
      latitude: adDraft.latitude ? Number(adDraft.latitude) : null,
      longitude: adDraft.longitude ? Number(adDraft.longitude) : null,
      interests: Array.isArray(adDraft.interests) ? adDraft.interests : [],
      customAudienceIds,
    });

    const campaignUpdate = {
      adAccountId: creds.adAccountId,
      metaCampaignId: launchResult.metaCampaignId,
      metaAdSetId: launchResult.metaAdSetId,
      metaCreativeId: launchResult.metaCreativeId,
      metaAdId: launchResult.metaAdId,
      metaStatus: launchResult.metaStatus,
      status: launchResult.metaStatus === 'ACTIVE' ? 'active' : 'paused',
      dailyBudget: Number(adDraft.dailyBudgetInr) || 500,
      objective: adDraft.objective || 'OUTCOME_LEADS',
      hashtags: adDraft.hashtags || [],
      mediaUrl: adDraft.mediaUrl || '',
    };

    let campaign;
    if (campaignId) {
      campaign = await Campaign.findOneAndUpdate(
        { _id: campaignId, userId },
        { $set: campaignUpdate },
        { new: true }
      );
    } else {
      campaign = await Campaign.create({
        userId,
        workspaceId,
        prompt: adDraft.campaignName || adDraft.headline,
        mode: 'automatic',
        ...campaignUpdate,
        generatedAd: adDraft,
      });
    }

    res.status(200).json({
      success: true,
      message: `🚀 Ad launched to Meta (${launchResult.metaStatus})! Campaign ID: ${launchResult.metaCampaignId}`,
      campaign,
      metaResult: launchResult,
    });
  } catch (error) {
    console.error('❌ Meta Ad Launch Error:', error.message);
    res.status(400).json({ success: false, message: error.message });
  }
};

// @desc    Get Live Meta Insights + CRM Leads Attribution + CPL / ROAS / ROI Analytics
// @route   GET /api/meta-ads/analytics
exports.getAnalyticsAndRoi = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const workspaceId = req.query.workspaceId || 'main';
    const datePreset = req.query.datePreset || 'last_30d';

    const user = await User.findById(userId).lean();
    const creds = resolveMetaCredentials(user, workspaceId);

    const wsFilter = (!workspaceId || workspaceId === 'all')
      ? {}
      : (workspaceId === 'main'
          ? { $or: [{ workspaceId: 'main' }, { workspaceId: { $exists: false } }, { workspaceId: null }, { workspaceId: '' }] }
          : { workspaceId: String(workspaceId) });

    const [localCampaigns, crmLeads] = await Promise.all([
      Campaign.find({ userId, ...wsFilter }).sort({ createdAt: -1 }).lean(),
      Lead.find({ userId, status: { $ne: 'deleted' }, ...wsFilter }).select('status dealValue source metaCampaignId metaAdId createdAt').lean(),
    ]);

    const warmLeadsCount = crmLeads.filter((l) => ['new', 'contacted', 'interested', 'negotiating', 'warm', 'hot'].includes(l.status)).length;
    const convertedLeadsAll = crmLeads.filter((l) => l.status === 'converted');
    const metaAttributedLeadsAll = crmLeads.filter((l) => l.metaCampaignId || /meta|facebook|instagram/i.test(l.source || ''));

    let metaInsights = [];
    let insightsWarning = null;
    if (creds.adAccountId && creds.accessToken) {
      try {
        metaInsights = await metaAdsService.getCampaignInsightsAndAnalytics(creds.adAccountId, creds.accessToken, datePreset);
      } catch (err) {
        insightsWarning = err.message;
        console.warn('⚠️ [Meta Ads Analytics] Insights fetch failed:', err.message);
      }
    }

    const leadsByCampaignId = new Map();
    for (const lead of crmLeads) {
      const cid = lead.metaCampaignId || '';
      if (!cid) continue;
      if (!leadsByCampaignId.has(cid)) {
        leadsByCampaignId.set(cid, { crmLeads: 0, sales: 0, revenue: 0 });
      }
      const bucket = leadsByCampaignId.get(cid);
      bucket.crmLeads += 1;
      if (lead.status === 'converted') {
        bucket.sales += 1;
        bucket.revenue += Number(lead.dealValue || 0);
      }
    }

    const campaignRows = [];
    const seenMetaIds = new Set();

    for (const insightCamp of metaInsights) {
      seenMetaIds.add(insightCamp.metaCampaignId);
      const crmStats = leadsByCampaignId.get(insightCamp.metaCampaignId) || { crmLeads: 0, sales: 0, revenue: 0 };
      const leadsCount = Math.max(insightCamp.leadsCount, crmStats.crmLeads);
      const cpl = leadsCount > 0 ? Number((insightCamp.spend / leadsCount).toFixed(2)) : insightCamp.cpl;
      const roas = insightCamp.spend > 0 ? Number((crmStats.revenue / insightCamp.spend).toFixed(2)) : 0;
      const roiPercent = insightCamp.spend > 0
        ? Math.round(((crmStats.revenue - insightCamp.spend) / insightCamp.spend) * 100)
        : 0;

      campaignRows.push({
        id: insightCamp.metaCampaignId,
        metaCampaignId: insightCamp.metaCampaignId,
        name: insightCamp.name,
        status: insightCamp.status,
        objective: insightCamp.objective,
        dailyBudget: insightCamp.dailyBudget,
        spend: insightCamp.spend,
        impressions: insightCamp.impressions,
        reach: insightCamp.reach,
        clicks: insightCamp.clicks,
        ctr: Number(insightCamp.ctr || 0).toFixed(2),
        cpc: Number(insightCamp.cpc || 0).toFixed(2),
        leads: leadsCount,
        cpl,
        sales: crmStats.sales,
        revenue: crmStats.revenue,
        roas,
        roi: `${roiPercent >= 0 ? '+' : ''}${roiPercent}%`,
        roiPercent,
      });

      await Campaign.updateOne(
        { userId, metaCampaignId: insightCamp.metaCampaignId },
        {
          $set: {
            metaStatus: insightCamp.status,
            metrics: {
              spend: insightCamp.spend,
              impressions: insightCamp.impressions,
              reach: insightCamp.reach,
              clicks: insightCamp.clicks,
              ctr: insightCamp.ctr,
              cpc: insightCamp.cpc,
              cpm: insightCamp.cpm,
              leadsCount,
              cpl,
              conversions: crmStats.sales,
              revenue: crmStats.revenue,
              roiPercent,
              roas,
              lastSyncedAt: new Date(),
            },
          },
        }
      ).catch(() => {});
    }

    for (const local of localCampaigns) {
      if (local.metaCampaignId && seenMetaIds.has(local.metaCampaignId)) continue;
      const m = local.metrics || {};
      const roiPercent = Number(m.roiPercent || 0);
      campaignRows.push({
        id: String(local._id),
        metaCampaignId: local.metaCampaignId || '',
        name: local.generatedAd?.headline || local.prompt?.slice(0, 40) || 'Draft Campaign',
        status: local.metaStatus || local.status?.toUpperCase() || 'DRAFT',
        objective: local.objective || 'OUTCOME_LEADS',
        dailyBudget: local.dailyBudget || 500,
        spend: Number(m.spend || 0),
        impressions: Number(m.impressions || 0),
        reach: Number(m.reach || 0),
        clicks: Number(m.clicks || 0),
        ctr: Number(m.ctr || 0).toFixed(2),
        cpc: Number(m.cpc || 0).toFixed(2),
        leads: Number(m.leadsCount || 0),
        cpl: Number(m.cpl || 0),
        sales: Number(m.conversions || 0),
        revenue: Number(m.revenue || 0),
        roas: Number(m.roas || 0),
        roi: `${roiPercent >= 0 ? '+' : ''}${roiPercent}%`,
        roiPercent,
      });
    }

    const totalSpend = campaignRows.reduce((s, c) => s + Number(c.spend || 0), 0);
    const totalImpressions = campaignRows.reduce((s, c) => s + Number(c.impressions || 0), 0);
    const totalClicks = campaignRows.reduce((s, c) => s + Number(c.clicks || 0), 0);
    const metaTotalLeads = campaignRows.reduce((s, c) => s + Number(c.leads || 0), 0);
    const totalLeads = Math.max(metaTotalLeads, metaAttributedLeadsAll.length);
    const totalSales = Math.max(
      campaignRows.reduce((s, c) => s + Number(c.sales || 0), 0),
      convertedLeadsAll.filter((l) => l.metaCampaignId || /meta|facebook|instagram/i.test(l.source || '')).length
    );
    const totalRevenue = campaignRows.reduce((s, c) => s + Number(c.revenue || 0), 0) ||
      convertedLeadsAll.filter((l) => l.metaCampaignId || /meta|facebook|instagram/i.test(l.source || '')).reduce((s, l) => s + Number(l.dealValue || 0), 0);

    const costPerLead = totalLeads > 0 ? Number((totalSpend / totalLeads).toFixed(2)) : 0;
    const costPerSale = totalSales > 0 ? Number((totalSpend / totalSales).toFixed(2)) : 0;
    const roas = totalSpend > 0 ? Number((totalRevenue / totalSpend).toFixed(2)) : 0;
    const overallRoiPercent = totalSpend > 0 ? Math.round(((totalRevenue - totalSpend) / totalSpend) * 100) : 0;
    const ctr = totalImpressions > 0 ? Number(((totalClicks / totalImpressions) * 100).toFixed(2)) : 0;

    res.status(200).json({
      success: true,
      metaConnected: Boolean(creds.accessToken && creds.adAccountId),
      config: {
        adAccountId: creds.adAccountId,
        pageId: creds.pageId,
        pixelId: creds.pixelId,
        currency: creds.currency,
      },
      insightsWarning,
      analytics: {
        adSpend: totalSpend,
        impressions: totalImpressions,
        clicks: totalClicks,
        ctr,
        leads: totalLeads,
        sales: totalSales,
        revenue: totalRevenue,
        costPerLead,
        costPerSale,
        roas,
        roiPercent: overallRoiPercent,
        warmLeadsCount,
        convertedLeadsCount: convertedLeadsAll.length,
        campaigns: campaignRows,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Pull Leads from Meta Lead Ads Forms & Sync to CRM + CAPI
// @route   POST /api/meta-ads/sync-leads
exports.syncMetaLeads = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const user = await User.findById(userId).lean();
    const creds = resolveMetaCredentials(user, req.body?.workspaceId);

    if (!creds.pageId || !creds.accessToken) {
      return res.status(400).json({
        success: false,
        message: 'Facebook Page ID and Meta Access Token are required to sync Meta Lead Ads.',
      });
    }

    const rawLeads = await metaAdsService.fetchPageLeadgenLeads(creds.pageId, creds.accessToken);
    let importedCount = 0;

    for (const item of rawLeads) {
      const fieldsMap = {};
      for (const f of item.field_data || []) {
        fieldsMap[String(f.name || '').toLowerCase()] = Array.isArray(f.values) ? f.values[0] : '';
      }
      const phone = (fieldsMap.phone_number || fieldsMap.phone || fieldsMap.mobile || '').replace(/\D/g, '');
      const email = fieldsMap.email || '';
      const name = fieldsMap.full_name || fieldsMap.name || fieldsMap.first_name || `Meta Lead ${item.id?.slice(-4) || ''}`;
      if (!phone && !email) continue;

      const existing = await Lead.findOne({
        userId,
        $or: [
          { metaLeadgenId: item.id },
          ...(phone ? [{ phoneNumber: phone }] : []),
        ],
      });

      if (existing) {
        if (!existing.metaCampaignId && item.campaign_id) {
          existing.metaCampaignId = item.campaign_id;
          existing.metaAdId = item.ad_id || '';
          existing.metaLeadgenId = item.id;
          await existing.save();
        }
        continue;
      }

      await Lead.create({
        userId,
        name,
        phoneNumber: phone || `META_${item.id}`,
        email,
        source: `Meta Lead Ad${item.campaign_name ? ` (${item.campaign_name})` : ''}`,
        status: 'new',
        metaAdId: item.ad_id || '',
        metaCampaignId: item.campaign_id || '',
        metaCampaignName: item.campaign_name || '',
        metaAdSetId: item.adset_id || '',
        metaLeadgenId: item.id,
        metaFormId: item.formId || '',
        createdBy: userId,
        timeline: [{
          eventType: 'Meta Lead Ad Synced',
          description: `Captured from form "${item.formName || item.formId}" (Campaign: ${item.campaign_name || item.campaign_id || 'N/A'})`,
          timestamp: new Date(item.created_time || Date.now()),
        }],
      });
      importedCount += 1;

      if (creds.pixelId && phone) {
        metaAdsService.sendConversionEvent(creds.pixelId, creds.accessToken, phone, 'Lead').catch(() => {});
      }
    }

    res.status(200).json({
      success: true,
      importedCount,
      totalFetched: rawLeads.length,
      message: importedCount > 0
        ? `✅ Synced ${importedCount} new lead(s) from Meta Ads into CRM!`
        : `Checked ${rawLeads.length} Meta lead(s) — all already in CRM.`,
    });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

// @desc    Create Lookalike Audience from Converted CRM Leads
// @route   POST /api/meta-ads/lookalike
exports.createLookalike = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { sourceAudienceId, leadStatus = 'converted', ratio = 0.01, country = 'IN', audienceName } = req.body;

    const user = await User.findById(userId).lean();
    const creds = resolveMetaCredentials(user, req.body?.workspaceId);

    if (!creds.adAccountId || !creds.accessToken) {
      return res.status(400).json({ success: false, message: 'Meta Ads account is not connected.' });
    }

    let seedId = sourceAudienceId;
    if (!seedId) {
      const seedRes = await metaAdsService.createCustomAudience(
        creds.adAccountId,
        creds.accessToken,
        `DealClose Seed (${leadStatus}) - ${new Date().toLocaleDateString('en-IN')}`,
        `CRM ${leadStatus} leads seed for Lookalike`,
        leadStatus
      );
      seedId = seedRes.audienceId;
    }

    const lalRes = await metaAdsService.createLookalikeAudience(
      creds.adAccountId,
      creds.accessToken,
      seedId,
      audienceName || `DealClose Lookalike (${Math.round(Number(ratio) * 100)}%)`,
      country,
      ratio
    );

    res.status(201).json({
      success: true,
      seedAudienceId: seedId,
      lookalikeAudienceId: lalRes.audienceId,
      message: `🎯 Lookalike Audience created successfully (${lalRes.audienceId})!`,
    });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};