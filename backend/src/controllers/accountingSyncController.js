const Lead = require('../models/leadModel');
const User = require('../models/userModel');

/**
 * 🚀 ACCOUNTING SINGLE-LINK SYNC CONTROLLER
 * ====================================================================
 * Connects any accounting app (Vyapar, Khatabook, myBillBook, Tally, Google Sheets)
 * via ONE SINGLE LINK to DealClose AI.
 * 
 * Automatically categorizes contacts into:
 * 1. Plumber (Technicians / Mistri)
 * 2. Electrician (Technicians / Karigar)
 * 3. Udhar (Customers with overdue balance / payment pending)
 * 4. Regular Customers & Contractors
 */

function detectContactType(rawType, name, notes, dueAmount) {
  const combined = `${rawType || ''} ${name || ''} ${notes || ''}`.toLowerCase();
  
  if (combined.includes('plumb') || combined.includes('nal') || combined.includes('fitter')) {
    return 'plumber';
  }
  if (combined.includes('electr') || combined.includes('bijli') || combined.includes('wireman')) {
    return 'electrician';
  }
  if (combined.includes('thek') || combined.includes('builder') || combined.includes('contract')) {
    return 'contractor';
  }
  if (dueAmount > 0 || combined.includes('udh') || combined.includes('due') || combined.includes('pending') || combined.includes('baki')) {
    return 'udhar';
  }
  return 'customer';
}

function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/).filter(line => line.trim().length > 0);
  if (lines.length < 2) return [];

  const headers = lines[0].split(',').map(h => h.trim().replace(/^["']|["']$/g, '').toLowerCase());
  const records = [];

  for (let i = 1; i < lines.length; i++) {
    const values = lines[i].split(',').map(v => v.trim().replace(/^["']|["']$/g, ''));
    const row = {};
    headers.forEach((h, idx) => {
      row[h] = values[idx] || '';
    });
    records.push(row);
  }
  return records;
}

// 1. Fetch & Sync from a Single URL (Google Sheets CSV/JSON or Custom Link)
exports.syncFromUrl = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { url, workspaceId = 'main' } = req.body;

    if (!url) {
      return res.status(400).json({ success: false, message: 'Accounting link/URL is required' });
    }

    console.log(`🔗 [Accounting Sync] Fetching single-link from: ${url}`);
    const response = await fetch(url, { headers: { 'User-Agent': 'DealClose-AI-Sync/2.0' } });

    if (!response.ok) {
      return res.status(response.status).json({
        success: false,
        message: `Failed to fetch data from link (HTTP ${response.status})`
      });
    }

    const contentType = response.headers.get('content-type') || '';
    const textData = await response.text();

    let records = [];
    if (contentType.includes('application/json') || textData.trim().startsWith('{') || textData.trim().startsWith('[')) {
      try {
        const parsed = JSON.parse(textData);
        records = Array.isArray(parsed) ? parsed : (parsed.data || parsed.contacts || parsed.bills || [parsed]);
      } catch (jsonErr) {
        records = parseCsv(textData);
      }
    } else {
      records = parseCsv(textData);
    }

    if (!Array.isArray(records) || records.length === 0) {
      return res.status(400).json({ success: false, message: 'No valid contact records found at this link' });
    }

    // Save the link in User profile for one-click future syncs
    await User.findByIdAndUpdate(userId, { accountingSyncUrl: url }).catch(() => {});

    let stats = { total: records.length, plumbers: 0, electricians: 0, udhar: 0, customers: 0, created: 0, updated: 0 };

    for (const item of records) {
      const rawPhone = String(item.phone || item.phoneNumber || item.mobile || item.contact || item['mobile no'] || '').trim();
      const cleanPhone = rawPhone.replace(/\D/g, '').slice(-10);
      if (cleanPhone.length < 10) continue;

      const name = String(item.name || item.partyName || item.customerName || item.party || 'Contact').trim();
      const dueAmount = parseFloat(item.dueAmount || item.balance || item.amount || item.pending || item.baki || 0) || 0;
      const invoiceNumber = String(item.invoiceNumber || item.billNo || item.invoice || '').trim();
      const overdueDays = parseInt(item.overdueDays || item.days || 0, 10) || 0;
      const notes = String(item.notes || item.remark || item.description || '').trim();
      const rawType = String(item.type || item.role || item.category || item.group || '').trim();

      const contactType = detectContactType(rawType, name, notes, dueAmount);
      stats[contactType === 'plumber' ? 'plumbers' : contactType === 'electrician' ? 'electricians' : contactType === 'udhar' ? 'udhar' : 'customers']++;

      const query = { userId, phoneNumber: { $regex: new RegExp(cleanPhone + '$') } };
      const updateData = {
        name,
        contactType,
        dueAmount,
        invoiceNumber,
        overdueDays,
        notes: notes || `${contactType.toUpperCase()} - Synced from Accounting Link`,
        accountingSoftware: 'Single-Link Sync',
        lastSelectedWorkspaceId: workspaceId,
        paymentStatus: dueAmount > 0 ? 'pending' : 'paid',
        // Automatically put Udhar customers into today's queue for call reminders
        callingBucket: (dueAmount > 0) ? 'today_queue' : 'fresh_pool'
      };

      const result = await Lead.findOneAndUpdate(query, { $set: updateData, $setOnInsert: { createdBy: userId } }, { upsert: true, new: true });
      if (result) stats.created++;
    }

    console.log(`✅ [Accounting Sync Complete] Total: ${stats.total} | Plumbers: ${stats.plumbers} | Electricians: ${stats.electricians} | Udhar: ${stats.udhar}`);

    return res.status(200).json({
      success: true,
      message: `Successfully synced ${stats.total} contacts from your single link!`,
      stats
    });
  } catch (err) {
    console.error('❌ [Accounting Sync Error]:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
};

// 2. Universal Webhook Push Receiver (Accounting App posts directly to this URL)
exports.handleAccountingWebhook = async (req, res) => {
  try {
    const rawData = req.body;
    const records = Array.isArray(rawData) ? rawData : (rawData.data || rawData.contacts || [rawData]);

    // Lookup user by apiKey or master user
    const apiKey = req.query?.apiKey || req.body?.apiKey;
    let user = null;
    if (apiKey) {
      user = await User.findOne({ apiKey });
    }
    if (!user) {
      user = await User.findOne({ role: 'owner' });
    }

    if (!user) {
      return res.status(401).json({ success: false, message: 'Valid account not found' });
    }

    let processedCount = 0;
    for (const item of records) {
      const rawPhone = String(item.phone || item.phoneNumber || item.mobile || '').trim();
      const cleanPhone = rawPhone.replace(/\D/g, '').slice(-10);
      if (cleanPhone.length < 10) continue;

      const name = String(item.name || item.partyName || 'Customer').trim();
      const dueAmount = parseFloat(item.dueAmount || item.balance || 0) || 0;
      const contactType = detectContactType(item.type, name, item.notes, dueAmount);

      await Lead.findOneAndUpdate(
        { userId: user._id, phoneNumber: { $regex: new RegExp(cleanPhone + '$') } },
        {
          $set: {
            name,
            contactType,
            dueAmount,
            paymentStatus: dueAmount > 0 ? 'pending' : 'paid',
            callingBucket: (dueAmount > 0) ? 'today_queue' : 'fresh_pool'
          },
          $setOnInsert: { createdBy: user._id }
        },
        { upsert: true }
      );
      processedCount++;
    }

    res.status(200).json({ success: true, message: `Processed ${processedCount} contacts successfully` });
  } catch (err) {
    console.error('Accounting Webhook Error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
};
