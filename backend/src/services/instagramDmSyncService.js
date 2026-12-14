const axios = require('axios');
const User = require('../models/userModel');
const Lead = require('../models/leadModel');
const Message = require('../models/messageModel');
const { getMessageExpiry } = require('../utils/retentionPolicy');

const syncCooldownMap = new Map();

const isInstagramNativeLogin = (loginType) =>
  loginType === 'instagram_basic_display' || loginType === 'instagram_business_login';

const formatIgDisplayName = ({ name = '', username = '', senderId = '' }) => {
  const cleanName = String(name || '').trim();
  const cleanUser = String(username || '').replace(/^@+/, '').trim();
  if (cleanName && cleanUser) {
    return cleanName.toLowerCase() === cleanUser.toLowerCase()
      ? `@${cleanUser}`
      : `${cleanName} (@${cleanUser})`;
  }
  if (cleanUser) return `@${cleanUser}`;
  if (cleanName) return cleanName;
  return `IG User ${String(senderId || '').slice(-4)}`;
};

const isGenericIgName = (name = '') => {
  const n = String(name || '').trim();
  return !n || /^User\s*#\d+/i.test(n) || /^IG\s*User/i.test(n) || /^IG_\d+$/i.test(n) || /^@?\d{6,}$/.test(n) || n === 'Unknown';
};

exports.isInstagramNativeLogin = isInstagramNativeLogin;
exports.formatIgDisplayName = formatIgDisplayName;
exports.isGenericIgName = isGenericIgName;

exports.fetchInstagramSenderProfile = async (token, senderId, loginType = 'facebook_business') => {
  if (!token || !senderId) return null;
  const native = isInstagramNativeLogin(loginType);
  const url = native
    ? `https://graph.instagram.com/v21.0/${senderId}`
    : `https://graph.facebook.com/v19.0/${senderId}`;

  const fieldAttempts = native
    ? ['id,name,username,profile_pic', 'id,username']
    : ['name,username,profile_pic', 'name,profile_pic'];

  for (const fields of fieldAttempts) {
    try {
      const res = await axios.get(url, {
        params: { fields, access_token: token },
        timeout: 4500
      });
      const data = res.data || {};
      if (data.username || data.name) {
        const username = String(data.username || '').replace(/^@+/, '').trim();
        const name = String(data.name || '').trim();
        const profilePic = data.profile_pic || data.profile_picture_url || null;
        return {
          name: name || username,
          username,
          profilePic,
          displayName: formatIgDisplayName({ name, username, senderId })
        };
      }
    } catch (_) {
      // Try next field set
    }
  }
  return null;
};

exports.upsertInstagramLeadProfile = async ({
  userId,
  senderId,
  workspaceId = 'main',
  profile = null,
  isIncoming = false
}) => {
  if (!userId || !senderId) return null;
  const customerPhone = `IG_${senderId}`;
  const cleanUser = String(profile?.username || '').replace(/^@+/, '').trim();
  const displayName = profile?.displayName || formatIgDisplayName({
    name: profile?.name,
    username: cleanUser,
    senderId
  });

  let lead = await Lead.findOne({
    userId,
    $or: [{ phoneNumber: customerPhone }, { 'customFields.igSenderId': String(senderId) }]
  });

  if (!lead) {
    try {
      lead = await Lead.create({
        userId,
        workspaceId: workspaceId || 'main',
        lastSelectedWorkspaceId: workspaceId || 'main',
        phoneNumber: customerPhone,
        name: displayName,
        source: 'Instagram DM',
        status: 'visitor',
        customFields: {
          igSenderId: String(senderId),
          ...(cleanUser ? { igUsername: cleanUser } : {}),
          ...(profile?.profilePic ? { igProfilePic: profile.profilePic } : {})
        },
        createdBy: userId
      });
      return lead;
    } catch (err) {
      lead = await Lead.findOne({
        userId,
        $or: [{ phoneNumber: customerPhone }, { 'customFields.igSenderId': String(senderId) }]
      });
    }
  }

  if (lead) {
    const updateSet = {};
    if (cleanUser && lead.customFields?.igUsername !== cleanUser) {
      updateSet['customFields.igUsername'] = cleanUser;
    }
    if (profile?.profilePic && lead.customFields?.igProfilePic !== profile.profilePic) {
      updateSet['customFields.igProfilePic'] = profile.profilePic;
    }
    if (lead.customFields?.igSenderId !== String(senderId)) {
      updateSet['customFields.igSenderId'] = String(senderId);
    }
    if (profile && isGenericIgName(lead.name) && !isGenericIgName(displayName)) {
      updateSet.name = displayName;
    }
    if (workspaceId && (!lead.workspaceId || lead.workspaceId === 'main') && workspaceId !== 'main') {
      updateSet.workspaceId = workspaceId;
    }
    if (isIncoming) {
      updateSet.consecutiveBotReplies = 0;
    }
    if (Object.keys(updateSet).length > 0) {
      await Lead.updateOne({ _id: lead._id }, { $set: updateSet }, { strict: false });
      Object.assign(lead, updateSet);
    }
  }

  return lead;
};

