import { creditMandateApi } from '../../msme-credit-mandate/services/creditMandateApi';

export const loyaltyOffersApi = {
  // Stamps
  punchStamp: (data) => creditMandateApi.punchStamp(data),
  getStampCustomers: () => creditMandateApi.getStampCustomers(),
  getRegisteredCustomers: (params) => creditMandateApi.getRegisteredCustomers(params),
  markPassSent: (data) => creditMandateApi.markPassSent(data),
  
  // Coupons
  getCoupons: (status) => creditMandateApi.getCoupons(status),
  createUniqueCoupon: (data) => creditMandateApi.createUniqueCoupon(data),
  lookupCoupon: (query) => creditMandateApi.lookupCoupon(query),
  redeemCoupon: (code) => creditMandateApi.redeemCoupon(code),
  validateCoupon: (data) => creditMandateApi.validateCoupon(data),

  // Public Pass & Walk-in
  getPublicCustomerPass: (phone, merchantId) => creditMandateApi.getPublicCustomerPass(phone, merchantId),
  publicRegisterWalkin: (data) => creditMandateApi.publicRegisterWalkin(data),

  // Referrals (Double-Sided)
  getReferrals: () => creditMandateApi.getReferrals(),
  updateReferralConfig: (data) => creditMandateApi.updateReferralConfig(data),
};

export default loyaltyOffersApi;

