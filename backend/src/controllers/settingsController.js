const User = require('../models/userModel');
const Flow = require('../models/flowModel');
const axios = require('axios');

// 🔥 HELPER: Magic Onboarding - Auto-create a default flow based on business type
const autoCreateDefaultFlow = async (userId, businessDescription, businessName) => {
    try {
        // Check if a default flow already exists to prevent duplicates
        const existingFlow = await Flow.findOne({ 
            userId: userId, 
            name: { $regex: /Instagram Collab Flow|Lead Generation Auto|Real Estate Lead Capture/i } 
        });
        if (existingFlow) {
            console.log(`[Magic Onboarding] Default flow already exists for user. Skipping creation.`);
            return;
        }

        const isInfluencer = /influencer|creator|collab|youtube|instagram|vlog|artist|model/i.test(businessDescription || '');
        const isRealEstate = /property|real estate|flat|plot|realtor/i.test(businessDescription || '');

        let flowName = "Business Lead Capture";
        let flowData = {
            nodes: [
              { id: '1', type: 'trigger', data: { triggerType: 'keyword', keyword: 'hi, hello, price, info, catalog, order, support' }, position: { x: 400, y: 50 } },
              { id: '2', type: 'askQuestion', data: { question: `Welcome to ${businessName || 'our business'}! 👋 To serve you better, please reply with your Full Name and City.`, replyType: 'open' }, position: { x: 400, y: 160 } },
              { id: '3', type: 'menu', data: { message: 'Thanks {{name}}! What would you like to do today?', opt1: 'Explore Services/Products 📦', opt2: 'Customer Support 🎧', opt3: 'Talk to Sales 📞' }, position: { x: 400, y: 310 } },
              { id: '4', type: 'message', data: { message: 'Great! Here is our catalog/details: [Your Link Here]. Let us know what you need!' }, position: { x: 100, y: 500 } },
              { id: '5', type: 'message', data: { message: 'Please drop your query here, and our support team will review it shortly.' }, position: { x: 400, y: 500 } },
              { id: '6', type: 'message', data: { message: 'Our sales expert has been notified and will contact you shortly!' }, position: { x: 700, y: 500 } }
            ],
            edges: [ { id: 'e1-2', source: '1', target: '2' }, { id: 'e2-3', source: '2', target: '3', sourceHandle: 'replied' }, { id: 'e3-4', source: '3', target: '4', sourceHandle: 'opt_0' }, { id: 'e3-5', source: '3', target: '5', sourceHandle: 'opt_1' }, { id: 'e3-6', source: '3', target: '6', sourceHandle: 'opt_2' } ]
        };

        if (isInfluencer) {
            flowName = "Instagram Collab Flow";
            flowData = {
                nodes: [
                  { id: '1', type: 'trigger', data: { triggerType: 'keyword', keyword: 'collab, sponsor, brand, pr, ad, promotion, fan, hi' }, position: { x: 400, y: 50 } },
                  { id: '2', type: 'menu', data: { message: 'Hi! 👋 Thanks for reaching out. What are you looking for?', opt1: 'Collab / PR', opt2: 'Brand Promotion', opt3: 'Just a Fan ❤️' }, position: { x: 400, y: 160 } },
                  { id: '3', type: 'askQuestion', data: { question: 'Awesome! Please share your Brand Name, Budget, and Campaign Details.', replyType: 'open' }, position: { x: 100, y: 350 } },
                  { id: '4', type: 'askQuestion', data: { question: 'Great! What kind of promotion? (Reel/Story) Will you provide the script? And what is the budget?', replyType: 'open' }, position: { x: 400, y: 350 } },
                  { id: '5', 'type': 'message', data: { message: 'Aww! Thank you so much for the love and support! Means the world to me. ❤️✨' }, position: { x: 700, y: 350 } },
                  { id: '6', type: 'message', data: { message: 'Thank you! ✅ I have saved your details. My team will review and share the Media Kit shortly!' }, position: { x: 250, y: 550 } }
                ],
                edges: [ { id: 'e1-2', source: '1', target: '2' }, { id: 'e2-3', source: '2', target: '3', sourceHandle: 'opt_0' }, { id: 'e2-4', source: '2', target: '4', sourceHandle: 'opt_1' }, { id: 'e2-5', source: '2', target: '5', sourceHandle: 'opt_2' }, { id: 'e3-6', source: '3', target: '6', sourceHandle: 'replied' }, { id: 'e4-6', source: '4', target: '6', sourceHandle: 'replied' } ]
            };
        } else if (isRealEstate) {
            flowName = "Real Estate Lead Capture";
            flowData = {
              nodes: [
                { id: '1', type: 'trigger', data: { triggerType: 'keyword', keyword: 'hi, hello, property, buy, rent, flat, plot' }, position: { x: 400, y: 50 } },
                { id: '2', type: 'askQuestion', data: { question: `Welcome to ${businessName || 'our Real Estate agency'}! 🏢 Are you looking to Buy or Rent a property today?`, replyType: 'open' }, position: { x: 400, y: 160 } },
                { id: '3', type: 'askQuestion', data: { question: 'Great! To help you better, could you please share your preferred City and Budget?', replyType: 'open' }, position: { x: 400, y: 310 } },
                { id: '4', type: 'message', data: { message: 'Thanks, {{name}}! I have saved your details. Our property expert will contact you shortly with the best options! ⏳' }, position: { x: 400, y: 460 } }
              ],
              edges: [ { id: 'e1-2', source: '1', target: '2' }, { id: 'e2-3', source: '2', target: '3', sourceHandle: 'replied' }, { id: 'e3-4', source: '3', target: '4', sourceHandle: 'replied' } ]
            };
        }

        await Flow.create({ userId, workspaceId: 'main', name: flowName, flowData });
        console.log(`✅ [Magic Onboarding] Automatically created '${flowName}' for user.`);

    } catch (error) {
        console.error(`❌ [Magic Onboarding] Failed to auto-create flow for user:`, error.message);
    }
};