const resolveWorkspaceIgConfig = (user, workspaceId = 'main') => {
  const cleanWs = String(workspaceId || 'main').trim();
  const isMain = !cleanWs || cleanWs === 'main' || cleanWs === 'ws_main' || cleanWs === 'default';
  if (isMain) {
    const cfg = user?.instagramConfig?.accessToken ? user.instagramConfig : user?.igConfig;
    return {
      workspaceId: 'main',
      igConfig: cfg?.accessToken ? cfg : null,
      wsObj: null
    };
  }
  const wsObj = (user?.workspaces || []).find(
    (w) => String(w?._id) === cleanWs || String(w?.id) === cleanWs
  );
  const cfg = wsObj?.instagramConfig?.accessToken ? wsObj.instagramConfig : wsObj?.igConfig;
  return {
    workspaceId: wsObj?._id ? String(wsObj._id) : cleanWs,
    igConfig: cfg?.accessToken ? cfg : null,
    wsObj
  };
};

exports.resolveWorkspaceIgConfig = resolveWorkspaceIgConfig;

/**
 * Pulls live Instagram DM conversations from Meta Conversations API for a workspace
 * so missed webhooks or @usernames are immediately visible inside Chats.
 * Returns any newly inserted recent incoming text DM messages (within 10 mins)
 * that have no outgoing reply yet.
 */
