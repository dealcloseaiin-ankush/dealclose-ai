const Razorpay = require('razorpay');
const crypto = require('crypto');
const User = require('../models/userModel');

const WALLET_PACKS = {
  pack_99: { amountInr: 99, credits: 100, label: 'Starter Pack (₹99 • +100 AI Tokens)' },
  pack_299: { amountInr: 299, credits: 400, label: 'Popular Pack (₹299 • +400 AI Tokens)' },
  pack_499: { amountInr: 499, credits: 800, label: 'Pro Scale Pack (₹499 • +800 AI Tokens)' }
};

const SUBSCRIPTION_PLANS = {
  ig_basic: { amountInr: 99, credits: 50, days: 30, label: 'Instagram Basic (₹99/mo)' },
  creator_pro: { amountInr: 199, credits: 250, days: 30, label: 'Creator Pro (₹199/mo)' },
  catalog_pro: { amountInr: 349, credits: 500, days: 30, label: 'Reels Catalog Pro (₹349/mo)' },
  review_nfc: { amountInr: 149, credits: 100, days: 30, label: 'Google Review + NFC (₹149/mo)' }
};

const resolveCatalogItem = (itemKey, rawAmount) => {
  if (itemKey && WALLET_PACKS[itemKey]) {
    return { itemType: 'pack', itemKey, ...WALLET_PACKS[itemKey] };
  }
  if (itemKey && SUBSCRIPTION_PLANS[itemKey]) {
    return { itemType: 'plan', itemKey, ...SUBSCRIPTION_PLANS[itemKey] };
  }
  const numAmount = Math.round(Number(rawAmount) || 0);
  if (numAmount === 99 && !itemKey) return { itemType: 'pack', itemKey: 'pack_99', ...WALLET_PACKS.pack_99 };
  if (numAmount === 299 && !itemKey) return { itemType: 'pack', itemKey: 'pack_299', ...WALLET_PACKS.pack_299 };
  if (numAmount === 499 && !itemKey) return { itemType: 'pack', itemKey: 'pack_499', ...WALLET_PACKS.pack_499 };
  if (numAmount >= 10 && numAmount <= 50000) {
    return {
      itemType: 'custom',
      itemKey: `custom_${numAmount}`,
      amountInr: numAmount,
      credits: numAmount,
      label: `Custom Wallet Recharge (₹${numAmount})`
    };
  }
  return null;
};

