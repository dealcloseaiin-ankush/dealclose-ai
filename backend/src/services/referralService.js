const CreditParty = require('../models/CreditPartyModel');
const Coupon = require('../models/CouponModel');
const ReferralRecord = require('../models/ReferralRecordModel');
const User = require('../models/userModel');
const whatsappService = require('./whatsappService');

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const normalize10 = (raw = '') => {
  const d = String(raw || '').replace(/\D/g, '');
  return d.length >= 10 ? d.slice(-10) : '';
};

const formatRewardLabel = (discountType, discountValue) =>
  discountType === 'PERCENTAGE' ? `${discountValue}% OFF` : `₹${discountValue} OFF`;

const createUniqueReferralCoupon = async ({
  userId,
  prefix = 'REF',
  title,
  discountType,
  discountValue,
  customerPhone,
  customerName,
  couponRole,
  referralId = null
}) => {
  const safeVal = Math.max(1, Number(discountValue) || 100);
  const safeType = discountType === 'PERCENTAGE' ? 'PERCENTAGE' : 'FLAT_AMOUNT';

  for (let i = 0; i < 5; i++) {
    const code = `${prefix}${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
    try {
      return await Coupon.create({
        userId,
        code,
        title,
        discountType: safeType,
        discountValue: safeVal,
        customerPhone,
        assignedPartyName: customerName || 'Customer',
        usageLimit: 1,
        status: 'ACTIVE',
        validUntil: new Date(Date.now() + 30 * MS_PER_DAY),
        referralMeta: { couponRole, referralId }
      });
    } catch (err) {
      if (i === 4 || err?.code !== 11000) throw err;
    }
  }
};

exports.getCustomerReferralCode = (phone) => {
  const p = normalize10(phone);
  return p ? `REF-${p.slice(-6)}` : '';
};

exports.resolveReferrerFromInput = async (merchantId, rawRefInput) => {
  const input = String(rawRefInput || '').trim();
  if (!input) return null;

  const digits10 = normalize10(input);
  if (digits10) {
    const party = await CreditParty.findOne({ userId: merchantId, phone: digits10 }).select('name phone referralCode').lean();
    return {
      phone: digits10,
      name: party?.name || 'Aapke Dost',
      code: party?.referralCode || exports.getCustomerReferralCode(digits10)
    };
  }

  // Match referral code like REF-654321 or suffix digits
  const codeUpper = input.toUpperCase();
  const suffixDigits = codeUpper.replace(/\D/g, '');
  const party = await CreditParty.findOne({
    userId: merchantId,
    $or: [
      { referralCode: codeUpper },
      ...(suffixDigits.length >= 6 ? [{ phone: { $regex: new RegExp(`${suffixDigits.slice(-6)}$`) } }] : [])
    ]
  }).select('name phone referralCode').lean();

  if (!party) return null;
  return {
    phone: normalize10(party.phone),
    name: party.name || 'Aapke Dost',
    code: party.referralCode || exports.getCustomerReferralCode(party.phone)
  };
};

const trySendMerchantWhatsapp = async (merchant, toPhone10, messageText) => {
  if (!toPhone10 || !merchant?.whatsappConfig?.accessToken || !merchant?.whatsappConfig?.phoneNumberId) {
    return false;
  }
  try {
    await whatsappService.sendTextMessage(
      merchant.whatsappConfig.accessToken,
      merchant.whatsappConfig.phoneNumberId,
      `91${toPhone10}`,
      messageText
    );
    return true;
  } catch (err) {
    console.warn('⚠️ [Referral WA Notify]:', err?.response?.data?.error?.message || err.message);
    return false;
  }
};

exports.unlockReferrerRewardCoupon = async ({ merchantId, referralRecord, shopName = 'Partner Store', merchantDoc = null }) => {
  if (!referralRecord || referralRecord.status === 'BOTH_REWARDED') {
    return { alreadyRewarded: true, referralRecord };
  }

  const merchant = merchantDoc || await User.findById(merchantId).select('businessName brandKit whatsappConfig').lean();
  const resolvedShop = shopName || merchant?.brandKit?.businessName || merchant?.businessName || 'Partner Store';
  const rewardLabel = formatRewardLabel(referralRecord.rewardType, referralRecord.rewardValue);

  const rewardCoupon = await createUniqueReferralCoupon({
    userId: merchantId,
    prefix: 'REFR',
    title: `🎁 Referral Reward (${rewardLabel} — Both Earn)`,
    discountType: referralRecord.rewardType,
    discountValue: referralRecord.rewardValue,
    customerPhone: referralRecord.referrerPhone,
    customerName: referralRecord.referrerName,
    couponRole: 'REFERRER_REWARD',
    referralId: referralRecord._id
  });

  const passUrl = `${process.env.FRONTEND_URL || 'https://dealcloseai.in'}/pass/${referralRecord.referrerPhone}?merchantId=${merchantId}`;
  const notifyMsg = [
    `🎉 *Refer & Both Earn Reward Unlocked!*`,
    `Namaste *${referralRecord.referrerName}* ji!`,
    '',
    `Aapke dost *${referralRecord.refereeName}* ne aapke referral link se *${resolvedShop}* par offer use kar liya hai! 🙌`,
    `🎁 *Aapka Same Reward Coupon:* \`${rewardCoupon.code}\` (*${rewardLabel}*)`,
    '',
    `👉 Apna Digital Pass aur naya coupon dekhein: ${passUrl}`,
    `Agli kharidari par counter par ye code dikhayein aur paayein *${rewardLabel}*!`
  ].join('\n');

  const sentViaApi = await trySendMerchantWhatsapp(merchant, referralRecord.referrerPhone, notifyMsg);
  const waLink = `https://wa.me/91${referralRecord.referrerPhone}?text=${encodeURIComponent(notifyMsg)}`;

  referralRecord.status = 'BOTH_REWARDED';
  referralRecord.referrerRewardCouponCode = rewardCoupon.code;
  referralRecord.rewardedAt = new Date();
  referralRecord.referrerNotifiedOnReward = true;
  await referralRecord.save();

  return {
    alreadyRewarded: false,
    referralRecord,
    rewardCoupon,
    rewardLabel,
    sentViaApi,
    waLink
  };
};

