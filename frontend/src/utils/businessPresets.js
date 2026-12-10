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
  }
];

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
