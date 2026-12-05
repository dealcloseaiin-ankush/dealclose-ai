process.env.JWT_SECRET = 'test_jwt_secret_for_otp_tests';

jest.mock('../models/userModel');
jest.mock('../services/whatsappService');

const User = require('../models/userModel');
const whatsappService = require('../services/whatsappService');
const { sendWhatsAppOtp, verifyWhatsAppOtp } = require('./whatsappOtpController');

const mockRes = () => ({
  status: jest.fn().mockReturnThis(),
  json: jest.fn(),
});

describe('whatsappOtpController', () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...origEnv, JWT_SECRET: 'test_jwt_secret_for_otp_tests', NODE_ENV: 'test' };
    delete process.env.SYSTEM_META_TOKEN;
    delete process.env.SYSTEM_PHONE_ID;
    delete process.env.META_MASTER_TOKEN;
  });

  afterAll(() => {
    process.env = origEnv;
  });

  it('rejects invalid phone numbers on sendWhatsAppOtp', async () => {
    const res = mockRes();
    await sendWhatsAppOtp({ body: { phoneNumber: '123' } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
  });

  it('generates devOtp when SYSTEM_META_TOKEN is missing and verifies verify_only flow', async () => {
    const sendRes = mockRes();
    await sendWhatsAppOtp({ body: { phoneNumber: '9876543210' } }, sendRes);
    expect(sendRes.status).toHaveBeenCalledWith(200);
    const sendPayload = sendRes.json.mock.calls[0][0];
    expect(sendPayload.success).toBe(true);
    expect(sendPayload.devOtp).toMatch(/^\d{4}$/);

    const verifyRes = mockRes();
    await verifyWhatsAppOtp(
      { body: { phoneNumber: '9876543210', otp: sendPayload.devOtp, mode: 'verify_only' } },
      verifyRes
    );
    expect(verifyRes.status).toHaveBeenCalledWith(200);
    const verifyPayload = verifyRes.json.mock.calls[0][0];
    expect(verifyPayload.verified).toBe(true);
    expect(typeof verifyPayload.otpToken).toBe('string');
    expect(User.create).not.toHaveBeenCalled();
  });

  it('retries auth_otp with body-only components when Meta reports button parameter mismatch (132000)', async () => {
    process.env.SYSTEM_META_TOKEN = 'sys_tok';
    process.env.SYSTEM_PHONE_ID = '100200300';

    const metaMismatchErr = new Error('Parameter count mismatch');
    metaMismatchErr.response = { data: { error: { code: 132000, message: 'Number of parameters does not match button component' } } };

    whatsappService.sendTemplateMessage
      .mockRejectedValueOnce(metaMismatchErr)
      .mockResolvedValueOnce({ messages: [{ id: 'wamid.123' }] });

    const sendRes = mockRes();
    await sendWhatsAppOtp({ body: { phoneNumber: '919988776655' } }, sendRes);

    expect(whatsappService.sendTemplateMessage).toHaveBeenCalledTimes(2);
    expect(whatsappService.sendTemplateMessage.mock.calls[0][5]).toHaveLength(2);
    expect(whatsappService.sendTemplateMessage.mock.calls[1][5]).toHaveLength(1);
    expect(sendRes.status).toHaveBeenCalledWith(200);
  });

  it('locks out OTP after 5 wrong attempts', async () => {
    const sendRes = mockRes();
    await sendWhatsAppOtp({ body: { phoneNumber: '9111223344' } }, sendRes);

    for (let i = 0; i < 4; i++) {
      const r = mockRes();
      await verifyWhatsAppOtp({ body: { phoneNumber: '9111223344', otp: '0000' } }, r);
      expect(r.status).toHaveBeenCalledWith(400);
    }

    const fifthRes = mockRes();
    await verifyWhatsAppOtp({ body: { phoneNumber: '9111223344', otp: '0000' } }, fifthRes);
    expect(fifthRes.status).toHaveBeenCalledWith(429);
  });
});
