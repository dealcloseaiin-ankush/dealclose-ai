const mongoose = require('mongoose');
const Lead = require('../models/leadModel');
const User = require('../models/userModel');
const GatewayDevice = require('../models/gatewayDeviceModel');
const vyaparbookService = require('../services/vyaparbookService');
const vyaparbookController = require('./vyaparbookController');
const plivoController = require('./plivo.webhook.controller');
const callController = require('./callController');

jest.mock('../models/leadModel');
jest.mock('../models/userModel');
jest.mock('../models/gatewayDeviceModel');
jest.mock('../services/vyaparbookService');

describe('VyaparBook Full ERP Sync & Plivo + OpenAI Calling Tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('syncs Debtors (even without phone), Vendors as supplier, and Quotations as quotation', async () => {
    vyaparbookService.fetchFullBundle.mockResolvedValue({
      debtors: [
        { id: 'p1', partyId: 'p1', name: 'Rajkamal Agrawal', phone: '+917000799707', currentBalance: 131636, partyType: 'Customer' },
        { id: 'p2', partyId: 'p2', name: 'Vikki Agarwal', phone: '', currentBalance: 121484, partyType: 'Customer' }
      ],
      suppliers: [
        { id: 's1', partyId: 's1', name: 'Ashok Hardware', phone: '9310885340', currentBalance: 25000, partyType: 'Supplier', contactCategory: 'supplier' }
      ],
      quotationsAndLeads: [
        { id: 'q1', quotationId: 'q1', sourceType: 'quotation', quotationNumber: 'QT-01', name: 'D.P. Sahu', phone: '', partyType: 'QuotationLead', currentBalance: 0, totalAmount: 19856.91, demandDetails: 'PVC Pipe (10)' }
      ]
    });

    Lead.findOneAndUpdate.mockImplementation((query, update) => Promise.resolve({ ...query, ...update.$set }));

    const req = { user: { _id: new mongoose.Types.ObjectId() }, body: { campaignType: 'full_erp', workspaceId: 'main' } };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

    await vyaparbookController.syncCampaignContacts(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    const payload = res.json.mock.calls[0][0];
    expect(payload.success).toBe(true);
    expect(payload.stats.total).toBe(4);
    expect(payload.stats.udhar).toBe(2);
    expect(payload.stats.suppliers).toBe(1);
    expect(payload.stats.quotations).toBe(1);
    expect(payload.stats.noPhone).toBe(2);

    const calls = Lead.findOneAndUpdate.mock.calls;
    const vendorSave = calls.find(([, upd]) => upd.$set.name === 'Ashok Hardware')[1].$set;
    const quoteSave = calls.find(([, upd]) => upd.$set.name === 'D.P. Sahu')[1].$set;
    const noPhoneDebtor = calls.find(([, upd]) => upd.$set.name === 'Vikki Agarwal')[1].$set;

    expect(vendorSave.contactType).toBe('supplier');
    expect(vendorSave.isCallEnabled).toBe(false);
    expect(quoteSave.contactType).toBe('quotation');
    expect(quoteSave.quotationNumber).toBe('QT-01');
    expect(quoteSave.dealValue).toBe(19856.91);
    expect(noPhoneDebtor.phoneNumber).toBe('No Phone');
    expect(noPhoneDebtor.isCallEnabled).toBe(false);
    expect(noPhoneDebtor.dueAmount).toBe(121484);
  });

  it('generates valid Plivo XML with 8kHz mulaw stream and callUuid', async () => {
    const req = {
      body: { CallUUID: 'CALL_UUID_77', From: '9999999999', To: '8888888888' },
      query: {},
      get: () => 'dealcloseai.in'
    };
    let capturedXml = '';
    const res = {
      set: jest.fn(),
      status: jest.fn().mockReturnThis(),
      send: jest.fn((xml) => { capturedXml = xml; })
    };

    await plivoController.handlePlivoVoice(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(capturedXml).toContain('contentType="audio/x-mulaw;rate=8000"');
    expect(capturedXml).toContain('wss://dealcloseai.in/api/webhooks/plivo/stream?callUuid=CALL_UUID_77');
    expect(capturedXml).not.toContain('&');
  });

  it('reports AI calling diagnostics for OpenAI, Plivo, SIM Gateway & VyaparBook counts', async () => {
    const prevOpenAi = process.env.OPENAI_API_KEY;
    const prevPlivoId = process.env.PLIVO_AUTH_ID;
    const prevPlivoTok = process.env.PLIVO_AUTH_TOKEN;
    process.env.OPENAI_API_KEY = 'sk-test-123';
    process.env.PLIVO_AUTH_ID = 'MA_TEST';
    process.env.PLIVO_AUTH_TOKEN = 'TOK_TEST';

    GatewayDevice.find.mockReturnValue({ select: () => ({ lean: () => Promise.resolve([{ deviceName: 'Redmi Shop Phone' }]) }) });
    Lead.countDocuments
      .mockResolvedValueOnce(167)
      .mockResolvedValueOnce(12)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(180);

    const req = { user: { _id: new mongoose.Types.ObjectId() } };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

    await callController.getCallDiagnostics(req, res);

    process.env.OPENAI_API_KEY = prevOpenAi;
    process.env.PLIVO_AUTH_ID = prevPlivoId;
    process.env.PLIVO_AUTH_TOKEN = prevPlivoTok;

    expect(res.status).toHaveBeenCalledWith(200);
    const diag = res.json.mock.calls[0][0].diagnostics;
    expect(diag.openaiReady).toBe(true);
    expect(diag.plivoReady).toBe(true);
    expect(diag.simGatewayOnlineCount).toBe(1);
    expect(diag.vyaparbookSynced).toEqual({ total: 180, udhar: 167, vendors: 12, quotations: 1 });
  });

  it('dispatches VyaparBook server-to-server bridge calls cleanly with shared API key', async () => {
    vyaparbookService.getApiKey.mockReturnValue('vyaparbook-ai-secret-key-2026');
    User.findOne.mockReturnValue({
      sort: () => ({ select: () => ({ lean: () => Promise.resolve({ _id: new mongoose.Types.ObjectId(), email: 'ankush.bani@gmail.com' }) }) })
    });
    Lead.findOneAndUpdate.mockResolvedValue({ _id: new mongoose.Types.ObjectId(), name: 'D.P. Sahu' });
    GatewayDevice.findOne.mockResolvedValue(null);

    const prevPlivoId = process.env.PLIVO_AUTH_ID;
    const prevPlivoTok = process.env.PLIVO_AUTH_TOKEN;
    delete process.env.PLIVO_AUTH_ID;
    delete process.env.PLIVO_AUTH_TOKEN;

    const req = {
      headers: { 'x-api-key': 'vyaparbook-ai-secret-key-2026' },
      body: { phone: '9876543210', name: 'D.P. Sahu', contactType: 'quotation', quotationNumber: 'QT-01', totalAmount: 19856.91 },
      get: () => 'dealcloseai.in'
    };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

    await vyaparbookController.dispatchCallFromVyaparBook(req, res);

    if (prevPlivoId) process.env.PLIVO_AUTH_ID = prevPlivoId;
    if (prevPlivoTok) process.env.PLIVO_AUTH_TOKEN = prevPlivoTok;

    expect(res.status).toHaveBeenCalledWith(200);
    const body = res.json.mock.calls[0][0];
    expect(body.success).toBe(true);
    expect(body.dispatched).toBe(false);
    expect(body.reason).toBe('NO_CARRIER_CONFIGURED');
  });

  it('auto-syncs new quotation, new udhar bill, and auto-stops calling when payment is received', async () => {
    vyaparbookService.getApiKey.mockReturnValue('vyaparbook-ai-secret-key-2026');
    User.findOne.mockReturnValue({
      sort: () => ({ select: () => ({ lean: () => Promise.resolve({ _id: new mongoose.Types.ObjectId(), email: 'ankush.bani@gmail.com' }) }) })
    });
    Lead.findOneAndUpdate.mockImplementation((query, update) => Promise.resolve({ _id: new mongoose.Types.ObjectId(), ...update.$set }));

    // 1. New Quotation auto-sync
    const qReq = {
      headers: { 'x-api-key': 'vyaparbook-ai-secret-key-2026' },
      body: { eventType: 'quotation_created', quotationNumber: 'QUO-1002', name: 'Ramesh', phone: '', totalAmount: 15000, demandDetails: 'Pipes' }
    };
    const qRes = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    await vyaparbookController.receiveAutoSyncRecord(qReq, qRes);
    expect(qRes.status).toHaveBeenCalledWith(200);
    expect(Lead.findOneAndUpdate.mock.calls[0][1].$set.contactType).toBe('quotation');
    expect(Lead.findOneAndUpdate.mock.calls[0][1].$set.dealValue).toBe(15000);

    // 2. Payment Received / Settled -> auto-disables AI calling
    Lead.findOneAndUpdate.mockClear();
    const pReq = {
      headers: { 'x-api-key': 'vyaparbook-ai-secret-key-2026' },
      body: { eventType: 'payment_received', partyId: 'p1', name: 'Rajkamal', phone: '7000799707', amountReceived: 5000, currentBalance: 0 }
    };
    const pRes = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    await vyaparbookController.receiveAutoSyncRecord(pReq, pRes);
    expect(pRes.status).toHaveBeenCalledWith(200);
    const settledSet = Lead.findOneAndUpdate.mock.calls[0][1].$set;
    expect(settledSet.paymentStatus).toBe('paid');
    expect(settledSet.isCallEnabled).toBe(false);
    expect(settledSet.dueAmount).toBe(0);
    expect(settledSet.callingBucket).toBe('fresh_pool');
  });
});
