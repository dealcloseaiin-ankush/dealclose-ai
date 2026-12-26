export const BUSINESS_TYPE_TILES = [
  {
    id: 'hardware',
    label: 'Building Materials & Hardware',
    icon: '🧱',
    hint: 'Cement, Sariya, Paint, Pipes',
    suggestedProducts: ['Cement Bag', 'TMT Sariya', 'Asian Paints', 'Plumbing Pipes', 'Bathroom Tiles', 'Door Hardware']
  },
  {
    id: 'real_estate',
    label: 'Real Estate & Property',
    icon: '🏢',
    hint: 'Flats, Plots, Rent, Commercial',
    suggestedProducts: ['Residential Plot', '2 BHK Flat', '3 BHK Villa', 'Commercial Shop', 'Rental Office']
  },
  {
    id: 'kirana',
    label: 'Kirana & General Store',
    icon: '🛒',
    hint: 'Grocery, Ration, Daily Needs',
    suggestedProducts: ['Monthly Ration Pack', 'Basmati Rice 25kg', 'Cooking Oil Tin', 'Dry Fruits Box', 'Cold Drinks & Snacks']
  },
  {
    id: 'electronics',
    label: 'Mobiles & Electronics',
    icon: '📱',
    hint: 'Phones, TV, AC, Repair',
    suggestedProducts: ['5G Smartphone', 'Smart LED TV', 'Inverter & Battery', 'Neckband & Earbuds', 'Mobile Repair Service']
  },
  {
    id: 'fashion',
    label: 'Clothing, Saree & Boutique',
    icon: '👗',
    hint: 'Sarees, Kurtis, Menswear',
    suggestedProducts: ['Designer Saree', 'Festive Kurti Set', 'Bridal Lehenga', 'Mens Kurta Pajama', 'Casual Denim Jeans']
  },
  {
    id: 'salon',
    label: 'Salon, Parlour & Spa',
    icon: '💇',
    hint: 'Makeup, Hair, Grooming',
    suggestedProducts: ['Bridal Makeup Package', 'Keratin Hair Spa', 'Facial & Cleanup', 'Haircut & Beard Styling', 'Manicure & Pedicure']
  },
  {
    id: 'food',
    label: 'Restaurant, Cafe & Bakery',
    icon: '🍽️',
    hint: 'Thali, Cakes, Fast Food',
    suggestedProducts: ['Special Deluxe Thali', 'Custom Birthday Cake', 'Pizza & Burger Combo', 'Paneer Tikka Platter', 'Party Catering Pack']
  },
  {
    id: 'clinic',
    label: 'Clinic, Pharmacy & Lab',
    icon: '🏥',
    hint: 'Doctor, Medicines, Pathology',
    suggestedProducts: ['Full Body Health Checkup', 'Doctor Consultation', 'Dental Care Package', 'Home Blood Test', 'Medicines Home Delivery']
  },
  {
    id: 'auto',
    label: 'Auto Parts, Garage & Bike',
    icon: '🚗',
    hint: 'Servicing, Spare Parts, Wash',
    suggestedProducts: ['Full Bike Servicing', 'Engine Oil Change', 'Car Foam Wash', 'Tyre & Battery Replacement', 'AC Gas Refill']
  },
  {
    id: 'furniture',
    label: 'Furniture & Home Decor',
    icon: '🛋️',
    hint: 'Sofa, Bed, Modular Kitchen',
    suggestedProducts: ['Wooden Sofa Set', 'Double Bed with Storage', 'Modular Kitchen', 'Office Chair & Desk', 'Curtains & Mattress']
  },
  {
    id: 'coaching',
    label: 'Coaching, Tuition & Institute',
    icon: '🎓',
    hint: 'Classes, Computer, Exams',
    suggestedProducts: ['Spoken English Batch', 'Computer & Tally Course', 'Board Exam Foundation', 'Competitive Exam Prep', 'Free Demo Class']
  },
  {
    id: 'services',
    label: 'Local Services (AC/Plumber/CCTV)',
    icon: '🛠️',
    hint: 'Technician, Repair, Fitting',
    suggestedProducts: ['AC Service & Repair', 'House Electrical Work', 'Plumbing Fitting', 'CCTV Camera Setup', 'RO Water Purifier Service']
  },
  {
    id: 'creator',
    label: 'Creator / Influencer',
    icon: '🌟',
    hint: 'Reels, Brand Deals, Collabs',
    suggestedProducts: ['Instagram Reel Collaboration', 'Story Shoutout', 'Product Unboxing Video', 'Event Promotion']
  },
  {
    id: 'jewellery',
    label: 'Jewellery, Gold & Gift House',
    icon: '💍',
    hint: 'Gold, Silver, Bridal Sets, Gifts',
    suggestedProducts: ['22K Gold Jewellery Set', 'Bridal Necklace Collection', 'Silver Gift Coins', 'Custom Diamond Ring']
  },
  {
    id: 'electrical',
    label: 'Electricals, Solar & Hardware Tools',
    icon: '⚡',
    hint: 'Wires, Lights, Solar Panels, Fans',
    suggestedProducts: ['LED Ceiling Lights Pack', 'Solar Rooftop System', 'Ceiling Fan & Cooler', 'Switchgear & House Wiring']
  }
];

