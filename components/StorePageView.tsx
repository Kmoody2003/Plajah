import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import ProductPage, { useProductRoute } from './store/ProductPage';
import { motion, AnimatePresence } from 'motion/react';
import {
  Search, ShoppingCart, Star, Filter, ChevronLeft, ChevronRight,
  X, Plus, Minus, Trash2, Tag, Package, Truck, Shield, Zap,
  Heart, Share2, ChevronDown, Grid3X3, List, SlidersHorizontal,
  Sparkles, TrendingUp, Clock, Crown, Gavel,
  CheckCircle2, ArrowRight, ExternalLink, Bell, Loader2,
} from 'lucide-react';
import { motion as m, AnimatePresence as AP } from 'motion/react';
import { auth } from '../services/backendService';
import {
  fetchAllActiveProducts, fetchFeaturedProducts, fetchProductsByCategory,
  listenToProducts, startStoreCheckout,
} from '../services/storeService';
import { availableFor, storefrontBadge, unitPriceCents, liveVariants } from '../services/inventoryCore';
import { joinWaitlist, leaveWaitlist, isOnWaitlist } from '../services/inventoryService';
import { StoreProduct, StoreCartItem, StoreReview, StoreProductCategory } from '../types';
import { uploadFile } from '../services/backendService';
import SaveButton from './store/SaveButton';
import { useShopper } from '../services/store/shopperClient';
import type { CartLine } from '../services/store/shopperCore';
import SupportWithPlusButton from './plus/SupportWithPlusButton';

// ── Constants ─────────────────────────────────────────────────────────────────
const CATEGORIES: { id: StoreProductCategory | 'ALL'; label: string; emoji: string }[] = [
  { id: 'ALL', label: 'All Items', emoji: '🛍️' },
  { id: 'APPAREL', label: 'Apparel', emoji: '👕' },
  { id: 'MUSIC', label: 'Music', emoji: '🎵' },
  { id: 'ACCESSORIES', label: 'Accessories', emoji: '💎' },
  { id: 'DIGITAL', label: 'Digital', emoji: '💾' },
  { id: 'COLLECTIBLES', label: 'Collectibles', emoji: '🏆' },
  { id: 'BOOKS', label: 'Books', emoji: '📚' },
  { id: 'ART', label: 'Art', emoji: '🎨' },
  { id: 'HOME', label: 'Home', emoji: '🏠' },
  { id: 'OTHER', label: 'Other', emoji: '📦' },
];

const SORT_OPTIONS = [
  { id: 'newest', label: 'Newest' },
  { id: 'price_asc', label: 'Price: Low to High' },
  { id: 'price_desc', label: 'Price: High to Low' },
  { id: 'popular', label: 'Most Popular' },
  { id: 'rating', label: 'Top Rated' },
];

// ── Star Rating ───────────────────────────────────────────────────────────────
const StarRating: React.FC<{ rating: number; onRate?: (r: number) => void; size?: number }> = ({ rating, onRate, size = 14 }) => {
  const [hover, setHover] = useState(0);
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map(i => (
        <button key={i} type="button"
          onClick={() => onRate?.(i)}
          onMouseEnter={() => onRate && setHover(i)}
          onMouseLeave={() => onRate && setHover(0)}
          disabled={!onRate}
          className={`transition-all ${onRate ? 'cursor-pointer hover:scale-110' : 'cursor-default'}`}
        >
          <Star size={size}
            className={`transition-colors ${(hover || rating) >= i ? 'text-amber-400 fill-amber-400' : 'text-white/20'}`}
          />
        </button>
      ))}
    </div>
  );
};

