const CreditParty = require('../models/CreditPartyModel');
const Coupon = require('../models/CouponModel');
const ReferralRecord = require('../models/ReferralRecordModel');
const User = require('../models/userModel');
const whatsappService = require('./whatsappService');

jest.mock('../models/CreditPartyModel');
jest.mock('../models/CouponModel');
jest.mock('../models/ReferralRecordModel');
jest.mock('../models/userModel');
jest.mock('./whatsappService');

const referralService = require('./referralService');

describe('Double-Sided Referral Engine (Refer & Both Earn)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('issues Friend Welcome Coupon on walk-in referral and notifies Referrer cleanly', async () => {
    CreditParty.findOne.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue({ _id: 'p_ref', name: 'Ankush', phone: '9876543210' })
    });
    ReferralRecord.findOne.mockReturnValue({
      lean: jest.fn().mockResolvedValue(null)
    });

    const savedRec = {
      _id: 'rec_1',
      referrerPhone: '9876543210',
      referrerName: 'Ankush',
      refereePhone: '9123456789',
      refereeName: 'Rahul',
      rewardType: 'FLAT_AMOUNT',
      rewardValue: 150,
      status: 'JOINED',
      save: jest.fn().mockResolvedValue(true)
    };
    ReferralRecord.create.mockResolvedValue(savedRec);
    Coupon.create.mockResolvedValue({ code: 'REFW12345', title: 'Friend Welcome' });
    CreditParty.updateOne.mockResolvedValue({});
    whatsappService.sendTextMessage.mockResolvedValue({ messages: [{ id: 'wa_msg_1' }] });

    const res = await referralService.processCustomerReferralOnWalkin({
      merchant: {
        _id: 'merchant_1',
        businessName: 'Ganesh Traders',
        whatsappConfig: { accessToken: 'tok', phoneNumberId: 'pid' },
        loyaltyReferralConfig: { enabled: true, discountType: 'FLAT_AMOUNT', discountValue: 150, rewardTrigger: 'ON_FIRST_REDEEM' }
      },
      refereeParty: { _id: 'p_friend', name: 'Rahul', phone: '9123456789' },
      rawRefInput: '9876543210'
    });

    expect(res.success).toBe(true);
    expect(res.welcomeCoupon.code).toBe('REFW12345');
    expect(res.rewardLabel).toBe('₹150 OFF');
    expect(res.referrerNotifiedViaApi).toBe(true);
    expect(whatsappService.sendTextMessage).toHaveBeenCalledTimes(1);
  });

  it('prevents self-referral cleanly', async () => {
    CreditParty.findOne.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue({ name: 'Ankush', phone: '9876543210' })
    });

    const res = await referralService.processCustomerReferralOnWalkin({
      merchant: { _id: 'merchant_1', loyaltyReferralConfig: { enabled: true } },
      refereeParty: { _id: 'p_self', name: 'Ankush', phone: '9876543210' },
      rawRefInput: '9876543210'
    });

    expect(res.skippedReason).toMatch(/Self-referral/i);
    expect(Coupon.create).not.toHaveBeenCalled();
  });

  it('unlocks identical Referrer Reward Coupon and updates status to BOTH_REWARDED', async () => {
    User.findById.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue({
        _id: 'merchant_1',
        businessName: 'Ganesh Traders',
        whatsappConfig: { accessToken: 'tok', phoneNumberId: 'pid' }
      })
    });
    Coupon.create.mockResolvedValue({ code: 'REFR77777' });
    whatsappService.sendTextMessage.mockResolvedValue({ messages: [{ id: 'wa_msg_2' }] });

    const rec = {
      _id: 'rec_1',
      referrerPhone: '9876543210',
      referrerName: 'Ankush',
      refereeName: 'Rahul',
      rewardType: 'FLAT_AMOUNT',
      rewardValue: 150,
      status: 'JOINED',
      save: jest.fn().mockResolvedValue(true)
    };

    const unlocked = await referralService.unlockReferrerRewardCoupon({
      merchantId: 'merchant_1',
      referralRecord: rec
    });

    expect(unlocked.alreadyRewarded).toBe(false);
    expect(unlocked.rewardCoupon.code).toBe('REFR77777');
    expect(rec.status).toBe('BOTH_REWARDED');
    expect(rec.referrerRewardCouponCode).toBe('REFR77777');
    expect(whatsappService.sendTextMessage).toHaveBeenCalledTimes(1);
  });
});
