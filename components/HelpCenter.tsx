import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  HelpCircle, Book, Play, ChevronRight, Search,
  Music2, Video, Newspaper, BookOpen, Radio,
  Gamepad2, GraduationCap, Ticket, Camera,
  MessageSquare, Settings, Database, Megaphone,
  ArrowLeft, Info, Sparkles, ShieldCheck, Tv, Trash2,
  Film, Users, Globe, Award, ShoppingBag,
  FlaskConical, DollarSign, Zap, Split, CreditCard, Wallet,
  Sliders, Lightbulb, Layers, HeartPulse, Building2, MonitorPlay,
} from 'lucide-react';
import { FeatureTutorialModal } from './tutorial/FeatureTutorialModal';
import { LEGAL_LAUNCHED } from '../services/legal/terms';
const DMCARequestForm = React.lazy(() => import('./DMCARequestForm'));
import { getTutorialForFeature, TUTORIAL_REGISTRY, FeatureTutorial } from '../services/tutorial/tutorialRegistry';
import { MUSIC_ENGINE_BRAND } from '../services/tela/telaBrand';

interface HelpSection {
  id: string;
  title: string;
  icon: any;
  description: string;
  features: {
    name: string;
    description: string;
    tutorial?: string;
  }[];
}

const helpSections: HelpSection[] = [
  {
    id: 'discovery',
    title: 'Front Row',
    icon: Database,
    description: 'The central hub for all platform content. Browse music, videos, movies, TV, books, games, and more — no account required.',
    features: [
      {
        name: 'Browsing Without an Account',
        description: 'You do not need to create an account to explore Plajah. On the landing page, click "Enter as Guest" to immediately access all public content across every section — music, videos, movies, TV, articles, games, and more. Sign in only when you want to upload, interact, or personalize your experience.'
      },
      {
        name: 'Navigating Between Sections',
        description: 'Use the sidebar navigation to jump between Chora (music), Reello (videos), Cinema (movies & TV), Newsstand (articles), Radio, Games, Clubs, Sports, Classrooms, and more. Each section has its own genre filters and discovery layout. On mobile, tap the menu icon to open the navigation sidebar.'
      },
      {
        name: 'Search',
        description: 'Click the search icon at the top of any page and type any artist name, album title, video title, or keyword. Results appear instantly across all content types. Use the filter chips (Music, Video, Article, Profile) below the search bar to narrow results to a specific content type.'
      },
      {
        name: 'Genre Filtering',
        description: 'Each content section — Music, Video, Movies, TV — has horizontal genre chips at the top of the page. Click any genre (Hip-Hop, Rock, Drama, Comedy, Trailers, etc.) to filter the entire view instantly. Click "All" to reset the filter and show everything again.'
      },
      {
        name: 'Discovering New Artists',
        description: 'Front Row surfaces content from all creators in chronological order, most recent first. Follow an artist from their profile page to see their new releases prioritized. The "New Arrivals" rows on each section page spotlight the freshest drops.'
      }
    ]
  },
  {
    id: 'music',
    title: 'Music (Chora)',
    icon: Music2,
    description: 'Stream albums, singles, playlists, podcasts, and radio — the full Chora music ecosystem.',
    features: [
      {
        name: 'Playing Music',
        description: 'Click any album cover or track title to start playback instantly. The mini-player appears at the bottom of the screen with controls for play/pause, previous, next, volume, and shuffle. Press the spacebar anywhere on the platform as a quick play/pause shortcut. Tap the mini-player to expand it to full view.'
      },
      {
        name: 'Artist Radio',
        description: 'On any artist\'s profile page, click the "Artist Radio" button to launch an algorithmically curated radio stream built from that artist\'s catalog and similar music. The station plays continuously and auto-selects tracks based on genre, mood, and listening patterns. No setup required — just click and let it run.'
      },
      {
        name: 'Creating & Managing Playlists',
        description: 'While browsing music, open any track\'s action menu (the three dots) and select "Add to Playlist." Create a new playlist or add to an existing one. Access all your playlists from your profile under the Library tab. Playlists can be set to public so fans can follow them, or kept private.'
      },
      {
        name: 'Radio Stations',
        description: 'Go to the Radio section from the main navigation. Browse curated stations by genre — each station plays a continuous mix of music from Plajah creators. Some stations include creator-recorded station IDs and custom ad spots. Click a station to start streaming; it continues playing as you navigate the site.'
      },
      {
        name: 'Podcasts',
        description: 'Podcasts live inside the Music section under the Podcasts tab. Search a show name or browse by topic. Episodes play in the same mini-player as music. Creators can configure per-episode ad markers, sponsor read slots, and episode descriptions with chapter timestamps.'
      },
      {
        name: 'Hide N Seek Discovery',
        description: 'Hide N Seek is a discovery game where creators hide tracks across the platform. Watch for the "?" icon on certain pages and content. Finding a hidden track plays it and may award you PlajahBucks as a reward. It\'s how creators reward their most engaged, curious fans.'
      }
    ]
  },
  {
    id: 'video',
    title: 'Video (Reello)',
    icon: Video,
    description: 'Watch, upload, go live, and run your video channel. Reello is the full-featured video layer of Plajah.',
    features: [
      {
        name: 'Watching Videos',
        description: 'Click any video thumbnail to open the player. The player supports full-screen, volume control, and playback speed adjustment. Videos auto-advance to the next item in a playlist or feed. Double-click the video area to toggle full-screen instantly.'
      },
      {
        name: 'Uploading a Video',
        description: 'Click the Upload button at the top right of the Reello page — it is always visible. If you are not signed in, clicking it will prompt you to sign in first. Once in, select your video file (MP4, MOV, etc.), add a title, description, thumbnail, and genre tags. Toggle Public or Private before saving.'
      },
      {
        name: 'Going Live',
        description: 'Click the "Go Live" button at the top of the Reello page to start a live stream. You\'ll be prompted to connect a streaming source — RTMP, YouTube Live, Twitch, or a custom stream URL. Your live feed appears on your profile and on Plajah TV for all viewers to discover.'
      },
      {
        name: 'Video Playlists',
        description: 'In your Video Manager, click the Playlists tab to create and organize video collections. Add any video to a playlist from its action menu. Share the playlist link with fans — it auto-plays videos in order. Playlists can be public or private.'
      },
      {
        name: 'Importing from YouTube',
        description: 'In Creator Studio under Video Manager, click "YouTube Import" and paste a YouTube video URL. The platform embeds the video natively in your Reello profile. YouTube-imported videos appear in your library, are playable on-platform, and can be added to your FAST channel.'
      },
      {
        name: 'Stories (24-Hour Content)',
        description: 'Post a Story from your creator dashboard — a short video or image visible on your profile for 24 hours before it disappears. Stories appear in the horizontal Stories bar at the top of the main feed. Fans tap your story circle to watch it. Use stories for announcements, behind-the-scenes moments, and quick updates.'
      }
    ]
  },
  {
    id: 'taleo',
    title: 'Movies & TV (Cinema)',
    icon: Film,
    description: 'Browse a curated library of movies, TV series, trailers, and classic public domain films.',
    features: [
      {
        name: 'Browsing Movies',
        description: 'Navigate to Cinema from the main sidebar. Movies are displayed in a cinematic poster grid. Use the genre chips (Action, Drama, Comedy, Horror, Sci-Fi, Documentary, etc.) to filter the view. Click any poster to open the full detail page with cast, synopsis, year, and the video player.'
      },
      {
        name: 'Watching TV Series',
        description: 'TV shows are organized by season and episode. Open a show\'s detail page and select a season from the season dropdown. Episodes list with numbers, titles, and runtimes. Click an episode to play it. The player remembers your position so you can resume right where you stopped.'
      },
      {
        name: 'Trailers Filter',
        description: 'Select "Trailers" from the genre chips in Movies or TV to filter the entire view to trailers only. Creators tag their trailers using the "trailer" content subtype — they automatically surface in this filtered view for quick browsing before committing to a full film.'
      },
      {
        name: 'Public Domain Content',
        description: 'Cinema includes classic public domain films sourced from the Internet Archive. These films appear in the library automatically and can be added to any user\'s FAST channel for free. Look for the public domain badge on posters — these are always free to watch with no restrictions or paywalls.'
      },
      {
        name: 'Creating a Movie or TV Series Project',
        description: 'In Creator Studio, go to Video Manager and click "Add to Project." Create a new Movie or TV Series project. For TV series, add episodes and assign them to seasons. Publish the project and it appears in Cinema with full metadata — cover art, cast, genre, synopsis, release year, and a proper episode browser.'
      }
    ]
  },
  {
    id: 'creator',
    title: 'Creator Studio',
    icon: Settings,
    description: 'Your command center for uploading, organizing, and distributing all your creative work across every format.',
    features: [
      {
        name: 'Uploading Music & Albums',
        description: 'In Creator Studio, click "Deploy Art" or open Music Manager. Click "New Album" — upload your cover art, set the title, artist name, genre, and release year. Then upload individual tracks (MP3 or WAV). You can price the album, individual tracks, or make everything free. Hit Publish when your project is ready.'
      },
      {
        name: 'Publishing Articles',
        description: 'Click "Write Article" in Creator Studio to open the block-based article editor. Add text blocks, headers, images, embedded audio clips, video embeds, and pull quotes. Articles publish to the Newsstand and appear on your profile. You can also lock articles for Backstage members only.'
      },
      {
        name: 'Video Manager',
        description: 'Video Manager shows all your uploaded videos in one organized grid. From here you can edit video details, toggle videos into your FAST channel, optimize videos for adaptive streaming for better performance, add videos to movie or TV series projects, manage playlists, or delete content.'
      },
      {
        name: 'Privacy & Access Control',
        description: 'Every piece of content — music, video, article, book — has a privacy control. Set it to Public (visible to everyone), Private (only you), or Exclusive (Backstage members only). For paid content, set a price and visitors see a preview until they purchase. You can change these settings any time.'
      },
      {
        name: 'Merch Store Setup',
        description: 'Open the Merchant section in Creator Studio and click "Add Product." Upload up to 4 product photos, set a title, price, and category (Apparel, Music, Accessories, Digital, Collectibles). Products appear immediately on your profile\'s Store tab. Plajah charges zero additional platform fees on sales.'
      },
      {
        name: 'World Builder',
        description: 'Create a full interactive universe for your creative IP — fiction, brand, music project, or any concept. Add characters with bios and stats, write lore entries, build timelines, and connect all your content. The World Graph renders everything as an interactive 3D force graph fans can explore. Go to Creator Studio and click "Create World" to begin.'
      }
    ]
  },
  {
    id: 'fast',
    title: 'FAST Channel',
    icon: Tv,
    description: 'Run your own 24/7 Free Ad-Supported Streaming TV channel. Automatic scheduling, bumpers, ads, and live interruptions — no technical setup needed.',
    features: [
      {
        name: 'Enabling Your FAST Channel',
        description: 'In Video Manager, find the FAST Channel toggle at the top of the page and switch it on. Once enabled, a "Watch Channel" button appears on your public profile so fans can tune in from anywhere without an account. The platform immediately begins looping your eligible content 24/7.'
      },
      {
        name: 'Adding Videos to Your Channel',
        description: 'In Video Manager, each video card has an "Add to FAST Channel" button. Toggle it on for any video you want in the rotation. The platform automatically builds and loops a 24/7 schedule from your enabled videos. Add or remove videos at any time and the schedule updates instantly.'
      },
      {
        name: 'Managing the Schedule',
        description: 'Click "Manage Channel" (visible when your FAST channel is on) to open the Channel Manager. In the Schedule tab, you can drag and drop content slots to reorder your lineup, add ad breaks between content blocks, and schedule live interruptions — slots where your FAST channel hands off to your live stream at a specified date and time.'
      },
      {
        name: 'Channel Bumpers',
        description: 'In the Channel Manager\'s Bumpers tab, upload short video clips used as Intros, Outros, Station IDs, and Transitions. The platform automatically inserts these bumpers between content blocks according to your settings. Bumpers give your channel a polished, professional broadcast feel without any manual scheduling.'
      },
      {
        name: 'Ad Settings & Commercial Breaks',
        description: 'In the Ads & Breaks tab, set your ad frequency — how often commercial breaks appear (every 5 to 60 minutes) — and ad duration per break (30 seconds to 3 minutes). You can also mark specific timestamps within individual videos as ad insertion points for mid-roll placements. If you set nothing, the platform configures this automatically.'
      },
      {
        name: 'Dual Feed — FAST + Live Simultaneously',
        description: 'Your FAST channel and live stream can run at the same time. Viewers watching your channel see tab controls to switch between your FAST feed and your live stream. In Channel Manager, schedule a "live interruption" — at the set time your FAST channel automatically switches to your live stream, then returns to FAST after the configured maximum duration expires.'
      },
      {
        name: 'Asset Sharing & Platform Library',
        description: 'In the Assets tab of Channel Manager, grant other creators access to your FAST channel content — per video or your entire library, free or for a monthly price. In the Library tab, add your videos to the platform-wide FAST content library so any creator can include them in their own channel schedule. Public domain films from Cinema can also be added to any FAST channel.'
      }
    ]
  },
  {
    id: 'worlds',
    title: 'World Builder',
    icon: Globe,
    description: 'Build fully interactive universes for your creative IP — characters, lore, timelines, and 3D graph visualization.',
    features: [
      {
        name: 'Creating a World',
        description: 'In Creator Studio, click "Create World." Give your world a name and choose a type — Fiction, Non-Fiction, Music, Brand, or Custom. Set a custom color theme, background image, and font style. Your world gets its own dedicated page that fans can explore entirely separate from your main profile.'
      },
      {
        name: 'Adding Characters',
        description: 'Inside your world, click "New Character." Fill in the character\'s name, biography, physical stats, personality traits, and assign a theme song. Characters can be linked to lore entries and timeline events. Fans can browse your full character roster and click through to each character\'s detail page.'
      },
      {
        name: 'Writing Lore Entries',
        description: 'Lore entries are the foundational texts of your world — myths, histories, rules, faction descriptions, location guides. Each entry has a type tag (History, Myth, Faction, Location, etc.) and can link to characters, timeline events, and content you\'ve published. The system automatically detects conflicts between lore entries and flags them.'
      },
      {
        name: 'Building Timelines',
        description: 'Create a timeline with custom time units — years, ages, eras, or anything you invent for your universe. Add events with names, descriptions, and year placements. Events can branch into alternate timelines. The timeline displays as a visual, scrollable track with events placed along it.'
      },
      {
        name: 'World Graph Visualization',
        description: 'The World Graph tab renders all your world\'s entities — characters, lore entries, timeline events, and linked content — as a 3D interactive force graph. Nodes glow and gravitationally pull toward their connections. Click any node to navigate directly to that entity. It gives fans a stunning, explorable overview of how everything in your universe connects.'
      },
      {
        name: 'Publishing & Sharing',
        description: 'Once your world is built, click "Publish" to make it publicly accessible. A link to your world appears on your profile under the Worlds tab. Fans can explore characters, read lore, scroll timelines, and navigate the full graph — all rendered in your world\'s custom visual theme and color palette.'
      }
    ]
  },
  {
    id: 'profile',
    title: 'Profile & Social',
    icon: Users,
    description: 'Customize your presence, connect with fans and creators, and grow your community on Plajah.',
    features: [
      {
        name: 'Customizing Your Profile',
        description: 'Click your avatar in the top right and select "Edit Profile." Set your display name, bio, profile photo, cover art, and social links (X, Instagram, Bluesky, Threads, Mastodon, etc.). The Theme section lets you choose from built-in color themes or build a fully custom one with your own colors and background image.'
      },
      {
        name: 'Profile Themes & Backgrounds',
        description: 'In your profile settings, open "Theme." Choose from Dark, Light, Pastel, Plajah, Big Screen, Phone, Ethereal, Nebula, and Citrus. You can set a custom background image or a looping video slideshow. Your theme applies to your public profile, making every artist\'s channel feel uniquely their own.'
      },
      {
        name: 'Following & Mailing List',
        description: 'Click "Follow" on any artist\'s profile to add their content to your feed. Click "Subscribe" (where available) to join their mailing list for direct announcements. Creators can send broadcast messages to their entire mailing list from Creator Studio using the Postman tool.'
      },
      {
        name: 'Clubs',
        description: 'Clubs are group spaces for fans with shared interests. Browse available clubs from the main navigation or create your own from Creator Studio. Each club has a discussion feed, media sharing, and membership controls. Clubs can be public or invite-only, and members can post, comment, and share content directly inside the club.'
      },
      {
        name: 'Private Boards',
        description: 'Private Boards are personal, non-public spaces to save and organize content from across the platform — music, videos, articles, photos. Create boards with custom names and save content to them from any item\'s action menu. Only you can see your boards — great for curating reference collections and inspiration.'
      },
      {
        name: 'Digital Avatar',
        description: 'Open the Avatar Studio from Creator Studio to build a digital avatar that represents you on the platform. Customize appearance, outfit, accessories, and animation style. Your avatar can appear on your profile, in the feed, and in future interactive experiences. Enable it in your profile settings once built.'
      }
    ]
  },
  {
    id: 'sanctuary',
    title: 'Backstage',
    icon: ShieldCheck,
    description: 'Exclusive membership spaces where artists and their most dedicated fans connect deeply and share privately.',
    features: [
      {
        name: 'Joining Backstage',
        description: 'Go to any artist\'s profile. If they have Backstage enabled, you\'ll see a "Join Backstage" button near the top. Some Sanctuaries are free; others require a monthly subscription. Click Join, complete payment if prompted, and instantly gain access to all the exclusive content that creator has locked for members.'
      },
      {
        name: 'What You Get as a Member',
        description: 'Backstage members access exclusive content the creator has marked "Members Only" — locked albums, private video streams, exclusive articles, and behind-the-scenes posts. Members also get access to the creator\'s private chat room for direct interaction and community with other top fans.'
      },
      {
        name: 'Exclusive Content Locks',
        description: 'On any content page, look for the gold lock icon. This means the content is locked for Backstage members only. If you\'re not yet a member, clicking the lock icon takes you directly to the join flow for that artist\'s Backstage. After joining, all locked content unlocks immediately.'
      },
      {
        name: 'Creating Your Own Backstage',
        description: 'In Creator Studio, find the Backstage section. Set your monthly price — or leave it free. Toggle "Backstage Active" to enable it on your profile. Once active, the Join button appears for all visitors. Now mark any content as exclusive using the lock toggle when uploading or editing content.'
      },
      {
        name: 'Messaging Your Members',
        description: 'From Postman in Creator Studio, send a broadcast message to your entire mailing list or specifically to Backstage members. Use this for early-access announcements, exclusive download links, event invitations, and personal updates that reward your most loyal supporters.'
      }
    ]
  },
  {
    id: 'store',
    title: 'Store & Monetization',
    icon: ShoppingBag,
    description: 'Sell merch, collect tips, run memberships, sell paid content, and build a sustainable creative income.',
    features: [
      {
        name: 'Merch Store',
        description: 'Open Creator Studio and go to the Merchant section. Click "Add Product" — upload up to 4 product photos, set a title, description, price, and category (Apparel, Music, Accessories, Digital, Collectibles). Products appear immediately on your profile\'s Store tab. Plajah charges zero additional platform fees on sales.'
      },
      {
        name: 'Tips & Donation Goals',
        description: 'The Tip button appears on your public profile for all signed-in visitors. In your settings you can set a tip goal — e.g. "Help fund the next album — $500 goal" — and fans can contribute any amount. A visual progress bar on your profile shows how far along the goal is, creating urgency and community momentum.'
      },
      {
        name: 'Pay-It-Forward',
        description: 'Pay-It-Forward is Plajah\'s charitable redistribution system. When you receive tips or payments, you can designate a percentage to automatically be passed forward to other creators or causes you choose. This appears as a badge on your profile and demonstrates community values to your fans.'
      },
      {
        name: 'Paid Content',
        description: 'When uploading music, videos, or books, toggle the "Paid" option and set a price. Visitors who haven\'t purchased see a preview or paywall prompt. Once purchased, content unlocks permanently for that buyer and appears in their personal Library tab for unlimited future access.'
      },
      {
        name: 'Artist Membership Tiers',
        description: 'Beyond the Backstage subscription, configure multi-tiered memberships with different benefits at each price point — different access levels, merch discounts, or bonus content. Set up tiers in Creator Studio. Each tier can unlock different categories of content, making your community scalable for different fan budgets.'
      }
    ]
  },
  {
    id: 'games',
    title: 'Games, Sports & Classrooms',
    icon: Gamepad2,
    description: 'Play arcade games, follow sports teams, and take or build courses — all within Plajah.',
    features: [
      {
        name: 'Playing Arcade Games',
        description: 'Go to Games from the main navigation. Browse available games by category. Click any game to launch it directly in the browser — no downloads or installs required. Play counts are tracked and high scores are recorded on leaderboards. Some games are created and uploaded by platform creators themselves.'
      },
      {
        name: 'Uploading a Game',
        description: 'In Creator Studio, open the Games section. Upload your web-based game as a ZIP file with an index.html entry point. Add a title, description, thumbnail, and category. Your game immediately becomes available to all platform users in the Arcade. HTML5, canvas, and WebGL games are all supported.'
      },
      {
        name: 'Sports Center',
        description: 'The Sports Center features team pages, player rosters, league standings, and highlight video archives. Navigate to Sports from the main menu. Browse by sport or league. Team pages show roster details, stats, recent results, and embedded video highlights — all creator-maintained and updated.'
      },
      {
        name: 'Enrolling in a Classroom',
        description: 'Go to Classrooms from the main navigation. Browse available courses and click Enroll on any course that interests you. Lessons can be video, audio, or text-based. Your progress is saved automatically. Find all your enrolled courses under the Classrooms tab in your profile.'
      },
      {
        name: 'Creating a Course',
        description: 'In Creator Studio, click "New Classroom." Set a course title, description, and cover image. Add lessons as individual blocks — upload video lectures, audio content, or write text-based lessons. Configure assignments that students submit through the platform. Publish the course to make it available for enrollment.'
      },
      {
        name: 'Live Classroom Sessions',
        description: 'As a classroom creator, schedule live sessions that appear in enrolled students\' feeds and send notifications. During a live session, stream directly through Plajah\'s live system, present lesson materials, and interact with students in real time. Live sessions are recorded automatically and archived in the course after they end.'
      }
    ]
  },
  {
    id: 'plajahplus',
    title: 'Plajah+',
    icon: Zap,
    description: 'Plajah+ is the creator subscription tier that unlocks monetization, extra storage, monthly points, and more.',
    features: [
      {
        name: 'What Plajah+ Includes',
        description: 'Plajah+ has three tiers — Spark ($5.99/mo), Glow ($9.99/mo), and Nova ($15.99/mo). Pay yearly and get 2 months free. Members who joined before December 2026 keep the price they signed up at. All tiers unlock monetization features, creator storage, and monthly loyalty points. Higher tiers unlock additional features like Live TV and PPV monetization, bigger storage allocations, more monthly points, and larger discounts on Plajah For Business purchases.'
      },
      {
        name: 'Spark Tier ($5.99/month)',
        description: 'The Spark tier is the entry-level creator subscription. It unlocks Radio monetization, 50 GB of creator storage, 100 monthly loyalty points, and a 10% discount on Plajah For Business purchases. Ideal for emerging creators who want to start earning from their radio station and need reliable storage for their uploads.'
      },
      {
        name: 'Glow Tier ($9.99/month)',
        description: 'Glow unlocks Radio + Live TV + PPV monetization, 75 GB of creator storage, 300 monthly loyalty points, and a 15% discount on Plajah For Business. The right tier for active creators running live shows, PPV events, or TV-format content who want additional earning streams beyond just Backstage memberships.'
      },
      {
        name: 'Nova Tier ($15.99/month)',
        description: 'Nova is the full monetization tier — all earning streams unlocked including radio, TV, PPV, and exclusive content gating. 100 GB storage, 1,000 monthly loyalty points, and a 20% discount on Plajah For Business. For professional creators building a full income on the platform.'
      },
      {
        name: 'Binding a Subscription to a Creator',
        description: 'When subscribing to Plajah+, you can "bind" your subscription to a specific creator. This means the creator share of your subscription ($2.99–$9.99 depending on tier) goes directly to that creator every month via their Stripe payout. You can rebind to a different creator for a one-time $2.99 fee.'
      },
      {
        name: 'Morph Mode',
        description: 'Morph Mode is an alternative to binding — instead of locking your subscription to one creator, it distributes your creator share across up to 3 creators per billing cycle automatically. Great if you follow many creators and want your support to spread across your favorites. No rebind fee — the rotation happens automatically.'
      },
      {
        name: 'Managing or Cancelling Plajah+',
        description: 'Go to Settings → Subscriptions to view your current Plajah+ tier, next billing date, and bound creator. Click "Manage Subscription" to open the Stripe billing portal where you can upgrade, downgrade, or cancel. Cancellations take effect at the end of the current billing period — you keep all benefits until then.'
      }
    ]
  },
  {
    id: 'earnings',
    title: 'Earnings & Payouts',
    icon: DollarSign,
    description: 'Connect your bank account, track all revenue streams, and manage automatic splits with collaborators.',
    features: [
      {
        name: 'Connecting to Get Paid (Stripe Connect)',
        description: 'To receive payments for tips, sales, memberships, and subscriptions, you need to connect your Stripe Express account. In Creator Studio, go to Earnings & Payouts and click "Connect with Stripe." You\'ll be taken through a 5-minute Stripe Express onboarding — enter your details and bank account. Once completed, all future payments transfer to your bank automatically.'
      },
      {
        name: 'How Payouts Work',
        description: 'When a fan tips you, buys your content, or subscribes to your Backstage, Stripe processes the payment and automatically transfers your share (the total, less Plajah\'s fee and card processing) to your connected bank account on Stripe\'s standard payout schedule (typically 2 business days in the US). You do not need to manually request a withdrawal — it\'s fully automatic.'
      },
      {
        name: 'Earnings Dashboard — Overview',
        description: 'The Overview tab shows your total gross, net earnings, pending transfers, and paid-out amounts for the selected period (7 days, 30 days, 90 days, or 1 year). A revenue bar chart breaks down earnings by category — tips, digital sales, Backstage memberships, Plajah+ subscriptions, store orders, club memberships, and SeedRaiser pledges.'
      },
      {
        name: 'Earnings by Category',
        description: 'The By Category tab shows each revenue stream as its own card — gross charged, your net after platform fee, and transaction count. This lets you see at a glance which monetization streams are performing for you and where to focus your energy. Categories with zero activity are grayed out.'
      },
      {
        name: 'Transaction Log',
        description: 'The Transactions tab shows every individual payment — the source (tip from a specific fan, a digital sale, a membership renewal), the amount you received, the timestamp, and the transfer status (Pending, Transferred, or Paid Out). Click any transaction for full details including the gross amount and platform fee taken.'
      },
      {
        name: 'Revenue Splits with Collaborators',
        description: 'In the Split Config tab, you can configure automatic revenue splits with other creators. Search for a creator by name, add them, and set a percentage of your net earnings to route to them. Splits fire automatically on every payment — you don\'t need to manually send money. Splits can be limited to specific categories (e.g. only apply to tips, not store orders).'
      },
      {
        name: 'Platform Fee',
        description: 'Plajah takes 5% on direct sales (tips, sales, memberships, sync licences, merch), or 0% if you hold Plajah+. Card processing, about 2.9% + 30¢, comes out of every sale. Book sales use the author cut shown when you price the book. Plajah+ subscription revenue goes to creators at a fixed dollar amount per tier — not a percentage. The Earnings Dashboard always shows your fee alongside your net so there are no surprises.'
      },
      {
        name: 'Stripe Express Dashboard',
        description: 'Click "Stripe Dashboard" in the Earnings panel to open your Stripe Express dashboard in a new tab. This is Stripe\'s own interface showing your full payout history, upcoming payouts, bank account details, and tax documents. Plajah\'s dashboard shows categorized platform-level data; Stripe\'s dashboard shows the full bank transfer picture.'
      }
    ]
  },
  {
    id: 'labs',
    title: 'Museion',
    icon: FlaskConical,
    description: 'A scientific research and discovery community spanning 17 disciplines, with live data from 20+ APIs auto-attached to every science post.',
    features: [
      {
        name: 'What is Museion?',
        description: 'Museion is the scientific and academic community layer of the platform. It spans 17 disciplines — Physics, Chemistry, Biology, Computer Science, Engineering, Mathematics, Neuroscience, Earth Science, Astronomy, Data Science, Environment, Networks, Medicine, Archaeology, Linguistics, Architecture, and History. Researchers, educators, and science communicators post findings, hypotheses, replications, and open questions — and the platform automatically attaches live scientific data to every post.'
      },
      {
        name: 'Submitting Your Work',
        description: 'Open Museion, choose Open Peer Review, then Submit your work. You can submit papers, datasets, study plans, replications, null results and field logs, or start from your Lab Notebook. Your submission is public as soon as you send it. You can add new versions later, and earlier versions stay readable.'
      },
      {
        name: 'Live Data Auto-Enrichment',
        description: 'When you publish a science post, the platform\'s enrichment pipeline automatically fetches live data relevant to your content — based on your discipline and detected content. A biology post with GPS coordinates fetches GBIF biodiversity occurrence data. A chemistry post with a SMILES string pulls compound data from PubChem. An astronomy post pulls NASA\'s Astronomy Picture of the Day and Near-Earth Object feed. A geology post with coordinates attaches USGS seismic data and Macrostrat geological formation data. This snapshot is captured at the moment of posting and permanently attached to the record.'
      },
      {
        name: 'Discipline-Specific Live Data',
        description: 'Each discipline has dedicated data sources: Physics and Mathematics get Wolfram Alpha computation. Meteorology gets NOAA Climate Data Online historical station data. Earth Science gets USGS earthquake and volcano alerts. Biology and Medicine get NCBI PubMed papers, Gene data, and Taxonomy. Architecture gets OpenStreetMap building data, Getty Art & Architecture Thesaurus terms, and Wikidata heritage site information. History gets Wikipedia summaries, Library of Congress records, and Europeana cultural collections. Materials Science gets crystal structure and band gap data from the Materials Project.'
      },
      {
        name: 'Aria AI — Plain-Language Translation',
        description: 'Aria is the platform\'s AI science assistant, powered by Claude. Every science post has a "Aria Summary" panel that translates the post into plain English for non-specialist readers — key finding, why it matters, and what disciplines it connects to. You can also @mention Aria in any comment thread to ask a specific question about the post. Aria responds with contextual answers grounded in the post\'s data and claims.'
      },
      {
        name: 'Peer Review & Replication',
        description: 'Anyone signed in can review someone else\'s work or report what happened when they repeated a study. You can review without signing your name, and an unsigned review never shows who wrote it. Reviews, replications, questions and new versions are kept in a linked history, so a later change to the record can be detected. Museion shows the evidence and does not give a paper a single trust score. If someone raises a question about your work, you see it first and have 7 days to answer before it becomes public.'
      },
      {
        name: 'Research Projects',
        description: 'Open Museion and choose Open your research to start a project. Write your plan and fix it before the data arrives, invite your team with a code, and keep tasks and a lab log in one place. Connect an instrument or a public feed and readings appear live. You can look back at what the data showed earlier, and make any figure again from the same readings. Projects are private to the team until a lead makes them public. The record proves when something was recorded and that it has not changed. It does not prove the work is right.'
      },
      {
        name: 'Drawings from the archives, built in 3D',
        description: 'In Museion, pick a field and choose Museum to search drawings and scans from the Library of Congress, Wikimedia Commons, the Smithsonian and NASA. Open a drawing and choose Trace it in Build. Pick the scale printed on the sheet, choose Build it in 3D, then drag a box around a floor plan or the views of a part. Check the walls, doors and windows it found before you build. Slanted and curved walls are read too. Box an elevation or section to get heights, or type them. You can then test the building in wind or an earthquake, or a part under load.',
      },
      {
        name: 'Your research home',
        description: 'Choose Research on the front page, or Research beside Learn on Social. Home shows the project you were last in and what to do next. Drop in a spreadsheet, notebook, picture, PDF or zipped LaTeX paper and it opens in the right tool. Use Find anything to search projects, tools and questions. Inside a project, Chat, Call and Board open for the whole team.',
      },
      {
        name: 'Lab notebook, protocols and samples',
        description: 'Open a project and choose Notebook. Today’s page opens a page in Tutto. Sign it when it is done and ask a teammate to witness it. Check tells you if the words changed since. Write a protocol once, then tick its steps as you go, and what you did or skipped goes in the lab log. Add samples to get a number and barcode for each, print labels, and record where they are. In Freezer map, add a box, rack or plate, then tap a place to put a sample there, move it or take it out.',
      },
      {
        name: 'Tools for your subject in Tutto',
        description: 'A new page in Tutto asks what you are making: everyday, creative, teaching, research, maths, science or engineering. Pick one and its tools stay in a row above the page. If you skip it, Tutto looks at your headings and words as you write and offers the set that fits, with the reason. It does this on your device. More shows every tool, with a search.',
      },
      {
        name: 'Citations and LaTeX',
        description: 'In Tutto, type @ and an author’s name to cite a source, or press Enter to search published papers. Numbers and the reference list update themselves. Choose a citation style in the Cite panel, or choose Find a journal’s style to search thousands more, including styles that use footnotes. Change it at any time and every citation follows. Save as LaTeX gives you the paper, its .bib file and its pictures in one zip.',
      },
      {
        name: 'Looking inside files and DNA',
        description: 'In a project, drop a file under Files to see it without other software: PDF, spreadsheet, picture, notebook, 3D model or DNA sequence. DNA files open from FASTA, FASTQ, GenBank and AB1, with cut sites, reading frames and primer melting temperature. Choose Keep it in this project to save it in your Plajah Drive and link it for the team.',
      },
      {
        name: 'Checking a set of drawings',
        description: 'In Museion choose Check drawings, or in Build choose Drawing Check. Drop in everything you have: plans, survey, grading, specs, scans and models. Plajah lists what does not add up and shows each place on its sheet, builds the building in 3D, shows where rain and snow go, gives a rough cost, and suggests alternatives. Your files stay on your device unless you ask Aria to look at a part. It finds things worth a second look. A licensed architect or engineer should decide.',
      },
      {
        name: 'Learning to read drawings',
        description: 'Choose Explain this sheet on any drawing, or Learn to read drawings to start with an example. It walks you through one thing at a time, says what each mark means and why designs are usually done that way, and asks small questions so it sticks. Tap any part of the drawing to ask what it is.',
      },
      {
        name: 'Putting parts together',
        description: 'In Tutto, pick Engineering and choose Assembly, or choose Assembly in the CAD room. Add bolts, bearings, gears, motors and frame parts in standard sizes, or your own parts. Join them with hinges, sliders and other joints, then drag or press play to see them move. It checks for parts that hit each other and makes a parts list with weights. Save as STEP for other CAD programs, or as STL, 3MF or GLB. It can also check strength under steady loads and shows the weakest part. It does not cover shocks or years of repeated use, so have an engineer check anything people rely on.',
      },
      {
        name: 'Finding a reviewer, and recording AI use',
        description: 'Open your own paper in Peer Review and choose Show who fits. It lists people who offered to review in your field, says why each fits, and leaves out your co-authors and project teammates. In a project, AI used in this work records which tool did what and who checked it, and your paper’s AI statement is written from that.',
      },
      {
        name: 'Statistics',
        description: 'In Research, choose Test and fit and drop in a table. Pick your question: are groups different, what curve fits, how long until it happens, do two things move together, or do counts differ. It picks a test, says whether your data suits it, draws the figure and writes the methods sentence. It also handles the same subjects measured many times, groups inside groups, and yes or no results, and How many do I need? works out a sample size before you start. It also gives the R code, so anyone can check the answer.',
      },
      {
        name: 'Papers, references and repeated pictures',
        description: 'Open a project and choose Write. Start a paper puts your question, plan and figures in place. Add references from a BibTeX or RIS file or from Zotero, then choose Check they are real. Pictures used twice compares your figures with each other, even if a copy was turned, mirrored or brightened. A repeat can be right, so look at each one.',
      },
      {
        name: 'Share your research',
        description: 'Open a project and choose Share. Start an article, newsletter, magazine, journal, podcast or video with the project’s name filled in. A link for a reviewer shows the plan, readings and figures with no account needed, and hides the names we know. Read it yourself first, because your own words can still give you away. Get a DOI sends the project to your own Zenodo account as a draft. You publish it there.',
      },
      {
        name: 'Bring papers from OpenAI Prism',
        description: 'OpenAI says to ask for your Prism projects by 1 January 2027 and deletes them on 1 February 2027. Ask at privacy.openai.com under Download my data. When the zip arrives, open Research, choose Bring papers from Prism and pick the zip. Only the Prism folder is opened, and it is read on your device. Overleaf zips and single .tex files work too.',
      },
      {
        name: 'Bring a project from OSF',
        description: 'In Museion, open Research and choose Bring one from OSF. Paste the project address to see what will come across: its people, wiki, file list, history and registered plans. Nothing on OSF changes. Private or large projects need a key you make at osf.io, which goes from your browser to OSF and never to Plajah. Everyone credited on OSF stays credited. To copy the files too, open the project, choose Show files, wiki and history, then copy them to your Drive.',
      },
      {
        name: 'Your credit and your data',
        description: 'Your part in a project stays on its record for good, even after you leave. Nobody can remove it, including a lead, a university or Plajah. Open Team, then Get my credit record, to download yours. A project lead can download the whole project as one file. You can also link your ORCID iD and your university under You and your campus. A research office sees only the projects a lead shares with it.',
      },
      {
        name: 'Roads, sun studies and handover files',
        description: 'In the drawing room, choose Road, rail or bridge to lay out a route and save it as IFC 4.3. In 3D, choose Sun to see shadows through the day and how many hours of sun each window gets. Handover makes the COBie workbook a building owner asks for. Laser scans open from LAS, LAZ and E57 files. These are for study: a licensed engineer must check anything that will be built.',
      },
      {
        name: 'Formulas, dating tools and Compute',
        description: 'In Museion, choose Compute, then Formulas, or pick a field and stay on Explore. Choose a formula, change its numbers and read the answer. Some also play or show a 3D simulation. Archaeology, history and earth science have dating tools, including radiocarbon dates turned into calendar years. Choose Keep it in Tutto to save it as a document. In Tutto, add a Compute page and choose Templates to find the same formulas. A cell can also be written in Python or R. The first run downloads the language, so it takes longer. Jupyter notebooks open and save here too.',
      },
      {
        name: 'Reading the Pioneers',
        description: 'Museion opens with pioneers from different fields. Choose Read to open their original writings inside Plajah, or Meet to see their life and work. The writings are free of copyright in the United States. Rules in other countries can differ.'
      },
      {
        name: 'Integrity Desk',
        description: 'The Integrity Desk checks a reference list against Crossref, DataCite and DOI records, recalculates common statistics, and looks for signs that a data table was generated or copied. It can also seal a file, which records its fingerprint and the time without uploading the file. Your data table stays on your device. A finding is a reason to look closer and does not prove misconduct. A clean result does not prove the work is right.'
      },
      {
        name: 'Discipline Feed & Discovery',
        description: 'Navigate to any discipline from the Museion homepage to see a filtered feed of posts in that area. Posts are ranked by a combination of recency, reproducibility score, engagement, and expertise of the author. The Live Data Widget at the top of each discipline page shows real-time data relevant to that field — seismic activity for geology, latest APOD for astronomy, current biodiversity occurrences for ecology.'
      },
      {
        name: 'LaTeX & SMILES Rendering',
        description: 'Museion renders mathematical notation and chemical structure strings natively. Wrap LaTeX in $...$ for inline math or $$...$$ for display equations — they render as formatted equations in the post. Type a SMILES string prefixed with "SMILES:" and the platform fetches the compound from PubChem and renders its molecular formula, weight, and IUPAC name alongside the text. Paste a DOI like 10.1234/example and it resolves to a full citation card via CrossRef.'
      }
    ]
  },
  {
    id: 'achievements',
    title: 'Achievements & Settings',
    icon: Award,
    description: 'Earn PlajahBucks, unlock achievements and badges, and configure your platform experience.',
    features: [
      {
        name: 'PlajahBucks & Points',
        description: 'PlajahBucks are the platform\'s activity points. Earn them by uploading original content, engaging with other creators, completing platform challenges, and finding hidden tracks via Hide N Seek. Check your points balance in your profile settings under the Achievements tab. Points unlock platform features and can be used for rewards.'
      },
      {
        name: 'Unlocking Achievements',
        description: 'Achievements are milestones that unlock automatically as you use the platform — "First Upload," "100 Plays," "Joined Backstage," and many more. When you unlock one, an animated celebration notification appears on screen. View all earned and locked achievements in your profile under the Achievements tab.'
      },
      {
        name: 'Badges',
        description: 'Badges display publicly next to your name across the platform. The Pioneer Badge is awarded to early Plajah adopters. The Artist Badge is earned by uploading original content. Admins can also award Custom Badges for exceptional contributions. Collecting rare badges adds recognition and credibility to your profile.'
      },
      {
        name: 'Theme Selector',
        description: 'Open Settings (gear icon) and select "Theme." Choose from: Dark, Light, Pastel, Plajah, Big Screen, Phone, Ethereal, Nebula, and Citrus. You can also build a fully custom theme by setting a primary color, background image, and glass effect level. Themes apply instantly and persist across sessions.'
      },
      {
        name: 'Notification Center',
        description: 'Click the bell icon to open the Notification Center. You\'ll see activity on your content (new plays, followers, comments), Backstage member events, achievement unlocks, and platform announcements. Mark all as read or dismiss individual notifications. New notifications pulse the bell icon to alert you.'
      },
      {
        name: 'Account & Privacy Settings',
        description: 'In Settings, configure your account details, email preferences, social link visibility, and content privacy defaults. To permanently delete your account and all associated data, scroll to the bottom of this Help page and click "Delete Account & Data." This action is irreversible and removes all uploaded content, profile data, and purchase history.'
      }
    ]
  },
  {
    id: 'ambo',
    title: 'Stage Broadcast',
    icon: MonitorPlay,
    description: 'Master live presentation, worship broadcasts, multi-screen LED wall mapping, and NDI video routing with background auto-save.',
    features: [
      {
        name: 'Master Presentation Broadcast',
        description: 'Stage allows multi-display live presentation with seamless slide ordering, scripture lookups, lyric overlays, and background auto-save. Broadcast slides never freeze or drop display sync during live events.',
        tutorial: 'ambo-broadcast'
      },
      {
        name: 'LED Wall & Multi-Screen Routing',
        description: 'Open the Output menu to configure dedicated LED Wall aspect ratios, confidence monitors, projector feeds, and local NDI video destinations. Each display can render distinct graphics or synchronized mirror streams.',
        tutorial: 'ambo-broadcast'
      },
      {
        name: 'Worship & Service Run Sheets',
        description: 'Build complete service run-sheets linking worship songs from Chora, presentation slides, sermon notes, and prayer requests. Transition smoothly between live speakers, video bumpers, and ambient soundscapes.',
        tutorial: 'ambo-broadcast'
      }
    ]
  },
  {
    id: 'melos',
    title: `${MUSIC_ENGINE_BRAND} Pro Audio Studio`,
    icon: Sliders,
    description: 'Browser and desktop DAW featuring ONDA wavetable synthesis, KERA multi-sample engine, Spectra mastering EQ, and VST3 plugin hosting.',
    features: [
      {
        name: 'ONDA Wavetable Synthesizer',
        description: `ONDA is a high-performance Rust/WASM synthesizer built natively into ${MUSIC_ENGINE_BRAND}. Choose from hundreds of wavetables, shape sounds with visual LFO Motion modulators, and sculpt rich analog-style pads, leads, and basses.`,
        tutorial: 'melos-synth-sampler'
      },
      {
        name: 'KERA Multisampler & Soundfonts',
        description: 'Load authentic instruments with the KERA multisampler. Import SF2 and SFZ soundfonts, map sample zones across velocity layers, edit loop points, and play realistic acoustic and orchestral sounds.',
        tutorial: 'melos-synth-sampler'
      },
      {
        name: 'Spectra Mix-Bus EQ & Dynamics',
        description: 'Spectra provides mastering-grade parametric EQ, dynamic compression, stereo imaging, and real-time spectrum analysis. Clean up muddiness, add punch, and glue tracks together on the master bus.',
        tutorial: 'melos-synth-sampler'
      },
      {
        name: 'Hardware MIDI Learn & Windows VST3',
        description: `Plug in Native Instruments Maschine, Komplete Kontrol, or any MIDI keyboard. ${MUSIC_ENGINE_BRAND} auto-detects and premaps controllers. On Windows, host external 64-bit VST3 plugins directly inside your ${MUSIC_ENGINE_BRAND} project.`,
        tutorial: 'melos-synth-sampler'
      },
      {
        name: 'One-Tap Export to Fabula NLE',
        description: 'Send finished beats, stems, or grooves directly into active Fabula video timelines with the "→ Fabula" button. Clearing any samples you used is still up to you.',
        tutorial: 'melos-synth-sampler'
      }
    ]
  },
  {
    id: 'fabula',
    title: 'Fabula Pro Video (NLE)',
    icon: Layers,
    description: 'Disk-first video editing, 175 real-time Forge GPU effects, Beat Reactor audio sync, SAM AI object rotoscoping, and Runway Gen AI.',
    features: [
      {
        name: 'Local-First Drive Editing',
        description: 'Fabula edits media directly from your computer drive via File System Access handles. Experience zero-buffering scrubbing, real JKL shuttle, and automatic lightweight AAC/WebP proxy generation while idle.',
        tutorial: 'fabula-forge-fx'
      },
      {
        name: 'Forge GPU FX & Beat Reactor',
        description: 'Access over 175 real-time GPU effects and 49 cinematic transitions. Enable Beat Reactor to lock video parameters, zooms, glitch flashes, or color shifts directly to music beats.',
        tutorial: 'fabula-forge-fx'
      },
      {
        name: 'Segment Anything (SAM) & AI Rotoscoping',
        description: 'Isolate any moving object or person in your video shot with a single click. SAM performs client-side edge segmentation and tracking, creating clean alpha mattes without sending clips to external servers.',
        tutorial: 'fabula-forge-fx'
      },
      {
        name: 'Runway Gen AI & Spatial 3D XR',
        description: 'Generate AI video extensions, image-to-video scenes, and depth-based stereoscopic 3D layers using the integrated Runway plugin panel and WebXR spatial shaders.',
        tutorial: 'fabula-forge-fx'
      }
    ]
  },
  {
    id: 'lighting',
    title: 'Lighting Designer (LD)',
    icon: Lightbulb,
    description: 'Smart stage and home lighting: zero-friction Wi-Fi discovery for Govee and Nanoleaf fixtures with Razer Chroma and visualizer sync.',
    features: [
      {
        name: 'Zero-Friction LAN Discovery',
        description: 'Lighting Designer automatically detects Govee and Nanoleaf light strips, panels, and bulbs across your local Wi-Fi via UDP broadcast. No manual IP entry or complex pairing required.',
        tutorial: 'lighting-designer'
      },
      {
        name: 'Visualizer & Music Reactive Sync',
        description: 'Link your physical smart lights to Chora music playback and Plajah Pixels visualizers. Lights pulse, change color temperature, and strobe in synchronized harmony with the music.',
        tutorial: 'lighting-designer'
      },
      {
        name: 'Razer Chroma & DMX Stage Mode',
        description: 'Sync your Razer Chroma gaming peripherals, keyboards, and mice alongside room smart fixtures and professional DMX stage rigs for immersive concerts and live broadcasts.',
        tutorial: 'lighting-designer'
      }
    ]
  },
  {
    id: 'business_pos',
    title: 'Business & POS Register',
    icon: Building2,
    description: 'Complete physical retail suite: touchscreen POS register, receipt printers, cash drawers, staff time-clocks, and In-Store Live broadcasts.',
    features: [
      {
        name: 'Touchscreen POS Register',
        description: 'Process in-person customer sales on the direct Stripe Connect order spine. Supports barcode scanning, cash tender, credit cards, and instant loyalty discount auto-application.',
        tutorial: 'business-pos-register'
      },
      {
        name: 'Hardware Seam (Receipts & Cash Drawer)',
        description: 'Connect thermal receipt printers and cash drawers via local USB or network. Supports standard ESC-POS print protocols and QZ Tray native hardware triggers.',
        tutorial: 'business-pos-register'
      },
      {
        name: 'Staff HR & PIN Time-Clock',
        description: 'Manage employee shifts, permissions, and payroll exports. Employees punch in and out using secure 4-digit PINs directly on the POS register screen.',
        tutorial: 'business-pos-register'
      },
      {
        name: 'In-Store Live Broadcasting',
        description: 'Turn any shop into an interactive space. Patrons who walk in can auto-check in via geofence, see the current music track playing in the store, tip creators, or order products.',
        tutorial: 'business-pos-register'
      }
    ]
  },
  {
    id: 'terra',
    title: 'Terra Civic & Real Estate',
    icon: Globe,
    description: 'Civic place layer, 3D zoning envelope generation for Detroit parcels, verified property passports, and automated room listing films.',
    features: [
      {
        name: '3D Zoning Envelopes & Parcels',
        description: 'Inspect any parcel in the Terra 3D explorer to visualize allowable building volumes, height limits, setbacks, and verified Open Listing Record (OLR) zoning data.',
        tutorial: 'terra-listing-film'
      },
      {
        name: 'Automated Walkthrough Listing Films',
        description: 'Turn simple smartphone video walkthroughs into polished real-estate listing films. The AI transcribes narration, segments rooms (kitchen, master suite, patio), and cuts an edited showcase.',
        tutorial: 'terra-listing-film'
      },
      {
        name: 'Property Passports & Civic Compliance',
        description: 'Each location receives a digital Property Passport documenting architectural history, tax incentives, permits, environmental scores, and local community points of interest.',
        tutorial: 'terra-listing-film'
      }
    ]
  },
  {
    id: 'firstlight',
    title: 'Project Firstlight & Sports 3D',
    icon: Award,
    description: 'Interactive 3D football passing simulation, customizable stadium aurora shaders, personalized game day, and gyro-aimed mobile games.',
    features: [
      {
        name: '3D Passing Lab Physics',
        description: 'Step onto the virtual gridiron with realistic ball aerodynamics, spiral spin dynamics, wind resistance, and customizable receiver route trees in WebGL.',
        tutorial: 'firstlight-3d-lab'
      },
      {
        name: 'Stitch Design Menu & Aurora Shaders',
        description: 'Customize visual atmosphere with real-time stadium aurora shaders, volumetric floodlights, turf textures, and team color grading.',
        tutorial: 'firstlight-3d-lab'
      },
      {
        name: 'Pew Pew Gyro-Aimed Phone Game',
        description: 'Play first-party mobile sports arcade games utilizing smartphone accelerometer and gyroscope sensors for smooth, jitter-free precision aiming.',
        tutorial: 'firstlight-3d-lab'
      }
    ]
  },
  {
    id: 'ora',
    title: 'Ora Wellbeing Suite',
    icon: HeartPulse,
    description: 'Mindful rhythms, breathwork with the glowing interactive orb, voice-driven journal nudges, and generative ambient focus soundscapes.',
    features: [
      {
        name: 'Daily Rhythms & Mindful Rest',
        description: 'Track restorative habits, morning intentions, and evening reflections. Ora helps maintain healthy creator rhythms across long creative sessions.',
        tutorial: 'ora-wellbeing-suite'
      },
      {
        name: 'Voice Journal with AI Nudges',
        description: 'Speak your thoughts freely in private voice journals. Ora transcribes and provides gentle, empathetic reflection nudges to support your wellbeing.',
        tutorial: 'ora-wellbeing-suite'
      },
      {
        name: 'Ambient Focus Soundscapes',
        description: 'Immerse yourself in procedurally generated vocal soundscapes, binaural tones, and nature textures designed to enhance deep focus and creative flow.',
        tutorial: 'ora-wellbeing-suite'
      }
    ]
  }
];