// @desc    Get User Settings
// @route   GET /api/users/settings
exports.getSettings = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized Session' });

    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });
    res.status(200).json({ success: true, data: user });
  } catch (error) {
    console.error('Get Settings Error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Save User & Integration Settings (WhatsApp, Twilio, Business Info)
// @route   POST /api/users/settings
exports.saveSettings = async (req, res) => {
  try {
    console.log(`\n➡️ [DEBUG Settings Update] Request received!`);
    const userId = req.user?._id || req.user?.id; 
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized Session' });

    const updates = req.body;
    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const updateData = {};

    if (updates.ownerPhone !== undefined) updateData.ownerPhone = updates.ownerPhone;
    if (updates.pinCode !== undefined) updateData.servedPinCodes = [updates.pinCode];
    if (updates.businessDescription !== undefined) updateData.businessDescription = updates.businessDescription;
    if (updates.businessName !== undefined) updateData.businessName = updates.businessName.trim() === '' ? 'Main Business' : updates.businessName;
    if (updates.aiName !== undefined) updateData.aiName = updates.aiName.trim() === '' ? 'DealClose AI' : updates.aiName.trim();
    if (updates.aiRules !== undefined) updateData.aiRules = updates.aiRules;
    if (updates.fallbackAction !== undefined) updateData.fallbackAction = updates.fallbackAction;
    if (updates.aiAgentEnabled !== undefined) updateData.aiAgentEnabled = updates.aiAgentEnabled;
    if (updates.acceptCollabs !== undefined) updateData.acceptCollabs = updates.acceptCollabs;
    if (updates.externalApiUrl !== undefined) updateData.externalApiUrl = updates.externalApiUrl;
    if (updates.externalApiToken !== undefined) updateData.externalApiToken = updates.externalApiToken;
    if (updates.externalApiSearchUrl !== undefined) updateData.externalApiSearchUrl = updates.externalApiSearchUrl;
    if (updates.externalApiPostUrl !== undefined) updateData.externalApiPostUrl = updates.externalApiPostUrl;
    if (updates.externalApiBlogUrl !== undefined) updateData.externalApiBlogUrl = updates.externalApiBlogUrl;
    if (updates.externalApiVisitUrl !== undefined) updateData.externalApiVisitUrl = updates.externalApiVisitUrl;
    if (updates.customWebhooks !== undefined) updateData.customWebhooks = updates.customWebhooks;
    
    // Magic Onboarding automated triggers
    if (updates.businessDescription && !user.businessDescription) {
        // 🚀 UPGRADE: Call the magic onboarding flow helper here as well.
        // This ensures that if an old user updates their profile for the first time, they also get a default flow.
        autoCreateDefaultFlow(userId, updates.businessDescription, updates.businessName || user.businessName).catch(e => console.log("Retroactive flow creation error:", e.message));
    }

    if (updates.workspaces !== undefined) {
      updateData.workspaces = updates.workspaces.filter(w => w.name && w.name.trim() !== '');
    }

    if (updates.whatsappConfig) updateData.whatsappConfig = updates.whatsappConfig;
    if (updates.twilioConfig) updateData.twilioConfig = updates.twilioConfig;
    if (updates.digitalCardConfig) updateData.digitalCardConfig = updates.digitalCardConfig;
    if (updates.metaAdsConfig) updateData.metaAdsConfig = updates.metaAdsConfig;

    // 🚀 CRASH-PROOF DISCONNECT ENGINE FOR OVERWRITE PROTECTION
    if (updates.instagramConfig && updates.instagramConfig.accessToken === '') {
      await User.updateOne({ _id: userId }, { $unset: { instagramConfig: 1, igConfig: 1 } });
      console.log(`✅ [saveSettings Path Forced strict $unset] for User: ${userId}`);
    } else if (updates.instagramConfig && updates.instagramConfig.accessToken) {
      updateData.instagramConfig = updates.instagramConfig;
    }

    const updatedUser = await User.findByIdAndUpdate(
      userId, 
      { $set: updateData }, 
      { returnDocument: 'after', upsert: true, strict: false }
    ).lean();

    res.status(200).json({ success: true, user: updatedUser });
  } catch (error) {
    console.error('Save Settings Error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Automated Meta Embedded Signup Callback (Tech Provider Setup)
// @route   POST /api/users/settings/meta-connect
exports.connectMetaAccount = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized Session' });

    const { accessToken, wabaId, phoneNumberId, platform, workspaceId } = req.body;

    if (!accessToken || !phoneNumberId) {
      return res.status(400).json({ success: false, message: 'Missing Meta credentials from Embedded Signup.' });
    }

    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    if (workspaceId && workspaceId !== 'main') {
      const wsIndex = user.workspaces.findIndex(ws => ws._id.toString() === workspaceId);
      if (wsIndex === -1) return res.status(404).json({ success: false, message: 'Workspace not found' });

      if (platform === 'whatsapp') {
        user.workspaces[wsIndex].whatsappConfig = { accessToken, phoneNumberId, wabaId: wabaId || '' };
      } else if (platform === 'instagram') {
        user.workspaces[wsIndex].instagramConfig = { accessToken, instagramAccountId: phoneNumberId, facebookPageId: wabaId || '' };
      }
    } else {
      if (platform === 'whatsapp') {
        user.whatsappConfig = { accessToken, phoneNumberId, wabaId: wabaId || '' };
      } else if (platform === 'instagram') {
        user.instagramConfig = { accessToken, instagramAccountId: phoneNumberId, facebookPageId: wabaId || '' };
      }
    }

    const updatedUser = await user.save();
    res.status(200).json({ success: true, message: 'API connected successfully!', user: updatedUser });
  } catch (error) {
    console.error('Meta Connect Error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Disconnect Instagram from Settings
// @route   POST /api/settings/instagram-disconnect
exports.instagramDisconnect = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized Session' });

    const { workspaceId } = req.body || {};

    if (workspaceId && workspaceId !== 'main') {
      // Clean workspace config with strict $unset to bypass Mongoose validation freezes
      await User.updateOne(
        { _id: userId, "workspaces._id": workspaceId },
        { $unset: { "workspaces.$.instagramConfig": 1 } }
      );
      console.log(`✅ [Workspace IG Disconnect Success] Wiped path for Workspace: ${workspaceId}`);
    } else {
      // Strict root $unset for main business layers to clear types collisions
      await User.updateOne(
        { _id: userId },
        { $unset: { instagramConfig: 1, igConfig: 1 } }
      );
      console.log(`✅ [Main IG Disconnect Success] Wiped root configuration layers.`);
    }

    // 🚀 FIXED: Fetch naya live user schema state taaki frontend bina page refresh kiye clear screen render kare
    const clearedUser = await User.findById(userId).lean();

    return res.status(200).json({ 
      success: true, 
      message: 'Instagram disconnected successfully!', 
      user: clearedUser 
    });
  } catch (error) {
    console.error('Instagram Disconnect Error:', error);
    res.status(500).json({ success: false, message: 'Failed to disconnect Instagram' });
  }
};
// @desc    Disconnect WhatsApp from Settings
// @route   POST /api/settings/whatsapp-disconnect
exports.whatsappDisconnect = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized Session' });

    const { workspaceId } = req.body || {};

    // 🚀 STEP 1: Meta ko batao ki is number ki messaging band kar do (before local cleanup)
    const userDoc = await User.findById(userId).lean();
    let targetConfig = null;

    if (workspaceId && workspaceId !== 'main') {
      const ws = userDoc.workspaces?.find(w => w._id.toString() === workspaceId);
      targetConfig = ws?.whatsappConfig;
    } else {
      targetConfig = userDoc.whatsappConfig;
    }

    if (targetConfig?.accessToken && targetConfig?.phoneNumberId) {
      try {
        await axios.post(
          `https://graph.facebook.com/v19.0/${targetConfig.phoneNumberId}/deregister`,
          {},
          { headers: { Authorization: `Bearer ${targetConfig.accessToken}` } }
        );
        console.log(`✅ [Meta Deregister] Success for Phone ID: ${targetConfig.phoneNumberId}`);
      } catch (deregErr) {
        console.log('⚠️ [Meta Deregister] Warning (continuing with local cleanup):', deregErr.response?.data || deregErr.message);
      }
    }

    // 🚀 STEP 2: Local DB cleanup (jo pehle se tha)
    if (workspaceId && workspaceId !== 'main') {
      await User.updateOne(
        { _id: userId, "workspaces._id": workspaceId },
        { $unset: { "workspaces.$.whatsappConfig": 1 } }
      );
      console.log(`✅ [Workspace WhatsApp Disconnect Success] Wiped path for Workspace: ${workspaceId}`);
    } else {
      await User.updateOne(
        { _id: userId },
        { $unset: { whatsappConfig: 1 } }
      );
      console.log(`✅ [Main WhatsApp Disconnect Success] Wiped root configuration layers.`);
    }

    const clearedUser = await User.findById(userId).lean();
    return res.status(200).json({
      success: true,
      message: 'WhatsApp disconnected successfully!',
      user: clearedUser
    });
  } catch (error) {
    console.error('WhatsApp Disconnect Error:', error);
    res.status(500).json({ success: false, message: 'Failed to disconnect WhatsApp' });
  }
};

// @desc    Get Current User Profile
// @route   GET /api/users/profile
exports.getProfile = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const user = await User.findById(userId).select('-password').lean();
    if (!user) return res.status(404).json({ success: false, message: 'User profile not found.' });

    if (!user.role) user.role = 'owner'; 
    res.status(200).json({ success: true, user });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error fetching profile' });
  }
};

