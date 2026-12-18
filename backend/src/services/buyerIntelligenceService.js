const User = require('../models/userModel');
const Lead = require('../models/leadModel');
const Contact = require('../models/contactModel');
const Message = require('../models/messageModel');
const CreditParty = require('../models/CreditPartyModel');
const UdharBill = require('../models/UdharBillModel');
const Coupon = require('../models/CouponModel');
const whatsappService = require('./whatsappService');

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const HIGH_INTENT_REGEX = /\b(price|rate|kitna|kitne|cost|amount|quote|estimate|order|book|buy|delivery|visit|available|stock|discount|offer|bhav|dam|bill)\b/i;

const canonicalPhoneKey = (raw = '') => {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('IG_')) return s;
  const digits = s.replace(/\D/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
};

const toWhatsappDial = (raw = '') => {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  return digits.length >= 10 ? `91${digits.slice(-10)}` : '';
};

const daysSince = (dateVal, now = Date.now()) => {
  if (!dateVal) return 999;
  const ts = new Date(dateVal).getTime();
  if (Number.isNaN(ts)) return 999;
  return Math.max(0, Math.floor((now - ts) / MS_PER_DAY));
};

const resolveMerchantWaConfig = (user, workspaceId) => {
  if (!user) return {};
  if (workspaceId && workspaceId !== 'main' && Array.isArray(user.workspaces)) {
    const ws = user.workspaces.find(
      (w) => String(w._id) === String(workspaceId) || String(w.name) === String(workspaceId)
    );
    if (ws?.whatsappConfig?.accessToken && ws?.whatsappConfig?.phoneNumberId) {
      return {
        config: ws.whatsappConfig,
        businessName: ws.name || user.businessName || 'DealClose AI'
      };
    }
  }
  return {
    config: user.whatsappConfig || {},
    businessName: user.businessName || 'DealClose AI'
  };
};

/**
 * Computes System 2 Buyer 360° Intent Score, RFM Segmentation, Today's Hot & Sleepy Priority Queue,
 * and Auto-Detected Product Interest Keywords for a Merchant.
 */