export function parseCategoryList(categoryInput) {
  if (Array.isArray(categoryInput)) {
    return categoryInput.map((c) => String(c || '').trim()).filter(Boolean);
  }
  const str = String(categoryInput || '').trim();
  if (!str) return [];
  // Split on comma or pipe unless a tile label itself contains a comma? Wait: none of our tile labels except 'Clothing, Saree & Boutique' and 'Salon, Parlour & Spa' and 'Restaurant, Cafe & Bakery' and 'Clinic, Pharmacy & Lab' and 'Auto Parts, Garage & Bike' and 'Coaching, Tuition & Institute' and 'Jewellery, Gold & Gift House' and 'Electricals, Solar & Hardware Tools' HAVE commas!
  // SMART PARSER: Match full tile labels first so labels with internal commas never get split into fragments!
  const matchedLabels = [];
  let remaining = str;
  BUSINESS_TYPE_TILES.forEach((tile) => {
    const idx = remaining.toLowerCase().indexOf(tile.label.toLowerCase());
    if (idx !== -1) {
      matchedLabels.push(tile.label);
      remaining = `${remaining.slice(0, idx)} ${remaining.slice(idx + tile.label.length)}`;
    }
  });
  const extras = remaining
    .split(/[,|•\n]+/)
    .map((s) => s.trim())
    .filter((s) => s && s.toLowerCase() !== 'other');
  return [...new Set([...matchedLabels, ...extras])];
}

export function findMatchingBusinessTile(categoryStr = '') {
  const clean = String(categoryStr || '').trim().toLowerCase();
  if (!clean) return null;
  return (
    BUSINESS_TYPE_TILES.find(
      (t) =>
        t.label.toLowerCase() === clean ||
        t.id === clean ||
        clean.includes(t.id) ||
        t.label.toLowerCase().split(/[&/,]/).some((part) => part.trim() && clean.includes(part.trim()))
    ) || null
  );
}

export function findMatchingBusinessTiles(categoryInput) {
  const items = parseCategoryList(categoryInput);
  const found = [];
  const seen = new Set();
  items.forEach((item) => {
    const tile = findMatchingBusinessTile(item);
    if (tile && !seen.has(tile.id)) {
      seen.add(tile.id);
      found.push(tile);
    }
  });
  return found;
}

export function getSuggestedProductsForCategories(categoryInput) {
  const tiles = findMatchingBusinessTiles(categoryInput);
  if (tiles.length === 0) {
    return ['Flagship Product', 'Combo Offer Pack', 'Best Seller Item', 'Home Delivery Service', 'VIP Package'];
  }
  const combined = [];
  const seen = new Set();
  tiles.forEach((tile) => {
    (tile.suggestedProducts || []).forEach((prod) => {
      const key = prod.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        combined.push(prod);
      }
    });
  });
  return combined;
}

