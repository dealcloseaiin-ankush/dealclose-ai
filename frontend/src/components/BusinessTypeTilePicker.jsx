import React, { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Plus, Upload, X, Check, Loader2, Package, Sparkles } from 'lucide-react';
import api from '../services/api';
import {
  BUSINESS_TYPE_TILES,
  findMatchingBusinessTile,
  findMatchingBusinessTiles,
  getSuggestedProductsForCategories,
  parseCategoryList
} from '../utils/businessPresets';

export default function BusinessTypeTilePicker({
  selectedCategory = '',
  selectedCategories = null,
  customCategory = '',
  onCategoryChange,
  onCategoriesChange,
  onCustomCategoryChange,
  products = [],
  onProductsChange,
  extraDetails = '',
  onExtraDetailsChange,
  allowProductPhotos = true,
  multiSelect = true,
  compact = false
}) {
  const [newProdName, setNewProdName] = useState('');
  const [newProdPrice, setNewProdPrice] = useState('');
  const [uploadingIdx, setUploadingIdx] = useState(-1);
  const [showOtherInput, setShowOtherInput] = useState(false);

  const rawCategoryTokens = useMemo(
    () => parseCategoryList(Array.isArray(selectedCategories) ? selectedCategories : selectedCategory),
    [selectedCategories, selectedCategory]
  );

  const matchedTiles = useMemo(() => findMatchingBusinessTiles(rawCategoryTokens), [rawCategoryTokens]);
  const selectedTileIds = useMemo(() => new Set(matchedTiles.map((t) => t.id)), [matchedTiles]);
  const selectedTileLabels = useMemo(() => matchedTiles.map((t) => t.label), [matchedTiles]);

  // Any token that didn't match a preset tile is treated as custom typed category
  const derivedCustomText = useMemo(() => {
    const customTokens = rawCategoryTokens.filter((token) => !findMatchingBusinessTile(token));
    return customCategory || customTokens.join(', ');
  }, [rawCategoryTokens, customCategory]);

  const isOther = showOtherInput || selectedCategory === 'Other' || Boolean(derivedCustomText);

  const emitCategoryUpdate = (nextLabels, nextCustom = '') => {
    const customList = String(nextCustom || '')
      .split(/[,|•\n]+/)
      .map((s) => s.trim())
      .filter((s) => s && s.toLowerCase() !== 'other');
    const allCombined = [...new Set([...nextLabels, ...customList])];
    const joined = allCombined.join(' • ');
    onCategoriesChange?.(allCombined);
    onCategoryChange?.(joined || (showOtherInput ? 'Other' : ''));
  };

  const handleTileClick = (tile) => {
    if (!multiSelect) {
      const nextLabels = [tile.label];
      emitCategoryUpdate(nextLabels, '');
      onCustomCategoryChange?.('');
      setShowOtherInput(false);
      return;
    }

    const exists = selectedTileIds.has(tile.id);
    const nextLabels = exists
      ? selectedTileLabels.filter((lbl) => lbl !== tile.label)
      : [...selectedTileLabels, tile.label];

    emitCategoryUpdate(nextLabels, derivedCustomText);
  };

  const handleOtherClick = () => {
    const nextShow = !isOther;
    setShowOtherInput(nextShow);
    if (!nextShow) {
      onCustomCategoryChange?.('');
      emitCategoryUpdate(selectedTileLabels, '');
    } else if (selectedTileLabels.length === 0 && !selectedCategory) {
      onCategoryChange?.('Other');
    }
  };

  const handleCustomTextChange = (val) => {
    onCustomCategoryChange?.(val);
    emitCategoryUpdate(selectedTileLabels, val);
  };

  const normalizedProducts = Array.isArray(products)
    ? products.map((p) => (typeof p === 'string' ? { name: p, price: '', description: '', image: '' } : p))
    : [];

  const isSelectedProduct = (name) =>
    normalizedProducts.some((p) => String(p.name || '').trim().toLowerCase() === String(name).trim().toLowerCase());

  const toggleSuggestedProduct = (name) => {
    if (!onProductsChange) return;
    if (isSelectedProduct(name)) {
      onProductsChange(
        normalizedProducts.filter((p) => String(p.name || '').trim().toLowerCase() !== String(name).trim().toLowerCase())
      );
    } else {
      if (normalizedProducts.length >= 20) {
        toast.error('Maximum 20 top-selling products add kar sakte hain.');
        return;
      }
      onProductsChange([...normalizedProducts, { name, price: '', description: '', image: '' }]);
    }
  };

  const addCustomProduct = () => {
    const clean = newProdName.trim();
    if (!clean) return;
    if (isSelectedProduct(clean)) {
      toast('Yeh product pehle se added hai');
      setNewProdName('');
      return;
    }
    onProductsChange?.([
      ...normalizedProducts,
      { name: clean, price: newProdPrice.trim(), description: '', image: '' }
    ]);
    setNewProdName('');
    setNewProdPrice('');
  };

  const updateProductField = (idx, field, val) => {
    const next = [...normalizedProducts];
    next[idx] = { ...next[idx], [field]: val };
    onProductsChange?.(next);
  };

  const removeProduct = (idx) => {
    onProductsChange?.(normalizedProducts.filter((_, i) => i !== idx));
  };

  const handleProductPhotoUpload = async (idx, file) => {
    if (!file) return;
    setUploadingIdx(idx);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api.post('/upload', fd, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      const url = res.data?.url || res.data?.imageUrl || res.data?.secure_url;
      if (!url) throw new Error('Image upload URL missing');
      updateProductField(idx, 'image', url);
      toast.success('Product photo save ho gayi ✅');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Photo upload fail ho gayi');
    } finally {
      setUploadingIdx(-1);
    }
  };

  const activeSuggestions = useMemo(
    () => getSuggestedProductsForCategories([...selectedTileLabels, derivedCustomText]),
    [selectedTileLabels, derivedCustomText]
  );

  const selectedCount = selectedTileLabels.length + (derivedCustomText ? 1 : 0);

  return (
    <div className="space-y-4">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <label className="block text-xs font-bold text-gray-200 uppercase tracking-wider">
            1. Aapka Business Kis Type Ka Hai? {multiSelect && <span className="text-emerald-400 normal-case font-semibold">(1 ya zyada chunein)</span>}
          </label>
          {selectedCount > 0 && (
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300">
              ✅ {selectedCount} Selected
            </span>
          )}
        </div>

        <div className={`grid ${compact ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4'} gap-2`}>
          {BUSINESS_TYPE_TILES.map((tile) => {
            const active = selectedTileIds.has(tile.id);
            return (
              <button
                key={tile.id}
                type="button"
                onClick={() => handleTileClick(tile)}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  active
                    ? 'bg-gradient-to-br from-emerald-500/20 to-teal-500/10 border-emerald-400 text-white shadow-md shadow-emerald-950/50 ring-1 ring-emerald-400/30'
                    : 'bg-[#0b0d14] border-gray-800 hover:border-gray-600 text-gray-300'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-lg leading-none">{tile.icon}</span>
                  <div className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 ${
                    active ? 'bg-emerald-500 border-emerald-400 text-black' : 'border-gray-700 bg-black/50'
                  }`}>
                    {active && <Check size={11} strokeWidth={3} />}
                  </div>
                </div>
                <div className="text-[11px] font-bold leading-tight mt-1.5 line-clamp-2">{tile.label}</div>
                <div className="text-[9px] text-gray-400 mt-0.5 truncate">{tile.hint}</div>
              </button>
            );
          })}

          <button
            type="button"
            onClick={handleOtherClick}
            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
              isOther
                ? 'bg-purple-500/20 border-purple-400 text-white shadow-md ring-1 ring-purple-400/30'
                : 'bg-[#0b0d14] border-dashed border-gray-700 hover:border-gray-500 text-gray-300'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-lg leading-none">➕</span>
              {isOther && (
                <div className="w-4 h-4 rounded-md bg-purple-500 text-white flex items-center justify-center shrink-0">
                  <Check size={11} strokeWidth={3} />
                </div>
              )}
            </div>
            <div className="text-[11px] font-bold mt-1.5">Other (Khud Likhein)</div>
            <div className="text-[9px] text-gray-400 mt-0.5">Custom category add karein</div>
          </button>
        </div>

        {isOther && (
          <div className="mt-2.5 space-y-1">
            <label className="text-[11px] font-bold text-purple-300 block">
              ✍️ Apna Custom Business Type Likhein (comma se zyada bhi likh sakte hain):
            </label>
            <input
              type="text"
              value={derivedCustomText}
              onChange={(e) => handleCustomTextChange(e.target.value)}
              placeholder="Jaise: Borewell Drilling, Pest Control, Plywood & Laminates, Solar Pump..."
              className="w-full bg-[#090b10] border border-purple-500/50 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-purple-400"
            />
          </div>
        )}
      </div>

      {/* Top-Selling Products Picker (Dynamic across ALL selected categories + Custom + Photo + Detailed Text) */}
      {onProductsChange && (
        <div className="bg-[#0b0d14] border border-gray-800 rounded-2xl p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <label className="block text-xs font-bold text-amber-300 uppercase tracking-wider">
                2. Top-Selling Products / Services ({activeSuggestions.length} Industry Suggestions)
              </label>
              <p className="text-[10px] text-gray-400 mt-0.5">
                {selectedTileLabels.length > 0
                  ? `${selectedTileLabels.join(' + ')} ke hisaab se best sellers — tick karein ya khud add karein!`
                  : 'Inhi products aur unki photos ke hisaab se AI khud Instagram posts, reels & auto-replies banayega!'}
              </p>
            </div>
            {normalizedProducts.length > 0 && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                {normalizedProducts.length}/20 Added
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {activeSuggestions.map((item) => {
              const picked = isSelectedProduct(item);
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => toggleSuggestedProduct(item)}
                  className={`px-2.5 py-1.5 rounded-full text-[11px] font-bold border transition-all cursor-pointer flex items-center gap-1 ${
                    picked
                      ? 'bg-emerald-500 text-black border-emerald-400 shadow-sm'
                      : 'bg-[#141722] text-gray-300 border-gray-700 hover:border-emerald-500/50'
                  }`}
                >
                  {picked ? <Check size={11} /> : <Plus size={11} />}
                  <span>{item}</span>
                </button>
              );
            })}
          </div>

          {/* Add Custom Product */}
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={newProdName}
              onChange={(e) => setNewProdName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCustomProduct();
                }
              }}
              placeholder="Apna best-selling item likhein (jaise UltraTech Cement)..."
              className="flex-1 min-w-[160px] bg-[#06070b] border border-gray-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
            />
            <input
              type="text"
              value={newProdPrice}
              onChange={(e) => setNewProdPrice(e.target.value)}
              placeholder="Price (optional)"
              className="w-28 bg-[#06070b] border border-gray-700 rounded-xl px-2.5 py-2 text-xs text-white outline-none focus:border-emerald-500"
            />
            <button
              type="button"
              onClick={addCustomProduct}
              className="px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl flex items-center gap-1 cursor-pointer"
            >
              <Plus size={14} /> Add
            </button>
          </div>

          {/* Selected Products List with Optional Photo Upload */}
          {normalizedProducts.length > 0 && (
            <div className="space-y-2 pt-1 max-h-60 overflow-y-auto pr-1">
              {normalizedProducts.map((prod, idx) => (
                <div
                  key={`${prod.name}-${idx}`}
                  className="flex items-center gap-2.5 p-2 rounded-xl bg-[#121521] border border-gray-800"
                >
                  <div className="w-10 h-10 rounded-lg bg-black/60 border border-gray-700 overflow-hidden flex items-center justify-center shrink-0">
                    {prod.image ? (
                      <img src={prod.image} alt={prod.name} className="w-full h-full object-cover" />
                    ) : (
                      <Package size={16} className="text-amber-400" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      value={prod.name || ''}
                      onChange={(e) => updateProductField(idx, 'name', e.target.value)}
                      className="bg-[#090b10] border border-gray-800 rounded-lg px-2 py-1 text-xs text-white font-semibold outline-none"
                    />
                    <input
                      type="text"
                      value={prod.price || ''}
                      onChange={(e) => updateProductField(idx, 'price', e.target.value)}
                      placeholder="Price (₹)"
                      className="bg-[#090b10] border border-gray-800 rounded-lg px-2 py-1 text-xs text-emerald-300 outline-none"
                    />
                  </div>
                  {allowProductPhotos && (
                    <label className="px-2 py-1.5 bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-300 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer shrink-0">
                      {uploadingIdx === idx ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
                      <span>{prod.image ? 'Change' : 'Photo'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handleProductPhotoUpload(idx, e.target.files?.[0])}
                      />
                    </label>
                  )}
                  <button
                    type="button"
                    onClick={() => removeProduct(idx)}
                    className="p-1 text-gray-500 hover:text-rose-400 cursor-pointer"
                    title="Remove"
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {onExtraDetailsChange && (
            <div className="pt-2 border-t border-gray-800/80 space-y-1.5">
              <label className="text-[11px] font-bold text-cyan-300 flex items-center gap-1.5">
                <Sparkles size={12} />
                <span>Other / Detailed Products, Brands &amp; Specialities (Khud Detail Likhein):</span>
              </label>
              <textarea
                rows={compact ? 2 : 3}
                value={extraDetails}
                onChange={(e) => onExtraDetailsChange(e.target.value)}
                placeholder="Jaise: Asian Paints Royale, Birla White Putty, Texmo Water Pumps, 24hr Home Delivery, Wholesale contractor rates available..."
                className="w-full bg-[#06070b] border border-cyan-500/30 focus:border-cyan-400 rounded-xl px-3 py-2 text-xs text-white placeholder-gray-500 outline-none resize-y"
              />
              <p className="text-[10px] text-gray-500">
                Yahan jitna detail likhenge, AI aapke Digital Card, WhatsApp Auto-Reply aur Social Posts utne hi accurate banayega.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
