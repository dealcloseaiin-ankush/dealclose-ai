const cron = require('node-cron');
const User = require('../models/userModel');
const Lead = require('../models/leadModel');
const Message = require('../models/messageModel');
const TrackingActivity = require('../models/trackingModel');
const SocialPost = require('../models/SocialPostModel');
const whatsappService = require('./whatsappService');

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const normalizeIndianPhone = (raw = '') => {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  return digits.length >= 10 ? `91${digits.slice(-10)}` : '';
};

const daysBetween = (dateVal, now = Date.now()) => {
  if (!dateVal) return 999;
  const ts = new Date(dateVal).getTime();
  if (Number.isNaN(ts)) return 999;
  return Math.max(0, Math.floor((now - ts) / MS_PER_DAY));
};

const aggregateCountsByUser = (Model, matchQuery) =>
  Model.aggregate([
    { $match: matchQuery },
    {
      $group: {
        _id: '$userId',
        count: { $sum: 1 },
        latestAt: { $max: '$createdAt' }
      }
    }
  ]);

/**
 * Computes System 1 Founder Growth & Merchant Health Radar:
 * 6-step onboarding drop-off funnel, per-merchant 0-100 health score,
 * churn risk reasons, recommended nudges, and category benchmarks.
 */
exports.computeMerchantHealthAndFunnel = async () => {
  const now = Date.now();
  const sevenDaysAgo = new Date(now - 7 * MS_PER_DAY);

  const [
    users,
    leadsAll,
    leads7d,
    msgs7d,
    postsAll,
    appEvents7d
  ] = await Promise.all([
    User.find({ role: { $ne: 'staff' } })
      .select(
        'fullName email businessName category productCategories ownerPhone phone city area createdAt updatedAt lastActiveAt walletBalance freeAiTokens totalAiTokensUsed isPremium role instagramConfig whatsappConfig gbpConfig digitalCardConfig growthRadarMeta'
      )
      .sort({ createdAt: -1 })
      .lean(),
    aggregateCountsByUser(Lead, { status: { $ne: 'deleted' } }),
    aggregateCountsByUser(Lead, { status: { $ne: 'deleted' }, createdAt: { $gte: sevenDaysAgo } }),
    aggregateCountsByUser(Message, { createdAt: { $gte: sevenDaysAgo } }),
    aggregateCountsByUser(SocialPost, {}),
    aggregateCountsByUser(TrackingActivity, { createdAt: { $gte: sevenDaysAgo } })
  ]);

  const toMap = (rows) => {
    const m = new Map();
    (rows || []).forEach((r) => {
      if (r?._id) m.set(String(r._id), { count: r.count || 0, latestAt: r.latestAt || null });
    });
    return m;
  };

  const leadsAllMap = toMap(leadsAll);
  const leads7dMap = toMap(leads7d);
  const msgs7dMap = toMap(msgs7d);
  const postsAllMap = toMap(postsAll);
  const events7dMap = toMap(appEvents7d);

  const funnelCounts = {
    signedUp: 0,
    shopIdentity: 0,
    businessBrain: 0,
    gbpLinked: 0,
    metaConnected: 0,
    liveValue: 0
  };

  const categoryStatsMap = new Map();
  const merchants = [];

  for (const u of users || []) {
    const uid = String(u._id);
    const totalLeads = leadsAllMap.get(uid)?.count || 0;
    const recentLeads = leads7dMap.get(uid)?.count || 0;
    const recentMsgs = msgs7dMap.get(uid)?.count || 0;
    const totalPosts = postsAllMap.get(uid)?.count || 0;
    const recentEvents = events7dMap.get(uid)?.count || 0;

    const latestActivityCandidates = [
      u.lastActiveAt,
      leads7dMap.get(uid)?.latestAt,
      msgs7dMap.get(uid)?.latestAt,
      events7dMap.get(uid)?.latestAt,
      u.updatedAt,
      u.createdAt
    ].filter(Boolean);
    const lastActiveDate = latestActivityCandidates
      .map((d) => new Date(d).getTime())
      .filter((t) => !Number.isNaN(t))
      .sort((a, b) => b - a)[0] || new Date(u.createdAt || now).getTime();

    const inactiveDays = daysBetween(lastActiveDate, now);
    const hasShopIdentity = Boolean((u.businessName || '').trim() && (u.ownerPhone || u.phone || '').replace(/\D/g, '').length >= 10);
    const hasProducts = Array.isArray(u.digitalCardConfig?.products) && u.digitalCardConfig.products.length > 0;
    const hasBusinessBrain = Boolean((u.category || '').trim() && (hasProducts || (u.productCategories || []).length > 1));
    const hasGbpLinked = Boolean(u.digitalCardConfig?.googlePlaceId || u.digitalCardConfig?.mapsUrl || u.gbpConfig?.accessToken);
    const hasMetaConnected = Boolean(u.instagramConfig?.accessToken);
    const hasWhatsappConnected = Boolean(u.whatsappConfig?.accessToken);
    const hasLiveValue = totalLeads > 0 || recentMsgs > 0 || totalPosts > 0 || (u.digitalCardConfig?.totalViews || 0) > 2;

    funnelCounts.signedUp += 1;
    if (hasShopIdentity) funnelCounts.shopIdentity += 1;
    if (hasBusinessBrain) funnelCounts.businessBrain += 1;
    if (hasGbpLinked) funnelCounts.gbpLinked += 1;
    if (hasMetaConnected) funnelCounts.metaConnected += 1;
    if (hasLiveValue) funnelCounts.liveValue += 1;

    // Health Score (0-100)
    let setupPts = 0;
    if (hasShopIdentity) setupPts += 10;
    if (hasBusinessBrain) setupPts += 10;
    if (hasGbpLinked) setupPts += 5;
    if (hasMetaConnected) setupPts += 5;

    let activityPts = 0;
    if (inactiveDays <= 2) activityPts += 15;
    else if (inactiveDays <= 6) activityPts += 8;
    if (recentMsgs > 0) activityPts += 10;
    if (recentLeads > 0 || recentEvents > 0) activityPts += 10;

    let channelPts = 0;
    if (hasMetaConnected) channelPts += 10;
    if (hasWhatsappConnected) channelPts += 5;
    if (hasGbpLinked) channelPts += 5;

    let creditPts = 0;
    if ((u.walletBalance || 0) > 0 || (u.freeAiTokens ?? 50000) > 5000 || u.isPremium) creditPts += 15;
    else if ((u.freeAiTokens || 0) > 0) creditPts += 7;

    const healthScore = Math.min(100, setupPts + activityPts + channelPts + creditPts);

    const riskReasons = [];
    if (!hasShopIdentity) riskReasons.push('Shop & Phone Incomplete');
    if (!hasBusinessBrain) riskReasons.push('Business Brain Empty');
    if (!hasMetaConnected) riskReasons.push('Meta IG/FB Not Connected');
    if (!hasGbpLinked) riskReasons.push('Google Maps Not Linked');
    if (inactiveDays >= 7) riskReasons.push(`Inactive ${inactiveDays}d`);
    if (totalLeads === 0 && daysBetween(u.createdAt, now) >= 2) riskReasons.push('0 Leads Yet');
    if ((u.walletBalance || 0) <= 0 && (u.freeAiTokens ?? 50000) < 2000 && !u.isPremium) {
      riskReasons.push('Low Credits');
    }

    let segment = 'power_user';
    if (healthScore < 40 || inactiveDays >= 7) segment = 'at_risk';
    else if (healthScore < 70 || !hasMetaConnected) segment = 'needs_guidance';

    let recommendedAction = 'Weekly AI ROI Digest bhejein & Growth Maintain karein';
    if (!hasShopIdentity || !hasBusinessBrain) {
      recommendedAction = 'Step 1-2 Onboarding Nudge bhejein (Business Brain complete karein)';
    } else if (!hasMetaConnected) {
      recommendedAction = 'Facebook/Instagram Connect guide bhejein (Auto-DM start hoga)';
    } else if (!hasGbpLinked) {
      recommendedAction = 'Google Business Maps Pin 1-tap connect reminder bhejein';
    } else if (inactiveDays >= 7) {
      recommendedAction = 'Win-Back check-in message + Free AI Post prompt bhejein';
    }

    const cardViews = u.digitalCardConfig?.totalViews || 0;
    const primaryCat = String(u.category || 'Uncategorized').split(/[•,]/)[0].trim() || 'Uncategorized';
    if (!categoryStatsMap.has(primaryCat)) {
      categoryStatsMap.set(primaryCat, { category: primaryCat, total: 0, totalScore: 0, liveValueCount: 0 });
    }
    const catRow = categoryStatsMap.get(primaryCat);
    catRow.total += 1;
    catRow.totalScore += healthScore;
    if (hasLiveValue) catRow.liveValueCount += 1;

    merchants.push({
      userId: uid,
      fullName: u.fullName || 'Owner',
      businessName: u.businessName || 'New Store',
      email: u.email,
      phone: u.ownerPhone || u.phone || '',
      city: u.city || '',
      category: primaryCat,
      healthScore,
      segment,
      inactiveDays,
      lastActiveAt: new Date(lastActiveDate).toISOString(),
      createdAt: u.createdAt,
      metrics7d: {
        leads: recentLeads,
        totalLeads,
        messages: recentMsgs,
        posts: totalPosts,
        cardViews
      },
      onboarding: {
        shopIdentity: hasShopIdentity,
        businessBrain: hasBusinessBrain,
        gbpLinked: hasGbpLinked,
        metaConnected: hasMetaConnected,
        whatsappConnected: hasWhatsappConnected,
        liveValue: hasLiveValue
      },
      riskReasons,
      recommendedAction,
      lastWeeklyDigestAt: u.growthRadarMeta?.lastWeeklyDigestAt || null,
      lastAtRiskNudgeAt: u.growthRadarMeta?.lastAtRiskNudgeAt || null
    });
  }

  const total = Math.max(1, funnelCounts.signedUp);
  const funnelStages = [
    { key: 'signedUp', label: '1. Signed Up', count: funnelCounts.signedUp, pct: 100 },
    { key: 'shopIdentity', label: '2. Shop & Phone', count: funnelCounts.shopIdentity, pct: Math.round((funnelCounts.shopIdentity / total) * 100) },
    { key: 'businessBrain', label: '3. Business Brain', count: funnelCounts.businessBrain, pct: Math.round((funnelCounts.businessBrain / total) * 100) },
    { key: 'gbpLinked', label: '4. Google Maps', count: funnelCounts.gbpLinked, pct: Math.round((funnelCounts.gbpLinked / total) * 100) },
    { key: 'metaConnected', label: '5. Meta IG / FB', count: funnelCounts.metaConnected, pct: Math.round((funnelCounts.metaConnected / total) * 100) },
    { key: 'liveValue', label: '6. First Live Value', count: funnelCounts.liveValue, pct: Math.round((funnelCounts.liveValue / total) * 100) }
  ];

  const categoryBenchmarks = Array.from(categoryStatsMap.values())
    .map((c) => ({
      category: c.category,
      businesses: c.total,
      avgHealthScore: Math.round(c.totalScore / Math.max(1, c.total)),
      activationPct: Math.round((c.liveValueCount / Math.max(1, c.total)) * 100)
    }))
    .sort((a, b) => b.businesses - a.businesses)
    .slice(0, 8);

  const summary = {
    totalMerchants: merchants.length,
    powerUsers: merchants.filter((m) => m.segment === 'power_user').length,
    needsGuidance: merchants.filter((m) => m.segment === 'needs_guidance').length,
    atRisk: merchants.filter((m) => m.segment === 'at_risk').length,
    avgHealthScore: merchants.length
      ? Math.round(merchants.reduce((acc, m) => acc + m.healthScore, 0) / merchants.length)
      : 0
  };

  return {
    summary,
    funnelStages,
    categoryBenchmarks,
    merchants: merchants.sort((a, b) => a.healthScore - b.healthScore)
  };
};

