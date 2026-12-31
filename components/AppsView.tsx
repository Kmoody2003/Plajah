import React, { useState, useEffect } from 'react';
import { WebApp, UserProfile, AppReview } from '../types';
import PageHeader from './PageHeader';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Plus, 
  Search, 
  Star, 
  Download, 
  Play, 
  ChevronLeft, 
  Info, 
  MessageSquare, 
  Globe, 
  Cpu, 
  Tag, 
  Calendar, 
  User,
  ExternalLink,
  Shield,
  ArrowRight,
  Monitor,
  Smartphone,
  X,
  Share2,
  Box,
  Sparkles,
  ScrollText,
  Boxes,
  RefreshCw,
  Grid3x3,
  BookOpen,
  MonitorPlay,
  LayoutPanelTop,
  Disc,
  Factory,
  Gamepad2,
  Clapperboard,
} from 'lucide-react';
import { openShowStudio } from '../services/slideshow/showStudioBus';
import { fetchGlobalApps, fetchUserApps, saveWebApp, fetchAppReviews, submitAppReview, updateAppStats } from '../services/backendService';
import { ERA_CLASH_WEB_APP } from '../packages/first-party-games/games/era-clash/registry';
import Logo from './Logo';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { FLUX_SCENES } from '../services/fabula/fluxNode';
import { CANVAS_BRAND, MUSIC_ENGINE_BRAND } from '../services/tela/telaBrand';

interface AppsViewProps {
  onBack: () => void;
  currentUser: UserProfile | null;
  initialAppId?: string;
  onSelectApp?: (app: WebApp) => void;
  onNavigate?: (view: string) => void;
}

