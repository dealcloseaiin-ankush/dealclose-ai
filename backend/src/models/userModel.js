const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const Schema = mongoose.Schema;

// ✅ NEW: Comprehensive schema for Instagram Business connections.
// This will store all the new data from the updated login flow.
const instagramConfigSchema = new Schema({
  // Core IDs
  instagramUserId: { type: String }, // The user who authorized the app
  instagramBusinessAccountId: { type:String },
  facebookPageId: { type: String },
  businessId: { type: String }, // Meta Business Manager ID
  
  // Authentication & Permissions
  accessToken: { type: String },
  tokenType: { type: String, default: 'bearer' },
  tokenExpiresAt: { type: Date }, // ✅ FIX: Renamed 'expiresAt' to 'tokenExpiresAt' to match the object being saved in authController.js. This was the critical bug preventing the token expiry from being saved.
  needsReconnect: { type: Boolean, default: false },
  grantedPermissions: [{ type: String }],

  // Metadata
  username: { type: String },
  pageName: { type: String },
  profilePictureUrl: { type: String },
  lastVerifiedAt: { type: Date },
  // ✅ FIX: Added 'instagram_basic_display' to the enum list.
  // This was a critical `ValidationError` when saving a user document with an
  // Instagram account connected via the "Instagram Login" flow, which
  // silently broke other database save operations for that user.
  // 🚀 FIX: Added 'instagram_basic_display' to the enum list. This was causing a
  // critical `ValidationError` when saving a user document with an Instagram
  // account connected via the "Instagram Login" flow.
  loginType: { 
    type: String, enum: ['facebook_business', 'instagram_business_login', 'instagram_basic_display'], default: 'facebook_business' 
  }, // 🚀 NEW: To differentiate OAuth flows
}, { _id: false });

const gbpConfigSchema = new Schema({
  accessToken: { type: String, default: '' },
  refreshToken: { type: String, default: '' },
  expiryDate: { type: Number },
  connectedEmail: { type: String, default: '' },
  accountName: { type: String, default: '' },
  accountDisplayName: { type: String, default: '' },
  locationName: { type: String, default: '' },
  locationTitle: { type: String, default: '' },
  lastSyncedAt: { type: Date },
  autoSyncEnabled: { type: Boolean, default: true },
  autoReplyEnabled: { type: Boolean, default: false },
  autoPostEnabled: { type: Boolean, default: false },
  lastAutoAuditAt: { type: Date },
  lastAutoPostAt: { type: Date }
}, { _id: false });

