const Flow = require('../models/flowModel');
const User = require('../models/userModel');
const Lead = require('../models/leadModel');

const buildFlowSaveQuery = ({ userId, name, workspaceId, platform }) => {
  const isMainWorkspace = !workspaceId || workspaceId === 'main';
  const query = { userId, name, platform: platform || 'whatsapp' };

  if (!isMainWorkspace) {
    query.workspaceId = workspaceId;
  }

  return query;
};

// 🚀 INDUSTRY-SPECIFIC STARTER FLOWS & REUSABLE AUTOMATION BLUEPRINTS
const INDUSTRY_STARTER_FLOWS = {
  real_estate: [
    {
      name: 'Property Inquiry & Site Visit Auto-Booker',
      trigger: 'PROPERTY / 2BHK / 3BHK / VILLA',
      description: 'Incoming property inquiry -> Captures Budget & Preferred Location -> Auto-Sends Project Brochure PDF -> Schedules Sunday Site Visit & Assigns Sales Rep',
      flowData: {
        nodes: [
          { id: '1', type: 'trigger', data: { label: 'Customer asks about Property / Villa' }, position: { x: 250, y: 0 } },
          { id: '2', type: 'askQuestion', data: { question: 'Namaste! Kya aap 2 BHK, 3 BHK ya Luxury Villa dekh rahe hain?', replyType: 'open' }, position: { x: 250, y: 100 } },
          { id: '3', type: 'sendMessage', data: { message: 'Great! Ye raha hamara project brochure aur floor plans 📄', mediaUrl: 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c' }, position: { x: 250, y: 220 } },
          { id: '4', type: 'menu', data: { question: 'Kya aap Sunday 11:00 AM par Site Visit confirm karna chahte hain?', opt1: 'Haan Confirm Karein', opt2: 'Call Back Request', opt3: 'Price Sheet Bhejo' }, position: { x: 250, y: 340 } }
        ],
        edges: [
          { id: 'e1-2', source: '1', target: '2' },
          { id: 'e2-3', source: '2', target: '3', sourceHandle: 'replied' },
          { id: 'e3-4', source: '3', target: '4' }
        ]
      }
    }
  ],
  retail_fashion: [
    {
      name: 'Festive Catalog & Discount Auto-Closer',
      trigger: 'PRICE / DISCOUNT / SIZE / BUY',
      description: 'Customer asks price -> Sends Instant 20% OFF Coupon -> Shares Catalog Link -> Collects Delivery Address',
      flowData: {
        nodes: [
          { id: '1', type: 'trigger', data: { label: 'Customer asks for Price / Collection' }, position: { x: 250, y: 0 } },
          { id: '2', type: 'sendMessage', data: { message: 'Namaste! Aapke liye flat 20% OFF festive coupon code *FESTIVE20* apply ho chuka hai 🛍️' }, position: { x: 250, y: 100 } },
          { id: '3', type: 'askQuestion', data: { question: 'Aap kaunsa size dekh rahe hain (M / L / XL)?', replyType: 'open' }, position: { x: 250, y: 220 } }
        ],
        edges: [
          { id: 'e1-2', source: '1', target: '2' },
          { id: 'e2-3', source: '2', target: '3' }
        ]
      }
    }
  ],
  gym_fitness: [
    {
      name: 'Free VIP Trial Pass & Fitness Consultation',
      trigger: 'GYM / MEMBERSHIP / FEES / DIET',
      description: 'Captures fitness goal -> Sends 3-Day Free VIP Pass QR -> Books slot with Head Trainer',
      flowData: {
        nodes: [
          { id: '1', type: 'trigger', data: { label: 'Fitness Inquiry' }, position: { x: 250, y: 0 } },
          { id: '2', type: 'menu', data: { question: 'Aapka main fitness goal kya hai?', opt1: 'Weight Loss', opt2: 'Muscle Gain', opt3: 'General Fitness' }, position: { x: 250, y: 100 } },
          { id: '3', type: 'sendMessage', data: { message: 'Awesome! Aapka 3-Day Free VIP Workout Pass ready hai. Timings: 6 AM to 10 PM 💪' }, position: { x: 250, y: 220 } }
        ],
        edges: [
          { id: 'e1-2', source: '1', target: '2' },
          { id: 'e2-3', source: '2', target: '3' }
        ]
      }
    }
  ],
  restaurant_cafe: [
    {
      name: 'Table Reservation & Digital Menu Dispatch',
      trigger: 'MENU / TABLE / BOOK / ORDER',
      description: 'Customer says Menu/Book -> Sends Digital Food Menu -> Confirms Table for Guests -> Sends Location Pin',
      flowData: {
        nodes: [
          { id: '1', type: 'trigger', data: { label: 'Dining or Menu inquiry' }, position: { x: 250, y: 0 } },
          { id: '2', type: 'sendMessage', data: { message: 'Namaste! Ye raha hamara chef special digital menu 🍕' }, position: { x: 250, y: 100 } },
          { id: '3', type: 'askQuestion', data: { question: 'Kitne guests ke liye table reserve karni hai?', replyType: 'open' }, position: { x: 250, y: 220 } }
        ],
        edges: [
          { id: 'e1-2', source: '1', target: '2' },
          { id: 'e2-3', source: '2', target: '3', sourceHandle: 'replied' }
        ]
      }
    }
  ],
  hardware_sanitary: [
    {
      name: 'Paints & Building Material Bulk Estimate Bot',
      trigger: 'PAINT / CEMENT / PIPE / RATE / QUOTE',
      description: 'Captures Material Requirement -> Auto Calculates Estimate -> Dispatches Wholesale Rate Card',
      flowData: {
        nodes: [
          { id: '1', type: 'trigger', data: { label: 'Hardware or Material inquiry' }, position: { x: 250, y: 0 } },
          { id: '2', type: 'menu', data: { question: 'Aapko kis material ki requirement hai?', opt1: 'Asian Paints / Texture', opt2: 'Cement & TMT Steel', opt3: 'Pipes & Sanitary Fittings' }, position: { x: 250, y: 100 } },
          { id: '3', type: 'sendMessage', data: { message: 'Great! Hamare wholesale discount rates aapke quantity ke hisab se ready hain. Hamara staff estimate bhej raha hai 🔧' }, position: { x: 250, y: 220 } }
        ],
        edges: [
          { id: 'e1-2', source: '1', target: '2' },
          { id: 'e2-3', source: '2', target: '3' }
        ]
      }
    }
  ],
  electricals_electronics: [
    {
      name: 'Home Appliance & 0% EMI Finder',
      trigger: 'AC / TV / FRIDGE / WIRING / EMI',
      description: 'Customer asks appliance -> Checks 0% EMI availability -> Sends product specs & store warranty',
      flowData: {
        nodes: [
          { id: '1', type: 'trigger', data: { label: 'Electronics inquiry' }, position: { x: 250, y: 0 } },
          { id: '2', type: 'menu', data: { question: 'Aap kaunsa appliance dekh rahe hain?', opt1: 'Inverter AC / Split AC', opt2: 'Smart TV & Soundbar', opt3: 'Home Wiring & Switchboards' }, position: { x: 250, y: 100 } },
          { id: '3', type: 'sendMessage', data: { message: 'Aaj hi buy karein 0% Down Payment par! Free home delivery & same-day installation available ⚡' }, position: { x: 250, y: 220 } }
        ],
        edges: [
          { id: 'e1-2', source: '1', target: '2' },
          { id: 'e2-3', source: '2', target: '3' }
        ]
      }
    }
  ],
  mobile_laptops: [
    {
      name: 'Mobile Screen Repair & Gadget Quote Bot',
      trigger: 'SCREEN / REPAIR / IPHONE / BATTERY / GADGET',
      description: 'Customer enters phone model -> Gives instant repair estimate -> Books technician doorstep slot',
      flowData: {
        nodes: [
          { id: '1', type: 'trigger', data: { label: 'Phone repair or gadget inquiry' }, position: { x: 250, y: 0 } },
          { id: '2', type: 'askQuestion', data: { question: 'Aapke phone ka brand aur model kya hai? (e.g. iPhone 13 / OnePlus 11)', replyType: 'open' }, position: { x: 250, y: 100 } },
          { id: '3', type: 'sendMessage', data: { message: 'Original screen replacement par 6 Months Warranty + Free Temper Glass offer chal raha hai 📱' }, position: { x: 250, y: 220 } }
        ],
        edges: [
          { id: 'e1-2', source: '1', target: '2' },
          { id: 'e2-3', source: '2', target: '3', sourceHandle: 'replied' }
        ]
      }
    }
  ],
  furniture_interior: [
    {
      name: 'Custom Sofa & Modular Interior Visualizer',
      trigger: 'SOFA / BED / MODULAR KITCHEN / INTERIOR',
      description: 'Customer shares room size -> Sends Lookbook Catalog -> Books Free Designer Site Visit',
      flowData: {
        nodes: [
          { id: '1', type: 'trigger', data: { label: 'Furniture inquiry' }, position: { x: 250, y: 0 } },
          { id: '2', type: 'menu', data: { question: 'Aapko kiske designs dekhne hain?', opt1: 'Custom Luxury Sofa', opt2: 'King Size Beds & Wardrobes', opt3: 'Modular Kitchen 3D Design' }, position: { x: 250, y: 100 } },
          { id: '3', type: 'sendMessage', data: { message: 'Namaste! Ye raha hamara 2026 Interior Lookbook PDF. Free 3D design consultation book ho chuka hai 🛋️' }, position: { x: 250, y: 220 } }
        ],
        edges: [
          { id: 'e1-2', source: '1', target: '2' },
          { id: 'e2-3', source: '2', target: '3' }
        ]
      }
    }
  ]
};

exports.getIndustryStarterFlows = async (req, res) => {
  try {
    const { category = 'all' } = req.query;
    if (category !== 'all' && INDUSTRY_STARTER_FLOWS[category]) {
      return res.json({ success: true, flows: INDUSTRY_STARTER_FLOWS[category] });
    }
    res.json({ success: true, flows: INDUSTRY_STARTER_FLOWS });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

const buildFlowListQuery = ({ userId, workspaceId, platform, workspaceAliases = [] }) => {
  const query = { $and: [{ userId }] };

  if (platform && platform !== 'all') {
    if (platform === 'whatsapp') {
      query.$and.push({ $or: [{ platform: 'whatsapp' }, { platform: { $exists: false } }] });
    } else {
      query.$and.push({ platform });
    }
  }

  if (workspaceId && workspaceId !== 'all') {
    if (workspaceId !== 'main') {
      const candidates = Array.from(new Set([workspaceId, ...workspaceAliases].filter(Boolean)));
      query.$and.push(candidates.length > 1 ? { workspaceId: { $in: candidates } } : { workspaceId });
    } else {
      const mainOr = [
        { workspaceId: 'main' },
        { workspaceId: { $in: [null, ''] } },
        { workspaceId: { $exists: false } },
        ...workspaceAliases.filter(Boolean).map((alias) => ({ workspaceId: alias }))
      ];
      query.$and.push({ $or: mainOr });
    }
  }

  return query;
};

const summarizeFlowDoc = (f) => {
  const nodes = Array.isArray(f?.flowData?.nodes) ? f.flowData.nodes : [];
  const triggerKeywords = nodes
    .filter((n) => n.type === 'trigger' || n.type === 'triggerNode')
    .map((n) => n.data?.keyword || n.data?.keywords || n.data?.label || '')
    .filter(Boolean)
    .join(', ');
  const { flowData, ...rest } = f;
  return {
    ...rest,
    nodeCount: nodes.length,
    triggerSummary: triggerKeywords || flowData?.trigger || '',
    descriptionSummary:
      flowData?.description ||
      (nodes.length > 0 ? `${nodes.length} Visual Automation Nodes` : 'Automated Workflow')
  };
};

// @desc    Save or Update a Flow
// @route   POST /api/whatsapp/flows
async function saveFlow(req, res) {
  try {
    let { flowId, _id, name, flowData, workspaceId, platform } = req.body;
    const userId = req.user?._id || req.user?.id;

    if (!userId) {
      return res.status(401).json({ success: false, message: 'Unauthorized. Please login again.' });
    }

    if (!flowData) {
      return res.status(400).json({ success: false, message: 'Flow data is required' });
    }

    if (!name || name.trim() === '') {
      name = `Flow-${Math.floor(Math.random() * 10000)}`;
    }

    const isMainWorkspace = !workspaceId || workspaceId === 'main';
    const targetWorkspaceId = isMainWorkspace ? 'main' : workspaceId;
    const targetPlatform = platform || 'whatsapp';

    // Normalize legacy/mobile node types so webhook execution & FlowBuilder always stay consistent
    const normalizedFlowData = {
      ...flowData,
      nodes: Array.isArray(flowData.nodes)
        ? flowData.nodes.map((node) => {
            let normalizedType = node.type;
            if (normalizedType === 'triggerNode') normalizedType = 'trigger';
            else if (normalizedType === 'messageNode' || normalizedType === 'sendMessage') normalizedType = 'message';
            else if (normalizedType === 'ask_question') normalizedType = 'askQuestion';
            return { ...node, type: normalizedType };
          })
        : [],
      edges: Array.isArray(flowData.edges) ? flowData.edges : []
    };

    const updatePayload = { 
      name, 
      flowData: normalizedFlowData, 
      platform: targetPlatform,
      workspaceId: targetWorkspaceId,
      isActive: true 
    };

    let flow = null;
    const targetFlowId = flowId || _id;

    if (targetFlowId) {
      flow = await Flow.findOneAndUpdate(
        { _id: targetFlowId, userId },
        { $set: updatePayload },
        { new: true }
      );
    }

    if (!flow) {
      // Try to find by userId, name, workspaceId and platform
      flow = await Flow.findOneAndUpdate(
        { userId, name, workspaceId: targetWorkspaceId, platform: targetPlatform },
        { $set: updatePayload },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    }

    // 🛡️ SECURITY & CONFLICT INSPECTOR: Check for duplicate trigger keywords across other active flows
    const conflicts = [];
    const currentNodes = flowData.nodes || [];
    const triggerNodes = currentNodes.filter(n => n.type === 'trigger');
    const currentKeywords = [];
    for (const t of triggerNodes) {
      const kwStr = t.data?.keyword || t.data?.keywords || '';
      if (kwStr) {
        kwStr.split(',').map(k => k.trim().toLowerCase()).filter(Boolean).forEach(k => currentKeywords.push(k));
      }
    }

    if (currentKeywords.length > 0) {
      const otherFlows = await Flow.find({
        userId,
        _id: { $ne: flow._id },
        workspaceId: targetWorkspaceId,
        platform: targetPlatform,
        isActive: { $ne: false }
      }).select('name flowData').lean();

      for (const other of otherFlows) {
        const otherTriggers = (other.flowData?.nodes || []).filter(n => n.type === 'trigger');
        for (const ot of otherTriggers) {
          const otKwStr = ot.data?.keyword || ot.data?.keywords || '';
          const otKeywords = otKwStr.split(',').map(k => k.trim().toLowerCase()).filter(Boolean);
          const overlap = currentKeywords.filter(k => otKeywords.includes(k));
          if (overlap.length > 0) {
            conflicts.push({
              conflictingFlowName: other.name,
              keywords: overlap,
              message: `Keyword(s) [${overlap.join(', ')}] already used in "${other.name}". Same workspace & platform me clash ho sakta hai.`
            });
          }
        }
      }
    }

    res.status(200).json({ success: true, message: 'Flow saved successfully', flow, conflicts });
  } catch (error) {
    console.error('❌ Save Flow Error details:', error);
    res.status(500).json({ success: false, message: `DB Error: ${error.message}` });
  }
}

// @desc    Get all Flows for User
// @route   GET /api/whatsapp/flows
async function getFlows(req, res) {
  try {
    const userId = req.user?._id || req.user?.id;
    const { workspaceId, platform, flowId } = req.query;

    // 🚀 FIX: Handle single flow fetch for the 'Load' button correctly.
    if (flowId) {
      const flow = await Flow.findOne({ _id: flowId, userId }).lean();
      return res.json({ success: true, data: flow ? [flow] : [] });
    }

    // 🚀 NEW DEBUG LOG: Fetch all flows for the user to see the total count before filtering.
    const allUserFlows = await Flow.find({ userId }).select('name platform workspaceId').lean();
    console.log(`[Flow Master Debug] User ${userId} has a total of ${allUserFlows.length} flows in the database.`);
    console.log('[Flow Master Debug] All Flows List:', allUserFlows.map(f => ({ 
      name: f.name, 
      platform: f.platform || 'whatsapp (old)', 
      workspace: f.workspaceId || 'main' 
    })));

    // Resolve workspace aliases (Mongo _id, workspace name/slug) so DealClose AI & sub-branches always match DB flows
    let workspaceAliases = [];
    if (workspaceId && workspaceId !== 'all') {
      const userDoc = await User.findById(userId).select('businessName workspaces').lean().catch(() => null);
      if (userDoc) {
        if (workspaceId === 'main') {
          if (userDoc.businessName) {
            workspaceAliases.push(userDoc.businessName, userDoc.businessName.toLowerCase());
          }
        } else {
          const matchedWs = (userDoc.workspaces || []).find(
            (w) => String(w._id) === String(workspaceId) ||
              (w.name && w.name.toLowerCase() === String(workspaceId).toLowerCase())
          );
          if (matchedWs) {
            workspaceAliases.push(String(matchedWs._id));
            if (matchedWs.name) {
              workspaceAliases.push(matchedWs.name, matchedWs.name.toLowerCase());
            }
          }
        }
      }
    }

    const query = buildFlowListQuery({ userId, workspaceId, platform, workspaceAliases });

    const rawFlows = await Flow.find(query)
      .sort({ createdAt: -1 })
      .lean();

    const flows = rawFlows.map(summarizeFlowDoc);

    // 🚀 DEBUG LOG: Aapke liye special debug log
    console.log(`[Flow Debug] Found ${flows.length} flows for query:`, JSON.stringify(query));

    res.status(200).json({ success: true, data: flows });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
}

// @desc    Delete a Flow
// @route   DELETE /api/whatsapp/flows/:flowId
async function deleteFlow(req, res) {
  try {
    const userId = req.user?._id || req.user?.id;
    const { flowId } = req.params;

    const deletedFlow = await Flow.findOneAndDelete({ _id: flowId, userId });

    if (!deletedFlow) {
      return res.status(404).json({ success: false, message: 'Flow not found or you do not have permission to delete it.' });
    }

    res.status(200).json({ success: true, message: 'Flow deleted successfully.' });
  } catch (error) {
    console.error('❌ [DEBUG] Delete Flow Error:', error);
    res.status(500).json({ success: false, message: `DB Error: ${error.message}` });
  }
}

// @desc    Rename a Flow
// @route   PATCH /api/whatsapp/flows/:flowId/rename
async function renameFlow(req, res) {
  try {
    const userId = req.user?._id || req.user?.id;
    const { flowId } = req.params;
    const { newName } = req.body;

    if (!newName || newName.trim() === '') {
      return res.status(400).json({ success: false, message: 'New name is required.' });
    }

    const updatedFlow = await Flow.findOneAndUpdate({ _id: flowId, userId }, { $set: { name: newName } }, { new: true });
    if (!updatedFlow) return res.status(404).json({ success: false, message: 'Flow not found.' });
    res.status(200).json({ success: true, message: 'Flow renamed successfully.', flow: updatedFlow });
  } catch (error) {
    console.error('❌ [DEBUG] Rename Flow Error:', error);
    res.status(500).json({ success: false, message: `DB Error: ${error.message}` });
  }
}

// @desc    Re-assign a Flow to a different workspace
// @route   PATCH /api/whatsapp/flows/:flowId/reassign
async function reassignFlow(req, res) {
  try {
    const userId = req.user?._id || req.user?.id;
    const { flowId } = req.params;
    const { newWorkspaceId } = req.body;

    if (!newWorkspaceId) {
      return res.status(400).json({ success: false, message: 'New workspace ID is required.' });
    }

    const updatedFlow = await Flow.findOneAndUpdate({ _id: flowId, userId }, { $set: { workspaceId: newWorkspaceId } }, { new: true });
    if (!updatedFlow) return res.status(404).json({ success: false, message: 'Flow not found.' });
    res.status(200).json({ success: true, message: 'Flow re-assigned successfully.', flow: updatedFlow });
  } catch (error) {
    console.error('❌ [DEBUG] Re-assign Flow Error:', error);
    res.status(500).json({ success: false, message: `DB Error: ${error.message}` });
  }
}

// @desc    Toggle a Flow's active status (ON / OFF)
// @route   PATCH /api/whatsapp/flows/:flowId/toggle
async function toggleFlow(req, res) {
  try {
    const userId = req.user?._id || req.user?.id;
    const { flowId } = req.params;

    const flow = await Flow.findOne({ _id: flowId, userId });
    if (!flow) {
      return res.status(404).json({ success: false, message: 'Flow not found.' });
    }

    flow.isActive = flow.isActive === false;
    await flow.save();

    res.status(200).json({ success: true, isActive: flow.isActive, flow });
  } catch (error) {
    console.error('❌ [DEBUG] Toggle Flow Error:', error);
    res.status(500).json({ success: false, message: `DB Error: ${error.message}` });
  }
}

// @desc    Get Industry Reusable Starter Automation Flows
// @route   GET /api/whatsapp/flows/industry-templates
async function getIndustryStarterFlows(req, res) {
  try {
    const { industry } = req.query;
    if (industry && INDUSTRY_STARTER_FLOWS[industry]) {
      return res.status(200).json({ success: true, templates: INDUSTRY_STARTER_FLOWS[industry] });
    }
    return res.status(200).json({ success: true, templates: INDUSTRY_STARTER_FLOWS });
  } catch (error) {
    console.error('❌ [DEBUG] Get Industry Starter Flows Error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
}

const evaluateFlowDiagnostics = ({
  user = {},
  targetFlow = null,
  allFlows = [],
  workspaceId = 'main',
  platform = 'whatsapp',
  leadStats = {}
}) => {
  const effectiveWsId = targetFlow?.workspaceId || workspaceId || 'main';
  const effectivePlatform = targetFlow?.platform || platform || 'whatsapp';
  const isMain = !effectiveWsId || effectiveWsId === 'main' || effectiveWsId === 'ws_main';
  const workspaces = Array.isArray(user?.workspaces) ? user.workspaces : [];
  const branchWs = !isMain
    ? workspaces.find((w) => String(w._id) === String(effectiveWsId) || (w.name && w.name.toLowerCase() === String(effectiveWsId).toLowerCase()))
    : null;

  const branchName = isMain
    ? (user?.businessName || 'Main Business')
    : (branchWs?.name || effectiveWsId);

  // 1. Live Channel Connection Check (Branch-specific first, Main fallback)
  let channelConnected = false;
  let credentialSource = 'missing';
  let channelIdentifier = '';

  if (effectivePlatform === 'instagram') {
    const branchIg = branchWs?.instagramConfig || branchWs?.igConfig || {};
    const mainIg = user?.instagramConfig || user?.igConfig || {};
    const branchIgId = branchIg.instagramBusinessAccountId || branchIg.facebookPageId || branchIg.instagramAccountId;
    const mainIgId = mainIg.instagramBusinessAccountId || mainIg.facebookPageId || mainIg.instagramAccountId;
    if (branchIg.accessToken && branchIgId) {
      channelConnected = true;
      credentialSource = 'branch';
      channelIdentifier = branchIg.username ? `@${branchIg.username}` : String(branchIgId);
    } else if (mainIg.accessToken && mainIgId) {
      channelConnected = true;
      credentialSource = isMain ? 'main' : 'main_fallback';
      channelIdentifier = mainIg.username ? `@${mainIg.username}` : String(mainIgId);
    }
  } else {
    const branchWa = branchWs?.whatsappConfig || {};
    const mainWa = user?.whatsappConfig || {};
    if (branchWa.accessToken && branchWa.phoneNumberId) {
      channelConnected = true;
      credentialSource = 'branch';
      channelIdentifier = branchWa.displayPhoneNumber || String(branchWa.phoneNumberId);
    } else if (mainWa.accessToken && mainWa.phoneNumberId) {
      channelConnected = true;
      credentialSource = isMain ? 'main' : 'main_fallback';
      channelIdentifier = mainWa.displayPhoneNumber || String(mainWa.phoneNumberId);
    }
  }

  // 2. Graph & Trigger Diagnostics
  const nodes = Array.isArray(targetFlow?.flowData?.nodes) ? targetFlow.flowData.nodes : [];
  const edges = Array.isArray(targetFlow?.flowData?.edges) ? targetFlow.flowData.edges : [];
  const triggerNodes = nodes.filter((n) => n.type === 'trigger' || n.type === 'triggerNode');
  const connectedTriggers = triggerNodes.filter((t) => edges.some((e) => e.source === t.id && e.target));

  const keywordList = [];
  const triggerTypes = [];
  triggerNodes.forEach((t) => {
    const tType = t.data?.triggerType || 'keyword';
    triggerTypes.push(tType);
    const kw = String(t.data?.keyword || t.data?.keywords || t.data?.trigger || '').trim();
    if (kw) {
      kw.split(/[,/|]+/).map((k) => k.trim().toLowerCase()).filter(Boolean).forEach((k) => keywordList.push(k));
    }
  });

  // 3. Cross-flow Keyword Conflicts on same platform
  const samePlatformActiveFlows = (allFlows || []).filter(
    (f) => (!targetFlow?._id || String(f._id) !== String(targetFlow._id))
      && f.isActive !== false
      && (f.platform || 'whatsapp') === effectivePlatform
  );
  const keywordConflicts = [];
  if (keywordList.length > 0) {
    samePlatformActiveFlows.forEach((other) => {
      const otherKws = [];
      (other.flowData?.nodes || [])
        .filter((n) => n.type === 'trigger' || n.type === 'triggerNode')
        .forEach((ot) => {
          const okw = String(ot.data?.keyword || ot.data?.keywords || ot.data?.trigger || '').trim();
          if (okw) okw.split(/[,/|]+/).map((k) => k.trim().toLowerCase()).filter(Boolean).forEach((k) => otherKws.push(k));
        });
      const overlap = Array.from(new Set(keywordList.filter((k) => otherKws.includes(k))));
      if (overlap.length > 0) {
        keywordConflicts.push({
          flowId: String(other._id),
          flowName: other.name,
          workspaceId: other.workspaceId || 'main',
          keywords: overlap
        });
      }
    });
  }

  const checks = [
    {
      key: 'saved',
      label: 'Flow Saved in Database',
      ok: Boolean(targetFlow?._id),
      detail: targetFlow?._id ? `Saved (${targetFlow.name})` : 'Abhi save nahi hua hai — Save Flow 💾 dabayein.'
    },
    {
      key: 'active',
      label: 'Flow Active Status (ON/OFF)',
      ok: targetFlow ? targetFlow.isActive !== false : false,
      detail: !targetFlow
        ? 'Save karne ke baad check hoga.'
        : targetFlow.isActive !== false
          ? 'ACTIVE ✅ — Webhook is flow ko run kar sakta hai.'
          : 'PAUSED ⏸️ — Manage List me jaakar isse ACTIVE karein.'
    },
    {
      key: 'branch_link',
      label: 'Branch / Workspace Binding',
      ok: isMain || Boolean(branchWs),
      detail: isMain
        ? `Linked to Main Business: ${branchName}`
        : branchWs
          ? `Linked to Branch: "${branchName}" (${credentialSource === 'branch' ? 'Dedicated Branch Number' : 'Shared Main Number + Smart Cross-Branch Routing'})`
          : `Warning: Workspace "${effectiveWsId}" profile me nahi mila.`
    },
    {
      key: 'channel',
      label: `${effectivePlatform === 'instagram' ? 'Instagram' : 'WhatsApp'} Webhook & Token Connection`,
      ok: channelConnected,
      detail: channelConnected
        ? `Connected (${credentialSource === 'branch' ? 'Dedicated Branch' : 'Main Account'}): ${channelIdentifier}`
        : `${effectivePlatform === 'instagram' ? 'Instagram Page/Token' : 'WhatsApp Phone ID / Token'} connected nahi hai. Settings > Integrations check karein.`
    },
    {
      key: 'trigger_wiring',
      label: 'Trigger & Edge Wiring',
      ok: connectedTriggers.length > 0 && (keywordList.length > 0 || triggerTypes.includes('business_selected')),
      detail: connectedTriggers.length === 0
        ? 'Start Trigger kisi next block se connected nahi hai.'
        : (keywordList.length > 0
            ? `Keywords active: ${keywordList.join(', ')}${!isMain && credentialSource === 'main_fallback' ? ' (Main number par seedha keyword bhejne par bhi trigger hoga!)' : ''}`
            : triggerTypes.includes('business_selected')
              ? 'Trigger mode: Branch Select hone par chalega ("When Business is Selected"). Direct keyword ke liye Keywords bhi add kar sakte hain.'
              : 'Trigger me koi keyword set nahi hai.')
    },
    {
      key: 'conflicts',
      label: 'Keyword Conflict Check',
      ok: keywordConflicts.length === 0,
      detail: keywordConflicts.length === 0
        ? 'Kisi doosre active flow se keyword clash nahi hai.'
        : keywordConflicts.map((c) => `"${c.flowName}" (${c.workspaceId}) se [${c.keywords.join(', ')}] clash kar raha hai`).join('; ')
    }
  ];

  const isLiveReady = checks.every((c) => c.ok);
  const ownerPhoneTip = user?.ownerPhone
    ? `Owner Testing Tip: Aapka number (${user.ownerPhone}) Owner Co-Pilot mode me rehta hai. Apne WhatsApp se is flow ko live test karne ke liye "${keywordList[0] ? `TEST ${keywordList[0]}` : 'TEST'}" bhejein ya kisi doosre customer number se message karein.`
    : null;

  return {
    isLiveReady,
    workspaceId: effectiveWsId,
    branchName,
    platform: effectivePlatform,
    channelConnected,
    credentialSource,
    channelIdentifier,
    keywords: keywordList,
    triggerTypes,
    keywordConflicts,
    ownerPhoneTip,
    leadStats: {
      activeInThisFlow: leadStats.activeInThisFlow || 0,
      aiPausedCount: leadStats.aiPausedCount || 0
    },
    checks
  };
};

// @desc    Live Diagnostics for Flow + Branch + Channel Link Health
// @route   GET /api/whatsapp/flows/diagnostics
async function getFlowDiagnostics(req, res) {
  try {
    const userId = req.user?._id || req.user?.id;
    const { flowId, workspaceId = 'main', platform = 'whatsapp' } = req.query;

    const [user, allFlows] = await Promise.all([
      User.findById(userId).lean(),
      Flow.find({ userId }).lean()
    ]);

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const targetFlow = flowId
      ? allFlows.find((f) => String(f._id) === String(flowId)) || null
      : null;

    let activeInThisFlow = 0;
    const aiPausedCount = await Lead.countDocuments({
      userId,
      isAiPaused: true,
      aiPausedUntil: { $gt: new Date() }
    });
    if (targetFlow?._id) {
      activeInThisFlow = await Lead.countDocuments({
        userId,
        'activeFlowState.flowId': String(targetFlow._id)
      });
    }

    const diagnostics = evaluateFlowDiagnostics({
      user,
      targetFlow,
      allFlows,
      workspaceId,
      platform,
      leadStats: { activeInThisFlow, aiPausedCount }
    });

    res.status(200).json({ success: true, data: diagnostics });
  } catch (error) {
    console.error('❌ [DEBUG] Flow Diagnostics Error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
}

module.exports = {
  saveFlow,
  getFlows,
  deleteFlow,
  renameFlow,
  reassignFlow,
  toggleFlow,
  getIndustryStarterFlows,
  getFlowDiagnostics,
  evaluateFlowDiagnostics,
  buildFlowSaveQuery,
  buildFlowListQuery
};
