const User = require('../models/userModel');
const jwt = require('jsonwebtoken');
const whatsappService = require('../services/whatsappService');

// In-memory store for OTPs (keyed by normalized E.164 digits without '+')
const otpStore = new Map();

const normalizeWaOtpPhone = (rawPhone) => {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.length === 10 ? `91${digits}` : digits;
};

// @desc    Send OTP to WhatsApp number
// @route   POST /api/auth/whatsapp/send-otp
exports.sendWhatsAppOtp = async (req, res) => {
  const normalizedPhone = normalizeWaOtpPhone(req.body.phoneNumber);
  if (!normalizedPhone || normalizedPhone.length < 10) {
    return res.status(400).json({ success: false, message: 'Valid phone number is required.' });
  }

  // Generate 4 digit OTP
  const otp = Math.floor(1000 + Math.random() * 9000).toString();
  otpStore.set(normalizedPhone, { otp, expiresAt: Date.now() + 5 * 60 * 1000 });

  try {
    if (process.env.SYSTEM_META_TOKEN && process.env.SYSTEM_PHONE_ID) {
      // Send OTP via System's Default Meta Account (Template 'auth_otp' with COPY_CODE button)
      await whatsappService.sendTemplateMessage(
        process.env.SYSTEM_META_TOKEN,
        process.env.SYSTEM_PHONE_ID,
        normalizedPhone,
        'auth_otp',
        'en_US',
        [
          { type: 'body', parameters: [{ type: 'text', text: otp }] },
          { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: otp }] }
        ]
      );
      return res.status(200).json({
        success: true,
        message: 'OTP sent to WhatsApp'
      });
    }

    console.log(`[WhatsApp OTP] System Meta Token not set. Dev OTP for ${normalizedPhone}: ${otp}`);
    return res.status(200).json({
      success: true,
      message: 'OTP generated (dev mode)',
      ...(process.env.NODE_ENV !== 'production' ? { devOtp: otp } : {})
    });
  } catch (error) {
    console.error('WhatsApp OTP Error:', error.response?.data || error.message);
    if (process.env.NODE_ENV === 'production' && process.env.SYSTEM_META_TOKEN) {
      return res.status(502).json({
        success: false,
        message: error.response?.data?.error?.message || 'Meta WhatsApp OTP dispatch failed. Check auth_otp template approval & Meta payment.'
      });
    }
    return res.status(200).json({
      success: true,
      message: 'OTP generated (dev fallback)',
      devOtp: otp
    });
  }
};

// @desc    Verify OTP (returns otpToken for verify_only onboarding, or logs in / creates user)
// @route   POST /api/auth/whatsapp/verify-otp
exports.verifyWhatsAppOtp = async (req, res) => {
  try {
    const normalizedPhone = normalizeWaOtpPhone(req.body.phoneNumber);
    const cleanOtp = String(req.body.otp || '').trim();
    const { mode } = req.body;

    if (!normalizedPhone || !cleanOtp) {
      return res.status(400).json({ success: false, message: 'Phone number and OTP are required.' });
    }

    const record = otpStore.get(normalizedPhone);
    if (!record || record.expiresAt < Date.now() || record.otp !== cleanOtp) {
      return res.status(400).json({ success: false, message: 'Invalid or expired OTP' });
    }

    otpStore.delete(normalizedPhone);
    const last10 = normalizedPhone.slice(-10);

    // Proof token consumed by quickOnboard without creating duplicate user rows
    const otpToken = jwt.sign(
      { phone: last10, purpose: 'whatsapp_otp' },
      process.env.JWT_SECRET,
      { expiresIn: '15m' }
    );

    if (mode === 'verify_only') {
      return res.status(200).json({
        success: true,
        verified: true,
        otpToken
      });
    }

    // Direct WhatsApp OTP Login: find existing customer by any phone field or create cleanly
    let user = await User.findOne({
      $or: [
        { phoneNumber: normalizedPhone },
        { phoneNumber: last10 },
        { ownerPhone: last10 },
        { ownerPhone: normalizedPhone },
        { phone: last10 },
        { phone: normalizedPhone }
      ]
    });

    if (!user) {
      user = await User.create({
        fullName: `Merchant ${last10.slice(-4)}`,
        email: `wa_${last10}_${Date.now()}@mobile.dealcloseai.in`,
        password: `dc_otp_${last10}_${Date.now()}`,
        phoneNumber: normalizedPhone,
        ownerPhone: last10,
        phone: last10,
        role: 'owner',
        isOwnerPhoneVerified: true
      });
    } else if (!user.isOwnerPhoneVerified) {
      await User.updateOne({ _id: user._id }, { $set: { isOwnerPhoneVerified: true } });
      user.isOwnerPhoneVerified = true;
    }

    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '30d' });
    return res.status(200).json({ success: true, token, user, otpToken });
  } catch (error) {
    console.error('Verify WhatsApp OTP Error:', error);
    return res.status(500).json({ success: false, message: error.message || 'OTP verification failed.' });
  }
};