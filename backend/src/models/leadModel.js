const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const leadSchema = new Schema({
  userId: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  name: {
    type: String,
    required: true,
  },
  phoneNumber: {
    type: String,
    required: true,
  },
  email: {
    type: String,
    trim: true,
    lowercase: true,
  },
  status: {
    type: String,
    //  UPGRADE: Expanded the enum to include all possible CRM stages from the Kanban board
    // and system processes. This prevents validation errors when a lead's status is
    // updated to a stage like 'hot', 'warm', 'cold', or the soft-delete status 'deleted'.
    enum: [
      'new', 'contacted', 'interested', 'negotiating', 'not_interested',
      'converted', 'lost', 'ignored',
      // Kanban Stages
      'hot', 'warm', 'cold', 'existing', 'vip',
      // System & Filter Stages
      'deleted', 'visitor', 'unqualified'
    ],
    default: 'new',
  },
  source: {
    type: String,
    default: 'manual',
  },
  notes: {
    type: String,
    default: '',
  },
  dealValue: {
    type: Number,
    default: 0,
  },
  createdBy: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  isAiPaused: {
    type: Boolean,
    default: false
  },
  aiPausedUntil: {
    type: Date,
    default: null
  },
  activeFlowState: {
    type: Object,
    default: null
  },
  lastSelectedWorkspaceId: {
    type: String,
    default: 'main'
  },
  city: {
    type: String,
    trim: true,
    default: ''
  },
  // --- Message Turn-Taking and Anti-Loop Deduplication ---
  lastRepliedMsgId: { type: String, default: null },
  consecutiveBotReplies: { type: Number, default: 0 },
  lastBotReplyAt: { type: Date, default: null },
  lastCustomerMessageAt: { type: Date, default: null },
  customFields: {
    type: Map,
    of: String,
  },
  // --- Accounting & Payment Dues Tracking (Tally / Busy / Vyapar / Marg) ---
  invoiceNumber: { type: String, default: '' },
  invoiceDate: { type: String, default: '' },
  commitmentDays: { type: Number, default: 7 }, // Agreed payment commitment window (default 7 days)
  dueDate: { type: String, default: '' }, // Calculated or explicit due date
  dueAmount: { type: Number, default: 0 },
  overdueDays: { type: Number, default: 0 },
  paymentStatus: { type: String, enum: ['pending', 'paid', 'partial'], default: 'pending' },
  isCallEnabled: { type: Boolean, default: true },
  isDnc: { type: Boolean, default: false },
  dncDate: { type: Date, default: null },
  accountingSoftware: { type: String, default: '' },
  vyaparbookPartyId: { type: String, default: null },
  vyaparbookSourceType: { type: String, default: '' },
  quotationNumber: { type: String, default: '' },
  demandDetails: { type: String, default: '' },
  aiContextSummary: { type: String, default: '' },
  contactType: { 
    type: String, 
    enum: ['customer', 'udhar', 'supplier', 'quotation', 'plumber', 'painter', 'bore_mistri', 'electrician', 'contractor', 'carpenter', 'mason', 'general'], 
    default: 'customer' 
  },
  tags: [{ type: String }],
  metaAdId: { type: String, default: '' },
  metaCampaignId: { type: String, default: '' },
  metaCampaignName: { type: String, default: '' },
  metaAdSetId: { type: String, default: '' },
  metaLeadgenId: { type: String, default: '' },
  metaFormId: { type: String, default: '' },

  // --- Call AI & Telephony 5-Bucket Tracking ---
  callingBucket: {
    type: String,
    enum: ['fresh_pool', 'today_queue', 'scheduled_followup', 'busy_retry', 'lost_archive'],
    default: 'fresh_pool'
  },
  followUpDate: { type: Date, default: null },
  followUpNotes: { type: String, default: '' },
  callAttempts: { type: Number, default: 0 },
  lastCallOutcome: {
    type: String,
    enum: ['connected', 'no_answer', 'busy', 'callback_scheduled', 'not_interested', 'wrong_number', null],
    default: null
  },
  lastCallerType: { type: String, enum: ['ai', 'staff', null], default: null },
  lastCallerName: { type: String, default: '' },
  lastCallSummary: { type: String },
  lastCallActionTaken: { type: String },
  lastCallDate: { type: Date },
  callConfidenceStatus: { type: String, enum: ['High', 'Medium', 'Low'] },

  // 🚀 UPGRADE: Soft-delete tombstone tracking (prevents zombie leads)
  // Jab user CRM se lead delete karega, to hum use permanent delete nahi karenge,
  // balki 'deleted' status set kar denge. Isse agar woh customer dobara message
  // karta hai, to system use pehchan lega aur naya "zombie lead" nahi banega.
  isArchived: { type: Boolean, default: false }, // Legacy, use status:'deleted'
  archivedAt: { type: Date },
  deletedAt: { type: Date, default: null },
  deletedBy: { type: String, default: null },
  deletionBatchId: { type: String, default: null, index: true },
  restoredAt: { type: Date, default: null },
  restoredFrom: { type: String, default: null },
  restoreCount: { type: Number, default: 0 },
  // 🚀 NEW: Separate timeline for better auditing and performance.
  timeline: [{
    eventType: { type: String },
    description: { type: String },
    timestamp: { type: Date, default: Date.now }
  }],
});

// --- Indexes for Performance ---
leadSchema.index({ userId: 1, phoneNumber: 1 });

const Lead = mongoose.models.Lead || mongoose.model('Lead', leadSchema);

module.exports = Lead;