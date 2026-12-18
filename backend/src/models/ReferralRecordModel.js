const mongoose = require('mongoose');

const referralRecordSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  referrerPhone: {
    type: String,
    required: true,
    trim: true,
    index: true
  },
  referrerName: {
    type: String,
    default: 'Existing Customer',
    trim: true
  },
  referrerCode: {
    type: String,
    default: '',
    trim: true
  },
  refereePhone: {
    type: String,
    required: true,
    trim: true,
    index: true
  },
  refereeName: {
    type: String,
    default: 'New Friend',
    trim: true
  },
  welcomeCouponCode: {
    type: String,
    default: ''
  },
  referrerRewardCouponCode: {
    type: String,
    default: ''
  },
  rewardType: {
    type: String,
    enum: ['FLAT_AMOUNT', 'PERCENTAGE'],
    default: 'FLAT_AMOUNT'
  },
  rewardValue: {
    type: Number,
    default: 100
  },
  status: {
    type: String,
    enum: ['JOINED', 'BOTH_REWARDED'],
    default: 'JOINED',
    index: true
  },
  referrerNotifiedOnJoin: {
    type: Boolean,
    default: false
  },
  referrerNotifiedOnReward: {
    type: Boolean,
    default: false
  },
  joinedAt: {
    type: Date,
    default: Date.now
  },
  rewardedAt: {
    type: Date,
    default: null
  }
}, { timestamps: true });

referralRecordSchema.index({ userId: 1, refereePhone: 1 }, { unique: true });

module.exports = mongoose.model('ReferralRecord', referralRecordSchema);
