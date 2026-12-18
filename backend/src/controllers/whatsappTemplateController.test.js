const User = require('../models/userModel');
const Lead = require('../models/leadModel');
const Contact = require('../models/contactModel');
const Message = require('../models/messageModel');
const metaTemplateService = require('../services/metaTemplateService');
const { getBroadcastGroups, sendTemplateBroadcast } = require('./whatsappTemplateController');

jest.mock('../models/userModel');
jest.mock('../models/leadModel');
jest.mock('../models/contactModel');
jest.mock('../models/messageModel');
jest.mock('../services/metaTemplateService');

describe('WhatsApp Template Controller - Custom Broadcast Groups', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('aggregates unique customer broadcast groups across Leads and Contacts', async () => {
    Lead.find.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([
        { phoneNumber: '9876543210', tags: ['Thekedar', 'VIP'] },
        { phoneNumber: '9876500000', tags: ['Plumber', 'ig_comment'] }
      ])
    });
    Contact.find.mockReturnValue({
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([
        { phone: '9876543210', tags: ['Thekedar'] },
        { phone: '9123456789', tags: ['Thekedar'] }
      ])
    });

    const req = { user: { _id: 'user1' }, query: {} };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

    await getBroadcastGroups(req, res);

    expect(res.json).toHaveBeenCalledWith({
      success: true,
      groups: expect.arrayContaining([
        { name: 'Thekedar', count: 2 },
        { name: 'VIP', count: 1 },
        { name: 'Plumber', count: 1 }
      ])
    });
  });

  it('filters broadcast recipients by groupTag across Leads and Contacts cleanly', async () => {
    User.findById.mockResolvedValue({
      _id: 'user1',
      businessName: 'Ganesh Traders',
      whatsappConfig: { phoneNumberId: 'pid_1', accessToken: 'tok_1', wabaId: 'waba_1' }
    });
    metaTemplateService.getTemplatesFromMeta.mockResolvedValue([
      { name: 'cement_offer', status: 'APPROVED', language: 'en_US' }
    ]);
    metaTemplateService.countTemplateBodyParams.mockReturnValue(2);
    metaTemplateService.sendTemplateMessage.mockResolvedValue({ messages: [{ id: 'wamid_1' }] });
    Message.create.mockResolvedValue({});
    Lead.updateOne.mockResolvedValue({});

    Lead.find.mockReturnValue({
      limit: jest.fn().mockResolvedValue([
        { _id: 'l1', name: 'Ramesh', phoneNumber: '9876543210', tags: ['Thekedar'] }
      ])
    });
    Contact.find.mockReturnValue({
      limit: jest.fn().mockResolvedValue([
        { _id: 'c1', name: 'Suresh', phone: '9123456789', tags: ['Thekedar'] }
      ])
    });

    const req = {
      user: { _id: 'user1' },
      body: { templateName: 'cement_offer', groupTag: 'Thekedar', workspaceId: 'main' }
    };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

    await sendTemplateBroadcast(req, res);

    expect(Lead.find).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'user1',
      tags: expect.objectContaining({ $in: expect.any(Array) })
    }));
    expect(metaTemplateService.sendTemplateMessage).toHaveBeenCalledTimes(2);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      stats: { target: 2, sent: 2, failed: 0 }
    }));
  });
});