exports.syncWorkspaceInstagramDms = async (user, workspaceId = 'main', { force = false } = {}) => {
  if (!user?._id) return { syncedMessages: 0, missedIncomingCandidates: [] };

  const { workspaceId: resolvedWsId, igConfig } = resolveWorkspaceIgConfig(user, workspaceId);
  if (!igConfig?.accessToken) {
    return { syncedMessages: 0, missedIncomingCandidates: [] };
  }

  const cacheKey = `${user._id}:${resolvedWsId}`;
  const lastSync = syncCooldownMap.get(cacheKey) || 0;
  if (!force && Date.now() - lastSync < 18000) {
    return { syncedMessages: 0, missedIncomingCandidates: [], throttled: true };
  }
  syncCooldownMap.set(cacheKey, Date.now());

  const loginType = igConfig.loginType || 'facebook_business';
  const native = isInstagramNativeLogin(loginType);
  const pageId = igConfig.facebookPageId || igConfig.pageId;
  const ownIgId = String(igConfig.instagramBusinessAccountId || igConfig.accountId || igConfig.instagramUserId || '');
  const ownUsername = String(igConfig.username || '').replace(/^@+/, '').toLowerCase();

  if (!native && !pageId) {
    return { syncedMessages: 0, missedIncomingCandidates: [] };
  }

  const endpoint = native
    ? 'https://graph.instagram.com/v21.0/me/conversations'
    : `https://graph.facebook.com/v19.0/${pageId}/conversations`;

  let conversations = [];
  try {
    const res = await axios.get(endpoint, {
      params: {
        ...(native ? {} : { platform: 'instagram' }),
        fields: 'id,participants,updated_time,messages.limit(6){id,message,from,to,created_time,attachments}',
        limit: 5,
        access_token: igConfig.accessToken
      },
      timeout: 15000
    });
    conversations = res.data?.data || [];
  } catch (err) {
    console.warn(`[IG Sync] Failed conversations fetch (${resolvedWsId}):`, err.response?.data?.error?.message || err.message);
    return { syncedMessages: 0, missedIncomingCandidates: [] };
  }

  let syncedMessages = 0;
  const missedIncomingCandidates = [];
  const tenMinutesAgo = Date.now() - 10 * 60 * 1000;

  for (const conv of conversations) {
    const participants = conv.participants?.data || [];
    const customerParticipant = participants.find((p) => {
      const pid = String(p?.id || '');
      const pun = String(p?.username || '').replace(/^@+/, '').toLowerCase();
      if (ownIgId && pid === ownIgId) return false;
      if (pageId && pid === String(pageId)) return false;
      if (ownUsername && pun && pun === ownUsername) return false;
      return true;
    });

    if (!customerParticipant?.id) continue;
    const customerId = String(customerParticipant.id);
    const customerPhone = `IG_${customerId}`;

    // Resolve and persist @username + full name + profile_pic if missing
    let richProfile = {
      name: customerParticipant.name || customerParticipant.username || '',
      username: customerParticipant.username || '',
      profilePic: null,
      displayName: formatIgDisplayName({
        name: customerParticipant.name,
        username: customerParticipant.username,
        senderId: customerId
      })
    };

    const existingLead = await Lead.findOne({
      userId: user._id,
      $or: [{ phoneNumber: customerPhone }, { 'customFields.igSenderId': customerId }]
    }).lean();

    if (!existingLead || isGenericIgName(existingLead.name) || !existingLead.customFields?.igUsername) {
      const fetched = await exports.fetchInstagramSenderProfile(igConfig.accessToken, customerId, loginType).catch(() => null);
      if (fetched) {
        richProfile = {
          name: fetched.name || richProfile.name,
          username: fetched.username || richProfile.username,
          profilePic: fetched.profilePic || richProfile.profilePic,
          displayName: fetched.displayName || richProfile.displayName
        };
      }
      await exports.upsertInstagramLeadProfile({
        userId: user._id,
        senderId: customerId,
        workspaceId: resolvedWsId,
        profile: richProfile,
        isIncoming: false
      });
    }

    const rawMsgs = [...(conv.messages?.data || [])].reverse(); // oldest -> newest
    const existingMsgIds = new Set(
      (
        await Message.find({
          userId: user._id,
          wamid: { $in: rawMsgs.map((m) => m.id).filter(Boolean) }
        })
          .select('wamid')
          .lean()
      ).map((m) => m.wamid)
    );

    let newestSyncedIncoming = null;
    let hadOutgoingAfterNewest = false;

    const minTime = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const recentDbMsgs = await Message.find({
      userId: user._id,
      customerPhone,
      channel: 'instagram_dm',
      timestamp: { $gte: minTime }
    }).select('_id direction messageText wamid timestamp').lean();

    for (const m of rawMsgs) {
      if (!m?.id) continue;
      const fromId = String(m.from?.id || '');
      const fromUn = String(m.from?.username || '').replace(/^@+/, '').toLowerCase();
      const isFromUs =
        (ownIgId && fromId === ownIgId) ||
        (pageId && fromId === String(pageId)) ||
        (ownUsername && fromUn && fromUn === ownUsername);

      const textBody = String(m.message || '').trim() ||
        (m.attachments?.data?.length ? '[Media attachment]' : '');
      if (!textBody) continue;

      const msgTime = m.created_time ? new Date(m.created_time) : new Date();
      const msgDir = isFromUs ? 'outgoing' : 'incoming';

      if (!existingMsgIds.has(m.id)) {
        // Prevent duplicate bubbles (e.g. "You (IG App)" + "Bot / Flow") when an existing message was saved without wamid
        const normalizedSyncText = textBody.replace(/\s+/g, ' ').trim();
        const matchingRecent = recentDbMsgs.find((dbm) => {
          if (dbm.direction !== msgDir) return false;
          const dbText = String(dbm.messageText || '').replace(/\s+/g, ' ').trim();
          if (dbText !== normalizedSyncText) return false;
          const timeDiff = Math.abs(new Date(dbm.timestamp || 0).getTime() - msgTime.getTime());
          return timeDiff <= 5 * 60 * 1000;
        });

        if (matchingRecent) {
          if (!matchingRecent.wamid) {
            await Message.updateOne({ _id: matchingRecent._id }, { $set: { wamid: m.id } }).catch(() => {});
            matchingRecent.wamid = m.id;
          }
          existingMsgIds.add(m.id);
          if (isFromUs && newestSyncedIncoming) hadOutgoingAfterNewest = true;
          continue;
        }

        await Message.create({
          userId: user._id,
          workspaceId: resolvedWsId,
          customerPhone,
          channel: 'instagram_dm',
          messageText: textBody,
          direction: msgDir,
          status: isFromUs ? 'sent' : 'received',
          sentBy: isFromUs ? 'owner_app' : 'customer',
          wamid: m.id,
          timestamp: msgTime,
          expiresAt: getMessageExpiry(user, 'instagram_dm', msgDir)
        });
        existingMsgIds.add(m.id);
        syncedMessages++;

        if (!isFromUs && m.message && msgTime.getTime() >= tenMinutesAgo) {
          newestSyncedIncoming = {
            igAccountId: ownIgId || pageId,
            senderId: customerId,
            mid: m.id,
            text: m.message.trim(),
            workspaceId: resolvedWsId,
            profile: richProfile
          };
          hadOutgoingAfterNewest = false;
        }
      } else if (isFromUs && newestSyncedIncoming) {
        hadOutgoingAfterNewest = true;
      }
    }

    if (newestSyncedIncoming && !hadOutgoingAfterNewest) {
      missedIncomingCandidates.push(newestSyncedIncoming);
    }
  }

  return { syncedMessages, missedIncomingCandidates };
};
