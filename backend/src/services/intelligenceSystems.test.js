const User = require('../models/userModel');
const Lead = require('../models/leadModel');
const Contact = require('../models/contactModel');
const Message = require('../models/messageModel');
const TrackingActivity = require('../models/trackingModel');
const SocialPost = require('../models/SocialPostModel');
const CreditParty = require('../models/CreditPartyModel');
const UdharBill = require('../models/UdharBillModel');
const Coupon = require('../models/CouponModel');
const Post = require('../models/postModel');
const PostAnalysis = require('../models/PostAnalysisModel');
const whatsappService = require('./whatsappService');

jest.mock('../models/userModel');
jest.mock('../models/leadModel');
jest.mock('../models/contactModel');
jest.mock('../models/messageModel');
jest.mock('../models/trackingModel');
jest.mock('../models/SocialPostModel');
jest.mock('../models/CreditPartyModel');
jest.mock('../models/UdharBillModel');
jest.mock('../models/CouponModel');
jest.mock('../models/postModel');
jest.mock('../models/PostAnalysisModel');
jest.mock('./whatsappService');

const intelligenceRadarService = require('./intelligenceRadarService');
const buyerIntelligenceService = require('./buyerIntelligenceService');
const winningPostAdvisorService = require('./winningPostAdvisorService');