// @desc    Live Google Places Business Search / Autocomplete
// @route   GET /api/settings/google-places/search?query=...
exports.searchGooglePlaces = async (req, res) => {
  try {
    const { query } = req.query;
    if (!query) {
      return res.status(400).json({ success: false, message: 'Search query is required' });
    }
    const googlePlacesService = require('../services/googlePlacesService');
    const results = await googlePlacesService.searchGoogleBusiness(query);
    res.status(200).json({ success: true, count: results.length, data: results, results });
  } catch (error) {
    console.error('Google Places Search Error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Sync Google Rating & Reviews Count for Digital Card (Weekly/Manual)
// @route   POST /api/settings/google-places/sync-rating
exports.syncGoogleRating = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const workspaceId = req.body?.workspaceId || req.query?.workspaceId || 'main';
    const googlePlacesService = require('../services/googlePlacesService');
    const updated = await googlePlacesService.syncUserGoogleRating(userId, workspaceId);
    if (!updated) {
      return res.status(404).json({ success: false, message: 'No Google Business Profile matched for sync.' });
    }
    res.status(200).json({ success: true, message: 'Rating synced successfully', data: updated });
  } catch (error) {
    console.error('Sync Google Rating Error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// Shared helper to resolve active WhatsApp credentials & update DB cleanly for Main vs Sub-Branch
const getTargetWaConfig = (userDoc, workspaceId) => {
  if (!userDoc) return {};
  if (workspaceId && workspaceId !== 'main') {
    const ws = userDoc.workspaces?.find(w => w._id?.toString() === String(workspaceId));
    return ws?.whatsappConfig || {};
  }
  return userDoc.whatsappConfig || {};
};

const updateTargetWaPhoneFields = async (userId, workspaceId, { phoneNumberId, displayPhone }) => {
  const prefix = workspaceId && workspaceId !== 'main' ? 'workspaces.$.whatsappConfig.' : 'whatsappConfig.';
  const filter = workspaceId && workspaceId !== 'main'
    ? { _id: userId, 'workspaces._id': workspaceId }
    : { _id: userId };

  const setObj = { [`${prefix}phoneNumberId`]: String(phoneNumberId) };
  if (displayPhone) {
    setObj[`${prefix}connectedPhone`] = displayPhone;
    setObj[`${prefix}displayPhoneNumber`] = displayPhone;
  }

  await User.updateOne(filter, { $set: setObj }, { strict: false });
  return User.findById(userId).lean();
};

const activatePhoneOnMeta = async ({ phoneNumberId, wabaId, accessToken }) => {
  try {
    await axios.post(
      `https://graph.facebook.com/v19.0/${phoneNumberId}/register`,
      { messaging_product: 'whatsapp', pin: '123456' },
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
  } catch (regErr) {
    console.warn('Meta Phone Register warning:', regErr.response?.data || regErr.message);
  }

  if (wabaId) {
    try {
      await axios.post(
        `https://graph.facebook.com/v19.0/${wabaId}/subscribed_apps`,
        {},
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
    } catch (subErr) {
      console.warn('Meta WABA Subscribe warning:', subErr.response?.data || subErr.message);
    }
  }
};

// @desc    Fetch all WhatsApp phone numbers linked to user's WABA
// @route   GET /api/settings/whatsapp-numbers
exports.getWhatsAppPhoneNumbers = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const workspaceId = req.query?.workspaceId || 'main';
    const userDoc = await User.findById(userId).lean();
    const waConfig = getTargetWaConfig(userDoc, workspaceId);

    if (!waConfig?.wabaId || !waConfig?.accessToken) {
      return res.status(400).json({
        success: false,
        message: 'Pehle Connect WhatsApp se WABA & Access Token link karein.'
      });
    }

    const metaRes = await axios.get(`https://graph.facebook.com/v19.0/${waConfig.wabaId}/phone_numbers`, {
      params: { fields: 'id,display_phone_number,verified_name,quality_rating,code_verification_status,status' },
      headers: { Authorization: `Bearer ${waConfig.accessToken}` }
    });

    res.status(200).json({
      success: true,
      numbers: metaRes.data?.data || [],
      activePhoneNumberId: waConfig.phoneNumberId || '',
      wabaId: waConfig.wabaId
    });
  } catch (error) {
    const msg = error.response?.data?.error?.message || error.message;
    console.error('getWhatsAppPhoneNumbers Error:', msg);
    res.status(500).json({ success: false, message: msg || 'Failed to load Meta WhatsApp numbers.' });
  }
};

// @desc    Switch active WhatsApp Phone Number within the connected WABA
// @route   POST /api/settings/whatsapp-switch-number
exports.switchWhatsAppPhoneNumber = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { phoneNumberId, displayPhone, workspaceId = 'main' } = req.body;
    if (!phoneNumberId) {
      return res.status(400).json({ success: false, message: 'Target phoneNumberId is required.' });
    }

    const conflictUser = await User.findOne({
      _id: { $ne: userId },
      $or: [
        { 'whatsappConfig.phoneNumberId': phoneNumberId },
        { 'workspaces.whatsappConfig.phoneNumberId': phoneNumberId }
      ]
    }).lean();
    if (conflictUser) {
      return res.status(409).json({
        success: false,
        message: 'Yeh Phone Number ID kisi doosre DealClose account par connected hai.'
      });
    }

    const userDoc = await User.findById(userId).lean();
    const waConfig = getTargetWaConfig(userDoc, workspaceId);
    if (!waConfig?.accessToken) {
      return res.status(400).json({ success: false, message: 'WhatsApp Access Token not found.' });
    }

    await activatePhoneOnMeta({
      phoneNumberId,
      wabaId: waConfig.wabaId,
      accessToken: waConfig.accessToken
    });

    const updatedUser = await updateTargetWaPhoneFields(userId, workspaceId, {
      phoneNumberId,
      displayPhone
    });

    res.status(200).json({
      success: true,
      message: `Active WhatsApp number switched to ${displayPhone || phoneNumberId}!`,
      user: updatedUser
    });
  } catch (error) {
    const msg = error.response?.data?.error?.message || error.message;
    console.error('switchWhatsAppPhoneNumber Error:', msg);
    res.status(500).json({ success: false, message: msg || 'Failed to switch WhatsApp number.' });
  }
};

// @desc    Add a new Phone Number to connected WABA & request SMS/VOICE OTP via Meta API
// @route   POST /api/settings/whatsapp-add-number
exports.addWhatsAppPhoneNumber = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const {
      countryCode = '91',
      phoneNumber,
      verifiedName,
      verificationMethod = 'SMS',
      workspaceId = 'main'
    } = req.body;

    const ccDigits = String(countryCode || '91').replace(/\D/g, '') || '91';
    const localDigits = String(phoneNumber || '').replace(/\D/g, '');
    if (!localDigits || localDigits.length < 6 || !verifiedName?.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Country code, valid phone number aur Business Display Name zaroori hain.'
      });
    }

    const userDoc = await User.findById(userId).lean();
    const waConfig = getTargetWaConfig(userDoc, workspaceId);
    if (!waConfig?.wabaId || !waConfig?.accessToken) {
      return res.status(400).json({
        success: false,
        message: 'Pehle Connect WhatsApp se WABA & Access Token link karein.'
      });
    }

    const createRes = await axios.post(
      `https://graph.facebook.com/v19.0/${waConfig.wabaId}/phone_numbers`,
      {
        cc: ccDigits,
        phone_number: localDigits,
        verified_name: verifiedName.trim()
      },
      { headers: { Authorization: `Bearer ${waConfig.accessToken}` } }
    );

    const newPhoneId = createRes.data?.id;
    if (!newPhoneId) {
      return res.status(502).json({ success: false, message: 'Meta did not return a Phone Number ID.' });
    }

    const method = verificationMethod === 'VOICE' ? 'VOICE' : 'SMS';
    await axios.post(
      `https://graph.facebook.com/v19.0/${newPhoneId}/request_code`,
      { code_method: method, language: 'en_US' },
      { headers: { Authorization: `Bearer ${waConfig.accessToken}` } }
    );

    res.status(200).json({
      success: true,
      phoneNumberId: newPhoneId,
      displayPhone: `+${ccDigits} ${localDigits}`,
      message: `${method} OTP sent to +${ccDigits} ${localDigits}!`
    });
  } catch (error) {
    const msg = error.response?.data?.error?.error_user_msg || error.response?.data?.error?.message || error.message;
    console.error('addWhatsAppPhoneNumber Error:', msg);
    res.status(500).json({ success: false, message: msg || 'Failed to add/request OTP for WhatsApp number.' });
  }
};

