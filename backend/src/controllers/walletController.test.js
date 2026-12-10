const crypto = require('crypto');

jest.mock('../models/userModel', () => ({
  findById: jest.fn(),
}));

const mockOrdersCreate = jest.fn();
jest.mock('razorpay', () => {
  return jest.fn().mockImplementation(() => ({
    orders: { create: mockOrdersCreate }
  }));
});

const User = require('../models/userModel');
const {
  getWalletSummary,
  createRazorpayOrder,
  verifyRazorpayPayment
} = require('./walletController');

function createRes() {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

describe('walletController', () => {
  const origKeyId = process.env.RAZORPAY_KEY_ID;
  const origKeySecret = process.env.RAZORPAY_KEY_SECRET;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.RAZORPAY_KEY_ID = 'rzp_test_12345';
    process.env.RAZORPAY_KEY_SECRET = 'rzp_secret_67890';
  });

  afterAll(() => {
    process.env.RAZORPAY_KEY_ID = origKeyId;
    process.env.RAZORPAY_KEY_SECRET = origKeySecret;
  });

  it('getWalletSummary returns balance, aiCredits, activePlan & sorted transactions', async () => {
    User.findById.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          _id: '507f1f77bcf86cd799439011',
          walletBalance: 299,
          aiCredits: 500,
          freeAiTokens: 50000,
          isPremium: true,
          activePlan: 'creator_pro',
          walletTransactions: [
            { id: 'pay_old', type: 'credit', amount: 99, description: 'Starter', createdAt: new Date('2026-12-01') },
            { id: 'pay_new', type: 'credit', amount: 199, description: 'Creator Pro', createdAt: new Date('2026-12-10') }
          ]
        })
      })
    });

    const req = { user: { _id: '507f1f77bcf86cd799439011' } };
    const res = createRes();
    await getWalletSummary(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    const payload = res.json.mock.calls[0][0];
    expect(payload.walletBalance).toBe(299);
    expect(payload.razorpayKeyId).toBe('rzp_test_12345');
    expect(payload.transactions[0].id).toBe('pay_new');
  });

  it('createRazorpayOrder enforces server pricing for catalog plans', async () => {
    mockOrdersCreate.mockResolvedValue({ id: 'order_abc123', amount: 19900, currency: 'INR' });
    const req = { user: { _id: 'u1' }, body: { itemKey: 'creator_pro', amount: 1 } }; // tampered amount=1 ignored
    const res = createRes();

    await createRazorpayOrder(req, res);

    expect(mockOrdersCreate).toHaveBeenCalledWith(expect.objectContaining({ amount: 19900, currency: 'INR' }));
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].itemKey).toBe('creator_pro');
  });

  it('verifyRazorpayPayment rejects bad signature and credits valid HMAC once', async () => {
    const resBad = createRes();
    await verifyRazorpayPayment({
      user: { _id: 'u1' },
      body: {
        razorpay_order_id: 'order_1',
        razorpay_payment_id: 'pay_1',
        razorpay_signature: 'invalid_sig',
        itemKey: 'pack_99'
      }
    }, resBad);
    expect(resBad.status).toHaveBeenCalledWith(400);

    const mockUserDoc = {
      _id: 'u1',
      walletBalance: 0,
      aiCredits: 100,
      freeAiTokens: 50000,
      activePlan: 'free',
      isPremium: false,
      walletTransactions: [],
      save: jest.fn().mockResolvedValue(true)
    };
    User.findById.mockResolvedValue(mockUserDoc);

    const validSig = crypto
      .createHmac('sha256', 'rzp_secret_67890')
      .update('order_1|pay_1')
      .digest('hex');

    const resOk = createRes();
    await verifyRazorpayPayment({
      user: { _id: 'u1' },
      body: {
        razorpay_order_id: 'order_1',
        razorpay_payment_id: 'pay_1',
        razorpay_signature: validSig,
        itemKey: 'creator_pro'
      }
    }, resOk);

    expect(resOk.status).toHaveBeenCalledWith(200);
    expect(mockUserDoc.walletBalance).toBe(199);
    expect(mockUserDoc.aiCredits).toBe(350);
    expect(mockUserDoc.activePlan).toBe('creator_pro');
    expect(mockUserDoc.isPremium).toBe(true);
    expect(mockUserDoc.save).toHaveBeenCalledTimes(1);

    // Retry with same payment_id should not double credit
    const resDup = createRes();
    await verifyRazorpayPayment({
      user: { _id: 'u1' },
      body: {
        razorpay_order_id: 'order_1',
        razorpay_payment_id: 'pay_1',
        razorpay_signature: validSig,
        itemKey: 'creator_pro'
      }
    }, resDup);
    expect(resDup.json.mock.calls[0][0].duplicate).toBe(true);
    expect(mockUserDoc.save).toHaveBeenCalledTimes(1);
  });
});