const getRazorpayConfig = () => {
  const keyId = String(process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
  return { keyId, keySecret, ready: Boolean(keyId && keySecret) };
};

// @desc    Get wallet balance, AI credits, active plan & transactions
// @route   GET /api/users/wallet
exports.getWalletSummary = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const user = await User.findById(userId)
      .select('walletBalance aiCredits freeAiTokens referralCode isPremium activePlan planExpiresAt walletTransactions')
      .lean();

    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const { keyId, ready } = getRazorpayConfig();
    const txList = Array.isArray(user.walletTransactions)
      ? [...user.walletTransactions].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 50)
      : [];

    const formattedTx = txList.map((tx, idx) => ({
      id: tx.id || tx.paymentId || tx._id || `tx_${idx}`,
      type: tx.type || 'credit',
      amount: tx.type === 'debit' ? -Math.abs(tx.amount || 0) : Math.abs(tx.amount || 0),
      creditsAdded: tx.creditsAdded || 0,
      description: tx.description || 'Wallet Recharge',
      paymentId: tx.paymentId || '',
      date: tx.createdAt ? new Date(tx.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : ''
    }));

    const resolvedReferralCode = user.referralCode || `DC-${String(user._id).slice(-6).toUpperCase()}`;
    const referredUsers = typeof User.find === 'function'
      ? await User.find({ referredBy: resolvedReferralCode })
          .select('fullName businessName createdAt isPremium')
          .sort({ createdAt: -1 })
          .limit(20)
          .lean()
          .catch(() => [])
      : [];

    return res.status(200).json({
      success: true,
      walletBalance: user.walletBalance || 0,
      aiCredits: user.aiCredits ?? 0,
      freeAiTokens: user.freeAiTokens ?? 0,
      referralCode: resolvedReferralCode,
      referralShareUrl: `${process.env.FRONTEND_URL || 'https://dealcloseai.in'}/register?ref=${resolvedReferralCode}`,
      referredUsersCount: referredUsers.length,
      referredUsers: referredUsers.map((ru) => ({
        id: String(ru._id),
        name: ru.businessName || ru.fullName || 'Partner Store',
        joinedAt: ru.createdAt,
        isPremium: Boolean(ru.isPremium)
      })),
      isPremium: Boolean(user.isPremium),
      activePlan: user.activePlan || 'free',
      planExpiresAt: user.planExpiresAt || null,
      razorpayKeyId: keyId,
      razorpayReady: ready,
      transactions: formattedTx
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Create Razorpay order for Wallet Recharge or Subscription Plan
// @route   POST /api/users/wallet/create-order
exports.createRazorpayOrder = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { amount, itemKey } = req.body;
    const item = resolveCatalogItem(itemKey, amount);
    if (!item) {
      return res.status(400).json({ success: false, message: 'Valid pack, plan, or amount (₹10 - ₹50,000) is required.' });
    }

    const { keyId, keySecret, ready } = getRazorpayConfig();
    if (!ready) {
      return res.status(503).json({
        success: false,
        message: 'Razorpay payment gateway server par configured nahi hai (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET missing).'
      });
    }

    const instance = new Razorpay({ key_id: keyId, key_secret: keySecret });
    const options = {
      amount: item.amountInr * 100, // paise
      currency: 'INR',
      receipt: `dc_${Date.now()}`,
      notes: {
        userId: String(userId || ''),
        itemKey: item.itemKey,
        itemType: item.itemType,
        amountInr: String(item.amountInr),
        credits: String(item.credits || 0)
      }
    };

    const order = await instance.orders.create(options);
    if (!order?.id) {
      return res.status(500).json({ success: false, message: 'Could not create Razorpay order' });
    }

    return res.status(200).json({
      success: true,
      ...order,
      keyId,
      itemKey: item.itemKey,
      itemType: item.itemType,
      itemLabel: item.label,
      amountInr: item.amountInr,
      credits: item.credits
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Verify Razorpay HMAC signature & credit Wallet / Activate Plan
// @route   POST /api/users/wallet/verify (and /verify-payment alias)
exports.verifyRazorpayPayment = async (req, res) => {
  try {
    const authUserId = req.user?._id || req.user?.id || req.body.userId;
    if (!authUserId) {
      return res.status(401).json({ success: false, message: 'Unauthorized' });
    }

    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      itemKey,
      amountToAdd
    } = req.body;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ success: false, message: 'Missing Razorpay payment verification fields.' });
    }

    const { keySecret, ready } = getRazorpayConfig();
    if (!ready) {
      return res.status(503).json({ success: false, message: 'Razorpay verification unavailable on server.' });
    }

    const sign = `${razorpay_order_id}|${razorpay_payment_id}`;
    const expectedSign = crypto.createHmac('sha256', keySecret).update(sign).digest('hex');

    if (razorpay_signature !== expectedSign) {
      return res.status(400).json({ success: false, message: 'Invalid signature sent!' });
    }

    const user = await User.findById(authUserId);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    // Idempotency guard against duplicate verify calls
    const alreadyCredited = Array.isArray(user.walletTransactions)
      && user.walletTransactions.some((tx) => tx.paymentId && tx.paymentId === razorpay_payment_id);
    if (alreadyCredited) {
      return res.status(200).json({
        success: true,
        duplicate: true,
        message: 'Payment already verified & credited.',
        walletBalance: user.walletBalance || 0,
        aiCredits: user.aiCredits || 0,
        activePlan: user.activePlan || 'free'
      });
    }

    const item = resolveCatalogItem(itemKey, amountToAdd);
    if (!item) {
      return res.status(400).json({ success: false, message: 'Invalid recharge pack or plan.' });
    }

    const creditsDelta = Number(item.credits || 0);
    user.walletBalance = Number(user.walletBalance || 0) + item.amountInr;
    user.aiCredits = Number(user.aiCredits || 0) + creditsDelta;
    user.freeAiTokens = Number(user.freeAiTokens || 0) + creditsDelta * 100;

    if (item.itemType === 'plan') {
      user.isPremium = true;
      user.activePlan = item.itemKey;
      const baseDate = user.planExpiresAt && new Date(user.planExpiresAt) > new Date()
        ? new Date(user.planExpiresAt)
        : new Date();
      baseDate.setDate(baseDate.getDate() + (item.days || 30));
      user.planExpiresAt = baseDate;
    }

    if (!Array.isArray(user.walletTransactions)) {
      user.walletTransactions = [];
    }
    user.walletTransactions.push({
      id: razorpay_payment_id,
      type: 'credit',
      amount: item.amountInr,
      creditsAdded: creditsDelta,
      description: item.label,
      paymentId: razorpay_payment_id,
      orderId: razorpay_order_id,
      createdAt: new Date()
    });

    await user.save();

    return res.status(200).json({
      success: true,
      message: `Payment verified! ${item.label} activated.`,
      walletBalance: user.walletBalance,
      aiCredits: user.aiCredits,
      activePlan: user.activePlan,
      planExpiresAt: user.planExpiresAt
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};