describe('System 1 & System 2 Smart Behavior Intelligence', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('System 1: computes 6-stage onboarding funnel, merchant health score, and at-risk segments', async () => {
    const now = new Date();
    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);

    User.find.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      sort: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([
        {
          _id: 'u_power',
          fullName: 'Ankush',
          businessName: 'Ganesh Traders',
          ownerPhone: '9876543210',
          category: 'Hardware',
          productCategories: ['Cement Bag'],
          instagramConfig: { accessToken: 'ig_tok' },
          whatsappConfig: { accessToken: 'wa_tok' },
          digitalCardConfig: { googlePlaceId: 'pid_1', products: [{ name: 'Cement Bag' }], totalViews: 20 },
          walletBalance: 100,
          freeAiTokens: 40000,
          lastActiveAt: now,
          createdAt: tenDaysAgo
        },
        {
          _id: 'u_risk',
          fullName: 'Raju',
          businessName: 'New Incomplete Shop',
          ownerPhone: '',
          category: '',
          walletBalance: 0,
          freeAiTokens: 500,
          lastActiveAt: tenDaysAgo,
          createdAt: tenDaysAgo
        }
      ])
    });

    Lead.aggregate
      .mockResolvedValueOnce([{ _id: 'u_power', count: 5, latestAt: now }]) // all
      .mockResolvedValueOnce([{ _id: 'u_power', count: 2, latestAt: now }]); // 7d
    Message.aggregate.mockResolvedValue([{ _id: 'u_power', count: 8, latestAt: now }]);
    SocialPost.aggregate.mockResolvedValue([{ _id: 'u_power', count: 1, latestAt: now }]);
    TrackingActivity.aggregate.mockResolvedValue([{ _id: 'u_power', count: 4, latestAt: now }]);

    const result = await intelligenceRadarService.computeMerchantHealthAndFunnel();

    expect(result.summary.totalMerchants).toBe(2);
    expect(result.summary.powerUsers).toBe(1);
    expect(result.summary.atRisk).toBe(1);
    expect(result.funnelStages[0].pct).toBe(100);
    expect(result.funnelStages[4].count).toBe(1); // Meta Connected

    const riskMerchant = result.merchants.find((m) => m.userId === 'u_risk');
    expect(riskMerchant.segment).toBe('at_risk');
    expect(riskMerchant.riskReasons).toEqual(expect.arrayContaining(['Shop & Phone Incomplete', 'Meta IG/FB Not Connected']));

    const digestText = intelligenceRadarService.buildWeeklyRoiDigestText(result.merchants.find((m) => m.userId === 'u_power'));
    expect(digestText).toContain('Ganesh Traders');
    expect(digestText).toContain('Messages Handled');
  });

  it('System 2: segments Hot Ghosted & Sleepy Win-Back buyers and triggers dynamic coupon offer', async () => {
    const now = new Date();
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    User.findById.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue({
        _id: 'merchant1',
        businessName: 'Ganesh Traders',
        productCategories: ['Cement Bag', 'Asian Paints'],
        whatsappConfig: { accessToken: 'wa_tok', phoneNumberId: 'pid_wa' }
      })
    });

    Lead.find.mockReturnValue({
      sort: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([
        { _id: 'l_hot', name: 'Suresh', phoneNumber: '9876500001', status: 'interested', tags: [], dealValue: 5000, updatedAt: now },
        { _id: 'l_sleepy', name: 'Mahesh', phoneNumber: '9876500002', status: 'converted', tags: ['VIP'], dealValue: 8000, updatedAt: thirtyDaysAgo }
      ])
    });
    Contact.find.mockReturnValue({
      sort: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([])
    });
    Message.aggregate.mockResolvedValue([
      {
        _id: '919876500001',
        totalMsgs: 4,
        incomingMsgs: 2,
        lastMsgAt: now,
        lastMsgText: 'Cement Bag ka rate kitna hai?',
        sampleTexts: ['Cement Bag ka rate kitna hai?'],
        channels: ['whatsapp']
      },
      {
        _id: '919876500002',
        totalMsgs: 5,
        incomingMsgs: 3,
        lastMsgAt: thirtyDaysAgo,
        lastMsgText: 'Thanks delivered',
        sampleTexts: ['Thanks delivered'],
        channels: ['whatsapp']
      }
    ]);
    CreditParty.find.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([])
    });
    UdharBill.aggregate.mockResolvedValue([]);
    Coupon.find.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([])
    });

    const radar = await buyerIntelligenceService.computeBuyerIntelligenceRadar('merchant1', 'main');
    expect(radar.summary.total360Profiles).toBe(2);
    expect(radar.summary.hotLeads).toBe(1);
    expect(radar.summary.sleepyWinback).toBe(1);
    expect(radar.topInterestKeywords[0]).toEqual({ keyword: 'Cement Bag', count: 1 });

    Coupon.create.mockResolvedValue({
      code: 'DC99999',
      discountType: 'PERCENTAGE',
      discountValue: 15,
      validUntil: new Date(Date.now() + 7 * 86400000)
    });
    whatsappService.sendTextMessage.mockResolvedValue({ messages: [{ id: 'wamid_ok' }] });
    Lead.updateOne.mockResolvedValue({});

    const actionRes = await buyerIntelligenceService.triggerBuyerWinbackAction({
      userId: 'merchant1',
      leadId: 'l_sleepy',
      phone: '9876500002',
      buyerName: 'Mahesh',
      discountType: 'PERCENTAGE',
      discountValue: 15
    });

    expect(actionRes.success).toBe(true);
    expect(actionRes.coupon.code).toBe('DC99999');
    expect(actionRes.sentViaApi).toBe(true);
    expect(whatsappService.sendTextMessage).toHaveBeenCalledTimes(1);
  });

  it('System 2B: attributes Hot Leads and Converted Bills to Winning IG Reels & generates next-week ideas', async () => {
    User.findById.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue({
        _id: 'merchant1',
        businessName: 'Ganesh Traders',
        city: 'Sarangarh',
        category: 'Hardware',
        productCategories: ['Cement Bag', 'TMT Sariya']
      })
    });
    Post.find.mockReturnValue({
      sort: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([
        {
          _id: 'p_win',
          caption: 'UltraTech Cement today special rate!',
          mediaUrls: [{ type: 'video', url: 'https://cdn/reel.mp4' }],
          platformPostIds: { instagram: 'ig_media_1' },
          analytics: { likes: 40, comments: 5, saves: 8 },
          createdAt: new Date()
        },
        {
          _id: 'p_low',
          caption: 'Good morning banner',
          mediaUrls: [{ type: 'image', url: 'https://cdn/img.jpg' }],
          platformPostIds: { instagram: 'ig_media_2' },
          analytics: { likes: 5, comments: 0, saves: 0 },
          createdAt: new Date()
        }
      ])
    });
    SocialPost.find.mockReturnValue({
      sort: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([])
    });
    PostAnalysis.find.mockReturnValue({
      sort: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([])
    });
    Message.find.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      sort: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([
        { customerPhone: 'IG_1001', channel: 'instagram_comment', direction: 'incoming', tags: ['ig_comment', 'post_ig_media_1'] },
        { customerPhone: 'IG_1001', channel: 'instagram_dm', direction: 'outgoing', tags: ['ig_private_reply', 'post_ig_media_1'] }
      ])
    });
    Lead.find.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([
        { phoneNumber: 'IG_1001', status: 'converted', dealValue: 4500, source: 'instagram' }
      ])
    });
    CreditParty.find.mockReturnValue({ select: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue([]) });
    UdharBill.aggregate.mockResolvedValue([]);

    const res = await winningPostAdvisorService.analyzeWinningPostsAndAdvise('merchant1', 'main', { includeAi: false });
    expect(res.topWinningPosts[0].instagramPostId).toBe('ig_media_1');
    expect(res.topWinningPosts[0].dmsTriggered).toBe(1);
    expect(res.topWinningPosts[0].convertedBills).toBe(1);
    expect(res.topWinningPosts[0].attributedRevenue).toBe(4500);
    expect(res.nextWeekPosts.length).toBe(3);
    expect(res.nextWeekMetaAds.length).toBe(2);
  });
});
