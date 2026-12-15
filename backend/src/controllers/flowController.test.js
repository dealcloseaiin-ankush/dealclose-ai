jest.mock('../workers/automationWorker', () => ({
  automationQueue: { add: jest.fn() }
}));
jest.mock('./googleSheetsController', () => ({
  appendLeadToSheet: jest.fn().mockResolvedValue(true)
}));
jest.mock('../services/aiService', () => ({
  generateAIResponse: jest.fn()
}));
jest.mock('../services/whatsappService', () => ({
  sendTextMessage: jest.fn(),
  sendInteractiveMessage: jest.fn()
}));
jest.mock('../services/instagramService', () => ({
  publishInstagramMedia: jest.fn()
}));
jest.mock('../services/metaTemplateService', () => ({}));
jest.mock('../services/metaAdsService', () => ({}));
jest.mock('../services/callService', () => ({}));
jest.mock('../services/ocrService', () => ({}));
jest.mock('../utils/billing', () => ({}));
jest.mock('../models/flowModel', () => ({}));
jest.mock('../models/userModel', () => ({}));
jest.mock('../models/leadModel', () => ({}));
jest.mock('../models/messageModel', () => ({}));
jest.mock('../models/GeneratedPostModel', () => ({}));

const { buildFlowSaveQuery, buildFlowListQuery, evaluateFlowDiagnostics } = require('./flowController');
const { __flowHelpers } = require('./whatsapp.webhook.controller');

describe('flow query builders', () => {
  it('keeps main and branch flows separate by platform and workspace', () => {
    expect(buildFlowSaveQuery({ userId: 'user-1', name: 'Welcome Flow', workspaceId: 'main', platform: 'whatsapp' })).toEqual({
      userId: 'user-1',
      name: 'Welcome Flow',
      platform: 'whatsapp'
    });

    expect(buildFlowSaveQuery({ userId: 'user-1', name: 'Welcome Flow', workspaceId: 'branch-1', platform: 'instagram' })).toEqual({
      userId: 'user-1',
      name: 'Welcome Flow',
      platform: 'instagram',
      workspaceId: 'branch-1'
    });
  });

  it('filters main workspace flows correctly while preserving platform scoping', () => {
    expect(buildFlowListQuery({ userId: 'user-1', workspaceId: 'main', platform: 'instagram' })).toEqual({
      $and: [
        { userId: 'user-1' },
        { platform: 'instagram' },
        {
          $or: [
            { workspaceId: 'main' },
            { workspaceId: { $in: [null, ''] } },
            { workspaceId: { $exists: false } }
          ]
        }
      ]
    });
  });
});

describe('flow diagnostics & branch routing helpers', () => {
  it('verifies branch flow connection using main WhatsApp fallback and detects ownerPhone tip', () => {
    const user = {
      businessName: 'Ganesh Traders',
      ownerPhone: '917828289433',
      whatsappConfig: { accessToken: 'tok-123', phoneNumberId: 'pn-123', displayPhoneNumber: '+91 7828289433' },
      workspaces: [{ _id: 'ws_paints', name: 'Ganesh Paints Branch' }]
    };
    const targetFlow = {
      _id: 'flow_1',
      name: 'Paints Inquiry',
      workspaceId: 'ws_paints',
      platform: 'whatsapp',
      isActive: true,
      flowData: {
        nodes: [
          { id: '1', type: 'trigger', data: { triggerType: 'keyword', keyword: 'paint, putty' } },
          { id: '2', type: 'message', data: { message: 'Welcome to Ganesh Paints!' } }
        ],
        edges: [{ id: 'e1-2', source: '1', target: '2' }]
      }
    };

    const diag = evaluateFlowDiagnostics({ user, targetFlow, allFlows: [targetFlow], workspaceId: 'ws_paints', platform: 'whatsapp' });
    expect(diag.isLiveReady).toBe(true);
    expect(diag.credentialSource).toBe('main_fallback');
    expect(diag.branchName).toBe('Ganesh Paints Branch');
    expect(diag.keywords).toEqual(['paint', 'putty']);
    expect(diag.ownerPhoneTip).toContain('TEST paint');
  });

  it('flags paused flows, missing credentials, and cross-flow keyword conflicts', () => {
    const user = { businessName: 'Ganesh Traders', workspaces: [] };
    const flowA = {
      _id: 'flow_a',
      name: 'Flow A',
      workspaceId: 'main',
      platform: 'whatsapp',
      isActive: false,
      flowData: {
        nodes: [
          { id: '1', type: 'trigger', data: { triggerType: 'keyword', keyword: 'price' } },
          { id: '2', type: 'message', data: { message: 'Hi' } }
        ],
        edges: [{ id: 'e1-2', source: '1', target: '2' }]
      }
    };
    const flowB = {
      _id: 'flow_b',
      name: 'Flow B',
      workspaceId: 'main',
      platform: 'whatsapp',
      isActive: true,
      flowData: {
        nodes: [{ id: '1', type: 'trigger', data: { triggerType: 'keyword', keyword: 'price' } }],
        edges: []
      }
    };

    const diag = evaluateFlowDiagnostics({ user, targetFlow: flowA, allFlows: [flowA, flowB] });
    expect(diag.isLiveReady).toBe(false);
    expect(diag.checks.find((c) => c.key === 'active').ok).toBe(false);
    expect(diag.checks.find((c) => c.key === 'channel').ok).toBe(false);
    expect(diag.checks.find((c) => c.key === 'conflicts').ok).toBe(false);
    expect(diag.keywordConflicts).toHaveLength(1);
  });

  it('matches custom branch keyword and business_selected triggers accurately', () => {
    const branchFlow = {
      _id: 'bf_1',
      flowData: {
        nodes: [
          { id: '1', type: 'trigger', data: { triggerType: 'business_selected' } },
          { id: '2', type: 'message', data: { message: 'Branch Welcome' } }
        ],
        edges: [{ id: 'e1-2', source: '1', target: '2' }]
      }
    };

    expect(__flowHelpers.findMatchingTriggerNode(branchFlow, 'hi', { allowBusinessSelected: false })).toBeNull();
    expect(__flowHelpers.findMatchingTriggerNode(branchFlow, '', { allowBusinessSelected: true })?.id).toBe('1');
  });
});