const userSchema = new Schema({
  email: {
    type: String,
    required: false,
    unique: true,
    sparse: true,
    trim: true,
    lowercase: true,
  },
  phoneNumber: {
    type: String,
    unique: true,
    sparse: true,
    trim: true,
  },
  pincode: {
    type: String,
    default: '',
  },
  city: {
    type: String,
    default: '',
  },
  area: {
    type: String,
    default: '',
  },
  category: {
    type: String,
    default: '',
  },
  password: {
    type: String,
    required: false,
  },
  supabaseId: {
    type: String,
    unique: true,
    sparse: true,
  },
  fullName: {
    type: String,
    required: true,
  },
  brandKit: {
    logoUrl: { type: String },
    businessName: { type: String },
    phone: { type: String },
    email: { type: String },
    website: { type: String },
    primaryColor: { type: String, default: '#000000' },
    secondaryColor: { type: String, default: '#FFFFFF' },
    font: { type: String, default: 'Arial' },
    instagram: { type: String },
    facebook: { type: String },
    whatsapp: { type: String },
    address: { type: String },
    products: [{ type: String }],
    category: { type: String },
    defaultCta: { type: String, default: 'Learn More' },
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  role: { 
    type: String, 
    enum: ['owner', 'staff', 'superadmin', 'tester'], 
    default: 'owner' 
  },
  parentOwnerId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    default: null // Staff ke case me yahan owner ki ID hogi
  },
  isPremium: { type: Boolean, default: false },
  activePlan: { type: String, default: 'free' },
  planExpiresAt: { type: Date, default: null },
  walletBalance: { type: Number, default: 0 },
  totalAiCost: { type: Number, default: 0 },
  aiCredits: { type: Number, default: 100 }, // Starting with 100 Free AI Replies
  freeAiTokens: { type: Number, default: 50000 }, // 50,000 Free AI Tokens upon registration
  totalAiTokensUsed: { type: Number, default: 0 }, // Total AI tokens consumed lifetime
  referralCode: { type: String, unique: true, sparse: true }, // E.g., 'SCALIO-AB12'
  walletTransactions: [{
    id: { type: String },
    type: { type: String, enum: ['credit', 'debit'], default: 'credit' },
    amount: { type: Number, required: true },
    creditsAdded: { type: Number, default: 0 },
    description: { type: String, default: '' },
    paymentId: { type: String, default: '' },
    orderId: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now }
  }],
  referredBy: { type: String }, // Code of the user who referred them
  discountAvailable: { type: Boolean, default: false }, // 20% off on next billing
  apiKey: { type: String, unique: true, sparse: true },
  websiteUrl: { type: String },
  phone: { type: String }, // General phone / primary number
  ownerPhone: { type: String }, // Shop owner's personal WhatsApp number
  managerPhone: { type: String }, // Branch / Store Manager number
  officePhone: { type: String }, // Official customer calling & helpline number attended by staff
  ivrForwardingPhone: { type: String }, // Number to forward customer calls when human assistance is needed
  isOwnerPhoneVerified: { type: Boolean, default: false },
  connectedPlatforms: [{ 
    platformName: { type: String }, // e.g. newpropertyhub, vyaparindia
    profileUrl: { type: String },
    isActive: { type: Boolean, default: true }
  }],
  staff: [{
    name: { type: String },
    phone: { type: String },
    email: { type: String }, // Staff login email
    password: { type: String }, // Hashed password for staff login
    role: { type: String, enum: ['sales', 'support', 'manager'] }, // Multi-staff routing
  }],
  // New Fields for Local Market Lead Distribution
  businessModel: { type: String, enum: ['online', 'offline', 'both'], default: 'online' },
  servedPinCodes: [{ type: String }], // Array of local pin codes they deliver to
  productCategories: [{ type: String }], // e.g. ["Electronics", "Mobiles"]
  vyaparWebsiteUrl: { type: String }, // Link to their vyaparindia.online page
  accountingSyncUrl: { type: String, default: '' }, // Single link to sync all accounting/shop contacts
  optInForSharedLeads: { type: Boolean, default: true }, // Willing to buy cancelled leads from others
  businessProfile: {
    catalog: [{
      itemName: { type: String },
      brand: { type: String },
      price: { type: Number },
      description: { type: String },
      imageUrl: { type: String }
    }],
    faqs: { type: Map, of: String }, // Auto-generated by AI
  },
  workspaces: [{ 
    name: { type: String }, 
    description: { type: String }, // E.g., "Real Estate", "Electronics" for Cross-Selling
    email: { type: String }, // Branch Email ID
    phone: { type: String },
    ownerPhone: { type: String },
    managerPhone: { type: String },
    officePhone: { type: String },
    ivrForwardingPhone: { type: String },
    logoUrl: { type: String },
    logo: { type: String },
    googleBusinessLink: { type: String },
    instagramLink: { type: String },
    youtubeLink: { type: String },
    facebookLink: { type: String },
    upiId: { type: String },
    address: { type: String },
    mapsUrl: { type: String },
    googlePlaceId: { type: String },
    openingHours: { type: String },
    ownerName: { type: String },
    designation: { type: String },
    excludeFromWhatsappMenu: { type: Boolean, default: false },
    whatsappBusinessAppAutoReply: { type: Boolean, default: false },
    externalApiUrl: { type: String },
    externalApiToken: { type: String },
    externalApiSearchUrl: { type: String },
    externalApiPostUrl: { type: String },
    externalApiVisitUrl: { type: String },
    externalApiBlogUrl: { type: String },
    customWebhooks: { type: String },
    // --- Separate Connections for each Workspace ---
    whatsappConfig: {
      accessToken: { type: String },
      phoneNumberId: { type: String },
      wabaId: { type: String },
      displayPhoneNumber: { type: String },
      ownerBusinessId: { type: String }
    },
    instagramConfig: instagramConfigSchema, // ✅ USE: Using the new comprehensive schema
    gbpConfig: gbpConfigSchema,
  metaAdsConfig: {
    pixelId: { type: String, default: '' },
    accessToken: { type: String, default: '' },
    adAccountId: { type: String, default: '' },
    adAccountName: { type: String, default: '' },
    currency: { type: String, default: 'INR' },
    pageId: { type: String, default: '' },
    pageName: { type: String, default: '' },
    tokenExpiresAt: { type: Date },
    grantedPermissions: [{ type: String }],
    lastSyncedAt: { type: Date }
  },
    // --- Separate AI Brain for each Workspace ---
    aiName: { type: String, default: '' }, // Custom AI Agent Name for this workspace (falls back to main aiName)
    businessDescription: { type: String, default: '' }, // AI Training Data
    aiRules: { type: String, default: '' }, // Custom rules for AI
    aiAgentEnabled: { type: Boolean, default: false },
    commentAiReplyEnabled: { type: Boolean, default: false },
    instagramDmAiEnabled: { type: Boolean, default: true },
    whatsappAiReplyEnabled: { type: Boolean, default: true },
    commentAiPostSettings: [{
      postId: { type: String },
      commentAiReplyEnabled: { type: Boolean, default: true }
    }],
    postAutomations: [{
      postId: { type: String },
      thumbnailUrl: { type: String },
      triggerWord: { type: String },
      replyMessage: { type: String },
      publicReply: { type: String },
      fileUrl: { type: String },
      deliveryMode: { type: String, enum: ['direct', 'button', 'instant_shortcut', 'hybrid'], default: 'direct' },
      commentAiReplyEnabled: { type: Boolean, default: false },
      stats: {
        sentCount: { type: Number, default: 0 },
        clickedCount: { type: Number, default: 0 }
      }
    }],
    // --- Social links for each specific workspace ---
    instagram: { type: String },
    facebook: { type: String },
    website: { type: String },
    digitalCardConfig: {
      type: Schema.Types.Mixed,
      default: () => ({ customLinks: [], totalViews: 0, totalClicks: 0 })
    },
    customLinks: [{
      id: { type: String },
      title: { type: String },
      url: { type: String },
      icon: { type: String, default: 'globe' },
      category: { type: String, default: 'General' },
      clicks: { type: Number, default: 0 },
      isActive: { type: Boolean, default: true },
      createdAt: { type: Date, default: Date.now }
    }]
  }],
  savedMedia: [{
    mediaId: { type: String },
    caption: { type: String },
    timestamp: { type: Date, default: Date.now }
  }],
  whatsappConfig: {
    accessToken: { type: String },
    phoneNumberId: { type: String },
    webhookVerifyToken: { type: String },
    wabaId: { type: String }, // Required by Meta for Template Approvals
    displayPhoneNumber: { type: String },
    ownerBusinessId: { type: String }
  },
  instagramConfig: instagramConfigSchema, // ✅ USE: Using the new comprehensive schema
  gbpConfig: gbpConfigSchema,
  metaAdsConfig: {
    pixelId: { type: String, default: '' },
    accessToken: { type: String, default: '' },
    adAccountId: { type: String, default: '' },
    adAccountName: { type: String, default: '' },
    currency: { type: String, default: 'INR' },
    pageId: { type: String, default: '' },
    pageName: { type: String, default: '' },
    tokenExpiresAt: { type: Date },
    grantedPermissions: [{ type: String }],
    lastSyncedAt: { type: Date }
  },
  // Server-side, 10-minute state for the account picker. It is never sent in profile responses.
  pendingInstagramConnection: {
    workspaceId: { type: String },
    accessToken: { type: String },
    tokenExpiresAt: { type: Date },
    expiresAt: { type: Date },
    accounts: [{
      accountId: { type: String },
      pageId: { type: String },
      pageName: { type: String },
      pageUrl: { type: String },
      pageToken: { type: String },
      // ✅ NEW: Add username and profile picture to the pending connection
      // This ensures the account picker UI can show the user which account they are selecting.
      username: { type: String },
      profilePictureUrl: { type: String },
    }],
  },
  // --- New AI-related fields ---
  businessName: { type: String, default: '' },
  aiName: { type: String, default: 'DealClose AI' }, // 🚀 Custom AI Agent Name (Default fallback: DealClose AI)
  businessDescription: { type: String, default: '' }, // AI Training Data
  aiRules: { type: String, default: '' }, // Custom rules for AI
  fallbackAction: { type: String, enum: ['notify_owner', 'wait_for_human'], default: 'notify_owner' }, // AI fallback
  aiAgentEnabled: { type: Boolean, default: true }, // Master switch for AI
  commentAiReplyEnabled: { type: Boolean, default: false },
  instagramDmAiEnabled: { type: Boolean, default: true },
  whatsappAiReplyEnabled: { type: Boolean, default: true },
  commentAiPostSettings: [{
    postId: { type: String },
    commentAiReplyEnabled: { type: Boolean, default: true }
  }],
  autoReplies: [{
    triggerWord: { type: String },
    replyMessage: { type: String }
  }],
  postAutomations: [{
    postId: { type: String }, // Instagram media ID
    thumbnailUrl: { type: String }, // To display in UI
    triggerWord: { type: String },
    replyMessage: { type: String },
    publicReply: { type: String },
    fileUrl: { type: String }, // Cloudinary PDF/Image link
    deliveryMode: { type: String, enum: ['direct', 'button', 'instant_shortcut', 'hybrid'], default: 'direct' },
    stats: {
      sentCount: { type: Number, default: 0 },
      clickedCount: { type: Number, default: 0 }
    }
  }],
  trainingData: [{
    question: { type: String, required: true },
    status: { type: String, enum: ['unanswered', 'answered'], default: 'unanswered' },
    customerPhone: { type: String },
    createdAt: { type: Date, default: Date.now }
  }],
  messageStats: {
    sent: { type: Number, default: 0 },
    delivered: { type: Number, default: 0 },
    read: { type: Number, default: 0 }
  },
  // --- Cloud Storage & Backup Integrations ---
  googleSheetsConfig: {
    // 🚀 DEPRECATED: This will be merged into the new `googleConfig` object.
    // This is kept temporarily for backward compatibility during migration.
    accessToken: { type: String },
    refreshToken: { type: String },
    spreadsheetId: { type: String },
    connectedEmail: { type: String },
    // 🚀 NEW: Centralized Google Config for Sheets, Drive, etc.
    backupFolderId: { type: String }, // ID of the 'DealClose AI Backups' folder in user's Drive
    lastBackupAt: { type: Date }
  },
  // --- Smart Bio Link & Digital Card Hub Config ---
  digitalCardConfig: {
    type: Schema.Types.Mixed,
    default: () => ({
      businessName: '',
      tagline: '',
      themeColor: 'emerald',
      avatarUrl: '',
      coverUrl: '',
      instagram: '',
      youtube: '',
      facebook: '',
      googleBusiness: '',
      upiId: '',
      website: '',
      whatsapp: '',
      customLinks: [],
      totalViews: 0,
      totalClicks: 0
    })
  },
  lastActiveAt: { type: Date, default: null },
  growthRadarMeta: {
    lastWeeklyDigestAt: { type: Date, default: null },
    lastAtRiskNudgeAt: { type: Date, default: null },
    digestCount: { type: Number, default: 0 }
  },
  loyaltyReferralConfig: {
    enabled: { type: Boolean, default: true },
    discountType: { type: String, enum: ['FLAT_AMOUNT', 'PERCENTAGE'], default: 'FLAT_AMOUNT' },
    discountValue: { type: Number, default: 100 },
    rewardTrigger: { type: String, enum: ['ON_FIRST_REDEEM', 'INSTANT_ON_JOIN'], default: 'ON_FIRST_REDEEM' },
    headline: { type: String, default: 'Dost ko Layein — Dono Ko Same Reward Milega!' }
  },
});

userSchema.pre('save', async function () {
  // 🚀 PERMANENT FIX: This is the most critical guard.
  // It ensures that the password hashing logic ONLY runs if the password field
  // was actually modified in this 'save' operation. This prevents accidental
  // re-hashing of an already-hashed password when other fields (like 'role') are updated.
  if (!this.isModified('password') || !this.password) {
    return;
  }

  // Also skip if the caller already supplied a valid bcrypt hash ($2a/$2b/$2y)
  // to prevent double-hashing via User.create() or doc.save().
  if (/^\$2[aby]\$\d{2}\$/.test(this.password) && this.password.length >= 59) {
    return;
  }

  // Hash the new password before saving. Any error is rejected from this async
  // middleware and Mongoose propagates it to the save operation.
  this.password = await bcrypt.hash(this.password, 10);
});

const User = mongoose.models.User || mongoose.model('User', userSchema);

module.exports = User;