exports.buildWeeklyRoiDigestText = (merchant) => {
  const leads7d = merchant.metrics7d?.leads || 0;
  const msgs7d = merchant.metrics7d?.messages || 0;
  const cardViews = merchant.metrics7d?.cardViews || 0;
  const hoursSaved = Math.max(1, Math.round((msgs7d * 3 + leads7d * 5) / 60));

  let nextTip = 'Agle hafte 2 naye Festival / Product Reels schedule karein.';
  if (!merchant.onboarding?.metaConnected) {
    nextTip = 'Step 4 me apna Instagram / Facebook link karein — Auto Comment-DM se leads double hongi!';
  } else if (!merchant.onboarding?.gbpLinked) {
    nextTip = 'Google Business Pin link karein taaki local Maps search me top par dikhein.';
  }

  return [
    `📊 *DealClose AI Weekly Growth Report — ${merchant.businessName}*`,
    '',
    `Namaste ${merchant.fullName || 'Partner'} 🙏`,
    'Pichle 7 din me aapke AI hub ne kya kaam kiya:',
    `• 💬 Messages Handled: *${msgs7d}*`,
    `• 🎯 New Leads Captured: *${leads7d}* (Total: ${merchant.metrics7d?.totalLeads || 0})`,
    `• 🪪 Digital Card Views: *${cardViews}*`,
    `• ⏱️ Time Saved: *~${hoursSaved} ghante*`,
    '',
    `🚀 *Next Best Step:* ${nextTip}`,
    '👉 Open Dashboard: https://dealcloseai.in/onboarding'
  ].join('\n');
};

