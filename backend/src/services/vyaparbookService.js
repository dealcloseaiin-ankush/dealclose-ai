/**
 * 🤖 VyaparBook ERP (Red Accounting) Integration Service
 * ====================================================================
 * Connects DealCloseAI with VyaparBook ERP for automated AI voice
 * calling campaigns (Debtor Recovery, Quotation Follow-ups, Offers, etc.)
 */

class VyaparbookService {
  getBaseUrl() {
    return process.env.VYAPARBOOK_BASE_URL || 'https://monorapo-accountingapp-1.onrender.com/api/ai';
  }

  getApiKey() {
    return process.env.VYAPARBOOK_API_KEY || 'vyaparbook-ai-secret-key-2026';
  }

  getCompanyId() {
    return process.env.VYAPARBOOK_COMPANY_ID || '6a8314470d93e58ad0920950';
  }

  getConfig() {
    return {
      baseUrl: this.getBaseUrl(),
      apiKey: this.getApiKey(),
      companyId: this.getCompanyId()
    };
  }

  /**
   * Internal fetch with 45s timeout + 1 retry for Render cold-start wakeup
   */
  async fetchJsonWithTimeout(url, options = {}, timeoutMs = 45000) {
    let lastErr;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const response = await fetch(url, {
          ...options,
          signal: AbortSignal.timeout(timeoutMs)
        });
        if (!response.ok) {
          const errText = await response.text();
          throw new Error(`VyaparBook API error (${response.status}): ${errText}`);
        }
        return await response.json();
      } catch (err) {
        lastErr = err;
        if (attempt === 1) {
          console.warn(`[VyaparBook] Attempt 1 failed (${err.message}). Retrying after cold-start wakeup...`);
        }
      }
    }
    throw lastErr;
  }

  /**
   * 1. Fetch live contact queue for a campaign
   * @param {Object} params - { type, companyId, apiKey, limit, page, minBalance }
   */
  async fetchContacts({
    type = 'debtors',
    companyId = this.getCompanyId(),
    apiKey = this.getApiKey(),
    limit = 500,
    page = 1,
    minBalance = 1
  } = {}) {
    const baseUrl = this.getBaseUrl();
    const url = new URL(`${baseUrl}/contacts`);
    url.searchParams.append('type', type);
    url.searchParams.append('apiKey', apiKey);
    if (companyId) url.searchParams.append('companyId', companyId);
    if (limit) url.searchParams.append('limit', String(limit));
    if (page) url.searchParams.append('page', String(page));
    if (minBalance !== undefined) url.searchParams.append('minBalance', String(minBalance));

    console.log(`📡 [VyaparBook] Fetching contacts (${type}) from: ${url.toString()}`);
    return await this.fetchJsonWithTimeout(url.toString(), {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'x-api-key': apiKey,
        'User-Agent': 'DealCloseAI-VyaparBook-Client/1.0'
      }
    }, 45000);
  }

  /**
   * Fetch Full ERP Snapshot in parallel: Debtors (Udhar) + Suppliers (Vendors) + Quotations/CRM Leads
   */
  async fetchFullBundle({
    companyId = this.getCompanyId(),
    apiKey = this.getApiKey(),
    minBalance = 1
  } = {}) {
    const [debtorsRes, suppliersRes, leadsRes] = await Promise.all([
      this.fetchContacts({ type: 'debtors', companyId, apiKey, limit: 500, minBalance }).catch((e) => ({ contacts: [], error: e.message })),
      this.fetchContacts({ type: 'suppliers', companyId, apiKey, limit: 500, minBalance: 0 }).catch((e) => ({ contacts: [], error: e.message })),
      this.fetchContacts({ type: 'leads', companyId, apiKey, limit: 500, minBalance: 0 }).catch((e) => ({ contacts: [], error: e.message }))
    ]);

    return {
      debtors: Array.isArray(debtorsRes?.contacts) ? debtorsRes.contacts : [],
      suppliers: Array.isArray(suppliersRes?.contacts) ? suppliersRes.contacts : [],
      quotationsAndLeads: Array.isArray(leadsRes?.contacts) ? leadsRes.contacts : [],
      errors: [debtorsRes?.error, suppliersRes?.error, leadsRes?.error].filter(Boolean)
    };
  }

  /**
   * 2. Pre-Call Live Eligibility Check (1s before dialing)
   * Verifies if customer paid in last minute or has active future promise date.
   * @param {string} phone 
   * @param {string} apiKey 
   */
  async checkCallEligibility(phone, apiKey = this.getApiKey()) {
    const cleanPhone = String(phone || '').replace(/\D/g, '').slice(-10);
    const baseUrl = this.getBaseUrl();
    const url = new URL(`${baseUrl}/customer/call-eligibility`);
    url.searchParams.append('phone', cleanPhone);
    url.searchParams.append('apiKey', apiKey);

    console.log(`🛡️ [VyaparBook] Checking call eligibility for: ${cleanPhone}`);
    try {
      const response = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          'Accept': 'application/json',
          'x-api-key': apiKey,
          'User-Agent': 'DealCloseAI-VyaparBook-Client/1.0'
        }
      });

      if (!response.ok) {
        console.warn(`[VyaparBook] Eligibility check returned HTTP ${response.status}`);
        return { success: true, eligibleToCall: true, reason: 'FALLBACK_HTTP_ERROR' };
      }

      const data = await response.json();
      console.log(`🛡️ [VyaparBook Eligibility]: Phone: ${cleanPhone} | Eligible: ${data.eligibleToCall} | Reason: ${data.reason || 'OK'}`);
      return data;
    } catch (err) {
      console.warn(`[VyaparBook] Eligibility check non-fatal error:`, err.message);
      // Fallback: If network check fails, don't block the caller unless strictly necessary
      return { success: true, eligibleToCall: true, reason: 'NETWORK_FALLBACK' };
    }
  }

  /**
   * 3. Post-Call Webhook (Logging outcome back into VyaparBook ERP)
   * @param {Object} logData 
   */
  async logCallResult({
    partyId,
    quotationId = null,
    phone,
    callOutcome = 'promised',
    followUpDays = 0,
    nextFollowUpDate = null,
    promisedAmount = 0,
    notes = '',
    apiKey = this.getApiKey()
  }) {
    const cleanPhone = String(phone || '').replace(/\D/g, '').slice(-10);
    const baseUrl = this.getBaseUrl();
    const url = new URL(`${baseUrl}/calling/call-log`);
    url.searchParams.append('apiKey', apiKey);

    const payload = {
      partyId: partyId || null,
      quotationId: quotationId || null,
      phone: cleanPhone,
      callOutcome,
      followUpDays: Number(followUpDays) || 0,
      nextFollowUpDate: nextFollowUpDate || null,
      promisedAmount: Number(promisedAmount) || 0,
      notes: notes || 'DealCloseAI Voice Call Completed'
    };

    console.log(`🔄 [VyaparBook Call Log] Dispatching outcome for ${cleanPhone}:`, payload);
    try {
      const response = await fetch(url.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'x-api-key': apiKey,
          'User-Agent': 'DealCloseAI-VyaparBook-Client/1.0'
        },
        body: JSON.stringify(payload)
      });

      const resData = await response.json();
      console.log(`✅ [VyaparBook Call Log Response]:`, resData);
      return resData;
    } catch (err) {
      console.error(`❌ [VyaparBook Call Log Failed]:`, err.message);
      return { success: false, error: err.message };
    }
  }
}

module.exports = new VyaparbookService();