const AppsView: React.FC<AppsViewProps> = ({ onBack, currentUser, initialAppId, onSelectApp, onNavigate }) => {
  const [apps, setApps] = useState<WebApp[]>([]);
  const [selectedApp, setSelectedApp] = useState<WebApp | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [reviews, setReviews] = useState<AppReview[]>([]);
  const [activeTab, setActiveTab] = useState<'DISCOVER' | 'MY_APPS'>('DISCOVER');

  // New App Form State
  const [newApp, setNewApp] = useState({
    title: '',
    description: '',
    url: '',
    thumbnailUrl: '',
    developerName: '',
    category: 'Productivity',
    size: '1.2 MB'
  });

  useEffect(() => {
    loadApps();
  }, [activeTab]);

  const loadApps = async () => {
    setLoading(true);
    try {
      if (activeTab === 'DISCOVER') {
        const data = await fetchGlobalApps();
        setApps(data);
      } else if (currentUser) {
        const data = await fetchUserApps(currentUser.uid);
        setApps(data);
      }
    } catch (error) {
      console.error("Failed to load apps:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedApp) {
      loadReviews(selectedApp.id);
      // Increment views/clicks?
    }
  }, [selectedApp]);

  const loadReviews = async (appId: string) => {
    const data = await fetchAppReviews(appId);
    setReviews(data);
  };

  const handleAddApp = async () => {
    if (!currentUser) return;
    if (!newApp.title || !newApp.url || !newApp.thumbnailUrl) {
      alert("Please fill in required fields: Title, URL, and Thumbnail");
      return;
    }

    try {
      const appData: Partial<WebApp> = {
        title: newApp.title,
        description: newApp.description,
        url: newApp.url,
        thumbnailUrl: newApp.thumbnailUrl,
        developerName: newApp.developerName || currentUser.displayName,
        category: newApp.category,
        size: newApp.size,
        ownerId: currentUser.uid,
        isGlobalArchive: true,
        screenshots: [newApp.thumbnailUrl], // Use thumb as first screenshot
        rating: 5,
        reviewCount: 0,
        installCount: 0,
        timestamp: Date.now()
      };

      await saveWebApp(appData);
      setShowAddModal(false);
      loadApps();
      setNewApp({ title: '', description: '', url: '', thumbnailUrl: '', developerName: '', category: 'Productivity', size: '1.2 MB' });
    } catch (error) {
      console.error("Failed to add app:", error);
      alert("Error adding app. Please check console.");
    }
  };

  const handleInstall = async (app: WebApp) => {
    // Simulate install
    alert(`Installing ${app.title}...`);
    await updateAppStats(app.id, 'installCount');
    // Refresh apps
    loadApps();
  };

  const handleRun = (app: WebApp) => {
    setSelectedApp(app);
    setIsPlaying(true);
  };

  const filteredApps = apps.filter(app => 
    app.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
    app.developerName.toLowerCase().includes(searchQuery.toLowerCase()) ||
    app.category.toLowerCase().includes(searchQuery.toLowerCase())
  );

  if (isPlaying && selectedApp) {
    return (
      <div className="fixed inset-0 z-[200] bg-black flex flex-col">
        <header className="h-16 bg-black/80 backdrop-blur-xl border-b border-white/10 flex items-center justify-between px-6 shrink-0">
          <div className="flex items-center gap-4">
            <button 
              onClick={() => setIsPlaying(false)}
              className="p-2 hover:bg-white/10 rounded-full transition-all text-white/60 hover:text-white"
            >
              <ChevronLeft size={24} />
            </button>
            <div className="flex items-center gap-3">
              <img src={selectedApp.thumbnailUrl || null} className="w-8 h-8 rounded-lg object-cover" alt="" />
              <div>
                <h3 className="text-sm font-black uppercase tracking-widest">{selectedApp.title}</h3>
                <p className="text-[10px] text-white/40 font-bold uppercase tracking-tighter">Running in Plajah Bridge</p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <button 
              onClick={async () => {
                if (Capacitor.isNativePlatform()) {
                  await Browser.open({ url: selectedApp.url, windowName: '_self', presentationStyle: 'fullscreen' });
                } else {
                  window.open(selectedApp.url, '_blank', 'width=1200,height=800');
                }
                setIsPlaying(false);
              }}
              className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 rounded-full transition-all text-[10px] font-black uppercase tracking-widest border border-white/10"
              title="Open full browser experience to save logins and third-party cookies"
            >
              <ExternalLink size={14} />
              Open Full Browser
            </button>
            <div className="flex items-center gap-2 px-3 py-1 bg-green-500/20 rounded-full border border-green-500/30">
              <div className="w-2 h-2 bg-green-500 rounded-full" />
              <span className="text-[10px] font-black text-green-500 uppercase">Live Session</span>
            </div>
            <button className="p-2 text-white/40 hover:text-white">
              <X size={20} onClick={() => setIsPlaying(false)} />
            </button>
          </div>
        </header>

        <div className="flex-1 relative bg-[#0a0a0a]">
          <iframe 
            src={selectedApp.url} 
            className="w-full h-full border-none"
            title={selectedApp.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col h-full bg-theme overflow-hidden">
      <header className="p-8 lg:p-16 pb-8 border-b border-white/5 space-y-8">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-8">
          <div>
            <div className="flex items-center gap-3 mb-4">
              <div className="p-2 py-1 bg-small-orange rounded-md text-[10px] font-black uppercase tracking-widest text-white">App Store</div>
              <PageHeader textClassName="text-6xl md:text-[12rem] font-black uppercase tracking-tighter text-white leading-[0.8] italic select-none">Plajah Web Apps</PageHeader>
            </div>
            <p className="text-white/40 font-bold uppercase tracking-[0.2em] text-xs max-w-xl">
              A global library of community-built web experiences. Install natively or run instantly in the Plajah Bridge.
            </p>
          </div>

          <div className="flex items-center gap-4">
            <button 
              onClick={() => setShowAddModal(true)}
              className="px-8 py-4 bg-white text-black rounded-2xl font-black uppercase tracking-widest text-xs shadow-2xl hover:scale-105 transition-all flex items-center gap-3"
            >
              <Plus size={18} /> Add Your App
            </button>
            <button 
              onClick={onBack}
              className="p-5 bg-white/5 rounded-2xl text-white/40 hover:text-white transition-all"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        <div className="flex flex-col md:flex-row items-center justify-between gap-6 pt-8">
          <div className="flex items-center gap-8">
            <button 
              onClick={() => setActiveTab('DISCOVER')}
              className={`text-sm font-black uppercase tracking-[0.3em] pb-4 border-b-2 transition-all ${activeTab === 'DISCOVER' ? 'text-white border-white' : 'text-white/20 border-transparent hover:text-white/40'}`}
            >
              Discover
            </button>
            <button 
              onClick={() => setActiveTab('MY_APPS')}
              className={`text-sm font-black uppercase tracking-[0.3em] pb-4 border-b-2 transition-all ${activeTab === 'MY_APPS' ? 'text-white border-white' : 'text-white/20 border-transparent hover:text-white/40'}`}
            >
              My Apps
            </button>
          </div>

          <div className="relative w-full md:w-96">
            <Search className="absolute left-6 top-1/2 -translate-y-1/2 text-white/20" size={18} />
            <input 
              type="text"
              placeholder="Search apps, tools, games..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-white/5 border border-white/10 rounded-full py-4 pl-16 pr-6 text-sm outline-none focus:ring-2 ring-small-orange/50 text-white placeholder:text-white/20"
            />
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-8 lg:p-16 custom-scrollbar">
        <AnimatePresence mode="wait">
          {selectedApp ? (
            <motion.div 
              key="app-detail"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="max-w-6xl mx-auto"
            >
              <button 
                onClick={() => setSelectedApp(null)}
                className="flex items-center gap-3 text-white/40 hover:text-white transition-all mb-12 uppercase font-black text-[10px] tracking-widest"
              >
                <ChevronLeft size={16} /> Back to Catalog
              </button>

              <div className="flex flex-col lg:flex-row gap-16">
                {/* Hero Info */}
                <div className="flex-1 space-y-12">
                  <div className="flex gap-10">
                    <div className="w-48 h-48 rounded-[3rem] bg-gradient-to-br from-white/10 to-white/5 border border-white/10 p-1 shadow-2xl overflow-hidden shrink-0">
                      <img src={selectedApp.thumbnailUrl || null} className="w-full h-full object-cover rounded-[2.8rem]" alt="" />
                    </div>
                    <div className="flex-1 py-4">
                      <div className="flex items-center gap-3 mb-2">
                         <span className="px-3 py-1 bg-white/5 border border-white/10 rounded-full text-[9px] font-black uppercase tracking-widest text-small-orange">{selectedApp.category}</span>
                         <span className="text-[9px] font-bold text-white/20 uppercase tracking-widest">v{selectedApp.version || '1.0.0'}</span>
                      </div>
                      <h2 className="text-5xl lg:text-7xl font-display font-black tracking-tightest uppercase mb-4 leading-tight">{selectedApp.title}</h2>
                      <p className="text-lg font-bold text-white/40 uppercase tracking-wide mb-8">Developed by {selectedApp.developerName}</p>
                      
                      <div className="flex flex-wrap gap-4">
                        <button 
                          onClick={() => handleRun(selectedApp)}
                          className="px-10 py-5 bg-white text-black rounded-2xl font-black uppercase tracking-widest text-xs flex items-center gap-4 hover:bg-small-orange hover:text-white transition-all shadow-[0_0_50px_rgba(255,255,255,0.1)]"
                        >
                          <Play fill="currentColor" size={20} /> Open in Bridge
                        </button>
                        <button 
                          onClick={() => handleInstall(selectedApp)}
                          className="px-10 py-5 bg-white/5 border border-white/10 rounded-2xl font-black uppercase tracking-widest text-xs flex items-center gap-4 hover:bg-white/10 transition-all"
                        >
                          <Download size={20} /> Install App — {selectedApp.size}
                        </button>
                        <button className="p-5 bg-white/5 border border-white/10 rounded-2xl hover:bg-white/10 transition-all">
                          <Share2 size={20} />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Visuals */}
                  <div className="space-y-6">
                    <h4 className="text-[10px] font-black uppercase tracking-[0.3em] text-white/20">Experience Visuals</h4>
                    <div className="grid grid-cols-2 lg:grid-cols-3 gap-6">
                      {(selectedApp.screenshots || [selectedApp.thumbnailUrl]).map((shot, idx) => (
                        <div key={idx} className="aspect-video rounded-3xl overflow-hidden border border-white/5 bg-white/5">
                          <img src={shot || null} className="w-full h-full object-cover" alt="" />
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Description */}
                  <div className="space-y-6">
                    <h4 className="text-[10px] font-black uppercase tracking-[0.3em] text-white/20">About this Experience</h4>
                    <p className="text-xl text-white/60 leading-relaxed font-medium">
                      {selectedApp.description || "No description provided for this web application."}
                    </p>
                  </div>

                  {/* Reviews */}
                  <div className="pt-12 border-t border-white/10 space-y-10">
                    <div className="flex items-center justify-between">
                      <h4 className="text-[10px] font-black uppercase tracking-[0.3em] text-white/20">Reviews & Ratings</h4>
                      <div className="flex items-center gap-3">
                        <div className="flex text-small-orange">
                          {[1,2,3,4,5].map(star => <Star key={star} size={14} fill={star <= (selectedApp.rating || 5) ? "currentColor" : "none"} />)}
                        </div>
                        <span className="text-xl font-display font-black">{selectedApp.rating || "5.0"}</span>
                      </div>
                    </div>

                    <div className="grid gap-6">
                      {reviews.map(review => (
                        <div key={review.id} className="p-8 bg-white/5 border border-white/5 rounded-[2rem] space-y-4">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3">
                              <img src={review.userPhoto || null} className="w-10 h-10 rounded-full" alt="" />
                              <div>
                                <p className="text-[10px] font-black uppercase tracking-widest">{review.userName}</p>
                                <p className="text-[8px] text-white/20 font-bold uppercase">{new Date(review.timestamp).toLocaleDateString()}</p>
                              </div>
                            </div>
                            <div className="flex text-small-orange">
                              {[1,2,3,4,5].map(star => <Star key={star} size={10} fill={star <= review.rating ? "currentColor" : "none"} />)}
                            </div>
                          </div>
                          <p className="text-sm text-white/60 leading-relaxed">{review.comment}</p>
                        </div>
                      ))}
                      {reviews.length === 0 && (
                        <div className="py-20 text-center border-2 border-dashed border-white/5 rounded-[2.5rem]">
                           <MessageSquare size={32} className="mx-auto mb-4 text-white/10" />
                           <p className="text-[10px] font-black uppercase tracking-widest text-white/20">No reviews yet. Be the first to share your experience!</p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Sidebar Specs */}
                <div className="lg:w-80 space-y-8">
                  <div className="p-8 bg-white/5 rounded-[2.5rem] border border-white/10 space-y-8">
                    <h5 className="text-[10px] font-black uppercase tracking-widest">Information</h5>
                    
                    <div className="space-y-6">
                      <div className="flex items-start gap-4">
                        <User size={16} className="text-small-orange" />
                        <div>
                          <p className="text-[8px] font-black text-white/20 uppercase mb-1">Developer</p>
                          <p className="text-xs font-black uppercase tracking-wide">{selectedApp.developerName}</p>
                        </div>
                      </div>

                      <div className="flex items-start gap-4">
                        <Cpu size={16} className="text-small-orange" />
                        <div>
                          <p className="text-[8px] font-black text-white/20 uppercase mb-1">Compatibility</p>
                          <p className="text-xs font-black uppercase tracking-wide">Plajah Browser v2.0+</p>
                        </div>
                      </div>

                      <div className="flex items-start gap-4">
                        <Tag size={16} className="text-small-orange" />
                        <div>
                          <p className="text-[8px] font-black text-white/20 uppercase mb-1">Category</p>
                          <p className="text-xs font-black uppercase tracking-wide">{selectedApp.category}</p>
                        </div>
                      </div>

                      <div className="flex items-start gap-4">
                        <Globe size={16} className="text-small-orange" />
                        <div>
                          <p className="text-[8px] font-black text-white/20 uppercase mb-1">Architecture</p>
                          <p className="text-xs font-black uppercase tracking-wide">Web Native</p>
                        </div>
                      </div>

                      <div className="flex items-start gap-4">
                        <Shield size={16} className="text-small-orange" />
                        <div>
                          <p className="text-[8px] font-black text-white/20 uppercase mb-1">Security</p>
                          <p className="text-xs font-black uppercase tracking-wide">Plajah Verified</p>
                        </div>
                      </div>
                    </div>

                    <div className="pt-8 border-t border-white/10">
                      <p className="text-[8px] font-bold text-white/20 uppercase tracking-[0.2em] leading-relaxed">
                        By running this app, you agree to the Plajah Community Developer Guidelines.
                      </p>
                    </div>
                  </div>

                  <div className="p-8 bg-gradient-to-br from-small-orange/20 to-transparent rounded-[2.5rem] border border-small-orange/20">
                    <h5 className="text-[10px] font-black uppercase tracking-widest mb-4">Support Creator</h5>
                    <p className="text-[9px] text-white/40 uppercase font-black leading-loose mb-6">This app is free to use. Consider supporting the developer to unlock more features.</p>
                    <button className="w-full py-4 bg-small-orange text-white rounded-xl font-black uppercase tracking-widest text-[9px]">Send a Tip</button>
                  </div>
                </div>
              </div>
            </motion.div>
          ) : (
            <>
            {activeTab === 'DISCOVER' && ('era clash fighting'.includes(searchQuery.toLowerCase()) || searchQuery === '') && (
            <section className="px-8 lg:px-16 pt-8">
              <div className="flex items-center gap-3 mb-6">
                <Gamepad2 size={20} className="text-small-orange" />
                <h3 className="text-xl font-black uppercase tracking-tightest">Plajah Originals</h3>
              </div>
              <div
                onClick={() => setSelectedApp(ERA_CLASH_WEB_APP)}
                className="group cursor-pointer space-y-6 max-w-sm"
              >
                <div className="relative aspect-square rounded-[2.5rem] overflow-hidden border border-white/10 shadow-2xl transition-all group-hover:scale-105 group-hover:-translate-y-2" style={{ background: 'radial-gradient(60rem 30rem at 80% -20%, rgba(255,140,0,0.18), transparent 60%), linear-gradient(135deg, rgba(107,0,153,0.35), rgba(212,0,85,0.25) 55%, rgba(255,140,0,0.15))' }}>
                  {ERA_CLASH_WEB_APP.thumbnailUrl ? (
                    <img src={ERA_CLASH_WEB_APP.thumbnailUrl} className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110" alt={ERA_CLASH_WEB_APP.title} />
                  ) : (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-center p-8">
                      <Gamepad2 size={56} className="text-white drop-shadow-[0_0_24px_rgba(255,140,0,0.6)]" />
                      <p className="text-2xl font-black uppercase tracking-tighter italic text-white">Era Clash</p>
                    </div>
                  )}
                  <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-all flex flex-col items-center justify-center p-8 text-center backdrop-blur-sm">
                    <Play fill="white" size={48} className="mb-4 text-white scale-75 group-hover:scale-100 transition-all" />
                    <p className="text-[10px] font-black uppercase tracking-widest">Enter Bridge</p>
                  </div>
                  <div className="absolute top-6 left-6 flex items-center gap-2">
                    <span className="px-3 py-1 bg-black/40 backdrop-blur-md border border-white/10 rounded-full text-[8px] font-black uppercase tracking-widest text-white/80">Plajah Original</span>
                    <span className="px-3 py-1 bg-green-500/20 backdrop-blur-md border border-green-500/30 rounded-full text-[8px] font-black uppercase tracking-widest text-green-400">Live</span>
                  </div>
                </div>
                <div className="px-4">
                  <h3 className="text-2xl font-display font-black tracking-tight uppercase truncate">Era Clash</h3>
                  <p className="text-[10px] font-black uppercase tracking-[0.2em] text-white/20 mt-1">Plajah</p>
                </div>
              </div>
            </section>
            )}
            <motion.div 
              key="catalog"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-8 lg:gap-12"
            >
              {activeTab === 'DISCOVER' && FLUX_SCENES.filter(s => s.built && `${s.name} ${s.cat} ${s.line} flux pixels visualizer`.toLowerCase().includes(searchQuery.toLowerCase())).map(scene => (
                <button key={scene.id} className="text-left rounded-3xl border border-amber-300/20 bg-gradient-to-br from-teal-950 to-zinc-950 p-7 space-y-4 hover:border-amber-300/60"
                  onClick={() => window.dispatchEvent(new CustomEvent('OPEN_PLAJAH_PIXELS',{detail:{fluxScene:scene.id}}))}>
                  <Sparkles className="text-amber-200" size={36}/>
                  <span className="block text-xs uppercase tracking-widest text-amber-200/70">Flux · Visualizer preset</span>
                  <strong className="block text-xl text-white">{scene.name}</strong>
                  <span className="block text-sm text-white/60">{scene.line}</span>
                  <span className="block text-sm text-amber-100">Apply in Pixels →</span>
                </button>
              ))}
              {/* Native platform app — Plajah Pixels (audio-reactive visualizer) */}
              {activeTab === 'DISCOVER' && ('plajah pixels visualizer'.includes(searchQuery.toLowerCase()) || searchQuery === '') && (
                <div
                  key="native-plajah-pixels"
                  onClick={() => window.dispatchEvent(new CustomEvent('OPEN_PLAJAH_PIXELS', { detail: {} }))}
                  className="group cursor-pointer space-y-6"
                >
                  <div className="relative aspect-square rounded-[2.5rem] overflow-hidden border border-purple-400/20 shadow-2xl transition-all group-hover:scale-105 group-hover:-translate-y-2 bg-gradient-to-br from-purple-600/40 via-fuchsia-600/30 to-orange-500/30">
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-center p-8">
                      <Sparkles size={56} className="text-white drop-shadow-[0_0_24px_rgba(217,70,239,0.6)]" />
                      <p className="text-2xl font-black uppercase tracking-tighter italic text-white">Plajah Pixels</p>
                    </div>
                    <div className="absolute top-4 left-4 px-2.5 py-1 rounded-md bg-white/90 text-black text-[8px] font-black uppercase tracking-widest">Native</div>
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-all flex flex-col items-center justify-center backdrop-blur-sm">
                      <Play fill="white" size={48} className="mb-4 text-white scale-75 group-hover:scale-100 transition-transform" />
                      <p className="text-[10px] font-black uppercase tracking-widest">Launch Studio</p>
                    </div>
                  </div>
                  <div className="space-y-2 px-2">
                    <h3 className="text-lg font-black uppercase tracking-tight text-white truncate">Plajah Pixels</h3>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-white/30">Audio-reactive visual studio · Plajah</p>
                  </div>
                </div>
              )}

              {/* Native platform app — Plajah Build (electronics, CAD/BIM/Make, sewing & plush, biology, maker exchange) */}
              {activeTab === 'DISCOVER' && ('plajah build maker cad bim electronics circuit sewing plush pattern 3d print cnc laser biology engineering'.includes(searchQuery.toLowerCase()) || searchQuery === '') && (
                <div key="native-plajah-build" onClick={() => onNavigate?.('PLAJAH_BUILD')} className="group cursor-pointer space-y-6" data-testid="apps-plajah-build">
                  <div className="relative aspect-square rounded-[2.5rem] overflow-hidden border border-[#00DAF3]/25 shadow-2xl transition-all group-hover:scale-105 group-hover:-translate-y-2 bg-[#0A0A0D]">
                    <div className="absolute inset-0" style={{ background: 'linear-gradient(135deg, rgba(107,0,153,0.5), rgba(212,0,85,0.28) 55%, rgba(255,140,0,0.22))' }} />
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center p-6">
                      <Factory size={56} className="text-white drop-shadow-[0_0_24px_rgba(0,218,243,0.5)]" />
                      <p className="text-2xl font-black uppercase tracking-tighter italic text-white">Plajah Build</p>
                      <span className="text-[10px] font-bold uppercase tracking-widest text-[#00DAF3]">Design · check · make</span>
                    </div>
                    <div className="absolute top-4 left-4 px-2.5 py-1 rounded-md bg-white/90 text-black text-[8px] font-black uppercase tracking-widest">Native</div>
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-all flex flex-col items-center justify-center backdrop-blur-sm">
                      <Play fill="white" size={48} className="mb-4 text-white scale-75 group-hover:scale-100 transition-transform" />
                      <p className="text-[10px] font-black uppercase tracking-widest">Open</p>
                    </div>
                  </div>
                  <div className="space-y-2 px-2">
                    <h3 className="text-lg font-black uppercase tracking-tight text-white truncate">Plajah Build</h3>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-white/30">Electronics · CAD & BIM · sewing · makers</p>
                  </div>
                </div>
              )}

              {/* Native platform app — Teleprompter (also Plajah's teleprompting engine) */}
              {activeTab === 'DISCOVER' && ('teleprompter prompter script'.includes(searchQuery.toLowerCase()) || searchQuery === '') && (
                <div
                  key="native-teleprompter"
                  onClick={() => window.dispatchEvent(new CustomEvent('OPEN_TELEPROMPTER', { detail: {} }))}
                  className="group cursor-pointer space-y-6"
                >
                  <div className="relative aspect-square rounded-[2.5rem] overflow-hidden border border-orange-400/20 shadow-2xl transition-all group-hover:scale-105 group-hover:-translate-y-2 bg-gradient-to-br from-orange-600/40 via-amber-600/25 to-zinc-800/40">
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-center p-8">
                      <ScrollText size={56} className="text-white drop-shadow-[0_0_24px_rgba(255,140,0,0.55)]" />
                      <p className="text-2xl font-black uppercase tracking-tighter italic text-white">Teleprompter</p>
                    </div>
                    <div className="absolute top-4 left-4 px-2.5 py-1 rounded-md bg-white/90 text-black text-[8px] font-black uppercase tracking-widest">Native</div>
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-all flex flex-col items-center justify-center backdrop-blur-sm">
                      <Play fill="white" size={48} className="mb-4 text-white scale-75 group-hover:scale-100 transition-transform" />
                      <p className="text-[10px] font-black uppercase tracking-widest">Launch</p>
                    </div>
                  </div>
                  <div className="space-y-2 px-2">
                    <h3 className="text-lg font-black uppercase tracking-tight text-white truncate">Teleprompter</h3>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-white/30">Operator + talent prompter · Plajah</p>
                  </div>
                </div>
              )}

              {/* Native platform app — Spatial Mixer (Eclipsa / IAMF immersive audio) */}
              {activeTab === 'DISCOVER' && ('spatial mixer immersive audio eclipsa iamf 3d'.includes(searchQuery.toLowerCase()) || searchQuery === '') && (
                <div
                  key="native-spatial-mixer"
                  onClick={() => window.dispatchEvent(new CustomEvent('OPEN_SPATIAL_MIXER', { detail: {} }))}
                  className="group cursor-pointer space-y-6"
                >
                  <div className="relative aspect-square rounded-[2.5rem] overflow-hidden border border-teal-400/20 shadow-2xl transition-all group-hover:scale-105 group-hover:-translate-y-2 bg-gradient-to-br from-teal-500/30 via-emerald-600/20 to-[#FF8C00]/20">
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-center p-8">
                      <Boxes size={56} className="text-white drop-shadow-[0_0_24px_rgba(34,211,170,0.6)]" />
                      <p className="text-2xl font-black uppercase tracking-tighter italic text-white">Spatial Mixer</p>
                    </div>
                    <div className="absolute top-4 left-4 px-2.5 py-1 rounded-md bg-white/90 text-black text-[8px] font-black uppercase tracking-widest">Native</div>
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-all flex flex-col items-center justify-center backdrop-blur-sm">
                      <Play fill="white" size={48} className="mb-4 text-white scale-75 group-hover:scale-100 transition-transform" />
                      <p className="text-[10px] font-black uppercase tracking-widest">Launch</p>
                    </div>
                  </div>
                  <div className="space-y-2 px-2">
                    <h3 className="text-lg font-black uppercase tracking-tight text-white truncate">Spatial Mixer</h3>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-white/30">Eclipsa · IAMF immersive audio · Plajah</p>
                  </div>
                </div>
              )}

              {/* Native platform app — Lectio (Scripture reader + study; the Sacred Library) */}
              {activeTab === 'DISCOVER' && ('lectio bible scripture sacred library study verse church elevate'.includes(searchQuery.toLowerCase()) || searchQuery === '') && (
                <div
                  key="native-lectio"
                  onClick={() => window.dispatchEvent(new CustomEvent('OPEN_BIBLE', { detail: {} }))}
                  className="group cursor-pointer space-y-6"
                >
                  <div className="relative aspect-square rounded-[2.5rem] overflow-hidden border border-[#d4af37]/25 shadow-2xl transition-all group-hover:scale-105 group-hover:-translate-y-2 bg-gradient-to-br from-[#3b2f10]/70 via-[#1a1526]/60 to-[#08070c]">
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-center p-8">
                      <BookOpen size={56} className="text-[#d4af37] drop-shadow-[0_0_24px_rgba(212,175,55,0.5)]" />
                      <p className="text-2xl font-black uppercase tracking-tighter italic text-white">Plajah Verse</p>
                    </div>
                    <div className="absolute top-4 left-4 px-2.5 py-1 rounded-md bg-white/90 text-black text-[8px] font-black uppercase tracking-widest">Native</div>
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-all flex flex-col items-center justify-center backdrop-blur-sm">
                      <Play fill="white" size={48} className="mb-4 text-white scale-75 group-hover:scale-100 transition-transform" />
                      <p className="text-[10px] font-black uppercase tracking-widest">Read</p>
                    </div>
                  </div>
                  <div className="space-y-2 px-2">
                    <h3 className="text-lg font-black uppercase tracking-tight text-white truncate">Verse</h3>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-white/30">Scripture · Study · Free for everyone</p>
                  </div>
                </div>
              )}

              {/* Native platform app — Ambo (scripture presenter; keys the switcher) */}
              {activeTab === 'DISCOVER' && ('ambo presenter propresenter scripture slides church worship lyrics projection'.includes(searchQuery.toLowerCase()) || searchQuery === '') && (
                <div
                  key="native-ambo"
                  onClick={() => window.dispatchEvent(new CustomEvent('OPEN_AMBO', { detail: {} }))}
                  className="group cursor-pointer space-y-6"
                >
                  <div className="relative aspect-square rounded-[2.5rem] overflow-hidden border border-[#d4af37]/25 shadow-2xl transition-all group-hover:scale-105 group-hover:-translate-y-2 bg-gradient-to-br from-[#1a1526]/80 via-[#2a2010]/50 to-[#08070c]">
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-center p-8">
                      <MonitorPlay size={56} className="text-[#d4af37] drop-shadow-[0_0_24px_rgba(212,175,55,0.5)]" />
                      <p className="text-2xl font-black uppercase tracking-tighter italic text-white">Stage</p>
                    </div>
                    <div className="absolute top-4 left-4 px-2.5 py-1 rounded-md bg-white/90 text-black text-[8px] font-black uppercase tracking-widest">Native</div>
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-all flex flex-col items-center justify-center backdrop-blur-sm">
                      <Play fill="white" size={48} className="mb-4 text-white scale-75 group-hover:scale-100 transition-transform" />
                      <p className="text-[10px] font-black uppercase tracking-widest">Present</p>
                    </div>
                  </div>
                  <div className="space-y-2 px-2">
                    <h3 className="text-lg font-black uppercase tracking-tight text-white truncate">Stage</h3>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-white/30">Scripture presenter · keys the switcher</p>
                  </div>
                </div>
              )}

              {/* Native platform app — Cue Graphics (Long-form Audio/Video Transcript → Lower Thirds & Full-Page Alpha PNGs) */}
              {activeTab === 'DISCOVER' && ('cue graphics transcript scripture lower third full page png alpha audio video sermon stage fabula'.includes(searchQuery.toLowerCase()) || searchQuery === '') && (
                <div
                  key="native-transcript-graphics"
                  onClick={() => window.dispatchEvent(new CustomEvent('OPEN_TRANSCRIPT_GRAPHICS', { detail: {} }))}
                  className="group cursor-pointer space-y-6"
                >
                  <div className="relative aspect-square rounded-[2.5rem] overflow-hidden border border-[#d4af37]/30 shadow-2xl transition-all group-hover:scale-105 group-hover:-translate-y-2 bg-gradient-to-br from-[#2a123f]/90 via-[#4a1834]/55 to-[#221608]">
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-center p-8">
                      <LayoutPanelTop size={56} className="text-[#d4af37] drop-shadow-[0_0_24px_rgba(212,175,55,0.55)]" />
                      <p className="text-2xl font-black uppercase tracking-tighter italic text-white">Cue Graphics</p>
                    </div>
                    <div className="absolute top-4 left-4 px-2.5 py-1 rounded-md bg-white/90 text-black text-[8px] font-black uppercase tracking-widest">Native</div>
                    <div className="absolute bottom-4 right-4 px-2 py-0.5 rounded bg-black/60 border border-[#d4af37]/40 text-[#d4af37] text-[8px] font-black uppercase tracking-widest">PNG Alpha</div>
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-all flex flex-col items-center justify-center backdrop-blur-sm">
                      <Play fill="white" size={48} className="mb-4 text-white scale-75 group-hover:scale-100 transition-transform" />
                      <p className="text-[10px] font-black uppercase tracking-widest">Transcribe &amp; Render</p>
                    </div>
                  </div>
                  <div className="space-y-2 px-2">
                    <h3 className="text-lg font-black uppercase tracking-tight text-white truncate">Cue Graphics</h3>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-white/30">Transcript → Scripture &amp; Lower Thirds · Alpha PNG</p>
                  </div>
                </div>
              )}

              {/* Native platform app — Media Converter (browser-lite audio/image/video) */}
              {activeTab === 'DISCOVER' && ('media converter audio video image transcode'.includes(searchQuery.toLowerCase()) || searchQuery === '') && (
                <div
                  key="native-media-converter"
                  onClick={() => window.dispatchEvent(new CustomEvent('OPEN_MEDIA_CONVERTER', { detail: {} }))}
                  className="group cursor-pointer space-y-6"
                >
                  <div className="relative aspect-square rounded-[2.5rem] overflow-hidden border border-amber-400/20 shadow-2xl transition-all group-hover:scale-105 group-hover:-translate-y-2 bg-gradient-to-br from-amber-600/40 via-orange-600/30 to-yellow-500/20">
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-center p-8">
                      <RefreshCw size={56} className="text-white drop-shadow-[0_0_24px_rgba(255,165,0,0.55)]" />
                      <p className="text-2xl font-black uppercase tracking-tighter italic text-white">Media Converter</p>
                    </div>
                    <div className="absolute top-4 left-4 px-2.5 py-1 rounded-md bg-white/90 text-black text-[8px] font-black uppercase tracking-widest">Native</div>
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-all flex flex-col items-center justify-center backdrop-blur-sm">
                      <Play fill="white" size={48} className="mb-4 text-white scale-75 group-hover:scale-100 transition-transform" />
                      <p className="text-[10px] font-black uppercase tracking-widest">Convert</p>
                    </div>
                  </div>
                  <div className="space-y-2 px-2">
                    <h3 className="text-lg font-black uppercase tracking-tight text-white truncate">Media Converter</h3>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-white/30">Audio · Image · Video · runs in-browser</p>
                  </div>
                </div>
              )}

              {/* Native platform app — Slideshow (Themed Shows studio, mounted app-wide in App.tsx) */}
              {activeTab === 'DISCOVER' && ('slideshow slide show themed shows photos memories back yard mesa lights lantern'.includes(searchQuery.toLowerCase()) || searchQuery === '') && (
                <div
                  key="native-slideshow"
                  onClick={() => openShowStudio({ source: 'apps', returnLabel: 'Apps' }).catch(() => alert('The slideshow maker is not available here yet.'))}
                  className="group cursor-pointer space-y-6"
                >
                  <div className="relative aspect-square rounded-[2.5rem] overflow-hidden border border-fuchsia-400/25 shadow-2xl transition-all group-hover:scale-105 group-hover:-translate-y-2 bg-[#0A0A0D]">
                    <div className="absolute inset-0" style={{ background: 'linear-gradient(135deg, rgba(107,0,153,0.38), rgba(212,0,85,0.26) 55%, rgba(255,140,0,0.2))' }} />
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-center p-8">
                      <Clapperboard size={56} className="text-white drop-shadow-[0_0_24px_rgba(212,0,85,0.55)]" />
                      <p className="text-2xl font-black uppercase tracking-tighter italic text-white">Slideshow</p>
                    </div>
                    <div className="absolute top-4 left-4 px-2.5 py-1 rounded-md bg-white/90 text-black text-[8px] font-black uppercase tracking-widest">Native</div>
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-all flex flex-col items-center justify-center backdrop-blur-sm">
                      <Play fill="white" size={48} className="mb-4 text-white scale-75 group-hover:scale-100 transition-transform" />
                      <p className="text-[10px] font-black uppercase tracking-widest">Make a show</p>
                    </div>
                  </div>
                  <div className="space-y-2 px-2">
                    <h3 className="text-lg font-black uppercase tracking-tight text-white truncate">Slideshow</h3>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-white/30">Themed shows from your photos · music · share</p>
                  </div>
                </div>
              )}

              {/* Native platform app — Tela (unified document canvas) */}
              {activeTab === 'DISCOVER' && ('tela document canvas word processor spreadsheet form database design writer grid'.includes(searchQuery.toLowerCase()) || searchQuery === '') && (
                <div
                  key="native-tela"
                  onClick={() => window.dispatchEvent(new CustomEvent('plajah:openTela', { detail: {} }))}
                  className="group cursor-pointer space-y-6"
                >
                  <div className="relative aspect-square rounded-[2.5rem] overflow-hidden border border-[#00DAF3]/25 shadow-2xl transition-all group-hover:scale-105 group-hover:-translate-y-2 bg-[#0A0A0D]">
                    <div className="absolute inset-0" style={{ background: 'linear-gradient(135deg, rgba(107,0,153,0.30), rgba(0,218,243,0.18) 55%, rgba(255,140,0,0.15))' }} />
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-center p-8">
                      <LayoutPanelTop size={56} className="text-[#00DAF3] drop-shadow-[0_0_24px_rgba(0,218,243,0.5)]" />
                      <p className="text-2xl font-black uppercase tracking-tighter italic text-white">{CANVAS_BRAND}</p>
                    </div>
                    <div className="absolute top-4 left-4 px-2.5 py-1 rounded-md bg-white/90 text-black text-[8px] font-black uppercase tracking-widest">Native</div>
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-all flex flex-col items-center justify-center backdrop-blur-sm">
                      <Play fill="white" size={48} className="mb-4 text-white scale-75 group-hover:scale-100 transition-transform" />
                      <p className="text-[10px] font-black uppercase tracking-widest">Open canvas</p>
                    </div>
                  </div>
                  <div className="space-y-2 px-2">
                    <h3 className="text-lg font-black uppercase tracking-tight text-white truncate">{CANVAS_BRAND}</h3>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-white/30">Docs · sheets · forms · design · one canvas</p>
                  </div>
                </div>
              )}

              {/* First-party prototype — Pew Pew (admin-only, live-action shooter feel test) */}
              {activeTab === 'DISCOVER' && (currentUser?.role === 'admin' || currentUser?.role === 'staff' || currentUser?.email === 'kmoody2003@gmail.com') && ('pew pew live action shooter ar laser tag'.includes(searchQuery.toLowerCase()) || searchQuery === '') && (
                <div
                  key="native-pew-pew"
                  onClick={() => window.open('/pewpew/', '_blank', 'noopener')}
                  className="group cursor-pointer space-y-6"
                >
                  <div className="relative aspect-square rounded-[2.5rem] overflow-hidden border border-orange-400/25 shadow-2xl transition-all group-hover:scale-105 group-hover:-translate-y-2 bg-[#0A0A0D]">
                    <div className="absolute inset-0" style={{ background: 'linear-gradient(135deg, rgba(107,0,153,0.35), rgba(212,0,85,0.25) 55%, rgba(255,140,0,0.18))' }} />
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-center p-8">
                      <Smartphone size={56} className="text-[#FF8C00] drop-shadow-[0_0_24px_rgba(255,140,0,0.5)]" />
                      <p className="text-2xl font-black uppercase tracking-tighter italic text-white">Pew Pew</p>
                    </div>
                    <div className="absolute top-4 left-4 px-2.5 py-1 rounded-md bg-white/90 text-black text-[8px] font-black uppercase tracking-widest">Prototype</div>
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-all flex flex-col items-center justify-center backdrop-blur-sm">
                      <Play fill="white" size={48} className="mb-4 text-white scale-75 group-hover:scale-100 transition-transform" />
                      <p className="text-[10px] font-black uppercase tracking-widest">Open on phone</p>
                    </div>
                  </div>
                  <div className="space-y-2 px-2">
                    <h3 className="text-lg font-black uppercase tracking-tight text-white truncate">Pew Pew</h3>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-white/30">Live-action shooter · admin test · /pewpew</p>
                  </div>
                </div>
              )}

              {/* First-party prototype — Project Firstlight (admin-only, 3D American Football Passing Lab) */}
              {activeTab === 'DISCOVER' && (currentUser?.role === 'admin' || currentUser?.role === 'staff' || currentUser?.email === 'kmoody2003@gmail.com' || import.meta.env.DEV) && ('project firstlight football passing sports 3d gridiron nfl'.includes(searchQuery.toLowerCase()) || searchQuery === '') && (
                <div
                  key="native-firstlight"
                  onClick={() => {
                    if (onNavigate) onNavigate('PROJECT_FIRSTLIGHT');
                    window.dispatchEvent(new CustomEvent('plajah:openFirstlight', { detail: {} }));
                  }}
                  className="group cursor-pointer space-y-6"
                >
                  <div className="relative aspect-square rounded-[2.5rem] overflow-hidden border border-[#FF8C00]/30 shadow-2xl transition-all group-hover:scale-105 group-hover:-translate-y-2 bg-[#0A0A0D]">
                    <div className="absolute inset-0" style={{ background: 'linear-gradient(135deg, rgba(107,0,153,0.45), rgba(212,0,85,0.30) 50%, rgba(255,140,0,0.22))' }} />
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center p-6">
                      <Logo size={60} />
                      <p className="text-xl font-black uppercase tracking-tight text-white mt-1">Firstlight</p>
                      <span className="text-[10px] font-bold uppercase tracking-widest text-[#00DAF3]">3D Football Lab</span>
                    </div>
                    <div className="absolute top-4 left-4 px-2.5 py-1 rounded-md bg-gradient-to-r from-[#FF8C00] to-[#D40055] text-white text-[8px] font-black uppercase tracking-widest shadow-md">Admin Only</div>
                    <div className="absolute top-4 right-4 px-2 py-0.5 rounded-full bg-black/60 border border-white/20 text-[#00DAF3] text-[8px] font-bold">3D WebGL</div>
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-all flex flex-col items-center justify-center backdrop-blur-sm">
                      <Play fill="white" size={48} className="mb-3 text-white scale-75 group-hover:scale-100 transition-transform" />
                      <p className="text-[10px] font-black uppercase tracking-widest text-white">Enter Passing Lab</p>
                    </div>
                  </div>
                  <div className="space-y-2 px-2">
                    <div className="flex items-center justify-between">
                      <h3 className="text-lg font-black uppercase tracking-tight text-white truncate">Project Firstlight</h3>
                      <span className="text-[9px] font-bold text-[#FF8C00] bg-orange-500/10 px-2 py-0.5 rounded-full border border-orange-500/20">Alpha</span>
                    </div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-white/40">3D American Football Passing Lab · Admin Preview</p>
                  </div>
                </div>
              )}

              {/* First-party prototype — Kith Party: Kart Racing & World Exploration (admin-only) */}
              {activeTab === 'DISCOVER' && (currentUser?.role === 'admin' || currentUser?.role === 'staff' || currentUser?.email === 'kmoody2003@gmail.com' || import.meta.env.DEV) && ('kith party kart racing 3d exploration circuit games'.includes(searchQuery.toLowerCase()) || searchQuery === '') && (
                <div
                  key="native-kith-party"
                  onClick={() => {
                    window.open('http://127.0.0.1:3188/', '_blank', 'noopener');
                  }}
                  className="group cursor-pointer space-y-6"
                >
                  <div className="relative aspect-square rounded-[2.5rem] overflow-hidden border border-[#FF8C00]/30 shadow-2xl transition-all group-hover:scale-105 group-hover:-translate-y-2 bg-[#0A0A0D]">
                    <div className="absolute inset-0" style={{ background: 'radial-gradient(circle at 30% 20%, rgba(255,140,0,0.4), transparent 70%), linear-gradient(135deg, #4a0e68 0%, #a01d68 50%, #ea6324 100%)' }} />
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center p-6">
                      <span className="text-5xl drop-shadow-[0_4px_20px_rgba(255,140,0,0.6)]">🏎️</span>
                      <p className="text-xl font-black uppercase tracking-tight text-white mt-1">Kith Party</p>
                      <span className="text-[10px] font-bold uppercase tracking-widest text-[#00DAF3]">3D Kart Racing</span>
                    </div>
                    <div className="absolute top-4 left-4 px-2.5 py-1 rounded-md bg-gradient-to-r from-[#FF8C00] to-[#D40055] text-white text-[8px] font-black uppercase tracking-widest shadow-md">Admin Only</div>
                    <div className="absolute top-4 right-4 px-2 py-0.5 rounded-full bg-black/60 border border-white/20 text-[#00DAF3] text-[8px] font-bold">Port 3188</div>
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-all flex flex-col items-center justify-center backdrop-blur-sm">
                      <Play fill="white" size={48} className="mb-3 text-white scale-75 group-hover:scale-100 transition-transform" />
                      <p className="text-[10px] font-black uppercase tracking-widest text-white">Launch Kart Racer</p>
                    </div>
                  </div>
                  <div className="space-y-2 px-2">
                    <div className="flex items-center justify-between">
                      <h3 className="text-lg font-black uppercase tracking-tight text-white truncate">Kith Party</h3>
                      <span className="text-[9px] font-bold text-[#FF8C00] bg-orange-500/10 px-2 py-0.5 rounded-full border border-orange-500/20">Prototype</span>
                    </div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-white/40">3D Kart Racing & World Exploration · Admin Link</p>
                  </div>
                </div>
              )}

              {/* Native platform app — Melos Beats (the Chora DAW room: pads + step sequencer) */}
              {activeTab === 'DISCOVER' && ('melos beats daw drum machine step sequencer maschine groove sampler dawproject'.includes(searchQuery.toLowerCase()) || searchQuery === '') && (
                <div
                  key="native-melos-beats"
                  onClick={() => window.dispatchEvent(new CustomEvent('OPEN_MELOS_BEATS', { detail: {} }))}
                  className="group cursor-pointer space-y-6"
                >
                  <div className="relative aspect-square rounded-[2.5rem] overflow-hidden border border-orange-400/20 shadow-2xl transition-all group-hover:scale-105 group-hover:-translate-y-2 bg-[#0A0A0D]">
                    <div className="absolute inset-0 bg-gradient-to-br from-[#6B0099]/25 via-transparent to-[#FF8C00]/15" />
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-center p-8">
                      <Grid3x3 size={56} className="text-[#FF8C00] drop-shadow-[0_0_24px_rgba(255,140,0,0.5)]" />
                      <p className="text-2xl font-black uppercase tracking-tighter italic text-white">Beats</p>
                    </div>
                    <div className="absolute top-4 left-4 px-2.5 py-1 rounded-md bg-white/90 text-black text-[8px] font-black uppercase tracking-widest">Native</div>
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-all flex flex-col items-center justify-center backdrop-blur-sm">
                      <Play fill="white" size={48} className="mb-4 text-white scale-75 group-hover:scale-100 transition-transform" />
                      <p className="text-[10px] font-black uppercase tracking-widest">Make a beat</p>
                    </div>
                  </div>
                  <div className="space-y-2 px-2">
                    <h3 className="text-lg font-black uppercase tracking-tight text-white truncate">{MUSIC_ENGINE_BRAND} Studio</h3>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-white/30">Pads · step sequencer · .dawproject</p>
                  </div>
                </div>
              )}

              {/* Native platform app — DJ Console (Traktor-class decks + streamer switcher, Chora-native) */}
              {activeTab === 'DISCOVER' && ('dj console decks mixer traktor turntable crossfader beatmatch scratch mix stream broadcast'.includes(searchQuery.toLowerCase()) || searchQuery === '') && (
                <div
                  key="native-dj-console"
                  onClick={() => window.dispatchEvent(new CustomEvent('OPEN_DJ_CONSOLE', { detail: {} }))}
                  className="group cursor-pointer space-y-6"
                >
                  <div className="relative aspect-square rounded-[2.5rem] overflow-hidden border border-[#00DAF3]/20 shadow-2xl transition-all group-hover:scale-105 group-hover:-translate-y-2 bg-[#0A0A0D]">
                    <div className="absolute inset-0 bg-gradient-to-br from-[#00DAF3]/20 via-transparent to-[#D40055]/20" />
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-center p-8">
                      <Disc size={56} className="text-[#00DAF3] drop-shadow-[0_0_24px_rgba(0,218,243,0.5)]" />
                      <p className="text-2xl font-black uppercase tracking-tighter italic text-white">DJ</p>
                    </div>
                    <div className="absolute top-4 left-4 px-2.5 py-1 rounded-md bg-white/90 text-black text-[8px] font-black uppercase tracking-widest">Native</div>
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-all flex flex-col items-center justify-center backdrop-blur-sm">
                      <Play fill="white" size={48} className="mb-4 text-white scale-75 group-hover:scale-100 transition-transform" />
                      <p className="text-[10px] font-black uppercase tracking-widest">Rock a set</p>
                    </div>
                  </div>
                  <div className="space-y-2 px-2">
                    <h3 className="text-lg font-black uppercase tracking-tight text-white truncate">DJ Console</h3>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-white/30">Decks · streamer switcher · Pixels</p>
                  </div>
                </div>
              )}
              {filteredApps.map((app) => (
                <div 
                  key={app.id}
                  onClick={() => setSelectedApp(app)}
                  className="group cursor-pointer space-y-6"
                >
                  <div className="relative aspect-square rounded-[2.5rem] overflow-hidden bg-white/5 border border-white/5 shadow-2xl transition-all group-hover:scale-105 group-hover:-translate-y-2">
                    <img src={app.thumbnailUrl || null} className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110" alt={app.title} />
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-all flex flex-col items-center justify-center p-8 text-center backdrop-blur-sm">
                       <Play fill="white" size={48} className="mb-4 text-white scale-75 group-hover:scale-100 transition-transform" />
                       <p className="text-[10px] font-black uppercase tracking-widest">Enter Bridge</p>
                    </div>
                    
                    <div className="absolute top-6 left-6 px-3 py-1 bg-black/40 backdrop-blur-md border border-white/10 rounded-full flex items-center gap-2">
                      <div className="w-1.5 h-1.5 bg-green-500 rounded-full" />
                      <span className="text-[8px] font-black uppercase tracking-widest text-white/80">{app.category}</span>
                    </div>

                    <div className="absolute bottom-6 left-6 right-6 translate-y-4 opacity-0 group-hover:translate-y-0 group-hover:opacity-100 transition-all">
                      <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest text-white bg-black/40 backdrop-blur-md px-4 py-3 rounded-xl border border-white/10">
                        <span>{app.size}</span>
                        <div className="flex items-center gap-1 text-small-orange">
                          <Star size={10} fill="currentColor" />
                          <span>{app.rating || "5.0"}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="px-4">
                    <h3 className="text-2xl font-display font-black tracking-tight uppercase truncate">{app.title}</h3>
                    <p className="text-[10px] font-black uppercase tracking-[0.2em] text-white/20 mt-1">{app.developerName}</p>
                  </div>
                </div>
              ))}

              {filteredApps.length === 0 && !loading && (
                <div className="col-span-full py-40 text-center space-y-6 opacity-20">
                  <Box size={64} className="mx-auto" />
                  <p className="text-sm font-black uppercase tracking-[0.4em]">No applications detected in this archival segment.</p>
                </div>
              )}

              {loading && (
                <div className="col-span-full py-40 text-center">
                  <Logo size={48} className="mx-auto mb-6" />
                  <p className="text-[10px] font-black uppercase tracking-widest">Syncing Cloud App Index...</p>
                </div>
              )}
            </motion.div>
            </>
          )}
        </AnimatePresence>
      </div>

      {/* Add App Modal */}
      <AnimatePresence>
        {showAddModal && (
          <div className="fixed inset-0 z-[500] flex items-center justify-center p-6 bg-black/95 backdrop-blur-2xl">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-[#0a0a0a] border border-white/10 rounded-[3rem] w-full max-w-2xl overflow-hidden shadow-3xl"
            >
              <div className="p-12 space-y-10">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-4xl font-display font-black uppercase tracking-tight">Deploy Web App</h2>
                    <p className="text-[10px] font-black text-white/20 uppercase tracking-[0.2em] mt-2">Add your experience to the global archival library</p>
                  </div>
                  <button onClick={() => setShowAddModal(false)} className="p-4 bg-white/5 rounded-full text-white/40 hover:text-white">
                    <X size={24} />
                  </button>
                </div>

                <div className="grid gap-8">
                  <div className="space-y-3">
                    <label className="text-[10px] font-black uppercase tracking-widest text-white/40 ml-4">App Identity (Title)</label>
                    <input 
                      type="text"
                      placeholder="e.g., Solar System Explorer"
                      value={newApp.title}
                      onChange={(e) => setNewApp({...newApp, title: e.target.value})}
                      className="w-full bg-white/5 border border-white/10 rounded-[1.5rem] p-6 text-sm outline-none focus:ring-2 ring-small-orange"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-8">
                    <div className="space-y-3">
                      <label className="text-[10px] font-black uppercase tracking-widest text-white/40 ml-4">Access URL</label>
                      <input 
                        type="text"
                        placeholder="https://yourapp.dom"
                        value={newApp.url}
                        onChange={(e) => setNewApp({...newApp, url: e.target.value})}
                        className="w-full bg-white/5 border border-white/10 rounded-[1.5rem] p-6 text-sm outline-none focus:ring-2 ring-small-orange"
                      />
                    </div>
                    <div className="space-y-3">
                      <label className="text-[10px] font-black uppercase tracking-widest text-white/40 ml-4">Cover Art URL</label>
                      <input 
                        type="text"
                        placeholder="https://images.unsplash..."
                        value={newApp.thumbnailUrl}
                        onChange={(e) => setNewApp({...newApp, thumbnailUrl: e.target.value})}
                        className="w-full bg-white/5 border border-white/10 rounded-[1.5rem] p-6 text-sm outline-none focus:ring-2 ring-small-orange"
                      />
                    </div>
                  </div>

                  <div className="space-y-3">
                    <label className="text-[10px] font-black uppercase tracking-widest text-white/40 ml-4">Brief Narrative</label>
                    <textarea 
                      placeholder="What makes this experience unique?"
                      value={newApp.description}
                      onChange={(e) => setNewApp({...newApp, description: e.target.value})}
                      className="w-full bg-white/5 border border-white/10 rounded-[1.5rem] p-6 text-sm outline-none focus:ring-2 ring-small-orange h-32 resize-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-8">
                    <div className="space-y-3">
                      <label className="text-[10px] font-black uppercase tracking-widest text-white/40 ml-4">Category</label>
                      <select 
                        value={newApp.category}
                        onChange={(e) => setNewApp({...newApp, category: e.target.value})}
                        className="w-full bg-white/5 border border-white/10 rounded-[1.5rem] p-6 text-sm outline-none focus:ring-2 ring-small-orange appearance-none"
                      >
                        <option value="Productivity">Productivity</option>
                        <option value="Creativity">Creativity</option>
                        <option value="Science">Science</option>
                        <option value="Tool">Utility Tool</option>
                        <option value="Entertainment">Entertainment</option>
                      </select>
                    </div>
                    <div className="space-y-3">
                      <label className="text-[10px] font-black uppercase tracking-widest text-white/40 ml-4">Estimated Size</label>
                      <input 
                        type="text"
                        placeholder="e.g., 2.4 MB"
                        value={newApp.size}
                        onChange={(e) => setNewApp({...newApp, size: e.target.value})}
                        className="w-full bg-white/5 border border-white/10 rounded-[1.5rem] p-6 text-sm outline-none focus:ring-2 ring-small-orange"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex gap-4">
                  <button 
                    onClick={handleAddApp}
                    className="flex-1 py-6 bg-white text-black rounded-[1.5rem] font-black uppercase tracking-[0.2em] text-xs hover:bg-small-orange hover:text-white transition-all shadow-2xl"
                  >
                    Finalize Deployment
                  </button>
                  <button 
                    onClick={() => setShowAddModal(false)}
                    className="flex-1 py-6 bg-white/5 text-white/40 rounded-[1.5rem] font-black uppercase tracking-[0.2em] text-xs hover:bg-white/10 transition-all"
                  >
                    Abort
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default AppsView;