const BUSINESS_CONTACT_TAG_PRESETS = {
  hardware: {
    keywords: 'painter, pentar, plumber, plmbr, bore, mistri, mishtri, thekedar, electrician, bijli',
    tags: [
      { id: 'plumber', label: '🔧 Plumber', activeCls: 'bg-cyan-600 text-white border-cyan-400' },
      { id: 'painter', label: '🎨 Painter', activeCls: 'bg-pink-600 text-white border-pink-400' },
      { id: 'bore_mistri', label: '🛠️ Bore/Mistri', activeCls: 'bg-amber-600 text-white border-amber-400' },
      { id: 'electrician', label: '⚡ Bijli', activeCls: 'bg-yellow-500 text-black border-yellow-300' },
      { id: 'thekedar', label: '🏗️ Thekedar', activeCls: 'bg-purple-600 text-white border-purple-400' },
      { id: 'customer', label: '👤 Customer', activeCls: 'bg-emerald-600 text-white border-emerald-400' }
    ]
  },
  real_estate: {
    keywords: 'broker, agent, dealer, builder, plot, flat, buyer, investor, tenant',
    tags: [
      { id: 'buyer', label: '🏠 Buyer', activeCls: 'bg-emerald-600 text-white border-emerald-400' },
      { id: 'broker', label: '🤝 Broker', activeCls: 'bg-indigo-600 text-white border-indigo-400' },
      { id: 'builder', label: '🏗️ Builder', activeCls: 'bg-amber-600 text-white border-amber-400' },
      { id: 'investor', label: '💰 Investor', activeCls: 'bg-purple-600 text-white border-purple-400' },
      { id: 'tenant', label: '🔑 Tenant', activeCls: 'bg-cyan-600 text-white border-cyan-400' },
      { id: 'customer', label: '👤 Client', activeCls: 'bg-teal-600 text-white border-teal-400' }
    ]
  },
  clinic: {
    keywords: 'patient, dr, doctor, lab, pharma, medical, rep, clinic',
    tags: [
      { id: 'patient', label: '🩺 Patient', activeCls: 'bg-emerald-600 text-white border-emerald-400' },
      { id: 'doctor_ref', label: '👨‍⚕️ Doctor Ref', activeCls: 'bg-cyan-600 text-white border-cyan-400' },
      { id: 'medical_rep', label: '💊 Medical Rep', activeCls: 'bg-indigo-600 text-white border-indigo-400' },
      { id: 'lab', label: '🔬 Lab / Test', activeCls: 'bg-amber-600 text-white border-amber-400' },
      { id: 'supplier', label: '📦 Supplier', activeCls: 'bg-rose-600 text-white border-rose-400' },
      { id: 'customer', label: '👤 Visitor', activeCls: 'bg-slate-600 text-white border-slate-400' }
    ]
  },
  salon: {
    keywords: 'bridal, dulhan, makeup, hair, parlor, parlour, vip, model',
    tags: [
      { id: 'bridal', label: '👰 Bridal', activeCls: 'bg-pink-600 text-white border-pink-400' },
      { id: 'vip', label: '👑 VIP Regular', activeCls: 'bg-amber-600 text-white border-amber-400' },
      { id: 'makeup_artist', label: '💄 Artist', activeCls: 'bg-purple-600 text-white border-purple-400' },
      { id: 'model', label: '🌟 Creator/Model', activeCls: 'bg-indigo-600 text-white border-indigo-400' },
      { id: 'supplier', label: '📦 Distributor', activeCls: 'bg-cyan-600 text-white border-cyan-400' },
      { id: 'customer', label: '👤 Client', activeCls: 'bg-emerald-600 text-white border-emerald-400' }
    ]
  },
  food: {
    keywords: 'party, catering, wedding, tiffin, bulk, corporate, delivery',
    tags: [
      { id: 'vip', label: '🍽️ Regular VIP', activeCls: 'bg-emerald-600 text-white border-emerald-400' },
      { id: 'catering', label: '🎉 Catering/Party', activeCls: 'bg-amber-600 text-white border-amber-400' },
      { id: 'bulk', label: '📦 Bulk/Tiffin', activeCls: 'bg-indigo-600 text-white border-indigo-400' },
      { id: 'delivery', label: '🚚 Delivery', activeCls: 'bg-cyan-600 text-white border-cyan-400' },
      { id: 'supplier', label: '🏭 Supplier', activeCls: 'bg-rose-600 text-white border-rose-400' },
      { id: 'customer', label: '👤 Guest', activeCls: 'bg-teal-600 text-white border-teal-400' }
    ]
  },
  fashion: {
    keywords: 'bridal, shaadi, boutique, tailor, silai, master, wholesale, vip',
    tags: [
      { id: 'vip', label: '👑 VIP Buyer', activeCls: 'bg-amber-600 text-white border-amber-400' },
      { id: 'bridal', label: '👰 Wedding/Bridal', activeCls: 'bg-pink-600 text-white border-pink-400' },
      { id: 'reseller', label: '🛍️ Boutique/Reseller', activeCls: 'bg-purple-600 text-white border-purple-400' },
      { id: 'tailor', label: '🧵 Tailor/Karigar', activeCls: 'bg-cyan-600 text-white border-cyan-400' },
      { id: 'wholesale', label: '🏭 Wholesaler', activeCls: 'bg-indigo-600 text-white border-indigo-400' },
      { id: 'customer', label: '👤 Customer', activeCls: 'bg-emerald-600 text-white border-emerald-400' }
    ]
  },
  auto: {
    keywords: 'car, bike, mechanic, mistri, garage, taxi, fleet, driver, parts',
    tags: [
      { id: 'car_owner', label: '🚗 Car Owner', activeCls: 'bg-indigo-600 text-white border-indigo-400' },
      { id: 'bike_owner', label: '🏍️ Bike Regular', activeCls: 'bg-cyan-600 text-white border-cyan-400' },
      { id: 'mechanic', label: '🔧 Mechanic', activeCls: 'bg-amber-600 text-white border-amber-400' },
      { id: 'fleet', label: '🚕 Taxi/Fleet', activeCls: 'bg-purple-600 text-white border-purple-400' },
      { id: 'supplier', label: '📦 Parts Dealer', activeCls: 'bg-rose-600 text-white border-rose-400' },
      { id: 'customer', label: '👤 Customer', activeCls: 'bg-emerald-600 text-white border-emerald-400' }
    ]
  },
  coaching: {
    keywords: 'student, parent, sir, madam, school, batch, exam, enquiry',
    tags: [
      { id: 'student', label: '🎓 Student', activeCls: 'bg-indigo-600 text-white border-indigo-400' },
      { id: 'parent', label: '👨‍👩‍👧 Parent', activeCls: 'bg-emerald-600 text-white border-emerald-400' },
      { id: 'enquiry', label: '📚 Batch Enquiry', activeCls: 'bg-amber-600 text-white border-amber-400' },
      { id: 'referrer', label: '🏫 School Ref', activeCls: 'bg-purple-600 text-white border-purple-400' },
      { id: 'alumni', label: '👥 Alumni', activeCls: 'bg-cyan-600 text-white border-cyan-400' },
      { id: 'customer', label: '👤 Visitor', activeCls: 'bg-slate-600 text-white border-slate-400' }
    ]
  }
};