interface HelpCenterProps {
  onBack: () => void;
  onDeleteAccount?: () => void;
  /** Open the plain-English "What's New" / platform history page. */
  onOpenChangelog?: () => void;
}

const HelpCenter: React.FC<HelpCenterProps> = ({ onBack, onDeleteAccount, onOpenChangelog }) => {
  const [activeSection, setActiveSection] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [quickPolicy, setQuickPolicy] = useState<string | null>(null);
  const [showCopyrightForm, setShowCopyrightForm] = useState(() => typeof window !== 'undefined' && window.location.hash === '#copyright-notice');
  const [selectedTutorial, setSelectedTutorial] = useState<FeatureTutorial | null>(null);

  const filteredSections = helpSections.filter(s => 
    s.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
    s.description.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="flex-1 bg-theme relative text-white p-6 lg:p-12 overflow-y-auto custom-scrollbar pb-40">
      {/* Background FX */}
      <div className="absolute top-0 left-1/4 w-[50vw] h-[50vw] bg-small-orange/20 rounded-full blur-[120px] pointer-events-none mix-blend-screen opacity-50" />
      <div className="absolute bottom-0 right-1/4 w-[40vw] h-[40vw] bg-blue-500/10 rounded-full blur-[100px] pointer-events-none mix-blend-screen opacity-50" />

      <header className="mb-16 relative z-10">
        <div className="flex items-center gap-3 mb-6">
          <button onClick={onBack} className="p-3 bg-white/5 hover:bg-white/10 backdrop-blur-md rounded-full transition-all hover:-translate-x-1">
            <ArrowLeft size={20} />
          </button>
          <span className="text-[10px] font-black uppercase tracking-[0.5em] text-[#ff8c00] bg-white/5 px-4 py-2 rounded-full border border-white/10 backdrop-blur-md">Support Portal</span>
          {onOpenChangelog && (
            <button
              onClick={onOpenChangelog}
              className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.3em] text-white/70 hover:text-white bg-[#8B5CF6]/15 hover:bg-[#8B5CF6]/25 px-4 py-2 rounded-full border border-[#8B5CF6]/30 backdrop-blur-md transition-all"
            >
              <Sparkles size={13} className="text-[#C4B5FD]" /> What's New
            </button>
          )}
        </div>
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-8">
          <div className="max-w-3xl">
            <h1 className="text-6xl md:text-[12rem] font-black uppercase tracking-tighter text-white leading-[0.8] italic select-none">Help & Tutorials</h1>
            <p className="text-white/60 font-bold text-lg max-w-2xl leading-relaxed">Everything you need to know about navigating and mastering the platform. Learn how to discover, create, and connect.</p>
          </div>
          <div className="relative w-full lg:w-[400px]">
            <div className="absolute inset-0 bg-gradient-to-r from-[#ff8c00]/20 to-transparent blur-xl opacity-50" />
            <Search className="absolute left-6 top-1/2 -translate-y-1/2 text-white/40" size={20} />
            <input 
              type="text"
              placeholder="Search features..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full relative bg-black/40 backdrop-blur-xl border border-white/20 rounded-full py-5 pl-14 pr-6 text-sm font-black uppercase tracking-widest text-white outline-none focus:ring-2 ring-[#ff8c00] focus:border-transparent transition-all shadow-2xl"
            />
          </div>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 relative z-10">
        {/* Navigation Sidebar */}
        <div className="lg:col-span-4 space-y-4">
          {filteredSections.map(section => (
            <button
              key={section.id}
              onClick={() => setActiveSection(section.id)}
              className={`w-full text-left p-6 lg:p-8 rounded-[2rem] border transition-all duration-500 flex items-center justify-between group shadow-xl hover:-translate-y-1 ${
                activeSection === section.id 
                  ? 'bg-gradient-to-br from-white to-gray-200 text-black border-white shadow-[0_20px_40px_rgba(255,255,255,0.1)]' 
                  : 'bg-black/40 backdrop-blur-xl border-white/5 hover:bg-white/10 hover:border-white/20'
              }`}
            >
              <div className="flex items-center gap-6">
                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center transition-all duration-500 ${activeSection === section.id ? 'bg-black/5' : 'bg-[#ff8c00]/10 group-hover:bg-[#ff8c00]/20'}`}>
                  <section.icon size={28} className={activeSection === section.id ? 'text-black' : 'text-[#ff8c00]'} />
                </div>
                <div>
                  <h3 className={`font-black uppercase tracking-widest text-sm mb-1 ${activeSection === section.id ? 'text-black' : 'text-white'}`}>{section.title}</h3>
                  <p className={`text-[10px] font-black uppercase tracking-[0.2em] opacity-60 ${activeSection === section.id ? 'text-black' : 'text-white/60'}`}>
                    {section.features.length} Modules
                  </p>
                </div>
              </div>
              <ChevronRight size={20} className={`transition-transform duration-500 ${activeSection === section.id ? 'text-black translate-x-1' : 'text-white/20 group-hover:text-white group-hover:translate-x-1'}`} />
            </button>
          ))}
        </div>

        {/* Content Area */}
        <div className="lg:col-span-8">
          <AnimatePresence mode="wait">
            {activeSection ? (
              <motion.div
                key={activeSection}
                initial={{ opacity: 0, y: 20, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -20, scale: 0.98 }}
                transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                className="bg-black/60 shadow-2xl backdrop-blur-2xl border border-white/10 rounded-[3rem] p-8 lg:p-12 relative overflow-hidden"
              >
                <div className="absolute top-0 right-0 w-64 h-64 bg-gradient-to-bl from-[#ff8c00]/20 to-transparent blur-3xl rounded-full pointer-events-none" />
                
                {helpSections.find(s => s.id === activeSection) && (
                  <>
                    <div className="flex flex-col lg:flex-row lg:items-center gap-6 mb-12 relative z-10">
                      <div className="w-20 h-20 rounded-[2rem] bg-gradient-to-br from-[#ff8c00] to-[#ff4500] flex items-center justify-center text-white shadow-[0_10px_30px_rgba(255,140,0,0.4)]">
                        {React.createElement(helpSections.find(s => s.id === activeSection)!.icon, { size: 36, strokeWidth: 2.5 })}
                      </div>
                      <div>
                        <h2 className="text-4xl font-display font-black uppercase tracking-tightest mb-2">
                          {helpSections.find(s => s.id === activeSection)!.title}
                        </h2>
                        <p className="text-white/60 font-bold text-sm max-w-lg leading-relaxed">
                          {helpSections.find(s => s.id === activeSection)!.description}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-6 relative z-10">
                      {helpSections.find(s => s.id === activeSection)!.features.map((feature, idx) => (
                        <div key={idx} className="p-8 bg-black/40 backdrop-blur-md rounded-[2.5rem] border border-white/5 group hover:bg-white/[0.02] hover:border-[#ff8c00]/30 hover:shadow-[0_10px_30px_rgba(0,0,0,0.5)] transition-all duration-500 relative overflow-hidden">
                          <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/[0.02] to-transparent -translate-x-[200%] group-hover:translate-x-[200%] transition-transform duration-1000" />
                          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 mb-4 relative z-10">
                            <h4 className="text-xl font-display font-black uppercase tracking-widest text-[#ff8c00] group-hover:text-[#ffb732] transition-colors flex items-center gap-4">
                              <span className="w-8 h-8 rounded-full bg-[#ff8c00]/10 flex items-center justify-center text-xs">{idx + 1}</span>
                              {feature.name}
                            </h4>
                            <div className="shrink-0 px-4 py-2 bg-white/5 rounded-full text-[9px] font-black uppercase tracking-[0.2em] text-white/40 border border-white/5 group-hover:border-white/20 transition-all">Quick Guide</div>
                          </div>
                          <p className="text-white/60 text-sm font-bold leading-relaxed mb-8 relative z-10 lg:pl-12 max-w-3xl">{feature.description}</p>
                          <div className="lg:pl-12 relative z-10 flex items-center gap-3">
                             <button
                               onClick={() => {
                                 const tutId = feature.tutorial || activeSection || 'ambo-broadcast';
                                 const tut = getTutorialForFeature(tutId) || getTutorialForFeature('ambo-broadcast');
                                 if (tut) setSelectedTutorial(tut);
                               }}
                               className="flex items-center gap-2.5 px-6 py-3 rounded-full bg-white/10 hover:bg-[#ff8c00] text-[10px] font-black uppercase tracking-[0.2em] text-white hover:text-black transition-all shadow-lg hover:shadow-orange-500/20 group/btn"
                             >
                               <Play size={13} fill="currentColor" className="group-hover/btn:scale-110 transition-transform" /> Interactive Walkthrough
                             </button>
                             <span className="text-[10px] font-mono text-white/30 hidden sm:inline">Self-guided markup &amp; shortcuts</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </motion.div>
            ) : (
              <div className="h-full min-h-[500px] flex flex-col items-center justify-center text-center p-12 bg-black/40 backdrop-blur-2xl border border-white/5 rounded-[3rem] border-dashed">
                <div className="w-32 h-32 rounded-full bg-white/5 flex items-center justify-center mb-8 relative">
                  <div className="absolute inset-0 bg-[#ff8c00]/20 rounded-full animate-ping opacity-20" />
                  <HelpCircle size={64} className="text-white/20" />
                </div>
                <h3 className="text-3xl font-display font-black uppercase tracking-widest mb-4">Select a Topic</h3>
                <p className="text-white/40 font-bold max-w-sm leading-relaxed">Choose a category from the left to explore detailed features, visual aids, and interactive tutorials.</p>
              </div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Quick Tips Footer */}
      <section className="mt-20">
        <h3 className="text-xs font-black uppercase tracking-[0.4em] text-white/20 mb-8">Pro Tips</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="p-6 bg-white/5 rounded-2xl border border-white/5 flex gap-4">
            <Info className="text-small-orange shrink-0" size={20} />
            <p className="text-[11px] font-bold text-white/60 leading-relaxed">Press <span className="text-white">Spacebar</span> anywhere on the platform to instantly play or pause your current track without touching the player.</p>
          </div>
          <div className="p-6 bg-white/5 rounded-2xl border border-white/5 flex gap-4">
            <Book className="text-small-orange shrink-0" size={20} />
            <p className="text-[11px] font-bold text-white/60 leading-relaxed">No account needed — click "Enter as Guest" to browse all music, videos, and movies without signing in.</p>
          </div>
          <div className="p-6 bg-white/5 rounded-2xl border border-white/5 flex gap-4">
            <Tv className="text-small-orange shrink-0" size={20} />
            <p className="text-[11px] font-bold text-white/60 leading-relaxed">Enable your FAST Channel in Video Manager to give fans a 24/7 channel of your content — automatic schedule, ads, and bumpers included.</p>
          </div>
          <div className="p-6 bg-white/5 rounded-2xl border border-white/5 flex gap-4">
            <ShieldCheck className="text-small-orange shrink-0" size={20} />
            <p className="text-[11px] font-bold text-white/60 leading-relaxed">Join an artist's Backstage to unlock exclusive tracks, private video streams, and direct chat access with the creator.</p>
          </div>
          <div className="p-6 bg-white/5 rounded-2xl border border-white/5 flex gap-4">
            <Sparkles className="text-small-orange shrink-0" size={20} />
            <p className="text-[11px] font-bold text-white/60 leading-relaxed">Build a World in Creator Studio to give your fans a 3D interactive universe to explore — characters, lore, timelines, and a force graph.</p>
          </div>
          <div className="p-6 bg-white/5 rounded-2xl border border-white/5 flex gap-4">
            <Award className="text-small-orange shrink-0" size={20} />
            <p className="text-[11px] font-bold text-white/60 leading-relaxed">Look for the "?" icon while browsing — it marks a hidden track in the Hide N Seek discovery game. Find it to earn PlajahBucks.</p>
          </div>
        </div>
      </section>

      {/* Account & Data section */}
      <section className="mt-12 pt-10 border-t border-white/[0.06]">
        <h3 className="text-xs font-black uppercase tracking-[0.4em] text-white/20 mb-6">Account & Data</h3>
        <div className="flex flex-col sm:flex-row gap-4">
          <button
            onClick={() => onDeleteAccount ? onDeleteAccount() : window.open('/delete-account', '_blank')}
            className="flex items-center gap-4 p-5 bg-red-500/5 hover:bg-red-500/10 border border-red-500/15 hover:border-red-500/30 rounded-2xl transition-all text-left group"
          >
            <div className="w-10 h-10 rounded-xl bg-red-500/15 flex items-center justify-center shrink-0">
              <Trash2 size={18} className="text-red-400" />
            </div>
            <div>
              <div className="font-bold text-sm text-red-300 group-hover:text-red-200 transition-colors">Delete Account &amp; Data</div>
              <div className="text-[11px] text-white/40 mt-0.5">Permanently remove your account and all associated data</div>
            </div>
            <ChevronRight size={16} className="text-white/20 group-hover:text-red-400 ml-auto transition-colors" />
          </button>
          <a
            href="mailto:support@plajah.com"
            className="flex items-center gap-4 p-5 bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.06] hover:border-white/15 rounded-2xl transition-all text-left group"
          >
            <div className="w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center shrink-0">
              <MessageSquare size={18} className="text-white/50" />
            </div>
            <div>
              <div className="font-bold text-sm text-white/70 group-hover:text-white transition-colors">Contact Support</div>
              <div className="text-[11px] text-white/40 mt-0.5">support@plajah.com</div>
            </div>
          </a>
          <div className="flex flex-col gap-4">
            <h4 className="text-[10px] font-black uppercase tracking-[0.4em] text-white/20">Policies</h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-4 bg-white/5 rounded-2xl border border-white/6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="font-bold text-sm">Terms &amp; Conditions</div>
                    <p className="text-[11px] text-white/50 mt-2">Short summary: nothing illegal may be uploaded; we enforce takedowns and account actions for violations.</p>
                  </div>
                </div>
                <div className="mt-4 flex gap-2">
                  <button onClick={() => setQuickPolicy('terms')} className="px-3 py-2 bg-white/10 hover:bg-white/20 rounded-full text-[10px] font-black uppercase tracking-widest">Quick</button>
                  <a href="/policies/terms.html" target="_blank" rel="noreferrer" className="px-3 py-2 bg-white/5 hover:bg-white/10 rounded-full text-[10px] font-black uppercase tracking-widest">Full</a>
                </div>
              </div>

              <div className="p-4 bg-white/5 rounded-2xl border border-white/6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="font-bold text-sm">Privacy &amp; Data</div>
                    <p className="text-[11px] text-white/50 mt-2">Short summary: we follow GDPR/UK rules; users can request access, correction, portability, and deletion.</p>
                  </div>
                </div>
                <div className="mt-4 flex gap-2">
                  <button onClick={() => setQuickPolicy('privacy')} className="px-3 py-2 bg-white/10 hover:bg-white/20 rounded-full text-[10px] font-black uppercase tracking-widest">Quick</button>
                  <a href="/policies/privacy.html" target="_blank" rel="noreferrer" className="px-3 py-2 bg-white/5 hover:bg-white/10 rounded-full text-[10px] font-black uppercase tracking-widest">Full</a>
                </div>
              </div>

              <div className="p-4 bg-white/5 rounded-2xl border border-white/6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="font-bold text-sm">DMCA &amp; Copyright</div>
                    <p className="text-[11px] text-white/50 mt-2">Short summary: copyright complaints handled under DMCA; counter-notice process available; repeat infringers may be terminated.</p>
                  </div>
                </div>
                <div className="mt-4 flex gap-2">
                  <button onClick={() => setQuickPolicy('dmca')} className="px-3 py-2 bg-white/10 hover:bg-white/20 rounded-full text-[10px] font-black uppercase tracking-widest">Quick</button>
                  <a href="/policies/dmca.html" target="_blank" rel="noreferrer" className="px-3 py-2 bg-white/5 hover:bg-white/10 rounded-full text-[10px] font-black uppercase tracking-widest">Full</a>
                  {LEGAL_LAUNCHED && <button onClick={() => setShowCopyrightForm((v) => !v)} className="px-3 py-2 bg-small-orange text-black rounded-full text-[10px] font-black uppercase tracking-widest">{showCopyrightForm ? 'Close' : 'File a notice'}</button>}
                </div>
              </div>
            </div>
            {LEGAL_LAUNCHED && showCopyrightForm && (
              <div id="copyright-notice" className="mt-4">
                <React.Suspense fallback={null}><DMCARequestForm /></React.Suspense>
              </div>
            )}
          </div>
          <div className="flex flex-col gap-3">
            <h4 className="text-[10px] font-black uppercase tracking-[0.4em] text-white/20">Policies</h4>
            <div className="flex flex-col sm:flex-row gap-3">
              <a href="/policies/terms.html" target="_blank" rel="noreferrer" className="px-4 py-3 bg-white/5 hover:bg-white/10 border border-white/5 rounded-2xl text-[10px] font-black uppercase tracking-widest text-white/70">Terms &amp; Conditions</a>
              <a href="/policies/privacy.html" target="_blank" rel="noreferrer" className="px-4 py-3 bg-white/5 hover:bg-white/10 border border-white/5 rounded-2xl text-[10px] font-black uppercase tracking-widest text-white/70">Privacy &amp; Data</a>
              <a href="/policies/dmca.html" target="_blank" rel="noreferrer" className="px-4 py-3 bg-white/5 hover:bg-white/10 border border-white/5 rounded-2xl text-[10px] font-black uppercase tracking-widest text-white/70">DMCA Policy</a>
            </div>
          </div>
        </div>
      </section>

      {/* Quick Policy Modal */}
      <AnimatePresence>
        {quickPolicy && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[120] flex items-center justify-center p-6 bg-black/70">
            <motion.div initial={{ scale: 0.95, y: 10 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.95, y: 10 }} className="w-full max-w-3xl bg-theme-card border border-white/10 rounded-[2rem] p-8 relative">
              <button onClick={() => setQuickPolicy(null)} className="absolute top-6 right-6 text-white/40 hover:text-white">Close</button>
              <h3 className="text-2xl font-black uppercase tracking-widest mb-4">
                {quickPolicy === 'terms' ? 'Terms — Quick Summary' : quickPolicy === 'privacy' ? 'Privacy — Quick Summary' : 'DMCA — Quick Summary'}
              </h3>
              <div className="text-white/70 space-y-3">
                {quickPolicy === 'terms' && (
                  <>
                    <p>Nothing illegal may be uploaded. Users must own or have rights to share content. We enforce takedown, suspension, and termination policies for violations.</p>
                    <p>We reserve the right to remove content that violates our Terms or applicable law.</p>
                  </>
                )}
                {quickPolicy === 'privacy' && (
                  <>
                    <p>We collect basic account and usage data to operate the service. EU/UK users have rights to access, correct, erase, restrict, and port their data.</p>
                    <p>Contact <a href="mailto:privacy@plajah.com" className="text-white underline">privacy@plajah.com</a> to exercise your rights.</p>
                  </>
                )}
                {quickPolicy === 'dmca' && (
                  <>
                    <p>To report copyright infringement send a DMCA notice to <a href="mailto:copyright@plajah.com" className="text-white underline">copyright@plajah.com</a>.</p>
                    <p>A counter-notice process is available for content removed in error; repeat infringers may be terminated.</p>
                  </>
                )}
              </div>
              <div className="mt-6 flex gap-3">
                <a href={quickPolicy === 'terms' ? '/policies/terms.html' : quickPolicy === 'privacy' ? '/policies/privacy.html' : '/policies/dmca.html'} target="_blank" rel="noreferrer" className="px-4 py-2 bg-small-orange text-black font-black rounded-full">Read Full Policy</a>
                <button onClick={() => setQuickPolicy(null)} className="px-4 py-2 bg-white/5 rounded-full font-black">Close</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Interactive Feature Tutorial Walkthrough Modal */}
      <FeatureTutorialModal
        tutorial={selectedTutorial}
        onClose={() => setSelectedTutorial(null)}
      />
    </div>
  );
};

export default HelpCenter;