// @desc    Verify OTP code for added WhatsApp number, register it & activate in DealClose
// @route   POST /api/settings/whatsapp-verify-number
exports.verifyWhatsAppPhoneNumber = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { phoneNumberId, code, displayPhone, workspaceId = 'main' } = req.body;
    const cleanCode = String(code || '').trim();

    if (!phoneNumberId || !cleanCode) {
      return res.status(400).json({ success: false, message: 'phoneNumberId and OTP code are required.' });
    }

    const userDoc = await User.findById(userId).lean();
    const waConfig = getTargetWaConfig(userDoc, workspaceId);
    if (!waConfig?.accessToken) {
      return res.status(400).json({ success: false, message: 'WhatsApp Access Token not found.' });
    }

    await axios.post(
      `https://graph.facebook.com/v19.0/${phoneNumberId}/verify_code`,
      { code: cleanCode },
      { headers: { Authorization: `Bearer ${waConfig.accessToken}` } }
    );

    await activatePhoneOnMeta({
      phoneNumberId,
      wabaId: waConfig.wabaId,
      accessToken: waConfig.accessToken
    });

    const updatedUser = await updateTargetWaPhoneFields(userId, workspaceId, {
      phoneNumberId,
      displayPhone
    });

    res.status(200).json({
      success: true,
      message: `Verified & activated ${displayPhone || phoneNumberId}!`,
      user: updatedUser
    });
  } catch (error) {
    const msg = error.response?.data?.error?.error_user_msg || error.response?.data?.error?.message || error.message;
    console.error('verifyWhatsAppPhoneNumber Error:', msg);
    res.status(500).json({ success: false, message: msg || 'OTP verification failed on Meta.' });
  }
};