exports.buildAtRiskNudgeText = (merchant) => {
  const firstReason = merchant.riskReasons?.[0] || 'Setup incomplete';
  return [
    `👋 Namaste *${merchant.fullName || 'Partner'}* (${merchant.businessName})!`,
    '',
    `Humne dekha aapke DealClose AI account me *${firstReason}* pending hai.`,
    `👉 *Recommended:* ${merchant.recommendedAction}`,
    '',
    'Bas 30 second me setup poora karein taaki AI khud aapke liye leads aur WhatsApp replies bhej sake:',
    '🔗 https://dealcloseai.in/onboarding',
    '',
    'Koi madad chahiye ho to isi message par reply karein!'
  ].join('\n');
};

const resolvePlatformWhatsappCreds = async (adminUserId) => {
  if (process.env.SYSTEM_META_TOKEN && process.env.SYSTEM_PHONE_ID) {
    return {
      accessToken: process.env.SYSTEM_META_TOKEN,
      phoneNumberId: process.env.SYSTEM_PHONE_ID
    };
  }
  if (adminUserId) {
    const admin = await User.findById(adminUserId).select('whatsappConfig').lean();
    if (admin?.whatsappConfig?.accessToken && admin?.whatsappConfig?.phoneNumberId) {
      return {
        accessToken: admin.whatsappConfig.accessToken,
        phoneNumberId: admin.whatsappConfig.phoneNumberId
      };
    }
  }
  return null;
};