// ── Product Card ──────────────────────────────────────────────────────────────
export const ProductCard: React.FC<{
  product: StoreProduct;
  onSelect: () => void;
  onAddToCart: () => void;
  layout?: 'grid' | 'list';
}> = ({ product, onSelect, onAddToCart, layout = 'grid' }) => {
  const badge = storefrontBadge(product);
  const hasOptions = !!product.variants?.length;
  const quickAdd = () => (hasOptions ? onSelect() : onAddToCart());       // options need a choice first
  const discount = product.compareAtPrice
    ? Math.round((1 - product.price / product.compareAtPrice) * 100)
    : 0;

  if (layout === 'list') {
    return (
      <motion.div
        initial={{ opacity: 0, x: -8 }}
        animate={{ opacity: 1, x: 0 }}
        className="flex gap-4 p-4 bg-white/[0.03] border border-white/[0.06] rounded-2xl hover:border-white/10 transition-all group cursor-pointer"
        onClick={onSelect}
      >
        <div className="w-24 h-24 rounded-xl overflow-hidden shrink-0 bg-black/30">
          <img src={product.images[0]} alt={product.title} className="w-full h-full object-cover group-hover:scale-105 transition-all duration-500" loading="lazy" />
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-black uppercase tracking-wider truncate mb-1">{product.title}</h3>
          <p className="text-[10px] text-white/30 line-clamp-2 mb-2">{product.description}</p>
          <div className="flex items-center gap-3">
            <StarRating rating={product.rating || 0} size={11} />
            <span className="text-[9px] text-white/20">({product.reviewCount || 0})</span>
          </div>
        </div>
        <div className="shrink-0 flex flex-col items-end justify-between">
          <div className="text-right">
            <div className="text-xl font-black text-small-orange">${product.price.toFixed(2)}</div>
            {product.compareAtPrice && (
              <div className="text-[10px] text-white/25 line-through">${product.compareAtPrice.toFixed(2)}</div>
            )}
          </div>
          <button onClick={e => { e.stopPropagation(); quickAdd(); }} disabled={badge.soldOut}
            className="px-4 py-2 bg-small-orange/20 text-small-orange text-[9px] font-black uppercase tracking-widest rounded-full hover:bg-small-orange hover:text-white transition-all disabled:opacity-30 disabled:cursor-not-allowed">
            {badge.soldOut ? 'Sold out' : hasOptions ? 'Choose options' : 'Add to Cart'}
          </button>
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      className="relative bg-white/[0.03] border border-white/[0.06] rounded-2xl overflow-hidden hover:border-white/10 transition-all group cursor-pointer"
      onClick={onSelect}
    >
      {/* Discount badge */}
      {discount > 0 && (
        <div className="absolute top-2 left-2 z-10 px-2 py-0.5 bg-red-500 text-white text-[8px] font-black rounded-full">-{discount}%</div>
      )}
      {product.isFeatured && (
        <div className="absolute top-2 right-10 z-10 px-2 py-0.5 bg-small-orange/90 text-white text-[8px] font-black rounded-full flex items-center gap-1">
          <Sparkles size={8} /> Featured
        </div>
      )}

      {/* Wishlist + lists (synced to the account) */}
      <SaveButton size="sm" className="absolute top-2 right-2 z-10"
        item={{ kind: 'product', refId: product.id, sellerId: product.sellerId, sellerName: product.sellerName, title: product.title, priceCents: unitPriceCents(product), image: product.images?.[0] }} />

      {/* Image */}
      <div className="aspect-square overflow-hidden bg-black/40 relative">
        {badge.soldOut && <div className="absolute inset-0 z-[5] bg-black/55 grid place-items-center"><span className="px-3 py-1 rounded-full bg-black/80 border border-white/15 text-[9px] font-black uppercase tracking-widest">Sold out</span></div>}
        {product.images[0] ? (
          <img src={product.images[0]} alt={product.title}
            className="w-full h-full object-cover group-hover:scale-110 transition-all duration-700" loading="lazy" />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <Package size={32} className="text-white/10" />
          </div>
        )}
      </div>

      {/* Quick add hover overlay */}
      <div className="absolute bottom-[4.5rem] left-0 right-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all">
        {!badge.soldOut && (
          <button
            onClick={e => { e.stopPropagation(); quickAdd(); }}
            className="px-6 py-2 bg-black/80 backdrop-blur-md text-white text-[9px] font-black uppercase tracking-widest rounded-full hover:bg-small-orange transition-all"
          >
            {hasOptions ? 'Choose options' : 'Quick Add'}
          </button>
        )}
      </div>

      {/* Info */}
      <div className="p-3">
        <span className="text-[8px] font-black uppercase tracking-widest text-white/25 mb-1 block">{product.category}</span>
        <h3 className="text-[11px] font-black uppercase tracking-wider truncate mb-1">{product.title}</h3>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-black text-small-orange">${product.price.toFixed(2)}</span>
            {product.compareAtPrice && (
              <span className="text-[9px] text-white/20 line-through">${product.compareAtPrice.toFixed(2)}</span>
            )}
          </div>
          <div className="flex items-center gap-1">
            <Star size={9} className="text-amber-400 fill-amber-400" />
            <span className="text-[9px] text-white/30">{(product.rating || 0).toFixed(1)}</span>
          </div>
        </div>
        {badge.left !== undefined && <p className="text-[9px] font-bold text-red-400 mt-0.5">{badge.label}</p>}
      </div>
    </motion.div>
  );
};

// ── Cart Sidebar ──────────────────────────────────────────────────────────────
const cartKey = (i: { product: StoreProduct; variantId?: string }) => `${i.product.id}|${i.variantId || ''}`;
const FREE_SHIP_OVER = 50, FLAT_SHIP = 5.99;     // mirrors the server (create-order): "$5.99, free over $50"
const CART_STORE_KEY = 'plajah_store_cart_v1';   // pre-account cart (ids only); read once, then the account cart takes over
/** Cart lines for the account cart (services/store/shopperClient): a display snapshot, re-priced by the shop at checkout. */
const toCartLine = (i: StoreCartItem): CartLine => ({
  productId: i.product.id, ...(i.variantId ? { variantId: i.variantId } : {}), ...(i.variantName ? { variantName: i.variantName } : {}),
  quantity: i.quantity, sellerId: i.product.sellerId || '', sellerName: i.product.sellerName, title: i.product.title,
  priceCents: unitPriceCents(i.product, i.variantId), image: i.product.images?.[0], addedAt: Date.now(),
});

export const CartSidebar: React.FC<{
  items: StoreCartItem[];
  onUpdateQty: (key: string, qty: number) => void;
  onRemove: (key: string) => void;
  onCheckout: (sellerId: string) => void;
  busySeller: string | null;
  error: string;
  onClose: () => void;
}> = ({ items, onUpdateQty, onRemove, onCheckout, busySeller, error, onClose }) => {
  // A cart can hold items from several shops, but money goes straight to each shop — so each checks out on its own.
  const groups = Array.from(items.reduce((m, i) => {
    const k = i.product.sellerId || '';
    (m.get(k) || m.set(k, []).get(k)!).push(i);
    return m;
  }, new Map<string, StoreCartItem[]>()));

  // Portalled so it sits above a full-screen product page wherever the shop is mounted.
  return createPortal(
    <>
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 bg-black/60 z-[340]" onClick={onClose} />
    <motion.div
      initial={{ x: '100%' }}
      animate={{ x: 0 }}
      exit={{ x: '100%' }}
      transition={{ type: 'spring', damping: 28, stiffness: 300 }}
      className="fixed right-0 top-0 bottom-0 w-full sm:w-96 bg-[#0e0e0e] border-l border-white/[0.08] z-[350] flex flex-col shadow-2xl"
    >
      <div className="px-6 py-5 border-b border-white/[0.06] flex items-center justify-between">
        <div className="flex items-center gap-3">
          <ShoppingCart size={20} className="text-small-orange" />
          <span className="font-black uppercase tracking-tighter text-lg">Cart</span>
          <span className="w-6 h-6 bg-small-orange text-white text-[10px] font-black rounded-full flex items-center justify-center">
            {items.reduce((s, i) => s + i.quantity, 0)}
          </span>
        </div>
        <button onClick={onClose} className="p-2 hover:bg-white/5 rounded-xl transition-all" aria-label="Close cart"><X size={18} /></button>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-hide p-4 space-y-5">
        {items.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-4">
            <ShoppingCart size={40} className="text-white/10" />
            <p className="text-[10px] font-black uppercase tracking-widest text-white/20">Your cart is empty</p>
          </div>
        ) : groups.map(([sellerId, lines]) => {
          const subtotal = lines.reduce((s, i) => s + (unitPriceCents(i.product, i.variantId) / 100) * i.quantity, 0);
          const physical = lines.some(i => !i.product.isDigital);
          const shipping = physical ? (subtotal >= FREE_SHIP_OVER ? 0 : FLAT_SHIP) : 0;
          return (
            <div key={sellerId} className="space-y-3">
              {groups.length > 1 && <p className="text-[9px] font-black uppercase tracking-widest text-white/40">From {lines[0].product.sellerName || 'this shop'}</p>}
              {lines.map(item => {
                const key = cartKey(item);
                const avail = availableFor(item.product, item.variantId);
                return (
                  <div key={key} className="flex gap-3 p-3 bg-white/[0.04] border border-white/[0.06] rounded-2xl">
                    <div className="w-16 h-16 rounded-xl overflow-hidden shrink-0 bg-black/30">
                      <img src={item.product.images[0] || ''} alt="" className="w-full h-full object-cover" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-[10px] font-black uppercase tracking-wider truncate">{item.product.title}</h4>
                      {item.variantName && <p className="text-[8px] text-white/30">{item.variantName}</p>}
                      <p className="text-sm font-black text-small-orange mt-0.5">${((unitPriceCents(item.product, item.variantId) / 100) * item.quantity).toFixed(2)}</p>
                      <div className="flex items-center gap-2 mt-2">
                        <div className="flex items-center gap-1 bg-black/40 rounded-lg">
                          <button onClick={() => onUpdateQty(key, item.quantity - 1)} aria-label="One fewer"
                            className="p-1.5 hover:bg-white/5 rounded-lg transition-all disabled:opacity-30" disabled={item.quantity <= 1}>
                            <Minus size={11} />
                          </button>
                          <span className="text-[11px] font-black w-5 text-center">{item.quantity}</span>
                          <button onClick={() => onUpdateQty(key, item.quantity + 1)} aria-label="One more" disabled={item.quantity >= avail}
                            className="p-1.5 hover:bg-white/5 rounded-lg transition-all disabled:opacity-30">
                            <Plus size={11} />
                          </button>
                        </div>
                        <button onClick={() => onRemove(key)} className="p-1.5 hover:bg-red-500/10 rounded-lg transition-all" aria-label="Remove from cart">
                          <Trash2 size={11} className="text-red-400/60 hover:text-red-400" />
                        </button>
                        {Number.isFinite(avail) && avail <= 5 && <span className="text-[8px] font-bold text-red-400">Only {avail} left</span>}
                      </div>
                    </div>
                  </div>
                );
              })}
              {physical && subtotal < FREE_SHIP_OVER && (
                <div className="p-2.5 bg-green-500/10 border border-green-500/20 rounded-xl text-[10px] font-bold text-green-400 flex items-center gap-2">
                  <Truck size={12} /> Add ${(FREE_SHIP_OVER - subtotal).toFixed(2)} more for free shipping
                </div>
              )}
              <div className="space-y-1 text-[10px]">
                <div className="flex items-center justify-between"><span className="text-white/40 font-bold uppercase tracking-widest">Subtotal</span><span className="font-black">${subtotal.toFixed(2)}</span></div>
                {physical && <div className="flex items-center justify-between"><span className="text-white/40 font-bold uppercase tracking-widest">Shipping</span><span className="font-black">{shipping === 0 ? 'Free' : `$${shipping.toFixed(2)}`}</span></div>}
                <div className="flex items-center justify-between pt-1.5 border-t border-white/[0.06]"><span className="text-[11px] font-black uppercase tracking-widest">Total</span><span className="text-lg font-black text-small-orange">${(subtotal + shipping).toFixed(2)}</span></div>
              </div>
              <button
                onClick={() => onCheckout(sellerId)}
                disabled={!!busySeller}
                className="w-full py-3.5 bg-small-orange text-white font-black uppercase tracking-widest text-[10px] rounded-2xl hover:bg-small-orange/80 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {busySeller === sellerId ? <Loader2 size={15} className="animate-spin" /> : <>Checkout{groups.length > 1 ? ` · ${lines[0].product.sellerName || 'shop'}` : ''} <ArrowRight size={16} /></>}
              </button>
            </div>
          );
        })}
      </div>

      {items.length > 0 && (
        <div className="px-5 py-4 border-t border-white/[0.06] space-y-2">
          {error && <p role="alert" className="text-[10px] font-bold text-red-400">{error}</p>}
          {groups.length > 1 && <p className="text-[9px] text-white/30 text-center">Each shop is paid directly, so shops check out one at a time.</p>}
          <div className="flex items-center justify-center gap-3 text-[8px] font-bold text-white/20">
            <Shield size={10} /> Secure checkout · <Truck size={10} /> Address collected at payment
          </div>
        </div>
      )}
    </motion.div>
    </>,
    document.body,
  );
};