export function getContactTapTagsForBusiness(categoryInput = '', customTags = []) {
  const tiles = findMatchingBusinessTiles(categoryInput);
  const firstId = tiles[0]?.id || '';
  const mappedId = ['electrical', 'services', 'furniture'].includes(firstId)
    ? 'hardware'
    : firstId === 'jewellery'
      ? 'fashion'
      : firstId;

  const preset = BUSINESS_CONTACT_TAG_PRESETS[mappedId] || {
    keywords: 'vip, regular, wholesale, dealer, mistri, staff, buyer',
    tags: [
      { id: 'vip', label: '⭐ VIP Buyer', activeCls: 'bg-amber-600 text-white border-amber-400' },
      { id: 'wholesale', label: '📦 Wholesale/Dealer', activeCls: 'bg-indigo-600 text-white border-indigo-400' },
      { id: 'partner', label: '🤝 Partner/Staff', activeCls: 'bg-cyan-600 text-white border-cyan-400' },
      { id: 'supplier', label: '🏭 Supplier', activeCls: 'bg-rose-600 text-white border-rose-400' },
      { id: 'followup', label: '🎯 Follow-up', activeCls: 'bg-purple-600 text-white border-purple-400' },
      { id: 'customer', label: '👤 Customer', activeCls: 'bg-emerald-600 text-white border-emerald-400' }
    ]
  };

  const merged = [...preset.tags];
  const seen = new Set(merged.map((t) => t.id));
  (Array.isArray(customTags) ? customTags : []).forEach((ct) => {
    const label = String(ct || '').trim();
    if (!label) return;
    const id = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    if (id && !seen.has(id)) {
      seen.add(id);
      merged.push({ id, label: `🏷️ ${label}`, activeCls: 'bg-fuchsia-600 text-white border-fuchsia-400' });
    }
  });

  return { tags: merged, defaultKeywords: preset.keywords };
}