exports.dispatchFounderMessage = async ({ adminUserId, merchant, messageText, eventName = 'at_risk_nudge_sent' }) => {
  const toPhone = normalizeIndianPhone(merchant.phone);
  if (!toPhone) {
    return { sentViaApi: false, reason: 'Merchant phone missing', waMeUrl: '', messageText };
  }

  const waMeUrl = `https://wa.me/${toPhone}?text=${encodeURIComponent(messageText)}`;
  const creds = await resolvePlatformWhatsappCreds(adminUserId);
  let sentViaApi = false;
  let apiError = null;

  if (creds) {
    try {
      await whatsappService.sendTextMessage(creds.accessToken, creds.phoneNumberId, toPhone, messageText);
      sentViaApi = true;
    } catch (err) {
      apiError = err?.response?.data?.error?.message || err.message;
    }
  }

  const now = new Date();
  const updateSet = eventName === 'weekly_roi_digest_sent'
    ? { 'growthRadarMeta.lastWeeklyDigestAt': now }
    : { 'growthRadarMeta.lastAtRiskNudgeAt': now };

  await Promise.all([
    User.updateOne(
      { _id: merchant.userId },
      {
        $set: updateSet,
        ...(eventName === 'weekly_roi_digest_sent' ? { $inc: { 'growthRadarMeta.digestCount': 1 } } : {})
      }
    ),
    TrackingActivity.create({
      userId: merchant.userId,
      event: eventName,
      pageUrl: '/super-admin',
      metadata: { sentViaApi, toPhone, apiError }
    })
  ]);

  return { sentViaApi, apiError, waMeUrl, toPhone, messageText };
};

let growthCronScheduled = false;
exports.scheduleGrowthRadarJob = () => {
  if (growthCronScheduled) return;
  growthCronScheduled = true;

  // Run every Sunday at 10:00 AM IST (04:30 UTC)
  cron.schedule('30 4 * * 0', async () => {
    try {
      const creds = await resolvePlatformWhatsappCreds(null);
      if (!creds) return; // Silently skip automatic digest when system WA API env is not configured

      const radar = await exports.computeMerchantHealthAndFunnel();
      const fiveDaysAgo = Date.now() - 5 * MS_PER_DAY;
      let sent = 0;

      for (const m of radar.merchants) {
        if (!m.phone) continue;
        if (m.lastWeeklyDigestAt && new Date(m.lastWeeklyDigestAt).getTime() > fiveDaysAgo) continue;
        const text = exports.buildWeeklyRoiDigestText(m);
        const res = await exports.dispatchFounderMessage({
          adminUserId: null,
          merchant: m,
          messageText: text,
          eventName: 'weekly_roi_digest_sent'
        });
        if (res.sentViaApi) sent += 1;
      }

      console.log(`📊 [Growth Radar Cron] Weekly ROI Digest run complete (${sent} sent via WhatsApp API).`);
    } catch (err) {
      console.error('❌ [Growth Radar Cron Error]:', err.message);
    }
  });
};