// ── Main StorePageView ────────────────────────────────────────────────────────
interface StorePageViewProps {
  onBack?: () => void;
  onGarageSale?: () => void;
  sellerId?: string;        // filter to specific seller's products
  /** Render as a section inside another page (a creator's profile): no marketplace chrome, flows with the page. */
  embedded?: boolean;
}

const StorePageView: React.FC<StorePageViewProps> = ({ onBack, onGarageSale, sellerId, embedded = false }) => {
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [featured, setFeatured] = useState<StoreProduct[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<StoreProductCategory | 'ALL'>('ALL');
  const [sortBy, setSortBy] = useState('newest');
  const [searchQuery, setSearchQuery] = useState('');
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [showCart, setShowCart] = useState(false);
  const route = useProductRoute(products.length ? products.map(p => p.id) : null);
  const selectedProduct = route.openId ? products.find(p => p.id === route.openId) || null : null;
  const openProduct = (p: StoreProduct) => route.open(p.id);
  const [isLoading, setIsLoading] = useState(true);
  const [showCheckout, setShowCheckout] = useState(false);
  const [orderSuccess, setOrderSuccess] = useState(false);
  const [featuredSlide, setFeaturedSlide] = useState(0);

  useEffect(() => {
    setIsLoading(true);
    const unsub = listenToProducts(items => {
      setProducts(items);
      setFeatured(items.filter(p => p.isFeatured).slice(0, 5));
      setIsLoading(false);
    }, sellerId);
    return unsub;
  }, [sellerId]);

  // Featured carousel auto-advance
  useEffect(() => {
    if (featured.length <= 1) return;
    const t = setInterval(() => setFeaturedSlide(s => (s + 1) % featured.length), 5000);
    return () => clearInterval(t);
  }, [featured.length]);

  // The cart IS the account cart (services/store/shopperClient): one copy for every shop page, tab and
  // device. This page only shows the lines for products it has loaded, re-attached to the live product so
  // prices and stock are never stale, and every edit goes straight to the shared cart (only the touched
  // product is sent, so it can't overwrite another shop or another device).
  const { doc: shopperDoc, ready: shopperReady, client: shopper } = useShopper();
  const [busySeller, setBusySeller] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState('');
  const cart: StoreCartItem[] = React.useMemo(() => shopperDoc.cart.map(l => {
    const p = products.find(x => x.id === l.productId);
    if (!p) return null;
    const quantity = Math.min(l.quantity, availableFor(p, l.variantId));
    return quantity > 0 ? { product: p, variantId: l.variantId, variantName: l.variantName || p.variants?.find(v => v.id === l.variantId)?.name, quantity } : null;
  }).filter(Boolean) as StoreCartItem[], [shopperDoc.cart, products]);

  // One-time move of the old on-device cart (ids only, before carts were saved to the account).
  const migrated = useRef(false);
  useEffect(() => {
    if (migrated.current || !shopperReady || !products.length) return;
    migrated.current = true;
    try {
      const old: { productId: string; variantId?: string; quantity: number }[] = JSON.parse(localStorage.getItem(CART_STORE_KEY) || '[]');
      localStorage.removeItem(CART_STORE_KEY);
      for (const o of old) {
        const p = products.find(x => x.id === o.productId);
        if (p && !shopperDoc.cart.some(l => l.productId === o.productId && (l.variantId || '') === (o.variantId || '')))
          void shopper.addLine(toCartLine({ product: p, variantId: o.variantId, variantName: p.variants?.find(v => v.id === o.variantId)?.name, quantity: Math.max(1, Math.min(o.quantity, availableFor(p, o.variantId))) }));
      }
    } catch { /* corrupt old cart: nothing to move */ }
  }, [shopperReady, products]);

  const addToCart = (product: StoreProduct, variantId?: string, quantity = 1) => {
    if (product.variants?.length && !variantId) { openProduct(product); return; }   // pick a size first
    const avail = availableFor(product, variantId);
    if (avail <= 0 || !product.sellerId) return;
    const variant = product.variants?.find(v => v.id === variantId);
    const existing = cart.find(i => cartKey(i) === `${product.id}|${variantId || ''}`);
    if (existing) void shopper.setQty(cartKey(existing), Math.min(avail, existing.quantity + quantity));
    else void shopper.addLine(toCartLine({ product, variantId, variantName: variant?.name, quantity: Math.min(avail, quantity) }));
    setCheckoutError('');
  };

  const updateQty = (key: string, qty: number) => {
    if (qty < 1) return;
    const item = cart.find(i => cartKey(i) === key);
    if (item) void shopper.setQty(key, Math.min(qty, availableFor(item.product, item.variantId)));
  };

  const removeFromCart = (key: string) => { void shopper.removeLine(key); };

  // Real checkout: the SERVER re-prices and stock-checks every line, then sends the buyer to Stripe Checkout
  // (funds go straight to the shop; shipping address collected there). Stock is only taken once it's paid.
  const handleCheckout = async (sellerId: string) => {
    if (!auth.currentUser) { setCheckoutError('Sign in to check out.'); return; }
    const group = cart.filter(i => (i.product.sellerId || '') === sellerId);
    if (!group.length) return;
    setBusySeller(sellerId); setCheckoutError('');
    try {
      const token = await auth.currentUser.getIdToken();
      const res = await fetch('/api/store/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          businessUid: sellerId,
          items: group.map(i => ({ productId: i.product.id, variantId: i.variantId, qty: i.quantity })),
          fulfillment: group.every(i => i.product.isDigital) ? 'PICKUP' : 'SHIP',
          customerName: auth.currentUser.displayName || '',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) throw new Error(data.error || 'Could not start checkout. Try again.');
      // These lines leave the cart only when the buyer comes back paid; cancelling keeps them.
      shopper.markCheckout(group.map(i => ({ productId: i.product.id, variantId: i.variantId })));
      window.location.href = data.url;
    } catch (err: any) {
      setCheckoutError(err?.message || 'Checkout failed. Try again.');
      setBusySeller(null);
    }
  };

  // Filter + sort products
  const displayProducts = products
    .filter(p => {
      if (selectedCategory !== 'ALL' && p.category !== selectedCategory) return false;
      if (searchQuery && !p.title.toLowerCase().includes(searchQuery.toLowerCase()) && !p.description.toLowerCase().includes(searchQuery.toLowerCase())) return false;
      return true;
    })
    .sort((a, b) => {
      if (sortBy === 'price_asc') return a.price - b.price;
      if (sortBy === 'price_desc') return b.price - a.price;
      if (sortBy === 'popular') return (b.soldCount || 0) - (a.soldCount || 0);
      if (sortBy === 'rating') return (b.rating || 0) - (a.rating || 0);
      return b.createdAt - a.createdAt;
    });

  const cartCount = cart.reduce((s, i) => s + i.quantity, 0);

  return (
    <div className={embedded ? '' : 'h-full overflow-y-auto scrollbar-hide bg-black/40'}>
      {/* ── TOP BAR ──────────────────────────────────────────────── */}
      <div className={embedded ? 'px-1 pb-3' : 'sticky top-0 z-30 bg-black/60 backdrop-blur-xl border-b border-white/[0.06] px-4 py-3'}>
        <div className="flex items-center gap-3 max-w-7xl mx-auto">
          {onBack && (
            <button onClick={onBack} className="p-2 hover:bg-white/5 rounded-xl transition-all shrink-0">
              <ChevronLeft size={20} />
            </button>
          )}

          <div className="flex-1 relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/20" size={16} />
            <input
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search the store…"
              className="w-full bg-white/[0.06] border border-white/[0.08] rounded-2xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-white/20 outline-none focus:border-small-orange/40 transition-all"
            />
          </div>

          {onGarageSale && !embedded && (
            <button
              onClick={onGarageSale}
              className="flex items-center gap-2 px-4 py-2.5 bg-amber-500/20 text-amber-400 rounded-2xl text-[9px] font-black uppercase tracking-widest hover:bg-amber-500/30 transition-all shrink-0 border border-amber-500/20"
            >
              <Gavel size={14} /> Garage Sale
            </button>
          )}

          {/* SupportWithPlus: back this shop's creator with Plajah+ (hidden for orgs and creators without payouts) */}
          {sellerId && !embedded && <SupportWithPlusButton creatorUid={sellerId} variant="compact" />}

          <button
            onClick={() => setShowCart(true)}
            className="relative p-2.5 bg-small-orange/15 text-small-orange rounded-xl hover:bg-small-orange/25 transition-all border border-small-orange/20 shrink-0"
          >
            <ShoppingCart size={20} />
            {cartCount > 0 && (
              <span className="absolute -top-1 -right-1 w-5 h-5 bg-small-orange text-white text-[9px] font-black rounded-full flex items-center justify-center">
                {cartCount}
              </span>
            )}
          </button>
        </div>
      </div>

      <div className={embedded ? 'space-y-6' : 'max-w-7xl mx-auto px-4 py-6 space-y-8'}>
        {/* ── FEATURED HERO CAROUSEL ──────────────────────────────── */}
        {featured.length > 0 && !searchQuery && selectedCategory === 'ALL' && (
          <div className="relative rounded-3xl overflow-hidden h-64 md:h-80 bg-black/40">
            <AnimatePresence mode="wait">
              <motion.div
                key={featuredSlide}
                initial={{ opacity: 0, scale: 1.05 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.98 }}
                className="absolute inset-0"
              >
                <img src={featured[featuredSlide]?.images[0] || ''} alt=""
                  className="w-full h-full object-cover" />
                <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/40 to-transparent" />
                <div className="absolute inset-0 p-8 md:p-12 flex flex-col justify-end">
                  <span className="text-[9px] font-black uppercase tracking-widest text-small-orange mb-2">Featured</span>
                  <h2 className="text-2xl md:text-4xl font-black uppercase tracking-tighter mb-2 max-w-md">
                    {featured[featuredSlide]?.title}
                  </h2>
                  <div className="flex items-center gap-4">
                    <span className="text-2xl font-black text-small-orange">${featured[featuredSlide]?.price.toFixed(2)}</span>
                    <button
                      onClick={() => addToCart(featured[featuredSlide]!)}
                      className="px-6 py-2.5 bg-small-orange text-white text-[10px] font-black uppercase tracking-widest rounded-full hover:bg-small-orange/80 transition-all"
                    >
                      Add to Cart
                    </button>
                    <button
                      onClick={() => featured[featuredSlide] && openProduct(featured[featuredSlide])}
                      className="px-6 py-2.5 bg-white/10 text-white text-[10px] font-black uppercase tracking-widest rounded-full hover:bg-white/20 transition-all"
                    >
                      View
                    </button>
                  </div>
                </div>
              </motion.div>
            </AnimatePresence>

            {/* Dots */}
            {featured.length > 1 && (
              <div className="absolute bottom-4 right-6 flex items-center gap-1.5">
                {featured.map((_, i) => (
                  <button key={i} onClick={() => setFeaturedSlide(i)}
                    className={`transition-all rounded-full ${i === featuredSlide ? 'w-6 h-2 bg-small-orange' : 'w-2 h-2 bg-white/30 hover:bg-white/60'}`} />
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── PROMO BANNERS ──────────────────────────────────────── */}
        {!embedded && !searchQuery && selectedCategory === 'ALL' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[
              { icon: Truck, title: 'Free Shipping', desc: 'On orders over $50', color: '#10B981' },
              { icon: Shield, title: 'Buyer Protection', desc: '100% secure checkout', color: '#3B82F6' },
              { icon: Zap, title: 'Fast Delivery', desc: '2-3 days express available', color: '#F59E0B' },
            ].map(({ icon: Icon, title, desc, color }) => (
              <div key={title} className="flex items-center gap-3 p-4 rounded-2xl bg-white/[0.03] border border-white/[0.06]">
                <div className="p-2.5 rounded-xl shrink-0" style={{ background: `${color}20` }}>
                  <Icon size={18} style={{ color }} />
                </div>
                <div>
                  <p className="text-[11px] font-black uppercase tracking-widest">{title}</p>
                  <p className="text-[9px] text-white/30">{desc}</p>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ── CATEGORIES ─────────────────────────────────────────── */}
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide pb-1">
          {CATEGORIES.map(cat => (
            <button
              key={cat.id}
              onClick={() => setSelectedCategory(cat.id)}
              className={`flex items-center gap-2 px-4 py-2 rounded-full shrink-0 text-[9px] font-black uppercase tracking-widest transition-all border ${
                selectedCategory === cat.id
                  ? 'bg-small-orange border-small-orange text-white'
                  : 'bg-white/[0.04] border-white/[0.08] text-white/40 hover:text-white hover:border-white/15'
              }`}
            >
              <span>{cat.emoji}</span> {cat.label}
            </button>
          ))}
        </div>

        {/* ── FILTERS BAR ────────────────────────────────────────── */}
        <div className="flex items-center justify-between gap-4">
          <p className="text-[9px] font-bold text-white/30 uppercase tracking-widest">
            {displayProducts.length} item{displayProducts.length !== 1 ? 's' : ''}
            {searchQuery && ` for "${searchQuery}"`}
          </p>
          <div className="flex items-center gap-2">
            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value)}
              className="bg-white/[0.05] border border-white/[0.08] rounded-xl px-3 py-2 text-[9px] font-black uppercase tracking-widest text-white/60 outline-none focus:border-white/20"
            >
              {SORT_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
            <div className="flex items-center gap-1 p-1 bg-white/[0.04] rounded-xl border border-white/[0.06]">
              {(['grid', 'list'] as const).map(l => (
                <button key={l} onClick={() => setLayout(l)}
                  className={`p-1.5 rounded-lg transition-all ${layout === l ? 'bg-white text-black' : 'text-white/30 hover:text-white'}`}>
                  {l === 'grid' ? <Grid3X3 size={14} /> : <List size={14} />}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* ── PRODUCT GRID ───────────────────────────────────────── */}
        {isLoading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {Array(8).fill(0).map((_, i) => (
              <div key={i} className="aspect-square rounded-2xl bg-white/[0.04] animate-pulse" />
            ))}
          </div>
        ) : displayProducts.length === 0 ? (
          <div className="py-24 text-center">
            <Package size={40} className="text-white/10 mx-auto mb-4" />
            <p className="text-[11px] font-black uppercase tracking-widest text-white/20 mb-2">No products found</p>
            <p className="text-[9px] text-white/10">{searchQuery ? `No results for "${searchQuery}"` : 'Check back soon'}</p>
          </div>
        ) : (
          <div className={layout === 'grid'
            ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4'
            : 'space-y-3'}>
            {displayProducts.map(product => (
              <ProductCard
                key={product.id}
                product={product}
                onSelect={() => openProduct(product)}
                onAddToCart={() => addToCart(product)}
                layout={layout}
              />
            ))}
          </div>
        )}
      </div>

      {/* ── CART SIDEBAR ───────────────────────────────────────── */}
      <AnimatePresence>
        {showCart && (
          <>
            <CartSidebar
              items={cart}
              onUpdateQty={updateQty}
              onRemove={removeFromCart}
              onCheckout={handleCheckout}
              busySeller={busySeller}
              error={checkoutError}
              onClose={() => setShowCart(false)}
            />
          </>
        )}
      </AnimatePresence>

      {/* ── PRODUCT DETAIL ─────────────────────────────────────── */}
      {selectedProduct && (
        <ProductPage
          product={selectedProduct}
          related={products.filter(p => p.id !== selectedProduct.id && p.sellerId === selectedProduct.sellerId)
            .sort((a, b) => Number(b.category === selectedProduct.category) - Number(a.category === selectedProduct.category))}
          shopName={selectedProduct.sellerName || 'this shop'}
          backLabel={embedded ? `${selectedProduct.sellerName || 'Shop'}` : 'Store'}
          cartCount={cart.reduce((n, i) => n + i.quantity, 0)}
          onOpenCart={() => setShowCart(true)}
          onAddToCart={addToCart}
          onBuyNow={async (p, v, q) => { await startStoreCheckout(p.sellerId, [{ product: p, variantId: v, quantity: q || 1 }]); }}
          onOpenProduct={openProduct}
          onBack={route.close}
        />
      )}

      {/* ── ORDER SUCCESS TOAST ─────────────────────────────────── */}
      <AnimatePresence>
        {orderSuccess && (
          <motion.div
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 40 }}
            className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[400] px-6 py-4 bg-green-500/20 border border-green-500/30 rounded-2xl flex items-center gap-3 shadow-2xl backdrop-blur-xl"
          >
            <CheckCircle2 size={20} className="text-green-400" />
            <div>
              <p className="text-[11px] font-black uppercase tracking-widest text-green-400">Order placed!</p>
              <p className="text-[9px] text-white/30">You'll receive a confirmation shortly.</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default StorePageView;
