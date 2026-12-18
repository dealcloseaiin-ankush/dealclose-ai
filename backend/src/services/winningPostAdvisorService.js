const User = require('../models/userModel');
const Post = require('../models/postModel');
const SocialPost = require('../models/SocialPostModel');
const PostAnalysis = require('../models/PostAnalysisModel');
const Message = require('../models/messageModel');
const Lead = require('../models/leadModel');
const CreditParty = require('../models/CreditPartyModel');
const UdharBill = require('../models/UdharBillModel');
const aiService = require('./aiService');

const extractJsonBlock = (text = '') => {
  const cleaned = String(text || '').trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : cleaned;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) return null;
  try {
    return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
  } catch (e) {
    return null;
  }
};

const extractPostTagMediaId = (tags = []) => {
  if (!Array.isArray(tags)) return null;
  for (const t of tags) {
    const m = String(t || '').match(/^post_(.+)$/);
    if (m && m[1]) return m[1];
  }
  return null;
};

const buildDeterministicAdvisor = ({ businessName, city, topProduct, topWinner }) => {
  const loc = city || 'aapke shahar';
  const prod = topProduct || 'best-selling product';
  const hookTopic = topWinner?.caption
    ? topWinner.caption.split('\n')[0].slice(0, 60)
    : `${prod} ki live quality & rate comparison`;

  return {
    winningPatternSummary: topWinner
      ? `Aapka top post ("${hookTopic}...") sabse zyada effective raha (${topWinner.dmsTriggered} Auto-DMs, ${topWinner.hotLeads} Hot Leads, ₹${Number(topWinner.attributedRevenue || 0).toLocaleString('en-IN')} revenue). Customer direct rate + real shop trust pasand kar rahe hain.`
      : `${businessName} ke liye price clarity + local ${loc} trust wale Reels aur direct Comment-to-DM offers sabse fast leads laate hain.`,
    nextWeekPosts: [
      {
        format: 'Reel (15-20s)',
        title: `${prod} Price vs Quality Truth`,
        hook: `"${loc} me ${prod} lene se pehle ye 15 sec zaroor dekhein!"`,
        caption: `🔥 ${prod} ka aaj ka best rate aur real demo at *${businessName}* (${loc})!\n✅ 100% genuine quality & fast delivery.\n👇 Comment "PRICE" aur turant apne WhatsApp/DM me rate list paayein!`,
        ctaKeyword: 'PRICE'
      },
      {
        format: 'Before / After Showcase',
        title: `Real Customer Order Dispatch`,
        hook: `"Aaj ${businessName} se gaya ek aur bulk customer order 📦"`,
        caption: `🙏 Thank you ${loc}! Aaj ek aur happy customer ka ${prod} order dispatch hua.\n🎁 Is hafte special offer ke liye comment karein "OFFER" ya store visit karein!`,
        ctaKeyword: 'OFFER'
      },
      {
        format: 'Carousel / Offer Post',
        title: `Top 3 Best-Sellers Combo Deal`,
        hook: `"Top 3 items jo iss hafte sabse zyada bik rahe hain!"`,
        caption: `⭐ ${businessName} ke top-selling items par limited-time combo deal!\n📍 Location & full catalog ke liye comment karein "CATALOG"`,
        ctaKeyword: 'CATALOG'
      }
    ],
    nextWeekMetaAds: [
      {
        headline: `${businessName} — ${prod} Best Rate in ${loc}`,
        primaryText: `${loc} ke andar ${prod} chahiye? Seedha ${businessName} se best rate + warranty ke sath paayein. Abhi WhatsApp par rate list mangwayein!`,
        recommendedRadiusKm: 10,
        targetCity: loc,
        cta: 'Send WhatsApp Message'
      },
      {
        headline: `Limited Offer: Visit ${businessName} Today`,
        primaryText: `Sirf ${loc} aur 5km aas-paas ke customers ke liye special discount pass! Shop visit ya home delivery ke liye abhi message karein.`,
        recommendedRadiusKm: 5,
        targetCity: loc,
        cta: 'Get Offer'
      }
    ]
  };
};

