const mongoose = require('mongoose');
const CreditParty = require('../models/CreditPartyModel');
const UdharBill = require('../models/UdharBillModel');
const CreditPayment = require('../models/CreditPaymentModel');
const Coupon = require('../models/CouponModel');
const User = require('../models/userModel');
const ReferralRecord = require('../models/ReferralRecordModel');
const creditService = require('../services/creditMandateService');
const referralService = require('../services/referralService');

// @desc    Get all credit parties with summary stats for the merchant
// @route   GET /api/credit-mandate/parties
exports.getParties = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { search, status } = req.query;

    let query = { userId };
    if (status && status !== 'ALL') {
      query.creditLimitStatus = status;
    }
    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { phone: { $regex: search, $options: 'i' } },
        { businessName: { $regex: search, $options: 'i' } }
      ];
    }

    const parties = await CreditParty.find(query)
      .populate('pendingApprovalBillId', 'billNumber totalAmount createdAt handoverStatus')
      .sort({ updatedAt: -1 })
      .lean();

    // Summary Statistics
    let totalSanctionedLimit = 0;
    let totalOutstanding = 0;
    let activePartiesCount = 0;
    let pendingOtpCount = 0;
    let lockedPartiesCount = 0;

    const formattedParties = parties.map(party => {
      const limit = Number(party.creditLimit) || 0;
      const outstanding = Number(party.currentOutstandingBalance) || 0;
      const available = Math.max(0, limit - outstanding);
      const usedPercentage = limit > 0 ? Math.min(100, Math.round((outstanding / limit) * 100)) : 0;

      totalSanctionedLimit += limit;
      totalOutstanding += outstanding;
      if (party.creditLimitStatus === 'ACTIVE') activePartiesCount++;
      if (party.creditLimitStatus === 'PENDING_OTP') pendingOtpCount++;
      if (party.creditLimitStatus === 'LOCKED') lockedPartiesCount++;

      return {
        ...party,
        availableLimit: available,
        usedPercentage
      };
    });

    res.status(200).json({
      success: true,
      stats: {
        totalSanctionedLimit,
        totalOutstanding,
        totalRemainingLimit: Math.max(0, totalSanctionedLimit - totalOutstanding),
        activePartiesCount,
        pendingOtpCount,
        lockedPartiesCount,
        totalPartiesCount: parties.length
      },
      parties: formattedParties
    });
  } catch (error) {
    console.error("Error in getParties:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Create or onboard a new Party
// @route   POST /api/credit-mandate/parties
exports.createParty = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { name, phone, businessName, gstin, address, minBillAmountForStamp, loyaltyTargetVisits } = req.body;

    if (!name || !phone) {
      return res.status(400).json({ success: false, message: 'नाम और मोबाइल नंबर अनिवार्य हैं।' });
    }

    const cleanPhone = String(phone).replace(/\D/g, '');
    const existing = await CreditParty.findOne({ userId, phone: cleanPhone });
    if (existing) {
      return res.status(400).json({ success: false, message: 'इस मोबाइल नंबर से ग्राहक पहले से दर्ज है।' });
    }

    const party = await CreditParty.create({
      userId,
      name: name.trim(),
      phone: cleanPhone,
      businessName: businessName?.trim() || '',
      gstin: gstin?.trim() || '',
      address: address?.trim() || '',
      minBillAmountForStamp: Number(minBillAmountForStamp) || 200,
      loyaltyTargetVisits: Number(loyaltyTargetVisits) || 5
    });

    res.status(201).json({ success: true, party });
  } catch (error) {
    console.error("Error in createParty:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Sanction Credit Limit with Hindi Promissory Mandate & 4-digit OTP
// @route   POST /api/credit-mandate/sanction
exports.sanctionLimit = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { partyId, sanctionedLimit, validityDays } = req.body;

    if (!partyId || !sanctionedLimit || Number(sanctionedLimit) <= 0) {
      return res.status(400).json({ success: false, message: 'कृपया वैध क्रेडिट लिमिट दर्ज करें।' });
    }

    const party = await CreditParty.findOne({ _id: partyId, userId });
    if (!party) {
      return res.status(404).json({ success: false, message: 'ग्राहक नहीं मिला।' });
    }

    const user = await User.findById(userId).lean();
    const shopName = user?.businessName || user?.fullName || 'हमारा प्रतिष्ठान';

    // Generate 4-digit OTP and 30-minute validity
    const otp = creditService.generateOtp();
    const expiry = new Date(Date.now() + 30 * 60 * 1000);
    const limitNum = Number(sanctionedLimit);
    const daysNum = Number(validityDays) || 365;

    const { text, waLink } = creditService.buildPromissoryMandate(
      shopName,
      party.name,
      party.phone,
      limitNum,
      daysNum,
      otp
    );

    party.creditLimit = limitNum;
    party.creditLimitValidityDays = daysNum;
    if (req.body.creditLimitThresholdPct) {
      party.creditLimitThresholdPct = Number(req.body.creditLimitThresholdPct) || 50;
    }
    party.creditLimitOtp = otp;
    party.creditLimitOtpExpiresAt = expiry;
    party.creditLimitAgreementText = text;
    party.creditLimitStatus = 'PENDING_OTP';
    party.isCreditLimitActive = false;

    await party.save();

    res.status(200).json({
      success: true,
      message: 'क्रेडिट लिमिट मैंडेट तैयार है। ग्राहक के WhatsApp पर OTP भेजें।',
      party,
      promissoryText: text,
      waLink
    });
  } catch (error) {
    console.error("Error in sanctionLimit:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Verify 4-digit OTP for Credit Limit Sanction (Activates Credit Line)
// @route   POST /api/credit-mandate/verify-sanction
exports.verifySanctionOtp = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { partyId, submittedOtp } = req.body;

    if (!partyId || !submittedOtp) {
      return res.status(400).json({ success: false, message: 'OTP दर्ज करना अनिवार्य है।' });
    }

    const party = await CreditParty.findOne({ _id: partyId, userId });
    if (!party) {
      return res.status(404).json({ success: false, message: 'ग्राहक नहीं मिला।' });
    }

    if (!party.creditLimitOtp || !party.creditLimitOtpExpiresAt) {
      return res.status(400).json({ success: false, message: 'कोई सक्रिय OTP अनुरोध नहीं मिला। कृपया पुनः OTP भेजें।' });
    }

    if (new Date() > new Date(party.creditLimitOtpExpiresAt)) {
      return res.status(400).json({ success: false, message: 'यह OTP समाप्त (Expired) हो चुका है। कृपया "पुनः OTP भेजें" पर क्लिक करें।' });
    }

    if (String(party.creditLimitOtp).trim() !== String(submittedOtp).trim()) {
      return res.status(400).json({ success: false, message: 'गलत OTP! कृपया ग्राहक के WhatsApp पर प्राप्त सही 4-अंकों का OTP दर्ज करें।' });
    }

    // OTP Verified -> Activate Credit Line
    party.isCreditLimitActive = true;
    party.creditLimitStatus = 'ACTIVE';
    party.creditLimitSanctionedAt = new Date();
    party.creditLimitOtp = null;
    party.creditLimitOtpExpiresAt = null;

    await party.save();

    res.status(200).json({
      success: true,
      message: `बधाई हो! ${party.name} की ₹${party.creditLimit.toLocaleString('en-IN')} की क्रेडिट लिमिट सफलतापूर्वक सक्रिय हो गई है।`,
      party
    });
  } catch (error) {
    console.error("Error in verifySanctionOtp:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Resend Sanction OTP (30-Minute Reuse Window)
// @route   POST /api/credit-mandate/resend-sanction-otp
exports.resendSanctionOtp = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { partyId } = req.body;

    const party = await CreditParty.findOne({ _id: partyId, userId });
    if (!party) return res.status(404).json({ success: false, message: 'ग्राहक नहीं मिला।' });

    const user = await User.findById(userId).lean();
    const shopName = user?.businessName || user?.fullName || 'हमारा प्रतिष्ठान';

    // 30-min OTP reuse logic
    const { otp, expiresAt, isReused } = creditService.getOrReuseOtp(
      party.creditLimitOtp,
      party.creditLimitOtpExpiresAt
    );

    party.creditLimitOtp = otp;
    party.creditLimitOtpExpiresAt = expiresAt;

    const { text, waLink } = creditService.buildPromissoryMandate(
      shopName,
      party.name,
      party.phone,
      party.creditLimit,
      party.creditLimitValidityDays,
      otp
    );
    party.creditLimitAgreementText = text;
    await party.save();

    res.status(200).json({
      success: true,
      message: isReused 
        ? 'मौजूदा OTP के साथ WhatsApp लिंक पुनः तैयार किया गया (30-मिनट विंडो)।'
        : 'नया OTP जनरेट कर WhatsApp लिंक तैयार किया गया।',
      waLink,
      isReused
    });
  } catch (error) {
    console.error("Error in resendSanctionOtp:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Calculate Dynamic 5-Point Statement in Real-time for POS
// @route   POST /api/credit-mandate/calculate-statement
exports.calculateStatement = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { partyId, billAmount } = req.body;

    const party = await CreditParty.findOne({ _id: partyId, userId }).lean();
    if (!party) return res.status(404).json({ success: false, message: 'ग्राहक नहीं मिला।' });

    const amount = Math.max(0, Number(billAmount) || 0);
    const prevBal = Number(party.currentOutstandingBalance) || 0;
    const newBal = prevBal + amount;
    const limit = Number(party.creditLimit) || 0;
    const remaining = Math.max(0, limit - newBal);
    const isOverLimit = newBal > limit;

    res.status(200).json({
      success: true,
      party,
      statement: {
        billAmount: amount,
        previousBalance: prevBal,
        newTotalBalance: newBal,
        sanctionedLimit: limit,
        remainingLimit: remaining,
        isOverLimit,
        hasPendingBillApproval: party.hasPendingBillApproval,
        isCreditActive: party.creditLimitStatus === 'ACTIVE'
      }
    });
  } catch (error) {
    console.error("Error in calculateStatement:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Create Udhar Bill with Gatekeeper Protection & 5-Point Statement
// @route   POST /api/credit-mandate/bills
exports.createBill = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { 
      partyId, 
      items, 
      totalAmount, 
      paymentMode, 
      creditType,
      bypassPendingLock, 
      bypassReason,
      appliedCouponCode
    } = req.body;

    if (!partyId || !totalAmount || Number(totalAmount) <= 0) {
      return res.status(400).json({ success: false, message: 'कृपया वैध बिल विवरण दर्ज करें।' });
    }

    const party = await CreditParty.findOne({ _id: partyId, userId });
    if (!party) return res.status(404).json({ success: false, message: 'ग्राहक नहीं मिला।' });

    const user = await User.findById(userId).lean();
    const shopName = user?.businessName || user?.fullName || 'हमारा प्रतिष्ठान';

    const isDirectUdhar = paymentMode === 'DIRECT_UDHAR' || creditType === 'DIRECT_UDHAR';
    const isLimitKhata = paymentMode === 'LIMIT_KHATA' || creditType === 'LIMIT_KHATA' || paymentMode === 'CREDIT';
    const isCredit = isDirectUdhar || isLimitKhata;
    const finalCreditType = isDirectUdhar ? 'DIRECT_UDHAR' : (isLimitKhata ? 'LIMIT_KHATA' : 'NONE');

    // 🛡️ GATEKEEPER CHECK:
    if (isCredit) {
      if (party.creditLimitStatus !== 'ACTIVE' && party.creditLimitStatus !== 'LOCKED') {
        return res.status(400).json({
          success: false,
          message: `इस ग्राहक का क्रेडिट खाता सक्रिय नहीं है (वर्तमान स्थिति: ${party.creditLimitStatus})। कृपया पहले क्रेडिट लिमिट स्वीकृत करें।`
        });
      }

      // Check if previous bill or threshold milestone is still locked
      if (party.hasPendingBillApproval && !bypassPendingLock) {
        return res.status(400).json({
          success: false,
          isPendingApprovalBlocked: true,
          message: '🛑 पिछला बिल या 50-60% लिमिट माइलस्टोन OTP अभी तक लंबित है! ग्राहक से OTP प्राप्त कर सत्यापित करें, या "काम न रुके (बायपास)" का चयन करें।'
        });
      }
    }

    const billAmount = Number(totalAmount);
    const prevBal = Number(party.currentOutstandingBalance) || 0;
    const newBal = isCredit ? prevBal + billAmount : prevBal;
    const limit = Number(party.creditLimit) || 0;
    const remaining = Math.max(0, limit - newBal);

    const snapshot = {
      previousBalance: prevBal,
      billAmount,
      newTotalBalance: newBal,
      sanctionedLimit: limit,
      remainingLimit: remaining
    };

    const billNumber = `UB-${Date.now().toString().slice(-6)}`;
    const otp = creditService.generateOtp();
    const expiry = new Date(Date.now() + 30 * 60 * 1000);
    const isBypassed = Boolean(bypassPendingLock);

    let requiresOtp = false;
    let isMilestone = false;
    let waLink = '';

    if (isDirectUdhar) {
      // 1. Direct one-off/large bill: requires immediate OTP delivery handover
      requiresOtp = !isBypassed;
      const resMsg = creditService.build5PointDailyStatement(
        shopName,
        party.name,
        party.phone,
        billNumber,
        snapshot,
        otp
      );
      waLink = resMsg.waLink;
    } else if (isLimitKhata) {
      // 2. Revolving running limit khata: e.g. Hardware/routine goods
      const thresholdPct = Number(party.creditLimitThresholdPct) || 50;
      const thresholdAmount = (limit * thresholdPct) / 100;

      // Check if this bill pushes balance across the 50-60% threshold
      const crossesThreshold = limit > 0 && newBal >= thresholdAmount && (party.lastThresholdVerifiedBalance < thresholdAmount || party.hasThresholdOtpPending);

      if (crossesThreshold) {
        isMilestone = true;
        requiresOtp = !isBypassed;
        const resMsg = creditService.buildMilestoneThresholdOtpMessage(
          shopName,
          party.name,
          party.phone,
          billNumber,
          snapshot,
          otp,
          thresholdPct
        );
        waLink = resMsg.waLink;
      } else {
        // Frictionless small bill under threshold or already verified
        requiresOtp = false;
        const resMsg = creditService.buildRunningLimitKhataReceipt(
          shopName,
          party.name,
          party.phone,
          billNumber,
          snapshot
        );
        waLink = resMsg.waLink;
      }
    }

    const bill = await UdharBill.create({
      userId,
      partyId: party._id,
      billNumber,
      items: Array.isArray(items) && items.length > 0 ? items : [{ name: 'विविध सामान (General Goods)', quantity: 1, rate: billAmount, amount: billAmount }],
      totalAmount: billAmount,
      paymentMode: paymentMode || 'CREDIT',
      creditType: finalCreditType,
      isThresholdMilestoneBill: isMilestone,
      creditLineSnapshot: snapshot,
      isCreditLineBill: isCredit,
      isUdharProtected: isCredit,
      otpCode: requiresOtp ? otp : null,
      otpExpiresAt: requiresOtp ? expiry : null,
      handoverStatus: isBypassed ? 'BYPASSED' : (requiresOtp ? 'PENDING_OTP' : 'DELIVERED'),
      isOwnerBypassed: isBypassed,
      ownerBypassedAt: isBypassed ? new Date() : null,
      bypassReason: bypassReason || (isBypassed ? 'Merchant 1-click bypass' : ''),
      waLink,
      rewardCouponApplied: appliedCouponCode || null
    });

    // Update Party state
    if (isCredit) {
      party.currentOutstandingBalance = newBal;
      if (isBypassed) {
        party.hasPendingBillApproval = false;
        party.pendingApprovalBillId = null;
        if (isMilestone) {
          party.hasThresholdOtpPending = false;
          party.lastThresholdVerifiedBalance = newBal;
        }
      } else if (requiresOtp) {
        party.hasPendingBillApproval = true;
        party.pendingApprovalBillId = bill._id;
        if (isMilestone) {
          party.hasThresholdOtpPending = true;
        }
      } else {
        // Frictionless bill: delivered directly without blocking
        party.hasPendingBillApproval = false;
        party.pendingApprovalBillId = null;
      }

      // Check if overlimit
      if (newBal > limit && limit > 0) {
        party.creditLimitStatus = 'LOCKED';
        party.creditLimitLockedReason = `कुल बकाया ₹${newBal.toLocaleString('en-IN')} स्वीकृत लिमिट ₹${limit.toLocaleString('en-IN')} से अधिक हो गया है।`;
      }
    }

    // 🎁 Loyalty & Stamp Card Milestones
    let loyaltyUpdate = null;
    if (billAmount >= (party.minBillAmountForStamp || 200)) {
      party.completedVisitsCount = (party.completedVisitsCount || 0) + 1;
      bill.loyaltyStampAwarded = true;

      // Check if target milestone reached
      const target = party.loyaltyTargetVisits || 5;
      if (party.completedVisitsCount >= target) {
        party.rewardUnlocked = true;
        const newCouponCode = `VIP-GIFT-${party.phone.slice(-4)}-${Date.now().toString().slice(-4)}`;
        party.activeRewardCoupon = newCouponCode;
        
        // 🎟️ Insert into Coupon collection for checkout validation
        try {
          await Coupon.create({
            userId,
            code: newCouponCode,
            title: `${party.name} - ${target}-विजिट्स लॉयल्टी गिफ्ट कूपन`,
            discountType: party.rewardDiscountType || 'FLAT_AMOUNT',
            discountValue: party.rewardDiscountValue || 100,
            minBillAmount: party.minBillAmountForStamp || 200,
            assignedPartyId: party._id,
            assignedPartyName: party.name,
            usageLimit: 1
          });
        } catch (cErr) {
          console.warn('Coupon auto-create notice:', cErr.message);
        }

        // reset stamp count for next cycle
        party.completedVisitsCount = 0;
      }

      const loyaltyMsg = creditService.buildLoyaltyStampMessage(
        shopName,
        party.name,
        party.phone,
        party.completedVisitsCount,
        target,
        party.rewardUnlocked,
        party.activeRewardCoupon
      );

      loyaltyUpdate = {
        completedVisits: party.completedVisitsCount,
        targetVisits: target,
        rewardUnlocked: party.rewardUnlocked,
        activeRewardCoupon: party.activeRewardCoupon,
        loyaltyWaLink: loyaltyMsg.waLink
      };
    }

    // 🎟️ Mark coupon as redeemed if one was applied
    if (appliedCouponCode) {
      try {
        const coupon = await Coupon.findOne({ userId, code: String(appliedCouponCode).trim().toUpperCase() });
        if (coupon) {
          coupon.timesUsed = (coupon.timesUsed || 0) + 1;
          if (coupon.timesUsed >= (coupon.usageLimit || 1)) {
            coupon.status = 'REDEEMED';
          }
          await coupon.save();
        }
      } catch (cpnErr) {
        console.warn('Coupon redemption update notice:', cpnErr.message);
      }
    }

    await party.save();
    await bill.save();

    res.status(201).json({
      success: true,
      message: isBypassed 
        ? 'बिल बायपास मोड ("काम न रुके") में तुरंत दर्ज हो गया है।' 
        : 'उधार बिल जनरेट हुआ। ग्राहक के WhatsApp पर 5-बिंदु हिसाब व OTP भेजा गया है।',
      bill,
      party,
      waLink,
      loyaltyUpdate
    });
  } catch (error) {
    console.error("Error in createBill:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Verify Bill Delivery OTP (Cashier-proof Handover Unlock)
// @route   POST /api/credit-mandate/verify-bill-otp
exports.verifyBillOtp = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { billId, submittedOtp } = req.body;

    if (!billId || !submittedOtp) {
      return res.status(400).json({ success: false, message: 'OTP दर्ज करना अनिवार्य है।' });
    }

    const bill = await UdharBill.findOne({ _id: billId, userId });
    if (!bill) return res.status(404).json({ success: false, message: 'बिल नहीं मिला।' });

    if (bill.handoverStatus === 'DELIVERED') {
      return res.status(200).json({ success: true, message: 'यह बिल पहले से डिलीवर व सत्यापित है।' });
    }

    if (!bill.otpCode || !bill.otpExpiresAt) {
      return res.status(400).json({ success: false, message: 'इस बिल का कोई सक्रिय OTP नहीं मिला।' });
    }

    if (new Date() > new Date(bill.otpExpiresAt)) {
      return res.status(400).json({ success: false, message: 'OTP समाप्त हो चुका है। कृपया "पुनः OTP भेजें" दबाएं।' });
    }

    if (String(bill.otpCode).trim() !== String(submittedOtp).trim()) {
      return res.status(400).json({ success: false, message: 'गलत OTP! ग्राहक के WhatsApp पर आया सही 4-अंकों का OTP दर्ज करें।' });
    }

    // OTP Verified
    bill.handoverStatus = 'DELIVERED';
    await bill.save();

    // Release party Gatekeeper lock
    const party = await CreditParty.findById(bill.partyId);
    if (party) {
      if (bill.isThresholdMilestoneBill) {
        party.hasThresholdOtpPending = false;
        party.lastThresholdVerifiedBalance = party.currentOutstandingBalance;
      }
      if (String(party.pendingApprovalBillId) === String(bill._id)) {
        party.hasPendingBillApproval = false;
        party.pendingApprovalBillId = null;
      }
      await party.save();
    }

    res.status(200).json({
      success: true,
      message: '✅ माल हैंडओवर सफलतापूर्वक सत्यापित हुआ! Gatekeeper अनलॉक हो गया है।',
      bill,
      party
    });
  } catch (error) {
    console.error("Error in verifyBillOtp:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Resend Bill OTP (30-Minute Reuse Window)
// @route   POST /api/credit-mandate/resend-bill-otp
exports.resendBillOtp = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { billId } = req.body;

    const bill = await UdharBill.findOne({ _id: billId, userId }).populate('partyId');
    if (!bill) return res.status(404).json({ success: false, message: 'बिल नहीं मिला।' });

    const user = await User.findById(userId).lean();
    const shopName = user?.businessName || user?.fullName || 'हमारा प्रतिष्ठान';

    const { otp, expiresAt, isReused } = creditService.getOrReuseOtp(
      bill.otpCode,
      bill.otpExpiresAt
    );

    bill.otpCode = otp;
    bill.otpExpiresAt = expiresAt;

    const { waLink } = creditService.build5PointDailyStatement(
      shopName,
      bill.partyId.name,
      bill.partyId.phone,
      bill.billNumber,
      bill.creditLineSnapshot,
      otp
    );
    bill.waLink = waLink;
    await bill.save();

    res.status(200).json({
      success: true,
      message: isReused 
        ? 'मौजूदा OTP के साथ 5-बिंदु हिसाब WhatsApp लिंक पुनः तैयार किया गया।' 
        : 'नया OTP जनरेट कर WhatsApp लिंक तैयार किया गया।',
      waLink,
      isReused
    });
  } catch (error) {
    console.error("Error in resendBillOtp:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Merchant 1-Click "काम न रुके" Manual Bypass
// @route   POST /api/credit-mandate/bypass-bill
exports.bypassBill = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { billId, reason } = req.body;

    const bill = await UdharBill.findOne({ _id: billId, userId });
    if (!bill) return res.status(404).json({ success: false, message: 'बिल नहीं मिला।' });

    bill.handoverStatus = 'BYPASSED';
    bill.isOwnerBypassed = true;
    bill.ownerBypassedAt = new Date();
    bill.bypassReason = reason || 'काउंटर सुचारू रखने के लिए व्यापारी द्वारा बायपास';
    await bill.save();

    // Release Gatekeeper lock
    const party = await CreditParty.findById(bill.partyId);
    if (party) {
      if (bill.isThresholdMilestoneBill) {
        party.hasThresholdOtpPending = false;
        party.lastThresholdVerifiedBalance = party.currentOutstandingBalance;
      }
      if (String(party.pendingApprovalBillId) === String(bill._id)) {
        party.hasPendingBillApproval = false;
        party.pendingApprovalBillId = null;
      }
      await party.save();
    }

    res.status(200).json({
      success: true,
      message: '⚡ "काम न रुके": बिल तुरंत बायपास कर दिया गया और Gatekeeper अनलॉक हो गया।',
      bill,
      party
    });
  } catch (error) {
    console.error("Error in bypassBill:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Record Payment Received & Auto-Unlock Credit Limit if within bounds
// @route   POST /api/credit-mandate/payments
exports.recordPayment = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { partyId, amount, paymentMode, referenceNote } = req.body;

    if (!partyId || !amount || Number(amount) <= 0) {
      return res.status(400).json({ success: false, message: 'कृपया वैध भुगतान राशि दर्ज करें।' });
    }

    const party = await CreditParty.findOne({ _id: partyId, userId });
    if (!party) return res.status(404).json({ success: false, message: 'ग्राहक नहीं मिला।' });

    const user = await User.findById(userId).lean();
    const shopName = user?.businessName || user?.fullName || 'हमारा प्रतिष्ठान';

    const payAmount = Number(amount);
    const prevBal = Number(party.currentOutstandingBalance) || 0;
    const newBal = Math.max(0, prevBal - payAmount);

    party.currentOutstandingBalance = newBal;

    // 🔓 AUTOMATIC LIMIT RESTORATION & UNLOCK:
    // If balance falls within sanctioned limit, unlock LOCKED party to ACTIVE!
    let autoUnlocked = false;
    if (party.creditLimitStatus === 'LOCKED' && newBal <= party.creditLimit) {
      party.creditLimitStatus = 'ACTIVE';
      party.creditLimitLockedReason = '';
      autoUnlocked = true;
    }

    await party.save();

    // Generate WhatsApp Payment Receipt
    const { waLink } = creditService.buildPaymentReceipt(
      shopName,
      party.name,
      party.phone,
      payAmount,
      paymentMode || 'CASH',
      prevBal,
      newBal,
      party.creditLimit
    );

    const payment = await CreditPayment.create({
      userId,
      partyId: party._id,
      amount: payAmount,
      paymentType: 'received',
      paymentMode: paymentMode || 'CASH',
      referenceNote: referenceNote?.trim() || '',
      previousBalance: prevBal,
      newBalance: newBal,
      waReceiptLink: waLink
    });

    res.status(201).json({
      success: true,
      message: autoUnlocked 
        ? `₹${payAmount.toLocaleString('en-IN')} की जमा प्रविष्टि हो गई। बैलेंस सीमा में आने पर खाता स्वतः "ACTIVE" अनलॉक हो गया है!`
        : `₹${payAmount.toLocaleString('en-IN')} की जमा प्रविष्टि दर्ज हो गई।`,
      payment,
      party,
      waReceiptLink: waLink,
      autoUnlocked
    });
  } catch (error) {
    console.error("Error in recordPayment:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Get Bills List
// @route   GET /api/credit-mandate/bills
exports.getBills = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { partyId, status, limit = 50 } = req.query;

    let query = { userId };
    if (partyId) query.partyId = partyId;
    if (status && status !== 'ALL') query.handoverStatus = status;

    const bills = await UdharBill.find(query)
      .populate('partyId', 'name phone businessName creditLimit currentOutstandingBalance creditLimitStatus')
      .sort({ createdAt: -1 })
      .limit(Number(limit))
      .lean();

    res.status(200).json({ success: true, count: bills.length, bills });
  } catch (error) {
    console.error("Error in getBills:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Get Party Ledger History (Bills + Payments chronological)
// @route   GET /api/credit-mandate/party/:partyId/ledger
exports.getPartyLedger = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { partyId } = req.params;

    const party = await CreditParty.findOne({ _id: partyId, userId }).lean();
    if (!party) return res.status(404).json({ success: false, message: 'ग्राहक नहीं मिला।' });

    const bills = await UdharBill.find({ userId, partyId }).sort({ createdAt: -1 }).lean();
    const payments = await CreditPayment.find({ userId, partyId }).sort({ createdAt: -1 }).lean();

    // Merge & sort chronologically
    const ledger = [
      ...bills.map(b => ({
        type: 'DEBIT_BILL',
        id: b._id,
        date: b.createdAt,
        billNumber: b.billNumber,
        amount: b.totalAmount,
        status: b.handoverStatus,
        isOwnerBypassed: b.isOwnerBypassed,
        details: b.items?.map(i => `${i.name} (x${i.quantity})`).join(', ') || 'उधार माल'
      })),
      ...payments.map(p => ({
        type: 'CREDIT_PAYMENT',
        id: p._id,
        date: p.createdAt,
        amount: p.amount,
        paymentMode: p.paymentMode,
        note: p.referenceNote || 'खाते में जमा',
        prevBalance: p.previousBalance,
        newBalance: p.newBalance
      }))
    ].sort((a, b) => new Date(b.date) - new Date(a.date));

    res.status(200).json({
      success: true,
      party,
      ledger
    });
  } catch (error) {
    console.error("Error in getPartyLedger:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Generate UPI Mandate URI for party
// @route   POST /api/credit-mandate/generate-upi-mandate
exports.generateUpiMandate = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { partyId, vpa, cycle = 'MONTHLY', maxAmount } = req.body;

    const party = await CreditParty.findOne({ _id: partyId, userId });
    if (!party) return res.status(404).json({ success: false, message: 'ग्राहक नहीं मिला।' });

    const user = await User.findById(userId).lean();
    const merchantName = user?.businessName || user?.fullName || 'DealClose Merchant';

    const mandateUri = creditService.buildUpiMandateUri(
      vpa || party.upiMandateVpa,
      merchantName,
      maxAmount || party.creditLimit || 10000,
      cycle
    );

    if (vpa) {
      party.upiMandateVpa = vpa;
      party.mandateCycle = cycle;
      party.mandateMaxAmount = Number(maxAmount) || party.creditLimit || 10000;
      party.hasActiveUpiMandate = true;
      await party.save();
    }

    res.status(200).json({
      success: true,
      mandateUri,
      party
    });
  } catch (error) {
    console.error("Error in generateUpiMandate:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Validate Coupon Code for POS Billing
// @route   POST /api/credit-mandate/coupons/validate
exports.validateCoupon = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { code, billAmount, partyId } = req.body;

    if (!code) {
      return res.status(400).json({ success: false, message: 'कूपन कोड दर्ज करें।' });
    }

    const coupon = await Coupon.findOne({ 
      userId, 
      code: String(code).trim().toUpperCase() 
    });

    if (!coupon) {
      return res.status(404).json({ success: false, message: 'अमान्य कूपन कोड (Coupon not found)।' });
    }

    if (coupon.status !== 'ACTIVE') {
      return res.status(400).json({ 
        success: false, 
        message: `यह कूपन पहले ही ${coupon.status === 'REDEEMED' ? 'उपयोग (Redeemed)' : 'समाप्त'} हो चुका है।` 
      });
    }

    if (coupon.validUntil && new Date() > new Date(coupon.validUntil)) {
      coupon.status = 'EXPIRED';
      await coupon.save();
      return res.status(400).json({ success: false, message: 'यह कूपन समाप्त (Expired) हो चुका है।' });
    }

    if (coupon.timesUsed >= (coupon.usageLimit || 1)) {
      coupon.status = 'REDEEMED';
      await coupon.save();
      return res.status(400).json({ success: false, message: 'इस कूपन की अधिकतम उपयोग सीमा पूरी हो चुकी है।' });
    }

    if (partyId && coupon.assignedPartyId && String(coupon.assignedPartyId) !== String(partyId)) {
      return res.status(400).json({ 
        success: false, 
        message: `यह कूपन विशेष रूप से केवल ${coupon.assignedPartyName || 'दूसरे ग्राहक'} के लिए मान्य है।` 
      });
    }

    const total = Number(billAmount) || 0;
    if (coupon.minBillAmount > 0 && total < coupon.minBillAmount) {
      return res.status(400).json({ 
        success: false, 
        message: `इस कूपन के लिए न्यूनतम बिल राशि ₹${coupon.minBillAmount.toLocaleString('en-IN')} होनी चाहिए।` 
      });
    }

    // Calculate discount
    let discountAmount = 0;
    if (coupon.discountType === 'FLAT_AMOUNT') {
      discountAmount = Math.min(coupon.discountValue, total);
    } else if (coupon.discountType === 'PERCENTAGE') {
      const calculated = (total * coupon.discountValue) / 100;
      discountAmount = Math.min(calculated, coupon.maxDiscountAmount || 1000);
    }

    res.status(200).json({
      success: true,
      valid: true,
      discountAmount,
      freeItemName: coupon.freeItemName || null,
      coupon: {
        code: coupon.code,
        title: coupon.title,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
        freeItemName: coupon.freeItemName
      },
      message: `✅ कूपन "${coupon.code}" लागू हुआ! ₹${discountAmount.toLocaleString('en-IN')} की छूट मिलेगी।`
    });
  } catch (error) {
    console.error("Error in validateCoupon:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Get all Coupons for Merchant
// @route   GET /api/credit-mandate/coupons
exports.getCoupons = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { status } = req.query;
    let query = { userId };
    if (status && status !== 'ALL') query.status = status;

    const coupons = await Coupon.find(query).sort({ createdAt: -1 }).lean();
    res.status(200).json({ success: true, count: coupons.length, coupons });
  } catch (error) {
    console.error("Error in getCoupons:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Create Promotional or Loyalty Coupon
// @route   POST /api/credit-mandate/coupons
exports.createCoupon = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { code, title, discountType, discountValue, freeItemName, minBillAmount, maxDiscountAmount, usageLimit, validDays } = req.body;

    if (!code || !discountValue) {
      return res.status(400).json({ success: false, message: 'कूपन कोड और डिस्काउंट राशि अनिवार्य हैं।' });
    }

    const existing = await Coupon.findOne({ userId, code: String(code).trim().toUpperCase() });
    if (existing) {
      return res.status(400).json({ success: false, message: 'इस कोड का कूपन पहले से मौजूद है।' });
    }

    const validUntil = new Date(Date.now() + (Number(validDays) || 30) * 24 * 60 * 60 * 1000);

    const coupon = await Coupon.create({
      userId,
      code: String(code).trim().toUpperCase(),
      title: title?.trim() || 'स्पेशल डिस्काउंट कूपन',
      discountType: discountType || 'FLAT_AMOUNT',
      discountValue: Number(discountValue),
      freeItemName: freeItemName?.trim() || '',
      minBillAmount: Number(minBillAmount) || 0,
      maxDiscountAmount: Number(maxDiscountAmount) || 1000,
      usageLimit: Number(usageLimit) || 1,
      validUntil
    });

    res.status(201).json({ success: true, message: `कूपन "${coupon.code}" तैयार हो गया!`, coupon });
  } catch (error) {
    console.error("Error in createCoupon:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Punch Stamp for Customer (Standalone, no bill required)
// @route   POST /api/credit-mandate/stamps/punch
exports.punchStamp = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const shopName = req.user?.businessName || req.user?.name || req.user?.brandKit?.businessName || 'प्रतिष्ठान';
    const { name, phone, city, targetVisits, rewardDescription, rewardDiscountType, rewardDiscountValue, qrCode } = req.body;

    let rawPhone = phone || qrCode || '';
    if (rawPhone.includes('dealclose-stamp:')) {
      rawPhone = rawPhone.split('dealclose-stamp:')[1];
    }
    const cleanPhone = String(rawPhone).replace(/\D/g, '').slice(-10);
    if (cleanPhone.length !== 10) {
      return res.status(400).json({ success: false, message: 'कृपया 10 अंकों का मान्य मोबाइल नंबर या वैध ग्राहक QR कोड दें।' });
    }

    let party = await CreditParty.findOne({ userId, phone: cleanPhone });
    const target = Number(targetVisits) || (party ? party.loyaltyTargetVisits : 5);

    if (!party) {
      party = new CreditParty({
        userId,
        name: (name?.trim()) || 'सम्मानित ग्राहक',
        phone: cleanPhone,
        city: city?.trim() || '',
        loyaltyTargetVisits: target,
        rewardDescription: rewardDescription?.trim() || '1 मुफ़्त विशेष उपहार',
        rewardDiscountType: rewardDiscountType || 'FREE_ITEM',
        rewardDiscountValue: Number(rewardDiscountValue) || 100,
        completedVisitsCount: 1
      });
    } else {
      if (name?.trim()) party.name = name.trim();
      if (city?.trim()) party.city = city.trim();
      if (targetVisits) party.loyaltyTargetVisits = target;
      if (rewardDescription?.trim()) party.rewardDescription = rewardDescription.trim();
      if (rewardDiscountType) party.rewardDiscountType = rewardDiscountType;
      if (rewardDiscountValue) party.rewardDiscountValue = Number(rewardDiscountValue);

      party.completedVisitsCount = (party.completedVisitsCount || 0) + 1;
    }

    let rewardUnlockedNow = false;
    let unlockedCouponCode = null;

    if (party.completedVisitsCount >= target) {
      rewardUnlockedNow = true;
      party.rewardUnlocked = true;
      unlockedCouponCode = `GIFT-${cleanPhone.slice(-4)}-${Math.floor(1000 + Math.random() * 9000)}`;
      party.activeRewardCoupon = unlockedCouponCode;

      // Auto create coupon
      try {
        await Coupon.create({
          userId,
          code: unlockedCouponCode,
          title: `${party.name} - ${target} विजिट्स लॉयल्टी उपहार (${party.rewardDescription || 'मुफ़्त गिफ्ट'})`,
          discountType: party.rewardDiscountType || 'FREE_ITEM',
          discountValue: party.rewardDiscountValue || 100,
          freeItemName: party.rewardDescription || 'मुफ़्त उपहार',
          customerPhone: party.phone,
          customerCity: party.city || '',
          assignedPartyId: party._id,
          assignedPartyName: party.name,
          usageLimit: 1
        });
      } catch (cErr) {
        console.warn('Loyalty reward coupon create notice:', cErr.message);
      }

      // Reset count for next milestone cycle
      party.completedVisitsCount = 0;
    }

    await party.save();

    const currentVisitsForMsg = rewardUnlockedNow ? target : party.completedVisitsCount;
    const { text, waLink } = creditService.buildLoyaltyStampMessage(
      shopName,
      party.name,
      party.phone,
      currentVisitsForMsg,
      target,
      rewardUnlockedNow,
      unlockedCouponCode,
      party.city,
      party.rewardDescription
    );

    res.status(200).json({
      success: true,
      party,
      rewardUnlocked: rewardUnlockedNow,
      unlockedCouponCode,
      completedVisits: currentVisitsForMsg,
      targetVisits: target,
      messageText: text,
      waLink,
      message: rewardUnlockedNow 
        ? `🎉 बधाई! ${party.name} के ${target} स्टैम्प्स पूरे हो गए! कूपन: ${unlockedCouponCode}` 
        : `⭐ स्टैम्प लग गया! कुल विजिट्स: ${party.completedVisitsCount}/${target}`
    });
  } catch (error) {
    console.error("Error in punchStamp:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Get all loyalty stamp customers
// @route   GET /api/credit-mandate/stamps/customers
exports.getStampCustomers = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const customers = await CreditParty.find({ userId })
      .select('name phone city loyaltyTargetVisits completedVisitsCount rewardUnlocked activeRewardCoupon rewardDescription rewardDiscountType rewardDiscountValue updatedAt')
      .sort({ updatedAt: -1 })
      .lean();

    res.status(200).json({ success: true, count: customers.length, customers });
  } catch (error) {
    console.error("Error in getStampCustomers:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Create unique customer coupon & generate WhatsApp link
// @route   POST /api/credit-mandate/coupons/create-unique
exports.createUniqueCoupon = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const shopName = req.user?.businessName || req.user?.name || 'प्रतिष्ठान';
    const { 
      customerName, 
      customerPhone, 
      customerCity, 
      code, 
      title, 
      discountType, 
      discountValue, 
      freeItemName, 
      minBillAmount, 
      maxDiscountAmount, 
      validDays 
    } = req.body;

    if (!customerPhone) {
      return res.status(400).json({ success: false, message: 'ग्राहक का मोबाइल नंबर दर्ज करें।' });
    }

    const cleanPhone = String(customerPhone).replace(/\D/g, '').slice(-10);
    const finalCode = (code?.trim() || `OFFER-${Math.floor(1000 + Math.random() * 9000)}`).toUpperCase();

    const existing = await Coupon.findOne({ userId, code: finalCode });
    if (existing) {
      return res.status(400).json({ success: false, message: `कूपन कोड "${finalCode}" पहले से उपयोग में है।` });
    }

    const validUntil = new Date(Date.now() + (Number(validDays) || 30) * 24 * 60 * 60 * 1000);

    let displayTitle = title?.trim();
    if (!displayTitle) {
      if (discountType === 'FREE_ITEM') {
        displayTitle = `${freeItemName || 'मुफ़्त उपहार'} (Free Item)`;
      } else if (discountType === 'PERCENTAGE') {
        displayTitle = `${discountValue}% छूट (Discount)`;
      } else {
        displayTitle = `₹${discountValue} सीधी छूट (Flat Off)`;
      }
    }

    const coupon = await Coupon.create({
      userId,
      code: finalCode,
      title: displayTitle,
      discountType: discountType || 'FLAT_AMOUNT',
      discountValue: Number(discountValue) || 50,
      freeItemName: freeItemName?.trim() || '',
      minBillAmount: Number(minBillAmount) || 0,
      maxDiscountAmount: Number(maxDiscountAmount) || 1000,
      customerPhone: cleanPhone,
      customerCity: customerCity?.trim() || '',
      assignedPartyName: customerName?.trim() || 'सम्मानित ग्राहक',
      usageLimit: 1,
      validUntil
    });

    const { text, waLink } = creditService.buildCouponWhatsAppMessage(
      shopName,
      customerName?.trim() || 'ग्राहक',
      cleanPhone,
      coupon.code,
      coupon.title,
      coupon.validUntil,
      customerCity?.trim() || ''
    );

    res.status(201).json({
      success: true,
      coupon,
      messageText: text,
      waLink,
      message: `कूपन "${coupon.code}" तैयार! WhatsApp पर भेजने के लिए लिंक तैयार है।`
    });
  } catch (error) {
    console.error("Error in createUniqueCoupon:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Redeem Desk: Lookup Coupon by code or phone
// @route   GET /api/credit-mandate/coupons/lookup
exports.lookupCoupon = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { query } = req.query;

    if (!query) {
      return res.status(400).json({ success: false, message: 'कूपन कोड या मोबाइल नंबर दर्ज करें।' });
    }

    const clean = String(query).trim().toUpperCase();
    const cleanPhone = String(query).replace(/\D/g, '').slice(-10);

    const coupons = await Coupon.find({
      userId,
      $or: [
        { code: clean },
        ...(cleanPhone ? [{ customerPhone: cleanPhone }] : [])
      ]
    }).sort({ createdAt: -1 }).limit(10).lean();

    if (!coupons || coupons.length === 0) {
      return res.status(404).json({ success: false, message: 'कोई कूपन नहीं मिला।' });
    }

    res.status(200).json({ success: true, count: coupons.length, coupons });
  } catch (error) {
    console.error("Error in lookupCoupon:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Redeem Desk: Mark Coupon as REDEEMED
// @route   POST /api/credit-mandate/coupons/redeem
exports.redeemCoupon = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { code } = req.body;

    if (!code) {
      return res.status(400).json({ success: false, message: 'कूपन कोड दर्ज करें।' });
    }

    const coupon = await Coupon.findOne({ 
      userId, 
      code: String(code).trim().toUpperCase() 
    });

    if (!coupon) {
      return res.status(404).json({ success: false, message: 'कूपन नहीं मिला।' });
    }

    if (coupon.status === 'REDEEMED' || coupon.timesUsed >= (coupon.usageLimit || 1)) {
      return res.status(400).json({ 
        success: false, 
        message: `यह कूपन पहले ही ${coupon.redeemedAt ? new Date(coupon.redeemedAt).toLocaleString('hi-IN') : ''} को रिडीम हो चुका है!` 
      });
    }

    if (coupon.validUntil && new Date() > new Date(coupon.validUntil)) {
      coupon.status = 'EXPIRED';
      await coupon.save();
      return res.status(400).json({ success: false, message: 'यह कूपन समाप्त (Expired) हो चुका है।' });
    }

    coupon.status = 'REDEEMED';
    coupon.timesUsed = (coupon.timesUsed || 0) + 1;
    coupon.redeemedAt = new Date();
    await coupon.save();

    // Double-Sided Referral Hook: When Friend redeems Welcome Coupon, auto-reward Referrer with SAME incentive!
    let referrerReward = null;
    if (coupon.referralMeta?.couponRole === 'FRIEND_WELCOME' || coupon.referralMeta?.referralId) {
      const refRec = coupon.referralMeta?.referralId
        ? await ReferralRecord.findById(coupon.referralMeta.referralId)
        : await ReferralRecord.findOne({ userId, welcomeCouponCode: coupon.code });

      if (refRec && refRec.status !== 'BOTH_REWARDED') {
        const unlocked = await referralService.unlockReferrerRewardCoupon({
          merchantId: userId,
          referralRecord: refRec
        });
        if (!unlocked.alreadyRewarded && unlocked.rewardCoupon) {
          referrerReward = {
            code: unlocked.rewardCoupon.code,
            referrerName: refRec.referrerName,
            referrerPhone: refRec.referrerPhone,
            rewardLabel: unlocked.rewardLabel,
            sentViaApi: unlocked.sentViaApi,
            waLink: unlocked.waLink
          };
        }
      }
    }

    res.status(200).json({
      success: true,
      coupon,
      referrerReward,
      message: referrerReward
        ? `🎉 कूपन "${coupon.code}" रिडीम हुआ और रेफरर ${referrerReward.referrerName} को भी सेम ${referrerReward.rewardLabel} कूपन (${referrerReward.code}) मिल गया!`
        : `🎉 कूपन "${coupon.code}" सफलतापूर्वक रिडीम कर लिया गया! ग्राहक: ${coupon.assignedPartyName || 'ग्राहक'}`
    });
  } catch (error) {
    console.error("Error in redeemCoupon:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Public View: Get Customer Digital Pass by Phone (No login required)
// @route   GET /api/credit-mandate/public/pass/:phone
exports.getPublicCustomerPass = async (req, res) => {
  try {
    const { phone } = req.params;
    const { merchantId } = req.query;

    const cleanPhone = String(phone).replace(/\D/g, '').slice(-10);
    if (!cleanPhone || cleanPhone.length !== 10) {
      return res.status(400).json({ success: false, message: 'कृपया 10 अंकों का मान्य मोबाइल नंबर दर्ज करें।' });
    }

    let partyQuery = { phone: cleanPhone };
    if (merchantId && mongoose.Types.ObjectId.isValid(merchantId)) {
      partyQuery.userId = merchantId;
    }

    const party = await CreditParty.findOne(partyQuery).sort({ updatedAt: -1 }).lean();

    let merchant = null;
    if (party?.userId && mongoose.Types.ObjectId.isValid(party.userId)) {
      merchant = await User.findById(party.userId).select('name fullName businessName brandKit phone loyaltyReferralConfig').lean();
    } else if (merchantId && mongoose.Types.ObjectId.isValid(merchantId)) {
      merchant = await User.findById(merchantId).select('name fullName businessName brandKit phone loyaltyReferralConfig').lean();
    }

    const shopName = merchant?.brandKit?.businessName || merchant?.businessName || merchant?.fullName || merchant?.name || 'पार्टनर स्टोर';
    const shopPhone = merchant?.brandKit?.phone || merchant?.phone || '';
    const shopAddress = merchant?.brandKit?.address || '';
    const resolvedMerchantId = merchant?._id ? String(merchant._id) : (merchantId || '');

    // Active coupons & Double-Sided Referral history for this customer
    const [coupons, myReferrals] = await Promise.all([
      Coupon.find({ customerPhone: cleanPhone, status: 'ACTIVE' }).sort({ createdAt: -1 }).lean(),
      resolvedMerchantId && mongoose.Types.ObjectId.isValid(resolvedMerchantId)
        ? ReferralRecord.find({ userId: resolvedMerchantId, referrerPhone: cleanPhone }).sort({ createdAt: -1 }).lean()
        : Promise.resolve([])
    ]);

    const refCfg = merchant?.loyaltyReferralConfig || {};
    const frontendOrigin = process.env.FRONTEND_URL || 'https://dealcloseai.in';
    const myReferralCode = referralService.getCustomerReferralCode(cleanPhone);
    const myReferralLink = resolvedMerchantId
      ? `${frontendOrigin}/register-loyalty/${resolvedMerchantId}?ref=${cleanPhone}`
      : `${frontendOrigin}/register-loyalty?ref=${cleanPhone}`;

    const referralProgram = {
      enabled: refCfg.enabled !== false,
      discountType: refCfg.discountType || 'FLAT_AMOUNT',
      discountValue: Number(refCfg.discountValue || 100),
      rewardTrigger: refCfg.rewardTrigger || 'ON_FIRST_REDEEM',
      headline: refCfg.headline || 'Dost ko Layein — Dono Ko Same Reward Milega!',
      myReferralCode,
      myReferralLink,
      totalReferred: myReferrals.length,
      totalRewarded: myReferrals.filter((r) => r.status === 'BOTH_REWARDED').length,
      referrals: myReferrals.map((r) => ({
        id: String(r._id),
        refereeName: r.refereeName,
        refereePhoneMasked: r.refereePhone ? `XXXXXX${r.refereePhone.slice(-4)}` : '',
        status: r.status,
        rewardValue: r.rewardValue,
        rewardType: r.rewardType,
        rewardCouponCode: r.referrerRewardCouponCode || '',
        joinedAt: r.joinedAt,
        rewardedAt: r.rewardedAt
      }))
    };

    const customerData = party ? {
      name: party.name,
      phone: party.phone,
      city: party.city || '',
      completedVisits: party.completedVisitsCount || 0,
      targetVisits: party.loyaltyTargetVisits || 5,
      rewardUnlocked: !!party.rewardUnlocked,
      activeRewardCoupon: party.activeRewardCoupon || null,
      rewardDescription: party.rewardDescription || 'विशेष उपहार / डिस्काउंट',
      rewardDiscountType: party.rewardDiscountType || 'FREE_ITEM',
      rewardDiscountValue: party.rewardDiscountValue || 100,
      qrData: `dealclose-stamp:${party.phone}`
    } : {
      name: 'सम्मानित ग्राहक',
      phone: cleanPhone,
      city: '',
      completedVisits: 0,
      targetVisits: 5,
      rewardUnlocked: false,
      activeRewardCoupon: null,
      rewardDescription: 'विशेष उपहार / डिस्काउंट',
      rewardDiscountType: 'FREE_ITEM',
      rewardDiscountValue: 100,
      qrData: `dealclose-stamp:${cleanPhone}`
    };

    res.status(200).json({
      success: true,
      customer: customerData,
      shop: {
        id: merchant?._id || null,
        name: shopName,
        phone: shopPhone,
        address: shopAddress
      },
      coupons: coupons || [],
      referralProgram
    });
  } catch (error) {
    console.error("Error in getPublicCustomerPass:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Public Walk-in: Register customer from Counter QR (No login required)
// @route   POST /api/credit-mandate/public/register-walkin
exports.publicRegisterWalkin = async (req, res) => {
  try {
    const { merchantId, name, phone, city } = req.body;
    const rawReferredBy = req.body?.referredBy || req.body?.ref || req.query?.ref || '';

    if (!phone) {
      return res.status(400).json({ success: false, message: 'मोबाइल नंबर अनिवार्य है।' });
    }

    const cleanPhone = String(phone).replace(/\D/g, '').slice(-10);
    if (cleanPhone.length !== 10) {
      return res.status(400).json({ success: false, message: 'कृपया 10 अंकों का मान्य मोबाइल नंबर दें।' });
    }

    // Determine target merchant
    let targetUserId = (merchantId && mongoose.Types.ObjectId.isValid(merchantId)) ? merchantId : null;
    if (!targetUserId) {
      const defaultUser = await User.findOne({ role: 'owner' }).select('_id').lean();
      targetUserId = defaultUser?._id;
    }

    if (!targetUserId) {
      return res.status(400).json({ success: false, message: 'स्टोर आईडी अमान्य है।' });
    }

    const merchant = await User.findById(targetUserId)
      .select('name fullName businessName brandKit phone whatsappConfig loyaltyReferralConfig')
      .lean();
    const shopName = merchant?.brandKit?.businessName || merchant?.businessName || merchant?.fullName || 'पार्टनर स्टोर';

    let party = await CreditParty.findOne({ userId: targetUserId, phone: cleanPhone });
    const isNew = !party;

    if (!party) {
      party = new CreditParty({
        userId: targetUserId,
        name: (name?.trim()) || 'सम्मानित ग्राहक',
        phone: cleanPhone,
        city: city?.trim() || '',
        loyaltyTargetVisits: 5,
        completedVisitsCount: 0,
        rewardDescription: '1 मुफ़्त विशेष उपहार',
        registeredVia: rawReferredBy ? 'REFERRAL_LINK' : 'COUNTER_QR',
        referralCode: referralService.getCustomerReferralCode(cleanPhone),
        passSentOnWhatsApp: false
      });
      await party.save();
    } else {
      if (name?.trim() && party.name === 'सम्मानित ग्राहक') {
        party.name = name.trim();
      }
      if (city?.trim() && !party.city) {
        party.city = city.trim();
      }
      if (!party.referralCode) {
        party.referralCode = referralService.getCustomerReferralCode(cleanPhone);
      }
      await party.save();
    }

    // Process Double-Sided Referral if customer joined via a Friend's Link / Code
    let referralSummary = null;
    if (rawReferredBy) {
      referralSummary = await referralService.processCustomerReferralOnWalkin({
        merchant,
        refereeParty: party,
        rawRefInput: rawReferredBy
      });
    }

    // Prepare WhatsApp link so customer can bookmark/open their digital pass
    const passUrl = `${process.env.FRONTEND_URL || 'https://dealcloseai.in'}/pass/${cleanPhone}?merchantId=${targetUserId}`;
    const couponLine = referralSummary?.welcomeCoupon?.code
      ? `\n🎟️ आपका रेफरल वेलकम कूपन (${referralSummary.rewardLabel}): *${referralSummary.welcomeCoupon.code}*`
      : '';
    const welcomeMsg = `नमस्ते ${party.name} ji! 🌟\n\n*${shopName}* के लॉयल्टी क्लब में आपका स्वागत है!\n\n💳 आपका डिजिटल लॉयल्टी पास तैयार है:\n👉 ${passUrl}${couponLine}\n\n📌 हर बार स्टोर पर खरीदारी के समय काउंटर पर अपना यह पास QR दिखाएं और दोस्तों को शेयर करके दोनों इनाम पाएं! 🎁\n\nधन्यवाद!\n*${shopName}*`;
    const waLink = `https://wa.me/91${cleanPhone}?text=${encodeURIComponent(welcomeMsg)}`;

    res.status(200).json({
      success: true,
      isNew,
      party,
      passUrl,
      waLink,
      referralSummary,
      message: referralSummary?.welcomeCoupon?.code
        ? `🎉 रेफरल सफल! आपका वेलकम कूपन ${referralSummary.welcomeCoupon.code} (${referralSummary.rewardLabel}) तैयार है!`
        : (isNew ? '🎉 लॉयल्टी क्लब में सफल पंजीकरण!' : '✨ आपका लॉयल्टी पास तैयार है!')
    });
  } catch (error) {
    console.error("Error in publicRegisterWalkin:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Get Registered Loyalty Customers with Time Dropdown Filters (Today, Week, Month, All) & Stats
// @route   GET /api/credit-mandate/stamps/registrations
exports.getRegisteredLoyaltyCustomers = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { period = 'today', status = 'ALL', search = '' } = req.query;

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    
    // Start of week
    const dayOfWeek = now.getDay();
    const startOfWeek = new Date(now);
    startOfWeek.setDate(now.getDate() - dayOfWeek);
    startOfWeek.setHours(0, 0, 0, 0);

    // Start of month
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    // Filter by period
    let dateFilter = {};
    if (period === 'today') {
      dateFilter = { createdAt: { $gte: startOfToday } };
    } else if (period === 'week') {
      dateFilter = { createdAt: { $gte: startOfWeek } };
    } else if (period === 'month') {
      dateFilter = { createdAt: { $gte: startOfMonth } };
    }

    let query = { userId, ...dateFilter };

    if (status === 'SENT') {
      query.passSentOnWhatsApp = true;
    } else if (status === 'PENDING') {
      query.passSentOnWhatsApp = { $ne: true };
    }

    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { phone: { $regex: search, $options: 'i' } },
        { city: { $regex: search, $options: 'i' } }
      ];
    }

    const customers = await CreditParty.find(query)
      .select('name phone city loyaltyTargetVisits completedVisitsCount rewardUnlocked rewardDescription passSentOnWhatsApp passSentAt registeredVia createdAt updatedAt')
      .sort({ createdAt: -1 })
      .lean();

    // Summary counts
    const [todayCount, weeklyCount, monthlyCount, allCount, pendingSendCount] = await Promise.all([
      CreditParty.countDocuments({ userId, createdAt: { $gte: startOfToday } }),
      CreditParty.countDocuments({ userId, createdAt: { $gte: startOfWeek } }),
      CreditParty.countDocuments({ userId, createdAt: { $gte: startOfMonth } }),
      CreditParty.countDocuments({ userId }),
      CreditParty.countDocuments({ userId, passSentOnWhatsApp: { $ne: true } })
    ]);

    res.status(200).json({
      success: true,
      stats: {
        todayCount,
        weeklyCount,
        monthlyCount,
        allCount,
        pendingSendCount
      },
      customers
    });
  } catch (error) {
    console.error("Error in getRegisteredLoyaltyCustomers:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Mark Customer Pass as Sent on WhatsApp & Return Formatted Link
// @route   POST /api/credit-mandate/stamps/mark-pass-sent
exports.markPassSent = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { partyId, phone } = req.body;

    let query = { userId };
    if (partyId && mongoose.Types.ObjectId.isValid(partyId)) query._id = partyId;
    else if (phone) query.phone = String(phone).replace(/\D/g, '').slice(-10);
    else {
      return res.status(400).json({ success: false, message: 'वैध partyId या phone अनिवार्य है।' });
    }

    const party = await CreditParty.findOne(query);
    if (!party) {
      return res.status(404).json({ success: false, message: 'ग्राहक नहीं मिला।' });
    }

    party.passSentOnWhatsApp = true;
    party.passSentAt = new Date();
    await party.save();

    const merchant = await User.findById(userId).select('name fullName businessName brandKit phone').lean();
    const shopName = merchant?.brandKit?.businessName || merchant?.businessName || merchant?.fullName || 'पार्टनर स्टोर';
    const cleanPhone = party.phone;

    const passUrl = `${process.env.FRONTEND_URL || 'https://dealclose.in'}/pass/${cleanPhone}?merchantId=${userId}`;
    const welcomeMsg = `🌟 नमस्ते ${party.name} जी! *${shopName}* के लॉयल्टी क्लब में आपका स्वागत है!\n\n💳 आपका डिजिटल पास तैयार है:\n👉 ${passUrl}\n\n📌 हर बार खरीदारी पर यह पास दिखाकर स्टैम्प लगवाएं और 5वीं विजिट पर पाएं खास इनाम! 🎁\n\nधन्यवाद!\n*${shopName}*`;
    const waLink = `https://wa.me/91${cleanPhone}?text=${encodeURIComponent(welcomeMsg)}`;

    res.status(200).json({
      success: true,
      party,
      messageText: welcomeMsg,
      waLink,
      message: `📲 ${party.name} को पास WhatsApp पर भेजने के लिए लिंक तैयार है!`
    });
  } catch (error) {
    console.error("Error in markPassSent:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Get Merchant's Double-Sided Referral Hub (Config + Referrals + Ready-to-Share Customer Links)
// @route   GET /api/credit-mandate/referrals
exports.getReferralsDashboard = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const frontendOrigin = process.env.FRONTEND_URL || 'https://dealcloseai.in';

    const [merchant, referrals, parties] = await Promise.all([
      User.findById(userId).select('businessName brandKit loyaltyReferralConfig').lean(),
      ReferralRecord.find({ userId }).sort({ createdAt: -1 }).limit(100).lean(),
      CreditParty.find({ userId }).select('name phone city completedVisitsCount referralCode').sort({ updatedAt: -1 }).limit(50).lean()
    ]);

    const config = merchant?.loyaltyReferralConfig || {
      enabled: true,
      discountType: 'FLAT_AMOUNT',
      discountValue: 100,
      rewardTrigger: 'ON_FIRST_REDEEM',
      headline: 'Dost ko Layein — Dono Ko Same Reward Milega!'
    };
    const shopName = merchant?.brandKit?.businessName || merchant?.businessName || 'Our Store';
    const rewardLabel = config.discountType === 'PERCENTAGE' ? `${config.discountValue || 10}% OFF` : `₹${config.discountValue || 100} OFF`;

    const shareableCustomers = (parties || []).map((p) => {
      const refCode = p.referralCode || referralService.getCustomerReferralCode(p.phone);
      const personalRefUrl = `${frontendOrigin}/register-loyalty/${userId}?ref=${p.phone}`;
      const inviteWaText = `नमस्ते *${p.name}* जी! 🙏\n\n*${shopName}* का *"Refer & Both Earn"* ऑफर शुरू हो गया है! 🎁\nअपना यह लिंक अपने दोस्तों को भेजें:\n👉 ${personalRefUrl}\n\nआपके दोस्त को पहली विजिट पर मिलेगा *${rewardLabel}* और जब वो आएं तो आपको भी मिलेगा सेम *${rewardLabel}*!`;
      return {
        id: String(p._id),
        name: p.name,
        phone: p.phone,
        referralCode: refCode,
        referralLink: personalRefUrl,
        passLink: `${frontendOrigin}/pass/${p.phone}?merchantId=${userId}`,
        whatsappInviteUrl: `https://wa.me/91${p.phone}?text=${encodeURIComponent(inviteWaText)}`
      };
    });

    res.status(200).json({
      success: true,
      shopName,
      rewardLabel,
      config,
      publicWalkinBaseUrl: `${frontendOrigin}/register-loyalty/${userId}`,
      stats: {
        totalReferrals: referrals.length,
        bothRewarded: referrals.filter((r) => r.status === 'BOTH_REWARDED').length,
        pendingRedeem: referrals.filter((r) => r.status === 'JOINED').length
      },
      referrals: referrals.map((r) => ({
        ...r,
        referrerPassLink: `${frontendOrigin}/pass/${r.referrerPhone}?merchantId=${userId}`
      })),
      shareableCustomers
    });
  } catch (error) {
    console.error('Get Referrals Dashboard Error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Save Merchant's Double-Sided Referral Config
// @route   PUT /api/credit-mandate/referrals/config
exports.updateReferralConfig = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { enabled = true, discountType = 'FLAT_AMOUNT', discountValue = 100, rewardTrigger = 'ON_FIRST_REDEEM', headline = '' } = req.body || {};

    const nextConfig = {
      enabled: Boolean(enabled),
      discountType: discountType === 'PERCENTAGE' ? 'PERCENTAGE' : 'FLAT_AMOUNT',
      discountValue: Math.max(1, Number(discountValue) || 100),
      rewardTrigger: rewardTrigger === 'INSTANT_ON_JOIN' ? 'INSTANT_ON_JOIN' : 'ON_FIRST_REDEEM',
      headline: String(headline || 'Dost ko Layein — Dono Ko Same Reward Milega!').trim()
    };

    await User.updateOne({ _id: userId }, { $set: { loyaltyReferralConfig: nextConfig } });
    res.status(200).json({ success: true, config: nextConfig, message: 'Referral ऑफर सेटिंग्स सेव हो गईं!' });
  } catch (error) {
    console.error('Update Referral Config Error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};


