import React, { useState, useEffect } from 'react';
import { recordHabit } from '../services/habitsService';
import { Article, UserProfile, Comment } from '../types';
import { 
  ChevronLeft, 
  Share2, 
  Heart, 
  MessageSquare, 
  Bookmark, 
  Play, 
  Pause, 
  Volume2,
  Clock,
  UserPlus,
  MoreHorizontal,
  X,
  Quote
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useGlobalPlayerState } from '../contexts/GlobalPlayerContext';
import { subscribeToComments, postComment, auth } from '../services/backendService';
import CommentSection, { type CommentMedia } from './CommentSection';
import The411 from './The411';
import PlajahPlusPill from './PlajahPlusPill';
import { ArticleNotices, ArticleTelaBody, useLiveArticle } from './journalist/ArticleTelaBody';
import { OutletJoinCard, OutletMembershipBadge } from './journalist/OutletJoinCard';
import { fetchArticleBody, type ArticleBodyResult } from '../services/journalist/outletClient';
import { isRetracted } from '../services/journalist/correctionLog';
import { getJournalistBadge } from '../services/journalist/newsroomStore';
import { CANVAS_BRAND } from '../services/tela/telaBrand';

interface ArticleViewProps {
  article: Article;
  onBack: () => void;
  onVisitUser?: (uid: string) => void;
  currentUser: UserProfile | null;
}