exports.analyzeWinningPostsAndAdvise = async (userId, workspaceId = 'main', { includeAi = true } = {}) => {
  const postFilter = { userId, isDeleted: { $ne: true } };
  const socialFilter = { userId };
  const msgFilter = { userId, tags: { $elemMatch: { $regex: /^post_/ } } };
  if (workspaceId && workspaceId !== 'main') {
    postFilter.workspaceId = workspaceId;
    socialFilter.workspaceId = workspaceId;
    msgFilter.workspaceId = workspaceId;
  }

  const [user, posts, socialPosts, postAnalyses, taggedMessages, leads, creditParties, billStats] = await Promise.all([
    User.findById(userId).select('businessName category city area productCategories digitalCardConfig workspaces').lean(),
    Post.find(postFilter).sort({ publishedAt: -1, createdAt: -1 }).limit(40).lean(),
    SocialPost.find(socialFilter).sort({ publishedAt: -1, createdAt: -1 }).limit(30).lean(),
    PostAnalysis.find({ userId }).sort({ createdAt: -1 }).limit(20).lean(),
    Message.find(msgFilter).select('customerPhone direction tags channel messageText createdAt').sort({ createdAt: -1 }).limit(500).lean(),
    Lead.find({ userId, status: { $ne: 'deleted' } }).select('phoneNumber status crmStage dealValue source platform tags').lean(),
    CreditParty.find({ userId }).select('phone').lean(),
    UdharBill.aggregate([
      { $match: { userId } },
      { $group: { _id: '$partyId', billCount: { $sum: 1 }, totalSpent: { $sum: '$totalAmount' } } }
    ])
  ]);

  // Index bills by phone (last 10 digits)
  const billByParty = new Map();
  (billStats || []).forEach((b) => {
    if (b?._id) billByParty.set(String(b._id), b);
  });
  const billByPhone = new Map();
  (creditParties || []).forEach((p) => {
    const ph = String(p.phone || '').replace(/\D/g, '').slice(-10);
    if (ph) {
      const b = billByParty.get(String(p._id));
      if (b) billByPhone.set(ph, b);
    }
  });

  // Index leads by customer key (last 10 digits OR IG_...)
  const leadByKey = new Map();
  (leads || []).forEach((l) => {
    const raw = String(l.phoneNumber || '').trim();
    if (!raw) return;
    const key = raw.startsWith('IG_') ? raw : raw.replace(/\D/g, '').slice(-10);
    if (key) leadByKey.set(key, l);
  });

  // Aggregate Message -> Post mediaId attribution
  const postTouchMap = new Map(); // mediaId -> { comments, dms, uniqueSenders: Set }
  for (const m of taggedMessages || []) {
    const mediaId = extractPostTagMediaId(m.tags);
    if (!mediaId) continue;
    if (!postTouchMap.has(mediaId)) {
      postTouchMap.set(mediaId, { comments: 0, dms: 0, uniqueSenders: new Set() });
    }
    const bucket = postTouchMap.get(mediaId);
    if (m.channel === 'instagram_comment') bucket.comments += 1;
    if (m.channel === 'instagram_dm' || m.direction === 'outgoing') bucket.dms += 1;
    if (m.customerPhone) bucket.uniqueSenders.add(String(m.customerPhone));
  }

  const analysisByPostId = new Map();
  (postAnalyses || []).forEach((a) => {
    if (a?.postId) analysisByPostId.set(String(a.postId), a);
  });

  // Merge Post & SocialPost without duplicates
  const seenExternalIds = new Set();
  const unifiedPosts = [];

  const addUnified = (p) => {
    const igId = String(p.platformPostIds?.instagram || p._id || '');
    if (!igId || seenExternalIds.has(igId)) return;
    seenExternalIds.add(igId);

    const touch = postTouchMap.get(String(p.platformPostIds?.instagram || '')) || { comments: 0, dms: 0, uniqueSenders: new Set() };
    const savedAnalysis = analysisByPostId.get(String(p.platformPostIds?.instagram || ''));

    let hotLeads = 0;
    let convertedBills = 0;
    let attributedRevenue = 0;

    for (const sender of touch.uniqueSenders) {
      const senderKey = sender.startsWith('IG_') ? sender : sender.replace(/\D/g, '').slice(-10);
      const matchedLead = leadByKey.get(senderKey);
      if (matchedLead) {
        const st = String(matchedLead.status || matchedLead.crmStage || '').toLowerCase();
        if (['hot', 'interested', 'warm', 'negotiating'].includes(st)) hotLeads += 1;
        if (['converted', 'won', 'closed'].includes(st)) {
          convertedBills += 1;
          attributedRevenue += Number(matchedLead.dealValue || 0);
        }
      }
      const billInfo = billByPhone.get(senderKey);
      if (billInfo) {
        convertedBills += Number(billInfo.billCount || 0);
        attributedRevenue += Number(billInfo.totalSpent || 0);
      }
    }

    const likes = Number(p.analytics?.likes || savedAnalysis?.metrics?.likes || 0);
    const comments = Math.max(touch.comments, Number(p.analytics?.comments || savedAnalysis?.metrics?.comments || 0));
    const reach = Number(p.analytics?.reach || savedAnalysis?.metrics?.reach || 0);
    const saves = Number(p.analytics?.saves || savedAnalysis?.metrics?.saves || 0);
    const isVideo = Array.isArray(p.mediaUrls) && p.mediaUrls.some((m) => m?.type === 'video');

    const winningScore =
      convertedBills * 50 +
      hotLeads * 25 +
      touch.dms * 10 +
      comments * 3 +
      saves * 3 +
      likes;

    unifiedPosts.push({
      id: String(p._id),
      instagramPostId: p.platformPostIds?.instagram || '',
      mediaType: isVideo ? 'Reel / Video' : 'Image Post',
      thumbnailUrl: p.mediaUrls?.[0]?.url || '',
      caption: String(p.caption || '').trim() || 'Untitled Social Post',
      publishedAt: p.publishedAt || p.createdAt,
      likes,
      comments,
      reach,
      saves,
      dmsTriggered: touch.dms,
      hotLeads,
      convertedBills,
      attributedRevenue,
      winningScore
    });
  };

  (posts || []).forEach(addUnified);
  (socialPosts || []).forEach(addUnified);

  unifiedPosts.sort((a, b) => b.winningScore - a.winningScore);
  const topWinningPosts = unifiedPosts.slice(0, 6);
  const topWinner = topWinningPosts[0] || null;

  // Resolve active workspace name/city/products
  let businessName = user?.businessName || 'DealClose AI Store';
  let city = user?.city || '';
  if (workspaceId && workspaceId !== 'main' && Array.isArray(user?.workspaces)) {
    const ws = user.workspaces.find((w) => String(w._id) === String(workspaceId) || String(w.name) === String(workspaceId));
    if (ws?.name) businessName = ws.name;
    if (ws?.city) city = ws.city;
  }

  const productPool = [
    ...(Array.isArray(user?.productCategories) ? user.productCategories : []),
    ...((user?.digitalCardConfig?.products || []).map((p) => (typeof p === 'string' ? p : p?.name)))
  ].filter(Boolean);
  const topProduct = productPool[0] || user?.category || 'Flagship Product';

  let suggestions = buildDeterministicAdvisor({ businessName, city, topProduct, topWinner });

  const hasLiveAiKey =
    (process.env.OPENAI_API_KEY && !process.env.OPENAI_API_KEY.includes('sk-dummy-key')) ||
    Boolean(process.env.GEMINI_API_KEY);

  if (includeAi && hasLiveAiKey) {
    try {
      const winnerSummaryLines = topWinningPosts.slice(0, 3).map(
        (wp, idx) =>
          `${idx + 1}. [${wp.mediaType}] "${wp.caption.slice(0, 120)}" -> Score ${wp.winningScore}, Auto-DMs: ${wp.dmsTriggered}, Hot Leads: ${wp.hotLeads}, Converted Bills: ${wp.convertedBills}, Revenue: ₹${wp.attributedRevenue}, Likes: ${wp.likes}`
      );
      const prompt = `Business: "${businessName}", Category: "${user?.category || 'Local Store'}", City: "${city || 'India'}", Top Products: ${productPool.slice(0, 6).join(', ') || topProduct}.
Top Performing Posts/Reels:
${winnerSummaryLines.length ? winnerSummaryLines.join('\n') : 'No tagged post conversions yet — suggest high-converting Reels & Local Ads for this shop category.'}

Return STRICT JSON only:
{
  "winningPatternSummary": "2 concise Hinglish sentences explaining why the winning format/hook works for buyers",
  "nextWeekPosts": [
    { "format": "Reel (15-20s)", "title": "...", "hook": "...", "caption": "...", "ctaKeyword": "PRICE" }
  ],
  "nextWeekMetaAds": [
    { "headline": "...", "primaryText": "...", "recommendedRadiusKm": 10, "targetCity": "${city || 'Local City'}", "cta": "Send WhatsApp Message" }
  ]
}
Include exactly 3 nextWeekPosts and 2 nextWeekMetaAds in natural Hinglish.`;

      const rawAi = await aiService.generateAIResponse(
        prompt,
        'You are a Growth Marketing Strategist for Indian SMBs. Output valid JSON only.',
        'instagram',
        userId,
        'winning-post-advisor'
      );
      const parsed = extractJsonBlock(rawAi);
      if (parsed && Array.isArray(parsed.nextWeekPosts) && parsed.nextWeekPosts.length > 0) {
        suggestions = {
          winningPatternSummary: parsed.winningPatternSummary || suggestions.winningPatternSummary,
          nextWeekPosts: parsed.nextWeekPosts.slice(0, 3),
          nextWeekMetaAds: Array.isArray(parsed.nextWeekMetaAds) && parsed.nextWeekMetaAds.length > 0
            ? parsed.nextWeekMetaAds.slice(0, 2)
            : suggestions.nextWeekMetaAds
        };
      }
    } catch (aiErr) {
      console.warn('⚠️ [Winning Post Advisor AI Fallback]:', aiErr.message);
    }
  }

  const igTotalHotLeads = (leads || []).filter((l) => {
    const src = String(l.source || '').toLowerCase();
    const plat = String(l.platform || '').toLowerCase();
    const st = String(l.status || '').toLowerCase();
    return (src.includes('instagram') || plat === 'instagram') && ['hot', 'interested', 'warm', 'negotiating'].includes(st);
  }).length;

  const summary = {
    totalTrackedPosts: unifiedPosts.length,
    totalPostDms: unifiedPosts.reduce((s, p) => s + p.dmsTriggered, 0),
    totalPostHotLeads: Math.max(unifiedPosts.reduce((s, p) => s + p.hotLeads, 0), igTotalHotLeads),
    totalAttributedRevenue: unifiedPosts.reduce((s, p) => s + p.attributedRevenue, 0)
  };

  return {
    businessName,
    summary,
    topWinningPosts,
    ...suggestions
  };
};