exports.computeBuyerIntelligenceRadar = async (userId, workspaceId = 'main') => {
  const now = Date.now();
  const ninetyDaysAgo = new Date(now - 90 * MS_PER_DAY);

  const leadQuery = { userId, status: { $ne: 'deleted' } };
  const msgMatch = { userId, createdAt: { $gte: ninetyDaysAgo } };
  if (workspaceId && workspaceId !== 'main') {
    leadQuery.lastSelectedWorkspaceId = workspaceId;
    msgMatch.workspaceId = workspaceId;
  }

  const [user, leads, contacts, msgStats, creditParties, billStats, activeCoupons] = await Promise.all([
    User.findById(userId).select('businessName productCategories category digitalCardConfig').lean(),
    Lead.find(leadQuery).sort({ updatedAt: -1 }).lean(),
    Contact.find({ userId }).sort({ updatedAt: -1 }).lean(),
    Message.aggregate([
      { $match: msgMatch },
      { $sort: { createdAt: -1 } },
      {
        $group: {
          _id: '$customerPhone',
          totalMsgs: { $sum: 1 },
          incomingMsgs: { $sum: { $cond: [{ $eq: ['$direction', 'incoming'] }, 1, 0] } },
          lastMsgAt: { $max: '$createdAt' },
          lastMsgText: { $first: '$messageText' },
          sampleTexts: { $push: '$messageText' },
          channels: { $addToSet: '$channel' }
        }
      }
    ]),
    CreditParty.find({ userId }).select('name phone totalDue').lean(),
    UdharBill.aggregate([
      { $match: { userId } },
      {
        $group: {
          _id: '$partyId',
          billCount: { $sum: 1 },
          totalSpent: { $sum: '$totalAmount' },
          lastBillAt: { $max: '$createdAt' }
        }
      }
    ]),
    Coupon.find({ userId, status: 'ACTIVE' }).select('code customerPhone discountType discountValue validUntil').lean()
  ]);

  const merchantProducts = [
    ...(Array.isArray(user?.productCategories) ? user.productCategories : []),
    ...((user?.digitalCardConfig?.products || []).map((p) => (typeof p === 'string' ? p : p?.name)))
  ]
    .map((s) => String(s || '').trim())
    .filter((s) => s.length >= 3);

  const partyByPhone = new Map();
  const billByParty = new Map();
  (billStats || []).forEach((b) => {
    if (b?._id) billByParty.set(String(b._id), b);
  });
  (creditParties || []).forEach((p) => {
    const key = canonicalPhoneKey(p.phone);
    if (!key) return;
    const stats = billByParty.get(String(p._id)) || { billCount: 0, totalSpent: 0, lastBillAt: null };
    partyByPhone.set(key, {
      name: p.name,
      billCount: stats.billCount || 0,
      totalSpent: stats.totalSpent || 0,
      lastBillAt: stats.lastBillAt || null
    });
  });

  const msgByPhone = new Map();
  (msgStats || []).forEach((m) => {
    const key = canonicalPhoneKey(m._id);
    if (!key) return;
    const existing = msgByPhone.get(key);
    if (!existing || new Date(m.lastMsgAt) > new Date(existing.lastMsgAt)) {
      msgByPhone.set(key, {
        totalMsgs: (existing?.totalMsgs || 0) + (m.totalMsgs || 0),
        incomingMsgs: (existing?.incomingMsgs || 0) + (m.incomingMsgs || 0),
        lastMsgAt: m.lastMsgAt,
        lastMsgText: m.lastMsgText || existing?.lastMsgText || '',
        sampleTexts: [...(existing?.sampleTexts || []), ...(m.sampleTexts || [])].slice(0, 12),
        channels: [...new Set([...(existing?.channels || []), ...(m.channels || [])])]
      });
    }
  });

  const couponByPhone = new Map();
  (activeCoupons || []).forEach((c) => {
    const key = canonicalPhoneKey(c.customerPhone);
    if (key) couponByPhone.set(key, c);
  });

  const profileMap = new Map();
  const upsertBase = (rawPhone, patch) => {
    const key = canonicalPhoneKey(rawPhone);
    if (!key) return;
    const prev = profileMap.get(key) || {
      key,
      rawPhone,
      tags: []
    };
    profileMap.set(key, {
      ...prev,
      ...patch,
      tags: [...new Set([...(prev.tags || []), ...(patch.tags || [])])]
    });
  };

  (leads || []).forEach((l) => {
    upsertBase(l.phoneNumber || l.phone, {
      leadId: String(l._id),
      name: l.name || 'Customer',
      rawPhone: l.phoneNumber || l.phone || '',
      city: l.city || '',
      status: String(l.status || l.crmStage || 'new').toLowerCase(),
      source: l.source || 'whatsapp',
      dealValue: Number(l.dealValue || 0),
      notes: Array.isArray(l.notes) ? l.notes.join(' ') : String(l.notes || ''),
      tags: Array.isArray(l.tags) ? l.tags : [],
      recordUpdatedAt: l.updatedAt || l.createdAt
    });
  });

  (contacts || []).forEach((c) => {
    const key = canonicalPhoneKey(c.phone || c.phoneNumber);
    if (!key || profileMap.has(key)) return;
    upsertBase(c.phone || c.phoneNumber, {
      leadId: String(c._id),
      name: c.name || 'Contact',
      rawPhone: c.phone || c.phoneNumber || '',
      city: c.city || '',
      status: String(c.crmStage || 'new').toLowerCase(),
      source: 'Manual Contact',
      dealValue: 0,
      notes: String(c.notes || ''),
      tags: Array.isArray(c.tags) ? c.tags : [],
      recordUpdatedAt: c.updatedAt || c.createdAt
    });
  });

  // Also capture active chat phones or Khata parties not yet in Leads
  for (const [key, m] of msgByPhone.entries()) {
    if (!profileMap.has(key)) {
      upsertBase(key, {
        leadId: null,
        name: key.startsWith('IG_') ? `IG Buyer ${key.slice(-5)}` : `Customer ${key.slice(-4)}`,
        rawPhone: key,
        status: 'new',
        source: m.channels?.some((ch) => String(ch).includes('instagram')) ? 'instagram' : 'whatsapp',
        dealValue: 0,
        notes: '',
        tags: [],
        recordUpdatedAt: m.lastMsgAt
      });
    }
  }

  const productTrendCounts = new Map();
  const buyers = [];

  for (const [key, base] of profileMap.entries()) {
    const mInfo = msgByPhone.get(key) || { totalMsgs: 0, incomingMsgs: 0, lastMsgAt: null, lastMsgText: '', sampleTexts: [], channels: [] };
    const khataInfo = partyByPhone.get(key) || { billCount: 0, totalSpent: 0, lastBillAt: null };
    const activeCoupon = couponByPhone.get(key) || null;

    const latestTs = [base.recordUpdatedAt, mInfo.lastMsgAt, khataInfo.lastBillAt]
      .filter(Boolean)
      .map((d) => new Date(d).getTime())
      .filter((t) => !Number.isNaN(t))
      .sort((a, b) => b - a)[0];

    const lastSeenDays = daysSince(latestTs, now);
    const totalMsgs = mInfo.totalMsgs || 0;
    const incomingMsgs = mInfo.incomingMsgs || 0;
    const monetaryValue = Math.max(Number(base.dealValue || 0), Number(khataInfo.totalSpent || 0));

    const combinedText = `${mInfo.lastMsgText} ${(mInfo.sampleTexts || []).join(' ')} ${base.notes || ''}`;
    const hasHighIntentText = HIGH_INTENT_REGEX.test(combinedText);

    const detectedInterests = [];
    for (const prod of merchantProducts) {
      const token = prod.split(/\s+/)[0];
      if (token && token.length >= 3 && combinedText.toLowerCase().includes(token.toLowerCase())) {
        detectedInterests.push(prod);
        productTrendCounts.set(prod, (productTrendCounts.get(prod) || 0) + 1);
      }
    }

    // RFM Scores
    let recencyScore = 4;
    if (lastSeenDays <= 1) recencyScore = 35;
    else if (lastSeenDays <= 4) recencyScore = 28;
    else if (lastSeenDays <= 10) recencyScore = 20;
    else if (lastSeenDays <= 24) recencyScore = 10;

    let frequencyScore = 5;
    const totalInteractions = totalMsgs + khataInfo.billCount * 3;
    if (totalInteractions >= 8) frequencyScore = 30;
    else if (totalInteractions >= 4) frequencyScore = 22;
    else if (totalInteractions >= 2) frequencyScore = 14;

    let monetaryScore = 5;
    if (monetaryValue >= 10000 || khataInfo.billCount >= 2) monetaryScore = 35;
    else if (monetaryValue >= 2000 || base.status === 'converted' || base.status === 'won') monetaryScore = 25;
    else if (hasHighIntentText) monetaryScore = 20;

    const intentScore = Math.min(100, recencyScore + frequencyScore + monetaryScore);
    const isConverted = ['converted', 'won', 'closed'].includes(base.status);

    let segment = 'window_shopper';
    if (lastSeenDays >= 25 && (totalMsgs >= 2 || isConverted || khataInfo.billCount > 0 || monetaryValue > 0)) {
      segment = 'sleepy_winback';
    } else if (!isConverted && lastSeenDays <= 10 && (hasHighIntentText || incomingMsgs >= 2 || ['hot', 'interested', 'negotiating', 'warm'].includes(base.status))) {
      segment = 'hot_lead';
    } else if (isConverted || khataInfo.billCount >= 2 || monetaryValue >= 2000) {
      segment = 'repeat_vip';
    }

    const touchpoints = [];
    if (mInfo.channels?.some((c) => String(c).includes('instagram')) || String(base.source).toLowerCase().includes('instagram') || key.startsWith('IG_')) {
      touchpoints.push('Instagram');
    }
    if (mInfo.channels?.some((c) => String(c).includes('whatsapp')) || !key.startsWith('IG_')) {
      touchpoints.push('WhatsApp');
    }
    if (khataInfo.billCount > 0) touchpoints.push('Khata Billing');

    let nextBestAction = 'Send catalog & warm check-in';
    let suggestedDiscount = 10;
    if (segment === 'hot_lead') {
      nextBestAction = 'Rate puch chuke hain — 10% Quick-Close Coupon + Digital Card bhejein';
      suggestedDiscount = 10;
    } else if (segment === 'sleepy_winback') {
      nextBestAction = `${lastSeenDays} din se silent — 15% Win-Back Coupon bhejkar wapas bulayein`;
      suggestedDiscount = 15;
    } else if (segment === 'repeat_vip') {
      nextBestAction = 'VIP Repeat Buyer — New Stock Preview + Loyalty Gift bhejein';
      suggestedDiscount = 10;
    }

    buyers.push({
      key,
      leadId: base.leadId,
      name: khataInfo.name || base.name,
      phone: base.rawPhone,
      isInstagramOnly: key.startsWith('IG_'),
      city: base.city || '',
      status: base.status,
      segment,
      intentScore,
      rfm: { recencyDays: lastSeenDays, frequency: totalInteractions, monetaryValue, billCount: khataInfo.billCount },
      touchpoints,
      interestTags: [...new Set([...(base.tags || []), ...detectedInterests])].slice(0, 6),
      lastMessagePreview: String(mInfo.lastMsgText || '').slice(0, 90),
      lastSeenAt: latestTs ? new Date(latestTs).toISOString() : null,
      activeCoupon: activeCoupon ? { code: activeCoupon.code, discountValue: activeCoupon.discountValue, discountType: activeCoupon.discountType } : null,
      nextBestAction,
      suggestedDiscount
    });
  }

  buyers.sort((a, b) => b.intentScore - a.intentScore);

  const todaysPriorityQueue = buyers
    .filter((b) => b.segment === 'hot_lead' || b.segment === 'sleepy_winback')
    .sort((a, b) => {
      if (a.segment !== b.segment) return a.segment === 'hot_lead' ? -1 : 1;
      return b.intentScore - a.intentScore;
    })
    .slice(0, 15);

  const topInterestKeywords = Array.from(productTrendCounts.entries())
    .map(([keyword, count]) => ({ keyword, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const summary = {
    total360Profiles: buyers.length,
    hotLeads: buyers.filter((b) => b.segment === 'hot_lead').length,
    sleepyWinback: buyers.filter((b) => b.segment === 'sleepy_winback').length,
    repeatVip: buyers.filter((b) => b.segment === 'repeat_vip').length,
    windowShoppers: buyers.filter((b) => b.segment === 'window_shopper').length,
    avgIntentScore: buyers.length
      ? Math.round(buyers.reduce((sum, b) => sum + b.intentScore, 0) / buyers.length)
      : 0
  };

  return {
    summary,
    todaysPriorityQueue,
    topInterestKeywords,
    buyers
  };
};

const createUniqueBuyerCoupon = async ({ userId, phone, buyerName, discountType, discountValue }) => {
  const safeVal = Math.max(1, Number(discountValue) || 10);
  const title = discountType === 'FLAT_AMOUNT'
    ? `₹${safeVal} OFF Behavior Reward`
    : `${safeVal}% OFF Special Offer`;

  for (let attempt = 0; attempt < 4; attempt++) {
    const code = `DC${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
    try {
      return await Coupon.create({
        userId,
        code,
        title,
        discountType: ['PERCENTAGE', 'FLAT_AMOUNT'].includes(discountType) ? discountType : 'PERCENTAGE',
        discountValue: safeVal,
        customerPhone: phone || '',
        assignedPartyName: buyerName || 'Valued Customer',
        usageLimit: 1,
        status: 'ACTIVE',
        validUntil: new Date(Date.now() + 7 * MS_PER_DAY)
      });
    } catch (err) {
      if (attempt === 3 || err?.code !== 11000) throw err;
    }
  }
};

exports.triggerBuyerWinbackAction = async ({
  userId,
  leadId,
  phone,
  buyerName = 'Customer',
  discountType = 'PERCENTAGE',
  discountValue = 10,
  customMessage = '',
  workspaceId = 'main'
}) => {
  const user = await User.findById(userId).lean();
  if (!user) throw new Error('Merchant account not found');

  const { config: waConfig, businessName } = resolveMerchantWaConfig(user, workspaceId);
  const coupon = await createUniqueBuyerCoupon({ userId, phone, buyerName, discountType, discountValue });

  const offerText = discountType === 'FLAT_AMOUNT' ? `₹${coupon.discountValue} Flat OFF` : `${coupon.discountValue}% Special Discount`;
  const cardLink = `https://dealcloseai.in/card/${userId}`;
  const defaultMsg = [
    `Namaste *${buyerName}* 🙏`,
    `*${businessName}* ki taraf se aapke liye ek khaas offer hai!`,
    '',
    `🎁 *Offer:* ${offerText}`,
    `🎟️ *Coupon Code:* \`${coupon.code}\` (Agle 7 din ke liye valid)`,
    '',
    `Hamara Digital Catalog & Location dekhein: ${cardLink}`,
    'Order ya rate janne ke liye isi message par reply karein!'
  ].join('\n');

  const finalMessage = String(customMessage || '').trim() || defaultMsg;
  const dialPhone = toWhatsappDial(phone);
  const waMeUrl = dialPhone ? `https://wa.me/${dialPhone}?text=${encodeURIComponent(finalMessage)}` : '';

  let sentViaApi = false;
  let apiError = null;
  if (dialPhone && waConfig?.accessToken && waConfig?.phoneNumberId) {
    try {
      await whatsappService.sendTextMessage(waConfig.accessToken, waConfig.phoneNumberId, dialPhone, finalMessage);
      sentViaApi = true;
    } catch (err) {
      apiError = err?.response?.data?.error?.message || err.message;
    }
  }

  if (leadId) {
    await Lead.updateOne(
      { _id: leadId, userId },
      {
        $addToSet: { tags: 'offer_sent' },
        $push: {
          timeline: {
            eventType: 'Behavior Offer & Coupon',
            description: `Generated coupon ${coupon.code} (${offerText})${sentViaApi ? ' & sent via WhatsApp API' : ' (wa.me ready)'}`,
            timestamp: new Date()
          }
        }
      }
    ).catch(() => {});
  }

  return {
    success: true,
    coupon: { code: coupon.code, discountType: coupon.discountType, discountValue: coupon.discountValue, validUntil: coupon.validUntil },
    sentViaApi,
    apiError,
    waMeUrl,
    messageText: finalMessage
  };
};
