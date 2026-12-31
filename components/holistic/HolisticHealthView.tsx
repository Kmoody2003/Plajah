import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Sparkles, Search, Filter, BookOpen, Heart, Brain, Zap, Shield,
  Activity, ArrowRight, X, ChevronRight, Play, Pause, RotateCcw,
  CheckCircle2, AlertTriangle, ExternalLink, Leaf, Compass,
  Flame, Droplets, Wind, Sun, Moon, Scale, Eye, Award, Sprout
} from 'lucide-react';
import {
  BOTANICAL_HERBS,
  ESSENTIAL_MINERALS,
  VITAL_ENZYMES,
  FUNCTIONAL_FOODS,
  MIND_BODY_PRACTICES,
  ACUPRESSURE_POINTS,
  HOLISTIC_SYNTHESIS_ESSAYS,
  BotanicalHerb,
  MineralNutrient,
  BioEnzyme,
  FunctionalFoodDrink,
  MindBodyPractice,
  AcupressurePoint,
  TraditionLineage
} from '../../data/holisticHealthData';
import { chip, ghost, primary, searchBox } from '../health/hub/ui';

type SubSection = 'all' | 'herbs' | 'minerals' | 'enzymes' | 'foods' | 'movement' | 'acupressure' | 'synthesis';
type HealthGoal = 'all' | 'anxiety' | 'inflammation' | 'sleep' | 'cognition' | 'energy' | 'digestion' | 'immunity' | 'cardio';

const NOT_ADVICE = 'General information, not medical advice. A clinician has not reviewed this library. Ask a doctor or pharmacist before taking any herb or supplement, especially if you are pregnant, take medicine or have a health condition. Do not stop a prescribed medicine. In an emergency, call your local emergency number.';

const NOT_EVALUATED = 'Statements about herbs, supplements, foods and practices here have not been evaluated by the Food and Drug Administration. They are not intended to diagnose, treat, cure or prevent any disease.';

const SafetyNotice: React.FC = () => (
  <div role="note" className="flex gap-3 p-3.5 rounded-2xl bg-amber-300/[0.07] border border-amber-300/35 text-[13px] leading-relaxed text-amber-100">
    <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-300" />
    <div className="space-y-1">
      <p>{NOT_ADVICE}</p>
      <p className="text-amber-100/80">{NOT_EVALUATED}</p>
    </div>
  </div>
);

// Asked once on each device, before the first remedy opens. Wording is a draft until legal review.
const ACK_KEY = 'plajah_herbal_ack_v1';
const readAck = () => { try { return !!window.localStorage.getItem(ACK_KEY); } catch { return false; } };