const ArticleView: React.FC<ArticleViewProps> = ({ article: articleProp, onBack, onVisitUser, currentUser }) => {
  // Live article doc: a correction or new Tela version published elsewhere appears without a reload.
  const liveArticle = useLiveArticle(articleProp);
  // Members-only stories: the body comes from the server, which decides whether this reader may have it.
  const [privateBody, setPrivateBody] = useState<ArticleBodyResult | null | 'loading'>(null);
  useEffect(() => {
    if (!liveArticle.bodyPrivate) { setPrivateBody(null); return; }
    let live = true; setPrivateBody('loading');
    fetchArticleBody(liveArticle.id).then(b => { if (live) setPrivateBody(b); }).catch(() => { if (live) setPrivateBody(null); });
    return () => { live = false; };
  }, [liveArticle.id, liveArticle.bodyPrivate, liveArticle.tela?.versionId, currentUser?.uid]);
  const locked = !!liveArticle.bodyPrivate && privateBody !== 'loading' && privateBody?.access !== 'FULL';
  const previewInfo = privateBody && privateBody !== 'loading' && privateBody.access === 'PREVIEW' ? privateBody : null;
  const article = liveArticle.bodyPrivate && privateBody && privateBody !== 'loading' && privateBody.access === 'FULL'
    ? { ...liveArticle, blocks: privateBody.blocks, bodyText: privateBody.bodyText, bodyHtml: privateBody.bodyHtml }
    : liveArticle;
  const [viewVersion, setViewVersion] = useState<string | undefined>(undefined);
  const [classic, setClassic] = useState(() => { try { return localStorage.getItem('plajah_article_classic') === '1'; } catch { return false; } });
  const [shareNote, setShareNote] = useState('');
  // Verified-journalist badge: set only by Plajah staff after reviewing a press credential (never self-granted).
  const [badge, setBadge] = useState<{ verified: boolean; outlet?: string } | null>(null);
  useEffect(() => { let live = true; if (article.authorId) getJournalistBadge(article.authorId).then(b => { if (live) setBadge(b); }); return () => { live = false; }; }, [article.authorId]);
  const useTela = !classic && !!article.blocks;
  const toggleClassic = () => setClassic(c => { const n = !c; try { localStorage.setItem('plajah_article_classic', n ? '1' : '0'); } catch { /* storage blocked */ } return n; });
  const shareArticle = async () => {
    const url = `${window.location.origin}/?type=article&id=${encodeURIComponent(article.id)}`;
    try {
      if (navigator.share) await navigator.share({ title: article.title, text: article.subtitle || article.title, url });
      else { await navigator.clipboard.writeText(url); setShareNote('Link copied'); setTimeout(() => setShareNote(''), 2000); }
    } catch { /* share dismissed */ }
  };
  useEffect(() => {
    if (currentUser) void recordHabit({ id: article.id, kind: 'ARTICLE', title: article.title, ownerName: article.authorName });
  }, [article.id, currentUser?.uid]);
  const [isLiked, setIsLiked] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<Comment[]>([]);
  const [activeAudio, setActiveAudio] = useState<string | null>(null);
  const { theme } = useGlobalPlayerState();

  useEffect(() => {
    const unsubscribe = subscribeToComments(article.id, null, null, setComments, 'articles');
    return () => unsubscribe();
  }, [article.id]);

  const handlePostComment = async (text: string, parentId?: string, _mediaTimestamp?: number, media?: CommentMedia) => {
    if (!currentUser) return;
    await postComment(article.id, {
      author: currentUser.displayName || 'Reader',
      text,
      ...media,
      timestamp: Date.now(),
      parentId: parentId || undefined
    }, 'articles');
  };

  const formatTime = (time: number) => {
    const date = new Date(time);
    return date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  };

  return (
    <div data-article-root className="fixed inset-0 bg-[var(--bg-color)] z-[90] flex flex-col overflow-hidden select-none pb-32 lg:pb-40 text-[var(--text-primary)]">
      {/* Print / Save as PDF: the article only, full length, light paper, no chrome. */}
      <style>{`@media print {
        body * { visibility: hidden !important; }
        [data-article-root], [data-article-root] * { visibility: visible !important; }
        [data-article-root] { position: static !important; overflow: visible !important; height: auto !important; padding: 0 !important; background: #fff !important; color: #000 !important; }
        [data-article-root] .overflow-y-auto { overflow: visible !important; }
        [data-article-root] header, [data-article-root] footer, [data-article-root] [aria-label='Share article'], [data-article-root] button { display: none !important; }
        [data-article-root] [data-tela-article] > * { break-inside: avoid-page; }
        @page { margin: 14mm; }
      }`}</style>
      {/* Top Bar */}
      <header className="h-20 bg-[var(--bg-color)]/80 backdrop-blur-xl border-b border-white/5 flex items-center justify-between px-8 z-50 shrink-0">
        <div className="flex items-center gap-6">
          <button onClick={onBack} className="p-3 hover:bg-white/10 rounded-full transition-all opacity-60 hover:opacity-100">
            <ChevronLeft size={24} />
          </button>
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full overflow-hidden border border-white/10">
              <img src={article.authorPhoto || null} alt={article.authorName} className="w-full h-full object-cover" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <p className="text-[10px] font-black uppercase tracking-widest">{article.authorName}</p>
                {badge?.verified && <span title={badge.outlet ? `Verified journalist, ${badge.outlet}` : 'Verified journalist'} className="text-[8px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded-full" style={{ color: '#06D6A0', border: '1px solid #06D6A055' }}>Verified journalist</span>}
                <PlajahPlusPill creatorId={article.authorId} creatorName={article.authorName} size="XS" />
              </div>
              <p className="text-[8px] font-bold opacity-40 uppercase tracking-widest">{formatTime(article.timestamp)}</p>
              {article.publicationId && <button type="button" className="mt-0.5 text-[14px] font-semibold underline underline-offset-2" onClick={() => window.dispatchEvent(new CustomEvent('plajah:openOutlet', { detail: { publicationId: article.publicationId } }))}>See the outlet</button>}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <button onClick={() => window.print()} aria-label="Print or save as PDF" title="Print or save as PDF" className="p-3 rounded-full transition-all hover:bg-white/10 opacity-40 hover:opacity-100 text-[10px] font-black uppercase tracking-widest">PDF</button>
          <button onClick={shareArticle} aria-label="Share article" title={shareNote || 'Share'} className="p-3 rounded-full transition-all hover:bg-white/10 opacity-40 hover:opacity-100">
            <Share2 size={20} />
          </button>
          <button className="p-3 rounded-full transition-all hover:bg-white/10 opacity-40 hover:opacity-100">
            <Bookmark size={20} />
          </button>
          <button 
            onClick={() => setShowComments(!showComments)}
            className={`p-3 rounded-full transition-all ${showComments ? 'bg-[var(--text-primary)] text-[var(--bg-color)]' : 'hover:bg-white/10 opacity-40 hover:opacity-100'}`}
          >
            <MessageSquare size={20} />
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto custom-scrollbar">
        <div className="max-w-4xl mx-auto px-6 lg:px-12 py-16">
          {/* Cover */}
          {!useTela && article.coverImage && (
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="w-full aspect-video rounded-[3rem] overflow-hidden shadow-3xl mb-16 border border-white/5"
            >
              <img src={article.coverImage || null} alt={article.title} className="w-full h-full object-cover" />
            </motion.div>
          )}

          {/* Title Section */}
          <div className="mb-16">
            <div className="flex items-center gap-4 mb-6">
              <span className="px-3 py-1 bg-small-orange/10 text-small-orange text-[10px] font-black uppercase tracking-widest rounded-full">
                {article.category || 'Article'}
              </span>
              <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest opacity-20">
                <Clock size={12} />
                <span>{article.readTime || 5} min read</span>
              </div>
            </div>
            {!useTela && <h1 className="text-6xl md:text-[12rem] font-black uppercase tracking-tighter text-white leading-[0.8] italic select-none">{article.title}</h1>}
            {!useTela && article.subtitle && <p className="text-xl lg:text-2xl opacity-60 font-medium italic leading-relaxed mb-6">{article.subtitle}</p>}
            {useTela && <h1 className="sr-only">{article.title}</h1>}
            
            <The411 itemId={article.id} itemType="ARTICLE" title={article.title} author={article.authorName} />
          </div>

          {/* Public correction log: retractions pin to the top; never a silent edit */}
          <ArticleNotices
            notices={article.notices as any}
            currentVersionId={article.tela?.versionId}
            viewingVersionId={viewVersion}
            onViewVersion={v => { setViewVersion(v); }}
          />
          {isRetracted(article.notices as any) && !viewVersion && <p className="text-xs mb-6 opacity-60">The text below is kept for the record.</p>}

          {/* Tela-rendered body (Tela articles, and legacy block articles through the read-only bridge) */}
          {article.bodyPrivate && article.publicationId && !locked && <OutletMembershipBadge publicationId={article.publicationId} />}
          {locked && (
            <OutletJoinCard
              publicationId={previewInfo?.publicationId || article.publicationId || null}
              preview={previewInfo?.preview || article.preview || ''}
              reason={previewInfo?.reason}
              signedIn={!!currentUser}
            />
          )}
          {useTela && !locked && privateBody !== 'loading' && <ArticleTelaBody article={article} versionOverride={viewVersion} />}
          {useTela && article.disclosures && (article.disclosures.aiAssisted || article.disclosures.sponsored || article.disclosures.affiliateLinks || article.disclosures.conflictOfInterest) && (
            <aside aria-label="Disclosures" className="mt-8 text-xs opacity-70 border-t border-white/10 pt-4 flex flex-col gap-1">
              {article.disclosures.aiAssisted && <p>AI disclosure: {article.disclosures.aiNote || 'AI tools were used in producing this article.'}</p>}
              {article.disclosures.sponsored && <p>Sponsored content{article.disclosures.sponsorName ? ` (${article.disclosures.sponsorName})` : ''}.</p>}
              {article.disclosures.affiliateLinks && <p>This article contains affiliate links; the publisher may earn a commission.</p>}
              {article.disclosures.conflictOfInterest && <p>Conflict of interest: {article.disclosures.conflictNote || 'the author disclosed a relationship relevant to this story.'}</p>}
            </aside>
          )}
          <button type="button" onClick={toggleClassic} className="mt-6 text-[10px] uppercase tracking-widest opacity-30 hover:opacity-70 underline">{useTela ? 'Classic view' : `${CANVAS_BRAND} view`}</button>

          {/* Content Blocks (classic view) */}
          <div className={useTela ? 'hidden' : 'space-y-12'}>
            {(useTela || locked ? [] : article.blocks).map(block => (
              <div key={block.id} className="relative group">
                {block.type === 'HEADING' && (
                  <h2 className="text-3xl lg:text-4xl font-black uppercase tracking-tight mt-20 mb-8">
                    {block.content}
                  </h2>
                )}

                {block.type === 'TEXT' && (
                  <p className="text-lg lg:text-xl leading-relaxed opacity-80 font-medium whitespace-pre-wrap">
                    {block.content}
                  </p>
                )}

                {block.type === 'QUOTE' && (
                  <div className="relative py-12 px-12 my-12 bg-white/[0.02] rounded-[2.5rem] border border-white/5">
                    <Quote className="absolute top-8 left-8 text-small-orange/20" size={48} />
                    <p className="text-2xl lg:text-3xl font-display font-black italic leading-tight relative z-10 text-[var(--text-primary)]">
                      "{block.content}"
                    </p>
                  </div>
                )}

                {block.type === 'IMAGE' && (
                  <div className={`my-12 ${
                    block.layout === 'LEFT' ? 'lg:float-left lg:w-1/2 lg:mr-12 mb-8' : 
                    block.layout === 'RIGHT' ? 'lg:float-right lg:w-1/2 lg:ml-12 mb-8' : 
                    'w-full'
                  }`}>
                    <div className="rounded-[2rem] overflow-hidden shadow-2xl border border-white/10">
                      <img src={block.content || null} alt={block.caption} className="w-full h-auto" />
                    </div>
                    {block.caption && (
                      <p className="text-[10px] font-bold uppercase tracking-widest text-white/30 mt-4 text-center">
                        {block.caption}
                      </p>
                    )}
                  </div>
                )}

                {block.type === 'AUDIO' && (
                  <div className="my-12 p-8 bg-white/5 rounded-[2.5rem] border border-white/10 flex items-center gap-6">
                    <button 
                      onClick={() => setActiveAudio(activeAudio === block.id ? null : block.id)}
                      className="w-16 h-16 rounded-full bg-small-orange flex items-center justify-center shadow-xl hover:scale-105 transition-all"
                    >
                      {activeAudio === block.id ? <Pause size={24} fill="white" /> : <Play size={24} fill="white" className="ml-1" />}
                    </button>
                    <div className="flex-1">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[10px] font-black uppercase tracking-widest opacity-40">Audio Commentary</span>
                        <span className="text-[10px] font-black uppercase tracking-widest opacity-40">0:00 / 3:45</span>
                      </div>
                      <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
                        <div className="w-1/4 h-full bg-small-orange" />
                      </div>
                    </div>
                    <Volume2 size={20} className="opacity-20" />
                  </div>
                )}

                {block.type === 'VIDEO' && (
                  <div className="my-12 aspect-video bg-black rounded-[2.5rem] overflow-hidden border border-white/10 shadow-3xl">
                    <video src={block.content || null} controls className="w-full h-full object-cover" />
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Author Footer */}
          <footer className="mt-32 pt-16 border-t border-white/5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-6">
                <div 
                  onClick={() => onVisitUser?.(article.authorId)}
                  className="w-20 h-20 rounded-full overflow-hidden border-2 border-small-orange cursor-pointer hover:scale-105 transition-all"
                >
                  <img src={article.authorPhoto || null} alt={article.authorName} className="w-full h-full object-cover" />
                </div>
                <div>
                  <h3 className="text-2xl font-black uppercase tracking-tighter">{article.authorName}</h3>
                  <p className="text-xs font-bold opacity-40 uppercase tracking-widest mb-4">Writer & Journalist</p>
                  <div className="flex items-center gap-3 flex-wrap">
                    <button className="flex items-center gap-2 px-6 py-2 bg-[var(--text-primary)] text-[var(--bg-color)] rounded-full text-[10px] font-black uppercase tracking-widest hover:scale-105 transition-all">
                      <UserPlus size={14} /> Follow Author
                    </button>
                    <PlajahPlusPill creatorId={article.authorId} creatorName={article.authorName} />
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-4">
                <button 
                  onClick={() => setIsLiked(!isLiked)}
                  className={`flex items-center gap-2 px-6 py-3 rounded-full border transition-all ${isLiked ? 'bg-red-500 border-red-500 text-white' : 'border-white/10 opacity-40 hover:opacity-100'}`}
                >
                  <Heart size={16} fill={isLiked ? 'white' : 'none'} />
                  <span className="text-xs font-black uppercase tracking-widest">{article.likesCount + (isLiked ? 1 : 0)}</span>
                </button>
              </div>
            </div>
          </footer>
        </div>
      </div>

      {/* Comments Sidebar */}
      <AnimatePresence>
        {showComments && (
          <motion.div 
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            className="fixed inset-y-0 right-0 w-full lg:w-[450px] bg-black/90 backdrop-blur-3xl border-l border-white/10 z-[100] flex flex-col"
          >
            <div className="p-8 border-b border-white/5 flex items-center justify-between">
              <h3 className="text-xl font-black uppercase tracking-tighter">Responses</h3>
              <button onClick={() => setShowComments(false)} className="p-2 hover:bg-white/10 rounded-full transition-all">
                <X size={24} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-8 custom-scrollbar">
              <CommentSection 
                comments={comments}
                onPostComment={handlePostComment}
                currentUser={currentUser}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default ArticleView;
