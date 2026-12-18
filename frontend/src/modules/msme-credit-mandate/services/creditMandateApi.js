import api from '../../../services/api';

export const creditMandateApi = {
  // Parties
  getParties: async (search = '', status = 'ALL') => {
    const res = await api.get('/credit-mandate/parties', { params: { search, status } });
    return res.data;
  },

  createParty: async (data) => {
    const res = await api.post('/credit-mandate/parties', data);
    return res.data;
  },

  // Sanction & OTP
  sanctionLimit: async (data) => {
    const res = await api.post('/credit-mandate/sanction', data);
    return res.data;
  },

  verifySanctionOtp: async (data) => {
    const res = await api.post('/credit-mandate/verify-sanction', data);
    return res.data;
  },

  resendSanctionOtp: async (partyId) => {
    const res = await api.post('/credit-mandate/resend-sanction-otp', { partyId });
    return res.data;
  },

  // 5-Point Statement
  calculateStatement: async (partyId, billAmount) => {
    const res = await api.post('/credit-mandate/calculate-statement', { partyId, billAmount });
    return res.data;
  },

  // Bills & Gatekeeper
  getBills: async (params = {}) => {
    const res = await api.get('/credit-mandate/bills', { params });
    return res.data;
  },

  createBill: async (data) => {
    const res = await api.post('/credit-mandate/bills', data);
    return res.data;
  },

  verifyBillOtp: async (data) => {
    const res = await api.post('/credit-mandate/verify-bill-otp', data);
    return res.data;
  },

  resendBillOtp: async (billId) => {
    const res = await api.post('/credit-mandate/resend-bill-otp', { billId });
    return res.data;
  },

  bypassBill: async (billId, reason = '') => {
    const res = await api.post('/credit-mandate/bypass-bill', { billId, reason });
    return res.data;
  },

  // Payments & Ledger
  recordPayment: async (data) => {
    const res = await api.post('/credit-mandate/payments', data);
    return res.data;
  },

  getPartyLedger: async (partyId) => {
    const res = await api.get(`/credit-mandate/party/${partyId}/ledger`);
    return res.data;
  },

  // UPI Mandate
  generateUpiMandate: async (data) => {
    const res = await api.post('/credit-mandate/generate-upi-mandate', data);
    return res.data;
  },

  // 🎟️ Coupons & Offers
  getCoupons: async (status = 'ALL') => {
    const res = await api.get('/credit-mandate/coupons', { params: { status } });
    return res.data;
  },

  createCoupon: async (data) => {
    const res = await api.post('/credit-mandate/coupons', data);
    return res.data;
  },

  createUniqueCoupon: async (data) => {
    const res = await api.post('/credit-mandate/coupons/create-unique', data);
    return res.data;
  },

  lookupCoupon: async (query) => {
    const res = await api.get('/credit-mandate/coupons/lookup', { params: { query } });
    return res.data;
  },

  redeemCoupon: async (code) => {
    const res = await api.post('/credit-mandate/coupons/redeem', { code });
    return res.data;
  },

  validateCoupon: async (data) => {
    const res = await api.post('/credit-mandate/coupons/validate', data);
    return res.data;
  },

  // ⭐ Loyalty Stamps
  punchStamp: async (data) => {
    const res = await api.post('/credit-mandate/stamps/punch', data);
    return res.data;
  },

  getStampCustomers: async () => {
    const res = await api.get('/credit-mandate/stamps/customers');
    return res.data;
  },

  getRegisteredCustomers: async (params = {}) => {
    const res = await api.get('/credit-mandate/stamps/registrations', { params });
    return res.data;
  },

  markPassSent: async (data) => {
    const res = await api.post('/credit-mandate/stamps/mark-pass-sent', data);
    return res.data;
  },

  // 🌐 Public Customer Pass & Walk-in Registration
  getPublicCustomerPass: async (phone, merchantId = '') => {
    const res = await api.get(`/credit-mandate/public/pass/${phone}`, { params: { merchantId } });
    return res.data;
  },

  publicRegisterWalkin: async (data) => {
    const res = await api.post('/credit-mandate/public/register-walkin', data);
    return res.data;
  },

  // 🎁 Double-Sided Referral Engine
  getReferrals: async () => {
    const res = await api.get('/credit-mandate/referrals');
    return res.data;
  },

  updateReferralConfig: async (data) => {
    const res = await api.put('/credit-mandate/referrals/config', data);
    return res.data;
  }
};

