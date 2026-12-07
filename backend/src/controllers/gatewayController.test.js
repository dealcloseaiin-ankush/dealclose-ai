jest.mock('../models/gatewayDeviceModel');
jest.mock('../models/callingRoleModel');
jest.mock('../models/callingContactModel');

const GatewayDevice = require('../models/gatewayDeviceModel');
const CallingRole = require('../models/callingRoleModel');
const {
  dispatchRemoteCall,
  deviceHeartbeat,
  acknowledgeCallStatus,
  aiFilterPhoneContacts,
  getLatestAppVersion
} = require('./gatewayController');
const {
  hasValidReplicateToken,
  extractReplicateUrl
} = require('../utils/replicateHelper');

const mockRes = () => ({
  status: jest.fn().mockReturnThis(),
  json: jest.fn()
});

describe('gatewayController remote dial & AI phonebook filter', () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...origEnv };
  });

  afterAll(() => {
    process.env = origEnv;
  });

  it('dispatchRemoteCall queues phone, simSlot and customGoal and deviceHeartbeat returns pendingCall', async () => {
    const fakeDevice = {
      userId: 'user_1',
      deviceId: 'Pixel_123',
      deviceName: 'Home Phone',
      isActive: true,
      isOnline: true,
      currentCall: { status: 'idle' },
      save: jest.fn().mockResolvedValue(true)
    };
    GatewayDevice.findOne.mockResolvedValue(fakeDevice);
    CallingRole.findOne.mockResolvedValue({ role_id: 'plumber', role_name: 'Plumber' });

    const dialRes = mockRes();
    await dispatchRemoteCall(
      {
        user: { _id: 'user_1' },
        body: { phone: '9876543210', simSlot: 2, roleId: 'plumber', customGoal: 'Order delivery confirm karo' }
      },
      dialRes
    );

    expect(dialRes.status).toHaveBeenCalledWith(200);
    expect(fakeDevice.currentCall.status).toBe('dialing');
    expect(fakeDevice.currentCall.phoneNumber).toBe('9876543210');
    expect(fakeDevice.currentCall.customGoal).toBe('Order delivery confirm karo');
    expect(fakeDevice.currentCall.simSlot).toBe(2);

    const hbRes = mockRes();
    await deviceHeartbeat(
      { body: { deviceId: 'Pixel_123', batteryLevel: 85, isDefaultDialer: true } },
      hbRes
    );
    expect(hbRes.status).toHaveBeenCalledWith(200);
    const hbPayload = hbRes.json.mock.calls[0][0];
    expect(hbPayload.pendingCall).toEqual(
      expect.objectContaining({
        phoneNumber: '9876543210',
        simSlot: 2,
        customGoal: 'Order delivery confirm karo',
        userId: 'user_1'
      })
    );

    const ackRes = mockRes();
    await acknowledgeCallStatus(
      { body: { deviceId: 'Pixel_123', callId: fakeDevice.currentCall.callId, status: 'idle' } },
      ackRes
    );
    expect(ackRes.status).toHaveBeenCalledWith(200);
    expect(fakeDevice.currentCall.status).toBe('idle');
    expect(fakeDevice.currentCall.phoneNumber).toBe('');
  });

  it('aiFilterPhoneContacts filters painter, plumber, nal mistri, and deduplicates phone numbers', async () => {
    delete process.env.GEMINI_API_KEY;
    const res = mockRes();
    await aiFilterPhoneContacts(
      {
        user: { _id: 'user_1' },
        body: {
          contacts: [
            { name: 'Raju Nal Mistri', phone: '+91 98261-11111' },
            { name: 'Raju Plumber Duplicate', phone: '09826111111' },
            { name: 'Sunil Painter', phone: '9826222222' },
            { name: 'Mama Ji Home', phone: '9826333333' },
            { name: 'Verma Thekedar', phone: '9826444444' }
          ]
        }
      },
      res
    );

    expect(res.status).toHaveBeenCalledWith(200);
    const payload = res.json.mock.calls[0][0];
    expect(payload.totalScanned).toBe(4);
    expect(payload.matchedCount).toBe(3);
    const rolesByPhone = Object.fromEntries(payload.contacts.map(c => [c.phone, c]));
    expect(rolesByPhone['9826111111'].role_id).toBe('plumber');
    expect(rolesByPhone['9826222222'].role_id).toBe('painter');
    expect(rolesByPhone['9826444444'].role_id).toBe('thekedar');
    expect(rolesByPhone['9826333333'].isTradeMatch).toBe(false);
  });

  it('getLatestAppVersion returns valid release metadata cleanly', async () => {
    const origFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 302,
      headers: { get: () => 'https://github.com/dealcloseaiin-ankush/dealclose-ai/releases/tag/v1.8.9-release' }
    });
    const res = mockRes();
    await getLatestAppVersion({}, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        latestVersion: '1.8.9',
        apkUrl: 'https://github.com/dealcloseaiin-ankush/dealclose-ai/releases/download/v1.8.9-release/dealclose-sim-gateway.apk'
      })
    );
    global.fetch = origFetch;
  });
});

describe('replicateHelper', () => {
  const origToken = process.env.REPLICATE_API_TOKEN;

  afterAll(() => {
    process.env.REPLICATE_API_TOKEN = origToken;
  });

  it('rejects placeholder REPLICATE_API_TOKEN and accepts real tokens', () => {
    process.env.REPLICATE_API_TOKEN = 'your_replicate_token_here';
    expect(hasValidReplicateToken()).toBe(false);
    process.env.REPLICATE_API_TOKEN = 'r8_live_valid_token_123';
    expect(hasValidReplicateToken()).toBe(true);
  });

  it('extracts URLs from strings, arrays, and Replicate FileOutput objects', () => {
    expect(extractReplicateUrl('https://replicate.delivery/a.png')).toBe('https://replicate.delivery/a.png');
    expect(extractReplicateUrl(['https://replicate.delivery/b.mp4'])).toBe('https://replicate.delivery/b.mp4');
    expect(extractReplicateUrl([{ url: () => new URL('https://replicate.delivery/c.png') }])).toBe(
      'https://replicate.delivery/c.png'
    );
  });
});