/**
 * Processes Double-Sided Referral when a friend signs up via referral link/code.
 */
exports.processCustomerReferralOnWalkin = async ({ merchant, refereeParty, rawRefInput }) => {
  if (!merchant?._id || !refereeParty?.phone || !rawRefInput) return null;

  const cfg = merchant.loyaltyReferralConfig || {};
  if (cfg.enabled === false) return null;

  const referrer = await exports.resolveReferrerFromInput(merchant._id, rawRefInput);
  if (!referrer || !referrer.phone) return null;

  const refereePhone = normalize10(refereeParty.phone);
  if (!refereePhone || refereePhone === referrer.phone) {
    return { skippedReason: 'Self-referral is not allowed.' };
  }

  const existing = await ReferralRecord.findOne({ userId: merchant._id, refereePhone }).lean();
  if (existing) {
    return { alreadyReferred: true, referralRecord: existing };
  }

  const discountType = cfg.discountType === 'PERCENTAGE' ? 'PERCENTAGE' : 'FLAT_AMOUNT';
  const discountValue = Math.max(1, Number(cfg.discountValue || 100));
  const rewardTrigger = cfg.rewardTrigger === 'INSTANT_ON_JOIN' ? 'INSTANT_ON_JOIN' : 'ON_FIRST_REDEEM';
  const rewardLabel = formatRewardLabel(discountType, discountValue);
  const shopName = merchant?.brandKit?.businessName || merchant?.businessName || merchant?.fullName || 'Partner Store';

  const record = await ReferralRecord.create({
    userId: merchant._id,
    referrerPhone: referrer.phone,
    referrerName: referrer.name,
    referrerCode: referrer.code,
    refereePhone,
    refereeName: refereeParty.name || 'New Friend',
    rewardType: discountType,
    rewardValue: discountValue,
    status: 'JOINED',
    joinedAt: new Date()
  });

  // 1. Issue Friend's Welcome Coupon immediately
  const welcomeCoupon = await createUniqueReferralCoupon({
    userId: merchant._id,
    prefix: 'REFW',
    title: `🎉 Friend Invite Welcome (${rewardLabel})`,
    discountType,
    discountValue,
    customerPhone: refereePhone,
    customerName: refereeParty.name,
    couponRole: 'FRIEND_WELCOME',
    referralId: record._id
  });

  record.welcomeCouponCode = welcomeCoupon.code;
  await record.save();

  await CreditParty.updateOne(
    { _id: refereeParty._id },
    {
      $set: {
        referredByPhone: referrer.phone,
        registeredVia: 'REFERRAL_LINK',
        referralCode: exports.getCustomerReferralCode(refereePhone)
      }
    }
  );

  // 2. Notify Referrer that Friend joined via their link!
  const referrerPassUrl = `${process.env.FRONTEND_URL || 'https://dealcloseai.in'}/pass/${referrer.phone}?merchantId=${merchant._id}`;
  let unlocked = null;

  if (rewardTrigger === 'INSTANT_ON_JOIN') {
    unlocked = await exports.unlockReferrerRewardCoupon({
      merchantId: merchant._id,
      referralRecord: record,
      shopName,
      merchantDoc: merchant
    });
  } else {
    const joinNotifyText = [
      `🔔 *Good News ${referrer.name} ji!*`,
      `Aapke dost *${refereeParty.name || 'Friend'}* ne aapke referral link se *${shopName}* join kar liya hai! 🎉`,
      '',
      `Jaise hi wo apna pehla Welcome Coupon (*${rewardLabel}*) dukaan par redeem karenge, aapka **same ${rewardLabel} Reward Coupon** automatically unlock ho jayega!`,
      `👉 Live Referral Status dekhein: ${referrerPassUrl}`
    ].join('\n');

    const sentJoinWa = await trySendMerchantWhatsapp(merchant, referrer.phone, joinNotifyText);
    record.referrerNotifiedOnJoin = true;
    await record.save();
    unlocked = {
      waLink: `https://wa.me/91${referrer.phone}?text=${encodeURIComponent(joinNotifyText)}`,
      sentViaApi: sentJoinWa
    };
  }

  return {
    success: true,
    referrerName: referrer.name,
    referrerPhone: referrer.phone,
    rewardLabel,
    rewardTrigger,
    welcomeCoupon: {
      code: welcomeCoupon.code,
      title: welcomeCoupon.title,
      discountType,
      discountValue
    },
    referrerRewardCouponCode: unlocked?.rewardCoupon?.code || null,
    notifyReferrerWaLink: unlocked?.waLink || '',
    referrerNotifiedViaApi: Boolean(unlocked?.sentViaApi)
  };
};