const Acknowledge: React.FC<{ onAccept(): void; onClose(): void }> = ({ onAccept, onClose }) => (
  <div className="fixed inset-0 z-[70] grid place-items-center p-4 bg-black/85 backdrop-blur-xl">
    <div role="dialog" aria-modal="true" aria-label="Before you explore" className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl border border-white/15 bg-[#101017] p-6 space-y-4 text-white">
      <h3 className="text-xl font-bold">Before you explore</h3>
      <ul className="list-disc pl-5 space-y-2 text-sm leading-relaxed text-[#E4E2EE]">
        <li>This library shares traditional uses and research notes so you can learn. It is not medical advice, diagnosis or treatment, and a clinician has not reviewed it.</li>
        <li>Natural remedies can have side effects and can clash with medicines.</li>
        <li>Talk to a doctor or pharmacist before you use one, especially if you are pregnant, nursing, take medicine or have a health condition.</li>
        <li>Never stop or delay medical care or a prescribed medicine because of what you read here.</li>
      </ul>
      <p className="text-xs leading-relaxed text-[#A9A7B8]">{NOT_EVALUATED}</p>
      <div className="flex gap-2">
        <button type="button" onClick={onAccept} className={primary}>I understand</button>
        <button type="button" onClick={onClose} className={ghost}>Not now</button>
      </div>
    </div>
  </div>
);

// A remedy opens beside the list on wide screens, and as a full panel on small ones.
const drawerShade = 'fixed inset-0 z-[60] flex items-end sm:items-center lg:items-stretch justify-center lg:justify-end p-3 lg:p-0 bg-black/80 lg:bg-black/55 backdrop-blur-sm';
const drawerPanel = 'relative w-full max-h-[90vh] lg:max-h-none lg:h-full lg:max-w-xl overflow-y-auto bg-[#101017] border border-white/15 rounded-[28px] lg:rounded-r-none shadow-2xl p-6 space-y-6 text-white no-scrollbar';

export interface HolisticSourceRequest {
  sourceLabel: string;
  ingredients: string[];
}

export const HolisticHealthView: React.FC<{ initialHerbId?: string; onSourceIngredients?: (req: HolisticSourceRequest) => void }> = ({ initialHerbId, onSourceIngredients }) => {
  const [acknowledged, setAcknowledged] = useState(readAck);
  const [subSection, setSubSection] = useState<SubSection>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGoal, setSelectedGoal] = useState<HealthGoal>('all');
  const [selectedTradition, setSelectedTradition] = useState<string>('all');
  const [bodyZoneFilter, setBodyZoneFilter] = useState<string>('all');

  // Modal inspection state
  const [selectedHerb, setSelectedHerb] = useState<BotanicalHerb | null>(() => BOTANICAL_HERBS.find(h => h.id === initialHerbId) ?? null);
  const [selectedMineral, setSelectedMineral] = useState<MineralNutrient | null>(null);
  const [selectedEnzyme, setSelectedEnzyme] = useState<BioEnzyme | null>(null);
  const [selectedFood, setSelectedFood] = useState<FunctionalFoodDrink | null>(null);
  const [selectedPractice, setSelectedPractice] = useState<MindBodyPractice | null>(null);
  const [selectedPoint, setSelectedPoint] = useState<AcupressurePoint | null>(null);
  const [activeEssayId, setActiveEssayId] = useState<string | null>(null);

  // Guided Acupressure Timer State
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerSecondsLeft, setTimerSecondsLeft] = useState(0);
  const [timerTotal, setTimerTotal] = useState(90);
  const [breathPhase, setBreathPhase] = useState<'Inhale (4s)' | 'Exhale (6s)'>('Inhale (4s)');
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Stop timer on modal close
  const stopAcupressureTimer = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    setTimerRunning(false);
  }, []);

  const startAcupressureTimer = useCallback((duration: number) => {
    stopAcupressureTimer();
    setTimerTotal(duration);
    setTimerSecondsLeft(duration);
    setTimerRunning(true);
  }, [stopAcupressureTimer]);

  useEffect(() => {
    if (!timerRunning) return;
    timerRef.current = setInterval(() => {
      setTimerSecondsLeft(prev => {
        if (prev <= 1) {
          stopAcupressureTimer();
          return 0;
        }
        // 10 second breath cycle: 4s inhale, 6s exhale
        const elapsed = timerTotal - (prev - 1);
        const cycleSecond = elapsed % 10;
        setBreathPhase(cycleSecond < 4 ? 'Inhale (4s)' : 'Exhale (6s)');
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [timerRunning, timerTotal, stopAcupressureTimer]);

  // Goal keywords matching
  const matchesGoal = (text: string, goal: HealthGoal): boolean => {
    if (goal === 'all') return true;
    const lower = text.toLowerCase();
    switch (goal) {
      case 'anxiety': return /anxiety|calm|gaba|stress|nervous|worry|relax/i.test(lower);
      case 'inflammation': return /inflammat|pain|cox-2|nf-κb|joint|arthritis|swelling/i.test(lower);
      case 'sleep': return /sleep|insomnia|rest|nocturnal|rem|melatonin/i.test(lower);
      case 'cognition': return /memory|focus|brain|bdnf|ngf|nootropic|dopamine|acetylcholine|synap/i.test(lower);
      case 'energy': return /energy|atp|mitochondri|endurance|stamina|fatigue|vo2/i.test(lower);
      case 'digestion': return /gut|digest|stomach|bowel|microbiome|bile|bloat/i.test(lower);
      case 'immunity': return /immun|t-cell|antiviral|natural killer|cytokine|defense/i.test(lower);
      case 'cardio': return /heart|cardio|blood pressure|arteri|nitric oxide|vascular|endothel/i.test(lower);
      default: return true;
    }
  };

  // Filtered Herbs
  const filteredHerbs = useMemo(() => {
    return BOTANICAL_HERBS.filter(h => {
      const q = searchQuery.toLowerCase();
      const matchSearch = !q || 
        h.name.toLowerCase().includes(q) ||
        h.botanicalName.toLowerCase().includes(q) ||
        h.primaryActions.some(a => a.toLowerCase().includes(q)) ||
        h.bodyBenefits.some(b => b.toLowerCase().includes(q)) ||
        h.mindBenefits.some(m => m.toLowerCase().includes(q)) ||
        h.activePhytochemicals.some(p => p.name.toLowerCase().includes(q));

      const matchTradition = selectedTradition === 'all' || h.traditions.includes(selectedTradition as any);
      const combinedText = `${h.name} ${h.primaryActions.join(' ')} ${h.bodyBenefits.join(' ')} ${h.mindBenefits.join(' ')}`;
      const matchG = matchesGoal(combinedText, selectedGoal);

      return matchSearch && matchTradition && matchG;
    });
  }, [searchQuery, selectedTradition, selectedGoal]);

  // Filtered Minerals
  const filteredMinerals = useMemo(() => {
    return ESSENTIAL_MINERALS.filter(m => {
      const q = searchQuery.toLowerCase();
      const matchSearch = !q || 
        m.name.toLowerCase().includes(q) ||
        m.biologicalRole.toLowerCase().includes(q) ||
        m.bodyBenefits.some(b => b.toLowerCase().includes(q)) ||
        m.mindBenefits.some(mb => mb.toLowerCase().includes(q));
      const combinedText = `${m.name} ${m.biologicalRole} ${m.bodyBenefits.join(' ')} ${m.mindBenefits.join(' ')}`;
      return matchSearch && matchesGoal(combinedText, selectedGoal);
    });
  }, [searchQuery, selectedGoal]);

  // Filtered Enzymes
  const filteredEnzymes = useMemo(() => {
    return VITAL_ENZYMES.filter(e => {
      const q = searchQuery.toLowerCase();
      const matchSearch = !q || 
        e.name.toLowerCase().includes(q) ||
        e.mechanismOfAction.toLowerCase().includes(q) ||
        e.bodyBenefits.some(b => b.toLowerCase().includes(q)) ||
        e.mindBenefits.some(mb => mb.toLowerCase().includes(q));
      const combinedText = `${e.name} ${e.mechanismOfAction} ${e.bodyBenefits.join(' ')} ${e.mindBenefits.join(' ')}`;
      return matchSearch && matchesGoal(combinedText, selectedGoal);
    });
  }, [searchQuery, selectedGoal]);

  // Filtered Foods
  const filteredFoods = useMemo(() => {
    return FUNCTIONAL_FOODS.filter(f => {
      const q = searchQuery.toLowerCase();
      const matchSearch = !q || 
        f.name.toLowerCase().includes(q) ||
        f.subtitle.toLowerCase().includes(q) ||
        f.originTradition.toLowerCase().includes(q) ||
        f.bodyBenefits.some(b => b.toLowerCase().includes(q)) ||
        f.mindBenefits.some(mb => mb.toLowerCase().includes(q));
      const combinedText = `${f.name} ${f.subtitle} ${f.bodyBenefits.join(' ')} ${f.mindBenefits.join(' ')}`;
      return matchSearch && matchesGoal(combinedText, selectedGoal);
    });
  }, [searchQuery, selectedGoal]);

  // Filtered Practices
  const filteredPractices = useMemo(() => {
    return MIND_BODY_PRACTICES.filter(p => {
      const q = searchQuery.toLowerCase();
      const matchSearch = !q || 
        p.name.toLowerCase().includes(q) ||
        p.system.toLowerCase().includes(q) ||
        p.lineage.toLowerCase().includes(q) ||
        p.summary.toLowerCase().includes(q) ||
        p.physicalImpact.some(pi => pi.toLowerCase().includes(q)) ||
        p.neurologicalAndMentalImpact.some(ni => ni.toLowerCase().includes(q));
      const combinedText = `${p.name} ${p.system} ${p.summary} ${p.physicalImpact.join(' ')} ${p.neurologicalAndMentalImpact.join(' ')}`;
      return matchSearch && matchesGoal(combinedText, selectedGoal);
    });
  }, [searchQuery, selectedGoal]);

  // Filtered Acupressure Points
  const filteredPoints = useMemo(() => {
    return ACUPRESSURE_POINTS.filter(pt => {
      const q = searchQuery.toLowerCase();
      const matchSearch = !q || 
        pt.code.toLowerCase().includes(q) ||
        pt.pinyinName.toLowerCase().includes(q) ||
        pt.englishName.toLowerCase().includes(q) ||
        pt.meridian.toLowerCase().includes(q) ||
        pt.traditionalIndication.toLowerCase().includes(q) ||
        pt.scientificMechanism.clinicalEvidence.toLowerCase().includes(q);
      const matchZone = bodyZoneFilter === 'all' || pt.bodyZone === bodyZoneFilter;
      const combinedText = `${pt.code} ${pt.pinyinName} ${pt.englishName} ${pt.traditionalIndication} ${pt.scientificMechanism.clinicalEvidence}`;
      return matchSearch && matchZone && matchesGoal(combinedText, selectedGoal);
    });
  }, [searchQuery, bodyZoneFilter, selectedGoal]);

  const totalTreasuresCount = 
    BOTANICAL_HERBS.length + 
    ESSENTIAL_MINERALS.length + 
    VITAL_ENZYMES.length + 
    FUNCTIONAL_FOODS.length + 
    MIND_BODY_PRACTICES.length + 
    ACUPRESSURE_POINTS.length;

  return (
    <div className="space-y-5 pb-16">
      <div className="space-y-3">
        <h2 className="text-2xl font-bold text-white">Herbal library</h2>
        <p className="text-sm text-[#C7C5D4] leading-relaxed">
          Benefits and natural remedies from Ayurveda, Traditional Chinese Medicine, Indigenous and Mediterranean herbalism,
          with notes on what researchers have studied. Traditional use is not proof that something works.
        </p>
        <p className="text-xs text-[#A9A7B8]">{totalTreasuresCount} remedies and practices · research notes not yet reviewed</p>
        <SafetyNotice />
      </div>

      {/* ── Sub-Section Tabs ────────────────────────────────────────────────── */}
      <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
        {[
          { id: 'all', label: 'All', icon: Sparkles, count: totalTreasuresCount },
          { id: 'herbs', label: 'Herbs', icon: Leaf, count: BOTANICAL_HERBS.length },
          { id: 'minerals', label: 'Minerals', icon: Shield, count: ESSENTIAL_MINERALS.length },
          { id: 'enzymes', label: 'Enzymes', icon: Zap, count: VITAL_ENZYMES.length },
          { id: 'foods', label: 'Foods', icon: Droplets, count: FUNCTIONAL_FOODS.length },
          { id: 'movement', label: 'Movement', icon: Wind, count: MIND_BODY_PRACTICES.length },
          { id: 'acupressure', label: 'Pressure points', icon: Compass, count: ACUPRESSURE_POINTS.length },
          { id: 'synthesis', label: 'Essays', icon: BookOpen, count: HOLISTIC_SYNTHESIS_ESSAYS.length },
        ].map(tab => {
          const isActive = subSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubSection(tab.id as SubSection)}
              aria-pressed={isActive}
              className={chip(isActive)}
            >
              {tab.label} <span className="opacity-60">{tab.count}</span>
            </button>
          );
        })}
      </div>

      {/* ── Search & Filter Controls ────────────────────────────────────────── */}
      <div className="space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          {/* Search bar */}
          <div className="relative flex-1">
            <Search size={17} className="absolute left-5 top-1/2 -translate-y-1/2 text-[#8E8C9E] pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search herbs, foods and practices"
              aria-label="Search the herbal library"
              className={searchBox}
            />
            {searchQuery && (
              <button 
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-4 top-1/2 -translate-y-1/2 text-[#A9A7B8] hover:text-white"
              >
                <X size={15} />
              </button>
            )}
          </div>

          {/* Tradition selector (for Herbs) */}
          {(subSection === 'all' || subSection === 'herbs') && (
            <select
              value={selectedTradition}
              onChange={e => setSelectedTradition(e.target.value)}
              className="h-12 px-4 rounded-full bg-[#101017] border border-white/15 text-sm text-white focus:outline-none"
            >
              <option value="all">All Traditions</option>
              <option value="Ayurveda">Ayurveda</option>
              <option value="Traditional Chinese Medicine">TCM (Chinese Medicine)</option>
              <option value="Mediterranean & Greco-Arab">Mediterranean & Greco-Arab</option>
              <option value="Indigenous & Folk Herbalism">Indigenous & Folk</option>
              <option value="Integrative Modern Science">Modern Integrative</option>
            </select>
          )}

          {/* Body Zone Selector (for Acupressure) */}
          {subSection === 'acupressure' && (
            <select
              value={bodyZoneFilter}
              onChange={e => setBodyZoneFilter(e.target.value)}
              className="h-12 px-4 rounded-full bg-[#101017] border border-white/15 text-sm text-white focus:outline-none"
            >
              <option value="all">All Body Zones</option>
              <option value="Head & Neck">Head & Neck</option>
              <option value="Wrists & Hands">Wrists & Hands</option>
              <option value="Torso & Core">Torso & Core</option>
              <option value="Legs & Feet">Legs & Feet</option>
            </select>
          )}
        </div>

        {/* Health Goal Filter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
          <span className="text-sm text-[#A9A7B8] shrink-0 mr-1">Interested in</span>
          {[
            { id: 'all', label: 'Everything' },
            { id: 'anxiety', label: 'Calm' },
            { id: 'sleep', label: 'Sleep' },
            { id: 'cognition', label: 'Focus' },
            { id: 'inflammation', label: 'Joints' },
            { id: 'energy', label: 'Energy' },
            { id: 'immunity', label: 'Immunity' },
            { id: 'digestion', label: 'Digestion' },
            { id: 'cardio', label: 'Heart' },
          ].map(g => (
            <button
              key={g.id}
              type="button"
              onClick={() => setSelectedGoal(g.id as HealthGoal)}
              aria-pressed={selectedGoal === g.id}
              className={chip(selectedGoal === g.id)}
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>

      {/* ── SECTION: HERBS & BOTANICALS ─────────────────────────────────────── */}
      {(subSection === 'all' || subSection === 'herbs') && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Leaf size={14} className="text-emerald-400" />
              <h3 className="text-xs font-black uppercase tracking-[0.3em] text-white">
                Botanical Pharmacopeia & Living Plants
              </h3>
            </div>
            <span className="text-[9px] text-white/40">{filteredHerbs.length} plants found</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredHerbs.map(herb => (
              <motion.div
                key={herb.id}
                whileHover={{ y: -3 }}
                onClick={() => setSelectedHerb(herb)}
                className="group cursor-pointer bg-white/[0.03] border border-white/8 hover:border-emerald-500/40 rounded-[1.8rem] overflow-hidden transition-all flex flex-col justify-between"
              >
                <div>
                  {/* Plant Image */}
                  <div className="relative h-44 w-full overflow-hidden bg-stone-900">
                    <img
                      src={herb.imageUrl}
                      alt={herb.name}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 opacity-90 group-hover:opacity-100"
                      loading="lazy"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-stone-950 via-stone-950/20 to-transparent" />
                    
                    {/* Tradition Chips */}
                    <div className="absolute top-3 left-3 flex flex-wrap gap-1">
                      {herb.traditions.map(t => (
                        <span key={t} className="px-2 py-0.5 rounded-full text-[7px] font-black uppercase tracking-wider bg-black/60 backdrop-blur-md border border-white/10 text-emerald-300">
                          {t}
                        </span>
                      ))}
                    </div>

                  </div>

                  {/* Content */}
                  <div className="p-4 space-y-2">
                    <div>
                      <h4 className="text-base font-semibold text-white">
                        {herb.name}
                      </h4>
                      <p className="text-[13px] text-[#A9A7B8] italic">
                        {herb.botanicalName} ({herb.plantFamily.split(' ')[0]})
                      </p>
                    </div>

                    <p className="text-xs text-[#D0BCFF] font-semibold">{herb.primaryActions.slice(0, 3).join(' · ')}</p>
                    <div className="pt-2 space-y-1.5 border-t border-white/10">
                      <div className="flex items-start gap-2 text-[13px] leading-snug text-[#E4E2EE]">
                        <Brain size={13} className="text-indigo-300 shrink-0 mt-0.5" />
                        <span className="line-clamp-2">{herb.mindBenefits[0]}</span>
                      </div>
                      <div className="flex items-start gap-2 text-[13px] leading-snug text-[#E4E2EE]">
                        <Heart size={13} className="text-rose-300 shrink-0 mt-0.5" />
                        <span className="line-clamp-2">{herb.bodyBenefits[0]}</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="px-4 py-2.5 bg-white/[0.02] border-t border-white/5 flex items-center justify-between text-[8px] font-black uppercase tracking-widest text-emerald-400 group-hover:text-emerald-300">
                  <span>Benefits and cautions</span>
                  <ChevronRight size={11} className="group-hover:translate-x-0.5 transition-transform" />
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      )}

      {/* ── SECTION: ESSENTIAL MINERALS & ENZYMES ──────────────────────────── */}
      {(subSection === 'all' || subSection === 'minerals') && (
        <div className="space-y-4 pt-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Shield size={14} className="text-amber-400" />
              <h3 className="text-xs font-black uppercase tracking-[0.3em] text-white">
                Essential Minerals & Bio-Electrolytes
              </h3>
            </div>
            <span className="text-[9px] text-white/40">{filteredMinerals.length} minerals</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {filteredMinerals.map(min => (
              <div
                key={min.id}
                onClick={() => setSelectedMineral(min)}
                className="group cursor-pointer bg-white/[0.03] border border-white/8 hover:border-amber-400/40 rounded-[1.8rem] p-4 flex flex-col justify-between transition-all"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="w-10 h-10 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-center font-black text-amber-300 text-sm">
                      {min.elementSymbol}
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[7px] font-black uppercase tracking-widest bg-white/5 text-stone-400">
                      {min.category}
                    </span>
                  </div>

                  <div>
                    <h4 className="text-sm font-black text-white group-hover:text-amber-300 transition-colors">
                      {min.name}
                    </h4>
                    <p className="text-[8px] text-white/50 mt-1 line-clamp-2 leading-relaxed">
                      {min.biologicalRole}
                    </p>
                  </div>

                  <div className="space-y-1.5 border-t border-white/5 pt-2">
                    <p className="text-[7px] font-black uppercase tracking-widest text-amber-400/80">Key Dietary Sources</p>
                    <p className="text-[8px] text-stone-300 line-clamp-1">{min.dietarySources.slice(0, 3).join(', ')}</p>
                  </div>
                </div>

                <div className="mt-4 pt-2 border-t border-white/5 flex items-center justify-between text-[8px] font-black uppercase tracking-widest text-amber-400">
                  <span>View Forms & Dosages</span>
                  <ChevronRight size={11} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── SECTION: VITAL BIO-ENZYMES ───────────────────────────────────────── */}
      {(subSection === 'all' || subSection === 'enzymes') && (
        <div className="space-y-4 pt-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Zap size={14} className="text-teal-400" />
              <h3 className="text-xs font-black uppercase tracking-[0.3em] text-white">
                Systemic & Proteolytic Bio-Enzymes
              </h3>
            </div>
            <span className="text-[9px] text-white/40">{filteredEnzymes.length} enzymes</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {filteredEnzymes.map(enz => (
              <div
                key={enz.id}
                onClick={() => setSelectedEnzyme(enz)}
                className="group cursor-pointer bg-white/[0.03] border border-white/8 hover:border-teal-400/40 rounded-[1.8rem] p-4 flex flex-col justify-between transition-all"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="px-2 py-0.5 rounded-full text-[7px] font-black uppercase tracking-widest bg-teal-500/10 text-teal-300 border border-teal-500/20">
                      {enz.type}
                    </span>
                    <Zap size={12} className="text-teal-400" />
                  </div>

                  <div>
                    <h4 className="text-sm font-black text-white group-hover:text-teal-300 transition-colors">
                      {enz.name}
                    </h4>
                    <p className="text-[8px] text-teal-200/70 font-semibold mt-0.5">
                      Source: {enz.naturalSource.split(',')[0]}
                    </p>
                    <p className="text-[8px] text-white/50 mt-1 line-clamp-3 leading-relaxed">
                      {enz.mechanismOfAction}
                    </p>
                  </div>
                </div>

                <div className="mt-4 pt-2 border-t border-white/5 flex items-center justify-between text-[8px] font-black uppercase tracking-widest text-teal-400">
                  <span>Enzymatic Breakdown</span>
                  <ChevronRight size={11} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── SECTION: FUNCTIONAL FOODS & TONICS ──────────────────────────────── */}
      {(subSection === 'all' || subSection === 'foods') && (
        <div className="space-y-4 pt-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Droplets size={14} className="text-rose-400" />
              <h3 className="text-xs font-black uppercase tracking-[0.3em] text-white">
                Medicinal Elixirs & Therapeutic Foods
              </h3>
            </div>
            <span className="text-[9px] text-white/40">{filteredFoods.length} recipes & tonics</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {filteredFoods.map(food => (
              <div
                key={food.id}
                onClick={() => setSelectedFood(food)}
                className="group cursor-pointer bg-white/[0.03] border border-white/8 hover:border-rose-400/40 rounded-[1.8rem] p-4 flex flex-col justify-between transition-all"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="px-2 py-0.5 rounded-full text-[7px] font-black uppercase tracking-widest bg-rose-500/10 text-rose-300 border border-rose-500/20">
                      {food.category}
                    </span>
                    <Droplets size={12} className="text-rose-400" />
                  </div>

                  <div>
                    <h4 className="text-sm font-black text-white group-hover:text-rose-300 transition-colors">
                      {food.name}
                    </h4>
                    <p className="text-[8px] text-rose-200/70 font-semibold mt-0.5">
                      {food.subtitle}
                    </p>
                    <p className="text-[8px] text-white/50 mt-1 line-clamp-2 leading-relaxed">
                      {food.traditionalLore}
                    </p>
                  </div>

                  <div className="space-y-1 border-t border-white/5 pt-2">
                    <p className="text-[7px] font-black uppercase tracking-widest text-rose-400/80">Key Active Bioactives</p>
                    <p className="text-[8px] text-stone-300 line-clamp-1">{food.keyCompounds.slice(0, 3).join(' · ')}</p>
                  </div>
                </div>

                <div className="mt-4 pt-2 border-t border-white/5 flex items-center justify-between text-[8px] font-black uppercase tracking-widest text-rose-400">
                  <span>View Recipe & Ritual</span>
                  <ChevronRight size={11} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── SECTION: MIND-BODY, TAI CHI & SOMATIC MOVEMENT ───────────────────── */}
      {(subSection === 'all' || subSection === 'movement') && (
        <div className="space-y-4 pt-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Wind size={14} className="text-sky-400" />
              <h3 className="text-xs font-black uppercase tracking-[0.3em] text-white">
                Mind-Body, Tai Chi & Breath Science
              </h3>
            </div>
            <span className="text-[9px] text-white/40">{filteredPractices.length} internal arts</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredPractices.map(practice => (
              <div
                key={practice.id}
                onClick={() => setSelectedPractice(practice)}
                className="group cursor-pointer bg-white/[0.03] border border-white/8 hover:border-sky-400/40 rounded-[2rem] p-5 flex flex-col justify-between transition-all space-y-4"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="px-2.5 py-0.5 rounded-full text-[8px] font-black uppercase tracking-widest bg-sky-500/10 text-sky-300 border border-sky-500/20">
                      {practice.system}
                    </span>
                    <span className="text-[8px] text-stone-400 font-semibold">{practice.idealFrequency}</span>
                  </div>

                  <div>
                    <h4 className="text-base font-black text-white group-hover:text-sky-300 transition-colors">
                      {practice.name}
                    </h4>
                    <p className="text-[9px] text-sky-200/70 font-semibold mt-0.5">
                      Lineage: {practice.lineage}
                    </p>
                    <p className="text-xs text-white/60 mt-2 leading-relaxed">
                      {practice.summary}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                    <div className="p-3 rounded-xl bg-white/[0.02] border border-white/5 space-y-1">
                      <p className="text-[7px] font-black uppercase tracking-widest text-sky-400 flex items-center gap-1">
                        <Activity size={9} /> Fascia & Physical Impact
                      </p>
                      <p className="text-[8px] text-stone-300 line-clamp-2 leading-relaxed">
                        {practice.physicalImpact[0]}
                      </p>
                    </div>

                    <div className="p-3 rounded-xl bg-white/[0.02] border border-white/5 space-y-1">
                      <p className="text-[7px] font-black uppercase tracking-widest text-indigo-400 flex items-center gap-1">
                        <Brain size={9} /> Neurological / Vagal
                      </p>
                      <p className="text-[8px] text-stone-300 line-clamp-2 leading-relaxed">
                        {practice.neurologicalAndMentalImpact[0]}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="pt-2 border-t border-white/5 flex items-center justify-between text-[8px] font-black uppercase tracking-widest text-sky-400">
                  <span>Explore Movements & Breath Synchronization</span>
                  <ChevronRight size={11} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── SECTION: MERIDIANS & ACUPRESSURE PRESSURE POINTS ─────────────────── */}
      {(subSection === 'all' || subSection === 'acupressure') && (
        <div className="space-y-4 pt-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Compass size={14} className="text-teal-400" />
              <h3 className="text-xs font-black uppercase tracking-[0.3em] text-white">
                Meridians & Pressure Points: Science & Tradition
              </h3>
            </div>
            <div className="flex items-center gap-2 text-[9px] text-stone-400">
              <span>{filteredPoints.length} clinical points</span>
              <span className="text-white/20">|</span>
              <span className="text-teal-300">Includes Interactive Point Stimulator</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredPoints.map(point => (
              <div
                key={point.id}
                onClick={() => setSelectedPoint(point)}
                className="group cursor-pointer bg-white/[0.03] border border-white/8 hover:border-teal-400/40 rounded-[1.8rem] p-4 flex flex-col justify-between transition-all space-y-3"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-8 h-8 rounded-xl bg-teal-500/15 border border-teal-500/30 flex items-center justify-center font-black text-teal-300 text-xs">
                        {point.code}
                      </span>
                      <div>
                        <h4 className="text-xs font-black text-white group-hover:text-teal-300 transition-colors">
                          {point.pinyinName} ({point.englishName})
                        </h4>
                        <p className="text-[8px] text-stone-400">{point.meridian.split(' ')[0]} · {point.bodyZone}</p>
                      </div>
                    </div>

                    {point.isContraindicatedInPregnancy && (
                      <span className="px-2 py-0.5 rounded-full text-[7px] font-black uppercase tracking-wider bg-rose-500/20 text-rose-300 border border-rose-500/30">
                        Pregnancy Caution
                      </span>
                    )}
                  </div>

                  <p className="text-[8px] text-white/60 line-clamp-2 leading-relaxed">
                    <strong className="text-teal-300 font-bold">Location:</strong> {point.anatomicalLocation}
                  </p>

                  <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/5 space-y-1">
                    <p className="text-[7px] font-black uppercase tracking-widest text-teal-400">Research notes (not reviewed)</p>
                    <p className="text-[8px] text-stone-300 line-clamp-2 leading-relaxed">
                      {point.scientificMechanism.clinicalEvidence}
                    </p>
                  </div>
                </div>

                <div className="pt-2 border-t border-white/5 flex items-center justify-between text-[8px] font-black uppercase tracking-widest text-teal-400">
                  <span className="flex items-center gap-1"><Play size={9} /> Start Guided Acupressure</span>
                  <ChevronRight size={11} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── SECTION: TRADITION & SCIENCE SYNTHESIS ESSAYS ────────────────────── */}
      {(subSection === 'all' || subSection === 'synthesis') && (
        <div className="space-y-4 pt-6 border-t border-white/8">
          <div className="flex items-center gap-2">
            <BookOpen size={14} className="text-amber-400" />
            <h3 className="text-xs font-black uppercase tracking-[0.3em] text-white">
              Essays: tradition and science
            </h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {HOLISTIC_SYNTHESIS_ESSAYS.map(essay => (
              <div
                key={essay.id}
                onClick={() => setActiveEssayId(essay.id)}
                className="group cursor-pointer bg-gradient-to-br from-white/[0.04] to-white/[0.01] border border-white/8 hover:border-amber-400/40 rounded-[2rem] p-6 space-y-3 transition-all"
              >
                <div className="flex items-center justify-between text-[8px] font-black uppercase tracking-widest text-amber-400">
                  <span>{essay.author}</span>
                  <span>{essay.readTimeMinutes} min read</span>
                </div>

                <h4 className="text-base font-black text-white group-hover:text-amber-300 transition-colors">
                  {essay.title}
                </h4>

                <p className="text-xs text-stone-400 leading-relaxed font-normal">
                  {essay.subtitle}
                </p>

                <div className="pt-2 flex items-center gap-1.5 text-[8px] font-black uppercase tracking-widest text-amber-300">
                  <span>Read Full Synthesis Document</span>
                  <ArrowRight size={11} className="group-hover:translate-x-1 transition-transform" />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* ── MODALS & DEEP DIVE DRAWERS ───────────────────────────────────────── */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}

      {/* HERB DEEP DIVE MODAL */}
      <AnimatePresence>
        {selectedHerb && (
          <div className={drawerShade}>
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={drawerPanel}
            >
              <button
                onClick={() => setSelectedHerb(null)}
                aria-label="Close" className="absolute top-5 right-5 z-10 p-2 rounded-full bg-black/60 hover:bg-white/20 text-white/60 hover:text-white transition-colors"
              >
                <X size={16} />
              </button>

              {/* Header with image */}
              <div className="relative h-52 -mx-6 -mt-6 shrink-0 overflow-hidden bg-stone-900">
                <img src={selectedHerb.imageUrl} alt={selectedHerb.name} className="w-full h-full object-cover" />
                <div className="absolute inset-0 bg-gradient-to-t from-stone-950 via-stone-950/40 to-transparent" />
                <div className="absolute bottom-5 left-6 sm:left-8">
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {selectedHerb.traditions.map(t => (
                      <span key={t} className="px-2.5 py-0.5 rounded-full text-[8px] font-black uppercase tracking-wider bg-emerald-500/20 backdrop-blur-md border border-emerald-500/40 text-emerald-300">
                        {t}
                      </span>
                    ))}
                  </div>
                  <h3 className="text-2xl sm:text-3xl font-black">{selectedHerb.name}</h3>
                  <p className="text-xs text-stone-300 italic">{selectedHerb.botanicalName} · {selectedHerb.plantFamily}</p>
                </div>
              </div>

              <p role="note" className="text-xs leading-relaxed text-amber-200">Not medical advice. Not evaluated by the Food and Drug Administration. Read “Before you use it” below the benefits.</p>

              {/* Plant anatomy & habitat */}
              <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/6 space-y-2">
                <p className="text-[8px] font-black uppercase tracking-widest text-emerald-400">The Living Plant & Botanical Origin</p>
                <p className="text-xs text-stone-300 leading-relaxed">{selectedHerb.plantDescription}</p>
                <div className="flex flex-wrap gap-4 pt-2 text-[9px] text-stone-400 border-t border-white/5">
                  <span><strong>Native Origin:</strong> {selectedHerb.plantOrigin}</span>
                  <span><strong>Parts Harvested:</strong> {selectedHerb.partsUsed.join(', ')}</span>
                </div>
              </div>

              {/* Mind & Body benefits */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-2xl bg-indigo-950/20 border border-indigo-500/20 space-y-2">
                  <p className="text-[8px] font-black uppercase tracking-widest text-indigo-300 flex items-center gap-1.5">
                    <Brain size={12} /> Mind: traditional and studied uses
                  </p>
                  <ul className="space-y-1.5 text-xs text-stone-300">
                    {selectedHerb.mindBenefits.map((b, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="text-indigo-400 mt-1">•</span>
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="p-4 rounded-2xl bg-rose-950/20 border border-rose-500/20 space-y-2">
                  <p className="text-[8px] font-black uppercase tracking-widest text-rose-300 flex items-center gap-1.5">
                    <Heart size={12} /> Body: traditional and studied uses
                  </p>
                  <ul className="space-y-1.5 text-xs text-stone-300">
                    {selectedHerb.bodyBenefits.map((b, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="text-rose-400 mt-1">•</span>
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Safety first: straight after the benefits */}
              <div className="p-4 rounded-2xl bg-amber-300/[0.07] border border-amber-300/35 space-y-2">
                <p className="text-sm font-bold text-amber-200 flex items-center gap-2">
                  <AlertTriangle size={15} /> Before you use it
                </p>
                {selectedHerb.safetyAndInteractions.pregnancyCaution && (
                  <p className="text-[13px] text-amber-100"><strong>Pregnancy and nursing:</strong> do not use without your doctor's advice.</p>
                )}
                <p className="text-[13px] text-stone-200"><strong>Do not use, or ask first:</strong> {selectedHerb.safetyAndInteractions.contraindications.join('; ')}</p>
                <p className="text-[13px] text-stone-200"><strong>Medicine interactions:</strong> {selectedHerb.safetyAndInteractions.potentialInteractions.join('; ')}</p>
                <p className="text-xs text-stone-400 pt-1 border-t border-white/10"><strong>Sourcing:</strong> {selectedHerb.safetyAndInteractions.sourcingIntegrity}</p>
                <p className="text-xs text-stone-400">Lists may be incomplete. A pharmacist can check your own medicines.</p>
              </div>

              {/* Phytochemistry & Research */}
              <div className="p-5 rounded-2xl bg-white/[0.03] border border-white/8 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-[9px] font-black uppercase tracking-widest text-emerald-400">
                    Compounds and research notes (not reviewed)
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {selectedHerb.activePhytochemicals.map(p => (
                    <div key={p.name} className="p-2.5 rounded-xl bg-white/[0.02] border border-white/5">
                      <p className="text-[10px] font-bold text-emerald-200">{p.name}</p>
                      <p className="text-[8px] text-stone-400 mt-0.5 leading-relaxed">{p.mechanism}</p>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-stone-300 leading-relaxed pt-2 border-t border-white/5">
                  {selectedHerb.scientificResearch.summary}
                </p>
                <div className="space-y-1 text-[8px] text-stone-400 italic">
                  <p className="not-italic font-bold">References listed in our library, not yet checked:</p>
                  {selectedHerb.scientificResearch.citations.map((c, i) => (
                    <p key={i}>
                      {c}{' '}
                      <a href={`https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(c)}`} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-white">Search PubMed</a>
                    </p>
                  ))}
                </div>
              </div>

              {/* Traditional energetics */}
              <div className="p-4 rounded-2xl bg-amber-950/20 border border-amber-500/20 space-y-2">
                <p className="text-[8px] font-black uppercase tracking-widest text-amber-300">Traditional Energetics & Historical Lore</p>
                {selectedHerb.traditionalEnergetics.ayurvedicDosha && (
                  <p className="text-xs text-stone-300"><strong className="text-amber-200">Ayurveda:</strong> {selectedHerb.traditionalEnergetics.ayurvedicDosha}</p>
                )}
                {selectedHerb.traditionalEnergetics.tcmTasteNature && (
                  <p className="text-xs text-stone-300"><strong className="text-amber-200">TCM:</strong> {selectedHerb.traditionalEnergetics.tcmTasteNature}</p>
                )}
                <p className="text-xs text-stone-400 italic leading-relaxed">{selectedHerb.traditionalEnergetics.historicalContext}</p>
              </div>

              {/* Preparations & Dosage */}
              <div className="space-y-2">
                <p className="text-[8px] font-black uppercase tracking-widest text-emerald-400">Preparation Methods & Sacred Rituals</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {selectedHerb.preparationMethods.map(m => (
                    <div key={m.method} className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/5 space-y-1">
                      <p className="text-xs font-bold text-white">{m.method}</p>
                      <p className="text-[9px] text-stone-300 leading-relaxed">{m.description}</p>
                      <p className="text-[8px] text-emerald-400 font-semibold pt-1">Ritual: {m.dosageOrRitual}</p>
                    </div>
                  ))}
                </div>
              </div>

              {onSourceIngredients && (
                <div className="p-4 rounded-2xl bg-emerald-950/25 border border-emerald-400/30 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5 flex-1 min-w-[14rem]">
                    <p className="text-xs font-bold text-emerald-200 flex items-center gap-1.5">
                      <Sprout size={14} className="text-emerald-400" /> Source fresh herbs, starts &amp; spices locally
                    </p>
                    <p className="text-[11px] text-stone-300">
                      See local plant nurseries, herb farms, and botanical growers carrying {selectedHerb.name}.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const label = selectedHerb.name;
                      const items = [selectedHerb.name, selectedHerb.botanicalName];
                      setSelectedHerb(null);
                      onSourceIngredients({ sourceLabel: label, ingredients: items });
                    }}
                    className={primary}
                  >
                    Find in Local Market
                  </button>
                </div>
              )}

            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ACUPRESSURE & MERIDIAN POINT MODAL WITH INTERACTIVE TIMER */}
      <AnimatePresence>
        {selectedPoint && (
          <div className={drawerShade}>
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={drawerPanel}
            >
              <button
                onClick={() => { stopAcupressureTimer(); setSelectedPoint(null); }}
                aria-label="Close" className="absolute top-5 right-5 z-10 p-2 rounded-full bg-black/60 hover:bg-white/20 text-white/60 hover:text-white transition-colors"
              >
                <X size={16} />
              </button>

              <div className="pt-8"><SafetyNotice /></div>

              {/* Header */}
              <div className="flex items-start gap-4">
                <div className="w-14 h-14 rounded-2xl bg-teal-500/20 border border-teal-500/40 flex items-center justify-center font-black text-teal-300 text-xl shrink-0">
                  {selectedPoint.code}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full bg-teal-500/10 text-teal-300 border border-teal-500/20">
                      {selectedPoint.meridian}
                    </span>
                    <span className="text-[9px] text-stone-400">Element: {selectedPoint.elementAssociation}</span>
                  </div>
                  <h3 className="text-2xl font-black mt-1">
                    {selectedPoint.pinyinName} ({selectedPoint.englishName})
                  </h3>
                  <p className="text-xs text-stone-400">{selectedPoint.bodyZone}</p>
                </div>
              </div>

              {/* Pregnancy Warning if applicable */}
              {selectedPoint.isContraindicatedInPregnancy && (
                <div className="p-3.5 rounded-2xl bg-rose-950/40 border border-rose-500/40 flex items-center gap-3 text-rose-200">
                  <AlertTriangle size={18} className="text-rose-400 shrink-0" />
                  <p className="text-xs font-bold leading-relaxed">
                    {selectedPoint.precautions}
                  </p>
                </div>
              )}

              {/* Exact Location & Anatomy */}
              <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/8 space-y-2">
                <p className="text-[8px] font-black uppercase tracking-widest text-teal-400">Precise Anatomical Location</p>
                <p className="text-xs text-stone-200 leading-relaxed font-medium">{selectedPoint.anatomicalLocation}</p>
              </div>

              {/* Side-by-Side: Tradition vs Modern Science */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-5 rounded-2xl bg-amber-950/20 border border-amber-500/25 space-y-2">
                  <p className="text-[8px] font-black uppercase tracking-widest text-amber-300 flex items-center gap-1.5">
                    <Sun size={12} /> What Tradition Says (Jingluo & Qi)
                  </p>
                  <p className="text-xs text-stone-300 leading-relaxed">
                    {selectedPoint.traditionalIndication}
                  </p>
                </div>

                <div className="p-5 rounded-2xl bg-teal-950/20 border border-teal-500/25 space-y-2">
                  <p className="text-[8px] font-black uppercase tracking-widest text-teal-300 flex items-center gap-1.5">
                    <Brain size={12} /> Research notes (not reviewed)
                  </p>
                  <p className="text-xs text-stone-300 leading-relaxed">
                    {selectedPoint.scientificMechanism.clinicalEvidence}
                  </p>
                  <div className="pt-2 border-t border-white/5 space-y-1">
                    <p className="text-[7px] font-bold uppercase tracking-wider text-teal-400">Proposed mechanisms, not established:</p>
                    <ul className="text-[8px] text-stone-400 space-y-0.5">
                      {selectedPoint.scientificMechanism.activeBiomarkers.map((b, i) => (
                        <li key={i}>• {b}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>

              {/* INTERACTIVE GUIDED ACUPRESSURE TIMER */}
              <div className="p-6 rounded-[2rem] bg-gradient-to-br from-teal-950/40 via-stone-900 to-emerald-950/40 border border-teal-500/30 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Activity size={14} className="text-teal-400" />
                    <h4 className="text-xs font-black uppercase tracking-widest text-white">
                      Interactive Acupressure Guide
                    </h4>
                  </div>
                  <span className="text-[9px] text-teal-300 font-bold">
                    Depth: {selectedPoint.howToStimulate.pressureDepth.split('.')[0]}
                  </span>
                </div>

                <p className="text-xs text-stone-300 leading-relaxed">
                  <strong>Technique:</strong> {selectedPoint.howToStimulate.technique}
                </p>

                {/* Live Circular Breathing & Pressure Interface */}
                <div className="p-5 rounded-2xl bg-black/40 border border-white/8 flex flex-col sm:flex-row items-center justify-between gap-6">
                  <div className="flex items-center gap-4">
                    <div className="relative w-24 h-24 flex items-center justify-center">
                      <div className={`absolute inset-0 rounded-full border-2 border-teal-400/30 ${timerRunning ? 'animate-ping' : ''}`} />
                      <div className="w-20 h-20 rounded-full bg-teal-500/10 border border-teal-400/40 flex flex-col items-center justify-center">
                        <span className="text-2xl font-black tabular-nums text-white">
                          {timerRunning ? timerSecondsLeft : selectedPoint.howToStimulate.durationSeconds}s
                        </span>
                        <span className="text-[7px] font-bold uppercase tracking-widest text-teal-300">
                          {timerRunning ? 'Applying' : 'Duration'}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <p className="text-[9px] font-black uppercase tracking-wider text-teal-300">
                        Rhythmic Breath Synchrony:
                      </p>
                      <p className="text-sm font-bold text-white">
                        {timerRunning ? breathPhase : 'Inhale 4s · Exhale 6s'}
                      </p>
                      <p className="text-[8px] text-stone-400">
                        {selectedPoint.howToStimulate.breathingSync}
                      </p>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    {!timerRunning ? (
                      <button
                        onClick={() => startAcupressureTimer(selectedPoint.howToStimulate.durationSeconds)}
                        className="px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-black text-xs font-black uppercase tracking-widest transition-transform hover:scale-105 active:scale-95 flex items-center gap-2"
                      >
                        <Play size={12} /> Start Practice
                      </button>
                    ) : (
                      <button
                        onClick={stopAcupressureTimer}
                        className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-black uppercase tracking-widest transition-all flex items-center gap-2"
                      >
                        <Pause size={12} /> Pause
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MINERAL DEEP DIVE MODAL */}
      <AnimatePresence>
        {selectedMineral && (
          <div className={drawerShade}>
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={drawerPanel}
            >
              <button
                onClick={() => setSelectedMineral(null)}
                aria-label="Close" className="absolute top-5 right-5 z-10 p-2 rounded-full bg-black/60 hover:bg-white/20 text-white/60 hover:text-white"
              >
                <X size={16} />
              </button>

              <div className="pt-8"><SafetyNotice /></div>

              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center font-black text-amber-300 text-2xl">
                  {selectedMineral.elementSymbol}
                </div>
                <div>
                  <span className="text-[9px] font-black uppercase tracking-widest text-amber-400">{selectedMineral.category}</span>
                  <h3 className="text-2xl font-black">{selectedMineral.name}</h3>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/8 space-y-1">
                <p className="text-[8px] font-black uppercase tracking-widest text-amber-400">Biological Role & ATP Cofactor</p>
                <p className="text-xs text-stone-200 leading-relaxed">{selectedMineral.biologicalRole}</p>
              </div>

              {/* Bioavailability Forms */}
              <div className="space-y-2">
                <p className="text-[8px] font-black uppercase tracking-widest text-amber-400">Forms and what they are used for</p>
                <div className="space-y-2">
                  {selectedMineral.formsAndBioavailability.map(f => (
                    <div key={f.form} className="p-3.5 rounded-xl bg-white/[0.02] border border-white/5 space-y-1">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-bold text-white">{f.form}</p>
                        <span className="text-[8px] font-semibold text-amber-300">{f.bestFor}</span>
                      </div>
                      <p className="text-[8px] text-stone-400">{f.absorptionNotes}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Dietary sources & Deficiency signs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/5 space-y-2">
                  <p className="text-[8px] font-black uppercase tracking-widest text-amber-300">Rich Food Sources</p>
                  <p className="text-xs text-stone-300 leading-relaxed">{selectedMineral.dietarySources.join(', ')}</p>
                  {onSourceIngredients && (
                    <button
                      type="button"
                      onClick={() => {
                        const label = `${selectedMineral.name} food sources`;
                        const items = selectedMineral.dietarySources;
                        setSelectedMineral(null);
                        onSourceIngredients({ sourceLabel: label, ingredients: items });
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300 hover:text-emerald-200 underline underline-offset-2 pt-1"
                    >
                      <Sprout size={13} /> Find these locally in Market →
                    </button>
                  )}
                </div>
                <div className="p-4 rounded-2xl bg-rose-950/20 border border-rose-500/20 space-y-1">
                  <p className="text-[8px] font-black uppercase tracking-widest text-rose-300">Deficiency Signs</p>
                  <p className="text-xs text-stone-300 leading-relaxed">{selectedMineral.deficiencySigns.join('; ')}</p>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ENZYME DEEP DIVE MODAL */}
      <AnimatePresence>
        {selectedEnzyme && (
          <div className={drawerShade}>
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={drawerPanel}
            >
              <button
                onClick={() => setSelectedEnzyme(null)}
                aria-label="Close" className="absolute top-5 right-5 z-10 p-2 rounded-full bg-black/60 hover:bg-white/20 text-white/60 hover:text-white"
              >
                <X size={16} />
              </button>

              <div className="pt-8"><SafetyNotice /></div>

              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-teal-500/20 border border-teal-500/40 flex items-center justify-center font-black text-teal-300 text-2xl">
                  <Zap size={24} />
                </div>
                <div>
                  <span className="text-[9px] font-black uppercase tracking-widest text-teal-400">{selectedEnzyme.type}</span>
                  <h3 className="text-2xl font-black">{selectedEnzyme.name}</h3>
                  <p className="text-xs text-stone-300">Natural Source: {selectedEnzyme.naturalSource}</p>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/8 space-y-1">
                <p className="text-[8px] font-black uppercase tracking-widest text-teal-400">Mechanism of Action</p>
                <p className="text-xs text-stone-200 leading-relaxed">{selectedEnzyme.mechanismOfAction}</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-2xl bg-rose-950/20 border border-rose-500/20 space-y-1.5">
                  <p className="text-[8px] font-black uppercase tracking-widest text-rose-300 flex items-center gap-1.5">
                    <Heart size={12} /> Body: reported uses
                  </p>
                  <ul className="space-y-1 text-xs text-stone-300">
                    {selectedEnzyme.bodyBenefits.map((b, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <span className="text-rose-400 mt-1">•</span>
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="p-4 rounded-2xl bg-indigo-950/20 border border-indigo-500/20 space-y-1.5">
                  <p className="text-[8px] font-black uppercase tracking-widest text-indigo-300 flex items-center gap-1.5">
                    <Brain size={12} /> Mind: reported uses
                  </p>
                  <ul className="space-y-1 text-xs text-stone-300">
                    {selectedEnzyme.mindBenefits.map((b, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <span className="text-indigo-400 mt-1">•</span>
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/5 space-y-2">
                <p className="text-[8px] font-black uppercase tracking-widest text-teal-400">Research notes (not reviewed)</p>
                <p className="text-xs text-stone-300 leading-relaxed">{selectedEnzyme.clinicalResearch.summary}</p>
              </div>

              <div className="p-4 rounded-2xl bg-amber-950/20 border border-amber-500/20 space-y-1">
                <p className="text-[8px] font-black uppercase tracking-widest text-amber-300">How it is usually taken</p>
                <p className="text-xs text-stone-200 leading-relaxed">{selectedEnzyme.optimalAdministration}</p>
                <p className="text-[8px] text-rose-300 pt-1 font-semibold">{selectedEnzyme.safetyNotes}</p>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* FOOD & TONIC DEEP DIVE MODAL */}
      <AnimatePresence>
        {selectedFood && (
          <div className={drawerShade}>
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={drawerPanel}
            >
              <button
                onClick={() => setSelectedFood(null)}
                aria-label="Close" className="absolute top-5 right-5 z-10 p-2 rounded-full bg-black/60 hover:bg-white/20 text-white/60 hover:text-white"
              >
                <X size={16} />
              </button>

              <div className="pt-8"><SafetyNotice /></div>

              <div>
                <span className="text-[9px] font-black uppercase tracking-widest text-rose-400">{selectedFood.category} · {selectedFood.originTradition}</span>
                <h3 className="text-2xl font-black mt-1">{selectedFood.name}</h3>
                <p className="text-xs text-stone-300">{selectedFood.subtitle}</p>
              </div>

              <div className="p-4 rounded-2xl bg-amber-950/20 border border-amber-500/20 space-y-1">
                <p className="text-[8px] font-black uppercase tracking-widest text-amber-300">Traditional Lineage & Lore</p>
                <p className="text-xs text-stone-300 leading-relaxed italic">{selectedFood.traditionalLore}</p>
              </div>

              <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/8 space-y-1">
                <p className="text-[8px] font-black uppercase tracking-widest text-rose-400">Research notes (not reviewed)</p>
                <p className="text-xs text-stone-200 leading-relaxed">{selectedFood.scientificBacking}</p>
                <div className="pt-2 flex flex-wrap gap-1.5">
                  {selectedFood.keyCompounds.map((c, i) => (
                    <span key={i} className="px-2 py-0.5 rounded-full text-[8px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/25">
                      {c}
                    </span>
                  ))}
                </div>
              </div>

              {/* Recipe & Ritual */}
              <div className="p-6 rounded-[2rem] bg-gradient-to-br from-rose-950/30 via-stone-900 to-amber-950/30 border border-rose-500/30 space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-black uppercase tracking-widest text-rose-300 flex items-center gap-2">
                    <Droplets size={14} /> Sacred Preparation Ritual
                  </h4>
                  <span className="text-[8px] text-stone-400">Timing: {selectedFood.recipeOrRitual.optimalTiming}</span>
                </div>

                <div className="space-y-2">
                  <p className="text-[8px] font-black uppercase tracking-widest text-stone-400">Ingredients</p>
                  <ul className="space-y-1.5 text-xs text-stone-200">
                    {selectedFood.recipeOrRitual.ingredients.map((ing, i) => (
                      <li key={i} className="flex items-start justify-between gap-2">
                        <span className="flex items-start gap-2">
                          <span className="text-rose-400">✓</span>
                          <span>{ing}</span>
                        </span>
                        {onSourceIngredients && (
                          <button
                            type="button"
                            onClick={() => {
                              const label = `${selectedFood.name} · ${ing}`;
                              setSelectedFood(null);
                              onSourceIngredients({ sourceLabel: label, ingredients: [ing] });
                            }}
                            className="shrink-0 text-[11px] font-semibold text-emerald-300 hover:text-emerald-200 underline underline-offset-2"
                          >
                            Find locally
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                  {onSourceIngredients && (
                    <button
                      type="button"
                      onClick={() => {
                        const label = selectedFood.name;
                        const items = selectedFood.recipeOrRitual.ingredients;
                        setSelectedFood(null);
                        onSourceIngredients({ sourceLabel: label, ingredients: items });
                      }}
                      className={`${primary} w-full mt-2`}
                    >
                      <Sprout size={15} /> Match all recipe ingredients in Local Market
                    </button>
                  )}
                </div>

                <div className="space-y-2 pt-2 border-t border-white/5">
                  <p className="text-[8px] font-black uppercase tracking-widest text-stone-400">Step-by-Step Directions</p>
                  <ol className="space-y-2 text-xs text-stone-300 list-decimal pl-4">
                    {selectedFood.recipeOrRitual.steps.map((step, i) => (
                      <li key={i} className="leading-relaxed">{step}</li>
                    ))}
                  </ol>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MIND-BODY & MARTIAL MOVEMENT MODAL */}
      <AnimatePresence>
        {selectedPractice && (
          <div className={drawerShade}>
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={drawerPanel}
            >
              <button
                onClick={() => setSelectedPractice(null)}
                aria-label="Close" className="absolute top-5 right-5 z-10 p-2 rounded-full bg-black/60 hover:bg-white/20 text-white/60 hover:text-white"
              >
                <X size={16} />
              </button>

              <div className="pt-8"><SafetyNotice /></div>

              <div>
                <span className="text-[9px] font-black uppercase tracking-widest text-sky-400">{selectedPractice.system} · {selectedPractice.lineage}</span>
                <h3 className="text-2xl font-black mt-1">{selectedPractice.name}</h3>
                <p className="text-xs text-stone-300 mt-2 leading-relaxed">{selectedPractice.summary}</p>
              </div>

              {/* Side by side: Tradition vs Science */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-2xl bg-amber-950/20 border border-amber-500/20 space-y-1.5">
                  <p className="text-[8px] font-black uppercase tracking-widest text-amber-300 flex items-center gap-1.5">
                    <Sun size={12} /> What Tradition Says (Qi & Dantian)
                  </p>
                  <p className="text-xs text-stone-300 leading-relaxed">{selectedPractice.whatTraditionSays}</p>
                </div>

                <div className="p-4 rounded-2xl bg-sky-950/20 border border-sky-500/20 space-y-1.5">
                  <p className="text-[8px] font-black uppercase tracking-widest text-sky-300 flex items-center gap-1.5">
                    <Brain size={12} /> Research notes (not reviewed)
                  </p>
                  <p className="text-xs text-stone-300 leading-relaxed">{selectedPractice.whatModernScienceSays}</p>
                </div>
              </div>

              {/* Core movements & breath sync */}
              <div className="space-y-3">
                <p className="text-[9px] font-black uppercase tracking-widest text-sky-400">Core Kinetic Movements & Breath Pacing</p>
                <div className="space-y-3">
                  {selectedPractice.coreMovementsOrTechniques.map((m, i) => (
                    <div key={i} className="p-4 rounded-2xl bg-white/[0.02] border border-white/6 space-y-2">
                      <div className="flex items-center justify-between">
                        <h5 className="text-xs font-bold text-white">{m.name}</h5>
                        <span className="text-[8px] text-sky-300 font-semibold">{m.targetFasciaOrEnergyConduit}</span>
                      </div>
                      <p className="text-xs text-stone-300 leading-relaxed">{m.instruction}</p>
                      <div className="p-2 rounded-xl bg-sky-950/30 border border-sky-500/20 text-[9px] text-sky-200">
                        <strong>Breath Cadence:</strong> {m.breathCoordination}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* SYNTHESIS ESSAY READER MODAL */}
      <AnimatePresence>
        {activeEssayId && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-stone-950 border border-amber-500/30 rounded-[2.5rem] shadow-2xl p-6 sm:p-10 space-y-6 text-white no-scrollbar"
            >
              <button
                onClick={() => setActiveEssayId(null)}
                aria-label="Close" className="absolute top-5 right-5 z-10 p-2 rounded-full bg-black/60 hover:bg-white/20 text-white/60 hover:text-white"
              >
                <X size={16} />
              </button>

              {(() => {
                const essay = HOLISTIC_SYNTHESIS_ESSAYS.find(e => e.id === activeEssayId);
                if (!essay) return null;
                return (
                  <div className="space-y-6">
                    <div className="space-y-2 border-b border-white/10 pb-4">
                      <span className="text-[9px] font-black uppercase tracking-widest text-amber-400">
                        {essay.author} · {essay.readTimeMinutes} min read
                      </span>
                      <h2 className="text-2xl sm:text-3xl font-black">{essay.title}</h2>
                      <p className="text-sm text-stone-300/80 italic">{essay.subtitle}</p>
                    </div>

                    <div className="prose prose-invert prose-stone max-w-none text-stone-300 text-sm leading-relaxed space-y-4">
                      {essay.content.split('\n\n').map((paragraph, idx) => (
                        <p key={idx} className="whitespace-pre-line">
                          {paragraph.trim()}
                        </p>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {!acknowledged && (selectedHerb || selectedMineral || selectedEnzyme || selectedFood || selectedPractice || selectedPoint || activeEssayId) && (
        <Acknowledge
          onAccept={() => {
            try { window.localStorage.setItem(ACK_KEY, new Date().toISOString()); } catch { /* storage blocked: ask again next time */ }
            setAcknowledged(true);
          }}
          onClose={() => {
            setSelectedHerb(null); setSelectedMineral(null); setSelectedEnzyme(null); setSelectedFood(null);
            setSelectedPractice(null); setSelectedPoint(null); setActiveEssayId(null);
            stopAcupressureTimer();
          }}
        />
      )}
    </div>
  );
};

export default HolisticHealthView;
