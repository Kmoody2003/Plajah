import { deviceTokens } from './services/pushTokensCore';
import express from 'express';
import { cleanDescription } from './utils/description';
// NOTE: `vite` is imported LAZILY inside the dev-only branch below. A static top-level import pulls
// the entire Vite package (esbuild + rollup + its whole dep graph) into memory on EVERY boot — even
// in production, where the Vite dev middleware is never used. That eager load was the bulk of the
// Cloud Run cold-start time and pushed the container past the startup health-check ("failed to start
// and listen on PORT within the allocated timeout"). Loading it only in dev keeps production boot lean.
import path from 'path';
import { fileURLToPath } from 'url';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { plajahTrustProxy } from './services/trustProxy';
import { BskyAgent } from '@atproto/api';
import fs from 'fs/promises';
import { Readable } from 'stream';
import { readFileSync, existsSync } from 'fs';
import { lookup as dnsLookup } from 'node:dns/promises';
import { buildProgramGuide, buildXmltv, buildMrss, nowAndNext, type EpgSlot, type EpgChannel, type MrssItem } from './services/fastChannelEpg';
import { slotDurationSec } from './services/fastChannelTimeline';
import { resolveLine as resolveInventoryLine, planDecrement as planDecrementInventory, variantStockSeed as variantStockSeedInventory, isTracked as isTrackedInventory, isSafeVariantId as isSafeVariantIdInventory } from './services/inventoryCore';
import { computeTax, parseTaxSettings, normalizeTaxClass, type TaxSettings } from './services/taxCore';
import { shouldPushChatMessage } from './services/chat/chatCore';
import { validateTenders, sanitizeTip, parseTenders, tenderLabel, isStoredValueTender, type Tender } from './services/tenderCore';
import { refundNeedsManager, restockMoveId, REFUND_REASONS, commitRefund, planFromOrderDoc, refundLogOf, orderLinesFromDoc, clawbackPoints, applyClawback, type RefundMethod, type RefundReason } from './services/refundCore';
import { casUpdate, type CasStore } from './services/casCore';
import { applyOp, generateCode, formatCode, last4Of, normalizeCode, ledgerEntryId, cleanIdem, rateCheck, sanitizeIssueAmount, buildLiabilityReport, searchCards, giftCardEmailText, isExpired as svIsExpired, DEFAULT_LIMITS as SV_DEFAULT, type CardKind, type LedgerOp, type OpResult, type RateState, type StoredValueLimits } from './services/storedValueCore';
import { bestOffer, type BusinessOffer } from './services/offersCore';
import { buildZReport, sanitizeMovement, normalizeOrder as normalizeOrderZ, normalizeRefund as normalizeRefundZ, type DrawerMovement, type ZReport } from './services/drawerCore';
import { registerPermissionsFor, isValidPin, isValidNewPin, composeDiscounts, DEFAULT_DISCOUNT_LIMIT_PCT, canApprove, recordAttempt, isLocked, type RegisterPermission, type AttemptState } from './services/registerAuthCore';
import { hashPin, verifyPin, signSession, verifySession, SESSION_TTL_MS } from './services/registerAuthServer';
import { registerTicketRoutes, ticketSaleHooks } from './services/ticketServer';
import { registerLaundryRoutes, loadWalletPromo } from './services/laundryServer';
import { computeTopUpBonus, bonusIdemKey } from './services/walletPromoCore';
import { registerAutoRoutes } from './services/autoServer';
import { registerEviteRoutes, recordEviteGift } from './services/evite/eviteServer';
import { registerPoolRoutes, nominatimGeocoder, googleGeocoder } from './services/eventPool/poolServer';
import { registerEviteThemeRoutes,mayUseTemplate as themeMayUse, resolveArt as themeArt, recordThemePurchase } from './services/evite/eviteThemeServer';
import { registerEvitePrintRoutes, fulfillEvitePrint, createGelatoAdapter } from './services/evite/evitePrintServer';
// Evite print orders: one Gelato adapter shared by the routes and the Stripe webhook. No key → PRINT_NOT_CONFIGURED.
const evitePrintGelato = createGelatoAdapter({ apiKey: () => process.env.GELATO_API_KEY, draftOrders: () => process.env.EVITE_PRINT_DRAFT_ORDERS === '1' });
import { buildLinearMediaPlaylist, currentProgrammeMasterUrl, buildM3uLineup, type M3uChannel } from './services/fastChannelHls';
import nodeCrypto from 'node:crypto';
import { spawn } from 'node:child_process';
import dgram from 'node:dgram';
import os from 'node:os';
import Stripe from 'stripe';
import { coraRouter } from './routes/cora';
import { createMusicLabRouter } from './routes/musicLab';
import { createChoraDirectRouter } from './routes/choraDirect';
import { createAdminFilmIngestRouter, handleMuxAssetReadyForPublicDomain, startPublicDomainAutoIngestScheduler } from './routes/adminFilmIngest';
import { createAdminPublishAsRouter } from './routes/adminPublishAs';
import { learnerAuthRouter } from './routes/learnerAuth';
import { schoolsRouter } from './routes/schools';
import { elevateAccountsRouter } from './routes/elevateAccounts';
import { elevateAccessRouter } from './routes/elevateAccess';
import { enrollmentsRouter } from './routes/enrollments';
import { coeditRouter, telaMediaRouter } from './routes/coeditSecurity';
import { docLinksRouter } from './routes/docLinks';
import { hqSecurityRouter } from './routes/hqSecurity';
import { hqFileRouter } from './routes/hqFile';
import { mediaTrashRouter, sweepMediaTrash } from './routes/mediaTrash';
import { canWriteBusinessFiles, hqObjectPathInScope } from './services/hqAccessPolicy';
import { canOpenHqFile } from './services/hqServerAccess';
import { clamConfigFromEnv, clamInstream, verdictFromClam, HEURISTICS_NOTE } from './services/hqMalwareScanner';
import { elevateInvitesRouter } from './routes/elevateInvites';
import { templateShareRouter } from './routes/templateShare';
import { curriculumFetchRouter } from './routes/curriculumFetch';
import { worksheetGradingRouter, splitLegacyWorksheetKeys } from './routes/worksheetGrading';
import { academiaClassRouter } from './routes/academiaClass';
import { objectStoreRouter, objectStoreConfigFromEnv } from './routes/objectStore';
import { createBusinessStaffRouter } from './routes/businessStaff';
import { registerPermsFor as bizRegisterPermsFor, normalizePerms as normalizeBizPerms, type BizPerm } from './services/businessStaffCore';
import { staffActorInfo as bizStaffActorInfo, mergeSeats as mergeBizSeats } from './services/businessStaffServerCore';
import { payrollConnectRouter } from './routes/payrollConnect';
import { postmanRouter } from './routes/postman';
import { articleFeedsRouter } from './routes/articleFeeds';
import { socialConnectRouter,publishToSocialAccounts, socialAccountIds, parseScope } from './routes/socialConnect';
import './routes/socialEngage'; // adds inbox + approval routes to socialConnectRouter
import { blueskyOAuthRouter } from './routes/blueskyOAuth';
import { fediverseNativeRouter } from './routes/fediverseNative';
import { blueskyClientRouter } from './routes/blueskyClient';
import { audiusSessionRouter } from './routes/audiusSession';
import { threadsOAuthRouter } from './routes/threadsOAuth';
import { createPodcast20Router } from './routes/podcast20';
import { createActivityPubRouter, createActivityPubOwnerRouter } from './routes/activitypub';
import { deliverPostToFollowers, deliverDelete, retryDueDeliveries } from './services/activitypub/delivery';
import { createNostr } from './routes/nostr';
import { createOpenPublishRouter } from './routes/openPublish';
import { createOpenNetworksRouter, defaultOpenNetworksDeps } from './routes/openNetworks';
import { threadsClientRouter } from './routes/threadsClient';
import { bookSubmissionsRouter } from './routes/bookSubmissions';
import { campaignsRouter } from './routes/campaigns';
import { createPodRouter, fulfillPodOrderFromStripe } from './routes/pod';
import { createBookVaultRouter } from './routes/bookVault';
import { createMusicDownloadRouter } from './routes/musicDownload';
import { createFastVoteRouter } from './routes/fastVote';
import { cleanRedeemUnits, isInternalPushLink, muxAssetReadable, muxOwnerOf, muxOwnerTag, pushMatchesNotification, ticketActionAllowed } from './services/serverGuards';
import { createMuseumRouter } from './routes/museum';
import { createTerraLawRouter } from './routes/terraLaw';
import { createTelaSignRouter, firestoreSignStore } from './routes/telaSign';
import { createPasskeyRouter, firestorePasskeyStore } from './routes/passkeys';
import { createDataCommonsRouter } from './routes/dataCommons';
import { createMusicLawRouter } from './routes/musicLaw';
import { createGrantsRouter } from './routes/grants';
import { createAdminKeysRouter } from './routes/adminKeys';
import { createAdminPlatformRouter } from './routes/adminPlatform';
import { createAdPlatformRouter } from './routes/adPlatform';
import { createCrewRouter } from './routes/crew';
import { createOnAirRouter } from './routes/onair';
import { createLexiconRouter } from './routes/lexicon';
import { createVoicer as createOnAirVoicer } from './services/onair/voice';
import { createGeminiLane, geminiConfigured, geminiGenerate, laneModel } from './services/ai/geminiLane';
import { systemText, toAnthropicResponse, toGeminiContents } from './services/ai/anthropicCompat';
import { teacherPlayer, teacherSystem, teacherTurns } from './services/melos/beats/band/teacherPrompt';
import { PLATFORM_CUT_PCT as BOOK_PLATFORM_CUT_PCT } from './services/bookmeta/pricing';
import { plajahPlusBreakdown, saleBreakdown, type SaleBreakdown } from './services/payments/saleFees';
import { checkSaleRoute, feesFromMeta, fixedCutBreakdown, paymentRouting, saleMeta, subscriptionRouting, type RouteCheck, type SaleRoute } from './services/payments/directRoute';
import { catalogItem, tierForPrice, itemForLookupKey } from './services/payments/planCatalog';
import { checkoutPriceFor, creatorCentsFor, priceForLookupKey } from './services/payments/catalogStripe';
import { createPlanStoreRouter, onPlanCatalogCheckout, onPlanCatalogSubscription, onPlanCatalogRefund, makeCasUpdate, type PlanWebhookDeps } from './routes/planStore';
import { fsGetVersioned, fsCommit } from './services/firebaseAdminRest';
import { planBaseBytes } from './services/drive/allocation';
import { readRegistry as readEditionRegistry, licenceActive, entitledEditions, editionOf, type BookVersionStamp } from './services/bookEditions/policy';
import { createLedgerRouter, appendLedger } from './routes/ledger';
import { createChoraContribRouter } from './routes/choraContrib';
import { createLabelRouter } from './routes/labels';
import { createBackShowRouter } from './routes/backShow';
import { createLegalAcceptanceRouter } from './routes/legalAcceptance';
import { createCopyrightRouter } from './routes/copyright';
import { createSponsorCopiesRouter, activateCopyPool } from './routes/sponsorCopies';
import { activeRecipients, allocateSplits, checkSplitConfig, createCreatorPayouts, splitsOwedByEarning } from './services/splitPayouts';
import { createCreativeStorageRouter } from './routes/creativeStorage';
import { academiaIntegrityRouter } from './routes/academiaIntegrity';
import { makerBuildRouter } from './routes/makerBuild';
import { terraNoticeRouter } from './routes/terraNotice';
import { telaPdfRouter } from './routes/telaPdf';
import { createGamerRouter } from './routes/gamerNet';
import { createGameTelemetryRouter } from './routes/gameTelemetry';
import { liveGamerStore } from './services/gamerNet/liveStore';
import { verifyIdToken as verifyGamerToken, verifyIdTokenDetailed, fsGetUser as gamerUserDoc } from './services/firebaseAdminRest';
import { createLiveGameRouter } from './routes/liveGames';
import { createLivePartyRouter } from './routes/liveParty';
import { createGamerSocialRouter } from './routes/gamerSocial';
import { createGamerTogether } from './routes/gamerTogether';
import { fsQuery as gamerFsQuery } from './services/firebaseAdminRest';
import { driveRouter } from './routes/drive';
import { planRouter } from './routes/plan';
import { driveTransfersRouter } from './routes/driveTransfers';
import { createBunnyStreamRouter, bunnyWebhookHandler, finishedDocPatch, type HostedVideoRecord } from './routes/bunnyStream';
import { bunnyStreamConfig, type BunnyStreamConfig } from './services/bunnyStream/core';
import { createVideo as bunnyCreateVideo, getVideo as bunnyGetVideo, tusUploadAuth as bunnyTusUploadAuth, verifyWebhook as verifyBunnyWebhook, type BunnyVideo } from './services/bunnyStream/server';
import { createGenCloudRouter, onPackCheckoutCompleted, onPackChargeRefunded, type PackWebhookDeps } from './routes/genCloud';
import { adaptersFromEnv as genCloudAdapters } from './services/genCloud/providers';
import { ledgerStore as genCloudLedgerStore, jobStore as genCloudJobStore, LEDGER_COLLECTION as GENCLOUD_LEDGERS } from './services/genCloud/store';
import { promptModerator as genCloudModerator, firstAvailable as genCloudFirstModerator, geminiModerator as genCloudGeminiModerator, pokeeModerator as genCloudPokeeModerator } from './services/genCloud/moderation';
import { pokeeChat as genCloudPokeeChat, pokeeAvailable as genCloudPokeeAvailable } from './services/ai/pokeeLane';
import { openAiModerate as genCloudOpenAiModerate } from './services/safety/mediaSafetyServer';
import type { PlanId as GenCloudPlanId } from './services/genCloud/tiers';
import { createHqB2Router, liveHqB2Deps } from './routes/hqB2';
import { isB2Path, b2ObjectRequest, deleteHqB2Objects } from './services/hq/b2Store';
import { kithSightingsRouter } from './routes/kithSightings';
import { createAriaSpeakRouter, decideAriaVoiceAccess } from './routes/ariaSpeak';
import { createRtcIceRouter } from './routes/rtcIce';
import { createMeetingsSfuRouter } from './routes/meetingsSfu';
import { livekitConfigFromEnv } from './services/meetings/livekitServer';
import { createPrayerCallRouter } from './routes/prayerCall';
import { registerShuffleRoutes } from './services/shuffle/shuffleServer';
import { createDefaultShuffleDeps } from './services/shuffle/shuffleDeps';
import { decideVerifiedAgentTier, type VerifiedAgentTier, type VerifiedFacts } from './services/aria/ariaTier';
import { isVerifiedAdmin } from './services/platformAdmin';
import { socialServerRouter } from './routes/socialServer';
import { createTrustSafetyRouter } from './routes/trustSafety';
import { createEnforcementRouter, requireCapability } from './routes/enforcement';
import { notifyEmailRouter } from './routes/notifyEmail';
import { dispatchEmailNotification, createServerNotification, listAllUserIds, sendViaResend, lookupAuthUser } from './services/notify/emailNotifyServer';
import { veoRouter } from './routes/veo';
import { taleoRouter, enqueueIfReady as taleoEnqueueIfReady } from './routes/taleo';
import { createMusicIntelRouter } from './routes/musicIntel';
import { createReelloIntelRouter, sweepWaiting as reelloIntelSweep } from './routes/reelloIntel';
import { createStoryIntelRouter } from './routes/storyIntelSources';
import { createGameStoryRouter } from './routes/gameStory';
import { createGameStudioJobsRouter, createGameStudioLibraryRouter, createGameStudioForgeRouter } from './routes/gamestudioJobs';
import { reelloOrgChannelsRouter } from './routes/reelloOrgChannels';
import { createOrgMediaRouter } from './routes/orgMedia';
import { authMethodsRouter } from './routes/authMethods';
import { plajahIdRouter } from './routes/plajahId';
import { elevateGroupsRouter } from './routes/elevateGroups';
// Anti-bot layer (docs/ANTI_BOT_PLAYBOOK.md): App Check monitor, signup-check, shared limits.
import { antiAbuseRouter } from './routes/antiAbuse';
import { createAppCheckMiddleware, verifyAppCheckTokenStrict } from './services/appCheckServer';
import { sharedRateLimit, uidOrIpKey, clientIpKey } from './services/sharedRateLimit';
import { fseGamesRouter } from './routes/fseGames';
import { threatProtectionRouter } from './routes/threatProtection';
import { initSecurityCouncil } from './services/securityCouncil/index';
import { createSecurityCouncilRouter } from './routes/securityCouncil';
import { homeDiscoveryRouter } from './routes/homeDiscovery';
import { matterRouter } from './routes/matterRoutes';
import { localAiRouter } from './routes/localAi';
import { homeHubRouter, HOME_HUB_ORIGINS, isLoopback, requireHubLocal, requireLan, startHomeHub } from './routes/homeHubRoutes';
import { isPrivateLanIp, pinLockKeys, signConnectState, verifyConnectState } from './services/serverGuards';
import { createCustomToken, fsGet, fsSet, fsPatch, fsDelete } from './services/firebaseAdminRest';
import { sweepReleaseAnnouncements } from './services/releases/releaseAnnouncer';
import { createReleaseIo } from './routes/releaseAnnouncements';
// Fabula generation agent — server-side only (these carry the user's provider API key).
import {
  submitMagnific as magnificSubmit, pollMagnific as magnificPoll, verifyMagnificKey,
  opForInput as magnificOpFor, mysticAspect as magnificAspect, fetchAsBase64,
} from './services/fabula/magnificApi';
import {
  submitRunway as runwaySubmit, pollRunway as runwayPoll, verifyRunwayKey,
  opForRunwayInput as runwayOpFor, runwayAspect,
} from './services/fabula/runwayApi';
import {
  saveKey as genVaultSaveKey, readKey as genVaultReadKey, revokeKey as genVaultRevokeKey,
  listLinked as genVaultListLinked, type VaultStore as GenVaultStore,
} from './services/fabula/genVault';
import { mirrorResults as mirrorGenResults } from './services/fabula/genMirror';
import { buildFfmpegArgs } from './services/crossover/engine';
import { extFor } from './services/crossover/formats';
import type { Recipe as CxRecipe, MediaKind as CxKind, MediaProbe as CxProbe } from './services/crossover/types';
import { ARIA_ART_COUNCIL_METHOD } from './services/aria/ariaCreativeRoles';
import { ravencrestCanonDigest } from './services/game/council/ravencrestCanon';
import { protectPlaylist } from './services/choraUploadQueue';
import { createCouncil } from './services/council/councilRoutes';
import { createEditorialCouncil } from './services/editorial/council/editorialRoutes';
import { FABULA_BROADCAST_PACKS } from './services/fabula/broadcastPacks';
import {
  runChoraTranscodeWorker, startChoraTranscodeScheduler, PROCESSING_STALE_MS,
  type ChoraTranscodeDeps, type TrackCandidate as ChoraTrackCandidate,
} from './services/choraTranscodeWorker.js';
import {
  runLyricSyncWorker, syncAndRecord, needsLyricSync, lyricJobId, LYRIC_MAX_ATTEMPTS,
  type LyricSyncDeps, type LyricCandidate, type LyricJobDoc,
} from './services/lyricSyncWorker.js';
import {
  type ChoraVoiceTrack,
  handleAlexaRequest,
  searchChora,
  getChoraTrackByToken,
  verifyAlexaSignature,
} from './services/alexaService.js';
import { handleGoogleActionRequest } from './services/googleHomeService.js';
import { handleBixbyRequest } from './services/bixbyService.js';
import {
  DEFAULT_CHART, sysAccountsOf, accountDocId, journalDocId, payoutDocId, payoutLineDocId, onlineGiftDocId,
  onlineGiftEntry, feeEntry, refundEntry, disputeFeeEntry, payoutEntry,
  type DraftJournal, type SysAccounts,
} from './services/acctPosting';
import { grossUpCents, giftCentsFromGross, applicationFeePercent } from './services/giftFees';
import { receiptPdf, bytesToBase64 } from './services/givingPdf';
import { receiptEmail, statementEmail, receiptNoOf, statementOrgOf, EMAIL_RE } from './services/givingEmailCore';
import { createBilling } from './routes/billing';
import { bumpQuota, PUSH_PAIR_DAILY_LIMIT, PUSH_SENDER_DAILY_LIMIT } from './services/usageQuota';
import { canOpenSanctuaryItem, itemNamesGatedPath, sanctuaryItemOwner, SANCTUARY_ITEM_OWNER } from './services/sanctuaryMediaCore';
import { fsAddClassMember, fsClassRoster } from './services/firebaseAdminRest';
import { mergeOrgFinance, financeViewFor, financeViewLevel } from './services/orgFinanceCore';
import { ORG_ID_RE, buildOrgManifest, injectOrgHead, type OrgManifestInput } from './services/orgAppIcon';
import { applyAttribution, checkAttribution, type AttributionDeps } from './services/giftAttributionServer';
import { deriveAlerts as pulseDeriveAlerts, alertAudience as pulseAudience, prefAllows as pulsePrefAllows } from './services/acctPulse';
import { isFutureRelease } from './services/releases/visibility';
import { filmDistributionOf, resolveFilmCharge } from './services/filmPricing';
import { dbIdFor } from './services/opsCollections';
import { mirrorDoc, reconcileMirrors, isMirroredPath, subjectToDoc } from './services/opsMirror';

// Stripe TEST MODE (local only): `STRIPE_TEST_MODE=1` or `--stripe-test`. Its keys come from the git-ignored
// .env.stripe-test.local, loaded FIRST so they win over the live keys in .env.local. getStripe() then refuses any
// non-test key, store checkouts pay out to one test connected account, and Connect onboarding is switched off so a
// seller's live account id can never be overwritten by a test one.
if (process.argv.includes('--stripe-test')) process.env.STRIPE_TEST_MODE = '1';
const STRIPE_TEST_MODE = process.env.STRIPE_TEST_MODE === '1';
if (STRIPE_TEST_MODE) {
  if (process.env.K_SERVICE) throw new Error('STRIPE_TEST_MODE is for local runs only — never set it on Cloud Run.');
  try {
    readFileSync('.env.stripe-test.local', 'utf8').split('\n').forEach(line => {
      const t = line.trim();
      if (!t || t.startsWith('#') || t.indexOf('=') === -1) return;
      const k = t.slice(0, t.indexOf('=')).trim(), v = t.slice(t.indexOf('=') + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
      if (k && !(k in process.env)) process.env[k] = v;
    });
  } catch { console.warn('[Stripe test] .env.stripe-test.local not found — copy .env.stripe-test.example and fill it in.'); }
}

// Load .env.local (development) or .env (production) — no dotenv dependency needed
for (const envFile of ['.env.local', '.env']) {
  try {
    readFileSync(envFile, 'utf8').split('\n').forEach(line => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) return;
      const eq = trimmed.indexOf('=');
      if (eq === -1) return;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      // Strip one pair of matching surrounding quotes, as dotenv does — KEY='{"json":…}' must
      // arrive as the JSON, not with the quotes (that silently broke GOOGLE_SERVICE_ACCOUNT_JSON).
      if (val.length >= 2 && (val[0] === '"' || val[0] === "'") && val[val.length - 1] === val[0]) val = val.slice(1, -1);
      if (key && !(key in process.env)) process.env[key] = val;
    });
    break;
  } catch {}
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Guard dev server process against background worker gRPC and transient network stream terminations
process.on('unhandledRejection', (reason) => {
  console.warn('[Server] Handled rejection:', reason);
});
process.on('uncaughtException', (error) => {
  console.error('[Server] Uncaught exception:', error);
});
process.on('exit', (code) => {
  console.error('[Server] Process exit event with code:', code);
});
process.on('SIGTERM', () => {
  console.error('[Server] Process received SIGTERM');
});
process.on('SIGINT', () => {
  console.error('[Server] Process received SIGINT');
});

// ── Google service-account auth for Firestore REST ──────────────────────────
// Unauthenticated REST calls evaluate as request.auth == null in security
// rules, so every server-side WRITE was silently rejected. With
// GOOGLE_SERVICE_ACCOUNT_JSON set (full service-account key JSON), we mint
// short-lived OAuth tokens and the server gets full datastore access.
let _gsaToken: { token: string; exp: number } | null = null;
async function getGoogleAccessToken(): Promise<string | null> {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  if (_gsaToken && Date.now() < _gsaToken.exp - 120_000) return _gsaToken.token;
  try {
    const sa = JSON.parse(raw);
    const now = Math.floor(Date.now() / 1000);
    const b64url = (s: string) => Buffer.from(s).toString('base64url');
    const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/cloud-platform',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }))}`;
    const signer = nodeCrypto.createSign('RSA-SHA256');
    signer.update(unsigned);
    const jwt = `${unsigned}.${signer.sign(sa.private_key).toString('base64url')}`;
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${jwt}`,
    });
    const data = await res.json() as any;
    if (!data.access_token) return null;
    _gsaToken = { token: data.access_token, exp: Date.now() + (data.expires_in ?? 3600) * 1000 };
    return _gsaToken.token;
  } catch (err: any) {
    console.error('[Auth] Service account token mint failed:', err.message);
    return null;
  }
}

async function firestoreAuthHeaders(): Promise<Record<string, string>> {
  const token = await getGoogleAccessToken();
  return token
    ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
    : { 'Content-Type': 'application/json' };
}

// ── Social video generation (cover + audio → MP4 for Facebook/Instagram inline play) ──
// Meta only autoplays a direct video/mp4 in-feed, not an HTML audio player — so for music
// shares we render a short cover+audio MP4 and point og:video at it. Cached in Cloud Storage.
const STORAGE_BUCKET = process.env.STORAGE_BUCKET || 'gen-lang-client-0665118474.firebasestorage.app';
/** Evite creator-theme deps, set where the routes register; the Stripe webhook uses them for `evite_theme`. */
let eviteThemeDeps: any = null;

// Firebase project id for FCM HTTP v1 (messages:send). Prefer the service-account
// JSON's project_id; fall back to the storage bucket prefix.
function fcmProjectId(): string {
  try {
    const sa = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '{}');
    if (sa.project_id) return sa.project_id as string;
  } catch { /* ignore */ }
  return STORAGE_BUCKET.split('.')[0];
}

async function gcsObjectExists(objectPath: string): Promise<boolean> {
  const token = await getGoogleAccessToken();
  if (!token) return false;
  try {
    const url = `https://storage.googleapis.com/storage/v1/b/${STORAGE_BUCKET}/o/${encodeURIComponent(objectPath)}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    return res.ok;
  } catch { return false; }
}

async function gcsUpload(objectPath: string, data: Buffer, contentType: string): Promise<boolean> {
  const token = await getGoogleAccessToken();
  if (!token) return false;
  try {
    const url = `https://storage.googleapis.com/upload/storage/v1/b/${STORAGE_BUCKET}/o?uploadType=media&name=${encodeURIComponent(objectPath)}`;
    const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': contentType }, body: data as any });
    return res.ok;
  } catch { return false; }
}

/** Upload with a Firebase download token attached, so the object can be read back at the same
 *  `firebasestorage.googleapis.com/...?alt=media&token=` URL the client-side uploader produces.
 *  Plain `gcsUpload` can't do this — `uploadType=media` carries no metadata. */
async function gcsUploadWithDownloadToken(
  objectPath: string, data: Buffer, contentType: string, downloadToken: string,
): Promise<boolean> {
  const token = await getGoogleAccessToken();
  if (!token) return false;
  try {
    const boundary = `plajah${nodeCrypto.randomBytes(12).toString('hex')}`;
    const meta = JSON.stringify({
      name: objectPath,
      contentType,
      metadata: { firebaseStorageDownloadTokens: downloadToken },
    });
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`),
      data,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const url = `https://storage.googleapis.com/upload/storage/v1/b/${STORAGE_BUCKET}/o?uploadType=multipart`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${boundary}` },
      body: body as any,
    });
    return res.ok;
  } catch { return false; }
}

/** The uploader stamped on a Storage object. Storage rules make the stamp self-only and immutable by others. */
async function gcsObjectOwner(objectPath: string): Promise<string | null> {
  const token = await getGoogleAccessToken();
  if (!token) return null;
  try {
    const res = await fetch(`https://storage.googleapis.com/storage/v1/b/${STORAGE_BUCKET}/o/${encodeURIComponent(objectPath)}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return null;
    const j = await res.json() as { metadata?: { ownerUid?: string } };
    return j.metadata?.ownerUid || null;
  } catch { return null; }
}

async function gcsDownload(objectPath: string): Promise<Buffer | null> {
  const token = await getGoogleAccessToken();
  if (!token) return null;
  try {
    const url = `https://storage.googleapis.com/storage/v1/b/${STORAGE_BUCKET}/o/${encodeURIComponent(objectPath)}?alt=media`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch { return null; }
}

/** Download a remote URL to a local temp file (ffmpeg can't reliably loop a remote image). */
async function fetchToTmp(url: string, ext: string): Promise<string | null> {
  try {
    const res = await safeOutboundFetch(url);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 100) return null;
    const p = path.join(os.tmpdir(), `sv_${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`);
    await fs.writeFile(p, buf);
    return p;
  } catch { return null; }
}

/** Run ffmpeg with the given args; capture stderr + guard with a wall-clock timeout. */
function runFfmpeg(args: string[], timeoutMs = 45000): Promise<{ ok: boolean; err: string }> {
  return new Promise((resolve) => {
    let stderr = '';
    let ff: ReturnType<typeof spawn>;
    try { ff = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] }); }
    catch (e: any) { return resolve({ ok: false, err: `spawn failed: ${e?.message || e}` }); }
    ff.stderr?.on('data', (d) => { stderr += d.toString(); if (stderr.length > 6000) stderr = stderr.slice(-6000); });
    const killer = setTimeout(() => { stderr += '\n[timeout — killed]'; try { ff.kill('SIGKILL'); } catch { /* */ } }, timeoutMs);
    ff.on('error', (e: any) => { clearTimeout(killer); resolve({ ok: false, err: `${stderr}\nerror: ${e?.message || e}`.slice(-2000) }); });
    ff.on('close', (code) => { clearTimeout(killer); resolve({ ok: code === 0, err: code === 0 ? '' : `${stderr}\n[exit ${code}]`.slice(-2000) }); });
  });
}

/** Run ffprobe and return the parsed JSON (streams + format) plus stderr. */
function runFfprobe(input: string, timeoutMs = 30000): Promise<{ ok: boolean; json: any; err: string }> {
  return new Promise((resolve) => {
    let out = ''; let err = '';
    let ff: ReturnType<typeof spawn>;
    try {
      ff = spawn('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-print_format', 'json', input], { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e: any) { return resolve({ ok: false, json: null, err: `spawn failed: ${e?.message || e}` }); }
    ff.stdout?.on('data', (d) => { out += d.toString(); });
    ff.stderr?.on('data', (d) => { err += d.toString(); if (err.length > 4000) err = err.slice(-4000); });
    const killer = setTimeout(() => { try { ff.kill('SIGKILL'); } catch { /* */ } }, timeoutMs);
    ff.on('error', (e: any) => { clearTimeout(killer); resolve({ ok: false, json: null, err: `${err}\n${e?.message || e}` }); });
    ff.on('close', (code) => {
      clearTimeout(killer);
      let json: any = null;
      try { json = JSON.parse(out); } catch { /* */ }
      resolve({ ok: code === 0 && !!json, json, err });
    });
  });
}

/**
 * Audio → time-coded captions. The ONE transcription pipeline behind "Sync Lyrics", the post-upload
 * auto-sync, Show Mode's on-demand sync and the library backfill (see ensureTrackLyricSync below).
 * Throws CaptionError(status, message) for anything the caller should surface.
 */
class CaptionError extends Error { constructor(public status: number, message: string) { super(message); } }
async function generateTimedCaptions(opts: { audioUrl?: string; title?: string; artist?: string; kind?: string }): Promise<{ time: number; text: string }[]> {
  const geminiKey = process.env.GOOGLE_AI_API_KEY || process.env.VITE_GOOGLE_AI_API_KEY || process.env.GEMINI_API_KEY || '';
  if (!geminiKey) throw new CaptionError(503, 'Gemini not configured');
  const { audioUrl, title, artist, kind } = opts;
  if (!audioUrl || !/^https?:\/\//.test(audioUrl)) throw new CaptionError(400, 'audioUrl required');
  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const inputPath = path.join(os.tmpdir(), `capin_${stamp}`);
  const tmpChunks: string[] = [];
  try {
    const aRes = await fetch(audioUrl, { signal: AbortSignal.timeout(25000) });
    if (!aRes.ok) throw new CaptionError(502, `audio fetch ${aRes.status}`);
    const mimeType = (aRes.headers.get('content-type') || 'audio/mpeg').split(';')[0];
    const buf = Buffer.from(await aRes.arrayBuffer());
    // Generous ceiling that only guards the Cloud Run instance's memory against a runaway
    // download — NOT the old 22MB gate that silently rejected large WAV masters. Older Chora
    // tracks never got a compressed rendition, so they arrive here as ~40-60MB uncompressed
    // masters; ffmpeg downsamples them below Gemini's inline limit before transcription (the
    // windowed path re-encodes each slice from disk; the single-shot path transcodes the whole
    // file — see below), so raw size no longer needs to block the request.
    if (buf.length > 250 * 1024 * 1024) throw new CaptionError(413, 'audio too large to transcribe');

    const { GoogleGenAI, Type } = await import('@google/genai');
    const genai = new GoogleGenAI({ apiKey: geminiKey });

    // Write to disk once — both the duration probe and every ffmpeg slice/transcode below read
    // from here, so the raw buffer never has to be small.
    await fs.writeFile(inputPath, buf);
    // Probe the true duration (also the anchor for overshoot clamping / windowing).
    let dur = 0;
    try {
      const { json } = await runFfprobe(inputPath);
      dur = parseFloat(json?.format?.duration || '0') || 0;
    } catch { /* probe is best-effort */ }

    let captions: { time: number; text: string }[] = [];

    // ── Primary path: WINDOWED transcription ──────────────────────────────────────────
    // The whole-song single-shot approach drifts — an LLM aligns well inside ~45s but its
    // timestamps wander (and often stall then jump) over a full track, which is exactly the
    // "lyrics freeze at 25% then resume out of sync" failure. Instead we slice the audio into
    // short overlapping windows with ffmpeg (whose -ss start is ground truth), transcribe each
    // window with 0-based local timestamps, add the window's exact start, and tile them. The
    // absolute timing never accumulates error because every window is re-anchored to real time.
    // Bounded to ≤10 min so the sequential window calls stay inside the Cloud Run request budget;
    // longer audio (sermons) uses the single-shot path below.
    const canWindow = dur > 55 && dur <= 600;
    if (canWindow) {
      const OVERLAP = 8;                 // seconds shared between neighbours
      const winLen = 45;                 // short enough that the LLM stays aligned
      const step = winLen - OVERLAP;     // 37s of unique coverage per window
      const half = OVERLAP / 2;
      const starts: number[] = [];
      for (let s = 0; s < dur - 1; s += step) starts.push(Math.round(s * 100) / 100);

      // Windows are independent, so they run a few at a time (results keep their slot, so order
      // and the tiling below are unchanged). Sequential took 60-90s a song; this is ~3x faster,
      // which is what lets the lyric worker get through several songs per Cloud Run request.
      const perWindow: { time: number; text: string }[][] = starts.map(() => []);
      let windowFailures = 0;
      const WINDOW_CONCURRENCY = 3;
      let nextWin = 0;
      const runWindow = async (i: number) => {
        const start = starts[i];
        const thisLen = Math.min(winLen, dur - start + 0.5);
        const chunkPath = path.join(os.tmpdir(), `capw_${stamp}_${i}.mp3`);
        tmpChunks.push(chunkPath);
        // Accurate seek + downmix to mono 16 kHz mp3 (tiny payload, plenty for transcription).
        const { ok } = await runFfmpeg(
          ['-y', '-accurate_seek', '-ss', String(start), '-i', inputPath, '-t', String(Math.ceil(thisLen)),
           '-ac', '1', '-ar', '16000', '-b:a', '48k', '-f', 'mp3', chunkPath], 30000);
        if (!ok) { windowFailures++; return; }
        try {
          const cbuf = await fs.readFile(chunkPath);
          const local = await transcribeAudioWindow(genai, Type, cbuf.toString('base64'), 'audio/mpeg',
            { title, artist, kind, windowSec: thisLen });
          // Lift local (clip-relative) timestamps into absolute song time.
          perWindow[i] = local.map(c => ({ time: Math.round((c.time + start) * 100) / 100, text: c.text }));
        } catch { windowFailures++; }
      };
      await Promise.all(Array.from({ length: Math.min(WINDOW_CONCURRENCY, starts.length) }, async () => {
        while (nextWin < starts.length) await runWindow(nextWin++);
      }));

      // Tile: give each window a non-overlapping "claim" region so the shared overlap can't
      // double-list a line. Region i = [start_i + half, start_i + step + half); the first window
      // opens at -inf and the last closes at +inf, so the regions cover the song edge-to-edge.
      for (let i = 0; i < perWindow.length; i++) {
        const start = starts[i];
        const claimStart = i === 0 ? -Infinity : start + half;
        const claimEnd = i === perWindow.length - 1 ? Infinity : start + step + half;
        for (const c of perWindow[i]) if (c.time >= claimStart && c.time < claimEnd) captions.push(c);
      }
      captions.sort((a, b) => a.time - b.time);
      if (windowFailures) console.warn(`[AI] captions: ${windowFailures}/${starts.length} windows failed`);
    }

    // ── Fallback: single-shot (short clips, long spoken word, no ffmpeg, or windows empty) ──
    if (captions.length === 0) {
      const speechPrompt = `You are a precise speech transcription engine. Transcribe the spoken audio titled "${(title || '').slice(0, 200)}"${artist ? ` by "${(artist || '').slice(0, 200)}"` : ''} into time-coded captions covering the ENTIRE duration from first word to last.

Rules:
- Timestamps precise to 0.1 seconds; each marks the exact moment that phrase BEGINS.
- Transcribe every spoken word accurately; do NOT invent, summarise, or skip content.
- Preserve any Bible passages / scripture references exactly as spoken (e.g. "John 3:16").
- Each "text" entry is one natural spoken phrase or sentence clause (~6-15 words).
- Sort by ascending time; the final entry must be near the true end — do not stop early.`;
      const lyricPrompt = `You are a precise audio transcription engine. Listen to every second of this audio titled "${(title || '').slice(0, 200)}" by "${(artist || '').slice(0, 200)}" and generate time-coded captions covering the ENTIRE duration from first word to last.

Rules:
- Timestamps must be precise to 0.1 seconds (e.g. 14.3, not 14). Each timestamp marks the exact moment that line BEGINS being sung or spoken.
- Cover every section: intro, verses, pre-chorus, chorus, bridge, outro, and any spoken parts.
- For purely instrumental gaps longer than 3 seconds with no vocals, add an "(instrumental)" entry with the correct start time.
- Do NOT invent or guess lyrics — only transcribe words you can clearly hear in the audio.
- Each "text" entry should be one sung phrase of roughly 3-8 words. Do not merge multiple lines into one entry.
- Sort all entries by ascending time.
- CRITICAL: keep timing accurate through the WHOLE song. A common failure is timestamps drifting behind (or ahead of) the audio after the first minute — re-anchor to what you actually hear every ~20 seconds, and never let a timestamp exceed the audio's real length.
- The last entry must be close to the actual end of the audio — do not stop early.`;
      // Send a compact, downmixed copy rather than the raw bytes: a mono 16 kHz mp3 is a fraction
      // of a WAV master and stays under Gemini's ~20MB inline-data limit — which is what makes
      // this path work for older large-file tracks. Bitrate drops for very long spoken word so
      // even an hour-long sermon fits. Falls back to the raw bytes only if the transcode fails
      // (e.g. ffmpeg missing) and they're already small enough.
      let ssData = buf.toString('base64');
      let ssMime = mimeType;
      const INLINE_CAP = 19 * 1024 * 1024;
      {
        const fullPath = path.join(os.tmpdir(), `capfull_${stamp}.mp3`);
        tmpChunks.push(fullPath);
        const bitrate = dur > 1500 ? '24k' : dur > 700 ? '32k' : '48k';
        const { ok } = await runFfmpeg(
          ['-y', '-i', inputPath, '-ac', '1', '-ar', '16000', '-b:a', bitrate, '-f', 'mp3', fullPath], 120000);
        if (ok) {
          try {
            const fbuf = await fs.readFile(fullPath);
            if (fbuf.length <= INLINE_CAP) { ssData = fbuf.toString('base64'); ssMime = 'audio/mpeg'; }
          } catch { /* keep raw */ }
        }
      }
      // If even the compressed copy (or an un-transcodable raw file) is over the inline limit, we
      // genuinely can't send it — report it clearly instead of letting Gemini reject it opaquely.
      if (Buffer.byteLength(ssData, 'base64') > INLINE_CAP) {
        throw new CaptionError(413, 'audio too large to transcribe');
      }
      const response = await genai.models.generateContent({
        model: 'gemini-3.6-flash',
        contents: [
          { inlineData: { data: ssData, mimeType: ssMime } },
          { text: kind === 'speech' ? speechPrompt : lyricPrompt },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: { type: Type.OBJECT, properties: { time: { type: Type.NUMBER }, text: { type: Type.STRING } }, required: ['time', 'text'] },
          },
          maxOutputTokens: 65536,
          // Gemini 3.x: thinkingBudget is an invalid argument; thinkingLevel replaces it.
          thinkingConfig: { thinkingLevel: 'minimal' },
        },
      });
      const raw = (response as any).text || '[]';
      let arr: any[] = [];
      try { arr = JSON.parse(raw); }
      catch { const cut = raw.lastIndexOf('}'); if (cut > 0) { try { arr = JSON.parse(raw.slice(0, cut + 1) + ']'); } catch { arr = []; } } }
      captions = Array.isArray(arr)
        ? arr.filter(c => typeof c?.time === 'number' && !isNaN(c.time) && typeof c?.text === 'string' && c.text.trim())
             .map(c => ({ time: c.time, text: c.text.trim() }))
        : [];
      // The single-shot path is the drift-prone one, so keep the overshoot compression here.
      if (captions.length && dur > 0) {
        const last = captions[captions.length - 1].time;
        if (last > dur * 1.02) { const k = (dur * 0.99) / last; captions = captions.map(c => ({ time: Math.round(c.time * k * 100) / 100, text: c.text })); }
      }
    }

    // ── Common post-processing: drop adjacent near-duplicate lines, enforce non-decreasing time.
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const deduped: { time: number; text: string }[] = [];
    for (const c of captions) {
      const p = deduped[deduped.length - 1];
      if (p && norm(p.text) === norm(c.text) && Math.abs(c.time - p.time) < 2.5) continue; // overlap echo
      deduped.push(c);
    }
    let prev = -Infinity;
    captions = deduped.map(c => { const t = Math.max(prev, c.time); prev = t; return { time: Math.round(t * 100) / 100, text: c.text }; });

    return captions;
  } finally {
    fs.rm(inputPath, { force: true }).catch(() => {});
    for (const f of tmpChunks) fs.rm(f, { force: true }).catch(() => {});
  }
}

/**
 * Transcribe ONE short audio window into captions whose timestamps are RELATIVE to the
 * start of the clip (0.0 = first sample). Short windows are the whole point: an LLM aligns
 * accurately inside ~45s but drifts badly over a full song, so we align locally and let the
 * caller add each window's exact (ffmpeg-extracted) start offset to recover absolute time.
 */
async function transcribeAudioWindow(
  genai: any, Type: any, base64: string, mimeType: string,
  meta: { title?: string; artist?: string; kind?: string; windowSec: number },
): Promise<{ time: number; text: string }[]> {
  const isSpeech = meta.kind === 'speech';
  const secs = Math.max(1, Math.round(meta.windowSec));
  const prompt = `You are a precise audio transcription engine. This is a ${secs}-second EXCERPT clipped from "${(meta.title || '').slice(0, 160)}"${meta.artist ? ` by "${(meta.artist || '').slice(0, 160)}"` : ''}.
Transcribe ${isSpeech ? 'every spoken phrase (including any Bible book names, chapter numbers, verse numbers, and scripture readings)' : 'every sung or spoken line'} you can clearly hear in THIS excerpt.
Rules:
- Timestamps are RELATIVE TO THE START OF THIS EXCERPT: 0.0 is the clip's first sample. Precise to 0.1s.
- The clip is only ${secs} seconds long, so NO timestamp may be negative or exceed ${secs}.
- Each "text" entry is one natural ${isSpeech ? 'phrase or sentence clause (~6-15 words). Preserve Bible book names, chapters, and verses accurately (e.g. "Romans chapter 8 verse 28", "1 Corinthians 13:4", "Psalm 23")' : 'line (~3-8 words)'}. Do not merge multiple lines.
- The clip may begin or end mid-line — still transcribe the partial lines you clearly hear.
- Do NOT invent, guess, or summarise. Only transcribe clearly audible words. If the clip is purely instrumental or silent, return [].
- Sort entries by ascending time.`;
  const response = await genai.models.generateContent({
    model: 'gemini-3.6-flash',
    contents: [
      { inlineData: { data: base64, mimeType } },
      { text: prompt },
    ],
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: { type: Type.OBJECT, properties: { time: { type: Type.NUMBER }, text: { type: Type.STRING } }, required: ['time', 'text'] },
      },
      maxOutputTokens: 8192,
      // Gemini 3.x: thinkingBudget is an invalid argument; thinkingLevel replaces it.
      thinkingConfig: { thinkingLevel: 'minimal' },
    },
  });
  const raw = (response as any).text || '[]';
  let arr: any[] = [];
  try { arr = JSON.parse(raw); }
  catch { const cut = raw.lastIndexOf('}'); if (cut > 0) { try { arr = JSON.parse(raw.slice(0, cut + 1) + ']'); } catch { arr = []; } } }
  return Array.isArray(arr)
    ? arr.filter(c => typeof c?.time === 'number' && !isNaN(c.time) && typeof c?.text === 'string' && c.text.trim())
         // Clamp any stray out-of-clip timestamps back into [0, windowSec].
         .map(c => ({ time: Math.min(Math.max(0, c.time), meta.windowSec), text: c.text.trim() }))
    : [];
}

/** Shape an ffprobe JSON result into a Crossover MediaProbe. */
function ffprobeToProbe(json: any, stderr: string): CxProbe {
  const warnings: string[] = [];
  const streams: any[] = json?.streams || [];
  const v = streams.find((s) => s.codec_type === 'video');
  const a = streams.find((s) => s.codec_type === 'audio');
  const fmt = json?.format || {};
  let fps: number | undefined;
  if (v?.r_frame_rate && /\d+\/\d+/.test(v.r_frame_rate)) {
    const [n, d] = v.r_frame_rate.split('/').map(Number);
    if (d) fps = Math.round((n / d) * 100) / 100;
  }
  const probe: CxProbe = {
    container: (fmt.format_name || '').split(',')[0] || '',
    durationSec: fmt.duration ? Number(fmt.duration) : undefined,
    bitrate: fmt.bit_rate ? Number(fmt.bit_rate) : undefined,
    width: v?.width,
    height: v?.height,
    fps,
    videoCodec: v?.codec_name,
    audioCodec: a?.codec_name,
    sampleRate: a?.sample_rate ? Number(a.sample_rate) : undefined,
    channels: a?.channels,
    warnings,
  };
  if (/moov atom not found/i.test(stderr)) { probe.needsFinalize = true; warnings.push('Container index/moov atom missing — needs finalizing.'); }
  if (stderr && !probe.needsFinalize && /(invalid data|error|corrupt)/i.test(stderr)) { probe.corrupt = true; warnings.push(stderr.split('\n')[0].slice(0, 160)); }
  return probe;
}

const CX_MIME: Record<string, string> = {
  mp4: 'video/mp4', mov: 'video/quicktime', mkv: 'video/x-matroska', webm: 'video/webm',
  ts: 'video/mp2t', mpg: 'video/mpeg', avi: 'video/x-msvideo', gif: 'image/gif',
  wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', flac: 'audio/flac', ogg: 'audio/ogg',
  opus: 'audio/opus', aiff: 'audio/aiff', caf: 'audio/x-caf',
  png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif', tiff: 'image/tiff',
};
const cxRand = () => `${Date.now()}_${Math.random().toString(36).slice(2)}`;

// Free-tier conversion cap (admins/staff unlimited). Plajah+ unlimited is a
// future step — add the plan check here AND in services/crossoverUsage.ts together.
const CX_FREE_LIMIT = 3;
async function cxUsage(uid: string, isAdmin: boolean): Promise<{ isAdmin: boolean; used: number }> {
  const u = await firestoreRead('users', uid);
  // `isAdmin` comes from isPlatformAdminReq (verified), never from the editable profile role.
  return { isAdmin, used: Number(u?.crossoverConversions || 0) };
}

/** Cover image + up to 45s of audio → a small square MP4. TWO passes so a huge album cover
 *  (real ones are 20–30 MB) doesn't OOM the instance: decode+shrink the cover to 720×720 ONCE,
 *  then loop that tiny image over the audio. */
async function generateSocialVideoMp4(coverUrl: string, audioUrl: string): Promise<{ buf: Buffer | null; err: string }> {
  const coverPath = await fetchToTmp(coverUrl, 'img');
  if (!coverPath) return { buf: null, err: 'cover download failed' };
  const smallCover = path.join(os.tmpdir(), `svc_${Date.now()}_${Math.random().toString(36).slice(2)}.jpg`);
  const out = path.join(os.tmpdir(), `sv_${Date.now()}_${Math.random().toString(36).slice(2)}.mp4`);
  const cleanup = () => { for (const p of [coverPath, smallCover, out]) fs.unlink(p).catch(() => {}); };

  // Pass 1 — decode the (possibly enormous) cover exactly once → a tiny 720×720 JPEG.
  const shrink = await runFfmpeg(['-y', '-i', coverPath, '-vf', 'scale=720:720:force_original_aspect_ratio=increase,crop=720:720', '-frames:v', '1', smallCover], 30000);
  fs.unlink(coverPath).catch(() => {});
  if (!shrink.ok) { cleanup(); return { buf: null, err: `cover shrink: ${shrink.err}` }; }

  // Pass 2 — loop the tiny image over the audio (low memory). Audio streams from the URL.
  const enc = await runFfmpeg([
    '-y', '-loop', '1', '-framerate', '2', '-i', smallCover, '-i', audioUrl, '-t', '45',
    '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'stillimage', '-pix_fmt', 'yuv420p', '-r', '15',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-movflags', '+faststart', '-shortest', out,
  ], 45000);
  fs.unlink(smallCover).catch(() => {});
  if (!enc.ok) { fs.unlink(out).catch(() => {}); console.error('[social-video] ffmpeg failed:', enc.err.slice(-300)); return { buf: null, err: `encode: ${enc.err}` }; }

  try { const buf = await fs.readFile(out); fs.unlink(out).catch(() => {}); return { buf, err: '' }; }
  catch (e: any) { return { buf: null, err: `read failed: ${e?.message || e}` }; }
}

/** Cover image → a gorgeous, Meta-safe 1200×630 JPEG social card. The crisp full album
 *  art is centered over a blurred fill of itself, so nothing is cropped and the card grabs
 *  attention on both X (summary_large_image) and Facebook. Raw covers are 20–30 MB PNGs that
 *  Facebook silently drops (>8 MB) — this is the #1 reason album art wasn't previewing. */
async function generateSocialImageJpg(coverUrl: string): Promise<{ buf: Buffer | null; err: string }> {
  const coverPath = await fetchToTmp(coverUrl, 'img');
  if (!coverPath) return { buf: null, err: 'cover download failed' };
  const out = path.join(os.tmpdir(), `si_${Date.now()}_${Math.random().toString(36).slice(2)}.jpg`);
  const cleanup = () => { for (const p of [coverPath, out]) fs.unlink(p).catch(() => {}); };
  // Blurred-fill background + centered sharp art. One decode, split into two paths.
  const fancy = '[0:v]split=2[a][b];[a]scale=1200:630:force_original_aspect_ratio=increase,crop=1200:630,gblur=sigma=30[bg];[b]scale=606:606:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,format=yuv420p';
  let enc = await runFfmpeg(['-y', '-i', coverPath, '-filter_complex', fancy, '-frames:v', '1', '-q:v', '3', out], 30000);
  if (!enc.ok) {
    // Fallback (no gblur dependency): letterbox the whole art onto a black 1200×630.
    enc = await runFfmpeg(['-y', '-i', coverPath, '-vf', 'scale=1200:630:force_original_aspect_ratio=decrease,pad=1200:630:(ow-iw)/2:(oh-ih)/2:color=black', '-frames:v', '1', '-q:v', '3', out], 30000);
  }
  fs.unlink(coverPath).catch(() => {});
  if (!enc.ok) { cleanup(); return { buf: null, err: `image render: ${enc.err}` }; }
  try { const buf = await fs.readFile(out); fs.unlink(out).catch(() => {}); return { buf, err: '' }; }
  catch (e: any) { return { buf: null, err: `read failed: ${e?.message || e}` }; }
}

/** Ensure the social card JPEG: serve from Storage cache, else render + cache. Image
 *  rendering is fast (single frame), so this runs synchronously within the request. */
async function ensureSocialImage(objectPath: string, coverUrl: string): Promise<{ buf: Buffer | null; err: string }> {
  const cached = await gcsDownload(objectPath);
  if (cached && cached.length > 500) return { buf: cached, err: '' };
  const { buf, err } = await generateSocialImageJpg(coverUrl);
  if (!buf) return { buf: null, err };
  gcsUpload(objectPath, buf, 'image/jpeg').catch(() => {}); // cache; don't block serving
  return { buf, err: '' };
}

/** Branded 1200×630 default social card (brand gradient) — used as the site-wide default
 *  og:image so generic/homepage shares never fall back to a dead placeholder (the old
 *  via.placeholder.com returned 503). Rendered by ffmpeg on the server; no static asset. */
async function generateDefaultCardJpg(): Promise<{ buf: Buffer | null; err: string }> {
  const out = path.join(os.tmpdir(), `ogdef_${Date.now()}_${Math.random().toString(36).slice(2)}.jpg`);
  // Tier 1: a diagonal brand gradient (violet → blue). `gradients` lavfi source (ffmpeg 5.1+).
  let enc = await runFfmpeg(['-y', '-f', 'lavfi', '-i',
    'gradients=s=1200x630:c0=0x6D28D9:c1=0x2563EB:x0=0:y0=0:x1=1200:y1=630',
    '-frames:v', '1', '-q:v', '3', out], 20000);
  if (!enc.ok) {
    // Fallback: a solid brand-indigo card (no dependency on the gradients source).
    enc = await runFfmpeg(['-y', '-f', 'lavfi', '-i', 'color=c=0x312E81:s=1200x630',
      '-frames:v', '1', '-q:v', '3', out], 20000);
  }
  if (!enc.ok) return { buf: null, err: `default card: ${enc.err}` };
  try { const buf = await fs.readFile(out); fs.unlink(out).catch(() => {}); return { buf, err: '' }; }
  catch (e: any) { return { buf: null, err: `read failed: ${e?.message || e}` }; }
}

async function ensureDefaultCard(objectPath: string): Promise<{ buf: Buffer | null; err: string }> {
  const cached = await gcsDownload(objectPath);
  if (cached && cached.length > 500) return { buf: cached, err: '' };
  const { buf, err } = await generateDefaultCardJpg();
  if (!buf) return { buf: null, err };
  gcsUpload(objectPath, buf, 'image/jpeg').catch(() => {});
  return { buf, err: '' };
}

/** Resolve the best cover/thumbnail URL for a shareable asset (by type/id, optional track). */
async function resolveShareCover(type: string, id: string, track?: string): Promise<string> {
  const collectionFor: Record<string, string> = {
    video: 'videos', album: 'albums', track: 'albums', book: 'albums', movie: 'albums', mix: 'albums',
    article: 'articles', game: 'games', videoPlaylist: 'video_playlists',
  };
  const collection = collectionFor[type];
  if (!collection) return '';
  const doc = await fetchFirebaseDoc(collection, id);
  const f = doc?.fields;
  if (!f) return '';
  if (collection === 'videos' && isFutureRelease({
    isScheduled: f?.isScheduled?.booleanValue === true, isPremiere: f?.isPremiere?.booleanValue === true,
    releaseDate: f?.releaseDate?.integerValue ?? f?.releaseDate?.doubleValue,
  })) return '';
  if ((type === 'album' || type === 'track') && track) {
    const arr = f?.tracks?.arrayValue?.values || [];
    const tf = arr.find((t: any) => t.mapValue?.fields?.id?.stringValue === track)?.mapValue?.fields;
    const tc = tf?.coverImage?.stringValue || tf?.coverImageUrl?.stringValue || tf?.artworkUrl?.stringValue;
    if (tc) return tc;
  }
  const IMG = ['thumbnailUrl', 'coverImageUrl', 'coverImage', 'coverUrl', 'artworkUrl', 'imageUrl', 'videoThumbnail', 'posterUrl', 'thumbnail'];
  for (const k of IMG) { const v = f?.[k]?.stringValue; if (v) return v; }
  // Mux-hosted videos may store only a playback id (no static thumbnail) — derive the poster
  // frame exactly like the app does, so shares still get a real thumbnail (YouTube-style).
  const pid = f?.muxPlaybackId?.stringValue;
  if (pid) return `https://image.mux.com/${pid}/thumbnail.jpg?width=1200&height=630&fit_mode=smartcrop&time=5`;
  return '';
}

const socialVideoInFlight = new Set<string>();
/** Ensure the social MP4 (cover+audio): serve from Storage cache, else generate + cache async. */
async function ensureSocialVideo(objectPath: string, coverUrl: string, audioUrl: string): Promise<{ buf: Buffer | null; err: string }> {
  const cached = await gcsDownload(objectPath);
  if (cached && cached.length > 1000) return { buf: cached, err: '' };
  if (socialVideoInFlight.has(objectPath)) return { buf: null, err: 'generating (in-flight)' };
  socialVideoInFlight.add(objectPath);
  try {
    const { buf, err } = await generateSocialVideoMp4(coverUrl, audioUrl);
    if (!buf) return { buf: null, err };
    gcsUpload(objectPath, buf, 'video/mp4').catch(() => {}); // cache for next time; don't block serving
    return { buf, err: '' };
  } finally { socialVideoInFlight.delete(objectPath); }
}

// ── Chora — music transcode to a streaming ladder (Step 1) ───────────────────────────────
// One ffmpeg job per track: EBU R128 loudness-normalize to −14 LUFS, then emit a High HLS rendition
// (AAC-LC 256, fMP4 6s segments — the default gapless stream), a Data-saver progressive file (HE-AAC
// 96 if libfdk is present, else AAC 128), and a FLAC lossless. Outputs land in GCS under
// chora-hls/{trackId}/ and are served (with Range) by GET /api/chora/media. The original master is
// left untouched. The result is written to a flat choraStreams/{trackId} doc the client joins on play,
// so we never rewrite the album's tracks array.
let _choraLibfdk: boolean | null = null;
async function choraHasLibfdk(): Promise<boolean> {
  if (_choraLibfdk !== null) return _choraLibfdk;
  _choraLibfdk = await new Promise<boolean>((resolve) => {
    try {
      const p = spawn('ffmpeg', ['-hide_banner', '-encoders']);
      let out = '';
      p.stdout.on('data', (d) => (out += d));
      p.stderr.on('data', (d) => (out += d));
      p.on('close', () => resolve(/libfdk_aac/.test(out)));
      p.on('error', () => resolve(false));
    } catch { resolve(false); }
  });
  return _choraLibfdk;
}

/**
 * Some uncompressed masters (WAV/BWF and the RF64/W64 variants) carry a `data`-chunk
 * size that LIES about the audio length: a zero/placeholder size, a value written before
 * recording finished, or a >4 GB file squeezed into a plain 32-bit WAV field. ffprobe,
 * ffmpeg AND the browser <audio> element all trust that header, so the song silently
 * "ends" after only the declared seconds even though every audio byte uploaded fine —
 * this is the classic "plays only the first N seconds" bug.
 *
 * We detect the lie by comparing the declared duration to what the file's real byte count
 * implies for its PCM parameters, and — for the WAV demuxer family — remux with
 * `-ignore_length 1` (read to EOF, rewrite an honest header) so the WHOLE song transcodes
 * and `durationSec` is correct. Safe no-op when the header is already honest, or when we
 * can't confidently prove it's wrong.
 */
async function choraRepairTruncatedMaster(inPath: string, trackId: string, workDir: string): Promise<{ path: string; trueSec: number; repaired: boolean }> {
  try {
    const probe = await runFfprobe(inPath);
    const fmt = probe.json?.format || {};
    const aStream = (probe.json?.streams || []).find((s: any) => s.codec_type === 'audio') || {};
    const declaredSec = parseFloat(fmt.duration || '0') || 0;
    const formatName = String(fmt.format_name || '').toLowerCase();
    const codec = String(aStream.codec_name || '').toLowerCase();
    const isPcm = codec.startsWith('pcm_');
    // The wav demuxer (which alone accepts -ignore_length) covers wav/bwf/rf64; w64 has a
    // 64-bit size field so it almost never truncates. Gate the remux to the wav demuxer.
    const isWavDemuxer = /(^|,)wav($|,)/.test(formatName) || formatName.includes('rf64');

    // Byte math: for PCM we know exactly how many bytes one second occupies.
    let size = 0;
    try { size = (await fs.stat(inPath)).size; } catch { /* */ }
    const sr = parseInt(aStream.sample_rate || '0', 10) || 0;
    const ch = parseInt(aStream.channels || '0', 10) || 0;
    const bits = parseInt(aStream.bits_per_raw_sample || aStream.bits_per_sample || '0', 10) || 0;
    const bytesPerSec = isPcm && sr && ch && bits ? sr * ch * (bits / 8) : 0;
    // Subtract a generous 64 KB header allowance so honest files never trip the check.
    const impliedSec = bytesPerSec > 0 ? Math.max(0, size - 65536) / bytesPerSec : 0;

    // Suspicious only when the bytes clearly hold much more audio than the header admits.
    const suspicious = bytesPerSec > 0 && impliedSec > declaredSec + 5 && impliedSec > declaredSec * 1.2;
    if (!suspicious) return { path: inPath, trueSec: declaredSec, repaired: false };

    console.warn(`[chora] track ${trackId}: master header claims ${declaredSec.toFixed(1)}s but ${size} PCM bytes imply ~${impliedSec.toFixed(1)}s — attempting header repair (format=${formatName}, codec=${codec})`);
    if (!isWavDemuxer) {
      console.warn(`[chora] track ${trackId}: truncated header on non-WAV demuxer (${formatName}); cannot auto-repair, transcoding as-is`);
      return { path: inPath, trueSec: declaredSec, repaired: false };
    }

    const repairedPath = path.join(workDir, 'repaired_master.wav');
    // -ignore_length must precede -i (it's a wav demuxer input option); -c copy keeps PCM bit-exact.
    const rr = await runFfmpeg(['-y', '-ignore_length', '1', '-i', inPath, '-vn', '-c', 'copy', repairedPath], 300000);
    if (!rr.ok) {
      console.warn(`[chora] track ${trackId}: -ignore_length remux failed, transcoding original: ${rr.err.slice(-200)}`);
      return { path: inPath, trueSec: declaredSec, repaired: false };
    }
    const rp = await runFfprobe(repairedPath);
    const repairedSec = parseFloat(rp.json?.format?.duration || '0') || 0;
    if (repairedSec > declaredSec + 2) {
      console.warn(`[chora] track ${trackId}: header repaired — recovered ${repairedSec.toFixed(1)}s (was ${declaredSec.toFixed(1)}s)`);
      return { path: repairedPath, trueSec: repairedSec, repaired: true };
    }
    return { path: inPath, trueSec: declaredSec, repaired: false };
  } catch (e: any) {
    console.warn(`[chora] track ${trackId}: header-repair check errored, transcoding as-is: ${e?.message || e}`);
    return { path: inPath, trueSec: 0, repaired: false };
  }
}

interface ChoraTranscodeResult { status: 'ready'; hls: string; low: string; flac: string; loudnessLufs: number; durationSec: number; }
async function choraTranscodeToGcs(inPath: string, trackId: string, publicBase: string, privateToken?: string): Promise<ChoraTranscodeResult> {
  const workDir = path.join(os.tmpdir(), `chora_${trackId}_${Date.now()}`);
  const hlsDir = path.join(workDir, 'aac256');
  await fs.mkdir(hlsDir, { recursive: true });

  // Repair a lying WAV/RF64 header BEFORE any encode so the full song (not just the
  // declared head) flows into every rendition and into durationSec.
  const rep = await choraRepairTruncatedMaster(inPath, trackId, workDir);
  const src = rep.path;

  // 1) Measure loudness (EBU R128 two-pass). print_format=json goes to stderr; parse it.
  let ln = 'loudnorm=I=-14:TP=-1:LRA=11';
  let loudnessLufs = -14;
  const meas = await runFfmpeg(['-hide_banner', '-i', src, '-af', 'loudnorm=I=-14:TP=-1:LRA=11:print_format=json', '-f', 'null', '-'], 180000);
  const jm = meas.err.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/);
  if (jm) { try {
    const j = JSON.parse(jm[0]);
    loudnessLufs = parseFloat(j.input_i) || -14;
    ln = `loudnorm=I=-14:TP=-1:LRA=11:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:linear=true`;
  } catch { /* fall back to single-pass loudnorm */ } }

  const heArgs = (await choraHasLibfdk())
    ? ['-c:a', 'libfdk_aac', '-profile:a', 'aac_he_v2', '-b:a', '96k']
    : ['-c:a', 'aac', '-b:a', '128k'];

  // 2) High — AAC-LC 256 HLS (fMP4, 6s) — the default gapless stream.
  const r1 = await runFfmpeg(['-y', '-i', src, '-vn', '-af', ln, '-c:a', 'aac', '-b:a', '256k', '-ar', '48000',
    '-f', 'hls', '-hls_time', '6', '-hls_segment_type', 'fmp4', '-hls_playlist_type', 'vod', '-hls_flags', 'independent_segments',
    '-hls_segment_filename', path.join(hlsDir, 'seg_%03d.m4s'), path.join(hlsDir, 'playlist.m3u8')], 300000);
  if (!r1.ok) throw new Error('hls encode: ' + r1.err.slice(-300));

  // 3) Data-saver — progressive HE-AAC/AAC.
  const lowPath = path.join(workDir, 'low.m4a');
  const r2 = await runFfmpeg(['-y', '-i', src, '-vn', '-af', ln, ...heArgs, '-ar', '48000', '-movflags', '+faststart', lowPath], 300000);
  if (!r2.ok) throw new Error('low encode: ' + r2.err.slice(-300));

  // 4) Lossless — FLAC.
  const flacPath = path.join(workDir, 'lossless.flac');
  const r3 = await runFfmpeg(['-y', '-i', src, '-vn', '-af', ln, '-c:a', 'flac', '-compression_level', '8', flacPath], 300000);
  if (!r3.ok) throw new Error('flac encode: ' + r3.err.slice(-300));

  // Trust the repaired source's real length; fall back to a fresh probe of it.
  let durationSec = rep.trueSec || 0;
  if (!durationSec) { try { const { json } = await runFfprobe(src); durationSec = parseFloat(json?.format?.duration || '0') || 0; } catch { /* */ } }

  // 5) Upload everything under chora-hls/{trackId}/.
  const ctFor = (f: string) => f.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl'
    : (f.endsWith('.m4s') || f.endsWith('.m4a') || f.endsWith('.mp4')) ? 'audio/mp4'
    : f.endsWith('.flac') ? 'audio/flac' : 'application/octet-stream';
  const uploadFile = async (local: string, rel: string) => {
    let buf = await fs.readFile(local);
    if (privateToken && rel.endsWith('.m3u8')) buf = Buffer.from(protectPlaylist(buf.toString('utf8'), privateToken));
    if (!(await gcsUpload(`${privateToken ? 'chora-private' : 'chora-hls'}/${trackId}/${rel}`, buf, ctFor(rel)))) throw new Error('gcs upload failed: ' + rel);
  };
  for (const f of await fs.readdir(hlsDir)) await uploadFile(path.join(hlsDir, f), `aac256/${f}`);
  await uploadFile(lowPath, 'low.m4a');
  await uploadFile(flacPath, 'lossless.flac');
  fs.rm(workDir, { recursive: true, force: true }).catch(() => {});

  const base = `${publicBase}/api/chora/${privateToken ? 'private-media' : 'media'}/${trackId}`;
  const access = privateToken ? `?access=${encodeURIComponent(privateToken)}` : '';
  return { status: 'ready', hls: `${base}/aac256/playlist.m3u8${access}`, low: `${base}/low.m4a${access}`, flac: `${base}/lossless.flac${access}`, loudnessLufs, durationSec };
}

/** Resolve an album's cover + a playable (non-paywalled) track for the social video. */
function pickSocialTrack(fields: any, track?: string): { cover: string; audio: string; trackId: string } | null {
  const cover = fields?.coverImage?.stringValue || fields?.coverImageUrl?.stringValue || '';
  const arr = fields?.tracks?.arrayValue?.values || [];
  const playable = (t: any) => !t?.mapValue?.fields?.isPaywalled?.booleanValue && t?.mapValue?.fields?.url?.stringValue;
  let tObj = track ? arr.find((t: any) => t.mapValue?.fields?.id?.stringValue === track) : null;
  if (!tObj || !playable(tObj)) tObj = arr.find(playable) || null;
  const audio = tObj?.mapValue?.fields?.url?.stringValue || '';
  const trackId = tObj?.mapValue?.fields?.id?.stringValue || 'a';
  if (!cover || !audio) return null;
  return { cover, audio, trackId };
}

// Simple REST fetch for Firebase DB without needing admin SDK initialized
const fetchFirebaseDoc = async (collection: string, id: string) => {
  const projectId = 'gen-lang-client-0665118474';
  const dbId = dbIdFor(collection);
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents/${collection}/${id}`;
  try {
    const res = await fetch(url, { headers: await firestoreAuthHeaders() });
    if (!res.ok) return null;
    return await res.json();
  } catch(e) { return null; }
};

/** The public fields an org's home-screen manifest needs, read from organizations/{id}. Null if missing. */
async function orgForAppIcon(orgId: string): Promise<OrgManifestInput | null> {
  const doc = await fetchFirebaseDoc('organizations', orgId);
  const f = doc?.fields;
  if (!f) return null;
  const icon = f.appIcon?.mapValue?.fields || {};
  const str = (v: any) => (typeof v?.stringValue === 'string' ? v.stringValue : undefined);
  return {
    id: orgId, name: str(f.name), tagline: str(f.tagline), logoUrl: str(f.logoUrl),
    appIcon: {
      icon192: str(icon.icon192), icon512: str(icon.icon512), maskable512: str(icon.maskable512), apple180: str(icon.apple180),
      shortName: str(icon.shortName), themeColor: str(icon.themeColor),
    },
  };
}

// Decode a Firestore REST document's typed `fields` into plain JSON. Scalars + arrays
// of scalars (e.g. fcmTokens) are decoded; nested maps are left undefined (not needed here).
const decodeFirestoreScalar = (v: any = {}): any =>
  v.stringValue ?? (v.integerValue !== undefined ? Number(v.integerValue) : (v.doubleValue ?? (v.booleanValue !== undefined ? v.booleanValue : undefined)));
/**
 * Decode any Firestore REST value, INCLUDING nested maps and arrays of maps.
 *
 * decodeFirestoreScalar above handles only string/number/bool and returns undefined for a
 * mapValue — and the array branch below used to drop those undefineds. So any document field
 * holding an array of OBJECTS decoded to an empty array. `albums.tracks` is exactly that, which
 * meant every album read through fsQueryDocs came back with `tracks: []` and anything counting
 * tracks server-side silently saw zero of them.
 */
const decodeFirestoreValue = (v: any = {}): any => {
  if (v.stringValue !== undefined) return v.stringValue;
  if (v.integerValue !== undefined) return Number(v.integerValue);
  if (v.doubleValue !== undefined) return v.doubleValue;
  if (v.booleanValue !== undefined) return v.booleanValue;
  if (v.timestampValue !== undefined) return v.timestampValue;
  if (v.nullValue !== undefined) return null;
  if (v.arrayValue !== undefined) return (v.arrayValue.values || []).map(decodeFirestoreValue);
  if (v.mapValue !== undefined) return decodeFirestoreFields(v.mapValue.fields || {});
  return undefined;
};
const decodeFirestoreFields = (f: any = {}): any => {
  const out: any = {};
  for (const k in f) out[k] = decodeFirestoreValue(f[k] || {});
  return out;
};

// Structured runQuery over a collection (service-account auth). Used by the public
// media-federation API (media-library API Phase 1).
const queryFirebase = async (collectionId: string, filters: Array<{ field: string; value: any }>, limitN = 100) => {
  const projectId = 'gen-lang-client-0665118474';
  const dbId = dbIdFor(collectionId);
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents:runQuery`;
  const toVal = (v: any) => typeof v === 'number' ? { integerValue: String(v) } : typeof v === 'boolean' ? { booleanValue: v } : { stringValue: String(v) };
  const fieldFilters = filters.map(f => ({ fieldFilter: { field: { fieldPath: f.field }, op: 'EQUAL', value: toVal(f.value) } }));
  const where = fieldFilters.length === 1 ? fieldFilters[0] : { compositeFilter: { op: 'AND', filters: fieldFilters } };
  const body = { structuredQuery: { from: [{ collectionId }], ...(filters.length ? { where } : {}), limit: limitN } };
  try {
    const res = await fetch(url, { method: 'POST', headers: { ...(await firestoreAuthHeaders()), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) return [];
    const data = await res.json();
    return (Array.isArray(data) ? data : []).filter((r: any) => r.document).map((r: any) => decodeFirestoreFields(r.document.fields));
  } catch { return []; }
};

// Like queryFirebase, but (a) returns each doc's id alongside its decoded fields —
// required to DELETE the doc — and (b) supports inequality operators for the
// retention sweep. Numeric filter values are serialized as doubleValue to match how
// the Firestore JS SDK writes client-set timestamps (retentionDeleteAt / expiresAt);
// integer/double compare numerically in Firestore, but this avoids any type mismatch.
/** Active Plajah+ (same statuses the rest of billing treats as paid). */
async function hasPlajahPlusSub(uid: string): Promise<boolean> {
  const subs = await queryFirebase('plajahPlusSubscriptions', [{ field: 'subscriberId', value: uid }], 10);
  return subs.some((s: any) => ['active', 'trialing', 'past_due'].includes(String(s.status)));
}
const fsQueryDocs = async (
  collectionId: string,
  filters: Array<{ field: string; op: string; value: any }>,
  limitN = 200,
  strict = false,   // throw on a failed read, for callers where "failed" must not look like "none"
): Promise<Array<{ id: string; data: Record<string, any> }>> => {
  const projectId = 'gen-lang-client-0665118474';
  const dbId = dbIdFor(collectionId);
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents:runQuery`;
  const toVal = (v: any) => typeof v === 'number' ? { doubleValue: v } : typeof v === 'boolean' ? { booleanValue: v } : { stringValue: String(v) };
  const fieldFilters = filters.map(f => ({ fieldFilter: { field: { fieldPath: f.field }, op: f.op, value: toVal(f.value) } }));
  const where = fieldFilters.length === 1 ? fieldFilters[0] : { compositeFilter: { op: 'AND', filters: fieldFilters } };
  const body = { structuredQuery: { from: [{ collectionId }], where, limit: limitN } };
  try {
    const res = await fetch(url, { method: 'POST', headers: { ...(await firestoreAuthHeaders()), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) { if (strict) throw new Error(`query ${collectionId} failed: ${res.status}`); return []; }
    const data = await res.json();
    return (Array.isArray(data) ? data : [])
      .filter((r: any) => r.document)
      .map((r: any) => ({ id: String(r.document.name).split('/').pop()!, data: decodeFirestoreFields(r.document.fields) }));
  } catch (e) { if (strict) throw e; return []; }
};

// The public-facing host. Firebase Hosting proxies to Cloud Run with the internal
// run.app Host header, so prefer X-Forwarded-Host (the real plajah.com) and never leak
// the run.app domain into og:url / twitter:player (a domain mismatch breaks previews).
function publicHost(req: any): string {
  const xfh = String(req.headers?.['x-forwarded-host'] || '').split(',')[0].trim();
  let h = xfh || (req.get?.('host')) || 'plajah.com';
  if (/\.run\.app$/i.test(h)) h = (process.env.VITE_APP_URL || 'https://plajah.com').replace(/^https?:\/\//, '').replace(/\/$/, '');
  return h;
}

const injectMetaTags = async (html: string, query: any, host: string) => {
   let { type, id, track } = query;
   if (!type && (query?.channel || query?.ch || query?.plajahId)) {
     type = 'channel';
     id = query.owner ? `owner:${query.owner}` : query.plajahId ? `plajah:${query.plajahId}` : `channel:${query.channel || query.ch}`;
   }
   if (!type || !id) return html;

   // Curated Taleo collections (e.g., /share?type=taleo&id=halloween)
   // A main landing page (Lorea, Reello, Chora, Cinema, Elevate…) — mirrors src/lib/serviceShare.ts.
   if (type === 'app') {
     const SERVICES: Record<string, [string, string]> = {
       home: ['Plajah', 'Music, video, film, books, live and community — one platform.'],
       chora: ['Chora', 'Stream and release music, albums and mixes on Plajah.'],
       reello: ['Reello', 'Watch creator videos, shorts and live on Plajah Reello.'],
       cinema: ['Cinema', 'Films and series — classics, indies and originals on Plajah Cinema.'],
       lorea: ['Lorea', 'Read free classics and creator books in the Lorea reader.'],
       elevate: ['Plajah Elevate', 'The home for churches, nonprofits, charities and cultural institutions.'],
       sports: ['Plajah Sports', 'Scores, standings, teams and live sports on Plajah.'],
       social: ['Plajah Social', 'Posts, stories and conversations from the Plajah community.'],
       games: ['Plajah Games', 'Play games on Plajah.'],
       live: ['Plajah Live', 'Watch who is live on Plajah right now.'],
       apps: ['Plajah Apps', 'Every Plajah app and studio in one place.'],
       'chora-studio': ['Chora Studio', 'Music production, powered by Melos.'],
       fabula: ['Fabula', 'The AI film editor on Plajah.'],
       pixels: ['Plajah Pixels', 'Live visuals and VJ performance.'],
       academia: ['Plajah Academia', 'Classes, assignments and learning on Plajah.'],
       business: ['Plajah Business', 'Run your business on Plajah.'],
     };
     const svc = SERVICES[String(id).toLowerCase()];
     if (!svc) return html;
     const safeT = htmlEscape(svc[0] === 'Plajah' ? 'Plajah' : `${svc[0]} on Plajah`), safeD = htmlEscape(svc[1]);
     const safeI = htmlEscape(`https://${host}/social-image?default=1`), safeH = htmlEscape(host), safeId = htmlEscape(String(id).toLowerCase());
     const tags = html.replace(/[ 	]*<meta\s+(?:property|name)="(?:og:[^"]*|twitter:[^"]*)"[^>]*\/?>\s*/gi, '');
     return tags.replace('</head>', `
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:site" content="@plajah" />
    <meta name="twitter:title" content="${safeT}" />
    <meta name="twitter:description" content="${safeD}" />
    <meta name="twitter:image" content="${safeI}" />
    <meta property="og:site_name" content="Plajah" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="${safeT}" />
    <meta property="og:description" content="${safeD}" />
    <meta property="og:image" content="${safeI}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:url" content="https://${safeH}/?view=${safeId}" />
</head>`);
   }

   if (type === 'taleo') {
     try {
       const rawId = String(id).toLowerCase();
       const shelf = String((query as any).shelf || '').trim();
       const film = String((query as any).film || '').trim();
       const isHalloween = rawId === 'halloween' || rawId.includes('halloween');
       const title = isHalloween
         ? (shelf === 'domestic-psychosis' ? 'The Housemaid (1960) & Carnival of Souls (1962) · Taleo Halloween Double Feature'
           : shelf === 'dawn-of-the-undead' ? 'Dawn of the Undead (1932 vs. 1968) · Taleo Halloween Double Feature'
           : shelf === 'architects-of-dread' ? 'Architects of Dread · Taleo Halloween Double Feature'
           : shelf === 'weimar-phantoms' ? 'Weimar Shadows & Paris Catacombs · Taleo Halloween Double Feature'
           : 'Pumpkin Patch & 31 Nights of Cinema Terror · Taleo Halloween on Plajah')
         : 'Taleo Cinema Showcase on Plajah';
       const desc = isHalloween
         ? 'Headlined by the Plajah Original Halloween feature "Pumpkin Patch" (dir. Brian James Gage) alongside 12 restored horror classics — Night of the Living Dead, House on Haunted Hill, Carnival of Souls, Nosferatu & more.'
         : 'Explore curated classic & independent cinema on Plajah Taleo.';
       const image = film
         ? `https://archive.org/services/img/${encodeURIComponent(film)}`
         : 'https://firebasestorage.googleapis.com/v0/b/gen-lang-client-0665118474.firebasestorage.app/o/albums%2Falbum_1787881859314_mlt23%2Fcover.webp?alt=media&token=efd247d5-2f2f-4cf3-aab6-def0bfbc07e3';
       const safeT = htmlEscape(title), safeD = htmlEscape(desc);
       const safeI = htmlEscape(image), safeH = htmlEscape(host), safeId = htmlEscape(String(id));
       const safeShelf = htmlEscape(shelf);
       const safeFilm = htmlEscape(film);
       const tags = html.replace(/[ \t]*<meta\s+(?:property|name)="(?:og:[^"]*|twitter:[^"]*)"[^>]*\/?>\s*/gi, '');
       return tags.replace('</head>', `
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:site" content="@plajah" />
    <meta name="twitter:title" content="${safeT}" />
    <meta name="twitter:description" content="${safeD}" />
    <meta name="twitter:image" content="${safeI}" />
    <meta property="og:site_name" content="Plajah" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="${safeT}" />
    <meta property="og:description" content="${safeD}" />
    <meta property="og:image" content="${safeI}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:url" content="https://${safeH}/?type=taleo&amp;id=${safeId}${safeShelf ? `&amp;shelf=${safeShelf}` : ''}${safeFilm ? `&amp;film=${safeFilm}` : ''}" />
</head>`);
     } catch { return html; }
   }

   // Archive films (Taleo) are external archive.org / Europeana / KOFA items — no Firestore doc. Pull the
   // public metadata + thumbnail directly and inject a large-image card.
   if (type === 'archive') {
     try {
       const rawId = String(id);
       const CURATED_OG_LOOKUP: Record<string, { title: string; desc: string; image: string }> = {
         'Night.Of.The.Living.Dead_1080p': {
           title: 'Night of the Living Dead (1968) · Taleo Halloween',
           desc: 'Watch George A. Romero’s landmark 1968 survival-horror masterpiece free on Plajah Taleo.',
           image: 'https://archive.org/services/img/Night.Of.The.Living.Dead_1080p',
         },
         'house_on_haunted_hill_ipod': {
           title: 'House on Haunted Hill (1959) · Taleo Halloween',
           desc: 'Vincent Price hosts a $10,000 haunted-mansion party in William Castle’s 1959 horror classic on Plajah Taleo.',
           image: 'https://archive.org/services/img/house_on_haunted_hill_ipod',
         },
         'CarnivalofSouls': {
           title: 'Carnival of Souls (1962) · Taleo Halloween',
           desc: 'Stream Herk Harvey’s haunting 1962 atmospheric horror classic on Plajah Taleo.',
           image: 'https://archive.org/services/img/CarnivalofSouls',
         },
         'ThePhantomoftheOpera': {
           title: 'The Phantom of the Opera (1925) · Taleo Halloween',
           desc: 'Experience Lon Chaney in the 1925 silent Gothic masterpiece on Plajah Taleo.',
           image: 'https://archive.org/services/img/ThePhantomoftheOpera',
         },
         'Haxan_tinted_and_subtitled': {
           title: 'Häxan: Witchcraft Through the Ages (1922) · Taleo Halloween',
           desc: 'Stream Benjamin Christensen’s tinted and subtitled 1922 occult masterpiece on Plajah Taleo.',
           image: 'https://archive.org/services/img/Haxan_tinted_and_subtitled',
         },
         'Horror_Express': {
           title: 'Horror Express (1972) · Taleo Halloween',
           desc: 'Christopher Lee, Peter Cushing & Telly Savalas star in this Trans-Siberian sci-fi horror classic on Plajah Taleo.',
           image: 'https://archive.org/services/img/Horror_Express',
         },
         'white_zombie': {
           title: 'White Zombie (1932) · Taleo Halloween',
           desc: 'Bela Lugosi stars in cinema’s first feature-length zombie horror film (1932) on Plajah Taleo.',
           image: 'https://archive.org/services/img/white_zombie',
         },
         'TheTerror1963': {
           title: 'The Terror (1963) · Taleo Halloween',
           desc: 'Boris Karloff & Jack Nicholson star in Roger Corman’s Gothic thriller on Plajah Taleo.',
           image: 'https://archive.org/services/img/TheTerror1963',
         },
         'TheGhoul': {
           title: 'The Ghoul (1933) · Taleo Halloween',
           desc: 'Boris Karloff rises from the tomb in this 1933 British Gothic horror classic on Plajah Taleo.',
           image: 'https://archive.org/services/img/TheGhoul',
         },
         'FrankensteinfullMovie': {
           title: 'Frankenstein (1910 Edison Film) · Taleo Halloween',
           desc: 'Watch Edison Studios’ pioneering 1910 silent adaptation of Mary Shelley’s Frankenstein on Plajah Taleo.',
           image: 'https://archive.org/services/img/FrankensteinfullMovie',
         },
         'europeana-nosferatu-1922': {
           title: 'Nosferatu: Eine Symphonie des Grauens (1922) · Plajah Taleo',
           desc: 'F.W. Murnau’s seminal 1922 silent vampire masterpiece, restored on Plajah Taleo.',
           image: 'https://img.youtube.com/vi/OJ3BfIdTzPc/hqdefault.jpg',
         },
         'europeana-caligari-1920': {
           title: 'The Cabinet of Dr. Caligari (1920) · Plajah Taleo',
           desc: 'Robert Wiene’s landmark German Expressionist horror film on Plajah Taleo.',
           image: 'https://img.youtube.com/vi/iO7k0tn7PQA/hqdefault.jpg',
         },
         'kofa-the-housemaid-1960': {
           title: 'The Housemaid (하녀, 1960) · Plajah Taleo',
           desc: 'Kim Ki-young’s legendary 1960 Korean domestic psychological thriller on Plajah Taleo.',
           image: 'https://img.youtube.com/vi/aSKb2XC61_o/hqdefault.jpg',
         },
       };

       let title = 'Film';
       let desc = '';
       let image = `https://archive.org/services/img/${encodeURIComponent(rawId)}`;
       if (CURATED_OG_LOOKUP[rawId]) {
         title = CURATED_OG_LOOKUP[rawId].title;
         desc = CURATED_OG_LOOKUP[rawId].desc;
         image = CURATED_OG_LOOKUP[rawId].image;
       } else {
         const r = await fetch(`https://archive.org/metadata/${encodeURIComponent(rawId)}`, { signal: AbortSignal.timeout(5000) });
         const d: any = await r.json();
         const m = d?.metadata || {};
         const asStr = (v: any) => (Array.isArray(v) ? v[0] : v);
         title = asStr(m.title) || 'Film';
         desc = `Experience "${title}" now on Plajah Taleo`;
       }
       const safeT = htmlEscape(title), safeD = htmlEscape(desc || `Experience "${title}" now on Plajah`);
       const safeI = htmlEscape(image), safeH = htmlEscape(host), safeId = htmlEscape(rawId);
       let tags = html.replace(/[ \t]*<meta\s+(?:property|name)="(?:og:[^"]*|twitter:[^"]*)"[^>]*\/?>\s*/gi, '');
       return tags.replace('</head>', `
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:site" content="@plajah" />
    <meta name="twitter:title" content="${safeT}" />
    <meta name="twitter:description" content="${safeD}" />
    <meta name="twitter:image" content="${safeI}" />
    <meta property="og:site_name" content="Plajah" />
    <meta property="og:type" content="video.other" />
    <meta property="og:title" content="${safeT}" />
    <meta property="og:description" content="${safeD}" />
    <meta property="og:image" content="${safeI}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:url" content="https://${safeH}/?type=archive&amp;id=${safeId}" />
</head>`);
     } catch { return html; }
   }

   // Live channels have no content doc. A first-party channel (`plajah:<id>`) resolves from a
   // small static table; an account's channel (`owner:<uid>`) resolves the owner's profile. Either
   // way the card is a branded large-image preview so the link never falls back to generic Plajah.
   if (type === 'channel') {
     try {
       const rawId = String(id);
       const num = String((query as any).n || (query as any).channel || (query as any).ch || '').trim();
       let name = 'A live channel';
       let desc = 'Live now on Plajah.';
       let image = `https://${host}/og-default.png`;
       if (rawId.startsWith('owner:')) {
         const ownerId = rawId.slice('owner:'.length);
         const dd = await fetchFirebaseDoc('users', ownerId);
         const ff: any = dd?.fields || {};
         const p = (keys: string[]): string => { for (const k of keys) { const v = ff?.[k]?.stringValue; if (v) return v; } return ''; };
         name = p(['artistName', 'displayName', 'name', 'username', 'handle']) || 'A live channel';
         // The specific channel being shared beats the account name: an owner with several channels
         // (N.1, N.2) names each one, and the link must say which one it opens.
         const sharedSource = String((query as any).source || '');
         if (sharedSource) {
           const fc = await fetchFirebaseDoc('fast_channels', ownerId).catch(() => null);
           const ffc: any = fc?.fields || {};
           const subName = ffc?.subNames?.mapValue?.fields?.[sharedSource]?.stringValue;
           const fastName = sharedSource === `fast_${ownerId}` ? ffc?.name?.stringValue : '';
           name = subName || fastName || name;
         }
         desc = `${name} is live on Plajah${num ? ` — channel ${num}` : ''}. Tune in now.`;
       } else {
         const key = rawId.replace(/^plajah:/, '');
         if (key === 'endless-hour') {
           name = 'The Endless Hour';
           desc = 'Made as you watch. Some of it only for you — a generative meditation channel, live on Plajah.';
         }
       }
       const displayName = num ? `${name} · Plajah ${num}` : name;
       const safeT = htmlEscape(displayName), safeD = htmlEscape(desc);
       const safeI = htmlEscape(image), safeH = htmlEscape(host), safeId = htmlEscape(String(id));
       const safeN = htmlEscape(num);
       const safeSource = htmlEscape(encodeURIComponent(String((query as any).source || '')));
       const tags = html.replace(/[ \t]*<meta\s+(?:property|name)="(?:og:[^"]*|twitter:[^"]*)"[^>]*\/?>\s*/gi, '');
       return tags.replace('</head>', `
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:site" content="@plajah" />
    <meta name="twitter:title" content="${safeT}" />
    <meta name="twitter:description" content="${safeD}" />
    <meta name="twitter:image" content="${safeI}" />
    <meta property="og:site_name" content="Plajah" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="${safeT}" />
    <meta property="og:description" content="${safeD}" />
    <meta property="og:image" content="${safeI}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:url" content="https://${safeH}/?type=channel&amp;id=${safeId}${safeN ? `&amp;n=${safeN}` : ''}${safeSource ? `&amp;source=${safeSource}` : ''}" />
</head>`);
     } catch { return html; }
   }

   // Every shareable asset type → its Firestore collection. Books/songs live in `albums`.
   const collectionFor: Record<string, string> = {
     video: 'videos', reello: 'videos', album: 'albums', track: 'albums', book: 'albums',
     movie: 'albums',
     article: 'articles', game: 'games', feed: 'global_posts', post: 'global_posts',
     videoPlaylist: 'video_playlists',
   };
   const collection = collectionFor[String(type)] || '';
   if (!collection) return html;

   let dbData = await fetchFirebaseDoc(collection, id);
   if ((!dbData || !dbData.fields) && String(type) === 'movie') {
     dbData = await fetchFirebaseDoc('videos', id);
   }
   if (!dbData || !dbData.fields) return html;
   const f = dbData.fields;
   // An embargoed article must not leak its title/image through a share card before its release time.
   if (String(type) === 'article' && Number(f?.embargoUntil?.integerValue ?? f?.embargoUntil?.doubleValue ?? 0) > Date.now()) return html;
   // Same for a scheduled ("Release later") video: no title/thumbnail in a share card until releaseDate (services/releases/visibility.ts).
   if (collection === 'videos' && isFutureRelease({
     isScheduled: f?.isScheduled?.booleanValue === true, isPremiere: f?.isPremiere?.booleanValue === true,
     releaseDate: f?.releaseDate?.integerValue ?? f?.releaseDate?.doubleValue,
   })) return html;
   // First non-empty string field from a list of candidates (schemas vary by type).
   const pick = (keys: string[]): string => { for (const k of keys) { const v = f?.[k]?.stringValue; if (v) return v; } return ''; };
   const IMG = ['thumbnailUrl', 'coverImageUrl', 'coverImage', 'coverUrl', 'artworkUrl', 'imageUrl', 'videoThumbnail', 'posterUrl', 'thumbnail'];

   let title = '';
   let image = '';
   let desc = '';
   let playerUrl = `https://${host}/embed?type=${type}&id=${id}${track ? `&track=${track}` : ''}`;

   if (type === 'feed' || type === 'post') {
     // A shared post → "<User> is sharing this post from Plajah".
     const author = pick(['authorName', 'userName', 'displayName', 'artist']) || 'Someone';
     title = `${author} is sharing this post from Plajah`;
     desc = pick(['content', 'text', 'caption']) || title;
     image = pick(['imageUrl', 'videoThumbnail', 'thumbnailUrl', 'coverImageUrl']);
     if (!f?.videoUrl?.stringValue) playerUrl = ''; // no player card unless the post has a video
   } else {
     // Content assets (song/track, album, book, video, article, game) →
     // title = the asset's own name; description = Experience "Name" now on Plajah.
     // Artist precedence: a REAL track artist > the album's artist > the owner's name.
     // A placeholder ("Unknown Artist") at the track level must NOT clobber a real album
     // artist (that bug made shares read "by <uploader account>" instead of the artist).
     const isPlaceholderArtist = (s: string) => !s || /^(unknown artist|unknown|various artists?|n\/?a|na|null|undefined)$/i.test((s || '').trim());
     let artist = pick(['artist', 'artistName', 'creatorName', 'ownerName', 'authorName', 'displayName']);
     if ((type === 'album' || type === 'track') && track) {
       const tracksArray = f?.tracks?.arrayValue?.values || [];
       const trackObj = tracksArray.find((t: any) => t.mapValue?.fields?.id?.stringValue === track);
       const tf = trackObj?.mapValue?.fields;
       title = tf?.title?.stringValue || pick(['title', 'name']) || 'Track';
       const ta = tf?.artist?.stringValue;
       if (ta && !isPlaceholderArtist(ta)) artist = ta; // only a real track artist wins
     } else {
       const fallback = type === 'mix' ? 'Mix' : type === 'book' ? 'Book' : type === 'game' ? 'Game' : type === 'article' ? 'Article' : type === 'video' ? 'Video' : type === 'videoPlaylist' ? 'Playlist' : type === 'movie' ? 'Film' : 'Album';
       title = pick(['title', 'name']) || fallback;
     }
     // Still missing or a placeholder → fall back to the album owner's display name.
     if (isPlaceholderArtist(artist)) {
       const ownerId = f?.ownerId?.stringValue || f?.ownerUid?.stringValue || f?.uid?.stringValue || f?.creatorUid?.stringValue || f?.artistId?.stringValue;
       if (ownerId) {
         try {
           const owner = await fetchFirebaseDoc('users', ownerId);
           const of = owner?.fields;
           const ownerName = of?.artistName?.stringValue || of?.artistDisplayName?.stringValue || of?.displayName?.stringValue || of?.name?.stringValue || of?.username?.stringValue || of?.handle?.stringValue || '';
           if (ownerName && !isPlaceholderArtist(ownerName)) artist = ownerName;
         } catch { /* keep whatever we had */ }
       }
     }
     if (isPlaceholderArtist(artist)) artist = ''; // still nothing usable → clean "Check out X on Plajah.com"
     image = pick(IMG);
     // Mux-hosted videos/films may carry only a playback id — derive the poster frame so the X /
     // Facebook card shows the real video thumbnail (YouTube-style) instead of falling back to a
     // generic Plajah image. This must run BEFORE the /social-image routing below so `image` is set.
     if (!image && (type === 'video' || type === 'movie') && f?.muxPlaybackId?.stringValue) {
       image = `https://image.mux.com/${f.muxPlaybackId.stringValue}/thumbnail.jpg?width=1200&height=630&fit_mode=smartcrop&time=5`;
     }
     if (type === 'videoPlaylist') {
       const count = f?.videoIds?.arrayValue?.values?.length || 0;
       desc = `Playlist · ${count} video${count === 1 ? '' : 's'} on Plajah`;
     } else if (artist) {
       // The requested share body: creator-forward, drives back to the app.
       desc = `Check out ${title} by ${artist} on Plajah`;
     } else {
       // No resolvable artist — keep the same on-brand copy, just without the "by".
       desc = `Check out ${title} on Plajah`;
     }
     // Articles (journalist toolset): the card carries the lede, and an unpublished / embargoed article
     // reveals nothing (no headline, no cover) to crawlers or anyone holding the link.
     if (type === 'article') {
       if (f?.isPublic?.booleanValue === false) { title = 'Article on Plajah'; desc = 'This article has not been published yet.'; image = ''; }
       else {
         const lede = pick(['subtitle']) || String(f?.bodyText?.stringValue || '').replace(/\s+/g, ' ').trim().slice(0, 200);
         if (lede) desc = lede;
       }
     }
     // Only audio/video get an inline player card; the rest use a large-image card.
     if (!(type === 'video' || type === 'reello' || type === 'album' || type === 'track' || type === 'mix')) playerUrl = '';
   }

   // Route the cover through /social-image so the crawler always gets a Meta-safe
   // (<8 MB, correctly-dimensioned 1200×630) JPEG. Raw covers are 20–30 MB PNGs that
   // Facebook silently drops — the #1 reason album art wasn't previewing.
   const resizable = new Set(['album', 'track', 'video', 'reello', 'movie', 'book', 'game', 'article', 'videoPlaylist', 'mix']);
   const cardImage = (image && resizable.has(String(type)))
     ? `https://${host}/social-image?type=${encodeURIComponent(String(type))}&id=${encodeURIComponent(String(id))}${track ? `&track=${encodeURIComponent(String(track))}` : ''}`
     : image;
   const safeTitle = htmlEscape(title);
   const safeDesc  = htmlEscape(desc);
   const safeImage = htmlEscape(cardImage);
   const safeHost  = htmlEscape(host);
   const safeType  = htmlEscape(String(type));
   const safeId    = htmlEscape(String(id));

   let metaTags = `
    <meta name="twitter:site" content="@plajah" />
    <meta name="twitter:title" content="${safeTitle}" />
    <meta name="twitter:description" content="${safeDesc}" />
    <meta name="twitter:image" content="${safeImage}" />
    <meta property="og:site_name" content="Plajah" />
    <meta property="og:title" content="${safeTitle}" />
    <meta property="og:description" content="${safeDesc}" />
    <meta property="og:image" content="${safeImage}" />
    <meta property="og:url" content="https://${safeHost}/?type=${safeType}&amp;id=${safeId}" />
   `;

   // twitter:card = summary_large_image is the RELIABLE X card: a big thumbnail that always
   // renders. X removed the player-card allowlist and its inline player is flaky ("this media
   // could not be played / can't be reached"), so we do NOT emit twitter:player. Facebook &
   // LinkedIn still get an inline player from the og:video set below (now that /embed is
   // reachable + framable + resolves Mux). Always a large-image card on X.
   metaTags += `\n    <meta name="twitter:card" content="summary_large_image" />`;
   const isMusic = (type === 'album' || type === 'track' || type === 'mix');
   if (isMusic) {
     // Music → a real cover+audio MP4 (og:video:type=video/mp4) so it plays INLINE on
     // Facebook/Instagram, which don't autoplay HTML/audio players. Square 720×720.
     const mp4 = htmlEscape(`https://${host}/social-video?type=album&id=${encodeURIComponent(String(id))}${track ? `&track=${encodeURIComponent(String(track))}` : ''}`);
     metaTags += `
    <meta property="og:type" content="video.other" />
    <meta property="og:video" content="${mp4}" />
    <meta property="og:video:url" content="${mp4}" />
    <meta property="og:video:secure_url" content="${mp4}" />
    <meta property="og:video:type" content="video/mp4" />
    <meta property="og:video:width" content="720" />
    <meta property="og:video:height" content="720" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />`;
   } else if (playerUrl) {
     // Video (Mux/direct) — HTML player for platforms that still honor og:video text/html.
     const safePlayerUrl = htmlEscape(playerUrl);
     metaTags += `
    <meta property="og:type" content="video.other" />
    <meta property="og:video" content="${safePlayerUrl}" />
    <meta property="og:video:url" content="${safePlayerUrl}" />
    <meta property="og:video:secure_url" content="${safePlayerUrl}" />
    <meta property="og:video:type" content="text/html" />
    <meta property="og:video:width" content="1280" />
    <meta property="og:video:height" content="720" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />`;
   } else {
     const ogType = (type === 'article' || type === 'book') ? 'article' : 'website';
     metaTags += `
    <meta property="og:type" content="${ogType}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />`;
   }

   const oEmbedUrl = `https://${safeHost}/oembed?url=${encodeURIComponent(`https://${host}/?type=${type}&id=${id}`)}&format=json`;
   metaTags += `\n    <link rel="alternate" type="application/json+oembed" href="${htmlEscape(oEmbedUrl)}" title="${safeTitle || 'Plajah'}" />`;
   // Strip the static/default OG + Twitter tags from index.html first, or the crawler sees
   // TWO og:title/og:image (generic first) and most pick the first → generic homepage card.
   html = html.replace(/[ \t]*<meta\s+(?:property|name)="(?:og:[^"]*|twitter:[^"]*)"[^>]*\/?>\s*/gi, '');
   return html.replace('</head>', `${metaTags}\n</head>`);
};


// ── Stripe helpers (shared by all Stripe routes) ─────────────────────────────

function getStripe(): any {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || key.startsWith('sk_live_YOUR')) throw new Error('Stripe secret key not configured');
  if (STRIPE_TEST_MODE && !/^(sk|rk)_test_/.test(key)) throw new Error('Stripe test mode is on but STRIPE_SECRET_KEY is not a test key — refusing to use it.');
  // ESM server: use the static import (the old require('stripe') threw
  // "require is not defined"). Kept untyped so the many Stripe call sites,
  // written against an `any`, don't need re-typing.
  return new (Stripe as any)(key, { apiVersion: '2024-12-18.acacia' });
}

// Verify a Firebase ID token using Firebase Auth REST API
// Firebase project id for ID-token claim checks — from the service account, then
// env, then the known project (matches firebase-applet-config.json + Firestore).
let _fbProjectId: string | null = null;
function firebaseProjectId(): string {
  if (_fbProjectId) return _fbProjectId;
  try { const sa = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '{}'); if (sa.project_id) return (_fbProjectId = sa.project_id); } catch {}
  return (_fbProjectId = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || 'gen-lang-client-0665118474');
}

// Google's public x509 certs for Firebase ID-token (secure token) signatures.
let _stCerts: { certs: Record<string, string>; exp: number } | null = null;
async function secureTokenCerts(): Promise<Record<string, string>> {
  if (_stCerts && Date.now() < _stCerts.exp) return _stCerts.certs;
  const res = await fetch('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
  const certs = await res.json() as Record<string, string>;
  const m = /max-age=(\d+)/.exec(res.headers.get('cache-control') || '');
  _stCerts = { certs, exp: Date.now() + (m ? parseInt(m[1], 10) * 1000 : 3_600_000) };
  return certs;
}

// Verify a Firebase ID token by its RS256 signature + claims — no API key needed
// (so it survives a referrer-restricted Web API key, which rejects server-side
// accounts:lookup). Standard checks: alg/kid, exp, iat, aud, iss, sub, signature.
export interface VerifiedAuthToken {
  uid: string;
  isAnonymous: boolean;
  /** From the verified token itself (not the user-editable profile doc). */
  email?: string;
  emailVerified?: boolean;
}

// Verify a Firebase ID token by its RS256 signature + claims — no API key needed
// (so it survives a referrer-restricted Web API key, which rejects server-side
// accounts:lookup). Standard checks: alg/kid, exp, iat, aud, iss, sub, signature.
async function verifyIdTokenViaJwt(token: string): Promise<VerifiedAuthToken | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  let header: any, payload: any;
  try {
    header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch { return null; }
  if (header.alg !== 'RS256' || !header.kid) return null;
  const projectId = firebaseProjectId();
  const now = Math.floor(Date.now() / 1000);
  if (!(typeof payload.exp === 'number' && payload.exp > now)) return null;
  if (!(typeof payload.iat === 'number' && payload.iat <= now + 300)) return null;
  if (payload.aud !== projectId) return null;
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (!payload.sub || typeof payload.sub !== 'string') return null;
  try {
    const certs = await secureTokenCerts();
    const cert = certs[header.kid];
    if (!cert) return null;
    const ok = nodeCrypto.verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), cert, Buffer.from(parts[2], 'base64url'));
    if (!ok) return null;
    const isAnonymous = payload.firebase?.sign_in_provider === 'anonymous';
    return { uid: payload.sub, isAnonymous, email: typeof payload.email === 'string' ? payload.email : undefined, emailVerified: payload.email_verified === true };
  } catch (e: any) {
    console.error('[Auth] JWT signature verify error:', e.message);
    return null;
  }
}

async function verifyFirebaseToken(token: string): Promise<VerifiedAuthToken | null> {
  // Primary: Identity Toolkit lookup — works when FIREBASE_API_KEY is present and
  // NOT referrer-restricted.
  const apiKey = process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY;
  if (apiKey) {
    try {
      const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }),
      });
      if (res.ok) {
        const data = await res.json() as any;
        const user = data.users?.[0];
        const uid = user?.localId;
        if (uid) {
          const isAnonymous = !user.providerUserInfo || user.providerUserInfo.length === 0;
          return { uid, isAnonymous, email: typeof user.email === 'string' ? user.email : undefined, emailVerified: user.emailVerified === true };
        }
      }
    } catch (err: any) {
      console.error('[Auth] lookup error (falling back to JWT verify):', err.message);
    }
  }
  // Fallback: verify the token signature directly (no API key).
  return verifyIdTokenViaJwt(token);
}

async function authMiddleware(req: any, res: any, next: any) {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) return res.status(401).json({ error: 'Unauthorized' });
  const token = auth.slice(7);
  const result = await verifyFirebaseToken(token);
  if (!result) return res.status(401).json({ error: 'Invalid token' });
  req.uid = result.uid;
  req.isAnonymous = result.isAnonymous;
  req.email = result.email;
  req.emailVerified = result.emailVerified === true;
  next();
}

/**
 * Gate for endpoints that cost money, mutate shared content, or trigger heavy compute.
 * Prohibits anonymous/guest accounts to eliminate scripted token burning and bot spam.
 */
function requireRegisteredUser(req: any, res: any, next: any) {
  if (req.isAnonymous) {
    return res.status(403).json({
      error: 'A registered account is required for this feature. Please sign in with email or OAuth.',
      code: 'ANONYMOUS_NOT_ALLOWED'
    });
  }
  next();
}

/**
 * PLATFORM admin check (owner + staff only — never org/business admins). Uses ONLY facts a
 * client cannot write: the verified token email and the server-only `admins/{uid}` collection.
 * It must never read users/{uid}.role|isAdmin|email — that profile is owner-writable, so a user
 * could simply write role:"admin" onto themselves. See services/platformAdmin.ts.
 */
async function isPlatformAdminReq(req: any): Promise<boolean> {
  try {
    return isVerifiedAdmin({
      email: req.email, emailVerified: req.emailVerified === true,
      isAdminDoc: !!(await fetchFirebaseDoc('admins', req.uid)),
      extraAdminEmails: process.env.PLATFORM_ADMIN_EMAILS || process.env.ARIA_VOICE_ADMIN_EMAILS,
    });
  } catch { return false; }
}

/** Express gate: must follow authMiddleware. */
async function requireVerifiedAdmin(req: any, res: any, next: any) {
  if (!(await isPlatformAdminReq(req))) return res.status(403).json({ error: 'Platform admin access required' });
  next();
}

// ── App Check verification ──────────────────────────────────────────────────
let _appCheckCerts: { certs: Record<string, string>; exp: number } | null = null;
async function appCheckCerts(): Promise<Record<string, string>> {
  if (_appCheckCerts && Date.now() < _appCheckCerts.exp) return _appCheckCerts.certs;
  const res = await fetch('https://firebaseappcheck.googleapis.com/v1beta/jwks', { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`App Check JWKS HTTP ${res.status}`);
  const data = await res.json() as { keys?: Array<{ kid: string; x5c?: string[] }> };
  const certs: Record<string, string> = {};
  for (const k of data.keys ?? []) {
    if (k.kid && k.x5c?.[0]) {
      certs[k.kid] = `-----BEGIN CERTIFICATE-----\n${k.x5c[0]}\n-----END CERTIFICATE-----\n`;
    }
  }
  _appCheckCerts = { certs, exp: Date.now() + 3_600_000 };
  return certs;
}

// Verification lives in services/appCheckServer.ts, which ALSO checks iss/aud against the
// project NUMBER (env FIREBASE_PROJECT_NUMBER). The old inline version checked only
// signature+exp, so any Firebase project's App Check token passed. The /api-wide monitor/enforce
// middleware (createAppCheckMiddleware) is mounted right after globalApiLimiter.
async function verifyAppCheckToken(token: string): Promise<boolean> {
  return verifyAppCheckTokenStrict(token);
}

// LEGACY — never mounted. Superseded by createAppCheckMiddleware (APPCHECK_ENFORCE / APPCHECK_STRICT_ROUTES).
async function appCheckMiddleware(req: any, res: any, next: any) {
  const token = req.headers['x-firebase-appcheck'];
  if (process.env.ENFORCE_APP_CHECK === 'true') {
    if (!token || typeof token !== 'string') {
      return res.status(401).json({ error: 'App Check token required' });
    }
    const valid = await verifyAppCheckToken(token);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid App Check token' });
    }
  } else if (token && typeof token === 'string') {
    req.appCheckValid = await verifyAppCheckToken(token);
  }
  next();
}

function secretsEqual(provided: unknown, expected: unknown): boolean {
  if (typeof provided !== 'string' || typeof expected !== 'string' || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && nodeCrypto.timingSafeEqual(a, b);
}

// Firestore REST helper (reuses existing fetchFirebaseDoc pattern)
async function firestoreWrite(collection: string, id: string, data: object, requireSuccess = false) {
  const projectId = 'gen-lang-client-0665118474';
  const dbId = dbIdFor(collection);
  // updateMask makes this a MERGE (upsert): only the provided fields are written,
  // every other field on the doc is preserved. Without it, a PATCH replaces the
  // whole document — which was silently wiping user profiles (and deleting
  // stripeConnectAccountId on the connect-status sync, losing the connection).
  const mask = Object.keys(data).map(k => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents/${collection}/${id}?${mask}`;
  // Build Firestore field map
  const fields: any = {};
  for (const [k, v] of Object.entries(data)) {
    if (typeof v === 'string') fields[k] = { stringValue: v };
    else if (typeof v === 'number') fields[k] = { integerValue: String(v) };
    else if (typeof v === 'boolean') fields[k] = { booleanValue: v };
    else if (v === null || v === undefined) fields[k] = { nullValue: null };
    else if (Array.isArray(v)) fields[k] = { arrayValue: { values: v.map(i => ({ stringValue: String(i) })) } };
    else fields[k] = { stringValue: JSON.stringify(v) };
  }
  const res = await fetch(url, {
    method: 'PATCH',
    headers: await firestoreAuthHeaders(),
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) console.error(`[Firestore] write ${collection}/${id} failed: HTTP ${res.status}${process.env.GOOGLE_SERVICE_ACCOUNT_JSON ? '' : ' (GOOGLE_SERVICE_ACCOUNT_JSON not set — server writes are unauthenticated)'}`);
  if (!res.ok && requireSuccess) throw new Error(`Conversion state write failed (HTTP ${res.status})`);
}

/**
 * Atomically increment numeric fields on a doc, creating it if absent.
 *
 * firestoreWrite() is a PATCH and cannot increment — read-modify-write from a request handler
 * would drop counts under concurrency, which is exactly the situation a play counter lives in.
 * This uses the commit API's fieldTransforms, which Firestore applies atomically server-side.
 *
 * `set` fields are written alongside (last-write-wins) so a rollup can carry its own identity
 * (ownerId, contentType) without a second round trip.
 */
async function firestoreIncrement(
  path: string,
  increments: Record<string, number>,
  set: Record<string, string | number> = {},
): Promise<boolean> {
  const projectId = 'gen-lang-client-0665118474';
  const dbId = dbIdFor(path);
  const docName = `projects/${projectId}/databases/${dbId}/documents/${path}`;
  const fieldTransforms = Object.entries(increments).map(([field, by]) => ({
    fieldPath: field,
    increment: { integerValue: String(Math.round(by)) },
  }));
  const writes: any[] = [];
  if (Object.keys(set).length) {
    const fields: any = {};
    for (const [k, v] of Object.entries(set)) {
      fields[k] = typeof v === 'number' ? { integerValue: String(Math.round(v)) } : { stringValue: String(v) };
    }
    writes.push({
      update: { name: docName, fields },
      updateMask: { fieldPaths: Object.keys(set) },
      // Transform in the SAME write so the doc is created by this operation if missing —
      // a bare transform on a nonexistent doc fails.
      updateTransforms: fieldTransforms,
    });
  } else {
    writes.push({ transform: { document: docName, fieldTransforms } });
  }
  try {
    const res = await fetch(
      `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents:commit`,
      { method: 'POST', headers: await firestoreAuthHeaders(), body: JSON.stringify({ writes }) },
    );
    if (!res.ok) {
      console.error(`[Metrics] increment ${path} failed: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
      return false;
    }
    return true;
  } catch (e: any) {
    console.error(`[Metrics] increment ${path} threw:`, e?.message || e);
    return false;
  }
}

/**
 * Add string values to an array field ONLY if missing (Firestore appendMissingElements), atomically
 * and idempotently. Used by the course-enrollment webhook so a re-fired event can never double-enroll,
 * and a retry after a half-failed first attempt still completes the enrollment.
 */
async function firestoreArrayUnion(path: string, field: string, values: string[]): Promise<boolean> {
  const docName = `projects/gen-lang-client-0665118474/databases/${dbIdFor(path)}/documents/${path}`;
  try {
    const res = await fetch(
      `https://firestore.googleapis.com/v1/projects/gen-lang-client-0665118474/databases/${dbIdFor(path)}/documents:commit`,
      {
        method: 'POST',
        headers: await firestoreAuthHeaders(),
        body: JSON.stringify({ writes: [{
          transform: { document: docName, fieldTransforms: [{ fieldPath: field, appendMissingElements: { values: values.map(v => ({ stringValue: v })) } }] },
          currentDocument: { exists: true },
        }] }),
      },
    );
    if (!res.ok) console.error(`[Firestore] arrayUnion ${path}.${field} failed: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    return res.ok;
  } catch (e: any) {
    console.error(`[Firestore] arrayUnion ${path}.${field} threw:`, e?.message || e);
    return false;
  }
}

/** Grant a paid learner their seat (idempotent). Retries because the webhook that calls it cannot be retried. */
async function enrollPaidLearner(courseId: string, uid: string, now = Date.now()): Promise<boolean> {
  let ok = false;
  for (let i = 0; i < 3 && !ok; i++) {
    ok = (await fsAddClassMember(courseId, uid, 'payment')) !== 'error';
    if (!ok) await new Promise(r => setTimeout(r, 400 * (i + 1)));
  }
  if (ok) {
    await firestoreCreateOnce('progress_reports', `${uid}_${courseId}`, {
      id: `${uid}_${courseId}`, classId: courseId, studentId: uid, overallGrade: 0, completedLessons: [], lastAccessed: now,
    });
  } else {
    console.error(`[course] PAID learner not enrolled after retries: ${courseId}/${uid} (claim doc kept for reconcile)`);
  }
  return ok;
}

async function firestoreCreate(collection: string, data: object) {
  const projectId = 'gen-lang-client-0665118474';
  const dbId = dbIdFor(collection);
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents/${collection}`;
  const fields: any = {};
  for (const [k, v] of Object.entries(data)) {
    if (typeof v === 'string') fields[k] = { stringValue: v };
    else if (typeof v === 'number') fields[k] = { integerValue: String(v) };
    else if (typeof v === 'boolean') fields[k] = { booleanValue: v };
    else if (v === null || v === undefined) fields[k] = { nullValue: null };
    else if (Array.isArray(v)) fields[k] = { arrayValue: { values: v.map(i => ({ stringValue: String(i) })) } };
    else fields[k] = { stringValue: JSON.stringify(v) };
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: await firestoreAuthHeaders(),
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) console.error(`[Firestore] create in ${collection} failed: HTTP ${res.status}${process.env.GOOGLE_SERVICE_ACCOUNT_JSON ? '' : ' (GOOGLE_SERVICE_ACCOUNT_JSON not set — server writes are unauthenticated)'}`);
  const json = await res.json() as any;
  return json.name?.split('/').pop() ?? null;
}

/** Read a single doc's scalar fields (Firestore REST GET). Returns null if absent. */
async function firestoreRead(collection: string, id: string): Promise<Record<string, any> | null> {
  const projectId = 'gen-lang-client-0665118474';
  const dbId = dbIdFor(collection);
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents/${collection}/${id}`;
  try {
    const res = await fetch(url, { headers: await firestoreAuthHeaders() });
    if (!res.ok) return null;
    const json = await res.json() as any;
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(json.fields || {}) as [string, any][]) {
      if (v.stringValue !== undefined) out[k] = v.stringValue;
      else if (v.integerValue !== undefined) out[k] = Number(v.integerValue);
      else if (v.doubleValue !== undefined) out[k] = Number(v.doubleValue);
      else if (v.booleanValue !== undefined) out[k] = v.booleanValue;
      else if (v.nullValue !== undefined) out[k] = null;
      else if (v.arrayValue !== undefined) out[k] = (v.arrayValue.values || []).map((item: any) =>
        item.stringValue ?? (item.integerValue !== undefined ? Number(item.integerValue) : item.booleanValue));
      else if (v.mapValue !== undefined) {
        const map: Record<string, any> = {};
        for (const [mk, mv] of Object.entries(v.mapValue.fields || {}) as [string, any][]) {
          map[mk] = mv.stringValue ?? (mv.integerValue !== undefined ? Number(mv.integerValue) : mv.booleanValue);
        }
        out[k] = map;
      }
    }
    return out;
  } catch { return null; }
}

// ── Deep Firestore <-> JS converters ──────────────────────────────────────────
// firestoreRead/firestoreWrite above flatten nested maps and arrays (an array of
// objects becomes an array of strings). That's fine for scalar docs but corrupts
// structured fields like an album's `tracks: Track[]`. These converters round-trip
// arbitrarily nested values, so a single track's field can be edited in place and
// written back without mangling the rest of the document.
function fsValueToJs(v: any): any {
  if (v == null) return undefined;
  if (v.stringValue !== undefined) return v.stringValue;
  if (v.integerValue !== undefined) return Number(v.integerValue);
  if (v.doubleValue !== undefined) return Number(v.doubleValue);
  if (v.booleanValue !== undefined) return v.booleanValue;
  if (v.nullValue !== undefined) return null;
  if (v.timestampValue !== undefined) return v.timestampValue;
  if (v.arrayValue !== undefined) return (v.arrayValue.values || []).map(fsValueToJs);
  if (v.mapValue !== undefined) {
    const out: Record<string, any> = {};
    for (const [k, mv] of Object.entries(v.mapValue.fields || {})) out[k] = fsValueToJs(mv);
    return out;
  }
  return undefined;
}
function jsToFsValue(x: any): any {
  if (x === null || x === undefined) return { nullValue: null };
  if (typeof x === 'string') return { stringValue: x };
  if (typeof x === 'boolean') return { booleanValue: x };
  if (typeof x === 'number') return Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x };
  if (Array.isArray(x)) return { arrayValue: { values: x.map(jsToFsValue) } };
  if (typeof x === 'object') {
    const fields: Record<string, any> = {};
    for (const [k, v] of Object.entries(x)) fields[k] = jsToFsValue(v);
    return { mapValue: { fields } };
  }
  return { stringValue: String(x) };
}
/** GET a doc and deep-parse ALL fields (including nested maps/arrays). */
async function firestoreGetDeep(collection: string, id: string): Promise<Record<string, any> | null> {
  const url = `https://firestore.googleapis.com/v1/projects/gen-lang-client-0665118474/databases/${dbIdFor(collection)}/documents/${collection}/${id}`;
  try {
    const res = await fetch(url, { headers: await firestoreAuthHeaders() });
    if (!res.ok) return null;
    const json = await res.json() as any;
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(json.fields || {})) out[k] = fsValueToJs(v);
    return out;
  } catch { return null; }
}
/** PATCH specific fields with deep conversion (preserves everything not named in updateMask). */
async function firestorePatchDeep(collection: string, id: string, fieldsJs: Record<string, any>): Promise<boolean> {
  const mask = Object.keys(fieldsJs).map(k => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
  const url = `https://firestore.googleapis.com/v1/projects/gen-lang-client-0665118474/databases/${dbIdFor(collection)}/documents/${collection}/${id}?${mask}`;
  const fields: Record<string, any> = {};
  for (const [k, v] of Object.entries(fieldsJs)) fields[k] = jsToFsValue(v);
  try {
    const res = await fetch(url, { method: 'PATCH', headers: await firestoreAuthHeaders(), body: JSON.stringify({ fields }) });
    if (!res.ok) console.error(`[Firestore] deep patch ${collection}/${id} failed: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    return res.ok;
  } catch { return false; }
}

/**
 * Create a doc ONLY if it doesn't exist (Firestore returns 409 ALREADY_EXISTS for a POST with a taken
 * documentId). Used as a claim/lock: whoever creates the doc owns the work, so concurrent retries of the
 * same webhook can never both apply it.
 */
async function firestoreCreateOnce(collection: string, id: string, data: Record<string, any>): Promise<'created' | 'exists' | 'error'> {
  const url = `https://firestore.googleapis.com/v1/projects/gen-lang-client-0665118474/databases/${dbIdFor(collection)}/documents/${collection}?documentId=${encodeURIComponent(id)}`;
  const fields: Record<string, any> = {};
  for (const [k, v] of Object.entries(data)) if (v !== undefined) fields[k] = jsToFsValue(v);
  try {
    const res = await fetch(url, { method: 'POST', headers: await firestoreAuthHeaders(), body: JSON.stringify({ fields }) });
    if (res.ok) return 'created';
    if (res.status === 409) return 'exists';
    console.error(`[Firestore] createOnce ${collection}/${id} failed: HTTP ${res.status}`);
    return 'error';
  } catch { return 'error'; }
}
/** Transactional email through Resend (RESEND_API_KEY); undefined when email isn't configured. */
const resendEmail = process.env.RESEND_API_KEY ? async (to: string, subject: string, text: string): Promise<boolean> => {
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.RESEND_FROM || 'Plajah <onboarding@resend.dev>', to, subject, text }) });
  return r.ok;
} : undefined;

/** Every payout to a creator or collaborator goes through here (services/splitPayouts.ts). */
const creatorPayouts = createCreatorPayouts({
  read: (c, id) => firestoreGetDeep(c, id),
  createOnce: (c, id, d) => firestoreCreateOnce(c, id, d),
  patch: (c, id, d) => firestoreWrite(c, id, d),
  query: (c, f, n) => fsQueryDocs(c, f, n, true),
  getStripe: () => getStripe(),
  // One nudge per person, however many sales are waiting on them.
  notifyAwaitingConnect: async uid => {
    if ((await firestoreCreateOnce('ledgerReceipts', `split_connect_nudge_${uid}`, { at: Date.now() })) !== 'created') return;
    await firestoreCreate('notifications', { userId: uid, senderId: 'plajah-payments', senderName: 'Plajah Payments', senderPhoto: '', type: 'SYSTEM', title: 'You have a split payment waiting', message: 'A collaborator shared a sale with you. Connect payouts to receive it. Everything owed is held until you do.', link: 'CREATOR', isRead: false, timestamp: Date.now() });
  },
});

/** Mirror a Stripe subscription's status onto its Plajah+ row(s) (found by stripeSubscriptionId). */
async function syncPlajahPlusSubscription(sub: any, deleted: boolean): Promise<void> {
  try {
    const rows = await fsQueryDocs('plajahPlusSubscriptions', [{ field: 'stripeSubscriptionId', op: 'EQUAL', value: String(sub?.id || '') }], 5);
    for (const r of rows) {
      await firestoreWrite('plajahPlusSubscriptions', r.id, {
        status: deleted ? 'cancelled' : String(sub.status || 'active'),
        cancelAtPeriodEnd: !!sub.cancel_at_period_end,
        ...(subPeriodEnd(sub) ? { currentPeriodEnd: subPeriodEnd(sub)! * 1000 } : {}),
        updatedAt: Date.now(),
      });
    }
  } catch (e: any) { console.error('[Plajah+] subscription sync failed:', e?.message); }
}

/**
 * A fully refunded content purchase: revoke the licence (or just the upgraded edition), take back the
 * creator's transfer, and record it on the ledger. Partial refunds leave the licence alone.
 */
async function revokeContentPurchase(charge: any): Promise<void> {
  if (!charge?.refunded && !(charge?.amount_refunded >= charge?.amount)) return;
  let meta = charge?.metadata || {};
  const pi = String(charge?.payment_intent || '');
  if (meta.type !== 'content_purchase' && pi) {
    try { meta = (await getStripe().paymentIntents.retrieve(pi))?.metadata || {}; } catch { return; }
  }
  if (meta.type !== 'content_purchase' || !meta.uid || !meta.kind || !meta.contentId) return;
  const now = Date.now();
  const licPath = `users/${meta.uid}/contentLicenses`, licId = `${meta.kind}_${meta.contentId}`;
  const cur = await firestoreGetDeep(licPath, licId);
  const upgradeEdition = parseInt(meta.upgradeEdition || '0', 10) || 0;
  if (cur) {
    if (upgradeEdition) {
      const editions = (Array.isArray(cur.editions) ? cur.editions : [1]).filter((e: number) => e !== upgradeEdition);
      await firestorePatchDeep(licPath, licId, { editions: editions.length ? editions : [1] });
    } else if (!cur.revokedAt) {
      await firestorePatchDeep(licPath, licId, { revokedAt: now, expiresAt: now, revokeReason: 'refund' });
    }
  }
  if ((await firestoreCreateOnce('ledgerReceipts', `refund_${charge.id}`, { at: now })) === 'created') {
    await appendLedger({ event: 'REVOKE', workKind: meta.kind, workId: meta.contentId, at: now, subjectUid: meta.uid, licenseId: licId, ...(upgradeEdition ? { edition: upgradeEdition } : {}), paymentRef: pi, note: 'refund' });
  }
}

// Sales recorded on the creator ledgers. Those routed 'direct' only log the charge and pay nothing here.
// Left out on purpose: sanctuary_pledge, store_order and artist_gift keep their own records.
// Plajah+ is a creator earning only when bound to one creator; it used to be logged to the subscriber.
const CREATOR_PAYMENT_TYPES: Record<string, string> = {
  plajahplus: 'plajahplus',
  live_tip: 'tip',
  digital_sale: 'digital_sale',
  sanctuary_membership: 'sanctuary',
  sanctuary_unlock: 'sanctuary',
  club_membership: 'club',
  seedraiser_pledge: 'seedraiser',
  content_purchase: 'content_purchase',
  copy_pool: 'content_purchase',     // sponsored/gift copies of a book (routes/sponsorCopies.ts)
  event_ticket: 'other',
};
const DESTINATION_CHARGE_TYPES = new Set(['live_tip']);
const RECURRING_PAYMENT_TYPES = new Set(['plajahplus', 'sanctuary_membership', 'club_membership']);

/**
 * Plajah+ for an organization or business (Plajah's own revenue, not a creator sale). A shop id is an org id or a
 * business owner's uid; a business plan is keyed `biz:<uid>` so it never unlocks that person's personal perks.
 */
async function plusEntityFor(b: string): Promise<{ kind: 'ORG' | 'BUSINESS'; key: string }> {
  const org = await firestoreGetDeep('organizations', b).catch(() => null);
  return org ? { kind: 'ORG', key: b } : { kind: 'BUSINESS', key: `biz:${b}` };
}
/** The direct-sales fee waiver for a shop: the org's or business's own Plajah+, or the owner's personal one. */
async function shopHasPlajahPlus(b: string): Promise<boolean> {
  if (await sellerHasPlajahPlus(b)) return true;           // a person's Plajah+, or an org's (keyed by org id)
  return sellerHasPlajahPlus(`biz:${b}`);                  // a business's Plajah+
}

async function sellerHasPlajahPlus(uid: string): Promise<boolean> {
  try {
    const subs = await queryFirebase('plajahPlusSubscriptions', [{ field: 'subscriberId', value: uid }], 10);
    return subs.some((s: any) => ['active', 'trialing', 'past_due'].includes(String(s.status)));
  } catch (e: any) {
    console.error('[Fees] Plajah+ lookup failed:', e?.message || e);
    return false;
  }
}

async function userCanReceive(account: string): Promise<boolean> {
  try { return !!(await getStripe().accounts.retrieve(account)).payouts_enabled; } catch { return false; }
}

/** A seller's split config, or null if they have none. A failed read throws: it must not drop collaborators. */
async function readCreatorSplits(uid: string): Promise<any | null> {
  const url = `https://firestore.googleapis.com/v1/projects/gen-lang-client-0665118474/databases/${dbIdFor('creatorSplits')}/documents/creatorSplits/${encodeURIComponent(uid)}`;
  const res = await fetch(url, { headers: await firestoreAuthHeaders() });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`creatorSplits read failed: ${res.status}`);
  return res.json();
}

/** How this seller's sale must be routed, or why it can't be taken. See services/payments/directRoute.ts. */
async function saleRouteFor(sellerUid: string, category: string, noun?: string): Promise<RouteCheck> {
  const splitDoc = await readCreatorSplits(sellerUid);
  const collaborators = activeRecipients(splitDoc?.fields?.recipients?.stringValue, splitDoc?.fields?.appliesTo?.stringValue, sellerUid, category);
  return checkSaleRoute({
    accountOf: async uid => (await firestoreRead('users', uid))?.stripeConnectAccountId as string | undefined,
    canReceive: userCanReceive,
  }, sellerUid, collaborators, noun);
}

/** Everything a checkout needs for one seller's sale. isBook carries the published Lorea cut. */
async function prepareSale(sellerUid: string, category: string, grossCents: number, opts: { noun?: string; isBook?: boolean } = {}): Promise<{ ok: false; error: string } | { ok: true; route: SaleRoute; fees: SaleBreakdown; meta: Record<string, string> }> {
  const route = await saleRouteFor(sellerUid, category, opts.noun);
  if (route.ok === false) return route;
  const fees = opts.isBook ? fixedCutBreakdown(grossCents, BOOK_PLATFORM_CUT_PCT) : saleBreakdown(grossCents, await sellerHasPlajahPlus(sellerUid));
  return { ok: true, route, fees, meta: saleMeta(route, fees) };
}

/**
 * Record one paid sale or renewal on the ledgers and pay what's owed. Safe to repeat for the same saleId.
 * Returns false when it couldn't be recorded, so the webhook can ask Stripe to send the event again.
 */
async function recordCreatorSale(sale: { saleId: string; meta: Record<string, string>; grossCents: number; paymentIntentId: string; renewal?: boolean }): Promise<boolean> {
  const { saleId: earningId, meta, grossCents, paymentIntentId } = sale;
  const now = Date.now();
  const isDirect = DESTINATION_CHARGE_TYPES.has(meta.type) || meta.route === 'direct';
  const earningCategory = CREATOR_PAYMENT_TYPES[meta.type];
  // Never fall back to meta.uid — that is the buyer, not the creator.
  const recipientUid = meta.type === 'plajahplus'
    ? (meta.isMorph === 'true' ? '' : meta.boundCreatorId || '')
    : meta.creatorUid || meta.artistId || '';
  if (!earningCategory || !recipientUid || !grossCents) return true;

  // Plajah+ pays a fixed amount by tier. Other sales record what their checkout stamped (services/payments/directRoute).
  const fees = meta.type === 'plajahplus' ? plajahPlusBreakdown(grossCents, Number(meta.tier) || 1)
    : feesFromMeta(meta) ?? saleBreakdown(grossCents, await sellerHasPlajahPlus(recipientUid));
  const { feePct: platformFeePct, platformFeeCents } = fees;
  const netCents         = grossCents - platformFeeCents - fees.processingCents;

  const splitDoc = isDirect ? null : await readCreatorSplits(recipientUid);
  const activeSplits = activeRecipients(splitDoc?.fields?.recipients?.stringValue, splitDoc?.fields?.appliesTo?.stringValue, recipientUid, earningCategory);
  const { creatorNetCents, lines: splitDetails } = allocateSplits(netCents, activeSplits);

  const baseTitle =
    meta.type === 'live_tip'             ? `Tip${meta.title ? ` — ${meta.title}` : ''}` :
    meta.type === 'digital_sale'          ? `Sale${meta.title ? `: ${meta.title}` : ''}` :
    meta.type === 'sanctuary_membership'  ? `Sanctuary Membership` :
    meta.type === 'plajahplus'            ? `Plajah+ Subscription` :
    meta.type === 'club_membership'       ? `Club Membership` :
    meta.type === 'seedraiser_pledge'     ? `SeedRaiser Pledge` :
    meta.type === 'event_ticket'          ? `Tickets${meta.tierName ? `: ${meta.tierName}` : ''}` :
    meta.type === 'copy_pool'             ? `Gift copies (${meta.quantity || '?'})${meta.title ? `: ${meta.title}` : ''}` :
    meta.type === 'content_purchase'      ? `${meta.kind === 'book' ? 'Book' : meta.kind === 'album' ? 'Album' : meta.kind === 'track' ? 'Track' : 'Film'} ${meta.grant === 'RENTAL' ? 'Rental' : 'Sale'}${meta.title ? `: ${meta.title}` : ''}` : 'Payment';
  const earningTitle = sale.renewal ? `${baseTitle} renewal` : baseTitle;

  // Deterministic id per sale: a re-fired webhook finds the row and doesn't pay twice.
  const claimed = await firestoreCreateOnce('creatorEarnings', earningId, {
    creatorUid:            recipientUid,
    payerUid:              meta.uid || '',
    category:              earningCategory,
    grossCents,
    platformFeeCents,
    platformFeePct,
    netCents,
    creatorNetCents,
    splits:                JSON.stringify(splitDetails),
    title:                 earningTitle,
    stripePaymentIntentId: paymentIntentId,
    status:                isDirect ? 'paid_direct' : 'pending',
    payeeVerified:         true,
    splitLedger:           true,
    timestamp:             now,
  });
  if (claimed === 'error') return false;
  if (isDirect) return true;

  // Send the creator's own share now. An earlier delivery that crashed here is finished by the retry job.
  if (claimed === 'created' && creatorNetCents > 0) await creatorPayouts.payEarning(earningId, true);

  // Record what each collaborator is owed, then pay it. A re-fired event finishes rows an earlier
  // delivery didn't get to, using the amounts stored on the earning.
  const owed = claimed === 'created' ? splitDetails : splitsOwedByEarning(await firestoreGetDeep('creatorEarnings', earningId));
  if (!owed.length) return true;
  const recorded = await creatorPayouts.recordAndPay({ earningId, fromCreatorUid: recipientUid, category: earningCategory, title: earningTitle, paymentIntentId, lines: owed });
  return recorded.ok;
}

/** A subscription renewal is a sale like the first payment, which the checkout webhook records. */
async function recordSubscriptionRenewal(invoice: any): Promise<boolean> {
  if (!['subscription_cycle', 'subscription_update'].includes(invoice?.billing_reason) || !(invoice.amount_paid > 0)) return true;
  const subId = invoiceSubscriptionId(invoice);
  if (!subId) return true;
  const stripe = getStripe();
  let meta: Record<string, string> = invoiceSubscriptionMeta(invoice);
  try {
    if (!RECURRING_PAYMENT_TYPES.has(meta.type)) meta = (await stripe.subscriptions.retrieve(subId)).metadata || {};
    if (meta.type === 'church_donation') return true;
    // Club and Plajah+ subscriptions started without metadata on the subscription: the checkout session has it.
    if (!RECURRING_PAYMENT_TYPES.has(meta.type)) meta = (await stripe.checkout.sessions.list({ subscription: subId, limit: 1 })).data[0]?.metadata || {};
    if (!RECURRING_PAYMENT_TYPES.has(meta.type)) return true;
    // Newer webhook payloads drop invoice.payment_intent; re-read through our pinned-version client.
    const full = invoice.payment_intent ? invoice : await stripe.invoices.retrieve(invoice.id);
    const paymentIntentId = idOf(full.payment_intent) || '';
    return await recordCreatorSale({ saleId: `inv_${invoice.id}`, meta, grossCents: invoice.amount_paid, paymentIntentId, renewal: true });
  } catch (e: any) {
    console.error('[Payouts] renewal failed:', invoice?.id, e?.message || e);
    return false;
  }
}

/**
 * The one-time unlock price of a Sanctuary item, read from where the creator published it:
 * sanctuaryPosts (feed posts), sanctuaryContent (vault), sanctuaryGallery (gallery), or a gated
 * post anywhere (posts/{id}.sanctuaryGate). The item must belong to `creatorId`. 0 = not for sale.
 */
async function sanctuaryUnlockPrice(creatorId: string, itemId: string, itemType: 'POST' | 'CONTENT'): Promise<number> {
  const owns = (d: Record<string, any> | null, ...keys: string[]) => !!d && keys.some(k => d[k] === creatorId);
  if (itemType === 'POST') {
    const p = await firestoreGetDeep('sanctuaryPosts', itemId);
    return owns(p, 'sanctuaryId', 'authorId') ? Number(p!.oneTimePrice) || 0 : 0;
  }
  const c = await firestoreGetDeep('sanctuaryContent', itemId);
  if (c) return owns(c, 'creatorId', 'sanctuaryId') ? Number(c.oneTimePrice) || 0 : 0;
  const g = await firestoreGetDeep('sanctuaryGallery', itemId);
  if (g) return owns(g, 'sanctuaryId', 'creatorId') ? Number(g.oneTimePrice) || 0 : 0;
  const post = await firestoreGetDeep('posts', itemId);
  const gate = post?.sanctuaryGate;
  return gate && gate.sanctuaryId === creatorId ? Number(gate.oneTimePrice) || 0 : 0;
}

/** Keep a Sanctuary membership in step with its Stripe subscription (renewals, past-due, cancellation). */
async function syncSanctuarySubscription(sub: any, deleted: boolean): Promise<void> {
  let id = '';
  if (sub?.metadata?.type === 'sanctuary_membership' && sub.metadata.creatorId && sub.metadata.uid) id = `${sub.metadata.creatorId}_${sub.metadata.uid}`;
  else if (sub?.id) {
    // subscriptions created before metadata was copied onto them: find by subscription id
    const hits = await queryFirebase('sanctuaryMemberships', [{ field: 'stripeSubscriptionId', value: sub.id }], 1).catch(() => []);
    id = (hits as any[])[0]?.id || '';
  }
  if (!id) return;
  const m = await firestoreGetDeep('sanctuaryMemberships', id);
  if (!m) return;
  const was = m.status;
  const status = deleted || sub.status === 'canceled' || sub.status === 'incomplete_expired' ? 'CANCELLED'
    : sub.status === 'past_due' || sub.status === 'unpaid' ? 'PAUSED'
    : 'ACTIVE';
  await firestorePatchDeep('sanctuaryMemberships', id, {
    status,
    renewsAt: subPeriodEnd(sub) ? subPeriodEnd(sub)! * 1000 : (m.renewsAt || 0),
    cancelAtPeriodEnd: !!sub.cancel_at_period_end,
    ...(status === 'CANCELLED' ? { cancelledAt: Date.now() } : {}),
  });
  if (m.tierId && was !== status && (was === 'ACTIVE' || status === 'ACTIVE')) {
    await firestoreIncrement(`sanctuaryTiers/${String(m.tierId)}`, { memberCount: status === 'ACTIVE' ? 1 : -1 }).catch(() => {});
  }
}

async function firestoreDeleteDoc(collection: string, id: string): Promise<void> {
  const url = `https://firestore.googleapis.com/v1/projects/gen-lang-client-0665118474/databases/${dbIdFor(collection)}/documents/${collection}/${id}`;
  try { await fetch(url, { method: 'DELETE', headers: await firestoreAuthHeaders() }); } catch { /* best-effort rollback */ }
}

// ════════════════════════════════════════════════════════════════════════════
// Elevate: Stripe → ledger automation. Church money people never type a Stripe number:
// gifts, renewals, refunds, disputes, payouts and the double-entry journals all flow from
// webhooks (/api/stripe/webhook, /api/stripe/connect-webhook) and the pull-sync
// (POST /api/elevate/stripe/sync). EVERY write uses the deterministic ids from
// services/acctPosting so webhooks, retries, backfills and the client can never double-post.
// Journals/enrichment must never throw a webhook — failures are logged and skipped.
// ════════════════════════════════════════════════════════════════════════════
const ELEVATE_TZ = process.env.ELEVATE_TZ || 'America/Detroit';
const elevDate = (sec: number) => new Date(sec * 1000).toLocaleDateString('en-CA', { timeZone: ELEVATE_TZ });
const utcDate = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 10);
const usd = (cents: number) => Math.round(cents || 0) / 100;
const round2c = (n: number) => Math.round(n * 100) / 100;
const deepClean = <T,>(o: T): T => JSON.parse(JSON.stringify(o));   // drops undefined (Firestore rejects it)
const idOf = (x: any): string | undefined => (typeof x === 'string' ? x : x?.id) || undefined;
// Webhook payloads follow each endpoint's API version. Since 2025-03-31.basil the invoice's subscription
// and its metadata live under invoice.parent.subscription_details, and current_period_end moved onto
// the subscription items. These read both shapes so every endpoint version works.
const invoiceSubscriptionId = (inv: any): string | undefined =>
  idOf(inv?.subscription) || idOf(inv?.parent?.subscription_details?.subscription);
const invoiceSubscriptionMeta = (inv: any): Record<string, string> =>
  inv?.subscription_details?.metadata || inv?.parent?.subscription_details?.metadata || {};
const subPeriodEnd = (sub: any): number | undefined =>
  Number(sub?.current_period_end || sub?.items?.data?.[0]?.current_period_end) || undefined;

const _chartCache = new Map<string, { sys: SysAccounts; exp: number }>();
/** Seed DEFAULT_CHART into acctAccounts (deterministic ids, NEVER overwrites) and return systemKey → accountId. */
async function ensureOrgChart(orgId: string): Promise<SysAccounts> {
  const hit = _chartCache.get(orgId);
  if (hit && hit.exp > Date.now()) return hit.sys;
  const existing = await fsQueryDocs('acctAccounts', [{ field: 'orgId', op: 'EQUAL', value: orgId }], 500);
  const haveIds = new Set(existing.map(d => d.id));
  const haveCodes = new Set(existing.map(d => String(d.data.code)));
  const haveKeys = new Set(existing.map(d => d.data.systemKey).filter(Boolean));
  const accounts: Array<{ id: string; systemKey?: any }> = existing.map(d => ({ id: d.id, systemKey: d.data.systemKey }));
  let failed = false;
  for (const seed of DEFAULT_CHART) {
    const id = accountDocId(orgId, seed.code);
    if (haveIds.has(id) || haveCodes.has(seed.code) || (seed.systemKey && haveKeys.has(seed.systemKey))) continue;
    const ok = await firestorePatchDeep('acctAccounts', id, deepClean({ ...seed, id, orgId, createdAt: Date.now() }));
    if (ok) accounts.push({ id, systemKey: seed.systemKey }); else failed = true;
  }
  const sys = sysAccountsOf(accounts);
  _chartCache.set(orgId, { sys, exp: Date.now() + (failed ? 30_000 : 10 * 60_000) });
  return sys;
}

/** Idempotent journal write: id = journalDocId(orgId, draft.key), so a replay is a no-op. Never throws. */
async function postJournal(orgId: string, draft: DraftJournal): Promise<string | null> {
  try {
    if (!draft.key || !draft.lines.length) return null;
    const id = journalDocId(orgId, draft.key);
    if (await firestoreRead('acctJournals', id)) return id;
    const ok = await firestorePatchDeep('acctJournals', id, deepClean({ ...draft, id, orgId, status: 'POSTED', createdBy: 'stripe', createdAt: Date.now() }));
    return ok ? id : null;
  } catch (e: any) { console.error('[Elevate] journal write failed:', e?.message); return null; }
}
/** Build + post a journal against the org's chart (seeding it first). Never throws. */
async function autoPost(orgId: string, make: (sys: SysAccounts) => DraftJournal): Promise<string | null> {
  try { return await postJournal(orgId, make(await ensureOrgChart(orgId))); }
  catch (e: any) { console.error('[Elevate] journal skipped:', e?.message); return null; }
}

/** A business page plus its seats, which aren't on the public doc any more. */
async function businessPageWithSeats(pageId: string): Promise<Record<string, any> | null> {
  const [page, seats] = await Promise.all([firestoreGetDeep('businessPages', pageId), firestoreGetDeep(`businessPages/${pageId}/private`, 'staff')]);
  return page ? mergeBizSeats(page, seats as any) : null;
}
/** organizations/{id} plus its private/finance doc (EIN, legal name, finance settings, Stripe account). */
async function orgWithFinance(orgId: string, pre?: Record<string, any> | null): Promise<Record<string, any> | null> {
  const [org, fin] = await Promise.all([pre ? Promise.resolve(pre) : firestoreGetDeep('organizations', orgId), firestoreGetDeep(`organizations/${orgId}/private`, 'finance')]);
  return org ? mergeOrgFinance(org, fin) : null;
}
/** The org's connected Stripe account, or undefined. */
async function orgStripeAccount(orgId: string): Promise<string | undefined> {
  return (await orgWithFinance(orgId))?.stripeAccountId || undefined;
}
/** Where a shop's sales pay out: the org's account, else the owner's. In Stripe test mode, always the one test account. */
async function shopPayoutAccount(b: string): Promise<string | undefined> {
  if (STRIPE_TEST_MODE) return process.env.STRIPE_TEST_DESTINATION || undefined;
  const acct = await orgStripeAccount(b);
  if (acct) return acct;
  return (await firestoreRead('users', b))?.stripeConnectAccountId || undefined;
}
/** Bind a Stripe account to an org: the id goes on the private doc, donors see only a flag, webhooks use the index. */
async function saveOrgStripeAccount(orgId: string, acct: string): Promise<boolean> {
  const now = Date.now();
  const saved = await firestorePatchDeep(`organizations/${orgId}/private`, 'finance', { stripeAccountId: acct, updatedAt: now });
  const indexed = await firestorePatchDeep('stripeAccountOrgs', acct, { orgId, at: now });
  const flagged = await firestorePatchDeep('organizations', orgId, { canReceiveGiving: true, updatedAt: now });
  return saved && indexed && flagged;
}

/** Finance-staff gate, read server-side from the org doc (never trust the client). */
async function assertOrgFinanceAccess(uid: string, orgId: string): Promise<{ org: Record<string, any> } | { error: string; status: number }> {
  const org = await orgWithFinance(orgId);
  if (!org) return { error: 'Organization not found', status: 404 };
  const inList = (k: string) => Array.isArray(org[k]) && org[k].includes(uid);
  if (org.creatorId === uid || inList('itAdminUids') || inList('seniorPastorUids') || inList('financeUids') || inList('accountingUids')) return { org };
  try { if (await fetchFirebaseDoc('admins', uid)) return { org }; } catch { /* fall through */ }
  return { error: 'Finance access required', status: 403 };
}

async function stripeStateWrite(orgId: string, patch: Record<string, any>) {
  await firestorePatchDeep('chmsFinanceMeta', `stripe_${orgId}`, deepClean({ ...patch, id: `stripe_${orgId}`, orgId, kind: 'STRIPE_STATE', createdAt: Date.now(), createdBy: 'stripe' }));
}
async function orgForStripeAccount(acct: string): Promise<string | null> {
  const hit = await firestoreGetDeep('stripeAccountOrgs', acct);
  if (hit?.orgId) return String(hit.orgId);
  // Not yet indexed: the public copy, until migrateOrgFinance has stripped it.
  const r = await fsQueryDocs('organizations', [{ field: 'stripeAccountId', op: 'EQUAL', value: acct }], 1);
  return r[0]?.id || null;
}

/** Create (or complete) the ChmsContribution for one online gift + post its journal. Idempotent. */
async function recordOnlineGift(a: {
  orgId: string; paymentId: string; chargeId?: string; amountCents: number; createdSec: number; fundName?: string;
  uid?: string; giverName?: string; subscriptionId?: string; invoiceId?: string;
  /** Extra the donor paid on top to cover processing; the ledger gift is amountCents - feeCoveredCents. */
  feeCoveredCents?: number;
  /** Donor email from Stripe (checkout customer_details / invoice) for the gift receipt. */
  email?: string;
}): Promise<{ id: string; created: boolean }> {
  const id = onlineGiftDocId(a.orgId, a.paymentId);
  const existing = await firestoreRead('chmsContributions', id);
  const feeCovered = Math.max(0, a.feeCoveredCents || 0);
  const amount = usd(giftCentsFromGross(a.amountCents, feeCovered));
  let fundId = '', fundName = a.fundName || 'General', date = elevDate(a.createdSec), giver = a.giverName;
  if (existing) { fundId = existing.fundId; fundName = existing.fundName; date = existing.date; giver = existing.giverName; }
  else {
    const org = await firestoreGetDeep('organizations', a.orgId);
    const funds: any[] = Array.isArray(org?.givingFunds) ? org!.givingFunds : [];
    const want = fundName.trim().toLowerCase();
    const f = funds.find(x => String(x?.name || '').trim().toLowerCase() === want || x?.id === a.fundName);
    fundId = f?.id || fundName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'general';
    fundName = f?.name || fundName;
    let personId: string | undefined, householdId: string | undefined;
    if (a.uid) {
      const p = (await fsQueryDocs('chmsPeople', [{ field: 'orgId', op: 'EQUAL', value: a.orgId }, { field: 'linkedUid', op: 'EQUAL', value: a.uid }], 1))[0];
      if (p) { personId = p.id; householdId = p.data.householdId || undefined; }
    }
    const ok = await firestorePatchDeep('chmsContributions', id, deepClean({
      id, orgId: a.orgId, personId, householdId, giverName: personId ? undefined : (a.giverName || 'Online giver'),
      fundId, fundName, amount, date, method: 'ONLINE', deductible: true, stripePaymentId: a.paymentId,
      stripeChargeId: a.chargeId, stripeSubscriptionId: a.subscriptionId, stripeInvoiceId: a.invoiceId,
      status: 'POSTED', enteredBy: 'stripe', createdAt: a.createdSec * 1000, linkedUid: a.uid,
      ...(feeCovered ? { feeCoveredByDonor: usd(feeCovered), grossCharged: usd(a.amountCents) } : {}),
    }));
    if (!ok) return { id, created: false };
  }
  await autoPost(a.orgId, sys => onlineGiftEntry(sys, { id, date, amount, fundId, fundName, giver, stripePaymentId: a.paymentId }));
  if (a.chargeId && existing?.stripeFee === undefined) await attachGiftFinancials(a.orgId, id, a.chargeId, feeCovered).catch((e: any) => console.error('[Elevate] fee attach failed:', e?.message));
  if (!existing?.receiptSentAt) await sendGiftReceipt(a.orgId, id, { email: a.email, uid: a.uid, createdSec: a.createdSec, recurring: !!a.subscriptionId }).catch((e: any) => console.error('[Elevate] receipt failed:', e?.message));
  return { id, created: !existing };
}

/** Per-gift donation receipt (email + PDF) — the donor's contemporaneous written acknowledgment for the
 *  $250+ rule, sent for every gift so nobody has to work out which ones qualify. Once per gift
 *  (receiptSentAt is claimed before sending), only for gifts made in the last 3 days so a historical
 *  backfill (/api/elevate/stripe/sync) never mails old receipts, and only when the org hasn't turned it off. */
async function sendGiftReceipt(orgId: string, giftId: string, o: { email?: string; uid?: string; createdSec: number; recurring?: boolean }): Promise<void> {
  if (!process.env.RESEND_API_KEY) return;
  if (Date.now() / 1000 - o.createdSec > 3 * 86400) return;
  const [org, gift] = await Promise.all([orgWithFinance(orgId), firestoreRead('chmsContributions', giftId)]);
  if (!org || !gift || gift.receiptSentAt || gift.status === 'VOID') return;
  if (org.financeSettings?.emailReceipts === false) return;
  let to = o.email && EMAIL_RE.test(o.email) ? o.email : '';
  if (!to && o.uid) { const u = await lookupAuthUser(o.uid); if (u?.email && u.emailVerified) to = u.email; }
  if (!to) return;
  let donorName = gift.giverName || 'Friend';
  if (gift.personId) {
    const p = await firestoreRead('chmsPeople', gift.personId);
    const n = [p?.preferredName || p?.firstName, p?.lastName].filter(Boolean).join(' ');
    if (n) donorName = n;
  }
  if (!(await firestorePatchDeep('chmsContributions', giftId, { receiptSentAt: Date.now(), receiptTo: to }))) return;
  const so = statementOrgOf(org as any);
  const r = {
    receiptNo: receiptNoOf(giftId), date: gift.date, donorName, amount: Number(gift.amount) || 0, fundName: gift.fundName || 'General',
    method: 'Online (card/bank)', note: o.recurring ? 'Recurring gift' : undefined, feeCovered: Number(gift.feeCoveredByDonor) || undefined,
  };
  const pdf = bytesToBase64(await receiptPdf(r, so));
  const ok = await sendViaResend(to, receiptEmail(so, r), undefined, [{ filename: `receipt-${r.receiptNo}.pdf`, content: pdf }], EMAIL_RE.test(org.location?.email || '') ? org.location.email : undefined);
  if (!ok) await firestorePatchDeep('chmsContributions', giftId, { receiptSentAt: null, receiptError: 'send_failed' });
}

/** Attach Stripe fee/net (via balance_transaction) to the contribution; post the fee journal only if the ORG bears it. */
async function attachGiftFinancials(orgId: string, giftId: string, chargeId: string, feeCoveredCents = 0) {
  const ch = await getStripe().charges.retrieve(chargeId, { expand: ['balance_transaction'] });
  const bt = ch.balance_transaction;
  if (!bt || typeof bt === 'string') return;
  const stripeFee = usd(bt.fee);
  // Destination charge: the PLATFORM's balance pays Stripe's fee; the church receives the full amount.
  const platformPaid = !!(ch.transfer_data?.destination || ch.transfer);
  const fee = platformPaid ? 0 : stripeFee;
  // Donor-covered: the church nets the full gift (gross - the fee the donor added); Stripe's cost came out of the platform's application fee.
  const donorPaid = feeCoveredCents > 0;
  await firestorePatchDeep('chmsContributions', giftId, { stripeChargeId: ch.id, stripeFee, fee, net: round2c(usd(ch.amount) - (donorPaid ? usd(feeCoveredCents) : fee)), feePaidBy: donorPaid ? 'donor' : (platformPaid ? 'platform' : 'org') });
  if (fee > 0) {
    const g = await firestoreRead('chmsContributions', giftId);
    await autoPost(orgId, sys => feeEntry(sys, { id: bt.id, date: elevDate(ch.created), amount: fee, fundId: g?.fundId, memo: 'Stripe processing fee' }));
  }
}

/** Fundraiser / auction / raffle / dues crediting for church_donation gifts (services/giftAttributionServer). */
const giftAttributionDeps: AttributionDeps = {
  read: (c, id) => firestoreGetDeep(c, id),
  patch: (c, id, d) => firestorePatchDeep(c, id, d),
  createOnce: (c, id, d) => firestoreCreateOnce(c, id, d),
  increment: (path, by) => firestoreIncrement(path, by),
};

async function handleChurchSessionPaid(session: any) {
  const meta = session.metadata || {};
  const orgId: string | undefined = meta.churchId;
  const pi = idOf(session.payment_intent);
  if (!orgId || !pi) return;   // subscription first payment arrives via invoice.paid
  let chargeId: string | undefined;
  try { chargeId = idOf((await getStripe().paymentIntents.retrieve(pi)).latest_charge); } catch { /* fee attach is best-effort */ }
  await recordOnlineGift({
    orgId, paymentId: pi, chargeId, amountCents: session.amount_total ?? Math.round(parseFloat(meta.amount || '0') * 100),
    createdSec: session.created || Math.floor(Date.now() / 1000), fundName: meta.fund, uid: meta.uid, giverName: session.customer_details?.name || undefined, email: session.customer_details?.email || undefined,
    feeCoveredCents: parseInt(meta.feeCoveredCents || '0', 10) || 0,
  });
}

/** Recurring renewals (and the first monthly payment): one contribution per paid invoice. */
async function handleChurchInvoicePaid(invoice: any) {
  const subId = invoiceSubscriptionId(invoice);
  if (!subId || !(invoice.amount_paid > 0)) return;
  let meta: Record<string, string> = invoiceSubscriptionMeta(invoice);
  if (meta.type !== 'church_donation') {
    try { meta = (await getStripe().subscriptions.retrieve(subId)).metadata || {}; } catch { meta = {}; }
  }
  let orgId = meta.type === 'church_donation' ? meta.churchId : undefined, uid = meta.uid, fund = meta.fund;
  if (!orgId) {   // gifts created before subscription metadata was added: find the originating donation row
    const d = (await fsQueryDocs('donations', [{ field: 'stripeSubscriptionId', op: 'EQUAL', value: subId }], 1))[0];
    if (!d) return;
    orgId = d.data.churchId; uid = d.data.fromId; fund = d.data.fund;
  }
  if (!orgId) return;
  // Newer webhook payloads drop invoice.payment_intent/charge; re-read through our pinned-version client.
  if (!invoice.payment_intent && !invoice.charge && invoice.id) {
    try { invoice = { ...invoice, ...(await getStripe().invoices.retrieve(invoice.id) as any) }; } catch { /* keep payload */ }
  }
  await recordOnlineGift({
    orgId, paymentId: idOf(invoice.payment_intent) || invoice.id, chargeId: idOf(invoice.charge),
    amountCents: invoice.amount_paid, createdSec: invoice.status_transitions?.paid_at || invoice.created,
    fundName: fund, uid, giverName: invoice.customer_name || undefined, email: invoice.customer_email || undefined, subscriptionId: subId, invoiceId: invoice.id,
    feeCoveredCents: parseInt(meta.feeCoveredCents || '0', 10) || 0,
  });
}

/** py_ (connected-account side of a destination charge) → the platform charge; or the direct charge itself. */
async function resolveCharge(chargeId: string, acct?: string): Promise<{ charge: any; direct: boolean } | null> {
  const stripe = getStripe();
  const ch = acct ? await stripe.charges.retrieve(chargeId, {}, { stripeAccount: acct }) : await stripe.charges.retrieve(chargeId);
  const trId = idOf(ch.source_transfer);
  if (acct && trId) {
    const src = idOf((await stripe.transfers.retrieve(trId)).source_transaction);
    return src ? { charge: await stripe.charges.retrieve(src), direct: false } : null;
  }
  return { charge: ch, direct: !!acct };
}
async function giftOfCharge(charge: any): Promise<{ id: string; data: Record<string, any> } | null> {
  const pi = idOf(charge.payment_intent);
  if (!pi) return null;
  return (await fsQueryDocs('chmsContributions', [{ field: 'stripePaymentId', op: 'EQUAL', value: pi }], 1))[0] || null;
}

/** Refund → mark the gift (VOID when fully refunded) and post a refund journal for what actually left the church's balance. */
async function applyChargeRefund(charge: any, direct: boolean) {
  const g = await giftOfCharge(charge);
  if (!g) return;
  const gift = g.data;
  const refundedC = charge.amount_refunded || 0;
  let reversedC = refundedC;   // direct charge (or no destination): the full refund hits the org
  if (!direct && charge.transfer) {
    // Destination charge: the church only loses money if the transfer was reversed (refund with "reverse transfer").
    try { reversedC = Math.min(refundedC, (await getStripe().transfers.retrieve(idOf(charge.transfer)!)).amount_reversed || 0); } catch { reversedC = 0; }
  }
  const prevRefundedC = Math.round((gift.refunded || 0) * 100), prevJournaledC = Math.round((gift.refundJournaled || 0) * 100);
  if (refundedC <= prevRefundedC && reversedC <= prevJournaledC) return;
  if (reversedC > prevJournaledC) {
    await autoPost(gift.orgId, sys => refundEntry(sys, { id: `${charge.id}_${reversedC}`, date: elevDate(Date.now() / 1000), amount: usd(reversedC - prevJournaledC), fundId: gift.fundId, memo: `Refund — ${gift.fundName || 'gift'}` }));
  }
  const patch: Record<string, any> = { refunded: usd(refundedC), refundJournaled: usd(Math.max(reversedC, prevJournaledC)) };
  if (refundedC >= (charge.amount || 0) && gift.status !== 'VOID') Object.assign(patch, { status: 'VOID', voidReason: 'Stripe refund', voidedBy: 'stripe', voidedAt: Date.now() });
  await firestorePatchDeep('chmsContributions', g.id, patch);
}

/** Dispute lifecycle: flag the gift; post the dispute fee / lost chargeback only when the org's own balance bears it. */
async function applyDispute(dispute: any, kind: 'created' | 'closed', acct?: string) {
  const chId = idOf(dispute.charge);
  if (!chId) return;
  const r = await resolveCharge(chId, acct);
  if (!r) return;
  const g = await giftOfCharge(r.charge);
  if (!g) return;
  const gift = g.data;
  const open = !['won', 'warning_closed', 'lost'].includes(dispute.status);
  const patch: Record<string, any> = { disputed: open, disputeStatus: dispute.status };
  if (r.direct) {
    const feeC = (dispute.balance_transactions || []).reduce((s: number, b: any) => s + (b.fee || 0), 0);
    if (feeC > 0) await autoPost(gift.orgId, sys => disputeFeeEntry(sys, { id: dispute.id, date: elevDate(dispute.created), amount: usd(feeC), memo: 'Dispute fee' }));
    if (kind === 'closed' && dispute.status === 'lost') {
      await autoPost(gift.orgId, sys => refundEntry(sys, { id: `dispute_${dispute.id}`, date: elevDate(Date.now() / 1000), amount: usd(dispute.amount), fundId: gift.fundId, memo: 'Chargeback lost' }));
      if (gift.status !== 'VOID') Object.assign(patch, { status: 'VOID', voidReason: 'Stripe chargeback lost', voidedBy: 'stripe', voidedAt: Date.now() });
    }
  }
  await firestorePatchDeep('chmsContributions', g.id, patch);
}

const PAY_TYPES = new Set(['payment', 'charge']);
const REFUND_TYPES = new Set(['payment_refund', 'refund', 'payment_failure_refund']);
const FEE_TYPES = new Set(['stripe_fee', 'application_fee']);
const SKIP_TYPES = new Set(['payout', 'payout_cancel', 'payout_failure']);

/** Set by createBilling() wiring: payment intent → Plajah Billing invoice (so payout reconciliation recognises invoice payments). */
let billingInvoiceLookup: ((pi: string) => Promise<{ id: string; entityKey: string } | null>) | null = null;
/** Set by the fast-vote wiring: records a completed commercial-free slot pledge (manual-capture hold). */
let fastVotePledgeHook: ((session: any) => Promise<unknown>) | null = null;

/** Upsert one payout (+ its lines, matched to gifts) and, once paid, post the payout/fee journals. */
async function processPayout(orgId: string, acct: string, po: any, withLines: boolean): Promise<{ lines: number; matched: number; unmatched: number; reconciled: boolean }> {
  const stripe = getStripe();
  const poId = payoutDocId(orgId, po.id);
  const base: Record<string, any> = {
    id: poId, orgId, stripeAccountId: acct, stripePayoutId: po.id, amount: usd(po.amount), currency: po.currency || 'usd',
    arrivalDate: utcDate(po.arrival_date || po.created), createdAt: (po.created || 0) * 1000,
    status: ['pending', 'in_transit', 'paid', 'failed', 'canceled'].includes(po.status) ? po.status : 'pending',
    method: po.method, bankLast4: po.destination && typeof po.destination === 'object' ? po.destination.last4 : undefined, syncedAt: Date.now(),
  };
  if (!withLines) {
    const prev = await firestoreRead('chmsPayouts', poId);
    await firestorePatchDeep('chmsPayouts', poId, deepClean({ ...base, reconciled: prev?.reconciled === true }));
    return { lines: 0, matched: 0, unmatched: 0, reconciled: prev?.reconciled === true };
  }

  let gross = 0, fees = 0, refunds = 0, adjustments = 0, net = 0, lines = 0, matched = 0, unmatched = 0, unitemized = false;
  const trCache = new Map<string, any>();
  const refundWork: Array<{ chargeId: string; direct: boolean }> = [];
  const feeJournals: Array<{ id: string; date: string; amount: number; fundId?: string }> = [];
  try {
    for await (const bt of stripe.balanceTransactions.list({ payout: po.id, limit: 100, expand: ['data.source'] }, { stripeAccount: acct })) {
      if (SKIP_TYPES.has(bt.type)) continue;
      const amount = usd(bt.amount), fee = usd(bt.fee), btNet = usd(bt.net);
      let paymentId: string | undefined, chargeId: string | undefined, contributionId: string | undefined;
      try {
        const src = bt.source && typeof bt.source === 'object' ? bt.source : null;
        if (src && PAY_TYPES.has(bt.type)) {
          if (src.source_transfer) {
            const k = idOf(src.source_transfer)!;
            if (!trCache.has(k)) { const tr = await stripe.transfers.retrieve(k); trCache.set(k, tr.source_transaction ? await stripe.charges.retrieve(idOf(tr.source_transaction)!) : null); }
            const pc = trCache.get(k);
            paymentId = idOf(pc?.payment_intent); chargeId = pc?.id;
            // Webhook missed it but the PaymentIntent carried the gift metadata → backfill from the charge.
            if (pc && paymentId && pc.metadata?.churchId === orgId && !(await firestoreRead('chmsContributions', onlineGiftDocId(orgId, paymentId)))) {
              await recordOnlineGift({ orgId, paymentId, chargeId: pc.id, amountCents: pc.amount, createdSec: pc.created, fundName: pc.metadata.fund, uid: pc.metadata.uid, email: pc.billing_details?.email || pc.receipt_email || undefined });
            }
          } else if (src.payment_intent) { paymentId = idOf(src.payment_intent); chargeId = src.id; }
        } else if (src && REFUND_TYPES.has(bt.type)) {
          const ch = idOf(src.charge);
          const r = ch ? await resolveCharge(ch, acct) : null;
          if (r) { paymentId = idOf(r.charge.payment_intent); chargeId = r.charge.id; refundWork.push({ chargeId: r.charge.id, direct: r.direct }); }
        }
      } catch (e: any) { console.error('[Elevate] payout line resolve failed:', bt.id, e?.message); }
      if (paymentId) {
        const gid = onlineGiftDocId(orgId, paymentId);
        if (await firestoreRead('chmsContributions', gid)) contributionId = gid;
      }
      lines++;
      // Plajah Billing invoice payments are legitimate non-gift lines: count them as matched (AR is cleared by the invoice journal).
      let billingInvoicePaid = false;
      if (!contributionId && paymentId && PAY_TYPES.has(bt.type)) { try { const bi = billingInvoiceLookup ? await billingInvoiceLookup(paymentId) : null; billingInvoicePaid = !!bi && bi.entityKey === `ORG:${orgId}`; } catch { /* */ } }
      if (PAY_TYPES.has(bt.type)) { gross += amount; fees += fee; if (contributionId) { matched++; await firestorePatchDeep('chmsContributions', contributionId, { payoutId: poId }); } else if (billingInvoicePaid) matched++; else unmatched++; }
      else if (REFUND_TYPES.has(bt.type)) refunds += Math.abs(amount);
      else if (FEE_TYPES.has(bt.type)) fees += Math.abs(amount);
      else adjustments += amount;
      net += btNet;
      if (PAY_TYPES.has(bt.type) && fee > 0) feeJournals.push({ id: bt.id, date: utcDate(bt.created), amount: fee, fundId: contributionId ? (await firestoreRead('chmsContributions', contributionId))?.fundId : undefined });
      if (FEE_TYPES.has(bt.type)) feeJournals.push({ id: bt.id, date: utcDate(bt.created), amount: Math.abs(amount) });
      await firestorePatchDeep('chmsPayoutLines', payoutLineDocId(orgId, bt.id), deepClean({
        id: payoutLineDocId(orgId, bt.id), orgId, payoutId: poId, stripeId: bt.id, type: bt.type, amount, fee, net: btNet,
        date: utcDate(bt.created), description: bt.description || undefined, contributionId, stripePaymentId: paymentId,
      }));
    }
  } catch (e: any) {
    unitemized = true;   // manual payouts can't be itemised by Stripe
    console.warn('[Elevate] payout not itemisable:', po.id, e?.message);
  }
  for (const w of refundWork) { try { const r = await resolveCharge(w.chargeId); if (r) await applyChargeRefund(r.charge, w.direct); } catch (e: any) { console.error('[Elevate] refund catch-up failed:', e?.message); } }

  const difference = round2c(usd(po.amount) - net);
  const reconciled = !unitemized && lines > 0 && unmatched === 0 && Math.abs(difference) < 0.01;
  let journalId: string | undefined;
  if (base.status === 'paid') {
    journalId = (await autoPost(orgId, sys => payoutEntry(sys, { id: po.id, date: base.arrivalDate, amount: base.amount }))) || undefined;
    for (const f of feeJournals) await autoPost(orgId, sys => feeEntry(sys, { id: f.id, date: f.date, amount: f.amount, fundId: f.fundId, memo: 'Stripe fee (connected account)' }));
  }
  await firestorePatchDeep('chmsPayouts', poId, deepClean({
    ...base, gross: round2c(gross), fees: round2c(fees), refunds: round2c(refunds), adjustments: round2c(adjustments), net: round2c(net), lineCount: lines,
    matchedCount: matched, unmatchedCount: unmatched, difference, unitemized, reconciled, journalId,
  }));
  return { lines, matched, unmatched, reconciled };
}

/** Pull online gifts the webhook missed: paid church_donation checkout sessions + their subscriptions' invoices. */
async function backfillChurchGifts(orgId: string, sinceSec: number): Promise<number> {
  const stripe = getStripe();
  let added = 0, seen = 0;
  const subs = new Set<string>();
  const donated = await fsQueryDocs('donations', [{ field: 'churchId', op: 'EQUAL', value: orgId }, { field: 'recurring', op: 'EQUAL', value: true }], 1000);
  donated.forEach(d => { if (d.data.stripeSubscriptionId) subs.add(d.data.stripeSubscriptionId); });
  for await (const s of stripe.checkout.sessions.list({ created: { gte: sinceSec }, limit: 100 })) {
    if (++seen > 3000) break;
    const meta = s.metadata || {};
    if (meta.type !== 'church_donation' || meta.churchId !== orgId || s.payment_status !== 'paid') continue;
    if (s.mode === 'subscription') { const sid = idOf(s.subscription); if (sid) subs.add(sid); continue; }
    const pi = idOf(s.payment_intent);
    if (!pi) continue;
    let chargeId: string | undefined;
    try { chargeId = idOf((await stripe.paymentIntents.retrieve(pi)).latest_charge); } catch { /* best-effort */ }
    const r = await recordOnlineGift({ orgId, paymentId: pi, chargeId, amountCents: s.amount_total || 0, createdSec: s.created, fundName: meta.fund, uid: meta.uid, giverName: s.customer_details?.name || undefined, email: s.customer_details?.email || undefined, feeCoveredCents: parseInt(meta.feeCoveredCents || '0', 10) || 0 });
    if (r.created) added++;
  }
  for (const subId of subs) {
    try {
      for await (const inv of stripe.invoices.list({ subscription: subId, status: 'paid', created: { gte: sinceSec }, limit: 100 })) {
        const before = await firestoreRead('chmsContributions', onlineGiftDocId(orgId, idOf(inv.payment_intent) || inv.id));
        await handleChurchInvoicePaid(inv);
        if (!before) added++;
      }
    } catch (e: any) { console.error('[Elevate] invoice backfill failed:', subId, e?.message); }
  }
  return added;
}

const _syncing = new Set<string>();
async function syncOrgStripe(orgId: string, acct: string, sinceDays: number) {
  const stripe = getStripe();
  const sinceSec = Math.floor(Date.now() / 1000) - Math.max(1, Math.min(sinceDays, 730)) * 86400;
  await ensureOrgChart(orgId);
  const giftsAdded = await backfillChurchGifts(orgId, sinceSec);
  let payouts = 0, lines = 0, mismatches = 0;
  for await (const po of stripe.payouts.list({ created: { gte: sinceSec }, limit: 100, expand: ['data.destination'] }, { stripeAccount: acct })) {
    if (payouts >= 300) break;
    payouts++;
    const r = await processPayout(orgId, acct, po, po.status === 'paid' || po.status === 'in_transit');
    lines += r.lines;
    if (po.status === 'paid' && !r.reconciled) mismatches++;
  }
  await stripeStateWrite(orgId, { lastSyncAt: Date.now(), lastSyncSummary: JSON.stringify({ payouts, lines, giftsAdded, mismatches }) });
  return { payouts, lines, giftsAdded, mismatches };
}

const TIER_STORAGE: Record<string, number> = { '1': 50, '2': 75, '3': 100 };
const TIER_POINTS: Record<string, number> = { '1': 100, '2': 300, '3': 1000 };

// ── Security helpers ──────────────────────────────────────────────────────────

function htmlEscape(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

function xmlEscape(str: string): string {
  return htmlEscape(str);
}

function safeYouTubeEmbedUrl(mediaUrl: string): string | null {
  let id = '';
  const vMatch = mediaUrl.match(/[?&]v=([^&#]*)/);
  if (vMatch?.[1]) id = vMatch[1];
  else if (mediaUrl.includes('youtu.be/')) id = mediaUrl.split('youtu.be/')[1].split('?')[0];
  if (!/^[a-zA-Z0-9_-]{6,32}$/.test(id)) return null;
  return `https://www.youtube.com/embed/${id}`;
}

function isPrivateHost(hostname: string): boolean {
  return /^(localhost|127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|::1|0\.0\.0\.0|169\.254\.)/.test(hostname);
}

function checkUrlBasics(parsed: URL): URL {
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('Only http/https URLs allowed');
  if (isPrivateHost(parsed.hostname)) throw new Error('Private network access blocked');
  return parsed;
}

function validateProxyUrl(rawUrl: string): URL {
  let parsed: URL;
  // Do NOT decodeURIComponent here: Express already decoded the query param.
  // Decoding again corrupts URLs that legitimately contain encoded characters —
  // e.g. Firebase Storage object paths (`books%2Fclassics%2F…`) turned into
  // literal slashes, which made Storage return 400 for every proxied book.
  try { parsed = new URL(rawUrl); } catch { throw new Error('Invalid URL'); }
  return checkUrlBasics(parsed);
}

// The hostname string check above is bypassable: a public hostname can resolve
// to a private IP (DNS-based SSRF). Resolve and verify every address.
function isPrivateIp(ip: string): boolean {
  if (ip.includes(':')) {
    const v6 = ip.toLowerCase();
    if (v6 === '::1' || v6 === '::') return true;
    if (v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe8') || v6.startsWith('fe9') || v6.startsWith('fea') || v6.startsWith('feb')) return true;
    if (v6.startsWith('::ffff:')) return isPrivateIp(v6.slice(7)); // v4-mapped
    return false;
  }
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some(p => Number.isNaN(p))) return true; // unparseable → refuse
  const [a, b] = parts;
  return a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||      // CGNAT
    (a === 169 && b === 254) ||                // link-local / cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168);
}

async function assertPublicHost(parsed: URL): Promise<void> {
  try {
    const addrs = await dnsLookup(parsed.hostname, { all: true });
    if (addrs.length === 0 || addrs.some(a => isPrivateIp(a.address))) {
      throw new Error('Private network access blocked');
    }
  } catch (e: any) {
    if (e?.message === 'Private network access blocked') throw e;
    throw new Error('Host could not be resolved');
  }
}

// SSRF-hardened outbound fetch: validates the URL AND its resolved IPs, and
// follows redirects manually so every hop is re-validated (a 302 to the cloud
// metadata service or an internal host is refused instead of followed).
async function safeOutboundFetch(target: string | URL, init: RequestInit = {}, maxRedirects = 4): Promise<Response> {
  let current = typeof target === 'string' ? checkUrlBasics(new URL(target)) : checkUrlBasics(target);
  for (let hop = 0; hop <= maxRedirects; hop++) {
    await assertPublicHost(current);
    const res = await fetch(current.toString(), { ...init, redirect: 'manual' });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) return res;
      current = checkUrlBasics(new URL(loc, current));
      continue;
    }
    return res;
  }
  throw new Error('Too many redirects');
}

const LIGHTS_ALLOWED_HOSTS = new Set(['api.meethue.com', 'developer.api.govee.com', 'api.govee.com', 'api2.govee.com']);
function validateLightsProxyUrl(rawUrl: string): URL {
  const parsed = validateProxyUrl(rawUrl);
  const isHueBridgeLocal = /^192\.168\.\d{1,3}\.\d{1,3}$/.test(parsed.hostname);
  if (!LIGHTS_ALLOWED_HOSTS.has(parsed.hostname) && !isHueBridgeLocal) {
    throw new Error(`Host '${parsed.hostname}' not allowed for lights proxy`);
  }
  return parsed;
}

function validateFediverseInstance(instance: string): void {
  if (!instance || typeof instance !== 'string') throw new Error('Instance required');
  if (!/^[a-zA-Z0-9]([a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z]{2,})+$/.test(instance)) {
    throw new Error('Invalid fediverse instance domain');
  }
  if (isPrivateHost(instance)) throw new Error('Private network access blocked');
}

async function startServer() {
  const app = express();
  const PORT = parseInt(process.env.PORT || '3000', 10);

  app.disable('x-powered-by');
  // Browser → Firebase Hosting → Cloud Run. `trust proxy = 1` made req.ip a Hosting edge address
  // (verified in Cloud Run logs), so per-IP limits were shared by many users. Trust Cloud Run's hop
  // plus Google front-end hops only; req.ip = the real client, still unspoofable via XFF.
  if (process.env.NODE_ENV === 'production') app.set('trust proxy', plajahTrustProxy);

  // One-shot local recovery when an older production service worker shadows Vite.
  // This route is intentionally explicit: normal app requests never clear auth or caches.
  if (process.env.NODE_ENV !== 'production') {
    app.get('/__dev/clear-plajah-cache', (_req, res) => {
      res.setHeader('Clear-Site-Data', '"cache", "storage"');
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      res.type('html').send(`<!doctype html><meta charset="utf-8"><title>Refreshing Plajah</title>
        <body style="background:#09090d;color:white;font:16px system-ui;padding:40px">Loading the current Plajah build…
        <script>
          (async()=>{
            try {
              if ('serviceWorker' in navigator) {
                const regs = await navigator.serviceWorker.getRegistrations();
                await Promise.all(regs.map(r => r.unregister()));
              }
              if ('caches' in window) {
                const keys = await caches.keys();
                await Promise.all(keys.map(k => caches.delete(k)));
              }
            } finally { location.replace('/?local_ocr=' + Date.now()); }
          })();
        </script></body>`);
    });
  }

  // ── Alexa skill: "Alexa, ask Chora to play <song>" ───────────────────────
  // Custom Alexa skill endpoint. Verifies Amazon's request signature, searches the
  // PUBLIC Chora catalog, and returns AudioPlayer directives so an Echo streams the
  // track (with album auto-advance). Registered before express.json() so the raw body
  // is available for signature verification. Only public published music is reachable —
  // private-library / locker / intimate tracks are NEVER exposed (legal).
  const ALEXA_SKILL_ID = process.env.ALEXA_SKILL_ID || '';

  let _choraIndex: { tracks: ChoraVoiceTrack[]; ts: number } | null = null;
  const getChoraTrackIndex = async (): Promise<ChoraVoiceTrack[]> => {
    if (_choraIndex && Date.now() - _choraIndex.ts < 60_000) return _choraIndex.tracks;
    const albums = await queryFirebase('albums', [{ field: 'type', value: 'MUSIC' }], 500);
    const out: ChoraVoiceTrack[] = [];
    for (const al of albums) {
      if (al.isIntimateOnly || al.isPublic === false) continue; // never expose intimate/unpublished
      const tracks = Array.isArray(al.tracks) ? al.tracks : [];
      tracks.forEach((t: any, idx: number) => {
        if (!t || !t.url) return;
        if (t.isPrivate || t.isLockerOnly || t.isIntimateOnly) return; // locker/private — never shareable
        const url = String(t.url);
        if (!/^https:\/\//i.test(url)) return; // Alexa AudioPlayer requires HTTPS streams
        out.push({
          id: t.id || `${al.id}_${idx}`,
          title: t.title || 'Untitled',
          artist: t.artist || al.artist || 'Unknown Artist',
          albumId: al.id || '',
          albumTitle: al.title || '',
          index: idx,
          url,
          cover: (t.albumCover || al.coverImage || '').startsWith('https') ? (t.albumCover || al.coverImage) : '',
          subType: al.subType || t.subType,
          genre: al.genre || t.genre,
        });
      });
    }
    _choraIndex = { tracks: out, ts: Date.now() };
    return out;
  };

  // Public voice-search endpoint for Alexa-hosted Skill & Google Actions
  app.get('/api/chora/voice-search', async (req: any, res: any) => {
    try {
      const { song, artist, album, genre, type, token, delta } = req.query;
      const tracks = await getChoraTrackIndex();

      if (token) {
        const d = parseInt(String(delta || '0'), 10) || 0;
        const track = getChoraTrackByToken(tracks, String(token), d);
        return res.json({ track: track || null });
      }

      const isMix = String(type || '').toLowerCase() === 'mix';
      const match = searchChora(tracks, {
        song: song ? String(song) : undefined,
        artist: artist ? String(artist) : undefined,
        album: album ? String(album) : undefined,
        genre: genre ? String(genre) : undefined,
        isMix,
      }) || (isMix ? tracks[0] : null);

      res.json({ track: match || null });
    } catch (e: any) {
      console.error('[chora/voice-search] error:', e?.message);
      res.status(500).json({ error: 'Failed to query voice search' });
    }
  });

  app.post('/api/alexa', express.raw({ type: () => true, limit: '1mb' }), async (req: any, res: any) => {
    const body: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));
    try {
      // 1. Signature (unless explicitly disabled for local dev)
      const skipAlexaSignature = process.env.ALEXA_SKIP_SIGNATURE === 'true' && !process.env.K_SERVICE && process.env.NODE_ENV !== 'production';
      if (!skipAlexaSignature) {
        const certUrl = String(req.headers['signaturecertchainurl'] || '');
        const signature = String(req.headers['signature'] || '');
        if (!certUrl || !signature || !(await verifyAlexaSignature(certUrl, signature, body))) {
          return res.status(400).json({ error: 'invalid signature' });
        }
      }
      const env = JSON.parse(body.toString('utf8'));
      // 2. Application id + timestamp freshness (replay protection)
      const appId = env?.context?.System?.application?.applicationId || env?.session?.application?.applicationId;
      if (ALEXA_SKILL_ID && appId !== ALEXA_SKILL_ID) return res.status(400).json({ error: 'wrong skill' });
      const ts = new Date(env?.request?.timestamp || 0).getTime();
      if (!ts || Math.abs(Date.now() - ts) > 150_000) return res.status(400).json({ error: 'stale request' });

      const response = await handleAlexaRequest(env, getChoraTrackIndex);
      return res.json(response);
    } catch (e: any) {
      console.error('[alexa] error:', e?.message);
      return res.json({
        version: '1.0',
        response: {
          outputSpeech: { type: 'PlainText', text: 'Sorry, Chora ran into a problem.' },
          shouldEndSession: true,
        },
      });
    }
  });

  // Cloud-generation credit packs: set where /api/gen-cloud is mounted (below); used by the webhook.
  let genCloudPackDeps: PackWebhookDeps | null = null;

  // Plajah store plans (org/Business, Film, District, storage, downloads): routes/planStore.ts. Every grant is
  // recomputed from the subscription's current state, so these handlers are safe to repeat.
  const planWebhookDeps: PlanWebhookDeps = {
    store: { get: path => fsGet(path), patch: (path, data) => fsPatch(path, data) },
    // Compare-and-set so two webhooks for the same org/person can't overwrite each other's grants.
    update: makeCasUpdate({ getVersioned: fsGetVersioned, commit: w => fsCommit([w]) }),
    retrieveSubscription: id => getStripe().subscriptions.retrieve(id) as any,
    retrieveSession: id => getStripe().checkout.sessions.retrieve(id) as any,
    cancelDuplicate: async subId => {
      const stripe = getStripe();
      const sub: any = await stripe.subscriptions.retrieve(subId, { expand: ['latest_invoice'] });
      if (!['canceled', 'incomplete_expired'].includes(String(sub.status))) await stripe.subscriptions.cancel(subId);
      const pi = idOf(sub.latest_invoice?.payment_intent);
      if (pi) await stripe.refunds.create({ payment_intent: pi, metadata: { type: 'plan_catalog_duplicate', subscriptionId: subId } }, { idempotencyKey: `plan_dup_refund_${subId}` });
    },
    sessionForPaymentIntent: async pi => (await getStripe().checkout.sessions.list({ payment_intent: pi, limit: 1 })).data[0] as any || null,
    subscriptionForCharge: async chargeId => {
      const c: any = await getStripe().charges.retrieve(chargeId, { expand: ['invoice'] });
      return idOf(c.invoice?.subscription) || null;
    },
    cancelSubscription: async subId => { await getStripe().subscriptions.cancel(subId); },
    alert: async (id, data) => { await fsSet(`planStoreAlerts/${id}`, { ...data, createdAt: Date.now(), resolved: false }); },
    now: () => Date.now(),
  };

  // ── Stripe Webhook — MUST be raw body BEFORE express.json() ──────────────
  app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
    const sig = req.headers['stripe-signature'] as string;
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret || secret.startsWith('whsec_YOUR')) {
      return res.status(500).json({ error: 'Webhook secret not configured' });
    }

    let event: any;
    try {
      const stripe = getStripe();
      event = stripe.webhooks.constructEvent(req.body, sig, secret);
    } catch (err: any) {
      console.error('Stripe webhook error:', err.message);
      return res.status(400).send(`Webhook Error: ${err.message}`);
    }

    const now = Date.now();
    // Money we couldn't record: answer non-2xx so Stripe sends the event again.
    let needsRedelivery = false;

    try {
      switch (event.type) {
        case 'checkout.session.completed': {
          const session = event.data.object;
          const meta = session.metadata || {};
          const subId = session.subscription;
          const custId = session.customer;
          const mode = session.mode;

          // The money is recorded first and is safe to repeat, so nothing below can lose it. Refunds and
          // disputes find rows by payment intent, which a subscription checkout only exposes on its invoice.
          try {
            const paymentIntentId = idOf(session.payment_intent)
              || (session.invoice ? idOf((await getStripe().invoices.retrieve(idOf(session.invoice))).payment_intent) || '' : '');
            if (!(await recordCreatorSale({ saleId: `cs_${session.id}`, meta, grossCents: session.amount_total, paymentIntentId }))) needsRedelivery = true;
          } catch (e: any) {
            console.error('[Payouts] sale not recorded:', session.id, e?.message || e);
            needsRedelivery = true;
          }

          // Cloud-generation credit packs: idempotent per session, so this runs before the fulfilment gate
          // and a failed grant is retried by Stripe (services/genCloud/packs.ts).
          if (meta.type === 'gencloud_pack') {
            try {
              if (!genCloudPackDeps) throw new Error('gen-cloud not mounted');
              await onPackCheckoutCompleted(session, genCloudPackDeps);
            } catch (e: any) { console.error('[genCloud] pack not granted:', session.id, e?.message || e); needsRedelivery = true; }
          }

          // Store plans: org/Business, Film, District, storage add-ons, downloads top-ups (idempotent).
          if (meta.type === 'plan_catalog') {
            try { await onPlanCatalogCheckout(session, planWebhookDeps); }
            catch (e: any) { console.error('[planStore] not granted:', session.id, e?.message || e); needsRedelivery = true; }
          }

          // Tickets, pledges, points and the rest below aren't safe to repeat, so a resent event skips them.
          const fulfilment = await firestoreCreateOnce('stripeSessionsFulfilled', session.id, { at: now, type: meta.type || '' });
          if (fulfilment === 'error') needsRedelivery = true;
          if (fulfilment !== 'created') break;

          if (mode === 'subscription' && meta.type === 'plajahplus') {
            const stripe = getStripe();
            const sub = await stripe.subscriptions.retrieve(subId);
            const subPrice = sub.items.data[0]?.price;
            // Catalog prices by lookup key; legacy Spark/Glow/Nova prices (kept for existing members) by env id.
            const catalogHit = itemForLookupKey(subPrice?.lookup_key ?? undefined);
            const tier = String(tierForPrice({ id: subPrice?.id, lookup_key: subPrice?.lookup_key }, process.env) ?? (catalogHit ? 3 : Number(meta.tier) || 1));
            const planId = catalogHit?.item.planId || ({ '1': 'spark', '2': 'glow', '3': 'nova' } as Record<string, string>)[tier] || 'spark';

            const docId = `${meta.uid}_${subId}`;
            await firestoreWrite('plajahPlusSubscriptions', docId, {
              id: docId,
              subscriberId: meta.uid,
              stripeSubscriptionId: subId,
              stripeCustomerId: custId,
              tier: parseInt(tier),
              planId,
              billingInterval: subPrice?.recurring?.interval || 'month',
              status: 'active',
              isMorph: meta.isMorph === 'true',
              boundCreatorId: meta.boundCreatorId || '',
              morphCreatorIds: meta.morphCreatorIds || '',
              morphMode: meta.morphMode || 'SPLIT',
              currentPeriodEnd: sub.current_period_end * 1000,
              cancelAtPeriodEnd: false,
              storageLimitGb: TIER_STORAGE[tier] ?? 100,
              monthlyPoints: TIER_POINTS[tier] ?? 100,
              createdAt: now,
              updatedAt: now,
            });

            // Grant monthly points
            const userDoc = await fetchFirebaseDoc('users', meta.uid);
            if (userDoc?.fields) {
              const currentPoints = parseInt(userDoc.fields.points?.integerValue ?? '0');
              await firestoreWrite('users', meta.uid, { points: currentPoints + (TIER_POINTS[tier] ?? 100), updatedAt: now });
            }
          }

          // Plajah+ for an organization or business: the row is keyed by the entity, so its shop sells at 0%.
          if (mode === 'subscription' && meta.type === 'plajahplus_entity' && meta.subscriberKey && subId) {
            const sub = await getStripe().subscriptions.retrieve(subId);
            const docId = `${String(meta.subscriberKey).replace(/[^A-Za-z0-9_-]/g, '_')}_${subId}`;
            await firestoreWrite('plajahPlusSubscriptions', docId, {
              id: docId,
              subscriberId: String(meta.subscriberKey),
              subscriberKind: meta.kind === 'ORG' ? 'ORG' : 'BUSINESS',
              entityId: String(meta.entityId || ''),
              purchasedBy: String(meta.uid || ''),
              stripeSubscriptionId: subId,
              stripeCustomerId: custId || '',
              tier: 0,
              status: String(sub.status || 'active'),
              currentPeriodEnd: (subPeriodEnd(sub) || 0) * 1000,
              cancelAtPeriodEnd: !!sub.cancel_at_period_end,
              createdAt: now,
              updatedAt: now,
            });
          }

          if (mode === 'payment' && meta.type === 'adpackage') {
            const packageBoost: Record<string, number> = { BASIC: 1.5, FEATURED: 2.5, PREMIUM: 4.0, MAXIMUM: 6.0 };
            const packageDays: Record<string, number> = { BASIC: 7, FEATURED: 14, PREMIUM: 21, MAXIMUM: 30 };
            const pType = meta.packageType || 'BASIC';
            const expiresAt = now + (packageDays[pType] ?? 7) * 86_400_000;
            await firestoreCreate('adPackages', {
              userId: meta.uid,
              packageType: pType,
              price: parseFloat(meta.price || '4.99'),
              durationDays: packageDays[pType] ?? 7,
              boostMultiplier: packageBoost[pType] ?? 1.5,
              contentId: meta.contentId || '',
              contentType: meta.contentType || '',
              stripePaymentIntentId: session.payment_intent || '',
              isActive: true,
              expiresAt,
              createdAt: now,
            });
          }

          // Off-platform promotion: paid, so queue it for the team to schedule (was charged, never recorded).
          if (mode === 'payment' && meta.type === 'offplatform') {
            await firestoreCreateOnce('offPlatformPromotions', `cs_${session.id}`, {
              userId: meta.uid, tier: meta.tier || 'STANDARD', price: parseFloat(meta.price || '0'),
              stripePaymentIntentId: (session.payment_intent as string) || '',
              status: 'PAID_AWAITING_SCHEDULING', createdAt: now,
            });
          }

          // Artist Services plan paid: activate it server-side (the tab reads it back on load).
          if (meta.type === 'artist_services' && meta.uid) {
            const monthly = meta.plan === 'MONTHLY';
            await firestoreWrite('artistServicesSubscriptions', meta.uid, {
              uid: meta.uid, plan: monthly ? 'MONTHLY' : 'PER_EVENT', status: 'ACTIVE',
              stripeSubscriptionId: monthly ? String(session.subscription || '') : '',
              monthlyFeeCents: 499, perEventFeeCents: 2999,
              currentPeriodEnd: monthly ? now + 30 * 86_400_000 : 0,
              paidAt: now,
            });
          }

          // Plajah+ rebind fee paid: move the subscription to the new creator.
          if (mode === 'payment' && meta.type === 'rebind' && meta.uid && meta.subscriptionId && meta.newCreatorId) {
            // Renewals must follow the binding, so the Stripe subscription moves first.
            try {
              const stripe = getStripe();
              const sub = await stripe.subscriptions.retrieve(meta.subscriptionId);
              const gross = Number(sub.items?.data?.[0]?.price?.unit_amount) || 0;
              const route = await saleRouteFor(meta.newCreatorId, 'plajahplus');
              if (route.ok === false) {
                // The new creator stopped being payable after checkout, so the fee bought nothing.
                console.error('[Plajah+] rebind refused, refunding fee:', meta.subscriptionId, route.error);
                await stripe.refunds.create({ payment_intent: idOf(session.payment_intent), metadata: { type: 'rebind_refused' } }, { idempotencyKey: `rebind_refund_${session.id}` });
              } else {
                const routing = subscriptionRouting(route, gross, plajahPlusBreakdown(gross, Number(sub.metadata?.tier) || 1));
                await stripe.subscriptions.update(meta.subscriptionId, {
                  metadata: { ...sub.metadata, boundCreatorId: meta.newCreatorId, isMorph: 'false', route: route.route },
                  ...(route.route === 'direct' ? routing : { transfer_data: '', application_fee_percent: '' }),
                });
                await firestoreWrite('plajahPlusSubscriptions', `${meta.uid}_${meta.subscriptionId}`, {
                  boundCreatorId: meta.newCreatorId, isMorph: false, updatedAt: now,
                });
              }
            } catch (e: any) {
              console.error('[Plajah+] rebind failed:', meta.subscriptionId, e?.message || e);
              needsRedelivery = true;
            }
          }

          if (mode === 'payment' && meta.type === 'seedraiser_pledge') {
            await firestoreCreate('seedRaiserPledges', {
              campaignId: meta.campaignId,
              backerId: meta.uid,
              backerName: meta.backerName || 'Backer',
              amount: parseFloat(meta.amount || '0'),
              rewardId: meta.rewardId || '',
              stripePaymentIntentId: session.payment_intent || '',
              status: 'COMPLETED',
              isAnonymous: meta.isAnonymous === 'true',
              message: meta.message || '',
              createdAt: now,
            });
          }

          // ── Sanctuary: recurring tier membership ──────────────────────────────
          if (mode === 'subscription' && meta.type === 'sanctuary_membership') {
            const subId = (session.subscription as string) || '';
            let renewsAt = now + (meta.billingCycle === 'ANNUAL' ? 365 : 30) * 86_400_000;
            try {
              const sub = subId ? await getStripe().subscriptions.retrieve(subId) : null;
              if (sub?.current_period_end) renewsAt = sub.current_period_end * 1000;
            } catch {}
            // Deterministic id (one active membership per creator↔member) so a
            // renewal/upgrade overwrites rather than duplicates.
            await firestoreWrite('sanctuaryMemberships', `${meta.creatorId}_${meta.uid}`, {
              id: `${meta.creatorId}_${meta.uid}`,
              tierId: meta.tierId || '',
              tierName: meta.tierName || '',
              tierColor: meta.tierColor || '#C9A55C',
              creatorId: meta.creatorId || '',
              memberId: meta.uid || '',
              memberName: '',
              billingCycle: meta.billingCycle || 'MONTHLY',
              status: 'ACTIVE',
              startedAt: now,
              renewsAt,
              stripeSubscriptionId: subId,
            });
          }

          // ── Sanctuary: one-time à la carte unlock ─────────────────────────────
          if (mode === 'payment' && meta.type === 'sanctuary_unlock') {
            await firestoreCreate('sanctuaryPurchases', {
              sanctuaryId: meta.creatorId || '',
              buyerId: meta.uid || '',
              itemId: meta.itemId || '',
              itemType: meta.itemType || 'CONTENT',
              amount: parseFloat(meta.price || '0'),
              stripePaymentIntentId: (session.payment_intent as string) || '',
              purchasedAt: now,
            });
            // The marker firestore.rules check: this buyer may open this one gated item.
            if (meta.uid && meta.itemId) await firestoreWrite('sanctuaryUnlocks', `${meta.uid}_${meta.itemId}`, { uid: meta.uid, itemId: meta.itemId, sanctuaryId: meta.creatorId || '', at: now });
          }

          // ── Print-on-demand order paid: record earning + send the print job (idempotent) ──
          if (mode === 'payment' && meta.type === 'pod_print_order') {
            try { await fulfillPodOrderFromStripe(session); } catch (e: any) { console.error('[pod] fulfil failed', e?.message || e); }
          }

          // ── Sponsored / gift copies paid: open the pool (codes, recipient notices, ledger) ──
          if (mode === 'payment' && meta.type === 'copy_pool' && meta.poolId) {
            await activateCopyPool(String(meta.poolId), { sendEmail: resendEmail }, process.env.VITE_APP_URL || 'https://plajah.com', String(session.payment_intent || ''), session.amount_total || 0)
              .catch((e: any) => console.error('[copies] activation failed', meta.poolId, e?.message || e));
          }

          // ── Content purchase: mint the "own it forever" license ───────────────
          // Films (Taleo) + books (Lorea). Server-only mint after a real charge —
          // the client can never self-grant (contentLicenses is read-only in rules).
          // Idempotent: deterministic id `${kind}_${contentId}` + merge write, so a
          // re-fired webhook updates rather than duplicates. Shape mirrors
          // services/contentLicense.ts buildContentLicense() exactly.
          if (mode === 'payment' && meta.type === 'content_purchase' && meta.kind && meta.contentId) {
            const buyerUid = meta.uid || '';
            const kind = meta.kind;                 // 'film' | 'book'
            const contentId = meta.contentId;
            const grant = meta.grant || 'PURCHASE';
            const delivery = meta.delivery === 'PLAJAH_ONLY' ? 'PLAJAH_ONLY' : 'DOWNLOAD_OPEN';
            const wantsWatermark = meta.watermark !== 'false';
            const rentalHrs = parseInt(meta.rentalWindowHrs || '0', 10) || 0;
            // Deterministic forensic stamp — MUST match contentLicense.watermarkTagFor.
            const wm = (() => {
              let h = 0; const s = `${buyerUid}:${contentId}`;
              for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
              return `PLJ-${(h >>> 0).toString(36).toUpperCase().padStart(7, '0')}`;
            })();
            const licenseDoc: Record<string, any> = {
              id: `${kind}_${contentId}`,
              kind, contentId,
              title: meta.title || '',
              buyerUid,
              issuerDid: `plajah:${meta.creatorUid || ''}`,   // real DID under OCME
              subjectDid: `plajah:${buyerUid}`,               // real DID under OCME
              grant,
              delivery,
              priceCents: session.amount_total || Math.round(parseFloat(meta.price || '0') * 100),
              currency: (session.currency || 'usd').toUpperCase(),
              paymentRef: (session.payment_intent as string) || '',
              issuedAt: now,
              proof: null,
              placeholder: true,   // plajah:<uid> placeholders until OCME DIDs land
            };
            if (grant === 'RENTAL' && rentalHrs > 0) licenseDoc.expiresAt = now + rentalHrs * 3600_000;
            if (delivery === 'DOWNLOAD_OPEN' && wantsWatermark) licenseDoc.watermarkTag = wm;
            const licPath = `users/${buyerUid}/contentLicenses`, licId = `${kind}_${contentId}`;
            const upgradeEdition = parseInt(meta.upgradeEdition || '0', 10) || 0;
            // Each Checkout session is ledgered once, however often Stripe re-sends the event.
            const firstDelivery = (await firestoreCreateOnce('ledgerReceipts', `cs_${session.id}`, { at: now, kind, contentId })) === 'created';
            if (kind === 'book' && upgradeEdition) {
              // Paid edition upgrade: add the edition to the licence the buyer already holds.
              const cur = await firestoreGetDeep(licPath, licId);
              const editions = [...new Set([...(Array.isArray(cur?.editions) && cur!.editions.length ? cur!.editions : [1]), upgradeEdition])].sort((a, b) => a - b);
              await firestorePatchDeep(licPath, licId, { editions, upgradedAt: now });
              if (firstDelivery) await appendLedger({ event: 'EDITION_UPGRADE', workKind: 'book', workId: contentId, at: now, subjectUid: buyerUid, licenseId: licId, edition: upgradeEdition, editions, paymentRef: licenseDoc.paymentRef, priceCents: licenseDoc.priceCents, currency: licenseDoc.currency });
            } else {
              if (kind === 'book') {
                // The licence covers the edition on sale now; the newest version is "the version you bought".
                const b = await firestoreGetDeep('albums', contentId);
                const registry = readEditionRegistry(b?.bookEditions);
                const stamps: BookVersionStamp[] = b?.bookTela?.enabled && Array.isArray(b.bookTela.versions) && b.bookTela.versions.length
                  ? b.bookTela.versions : Array.isArray(b?.bookVersions) ? b!.bookVersions : [];
                const latest = stamps.filter(v => editionOf(v) === registry.current).sort((x, y) => y.createdAt - x.createdAt)[0];
                licenseDoc.editions = [registry.current];
                if (latest) licenseDoc.versionAtPurchase = latest.versionId;
              }
              await firestorePatchDeep(licPath, licId, licenseDoc);
              if (firstDelivery) await appendLedger({ event: 'MINT', workKind: kind, workId: contentId, at: now, subjectUid: buyerUid, actorUid: meta.creatorUid || undefined, licenseId: licId, editions: licenseDoc.editions, versionId: licenseDoc.versionAtPurchase, paymentRef: licenseDoc.paymentRef, priceCents: licenseDoc.priceCents, currency: licenseDoc.currency, note: grant !== 'PURCHASE' ? grant : undefined });
            }
            // TODO(ocme): also POST this as a VC to OCME's registry + emit a settlement
            // receipt carrying paymentRef (buyer identity must NOT cross). See the
            // plajah-payments-direction + plajah-ocme-integration memos.
          }

          // ── Music purchase → the buyer's private locker ───────────────────────
          // A bought album/track is added to personal_tracks (owner-only, never shareable) so it plays
          // from My Library on every device. Copies point at the same audio URL; deterministic ids make
          // a re-fired webhook idempotent.
          if (mode === 'payment' && meta.type === 'content_purchase' && (meta.kind === 'album' || meta.kind === 'track') && meta.contentId && meta.uid) {
            try {
              const albumId = String(meta.contentId).split('__')[0];
              const onlyTrack = meta.kind === 'track' ? String(meta.contentId).split('__')[1] : '';
              const adoc = await fetchFirebaseDoc('albums', albumId);
              const f = adoc?.fields;
              if (f) {
                const str = (v: any) => v?.stringValue || '';
                const num = (v: any) => v?.doubleValue !== undefined ? Number(v.doubleValue) : v?.integerValue !== undefined ? Number(v.integerValue) : 0;
                const albumTitle = str(f.title), albumArtist = str(f.artist), albumCover = str(f.coverImage);
                const trs = (f.tracks?.arrayValue?.values || []).map((v: any) => v.mapValue?.fields).filter(Boolean);
                let n = 0;
                for (const t of trs) {
                  const tid = str(t.id);
                  if (!tid || (onlyTrack && tid !== onlyTrack) || !str(t.url)) continue;
                  n++;
                  await firestoreWrite('personal_tracks', `ptrack_buy_${albumId}_${tid}`.slice(0, 120), {
                    id: `ptrack_buy_${albumId}_${tid}`.slice(0, 120),
                    ownerId: meta.uid,
                    rightsOwnerId: meta.uid,
                    isPersonalMedia: true,
                    isGlobalArchive: false,
                    purchased: true,
                    purchasedFromAlbumId: albumId,
                    purchasedFromTrackId: tid,
                    title: str(t.title) || albumTitle,
                    artist: str(t.artist) || albumArtist,
                    url: str(t.url),
                    albumId: `purchase_${albumId}`,
                    albumTitle,
                    albumCover,
                    trackNo: num(t.trackNo) || n,
                    timestamp: now,
                  });
                }
              }
            } catch (e: any) { console.error('[Stripe] locker add for music purchase failed:', e?.message); }
          }

          // ── Sanctuary: one-time campaign pledge ───────────────────────────────
          // Recorded as its own doc; the campaign's raised/backer totals are summed
          // from these client-side (firestoreWrite can't safely mutate the nested
          // campaign map without clobbering the sanctuary identity doc).
          if (mode === 'payment' && meta.type === 'fast_slot_pledge') {
            await fastVotePledgeHook?.(session);
          }
          if (mode === 'payment' && meta.type === 'sanctuary_pledge') {
            await firestoreCreate('sanctuaryPledges', {
              sanctuaryId: meta.sanctuaryId || '',
              backerId: meta.uid || '',
              amount: parseFloat(meta.amount || '0'),
              kind: meta.kind || 'PROJECT',
              platformFeeCents: parseInt(meta.platformFeeCents || '0'),
              stripePaymentIntentId: (session.payment_intent as string) || '',
              createdAt: now,
            });
            // Rows are private to the backer and creator; the public banner reads this total.
            if (meta.sanctuaryId) {
              const rows = await queryFirebase('sanctuaryPledges', [{ field: 'sanctuaryId', value: meta.sanctuaryId }], 5000).catch(() => []);
              const amounts = rows.map((r: any) => Number(r?.amount) || 0);
              await firestoreWrite('sanctuaryPledgeTotals', meta.sanctuaryId, { raised: amounts.reduce((a: number, b: number) => a + b, 0), backers: rows.length, updatedAt: now });
            }
          }

          // ── Artist gift: ledger row for the gifter's receipt and the artist's thank-you list ──
          if (mode === 'payment' && meta.type === 'artist_gift') {
            await firestoreCreate('artistGifts', {
              fromUid: meta.uid || '',
              toUid: meta.creatorUid || '',
              albumId: meta.albumId || '',
              title: meta.title || '',
              amount: parseFloat(meta.amount || '0'),
              stripePaymentIntentId: (session.payment_intent as string) || '',
              createdAt: now,
            });
          }

          // ── Creator course enrollment: server-only grant after a real charge ─────────────
          // The client can no longer self-enroll in a paid course (firestore.rules), so this is the
          // ONLY path in. Idempotent: the claim doc is deterministic, and arrayUnion never duplicates.
          if (mode === 'payment' && meta.type === 'course_enrollment' && meta.courseId && meta.uid) {
            if (session.payment_status === 'paid') {
              await firestoreCreateOnce('courseEnrollments', `${meta.courseId}_${meta.uid}`, {
                courseId: meta.courseId, uid: meta.uid, ownerUid: meta.ownerUid || '',
                amountCents: session.amount_total || 0, currency: (session.currency || 'usd').toUpperCase(),
                platformFeeCents: parseInt(meta.platformFeeCents || '0', 10) || 0,
                stripePaymentIntentId: (session.payment_intent as string) || '', createdAt: now,
              });
              // This handler swallows errors and always answers 200 (Stripe will NOT retry), so retry here.
              // If it still fails, the paid claim doc remains and /api/courses/enrollment-status
              // completes the enrollment the next time the learner opens the course.
              await enrollPaidLearner(meta.courseId, meta.uid, now);
            }
          }

          // ── Evite gifts: Stripe Checkout straight to the host, no platform cut (services/evite/eviteServer.ts) ──
          if (meta.type === 'evite_gift') await recordEviteGift({ firestoreCreateOnce }, session);
          // Creator theme sale: destination charge with the 5% application fee (NOT a CREATOR_PAYMENT_TYPES payout).
          if (meta.type === 'evite_theme' && eviteThemeDeps) await recordThemePurchase(eviteThemeDeps, session);
          if (meta.type === 'evite_print') await fulfillEvitePrint({ firestoreRead, firestoreWrite, firestoreCreateOnce, gelato: evitePrintGelato } as any, session);

          // ── Church giving (one-time or recurring) ─────────────────────────────
          if (meta.type === 'church_donation') {
            await firestoreCreate('donations', {
              fromId: meta.uid,
              fromName: '',
              toId: meta.churchId,
              churchId: meta.churchId,
              fund: meta.fund || 'General',
              amount: parseFloat(meta.amount || '0'),
              recurring: meta.recurring === 'true' || mode === 'subscription',
              message: meta.message || '',
              stripePaymentIntentId: session.payment_intent || '',
              stripeSubscriptionId: session.subscription || '',
              timestamp: now,
            });
            // Elevate: also land it in the ChMS ledger + books (one-time here; monthly via invoice.paid).
            await handleChurchSessionPaid(session).catch((e: any) => console.error('[Elevate] gift ledger write failed:', e?.message));
            if (meta.attribution) await applyAttribution(giftAttributionDeps, {
              sessionId: session.id, attribution: meta.attribution, orgId: meta.churchId, uid: meta.uid, amount: parseFloat(meta.amount || '0'),
              name: session.customer_details?.name || undefined, message: meta.message || '',
            }).catch((e: any) => console.error('[Elevate] gift attribution failed:', e?.message));
          }

          // ── Event ticket fulfillment ──────────────────────────────────────────
          if (mode === 'payment' && meta.type === 'event_ticket' && meta.eventId) {
            const orderNum = `PLJ-${Date.now().toString(36).toUpperCase().slice(-8)}`;
            const ticketId = `tkt_${meta.eventId.slice(-6)}_${Date.now().toString(36)}`;
            await firestoreCreate('eventTickets', {
              id: ticketId,
              eventId: meta.eventId,
              eventTitle: meta.eventId,
              tierId: meta.tierId || '',
              tierName: meta.tierName || '',
              tierColor: meta.tierColor || '#a78bfa',
              holderName: meta.holderName || '',
              holderEmail: meta.holderEmail || '',
              holderUid: meta.uid || '',
              orderNumber: orderNum,
              quantity: parseInt(meta.quantity || '1'),
              totalPriceCents: parseInt(meta.subtotal || String(session.amount_total || 0)),
              status: 'VALID',
              physicalRequested: meta.physicalRequested === 'true',
              customPackagingRequested: meta.customPackagingRequested === 'true',
              shippingAddress: meta.shippingAddress || '',
              stripePaymentIntentId: session.payment_intent || '',
              packages: meta.packages || '[]',
              createdAt: now,
            });
            // Increment tier sold count in event
            try {
              const evDoc = await fetchFirebaseDoc('plajahEvents', meta.eventId);
              if (evDoc?.fields) {
                const tiers = JSON.parse(evDoc.fields.tiers?.stringValue ?? '[]');
                const tierIdx = tiers.findIndex((t: any) => t.id === meta.tierId);
                if (tierIdx >= 0) { tiers[tierIdx].sold = (tiers[tierIdx].sold || 0) + parseInt(meta.quantity || '1'); }
                const totalSold = parseInt(evDoc.fields.totalSold?.integerValue ?? '0') + parseInt(meta.quantity || '1');
                await firestoreWrite('plajahEvents', meta.eventId, { tiers: JSON.stringify(tiers), totalSold, updatedAt: now });
              }
            } catch {}
          }

          // ── Music sync-license grant (per-project) ────────────────────────────
          // Destination charge already routed the fee to the musician; here we
          // record the GRANT (clears the track for that edit) + one earning for the
          // dashboard. Not in CREATOR_PAYMENT_TYPES, so the generic split path skips
          // it (no double transfer).
          if (mode === 'payment' && meta.type === 'sync_license') {
            const feeCents = parseInt(meta.feeCents || String(session.amount_total || 0), 10) || 0;
            const syncFees = feesFromMeta(meta) ?? saleBreakdown(feeCents, false);
            const platformFeeCents = syncFees.platformFeeCents;
            const syncNetCents = feeCents - syncFees.applicationFeeCents;
            const grantId = `syncgrant_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
            await firestoreWrite('syncLicenseGrants', grantId, {
              id: grantId,
              buyerUid: meta.buyerUid || meta.uid || '',
              editId: meta.editId || '',
              editTitle: meta.editTitle || '',
              trackId: meta.trackId || '',
              albumId: meta.albumId || '',
              trackTitle: meta.trackTitle || '',
              rightsOwnerUid: meta.rightsOwnerUid || '',
              feeCents,
              stripePaymentIntentId: (session.payment_intent as string) || '',
              status: 'granted',
              createdAt: now,
            });
            if (meta.rightsOwnerUid && feeCents > 0) {
              await firestoreCreate('creatorEarnings', {
                creatorUid: meta.rightsOwnerUid,
                payerUid: meta.buyerUid || meta.uid || '',
                category: 'sync_license',
                albumId: meta.albumId || '',
                grossCents: feeCents,
                platformFeeCents,
                netCents: syncNetCents,
                creatorNetCents: syncNetCents,
                splits: '[]',
                title: `Sync license: ${meta.trackTitle || 'track'}${meta.editTitle ? ` — ${meta.editTitle}` : ''}`,
                stripePaymentIntentId: (session.payment_intent as string) || '',
                status: 'paid_direct',
                timestamp: now,
              });
            }
          }

          // ── Store order paid → confirm it + decrement stock (idempotent + atomic) ──
          // The stockMoves ledger doc id is deterministic per (order, line), so even if Stripe retries
          // the webhook (or a crash lands between confirm and decrement) stock can never double-drop.
          if (mode === 'payment' && meta.type === 'store_order' && meta.orderId) {
            const order = await firestoreRead('storeOrders', meta.orderId);
            if (order) {
              if (order.status !== 'CONFIRMED') {   // webhooks can fire more than once — only confirm once
                const ship = (session as any).shipping_details || (session as any).collected_information?.shipping_details;
                const addr = ship?.address;
                await firestoreWrite('storeOrders', meta.orderId, {
                  status: 'CONFIRMED', paidAt: now,
                  stripePaymentIntentId: (session.payment_intent as string) || '',
                  totalCents: Number(session.amount_total) || 0,
                  ...(session.customer_details?.email ? { customerEmail: String(session.customer_details.email) } : {}),
                  ...(addr ? {
                    shipName: String(ship?.name || ''), shipLine1: String(addr.line1 || ''), shipLine2: String(addr.line2 || ''),
                    shipCity: String(addr.city || ''), shipState: String(addr.state || ''), shipPostal: String(addr.postal_code || ''), shipCountry: String(addr.country || ''),
                  } : {}),
                });
                // Rewards ride the same once-only confirm: loyalty points at this shop (same 1 pt per $1 as the
                // register), a per-shop order count, and the shopper achievements. Never blocks the order.
                const buyer = String(order.customerUid || order.buyerId || '');
                const shop = String(order.businessUid || order.sellerId || meta.businessUid || '');
                if (buyer && buyer !== 'guest' && !order.guest && shop && buyer !== shop) {   // guests have no account to reward
                  try {
                    const earned = Math.floor((Number(session.amount_total) || 0) / 100) * 1; // = LOYALTY_PTS_PER_DOLLAR at the register
                    await firestoreIncrement(`businesses/${shop}/loyalty/${buyer}`, { points: earned, onlineOrders: 1, spentCents: Number(session.amount_total) || 0 }, { customerUid: buyer, businessUid: shop, updatedAt: now });
                    await firestoreWrite('storeOrders', meta.orderId, { loyaltyPointsEarned: earned });
                    const unlock = (trigger: string) => firestoreCreateOnce('userAchievements', `${buyer}__${trigger}`, { userId: buyer, achievementId: trigger, unlockedAt: now, isNew: true, timestamp: now });
                    await unlock('FIRST_STORE_PURCHASE');
                    const card = await firestoreRead(`businesses/${shop}/loyalty`, buyer).catch(() => null);
                    if (Number(card?.onlineOrders) >= 3) await unlock('LOYAL_SHOPPER');
                  } catch (e: any) { console.error('[store] rewards failed', e?.message || e); }
                }
              }
              if (order.giftCardsPending) { try { await issueOnlineGiftCards(String(meta.orderId), order); } catch (e: any) { console.error('[store] online gift cards failed', e?.message || e); } }
              try {
                const lines = JSON.parse(order.items || '[]');
                const sid = String(order.businessUid || order.sellerId || meta.businessUid || '');
                const oversold = await applyStockSale(lines, { orderId: meta.orderId, sellerId: sid, reason: 'SALE' });
                if (oversold) {
                  // Paid for stock that was gone (two buyers, last unit). Flag it loudly for the seller.
                  await firestoreWrite('storeOrders', meta.orderId, { oversold: true });
                  if (sid) await firestoreCreate('notifications', { userId: sid, senderId: 'plajah-store', senderName: 'Plajah Store', senderPhoto: '', type: 'SYSTEM', title: 'Oversold order needs attention', message: 'A customer paid for an item that had just run out. Restock it or refund the order.', link: 'BUSINESS_DASHBOARD', targetId: meta.orderId, isRead: false, timestamp: Date.now() }).catch(() => {});
                }
              } catch { /* items unparseable — order stays confirmed, stock just not adjusted */ }
            }
          }

          // ── Fan club: a paid subscription grants the membership (deterministic id = idempotent) ──
          if (mode === 'subscription' && meta.type === 'club_membership' && meta.clubId && meta.uid) {
            const memId = `${meta.clubId}_${meta.uid}`;
            const fresh = await firestoreCreateOnce('clubMemberships', memId, {
              id: memId, clubId: meta.clubId, userId: meta.uid, role: 'MEMBER', status: 'ACTIVE',
              displayName: 'Member', photoUrl: '', joinedAt: now, paid: true,
              stripeSubscriptionId: (session.subscription as string) || '', billingInterval: meta.interval || 'month',
            });
            await firestoreWrite('clubMemberIndex', memId, { clubId: meta.clubId, userId: meta.uid, at: now });
            if (fresh === 'created') {
              const club = await firestoreRead('clubs', meta.clubId);
              if (club) await firestoreWrite('clubs', meta.clubId, { memberCount: (Number(club.memberCount) || 0) + 1 });
            }
          }

          break;
        }

        case 'customer.subscription.updated': {
          const sub = event.data.object;
          await syncSanctuarySubscription(sub, false).catch((e: any) => console.error('[Sanctuary] sub.updated failed:', e?.message));
          await syncPlajahPlusSubscription(sub, false);
          await onPlanCatalogSubscription(sub, planWebhookDeps).catch((e: any) => { console.error('[planStore] sub.updated failed:', sub.id, e?.message || e); needsRedelivery = true; });
          break;
        }

        case 'customer.subscription.deleted': {
          const sub = event.data.object;
          await syncSanctuarySubscription(sub, true).catch((e: any) => console.error('[Sanctuary] sub.deleted failed:', e?.message));
          await syncPlajahPlusSubscription(sub, true);
          await onPlanCatalogSubscription(sub, planWebhookDeps).catch((e: any) => { console.error('[planStore] sub.deleted failed:', sub.id, e?.message || e); needsRedelivery = true; });
          console.log('Subscription cancelled:', sub.id);
          break;
        }

        case 'invoice.payment_failed': {
          const invoice = event.data.object;
          console.warn('Payment failed for subscription:', invoiceSubscriptionId(invoice));
          break;
        }

        // ── Elevate: church giving → ledger/books (all idempotent; never throw the webhook) ──
        case 'invoice.paid': {
          await handleChurchInvoicePaid(event.data.object).catch((e: any) => console.error('[Elevate] invoice.paid failed:', e?.message));
          if (!(await recordSubscriptionRenewal(event.data.object))) needsRedelivery = true;
          break;
        }
        case 'charge.refunded': {
          await applyChargeRefund(event.data.object, false).catch((e: any) => console.error('[Elevate] charge.refunded failed:', e?.message));
          await revokeContentPurchase(event.data.object).catch((e: any) => console.error('[Content] refund revoke failed:', e?.message));
          await syncStoreRefund(event.data.object).catch((e: any) => console.error('[Store] refund sync failed:', e?.message));
          if (genCloudPackDeps) await onPackChargeRefunded(event.data.object, genCloudPackDeps).catch((e: any) => { console.error('[genCloud] refund revoke failed:', e?.message || e); needsRedelivery = true; });
          await onPlanCatalogRefund(event.data.object, planWebhookDeps).catch((e: any) => { console.error('[planStore] refund revoke failed:', e?.message || e); needsRedelivery = true; });
          await creatorPayouts.applyRefund(idOf(event.data.object.payment_intent) || '', Number(event.data.object.amount_refunded) || 0, Number(event.data.object.amount) || 0)
            .catch((e: any) => { console.error('[Payouts] refund failed:', e?.message || e); needsRedelivery = true; });
          break;
        }
        case 'charge.dispute.created':
        case 'charge.dispute.closed': {
          await applyDispute(event.data.object, event.type.endsWith('created') ? 'created' : 'closed').catch((e: any) => console.error('[Elevate] dispute failed:', e?.message));
          try {
            const dispute = event.data.object;
            const charge = await getStripe().charges.retrieve(idOf(dispute.charge));
            // A loss takes back the disputed money on top of anything already refunded.
            const lostCents = (Number(charge.amount_refunded) || 0) + (Number(dispute.amount) || 0);
            await creatorPayouts.applyDispute(idOf(charge.payment_intent) || '', String(dispute.status), lostCents, Number(charge.amount) || 0);
            // Store plans: a disputed top-up is taken back; a disputed subscription payment cancels that plan.
            if (event.type.endsWith('created')) await onPlanCatalogRefund(charge, planWebhookDeps, true);
          } catch (e: any) { console.error('[Payouts] dispute failed:', e?.message || e); needsRedelivery = true; }
          break;
        }
      }
    } catch (err: any) {
      console.error('Webhook handler error:', err.message);
    }

    if (needsRedelivery) return res.status(500).json({ error: 'Payment state not recorded, retry' });
    res.json({ received: true });
  });

  // ── Plajah Billing (invoices/estimates/payment links/balance on each entity's OWN Stripe account) ──
  // Implementation: routes/billing.ts. Routes are registered further down (billing.register(app)); the
  // Connect webhook below mirrors invoice.* events through billing.handleConnectEvent (dormant until the secret exists).
  const billing = createBilling({
    getStripe: () => getStripe(),
    authMiddleware, requireRegisteredUser,
    trustedRequestOrigin: (req: any) => trustedRequestOrigin(req),
    firestoreAuthHeaders: () => firestoreAuthHeaders(),
    read: (c, id) => firestoreGetDeep(c, id),
    patch: (c, id, f) => firestorePatchDeep(c, id, f),
    create: (c, d) => firestoreCreate(c, d),
    query: (c, f, n) => fsQueryDocs(c, f, n),
    saveOrgStripeAccount: (orgId, acct) => saveOrgStripeAccount(orgId, acct),
    isPlatformAdmin: async (uid: string) => !!(await fetchFirebaseDoc('admins', uid)),
    autoPost: (orgId, make) => autoPost(orgId, make),
    postJournal: (orgId, d) => postJournal(orgId, d),
  });
  billingInvoiceLookup = (pi: string) => billing.invoiceByPaymentIntent(pi);

  // ── Stripe CONNECT webhook — events from connected (church) accounts. Separate endpoint +
  // secret (STRIPE_CONNECT_WEBHOOK_SECRET) because Stripe signs "Connected accounts" endpoints
  // independently. Raw body, registered before express.json(), skipped by the rate limiter.
  app.post('/api/stripe/connect-webhook', express.raw({ type: 'application/json' }), async (req, res) => {
    const secret = process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
    if (!secret || secret.startsWith('whsec_YOUR')) return res.status(500).json({ error: 'Connect webhook secret not configured' });
    let event: any;
    try {
      event = getStripe().webhooks.constructEvent(req.body, req.headers['stripe-signature'] as string, secret);
    } catch (err: any) {
      console.error('Stripe connect webhook error:', err.message);
      return res.status(400).send(`Webhook Error: ${err.message}`);
    }
    const acct: string | undefined = event.account;
    try {
      // Plajah Billing mirror (invoice.*, payment-link checkouts, account.updated for billing entities). Additive:
      // org-specific handling (payouts, refunds, disputes, gifts) below still runs for org accounts.
      if (acct && (await billing.handleConnectEvent(event, acct))) return res.json({ received: true, billing: true });
      const orgId = acct ? await orgForStripeAccount(acct) : null;
      if (!acct || !orgId) { console.warn('[Connect webhook] no org for account', acct, event.type); return res.json({ received: true, ignored: true }); }
      const obj = event.data.object;
      switch (event.type) {
        case 'payout.created': case 'payout.updated': case 'payout.paid': case 'payout.failed': case 'payout.canceled':
          // Lines are only final once the payout is paid (or in transit); earlier states just upsert the header.
          await processPayout(orgId, acct, obj, obj.status === 'paid' || obj.status === 'in_transit');
          await stripeStateWrite(orgId, { lastPayoutEventAt: Date.now() });
          break;
        case 'balance.available':
          await stripeStateWrite(orgId, { balanceEventAt: Date.now() });
          break;
        case 'account.updated':
          await stripeStateWrite(orgId, {
            payoutsEnabled: !!obj.payouts_enabled, chargesEnabled: !!obj.charges_enabled,
            requirementsDue: [...(obj.requirements?.currently_due || []), ...(obj.requirements?.past_due || [])], accountUpdatedAt: Date.now(),
          });
          break;
        case 'charge.refunded': {
          const r = await resolveCharge(obj.id, acct);
          if (r) await applyChargeRefund(r.charge, r.direct);
          break;
        }
        case 'charge.dispute.created': case 'charge.dispute.closed':
          await applyDispute(obj, event.type.endsWith('created') ? 'created' : 'closed', acct);
          break;
      }
    } catch (err: any) {
      console.error('Connect webhook handler error:', err.message);
    }
    res.json({ received: true });
  });

  // ── Security middleware ───────────────────────────────────────────────────
  app.use(helmet({
    contentSecurityPolicy: false,      // SPA served as static — no server-side CSP needed
    crossOriginEmbedderPolicy: false,  // Required for video/iframe embeds
    // Helmet's default COOP is 'same-origin', which BREAKS signInWithPopup
    // (Google/X/Facebook/Microsoft) — the OAuth popup can't postMessage the
    // result back to the opener. 'same-origin-allow-popups' keeps COOP
    // protection while letting the auth popup communicate back.
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  }));

  const isProd = process.env.NODE_ENV === 'production';
  const allowedOrigins = isProd
    ? ['https://plajah.com', 'https://www.plajah.com']
    : ['http://localhost:5173', 'http://localhost:3000', 'http://127.0.0.1:5173'];

  // In dev, accept any localhost port — ES module scripts always send an
  // Origin header, so a dev server on a non-allowlisted port (preview tools,
  // PORT overrides) would otherwise 500 on every module request.
  const isDevLocalOrigin = (origin: string) =>
    !isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);

  const trustedRequestOrigin = (req: any): string => {
    const configured = (process.env.VITE_APP_URL || 'https://plajah.com').replace(/\/+$/, '');
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    return origin && (allowedOrigins.includes(origin) || isDevLocalOrigin(origin)) ? origin : configured;
  };

  // Plajah Home hub (this server on the user's PC, called by the TV app / web app over the LAN):
  // its own CORS — plajah.com and the Capacitor WebView origins, plus Chrome's Private Network
  // Access preflight header. No cookies/credentials; access control is in routes/homeHubRoutes.ts.
  const isHomeHubPath = (p: string) => p.startsWith('/api/home/') || p.startsWith('/api/matter/');
  const homeHubCors = cors({
    origin: (origin, callback) => callback(null, !origin || HOME_HUB_ORIGINS.includes(origin) || allowedOrigins.includes(origin) || isDevLocalOrigin(origin)),
    credentials: false,
    allowedHeaders: ['Content-Type', 'X-Plajah-Hub-Token'],
  });
  app.use((req, res, next) => {
    if (!isHomeHubPath(req.path)) return next();
    if (req.method === 'OPTIONS' && req.headers['access-control-request-private-network']) res.setHeader('Access-Control-Allow-Private-Network', 'true');
    return homeHubCors(req, res, next);
  });

  const appCors = cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin) || isDevLocalOrigin(origin)) return callback(null, true);
      callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
  });
  app.use((req, res, next) => (isHomeHubPath(req.path) && req.path !== '/api/home/discover' ? next() : appCors(req, res, next)));

  // A distributed edge/WAF is still required for volumetric DDoS protection;
  // this limiter protects application capacity from ordinary floods and bots.
  const globalApiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    skip: req => req.path === '/api/stripe/webhook' || req.path === '/api/stripe/connect-webhook' || req.path === '/api/mux/webhook' || req.path === '/api/bunny/webhook' || req.path === '/api/merch/stripe-webhook',
    message: { error: 'Request rate limit exceeded' },
  });
  // Security & IT Council edge (services/securityCouncil/telemetry.ts): O(1) per-request telemetry, plus —
  // only when SECURITY_COUNCIL_AUTO_MITIGATE=true — temporary, expiring per-IP-hash rate tightening (429, never a block).
  app.use('/api', initSecurityCouncil({ getAccessToken: getGoogleAccessToken }).edge);
  app.use('/api', globalApiLimiter);
  // App Check: verifies X-Firebase-AppCheck when present, sets req.appCheck = valid|invalid|missing,
  // counts outcomes into security_events. Blocks ONLY when APPCHECK_ENFORCE=true (all non-exempt
  // /api routes) or APPCHECK_STRICT_ROUTES=true ('invalid' on the high-abuse list). See
  // services/appCheckServer.ts + docs/ANTI_BOT_PLAYBOOK.md.
  app.use('/api', createAppCheckMiddleware());
  // Cross-instance (Firestore-backed) limits for the routes bots love most. Fail open.
  app.use('/api/social-import', sharedRateLimit({ name: 'social_import_ip', limit: 60, windowMs: 60 * 60 * 1000, key: (req: any) => `ip:${clientIpKey(req)}` }));
  app.use('/api/link-preview', sharedRateLimit({ name: 'link_preview_ip', limit: 150, windowMs: 60 * 60 * 1000, key: (req: any) => `ip:${clientIpKey(req)}` }));

  // Tight global JSON limit for safety — but exempt routes that legitimately carry
  // larger bodies (the AI proxy sends system prompt + scene context, well over 10kb)
  // so they can parse with their own limit instead of being 413'd here first.
  const tightJson = express.json({ limit: '10kb' });
  const LARGE_BODY_ROUTES = new Set(['/api/ai/anthropic', '/api/ai/gemini', '/api/ai/pokee',
    // Veo/Pixels proxy: /content carries base64 inlineData audio, /generate can carry an image.
    '/api/ai/veo/content', '/api/ai/veo/generate',
    // Elevate: a chunk of contribution-statement PDFs (base64) to email.
    '/api/elevate/statements/email',
    // Tela PDF reader: Ask-this-PDF sends page text; Smart Fill sends a form's questions.
    '/api/tela/pdf/ask', '/api/tela/pdf/map', '/api/tela/pdf/profile',
    // Plajah FM station clock: the rotation's song URLs (~25kb for 89 songs; the route caps at 128kb).
    '/api/onair/durations']);
  // Signed webhooks registered further down verify an HMAC over the exact bytes, so their
  // own express.raw must see the untouched body — parsing it here broke every signature.
  const RAW_BODY_ROUTES = new Set(['/api/merch/stripe-webhook', '/api/mux/webhook', '/api/bunny/webhook','/api/campaigns/webhook/resend', '/api/meetings/sfu/webhook']);
  app.use((req, res, next) => {
    if (LARGE_BODY_ROUTES.has(req.path) || RAW_BODY_ROUTES.has(req.path)) return next();
    return tightJson(req, res, next);
  });
  app.use(cookieParser());

  // Per-category rate limiters
  const authLimiter       = rateLimit({ windowMs: 15 * 60 * 1000, max: 10,  standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests, try again later' } });
  const apiLimiter        = rateLimit({ windowMs:      60 * 1000, max: 100, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests, try again later' } });
  const proxyLimiter      = rateLimit({ windowMs:      60 * 1000, max: 60,  standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests, try again later' } });
  const pokeeLimiter      = rateLimit({ windowMs: 5 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Pokee reasoning limit reached. Try again in a few minutes.' } });
  // Per-uid (authMiddleware runs FIRST on these routes) so one account can't rotate IPs and a
  // shared NAT/school IP doesn't throttle everyone; falls back to an IPv6-safe req.ip key.
  const aiLimiter         = rateLimit({ windowMs: 5 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, keyGenerator: uidOrIpKey, message: { error: 'AI request limit reached. Please wait a few minutes.' } });
  const netdiagLimiter    = rateLimit({ windowMs: 5 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Diagnostic probe rate limit exceeded.' } });
  const coraDetectLimiter = rateLimit({ windowMs:      60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Beat detection rate limit reached.' } });

  app.use('/api/stripe/create-checkout-session', authLimiter);
  app.use('/api/stripe/create-portal-session',   authLimiter);
  app.use('/api/hue/auth',     authLimiter);
  app.use('/api/hue/callback', authLimiter);
  app.use('/api/proxy',        proxyLimiter);
  app.use('/api/lights/proxy', proxyLimiter);
  app.use('/api/social',       apiLimiter);
  app.use('/api/cora/detect-beats', coraDetectLimiter);

  // Liveness probe for uptime monitors / load balancers
  app.get('/healthz', (_req, res) => res.json({ ok: true, ts: Date.now() }));

  // ── Network diagnostics probes (same-origin, privacy-preserving) ──────────
  // Used by the client NetworkMonitor to measure the *user's own* latency and
  // throughput. No data is stored or logged; the upload body is discarded.
  const NETDIAG_MAX_BYTES = 2 * 1024 * 1024; // 2 MB ceiling to prevent egress drain
  // Tiny latency ping — no body, never cached.
  app.get('/api/netdiag/ping', (_req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.status(204).end();
  });
  // Download probe — streams N throwaway bytes (?bytes=…, clamped).
  app.get('/api/netdiag/download', netdiagLimiter, (req, res) => {
    const requested = Number.parseInt(String(req.query.bytes ?? ''), 10);
    const bytes = Math.max(1024, Math.min(Number.isFinite(requested) ? requested : 512 * 1024, NETDIAG_MAX_BYTES));
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.set('Content-Type', 'application/octet-stream');
    res.set('Content-Length', String(bytes));
    // Emit in chunks so we don't allocate the whole payload at once.
    const CHUNK = 64 * 1024;
    const STATIC_CHUNK = Buffer.alloc(CHUNK, 0x5a); // pre-allocated to save server CPU
    let sent = 0;
    let aborted = false;
    res.on('close', () => { aborted = true; }); // client hung up (e.g. probe timeout)
    const pump = () => {
      if (aborted || res.writableEnded) return;
      while (sent < bytes) {
        if (aborted) return;
        const size = Math.min(CHUNK, bytes - sent);
        const chunk = size === CHUNK ? STATIC_CHUNK : STATIC_CHUNK.subarray(0, size);
        sent += size;
        if (!res.write(chunk)) { res.once('drain', pump); return; }
      }
      res.end();
    };
    pump();
  });
  // Upload probe — accepts and immediately discards an octet-stream body.
  app.post('/api/netdiag/upload', netdiagLimiter, express.raw({ type: 'application/octet-stream', limit: NETDIAG_MAX_BYTES }), (req, res) => {
    const received = Buffer.isBuffer(req.body) ? req.body.length : 0;
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({ ok: true, received });
  });

  // ── Classic Books Seeder ─────────────────────────────────────────────────
  // One-time admin endpoint: downloads 40 Gutenberg public-domain TXTs and
  // uploads them to Firebase Storage at books/classics/{id}/text.txt so the
  // reader can fetch them directly (no proxy, no Gutenberg rate-limits).
  // Hit once after deploy with X-Admin-Key (secrets in URLs leak into logs).
  app.get('/api/admin/seed-classic-books', async (req: any, res: any) => {
    if (!secretsEqual(req.get('x-admin-key'), process.env.ADMIN_SEED_KEY)) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const BUCKET = 'gen-lang-client-0665118474.firebasestorage.app';
    const CLASSIC_IDS = [
      1342, 84, 11, 2701, 98, 345, 76, 174, 1260, 768,
      514, 120, 1513, 1524, 1400, 730, 46, 2554, 2600, 1399,
      996, 1184, 135, 161, 158, 1257, 103, 164, 36, 35,
      43, 215, 236, 844, 5200, 74, 25344, 1727, 6130, 145,
    ];
    const results: { id: number; status: string; url?: string }[] = [];
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.flushHeaders?.();

    const token = await getGoogleAccessToken();
    if (!token) {
      res.write(`data: ${JSON.stringify({ error: 'GOOGLE_SERVICE_ACCOUNT_JSON not configured' })}\n\n`);
      return res.end();
    }

    for (const id of CLASSIC_IDS) {
      const storagePath = `books/classics/${id}/text.txt`;
      const encodedPath = encodeURIComponent(storagePath);
      const downloadUrl  = `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodedPath}?alt=media`;

      // Skip if already uploaded (HEAD the download URL)
      try {
        const check = await fetch(downloadUrl, { method: 'HEAD' });
        if (check.ok) {
          results.push({ id, status: 'skipped (already exists)', url: downloadUrl });
          res.write(`data: ${JSON.stringify({ id, status: 'exists' })}\n\n`);
          continue;
        }
      } catch { /* not found — proceed with upload */ }

      try {
        const gutenbergUrl = `https://www.gutenberg.org/ebooks/${id}.txt.utf-8`;
        const txtRes = await safeOutboundFetch(gutenbergUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Plajah/1.0)' },
        }, 6);
        if (!txtRes.ok) throw new Error(`Gutenberg fetch failed: ${txtRes.status}`);
        const text = await txtRes.text();

        const uploadUrl = `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o?uploadType=media&name=${encodedPath}`;
        const up = await fetch(uploadUrl, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain; charset=utf-8' },
          body: text,
        });
        if (!up.ok) {
          const err = await up.text();
          throw new Error(`Storage upload failed: ${up.status} ${err}`);
        }
        results.push({ id, status: 'uploaded', url: downloadUrl });
        res.write(`data: ${JSON.stringify({ id, status: 'uploaded', url: downloadUrl })}\n\n`);
      } catch (err: any) {
        results.push({ id, status: `error: ${err.message}` });
        res.write(`data: ${JSON.stringify({ id, status: 'error', error: err.message })}\n\n`);
      }
      // Polite delay — Gutenberg rate-limits aggressive crawlers
      await new Promise(r => setTimeout(r, 800));
    }

    res.write(`data: ${JSON.stringify({ done: true, results })}\n\n`);
    res.end();
  });

  // ── Stripe Connect: Creator Payout Onboarding ────────────────────────────
  // Creates or retrieves a Stripe Express account for the creator and returns an onboarding URL.
  app.post('/api/stripe/connect/onboard', authMiddleware, express.json(), async (req: any, res) => {
    // Test mode must never write a test account id over a seller's live one.
    if (STRIPE_TEST_MODE) return res.status(400).json({ error: 'Payout setup is off in Stripe test mode. Test checkouts pay STRIPE_TEST_DESTINATION.' });
    const uid: string = req.uid;
    const orgId: string | undefined = req.body?.orgId;
    try {
      const stripe = getStripe();
      if (!stripe) return res.status(503).json({ error: 'Stripe not configured' });

      let accountId: string | undefined;
      if (orgId) {
        // Onboarding for an organization (e.g. a church): the ORG gets its OWN Express account
        // (never the signed-in user's personal one — a church and its owner's personal income must not
        // share a Stripe account). Already-linked orgs keep whatever account they have. Finance-staff only.
        const gate = await assertOrgFinanceAccess(uid, String(orgId));
        if ('error' in gate) return res.status(gate.status).json({ error: gate.error });
        accountId = gate.org.stripeAccountId || undefined;
        if (!accountId) {
          const account = await (stripe as any).accounts.create({
            type: 'express',
            metadata: { uid, ownerUid: uid, entityKey: `ORG:${orgId}`, plajah: 'org' },
            capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
          });
          accountId = account.id as string;
          if (!(await saveOrgStripeAccount(String(orgId), accountId))) return res.status(500).json({ error: 'Could not store the Stripe account' });
        }
      } else {
        // Check if creator already has an account
        const userDoc = await fetchFirebaseDoc('users', uid);
        accountId = userDoc?.fields?.stripeConnectAccountId?.stringValue;
        if (!accountId) {
          const account = await (stripe as any).accounts.create({
            type: 'express',
            metadata: { uid, entityKey: `USER:${uid}` },
            capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
          });
          accountId = account.id as string;
          await firestoreWrite('users', uid, { stripeConnectAccountId: accountId, updatedAt: Date.now() });
        }
      }

      const origin = trustedRequestOrigin(req);
      const returnUrl = orgId ? `${origin}?org=${orgId}&connect=success` : `${origin}?connect=success`;
      const link = await (stripe as any).accountLinks.create({
        account: accountId,
        refresh_url: orgId ? `${origin}?org=${orgId}&connect=refresh` : `${origin}?connect=refresh`,
        return_url:  returnUrl,
        type: 'account_onboarding',
      });

      res.json({ url: link.url, accountId });
    } catch (err: any) {
      console.error('[Connect] Onboard error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // Check Connect account status
  app.get('/api/stripe/connect/status', authMiddleware, async (req: any, res) => {
    const uid: string = req.uid;
    try {
      const stripe = getStripe();
      if (!stripe) return res.status(503).json({ error: 'Stripe not configured' });

      const userDoc = await fetchFirebaseDoc('users', uid);
      const accountId: string | undefined = userDoc?.fields?.stripeConnectAccountId?.stringValue;
      if (!accountId) return res.json({ connected: false });

      const account = await (stripe as any).accounts.retrieve(accountId);
      const onboarded = account.details_submitted && account.charges_enabled;

      // Sync status back to Firestore
      if (onboarded) {
        await firestoreWrite('users', uid, {
          stripeConnectOnboarded: true,
          stripeConnectPayoutsEnabled: account.payouts_enabled,
          updatedAt: Date.now(),
        });
        // Finishes any share that couldn't be sent while this account was unavailable.
        // Idempotent per earning, so the frequent status polls can't double-pay.
        void creatorPayouts.payPendingFor(uid).catch((e: any) => console.error('[Connect] pending sweep failed:', e?.message || e));
      }

      res.json({
        connected: true,
        accountId,
        onboarded,
        chargesEnabled: account.charges_enabled,
        payoutsEnabled: account.payouts_enabled,
        requiresAction: !account.details_submitted,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Get Stripe Express dashboard login link
  app.post('/api/stripe/connect/dashboard-link', authMiddleware, async (req: any, res) => {
    const uid: string = req.uid;
    try {
      const stripe = getStripe();
      if (!stripe) return res.status(503).json({ error: 'Stripe not configured' });

      const userDoc = await fetchFirebaseDoc('users', uid);
      const accountId: string | undefined = userDoc?.fields?.stripeConnectAccountId?.stringValue;
      if (!accountId) return res.status(404).json({ error: 'No connected account' });

      const link = await (stripe as any).accounts.createLoginLink(accountId);
      res.json({ url: link.url });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Fetch creator earnings from Firestore (categorised)
  app.get('/api/stripe/earnings', authMiddleware, async (req: any, res) => {
    const uid: string = req.uid;
    const period = (req.query.period as string) || '30d';
    const periodMs: Record<string, number> = { '7d': 7, '30d': 30, '90d': 90, '1y': 365 };
    const days = periodMs[period] ?? 30;
    const since = Date.now() - days * 86_400_000;

    try {
      const projectId = 'gen-lang-client-0665118474';
      const dbId = 'plajah-prod';
      const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents:runQuery`;
      const body = {
        structuredQuery: {
          from: [{ collectionId: 'creatorEarnings' }],
          where: {
            compositeFilter: {
              op: 'AND',
              filters: [
                { fieldFilter: { field: { fieldPath: 'creatorUid' }, op: 'EQUAL', value: { stringValue: uid } } },
                { fieldFilter: { field: { fieldPath: 'timestamp' }, op: 'GREATER_THAN_OR_EQUAL', value: { integerValue: String(since) } } },
              ],
            },
          },
          orderBy: [{ field: { fieldPath: 'timestamp' }, direction: 'DESCENDING' }],
          limit: 200,
        },
      };
      // Service-account auth: creatorEarnings has no client rule, so an unauthenticated query saw nothing.
      const qRes = await fetch(url, { method: 'POST', headers: { ...(await firestoreAuthHeaders()), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const docs: any[] = await qRes.json();
      if (!Array.isArray(docs)) throw new Error('Earnings query failed');

      const transactions = docs
        .filter((d: any) => d.document)
        .map((d: any) => {
          const f = d.document.fields;
          return {
            id: d.document.name.split('/').pop(),
            creatorUid:          f.creatorUid?.stringValue,
            payerUid:            f.payerUid?.stringValue,
            category:            f.category?.stringValue,
            grossCents:          parseInt(f.grossCents?.integerValue ?? '0'),
            platformFeeCents:    parseInt(f.platformFeeCents?.integerValue ?? '0'),
            netCents:            parseInt(f.netCents?.integerValue ?? '0'),
            creatorNetCents:     parseInt(f.creatorNetCents?.integerValue ?? '0'),
            title:               f.title?.stringValue ?? '',
            status:              f.status?.stringValue ?? 'pending',
            timestamp:           parseInt(f.timestamp?.integerValue ?? '0'),
            stripePaymentIntentId: f.stripePaymentIntentId?.stringValue,
          };
        });

      // Compute summary
      const CATEGORIES = ['content_purchase','sync_license','tip','digital_sale','sanctuary','plajahplus','store_order','club','seedraiser','other'];
      const byCategory: any = {};
      for (const cat of CATEGORIES) byCategory[cat] = { grossCents: 0, netCents: 0, count: 0 };

      let totalGross = 0, totalFee = 0, totalNet = 0, pending = 0, paidOut = 0;
      for (const t of transactions) {
        totalGross += t.grossCents;
        totalFee   += t.platformFeeCents;
        totalNet   += t.creatorNetCents;
        if (t.status === 'pending')    pending  += t.creatorNetCents;
        if (t.status === 'paid_out' || t.status === 'paid_direct') paidOut += t.creatorNetCents;
        const cat = byCategory[t.category] ?? byCategory.other;
        cat.grossCents += t.grossCents;
        cat.netCents   += t.creatorNetCents;
        cat.count      += 1;
      }

      res.json({ period, totalGrossCents: totalGross, totalPlatformFeeCents: totalFee, totalNetCents: totalNet, pendingCents: pending, paidOutCents: paidOut, byCategory, transactions });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Save split configuration
  app.post('/api/stripe/split', authMiddleware, express.json(), async (req: any, res) => {
    const uid: string = req.uid;
    const checked = checkSplitConfig(req.body?.recipients, req.body?.appliesTo, uid);
    if (checked.ok === false) return res.status(400).json({ error: checked.error });

    try {
      for (const r of checked.recipients) {
        const recipient = await firestoreGetDeep('users', r.creatorUid);
        if (!recipient) return res.status(400).json({ error: `No user found for ${r.creatorUid}` });
        // Shares go straight to each person, so they must be able to receive money before they're added.
        const account = recipient.stripeConnectAccountId as string | undefined;
        if (!account || !(await userCanReceive(account))) return res.status(400).json({ error: `${r.displayName || 'This collaborator'} needs to finish payout setup before they can be added.` });
      }
      await firestoreWrite('creatorSplits', uid, {
        ownerUid: uid,
        recipients: JSON.stringify(checked.recipients),
        appliesTo: JSON.stringify(checked.appliesTo),
        updatedAt: Date.now(),
      });
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Get split configuration
  app.get('/api/stripe/split', authMiddleware, async (req: any, res) => {
    const uid: string = req.uid;
    try {
      const doc = await fetchFirebaseDoc('creatorSplits', uid);
      if (!doc?.fields) return res.json({ recipients: [], appliesTo: [] });
      const f = doc.fields;
      res.json({
        ownerUid: uid,
        recipients: JSON.parse(f.recipients?.stringValue ?? '[]'),
        appliesTo:  JSON.parse(f.appliesTo?.stringValue ?? '[]'),
        updatedAt:  parseInt(f.updatedAt?.integerValue ?? '0'),
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ══════════════════════════════════════════════════════════════════════════
  // ── EVENTS & TICKETING ────────────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════

  // ── Event hosts (org / business) ──────────────────────────────────────────
  // Who may run events AS an org or business. Business: businessPages/{id}.ownerId. Org: creator, admins[],
  // staffUids[], accountUid, or an ACTIVE orgMemberships row (orgId + userId; random doc id) with role
  // OWNER|ADMIN|STAFF. Also injected into the evite routes (services/evite/eviteServer.ts) as canManageHost.
  async function eventHostAccess(uid: string | undefined, kind: unknown, id: unknown): Promise<{ ok: boolean; exists: boolean; name?: string }> {
    const hid = String(id || '').trim();
    if ((kind !== 'org' && kind !== 'business') || !hid || hid.length > 128 || hid.includes('/')) return { ok: false, exists: false };
    if (kind === 'business') {
      const page = await firestoreRead('businessPages', hid);
      if (!page) return { ok: false, exists: false };
      const staffOk = !!uid && page.ownerId !== uid && !!(await businessStaffPerms(uid, String(page.ownerId || '')))?.includes('EVENTS');
      return { ok: !!uid && (page.ownerId === uid || staffOk), exists: true, name: String(page.businessName || page.name || '') || undefined };
    }
    const org = await firestoreGetDeep('organizations', hid);
    if (!org) return { ok: false, exists: false };
    const name = String(org.name || '') || undefined;
    if (!uid) return { ok: false, exists: true, name };
    const inList = (k: string) => Array.isArray(org[k]) && org[k].includes(uid);
    if (org.creatorId === uid || org.accountUid === uid || inList('admins') || inList('staffUids')) return { ok: true, exists: true, name };
    const memberships = await queryFirebase('orgMemberships', [{ field: 'orgId', value: hid }, { field: 'userId', value: uid }], 5);
    const ok = memberships.some((m: any) => m.status === 'ACTIVE' && ['OWNER', 'ADMIN', 'STAFF'].includes(String(m.role)));
    return { ok, exists: true, name };
  }
  /** The event's creator or its host team (org / business staff). */
  async function isEventManager(uid: string | undefined, eventId: unknown): Promise<boolean> {
    const id = String(eventId || '');
    if (!uid || !id || id.includes('/')) return false;
    const ev = await firestoreRead('plajahEvents', id);
    if (!ev) return false;
    if (ev.creatorUid === uid) return true;
    const host = parseEventJsonField(ev.host, null);
    return host?.kind ? (await eventHostAccess(uid, host.kind, host.id)).ok : false;
  }
  /** The signed-in uid when a valid Bearer token is present; undefined otherwise (public routes with owner extras). */
  async function optionalUidFromReq(req: any): Promise<string | undefined> {
    const auth = req.headers?.authorization;
    if (!auth?.startsWith('Bearer ')) return undefined;
    try { return (await verifyFirebaseToken(auth.slice(7)))?.uid || undefined; } catch { return undefined; }
  }
  const parseEventJsonField = (v: any, fallback: any) => { if (typeof v !== 'string') return v ?? fallback; if (!v) return fallback; try { return JSON.parse(v); } catch { return fallback; } };

  // Create or update an event. Optional body.host {kind:'org'|'business', id} is verified server-side;
  // an update must come from the event's creator or someone who manages its current host.
  app.post('/api/events', authMiddleware, express.json(), async (req: any, res) => {
    const uid: string = req.uid;
    try {
      const body = { ...(req.body || {}) };
      const eventId = String(body.id || `evt_${uid.slice(0,8)}_${Date.now()}`);
      if (eventId.includes('/') || eventId.length > 128) return res.status(400).json({ error: 'Bad event id' });
      const existing = body.id ? await firestoreRead('plajahEvents', eventId) : null;
      const prevHost = existing ? parseEventJsonField(existing.host, null) : null;
      if (existing && existing.creatorUid && existing.creatorUid !== uid) {
        const access = prevHost?.kind ? await eventHostAccess(uid, prevHost.kind, prevHost.id) : { ok: false };
        if (!access.ok) return res.status(403).json({ error: 'Only the event creator or its host team can edit this event' });
      }
      // Host: keep the existing one unless the caller asks for (and may set) a different one. null clears it (creator only).
      let host: { kind: 'org' | 'business'; id: string; name?: string } | null = prevHost?.kind ? prevHost : null;
      const askedHost = body.host;
      if (askedHost && (askedHost.kind !== prevHost?.kind || String(askedHost.id) !== String(prevHost?.id))) {
        const access = await eventHostAccess(uid, askedHost.kind, askedHost.id);
        if (!access.ok) return res.status(403).json({ error: access.exists ? 'You do not manage that organization or business' : 'Host not found' });
        host = { kind: askedHost.kind, id: String(askedHost.id), ...(access.name ? { name: access.name } : {}) };
      } else if (askedHost === null && prevHost && (!existing?.creatorUid || existing.creatorUid === uid)) {
        host = null;
      }
      delete body.host;
      const playbookKey = typeof body.playbookKey === 'string' ? body.playbookKey.slice(0, 60) : String(existing?.playbookKey || '');
      delete body.playbookKey;
      await firestoreWrite('plajahEvents', eventId, {
        ...body, id: eventId, creatorUid: existing?.creatorUid || uid, updatedAt: Date.now(),
        host: host ? JSON.stringify(host) : '', hostKey: host ? `${host.kind}:${host.id}` : '',
        hostName: host?.name || '', playbookKey,
        createdAt: body.createdAt || Date.now(), viewCount: body.viewCount || 0,
        shareCount: body.shareCount || 0, totalSold: body.totalSold || 0, status: body.status || 'DRAFT',
        tiers: JSON.stringify(body.tiers || []), itinerary: JSON.stringify(body.itinerary || []),
        promoCodes: JSON.stringify(body.promoCodes || []), faqItems: JSON.stringify(body.faqItems || []),
        galleryImages: JSON.stringify(body.galleryImages || []), tags: JSON.stringify(body.tags || []),
      });
      res.json({ id: eventId });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Media federation API (media-library API Phase 1) ────────────────────────
  // Public, standardized catalog of a creator's PUBLIC works across every Plajah
  // service — the "federate to external platforms via API" promise. Each record
  // carries an originUrl back to the canonical asset (Creator-Passport addressable).
  app.get('/api/artists/:id/media', apiLimiter, async (req: any, res) => {
    const artistId = String(req.params.id || '').trim();
    if (!artistId || artistId.length > 128) return res.status(400).json({ error: 'valid artist id required' });
    try {
      const assets = await queryFirebase('mediaAssets', [
        { field: 'artistId', value: artistId },
        { field: 'status', value: 'PUBLIC' },
      ], 200);
      res.set('Cache-Control', 'public, max-age=120');
      res.json({ artistId, count: assets.length, assets });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'query failed' });
    }
  });

  // ── Content HQ protected delivery ─────────────────────────────────────────────────
  // Originals are not public Storage objects. The server checks the account/org scope and
  // streams from GCS with Range support so large video can seek without buffering 25 GB.
  const canAccessHqAsset = (uid: string, asset: any): Promise<boolean> => canOpenHqFile(uid, asset);

  // Kept in the durable audit log for an owner or IT Admin to review. The person only sees "Forbidden".
  function logHqDenied(uid: string, assetId: string, asset: any) {
    firestoreCreate('hqAuditLog', { kind: 'ACCESS_DENIED', assetId, scopeKind: String(asset.scopeKind || ''), scopeId: String(asset.scopeId || ''), actorUid: uid, createdAt: Date.now() }).catch(() => {});
  }

  /** Streams a file's object, refusing any record that names an object outside its own owner's space. */
  function streamHqAsset(req: any, res: any, asset: any, source: any) {
    if (!hqObjectPathInScope(asset, source?.storagePath)) return res.status(403).json({ error: 'Forbidden' });
    return streamHqObject(req, res, source.storagePath, source.name || asset?.name, source.mimeType || asset?.mimeType);
  }

  // ── Content HQ storage-cap enforcement (server-authoritative) ──────────────
  // The per-tier GB cap is checked client-side for UX; this is the authoritative gate.
  // Only a caller who may WRITE the scope can upload, so quota is charged to the right owner.
  async function canWriteHqScope(uid: string, scopeKind: string, scopeId: string): Promise<boolean> {
    if (scopeKind === 'user') return scopeId === uid;
    if (scopeKind === 'business') return canWriteBusinessFiles(uid, await businessPageWithSeats(scopeId));
    if (scopeKind !== 'org') return false;
    const org = await firestoreRead('organizations', scopeId);
    if (!org) return false;
    if (org.creatorId === uid || (org.admins || []).includes(uid)) return true;
    if ((org.staffUids || []).includes(uid)) return true;
    // Fall back to a membership lookup for MANAGE_CONTENT holders not yet denormalized onto the org.
    const memberships = await queryFirebase('orgMemberships', [
      { field: 'orgId', value: scopeId }, { field: 'userId', value: uid },
    ], 5);
    if (!memberships.length) return false;
    const { permissionsForMember } = await import('./services/orgPermissions.js');
    return memberships.some((m: any) => m.status === 'ACTIVE' && permissionsForMember(m).has('MANAGE_CONTENT'));
  }

  /** The scope's storage cap in bytes, resolved from the SAME entitlement logic the client uses. */
  async function resolveHqCapBytes(scopeKind: string, scopeId: string, uid: string): Promise<number> {
    const { resolveContentHqEntitlements } = await import('./services/contentHqEntitlements.js');
    if (scopeKind === 'org') {
      const org = await firestoreRead('organizations', scopeId);
      const ent = resolveContentHqEntitlements({ organization: { id: scopeId, orgType: org?.orgType, isBusinessPage: org?.isBusinessPage } as any });
      // A paid org/Business plan (Plajah store) includes 1 TB + 500 GB per extra location; pools are added by addOnBytes.
      const billing = await fsGet(`orgDrive/${scopeId}`).catch(() => null);
      return Math.max(ent.storageLimitGb * 1024 ** 3, billing?.plan === 'org' ? planBaseBytes('org', billing.extraLocations) : 0);
    }
    // Anyone can open a business page, so a page brings no storage of its own: it uses its owner's plan.
    if (scopeKind === 'business') {
      const page = await firestoreRead('businessPages', scopeId);
      if (!page?.ownerId) return 0;
      uid = String(page.ownerId);
    }
    const subs = await queryFirebase('plajahPlusSubscriptions', [{ field: 'subscriberId', value: uid }], 10);
    const activeSub = subs.find((s: any) => ['active', 'trialing', 'past_due'].includes(String(s.status)));
    const profile = await firestoreRead('users', uid);
    const ent = resolveContentHqEntitlements({
      subscription: activeSub ? { status: activeSub.status, storageLimitGb: Number(activeSub.storageLimitGb || 0) } as any : null,
      profile: profile ? { storageLimit: Number(profile.storageLimit || 0), tier: profile.tier } as any : null,
    });
    // Plans bought in the store (All Access 250 GB, Studio Max 1 TB, Film 5 TB) must count here as they do in Drive.
    const drive = await fsGet(`driveAccounts/${uid}`).catch(() => null);
    const paidPlan = drive?.plan || activeSub?.planId || ({ 1: 'spark', 2: 'glow', 3: 'nova' } as Record<number, string>)[Number(activeSub?.tier)] || '';
    return Math.max(ent.storageLimitGb * 1024 ** 3, planBaseBytes(paidPlan));
  }

  /** Where an HQ object's bytes live: B2 (`b2:` paths, services/hq/b2Store) or our Firebase bucket. */
  async function hqObjectFetch(objectPath: string, range?: string, meta = false): Promise<Response | null> {
    if (isB2Path(objectPath)) {
      const cfg = objectStoreConfigFromEnv();
      if (!cfg) return null;
      const r = b2ObjectRequest(cfg, objectPath, range);
      return fetch(r.url, { headers: r.headers }).catch(() => null);
    }
    const token = await getGoogleAccessToken();
    if (!token) return null;
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (range) headers.Range = range;
    const url = `https://storage.googleapis.com/storage/v1/b/${STORAGE_BUCKET}/o/${encodeURIComponent(objectPath)}${meta ? '' : '?alt=media'}`;
    return fetch(url, { headers }).catch(() => null);
  }

  async function streamHqObject(req: any, res: any, objectPath: string, filename: string, mimeType: string) {
    const upstream = await hqObjectFetch(objectPath, req.headers.range ? String(req.headers.range) : undefined);
    if (!upstream) return res.status(503).json({ error: 'Protected storage unavailable' });
    if (!upstream.ok || !upstream.body) return res.status(upstream.status).json({ error: 'Asset unavailable' });
    res.status(upstream.status);
    for (const h of ['content-length', 'content-range', 'accept-ranges', 'etag']) {
      const value = upstream.headers.get(h); if (value) res.setHeader(h, value);
    }
    res.setHeader('Content-Type', upstream.headers.get('content-type') || mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(filename || 'asset')}`);
    res.setHeader('Cache-Control', 'private, no-store');
    Readable.fromWeb(upstream.body as any).pipe(res);
  }

  // ── Content HQ malware / MIME quarantine gate (Wave 3 trust hardening) ─────────
  // Honest scope: the MIME verification (real magic bytes, NOT the client-declared
  // type), the type + size allowlist, and the EICAR / executable-signature heuristic
  // below are REAL and enforced. Deep antivirus (ClamAV / VirusTotal) is NOT wired yet
  // — runMalwareScan() is the single, clearly-marked seam where it plugs in (see TODO).
  const HQ_MAX_BYTES = 25 * 1024 * 1024 * 1024;            // mirrors storage.rules' 25 GB cap
  const HQ_SCAN_HEAD_BYTES = 64 * 1024;                    // window read for sniffing + heuristics
  // The standard EICAR anti-malware test string — the industry probe proving the gate is live.
  const EICAR_SIGNATURE = Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*');

  // Sniff a real content-type from leading magic bytes. Returns null for anything we
  // don't positively recognise (the caller then falls back to the stored content-type).
  function sniffHqMime(b: Buffer): string | null {
    if (!b || b.length < 4) return null;
    const ascii = (n: number) => b.slice(0, n).toString('latin1');
    if (ascii(4) === '%PDF') return 'application/pdf';
    if (b[0] === 0x89 && ascii(4).slice(1) === 'PNG') return 'image/png';
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
    if (ascii(4) === 'GIF8') return 'image/gif';
    if (ascii(4) === 'RIFF') {
      const tag = b.slice(8, 12).toString('latin1');
      if (tag === 'WEBP') return 'image/webp';
      if (tag === 'WAVE') return 'audio/wav';
      if (tag === 'AVI ') return 'video/x-msvideo';
    }
    if (ascii(4) === 'OggS') return 'audio/ogg';
    if (ascii(3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
    if (b.length >= 12 && b.slice(4, 8).toString('latin1') === 'ftyp') return 'video/mp4';
    if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm';
    if (ascii(4) === 'PK\x03\x04') return 'application/zip';   // docx/xlsx/pptx/epub containers
    if (ascii(5) === '{\\rtf') return 'application/rtf';
    if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return 'application/msword'; // OLE2 (.doc/.xls/.ppt)
    return null;
  }

  // Hard-block signatures: executables and shell scripts never belong in a media/doc DAM.
  function dangerousHqSignature(b: Buffer): string | null {
    if (!b || b.length < 4) return null;
    if (b[0] === 0x4d && b[1] === 0x5a) return 'a Windows executable (MZ/PE)';
    if (b[0] === 0x7f && b[1] === 0x45 && b[2] === 0x4c && b[3] === 0x46) return 'a Linux executable (ELF)';
    if ((b[0] === 0xfe && b[1] === 0xed && b[2] === 0xfa) || (b[0] === 0xca && b[1] === 0xfe && b[2] === 0xba && b[3] === 0xbe)) return 'a Mach-O / Java executable';
    if (b[0] === 0x23 && b[1] === 0x21) return 'a shell script (#!)';
    return null;
  }

  function isHqMimeAllowed(mime: string): boolean {
    const m = String(mime || '').toLowerCase();
    if (/^(image|audio|video|text)\//.test(m)) return true;
    if (/^application\/(pdf|zip|rtf|msword|epub\+zip|x-msaccess|octet-stream)$/.test(m)) return true;
    if (/^application\/(vnd\.openxmlformats-officedocument|vnd\.ms-|vnd\.oasis\.opendocument)/.test(m)) return true;
    return false;
  }

  /**
   * The checks every file gets: size ceiling, magic-byte MIME sniff, type allowlist, and an EICAR +
   * executable-signature heuristic. These aren't antivirus. services/hqMalwareScanner.ts adds that when
   * CLAMAV_HOST is set. Private files are never sent to an outside service.
   * Returns { clean, reason?, detectedMime? }.
   */
  function runMalwareScan(input: { declaredMime: string; storedContentType?: string; sniffedMime: string | null; sizeBytes: number; head: Buffer }): { clean: boolean; reason?: string; detectedMime?: string } {
    const detectedMime = input.sniffedMime || undefined;
    // 1) Size ceiling (defense in depth alongside storage.rules).
    if (input.sizeBytes > HQ_MAX_BYTES) return { clean: false, reason: `File exceeds the ${Math.round(HQ_MAX_BYTES / 1024 ** 3)} GB limit.`, detectedMime };
    // 2) Executable / script magic bytes — blocked regardless of declared type (this is
    //    what catches an .exe renamed to .jpg: the bytes betray it even though the client
    //    declared image/jpeg).
    const danger = dangerousHqSignature(input.head);
    if (danger) return { clean: false, reason: `Blocked: the file looks like ${danger}. Executable/script content is not allowed in Content HQ.`, detectedMime };
    // 3) EICAR anti-malware test signature — the standard "is the scanner live?" probe.
    if (input.head.includes(EICAR_SIGNATURE)) return { clean: false, reason: 'Blocked: a malware signature was detected (EICAR anti-malware test file).', detectedMime };
    // 4) Type allowlist. Trust the SNIFFED type; when nothing sniffs (many valid
    //    containers have no fixed leading magic) fall back to the stored content-type.
    const effective = input.sniffedMime || input.storedContentType || input.declaredMime || 'application/octet-stream';
    if (!isHqMimeAllowed(effective)) return { clean: false, reason: `Blocked: "${effective}" is not an allowed Content HQ file type.`, detectedMime };
    return { clean: true, detectedMime };
  }

  // Fetch an object's stored metadata (content-type/size) + head bytes for scanning.
  async function fetchHqObjectHead(objectPath: string): Promise<{ ok: boolean; contentType?: string; size?: number; head: Buffer }> {
    if (isB2Path(objectPath)) {
      // One ranged GET gives the head bytes, the stored type and (from Content-Range) the full size.
      const r = await hqObjectFetch(objectPath, `bytes=0-${HQ_SCAN_HEAD_BYTES - 1}`);
      if (!r || !(r.ok || r.status === 206)) return { ok: false, head: Buffer.alloc(0) };
      const total = Number(String(r.headers.get('content-range') || '').split('/')[1] || r.headers.get('content-length') || 0);
      return { ok: true, contentType: r.headers.get('content-type') || undefined, size: total || undefined, head: Buffer.from(await r.arrayBuffer()) };
    }
    const token = await getGoogleAccessToken();
    if (!token) return { ok: false, head: Buffer.alloc(0) };
    const base = `https://storage.googleapis.com/storage/v1/b/${STORAGE_BUCKET}/o/${encodeURIComponent(objectPath)}`;
    let contentType: string | undefined; let size: number | undefined;
    try {
      const metaRes = await fetch(base, { headers: { Authorization: `Bearer ${token}` } });
      if (metaRes.ok) { const m: any = await metaRes.json(); contentType = m.contentType; size = Number(m.size || 0); }
    } catch { /* metadata optional */ }
    let head = Buffer.alloc(0); let ok = false;
    try {
      const mediaRes = await fetch(`${base}?alt=media`, { headers: { Authorization: `Bearer ${token}`, Range: `bytes=0-${HQ_SCAN_HEAD_BYTES - 1}` } });
      if (mediaRes.ok || mediaRes.status === 206) { head = Buffer.from(await mediaRes.arrayBuffer()); ok = true; }
    } catch { /* leave head empty */ }
    return { ok, contentType, size, head };
  }

  // Is an asset barred from streaming? PENDING or QUARANTINED are gated; a MISSING
  // scanStatus is a legacy (pre-Wave-3) asset, grandfathered as CLEAN.
  function hqScanBlocked(asset: any): boolean {
    // Only the server's scan stamps scannedAt, so a record claiming CLEAN without it was never scanned.
    return asset?.scanStatus === 'PENDING' || asset?.scanStatus === 'QUARANTINED' || (asset?.scanStatus === 'CLEAN' && !asset?.scannedAt);
  }
  function hqScanMessage(asset: any): string {
    if (asset?.scanStatus === 'QUARANTINED') return asset.scanReason || 'This file was quarantined by a security scan and cannot be opened.';
    return 'This file is still being scanned for safety. Please try again in a moment.';
  }

  // Verify the real MIME + enforce the allowlist/size/malware heuristic, then flip
  // scanStatus. Auth: any caller who may WRITE the scope (reuses canWriteHqScope).
  app.post('/api/hq/scan/:assetId', apiLimiter, authMiddleware, async (req: any, res: any) => {
    const assetId = String(req.params.assetId);
    const asset = await firestoreRead('orgAssets', assetId);
    if (!asset) return res.status(404).json({ error: 'Asset not found' });
    if (!await canWriteHqScope(req.uid, String(asset.scopeKind), String(asset.scopeId))) return res.status(403).json({ error: 'Forbidden' });
    return scanHqAsset(res, assetId, asset);
  });

  /** The whole object, straight from our bucket to our own scanner. */
  async function scanHqObjectWithClam(objectPath: string, clam: NonNullable<ReturnType<typeof clamConfigFromEnv>>) {
    const upstream = await hqObjectFetch(objectPath);
    if (!upstream?.ok || !upstream.body) return { status: 'unavailable' as const, detail: 'could not read the object' };
    return clamInstream(Readable.fromWeb(upstream.body as any), clam);
  }

  async function scanHqAsset(res: any, assetId: string, asset: any) {
    const source = asset.currentVersionId ? await firestoreRead('hqAssetVersions', String(asset.currentVersionId)) || asset : asset;
    const objectPath = source.storagePath || asset.storagePath;
    if (!objectPath) return res.status(404).json({ error: 'No stored object to scan' });
    if (!hqObjectPathInScope(asset, objectPath)) return res.status(403).json({ error: 'Forbidden' });

    const obj = await fetchHqObjectHead(String(objectPath));
    if (!obj.ok) {
      // Could not read the object — do NOT mark clean; leave it PENDING to be rescanned.
      return res.status(503).json({ error: 'Could not read the stored object to scan.', scanStatus: 'PENDING' });
    }
    const sniffed = sniffHqMime(obj.head);
    const verdict = runMalwareScan({
      declaredMime: String(asset.mimeType || ''), storedContentType: obj.contentType,
      sniffedMime: sniffed, sizeBytes: Number(obj.size || asset.sizeBytes || 0), head: obj.head,
    });
    // Whatever the heuristics pass goes on to antivirus, if we run one. Its answer decides what the file may claim.
    let engine = 'heuristics', engineNote = HEURISTICS_NOTE;
    if (verdict.clean) {
      const clam = clamConfigFromEnv();
      const record = verdictFromClam(clam ? await scanHqObjectWithClam(String(objectPath), clam) : null);
      if (record.outcome === 'pending') {
        console.error('[Content HQ] antivirus unavailable, file stays locked:', assetId);
        return res.status(503).json({ error: 'The file is waiting for the antivirus scanner.', scanStatus: 'PENDING' });
      }
      engine = record.engine; engineNote = record.note;
      if (record.outcome === 'blocked') { verdict.clean = false; verdict.reason = `Blocked: ${record.reason}`; }
    }
    const scanStatus = verdict.clean ? 'CLEAN' : 'QUARANTINED';
    await firestoreWrite('orgAssets', assetId, { scanStatus, scannedAt: Date.now(), scanReason: verdict.reason || '', scanEngine: engine, scanEngineNote: engineNote });
    // Durable server-side security audit (asset-scoped, append-only hqActivity).
    await firestoreCreate('hqActivity', {
      assetId, scopeKind: asset.scopeKind, scopeId: asset.scopeId,
      actorUid: '', actorName: 'Plajah security', actorKind: 'SYSTEM',
      action: verdict.clean ? 'SCANNED' : 'QUARANTINED', createdAt: Date.now(),
    });
    // Security stays silent until there is something to act on. A blocked file is, so its uploader hears about it.
    if (!verdict.clean && asset.uploadedByUid && asset.scanStatus !== 'QUARANTINED') {
      firestoreCreate('hqAuditLog', { kind: 'FILE_BLOCKED', assetId, name: String(asset.name || ''), reason: verdict.reason || '', scopeKind: String(asset.scopeKind || ''), scopeId: String(asset.scopeId || ''), actorUid: String(asset.uploadedByUid), createdAt: Date.now() }).catch(() => {});
      await firestoreCreate('notifications', {
        userId: String(asset.uploadedByUid), senderId: '', senderName: 'Plajah security', type: 'CONTENT', title: 'File blocked',
        message: `${asset.name} was blocked by a security scan. ${verdict.reason || ''}`.trim(), targetId: assetId, link: `content-hq:${assetId}`,
        isRead: false, timestamp: Date.now(),
      }).catch(() => {});
    }
    return res.json({ scanStatus, ...(verdict.reason ? { scanReason: verdict.reason } : {}), detectedMime: verdict.detectedMime || null });
  }

  // A player can't send an Authorization header, so an authorized viewer gets a short signed link to
  // sound or video. Access and the scan are checked again on every request, so revoking still works.
  // Dedicated key only: cron keys never sign media URLs. Signed URLs last hours, so rotating costs one refresh at most.
  const hqStreamSecret = () => process.env.HQ_STREAM_SECRET || '';
  const signHqStream = (assetId: string, uid: string, exp: string) =>
    nodeCrypto.createHmac('sha256', hqStreamSecret()).update(`${assetId}|${uid}|${exp}`).digest('hex');

  app.post('/api/hq/assets/:assetId/stream-ticket', apiLimiter, authMiddleware, async (req: any, res: any) => {
    const assetId = String(req.params.assetId);
    const asset = await firestoreRead('orgAssets', assetId);
    if (!await canAccessHqAsset(req.uid, asset)) {
      if (asset) logHqDenied(req.uid, assetId, asset);
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (hqScanBlocked(asset)) return res.status(409).json({ error: hqScanMessage(asset), code: `SCAN_${asset.scanStatus}` });
    if (asset.kind !== 'video' && asset.kind !== 'audio') return res.status(400).json({ error: 'Only sound and video stream.' });
    if (!hqStreamSecret()) return res.status(503).json({ error: 'Streaming is not configured.' });
    const exp = String(Date.now() + 60 * 60 * 1000);
    return res.json({ url: `/api/hq/stream/${encodeURIComponent(assetId)}/${encodeURIComponent(req.uid)}/${exp}/${signHqStream(assetId, req.uid, exp)}` });
  });

  app.get('/api/hq/stream/:assetId/:uid/:exp/:sig', apiLimiter, async (req: any, res: any) => {
    const { assetId, uid, exp, sig } = req.params;
    if (!hqStreamSecret() || !(Number(exp) > Date.now()) || !secretsEqual(sig, signHqStream(assetId, uid, exp))) return res.status(403).json({ error: 'Forbidden' });
    const asset = await firestoreRead('orgAssets', String(assetId));
    if (!await canAccessHqAsset(String(uid), asset)) return res.status(403).json({ error: 'Forbidden' });
    if (hqScanBlocked(asset)) return res.status(409).json({ error: hqScanMessage(asset), code: `SCAN_${asset.scanStatus}` });
    const source = asset?.currentVersionId ? await firestoreRead('hqAssetVersions', String(asset.currentVersionId)) || asset : asset;
    if (!source?.storagePath) return res.status(404).json({ error: 'Asset not found' });
    return streamHqAsset(req, res, asset, source);
  });

  // Gated sanctuary files, the same way: a short signed link, with access checked again on every request, so a lapsed
  // member stops at once. The object has no public URL.
  async function sanctuaryFileAccess(uid: string, col: string, id: string, path: string): Promise<boolean> {
    if (!SANCTUARY_ITEM_OWNER[col] || !id || id.includes('/')) return false;
    const item = await firestoreGetDeep(col, id);
    const owner = sanctuaryItemOwner(col, item);
    if (!item || !itemNamesGatedPath(item, owner, path)) return false;
    const [membership, unlock] = await Promise.all([firestoreRead('sanctuaryMemberships', `${owner}_${uid}`), firestoreRead('sanctuaryUnlocks', `${uid}_${id}`)]);
    return canOpenSanctuaryItem(item, uid, owner, membership?.status, !!unlock);
  }
  const signSanctuaryFile = (col: string, id: string, uid: string, exp: string, path: string) =>
    nodeCrypto.createHmac('sha256', hqStreamSecret()).update(`sanctuary|${col}|${id}|${uid}|${exp}|${path}`).digest('hex');

  app.post('/api/sanctuary/media-ticket', apiLimiter, authMiddleware, express.json(), async (req: any, res: any) => {
    const col = String(req.body?.col || ''), id = String(req.body?.id || ''), path = String(req.body?.path || '');
    if (!await sanctuaryFileAccess(req.uid, col, id, path)) return res.status(403).json({ error: 'Forbidden' });
    if (!hqStreamSecret()) return res.status(503).json({ error: 'Streaming is not configured.' });
    const exp = String(Date.now() + 60 * 60 * 1000);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ url: `/api/sanctuary/media/${encodeURIComponent(col)}/${encodeURIComponent(id)}/${encodeURIComponent(req.uid)}/${exp}/${signSanctuaryFile(col, id, req.uid, exp, path)}?p=${encodeURIComponent(path)}` });
  });

  app.get('/api/sanctuary/media/:col/:id/:uid/:exp/:sig', apiLimiter, async (req: any, res: any) => {
    const { col, id, uid, exp, sig } = req.params;
    const path = String(req.query.p || '');
    if (!hqStreamSecret() || !(Number(exp) > Date.now()) || !secretsEqual(sig, signSanctuaryFile(col, id, uid, exp, path))) return res.status(403).json({ error: 'Forbidden' });
    if (!await sanctuaryFileAccess(String(uid), String(col), String(id), path)) return res.status(403).json({ error: 'Forbidden' });
    res.setHeader('Cache-Control', 'private, no-store');
    return streamHqObject(req, res, path, path.split('/').pop() || 'file', '');
  });

  app.get('/api/hq/assets/:assetId/download', apiLimiter, authMiddleware, async (req: any, res: any) => {
    const asset = await firestoreRead('orgAssets', String(req.params.assetId));
    if (!await canAccessHqAsset(req.uid, asset)) {
      if (asset) logHqDenied(req.uid, String(req.params.assetId), asset);
      return res.status(403).json({ error: 'Forbidden' });
    }
    // Quarantine gate: never stream bytes for a PENDING/QUARANTINED asset.
    if (hqScanBlocked(asset)) return res.status(409).json({ error: hqScanMessage(asset), code: `SCAN_${asset.scanStatus}` });
    let source: any = asset;
    if (req.query.version) {
      const version = await firestoreRead('hqAssetVersions', String(req.query.version));
      if (!version || version.assetId !== req.params.assetId) return res.status(404).json({ error: 'Version not found' });
      source = version;
    } else if (asset?.currentVersionId) {
      source = await firestoreRead('hqAssetVersions', String(asset.currentVersionId)) || asset;
    }
    if (!source?.storagePath) return res.status(404).json({ error: 'Asset not found' });
    // Lightweight server-side download audit. Only on the initial (non-Range) request so
    // video seeking's many Range requests don't flood the trail. Best-effort, non-blocking.
    if (!req.headers.range) {
      firestoreCreate('hqActivity', { assetId: String(req.params.assetId), scopeKind: asset.scopeKind, scopeId: asset.scopeId,
        actorUid: req.uid, actorName: '', action: 'DOWNLOADED', createdAt: Date.now() }).catch(() => {});
    }
    return streamHqAsset(req, res, asset, source);
  });

  // Stage Announcements inbox (services/ambo/stageInbox.ts): the operator's Stage pulls each
  // department/guest upload through here — the stage-inbox/ Storage prefix has no client read.
  // Org owner/admins and ACTIVE members may stream; the path must belong to that org's item.
  app.get('/api/stage/inbox/:orgId/:itemId/file', apiLimiter, authMiddleware, async (req: any, res: any) => {
    const orgId = String(req.params.orgId);
    const item = await firestoreRead(`organizations/${encodeURIComponent(orgId)}/stageInbox`, encodeURIComponent(String(req.params.itemId)));
    if (!item?.storagePath || !String(item.storagePath).startsWith(`stage-inbox/${orgId}/`)) return res.status(404).json({ error: 'Upload not found' });
    if (item.uploaderUid !== req.uid && !await canAccessHqAsset(req.uid, { scopeKind: 'org', scopeId: orgId })) return res.status(403).json({ error: 'Forbidden' });
    return streamHqObject(req, res, String(item.storagePath), item.fileName || 'upload', item.mimeType || 'application/octet-stream');
  });

  // Class feed media (services/sharedClassroomService). The file is a private Content HQ asset owned
  // by the uploader's account, or by the org for its admins, staff and volunteers
  // (services/classClubOwnership); the class holds only a copy record (clubPhotos) pointing at it.
  // Storage rules can't see class rosters, so class members get the bytes through this route.
  async function classClubAccess(uid: string, kind: string, classId: string) {
    if (kind !== 'classroom' && kind !== 'churchProgram') return null;
    const col = kind === 'classroom' ? 'classrooms' : 'churchPrograms';
    const cls = await firestoreRead(col, encodeURIComponent(classId));
    if (!cls) return null;
    if (kind === 'classroom') {
      const isClassTeacher = cls.ownerId === uid;
      const roster = await firestoreRead(`classrooms/${encodeURIComponent(classId)}/private`, 'roster');
      const isClassStudent = (roster?.enrolledStudents || cls.enrolledStudents || []).includes(uid);
      return isClassTeacher || isClassStudent ? { col, orgId: '', isClassTeacher, isClassStudent, org: null } : null;
    }
    const orgId = String(cls.orgId || '');
    const org = orgId ? await firestoreRead('organizations', encodeURIComponent(orgId)) : null;
    const isClassTeacher = (cls.teacherUids || []).includes(uid) || (!!org && (org.creatorId === uid || (org.admins || []).includes(uid)));
    const isClassStudent = (cls.studentUids || []).includes(uid);
    return isClassTeacher || isClassStudent ? { col, orgId, isClassTeacher, isClassStudent, org } : null;
  }

  app.post('/api/class-club/:kind/:classId/media/prepare', apiLimiter, authMiddleware, express.json(), async (req: any, res: any) => {
    const uid: string = req.uid;
    const access = await classClubAccess(uid, String(req.params.kind), String(req.params.classId));
    if (!access) return res.status(403).json({ error: 'You are not on this class roster' });
    const mimeType = String(req.body?.mimeType || '').toLowerCase();
    const name = String(req.body?.fileName || 'upload').slice(0, 200);
    const sizeBytes = Math.max(0, Number(req.body?.sizeBytes || 0));
    if (!/^(image\/(?!svg)|video\/|audio\/)/.test(mimeType)) return res.status(400).json({ error: 'Only images, video and audio can be shared to a class' });

    const { resolveClubUploadScope } = await import('./services/classClubOwnership.js');
    const scope = resolveClubUploadScope({ uid, orgId: access.orgId, isClassTeacher: access.isClassTeacher, isClassStudent: access.isClassStudent, org: access.org as any });

    const assets = await queryFirebase('orgAssets', [{ field: 'scopeId', value: scope.id }], 2000);
    const usedBytes = assets.reduce((sum: number, a: any) => sum + (a.deletedAt ? 0 : Number(a.sizeBytes || 0)), 0);
    const capBytes = await resolveHqCapBytes(scope.kind, scope.id, uid);
    if (capBytes > 0 && usedBytes + sizeBytes > capBytes) return res.status(413).json({ error: 'Storage is full', code: 'OVER_CAP', scopeKind: scope.kind });

    const assetId = nodeCrypto.randomUUID().replace(/-/g, '');
    const versionId = nodeCrypto.randomUUID().replace(/-/g, '');
    const storagePath = `protected-hq/${scope.kind}/${scope.id}/${assetId}/${name.replace(/[^\w.\-]+/g, '_')}`;
    const now = Date.now();
    const kindLabel = mimeType.startsWith('image/') ? 'image' : mimeType.startsWith('video/') ? 'video' : 'audio';
    await firestoreWrite('orgAssets', assetId, {
      id: assetId, scopeKind: scope.kind, scopeId: scope.id, uploadedByUid: uid, name, kind: kindLabel, mimeType,
      url: `/api/hq/assets/${assetId}/download`, storagePath, sizeBytes, folder: 'Class uploads', status: 'DRAFT',
      scanStatus: 'PENDING', versionCount: 1, currentVersionId: versionId, uploadedAt: now,
    }, true);
    await firestoreWrite('hqAssetVersions', versionId, { id: versionId, assetId, version: 1, storagePath, name, mimeType, sizeBytes, uploadedByUid: uid, createdAt: now }, true);
    return res.json({ assetId, storagePath, scopeKind: scope.kind, scopeId: scope.id });
  });

  // After the bytes land: record the real size (the storage count must not trust the client) and scan.
  app.post('/api/class-club/:kind/:classId/media/:assetId/finish', apiLimiter, authMiddleware, async (req: any, res: any) => {
    const assetId = String(req.params.assetId);
    const asset = await firestoreRead('orgAssets', assetId);
    if (!asset || asset.uploadedByUid !== req.uid) return res.status(404).json({ error: 'Upload not found' });
    if (!hqObjectPathInScope(asset, asset.storagePath)) return res.status(403).json({ error: 'Forbidden' });
    const obj = await fetchHqObjectHead(String(asset.storagePath));
    if (obj.ok && obj.size) await firestoreWrite('orgAssets', assetId, { sizeBytes: Number(obj.size) });
    return scanHqAsset(res, assetId, asset);
  });

  // A failed upload must not leave a record counting against anyone's storage.
  app.post('/api/class-club/:kind/:classId/media/:assetId/abort', apiLimiter, authMiddleware, async (req: any, res: any) => {
    const assetId = String(req.params.assetId);
    const asset = await firestoreRead('orgAssets', assetId);
    if (!asset || asset.uploadedByUid !== req.uid || asset.scanStatus !== 'PENDING') return res.status(404).json({ error: 'Upload not found' });
    if (asset.currentVersionId) await firestoreDeleteDoc('hqAssetVersions', String(asset.currentVersionId));
    await firestoreDeleteDoc('orgAssets', assetId);
    return res.json({ ok: true });
  });

  app.get('/api/class-club/:kind/:classId/photos/:photoId/file', apiLimiter, authMiddleware, async (req: any, res: any) => {
    const classId = String(req.params.classId);
    const access = await classClubAccess(req.uid, String(req.params.kind), classId);
    if (!access) return res.status(403).json({ error: 'Forbidden' });
    const copy = await firestoreRead(`${access.col}/${encodeURIComponent(classId)}/clubPhotos`, encodeURIComponent(String(req.params.photoId)));
    if (!copy?.assetId) return res.status(404).json({ error: 'Not found' });
    const asset = await firestoreRead('orgAssets', encodeURIComponent(String(copy.assetId)));
    // The owner deleted their file: the copy has nothing left to show.
    if (!asset || asset.deletedAt) return res.status(410).json({ error: 'The owner removed this file', code: 'ORIGINAL_REMOVED' });
    // A copy can only point at its own uploader's file, so a member can't pull someone else's asset by id.
    if (asset.uploadedByUid !== copy.uploadedByUid) return res.status(403).json({ error: 'Forbidden' });
    if (hqScanBlocked(asset)) return res.status(409).json({ error: hqScanMessage(asset), code: `SCAN_${asset.scanStatus}` });
    return streamHqAsset(req, res, asset, asset);
  });

  // Server-authoritative storage-cap check the client MUST pass before an HQ upload. Computes the
  // scope's used bytes + the entitlement's tier cap and rejects over-cap uploads (413).
  // Content HQ on B2: resumable uploads + erase. Off until HQ_B2_ENABLED=1 (routes/hqB2.ts).
  app.use('/api/hq/b2', apiLimiter, express.json({ limit: '64kb' }), createHqB2Router(liveHqB2Deps({ canWriteScope: canWriteHqScope, capBytes: resolveHqCapBytes })));

  app.post('/api/hq/quota-check', apiLimiter, authMiddleware, express.json(), async (req: any, res: any) => {
    const uid: string = req.uid;
    const scopeKind = String(req.body?.scopeKind || '');
    const scopeId = String(req.body?.scopeId || '');
    const incomingBytes = Math.max(0, Number(req.body?.incomingBytes || 0));
    if (!['user', 'org', 'business'].includes(scopeKind) || !scopeId) {
      return res.status(400).json({ error: 'scopeKind (user|org|business) and scopeId are required' });
    }
    if (!await canWriteHqScope(uid, scopeKind, scopeId)) return res.status(403).json({ error: 'Forbidden' });

    const assets = await queryFirebase('orgAssets', [{ field: 'scopeId', value: scopeId }], 2000);
    const usedBytes = assets.reduce((sum: number, a: any) => sum + (a.deletedAt ? 0 : Number(a.sizeBytes || 0)), 0);
    const capBytes = await resolveHqCapBytes(scopeKind, scopeId, uid);
    if (capBytes > 0 && usedBytes + incomingBytes > capBytes) {
      // Durable server-side audit of the rejection (no asset exists yet → hqAuditLog).
      firestoreCreate('hqAuditLog', { kind: 'QUOTA_REJECTED', scopeKind, scopeId, actorUid: uid,
        usedBytes, capBytes, incomingBytes, createdAt: Date.now() }).catch(() => {});
      return res.status(413).json({ error: 'Content HQ storage cap exceeded', code: 'OVER_CAP', usedBytes, capBytes, incomingBytes });
    }
    return res.json({ ok: true, usedBytes, capBytes });
  });

  // ── Account-free share/review link (Content HQ Wave 2) ─────────────────────
  // A share link is a bearer capability: `shareId` names the row, the raw `token`
  // (only its SHA-256 lives in Firestore) authenticates. Every guest action below
  // re-validates the link server-side — exists, not revoked, not expired, token
  // matches (timing-safe) — before touching anything. Guests never learn the
  // protected storage path; bytes flow only through the tokenized stream. Writes
  // use the server's Firestore creds so firestore.rules stay fully locked to guests.
  async function loadValidShare(shareId: string, token: string): Promise<{ share: any; asset: any } | null> {
    const share = await firestoreRead('hqShareLinks', String(shareId || ''));
    if (!share || share.revokedAt || (share.expiresAt && share.expiresAt < Date.now())) return null;
    const hash = nodeCrypto.createHash('sha256').update(String(token || '')).digest('hex');
    const a = Buffer.from(hash); const b = Buffer.from(String(share.tokenHash || ''));
    if (a.length !== b.length || !nodeCrypto.timingSafeEqual(a, b)) return null;
    const asset = await firestoreRead('orgAssets', String(share.assetId));
    if (!asset || asset.deletedAt || (asset.access || 'open') !== 'open') return null;
    return { share, asset };
  }

  const clip = (v: any, max: number) => String(v ?? '').trim().slice(0, max);
  const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

  app.get('/api/hq/share/:shareId/:token/download', apiLimiter, async (req: any, res: any) => {
    const valid = await loadValidShare(String(req.params.shareId), String(req.params.token));
    // Viewing the asset is the whole point of a review link, so bytes are served for any
    // enabled link (download / comment / approval). allowDownload only drives the UI's
    // "Download" affordance — a browser can already save any <video>/<img> source it renders.
    if (!valid || !(valid.share.allowDownload || valid.share.allowComments || valid.share.allowApproval)) {
      return res.status(403).json({ error: 'Share unavailable' });
    }
    const { share, asset } = valid;
    // Quarantine gate: a guest link must never stream a non-CLEAN asset.
    if (hqScanBlocked(asset)) return res.status(409).json({ error: hqScanMessage(asset), code: `SCAN_${asset.scanStatus}` });
    if (!asset?.storagePath) return res.status(404).json({ error: 'Asset not found' });
    const source = asset.currentVersionId ? await firestoreRead('hqAssetVersions', String(asset.currentVersionId)) || asset : asset;
    return streamHqAsset(req, res, asset, source);
  });

  // Review context for the account-free reviewer page (no protected path leaked).
  app.get('/api/hq/share/:shareId/:token', apiLimiter, async (req: any, res: any) => {
    const valid = await loadValidShare(String(req.params.shareId), String(req.params.token));
    if (!valid) return res.status(403).json({ error: 'This review link is no longer available.' });
    const { share, asset } = valid;
    const versions = (await queryFirebase('hqAssetVersions', [{ field: 'assetId', value: asset.id }], 100))
      .sort((a: any, b: any) => (b.version || 0) - (a.version || 0))
      .map((v: any) => ({ id: v.id, version: v.version, name: v.name, mimeType: v.mimeType, sizeBytes: v.sizeBytes, createdAt: v.createdAt }));
    const currentVersion = versions.find((v: any) => v.id === asset.currentVersionId) || versions[0] || null;
    const comments = (await queryFirebase('hqComments', [{ field: 'assetId', value: asset.id }], 500))
      .filter((c: any) => c.visibility !== 'INTERNAL')
      .sort((a: any, b: any) => (a.createdAt || 0) - (b.createdAt || 0))
      // Strip uids and guest emails — other reviewers see only names + timecoded feedback.
      .map((c: any) => ({ id: c.id, authorName: c.authorName || 'Reviewer', authorKind: c.authorKind || 'MEMBER',
        body: c.body, timeStartSeconds: c.timeStartSeconds, resolved: !!c.resolved, createdAt: c.createdAt }));
    const decisions = (await queryFirebase('hqGuestDecisions', [{ field: 'shareId', value: share.id }], 25))
      .sort((a: any, b: any) => (b.createdAt || 0) - (a.createdAt || 0));
    res.setHeader('Cache-Control', 'private, no-store');
    // Quarantine state is surfaced (not the media) so the reviewer page can show a
    // "still being scanned / unavailable" state instead of a broken preview. Legacy
    // assets with no scanStatus are treated as CLEAN.
    const scanStatus = asset.scanStatus || 'CLEAN';
    return res.json({
      asset: { id: asset.id, title: asset.name, kind: asset.kind, status: asset.status || 'DRAFT',
        versionCount: asset.versionCount || versions.length || 1, scanStatus },
      currentVersion, versions, comments,
      flags: { allowComments: !!share.allowComments, allowApproval: !!share.allowApproval,
        allowDownload: !!share.allowDownload, requireEmail: !!share.requireEmail },
      label: share.label || '',
      decision: decisions[0] ? { decision: decisions[0].decision, note: decisions[0].note, guestName: decisions[0].guestName, createdAt: decisions[0].createdAt } : null,
    });
  });

  // Guest comment — gated on allowComments; written with the server's creds as authorKind:'GUEST'.
  app.post('/api/hq/share/:shareId/:token/comment', apiLimiter, express.json({ limit: '16kb' }), async (req: any, res: any) => {
    const valid = await loadValidShare(String(req.params.shareId), String(req.params.token));
    if (!valid) return res.status(403).json({ error: 'This review link is no longer available.' });
    const { share, asset } = valid;
    if (!share.allowComments) return res.status(403).json({ error: 'Comments are turned off for this link.' });
    const body = clip(req.body?.body, 4000);
    const guestName = clip(req.body?.guestName, 120);
    const guestEmail = clip(req.body?.guestEmail, 200);
    if (!body) return res.status(400).json({ error: 'Write a comment first.' });
    if (!guestName) return res.status(400).json({ error: 'Add your name so the team knows who left this.' });
    if (share.requireEmail && !isEmail(guestEmail)) return res.status(400).json({ error: 'A valid email is required to comment on this link.' });
    const timecodeMs = Number(req.body?.timecodeMs);
    const comment = {
      assetId: asset.id, versionId: String(asset.currentVersionId || ''),
      authorUid: '', authorName: guestName, authorKind: 'GUEST',
      ...(guestEmail ? { guestEmail } : {}),
      // firestoreCreate serializes JS numbers as integerValue, so store whole seconds (a
      // fractional value would be rejected by the Firestore REST API and the write would fail).
      body, ...(Number.isFinite(timecodeMs) && timecodeMs >= 0 ? { timeStartSeconds: Math.round(timecodeMs / 1000) } : {}),
      visibility: 'EVERYONE', resolved: false, createdAt: Date.now(),
    };
    const id = await firestoreCreate('hqComments', comment);
    await firestoreCreate('hqActivity', { assetId: asset.id, scopeKind: asset.scopeKind, scopeId: asset.scopeId,
      actorUid: '', actorName: guestName, actorKind: 'GUEST', action: 'COMMENTED', createdAt: Date.now() });
    return res.json({ ok: true, comment: { id, authorName: guestName, authorKind: 'GUEST', body,
      timeStartSeconds: comment.timeStartSeconds, resolved: false, createdAt: comment.createdAt } });
  });

  // Guest decision — gated on allowApproval; records an HqGuestDecision, moves the asset
  // status, and notifies the link's creator + asset owner (same deep link authed reviews use).
  app.post('/api/hq/share/:shareId/:token/decision', apiLimiter, express.json({ limit: '16kb' }), async (req: any, res: any) => {
    const valid = await loadValidShare(String(req.params.shareId), String(req.params.token));
    if (!valid) return res.status(403).json({ error: 'This review link is no longer available.' });
    const { share, asset } = valid;
    if (!share.allowApproval) return res.status(403).json({ error: 'Approvals are turned off for this link.' });
    const decision = String(req.body?.decision || '');
    if (decision !== 'APPROVED' && decision !== 'CHANGES_REQUESTED') return res.status(400).json({ error: 'Choose Approve or Request changes.' });
    const guestName = clip(req.body?.guestName, 120);
    const guestEmail = clip(req.body?.guestEmail, 200);
    const note = clip(req.body?.note, 2000);
    if (!guestName) return res.status(400).json({ error: 'Add your name to record this decision.' });
    if (share.requireEmail && !isEmail(guestEmail)) return res.status(400).json({ error: 'A valid email is required to decide on this link.' });
    const rec = { shareId: share.id, assetId: asset.id, versionId: String(asset.currentVersionId || ''),
      decision, ...(note ? { note } : {}), guestName, ...(guestEmail ? { guestEmail } : {}), createdAt: Date.now() };
    await firestoreCreate('hqGuestDecisions', rec);
    await firestoreWrite('orgAssets', asset.id, decision === 'APPROVED'
      ? { status: 'APPROVED', approvedAt: Date.now() } : { status: 'CHANGES_REQUESTED' });
    await firestoreCreate('hqActivity', { assetId: asset.id, scopeKind: asset.scopeKind, scopeId: asset.scopeId,
      actorUid: '', actorName: guestName, actorKind: 'GUEST', action: decision, createdAt: Date.now() });
    // Notify the person who created the link and (for orgs) the org owner.
    const recipients = new Set<string>();
    if (share.createdByUid) recipients.add(String(share.createdByUid));
    if (asset.scopeKind === 'user' && asset.scopeId) recipients.add(String(asset.scopeId));
    if (asset.scopeKind === 'org') {
      const org = await firestoreRead('organizations', String(asset.scopeId));
      if (org?.creatorId) recipients.add(String(org.creatorId));
    }
    if (asset.scopeKind === 'business') {
      const page = await businessPageWithSeats(String(asset.scopeId));
      if (page?.ownerId) recipients.add(String(page.ownerId));
    }
    const verb = decision === 'APPROVED' ? 'approved' : 'requested changes on';
    await Promise.all([...recipients].map(userId => firestoreCreate('notifications', {
      userId, senderId: '', senderName: guestName, type: 'CONTENT', title: decision === 'APPROVED' ? 'Asset approved' : 'Changes requested',
      message: `${guestName} ${verb} ${asset.name}.`, targetId: asset.id, link: `content-hq:${asset.id}`,
      isRead: false, timestamp: Date.now(),
    })));
    return res.json({ ok: true, decision, status: decision === 'APPROVED' ? 'APPROVED' : 'CHANGES_REQUESTED' });
  });

  // ── Content HQ retention cleanup worker (Wave 3) ───────────────────────────
  // Permanently purges soft-deleted assets whose 30-day retention window has elapsed:
  // every Storage object under protected-hq/ (the asset + all its versions) AND every
  // associated Firestore doc (asset, versions, comments, reviews, activity, guest
  // decisions, share links). Also expires dead share links past their expiresAt.
  // Idempotent (deleting an already-gone object/doc is a no-op) and capped per run
  // (?limit=N, default 25, max 100) so a single invocation stays bounded.
  //
  // Auth: an admin/cron secret, reusing the same pattern as /api/cron/publish-due-posts —
  //   POST /api/hq/retention/sweep?key=<ADMIN_SEED_KEY|CRON_SECRET>
  //   (or header  x-cron-key: <secret>)
  // Cloud Scheduler calls this daily: scripts/scheduler/setup-hq-retention.sh. Each purge is written to the
  // durable hqAuditLog collection (which SURVIVES the asset, whose own hqActivity is
  // deleted in the same sweep).
  app.post('/api/hq/retention/sweep', express.json(), async (req: any, res: any) => {
    const key = req.headers['x-cron-key'];
    if (!secretsEqual(key, process.env.ADMIN_SEED_KEY) && !secretsEqual(key, process.env.CRON_SECRET)) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const now = Date.now();
    const cap = Math.max(1, Math.min(Number(req.query.limit) || 25, 100));
    const summary = { sweptAssets: 0, purgedObjects: 0, purgedDocs: 0, expiredShares: 0, assetIds: [] as string[] };
    const CHILD_COLLECTIONS = ['hqAssetVersions', 'hqComments', 'hqReviewRequests', 'hqActivity', 'hqGuestDecisions', 'hqShareLinks'];
    try {
      // 1) Assets whose retention window elapsed. The deletedAt post-filter guards against
      //    any restored asset (retentionDeleteAt cleared to null) slipping through.
      const expired = (await fsQueryDocs('orgAssets', [{ field: 'retentionDeleteAt', op: 'LESS_THAN_OR_EQUAL', value: now }], cap))
        .filter(a => a.data.deletedAt);
      for (const { id, data } of expired) {
        // Storage objects: the asset original + every version's object.
        const versions = await fsQueryDocs('hqAssetVersions', [{ field: 'assetId', op: 'EQUAL', value: id }], 500);
        const objectPaths = new Set<string>();
        // Never delete an object outside this file's own space, whatever its record claims.
        if (hqObjectPathInScope(data, data.storagePath)) objectPaths.add(String(data.storagePath));
        for (const v of versions) if (hqObjectPathInScope(data, v.data.storagePath)) objectPaths.add(String(v.data.storagePath));
        for (const p of objectPaths) { if (await deleteHqStorageObject(p)) summary.purgedObjects++; }
        // Firestore docs across every associated collection.
        for (const coll of CHILD_COLLECTIONS) {
          const docs = await fsQueryDocs(coll, [{ field: 'assetId', op: 'EQUAL', value: id }], 500);
          for (const d of docs) { if (await fsDelete(`${coll}/${d.id}`)) summary.purgedDocs++; }
        }
        await fsDelete(`orgAssetText/${id}`);
        if (await fsDelete(`orgAssets/${id}`)) summary.purgedDocs++;
        summary.sweptAssets++; summary.assetIds.push(id);
        // Durable audit that outlives the asset (its hqActivity was just deleted).
        await firestoreCreate('hqAuditLog', { kind: 'RETENTION_PURGE', assetId: id,
          scopeKind: String(data.scopeKind || ''), scopeId: String(data.scopeId || ''), name: String(data.name || ''),
          objectCount: objectPaths.size, createdAt: now });
      }
      // 2) Dead share links past their expiry, independent of any asset purge.
      const deadShares = await fsQueryDocs('hqShareLinks', [{ field: 'expiresAt', op: 'LESS_THAN_OR_EQUAL', value: now }], cap);
      for (const s of deadShares) { if (await fsDelete(`hqShareLinks/${s.id}`)) summary.expiredShares++; }
      // 3) The Media Library's trash runs on the same clock.
      const media = await sweepMediaTrash(now, cap);
      return res.json({ ok: true, ...summary, mediaPurged: media.purged, mediaFailed: media.failed });
    } catch (err: any) {
      console.error('[Content HQ] retention sweep failed:', err?.message || err);
      return res.status(500).json({ error: err?.message || 'sweep failed' });
    }
  });

  // Permanently delete one Storage object under the project bucket (idempotent — a
  // 404 counts as success). Server-side only; guests/clients never reach protected-hq.
  async function deleteHqStorageObject(objectPath: string): Promise<boolean> {
    if (isB2Path(objectPath)) {
      const cfg = objectStoreConfigFromEnv();
      if (!cfg) return false;
      return deleteHqB2Objects([objectPath], { s3: () => cfg }).then(() => true, () => false);
    }
    const token = await getGoogleAccessToken();
    if (!token) return false;
    const url = `https://storage.googleapis.com/storage/v1/b/${STORAGE_BUCKET}/o/${encodeURIComponent(objectPath)}`;
    try {
      const r = await fetch(url, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
      return r.ok || r.status === 404;
    } catch { return false; }
  }

  // ── Terra: the Open Listing Record feed (public, mirrorable) ───────────────
  // OLR is a RESO-Data-Dictionary-aligned projection of listing data, published
  // openly so anyone can mirror it. This is Terra's OUTBOUND distribution story:
  // rather than queueing for a syndication slot on a closed portal, we publish an
  // open standard and let consumers come to it. Paging is RESO-style — take the
  // `nextSince` from a response and pass it back as ?since=.
  app.get('/api/terra/olr', apiLimiter, async (req: any, res) => {
    try {
      const since = typeof req.query.since === 'string' ? req.query.since : undefined;
      const max = Math.max(1, Math.min(Number(req.query.limit) || 200, 500));
      if (since && Number.isNaN(Date.parse(since))) {
        return res.status(400).json({ error: 'since must be an ISO 8601 datetime' });
      }

      const { fetchPublishableListings } = await import('./services/terra/terraService.js');
      const { buildFeedPage } = await import('./services/terra/olr.js');
      const records = await fetchPublishableListings({ since, max });

      res.set('Cache-Control', 'public, max-age=300');
      res.json(buildFeedPage(records));
    } catch (err: any) {
      console.error('[Terra] OLR feed failed:', err?.message || err);
      res.status(500).json({ error: err?.message || 'feed unavailable' });
    }
  });

  // A single Open Listing Record, with its content hash for verification.
  app.get('/api/terra/olr/:listingKey', apiLimiter, async (req: any, res) => {
    const key = String(req.params.listingKey || '').trim();
    if (!key || key.length > 128) return res.status(400).json({ error: 'valid listingKey required' });
    try {
      const { fetchListing } = await import('./services/terra/terraService.js');
      const { toPublicRecord } = await import('./services/terra/olr.js');
      const record = await fetchListing(key);
      if (!record) return res.status(404).json({ error: 'not found' });
      res.set('Cache-Control', 'public, max-age=300');
      res.json(toPublicRecord(record));
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'lookup failed' });
    }
  });

  // Machine-readable description of the feed: version, licence, attribution.
  app.get('/api/terra/olr-schema', apiLimiter, async (_req, res) => {
    try {
      const olr = await import('./services/terra/olr.js');
      res.set('Cache-Control', 'public, max-age=3600');
      res.json({
        olrVersion: olr.OLR_VERSION,
        resoDataDictionary: olr.RESO_DD_TARGET,
        license: olr.OLR_LICENSE,
        licenseUrl: olr.OLR_LICENSE_URL,
        specUrl: 'https://github.com/plajah/terra/blob/main/docs/OPEN_LISTING_RECORD.md',
        feedUrl: '/api/terra/olr',
        paging: { cursorParam: 'since', cursorField: 'ModificationTimestamp', limitParam: 'limit', maxLimit: 500 },
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'schema unavailable' });
    }
  });

  // Recount followerCount/followingCount from the `follows` collection (source of truth). The client
  // counters are +/-1 increments and drift on approvals, blocks and failed halves of a batch.
  // Idempotent (writes absolute values). Self only; admins may pass { uid } for anyone.
  app.post('/api/social/reconcile-counts', authMiddleware, express.json({ limit: '2kb' }), async (req: any, res: any) => {
    try {
      const callerUid: string = req.uid;
      const wanted = typeof req.body?.uid === 'string' && req.body.uid ? String(req.body.uid) : callerUid;
      if (!/^[A-Za-z0-9_-]{6,128}$/.test(wanted)) return res.status(400).json({ error: 'invalid uid' });
      if (wanted !== callerUid) {
        const isAdminCaller = await fetchFirebaseDoc('admins', callerUid);
        if (!isAdminCaller) return res.status(403).json({ error: 'Admin access required to reconcile another user' });
      }
      const projectId = 'gen-lang-client-0665118474';
      const dbId = 'plajah-prod';
      const countWhere = async (field: string, value: string): Promise<number | null> => {
        const r = await fetch(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents:runAggregationQuery`, {
          method: 'POST',
          headers: { ...(await firestoreAuthHeaders()), 'Content-Type': 'application/json' },
          body: JSON.stringify({ structuredAggregationQuery: {
            structuredQuery: { from: [{ collectionId: 'follows' }], where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: value } } } },
            aggregations: [{ alias: 'n', count: {} }],
          } }),
        });
        if (!r.ok) return null;
        const j: any = await r.json();
        const n = j?.[0]?.result?.aggregateFields?.n?.integerValue;
        return n === undefined ? null : Number(n);
      };
      const [followerCount, followingCount] = await Promise.all([countWhere('followingId', wanted), countWhere('followerId', wanted)]);
      if (followerCount === null || followingCount === null) return res.status(502).json({ error: 'count unavailable' });
      await firestoreWrite('users', wanted, { followerCount, followingCount }, true);
      res.json({ uid: wanted, followerCount, followingCount });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'reconcile failed' });
    }
  });

  // Admin-gated manual ingestion run (mirrors /api/sports/ingest).
  app.post('/api/terra/ingest', authMiddleware, express.json({ limit: '32kb' }), async (req: any, res) => {
    const isAdmin = await fetchFirebaseDoc('admins', req.uid);
    if (!isAdmin) return res.status(403).json({ error: 'Admin access required' });

    try {
      const { scope = 'standard', feeds, maxParcels } = req.body ?? {};
      if (!['lite', 'standard', 'deep'].includes(scope)) {
        return res.status(400).json({ error: 'scope must be lite, standard, or deep' });
      }
      if (feeds && (!Array.isArray(feeds) || feeds.length > 12)) {
        return res.status(400).json({ error: 'feeds must be an array of up to 12 feed ids' });
      }

      const { runTerraIngestionWorker } = await import('./services/terraIngestionWorker.js');
      const summary = await runTerraIngestionWorker({
        scope,
        feeds,
        maxParcels: Number.isFinite(maxParcels) ? Math.max(0, Math.min(50000, Number(maxParcels))) : undefined,
        reason: 'manual_api',
      });
      res.json(summary);
    } catch (err: any) {
      console.error('[Terra Ingestion] Manual run failed:', err?.message || err);
      res.status(500).json({ error: err?.message || 'Terra ingestion failed' });
    }
  });

  // ── Cron trigger for Terra ingestion ─────────────────────────────────────────
  // Cloud Run scales to zero, so the worker's in-process 24h setInterval almost
  // never fires (the container is recycled long before the timer elapses). The
  // durable driver is an EXTERNAL scheduler (Cloud Scheduler) hitting this route
  // once a day with the shared secret in TERRA_CRON_KEY. Kept separate from the
  // admin-user route above because a scheduler carries no Firebase ID token.
  // Single-flight in the worker means this can't overlap a warm/startup pass.
  app.post('/api/terra/cron/ingest', express.json({ limit: '4kb' }), async (req: any, res) => {
    const expected = process.env.TERRA_CRON_KEY || '';
    const provided = String(req.get('x-terra-cron-key') || '');
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    if (!expected || a.length !== b.length || !nodeCrypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ error: 'invalid or missing cron key' });
    }
    try {
      const scope = ['lite', 'standard', 'deep'].includes(req.body?.scope) ? req.body.scope : 'standard';
      const { runTerraIngestionWorker } = await import('./services/terraIngestionWorker.js');
      const summary = await runTerraIngestionWorker({ scope, reason: 'cron' });
      res.json(summary);
    } catch (err: any) {
      console.error('[Terra Ingestion] Cron run failed:', err?.message || err);
      res.status(500).json({ error: err?.message || 'Terra ingestion failed' });
    }
  });

  // ── Terra ingestion status (public, read-only) ───────────────────────────────
  // The visibility that was missing: is ingestion actually running, what did the
  // last run save, and how far has the parcel cursor walked the city? Reads the
  // stable pointers the worker maintains — no query, no index.
  app.get('/api/terra/status', apiLimiter, async (_req, res) => {
    try {
      const { fsGet } = await import('./services/firebaseAdminRest.js');
      const [latestDoc, cursorDoc]: any[] = await Promise.all([
        fsGet('terraIngestionRuns/latest'), // NOT `__latest__` — that id form is reserved by Firestore
        fsGet('terraIngestionRuns/__cursor__detroit_parcels'),
      ]);
      const lastRun = latestDoc?.data ?? null;
      const rawOffset = cursorDoc ? Number(cursorDoc.offset) : 0;
      const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? rawOffset : 0;
      const TOTAL_PARCELS = 377863; // Detroit parcel_file_current, republished daily
      res.json({
        workerEnabled: process.env.TERRA_INGESTION_WORKER === 'true',
        cronConfigured: !!process.env.TERRA_CRON_KEY,
        lastRun,
        parcelCursor: offset,
        approxTotalParcels: TOTAL_PARCELS,
        approxParcelProgressPct: Math.min(100, Math.round((offset / TOTAL_PARCELS) * 1000) / 10),
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'status unavailable' });
    }
  });

  // Get event by ID (public)
  app.get('/api/events/list', async (req, res) => {
    try {
      const projectId = 'gen-lang-client-0665118474';
      const dbId = 'plajah-prod';
      const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents:runQuery`;
      const body = { structuredQuery: { from: [{ collectionId: 'plajahEvents' }], where: { fieldFilter: { field: { fieldPath: 'status' }, op: 'IN', value: { arrayValue: { values: [{ stringValue: 'ON_SALE' }, { stringValue: 'PUBLISHED' }] } } } }, orderBy: [{ field: { fieldPath: 'startDate' }, direction: 'ASCENDING' }], limit: 50 } };
      const qRes = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const docs: any[] = await qRes.json();
      const events = docs.filter((d: any) => d.document).map((d: any) => {
        const f = d.document.fields;
        return { id: d.document.name.split('/').pop(), title: f.title?.stringValue, type: f.type?.stringValue, status: f.status?.stringValue, startDate: parseInt(f.startDate?.integerValue ?? '0'), coverImage: f.coverImage?.stringValue, city: f.city?.stringValue, venueName: f.venueName?.stringValue, creatorName: f.creatorName?.stringValue, creatorPhotoURL: f.creatorPhotoURL?.stringValue, totalSold: parseInt(f.totalSold?.integerValue ?? '0'), totalCapacity: parseInt(f.totalCapacity?.integerValue ?? '0') };
      });
      res.json({ events });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── YouTube highlight resolver ─────────────────────────────────────────────
  // Turns a search query into the top *embeddable* video id via the YouTube Data
  // API v3, so dynamic highlights (per-match, movie trailers, etc.) can play in an
  // inline iframe instead of opening a new tab. Requires YOUTUBE_API_KEY in the
  // Cloud Run environment (store it in Secret Manager, never in the client). The
  // key stays server-side; the browser only ever calls this endpoint. Cached in
  // memory for 24h because Data API search costs 100 quota units/call (default
  // quota 10,000/day ≈ 100 searches/day uncached).
  // Public (signed-out World Cup viewers use it), so it is per-IP limited and the upstream
  // (quota-burning) calls are capped per instance per day. safeSearch is never 'none':
  // 'moderate' by default, 'strict' when the client says the viewer is in kids mode (?kids=1).
  const _ytCache = new Map<string, { t: number; id: string | null }>();
  let _ytDay = '', _ytDayCalls = 0;
  const YT_DAILY_UPSTREAM_CAP = Number(process.env.YT_SEARCH_DAILY_CAP) || 90;
  app.get('/api/yt-search', sharedRateLimit({ name: 'yt_search_ip', limit: 30, windowMs: 60 * 60 * 1000, key: (req: any) => `ip:${clientIpKey(req)}` }), async (req: any, res) => {
    const q = String(req.query.q || '').slice(0, 120).trim();
    if (!q) return res.status(400).json({ videoId: null, error: 'missing q' });
    const safe = String(req.query.kids || '') === '1' ? 'strict' : 'moderate';
    const apiKey = process.env.YOUTUBE_API_KEY;
    if (!apiKey) return res.json({ videoId: null, reason: 'no-api-key' }); // graceful: client falls back to YouTube
    const cacheKey = `${safe}|${q}`;
    const hit = _ytCache.get(cacheKey);
    if (hit && Date.now() - hit.t < 24 * 3600_000) return res.json({ videoId: hit.id, cached: true });
    const today = new Date().toISOString().slice(0, 10);
    if (today !== _ytDay) { _ytDay = today; _ytDayCalls = 0; }
    if (_ytDayCalls >= YT_DAILY_UPSTREAM_CAP) return res.json({ videoId: null, reason: 'quota' }); // client falls back to YouTube
    _ytDayCalls++;
    try {
      const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&safeSearch=${safe}&maxResults=1&q=${encodeURIComponent(q)}&key=${apiKey}`;
      const r = await fetch(url);
      const d: any = await r.json();
      if (!r.ok) return res.status(502).json({ videoId: null, error: d?.error?.message || 'youtube api error' });
      const id = d?.items?.[0]?.id?.videoId || null;
      _ytCache.set(cacheKey, { t: Date.now(), id });
      res.json({ videoId: id });
    } catch (e: any) { res.status(500).json({ videoId: null, error: e.message }); }
  });

  // Stock quotes for the Signal ticker (followed stocks). Keyless by default
  // (Yahoo Finance chart endpoint, no CORS/keys server-side); falls back to
  // Finnhub when FINNHUB_API_KEY / STOCK_API_KEY is set (more reliable path).
  // Never throws — returns [] on any failure. Short in-memory cache (~45s) so
  // the ticker's polling doesn't hammer the upstream source.
  const _stockCache = new Map<string, { t: number; v: { symbol: string; price: number; changePct: number; currency: string } | null }>();
  const STOCK_TTL = 45_000;
  const stockKey = process.env.FINNHUB_API_KEY || process.env.STOCK_API_KEY || '';
  const fetchOneStock = async (symbol: string): Promise<{ symbol: string; price: number; changePct: number; currency: string } | null> => {
    const hit = _stockCache.get(symbol);
    if (hit && Date.now() - hit.t < STOCK_TTL) return hit.v;
    let out: { symbol: string; price: number; changePct: number; currency: string } | null = null;
    try {
      if (stockKey) {
        // Finnhub: c = current price, dp = percent change, pc = previous close.
        const r = await fetch(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(symbol)}&token=${stockKey}`);
        if (r.ok) {
          const d: any = await r.json();
          const price = Number(d?.c);
          if (price > 0) {
            const changePct = typeof d?.dp === 'number' ? d.dp
              : (Number(d?.pc) > 0 ? ((price - Number(d.pc)) / Number(d.pc)) * 100 : 0);
            out = { symbol, price, changePct, currency: 'USD' };
          }
        }
      }
      if (!out) {
        // Keyless Yahoo Finance chart endpoint — works from Node without a key.
        const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=1d`,
          { headers: { 'User-Agent': 'Mozilla/5.0' } });
        if (r.ok) {
          const d: any = await r.json();
          const meta = d?.chart?.result?.[0]?.meta;
          const price = Number(meta?.regularMarketPrice);
          const prev = Number(meta?.chartPreviousClose ?? meta?.previousClose);
          if (price > 0) {
            const changePct = prev > 0 ? ((price - prev) / prev) * 100 : 0;
            out = { symbol, price, changePct, currency: meta?.currency || 'USD' };
          }
        }
      }
    } catch { /* leave out as null */ }
    _stockCache.set(symbol, { t: Date.now(), v: out });
    return out;
  };
  app.get('/api/markets/stocks', apiLimiter, async (req: any, res) => {
    try {
      const symbols = String(req.query.symbols || '')
        .split(',')
        .map(s => s.trim().toUpperCase())
        .filter(Boolean)
        .slice(0, 20);
      if (symbols.length === 0) return res.json([]);
      const results = await Promise.all(symbols.map(fetchOneStock));
      res.set('Cache-Control', 'public, max-age=45');
      res.json(results.filter(Boolean));
    } catch { res.json([]); }
  });

  app.get('/api/events/creator/:uid', authMiddleware, async (req: any, res) => {
    if (req.uid !== req.params.uid) return res.status(403).json({ error: 'Forbidden' });
    try {
      const projectId = 'gen-lang-client-0665118474';
      const dbId = 'plajah-prod';
      const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents:runQuery`;
      const body = { structuredQuery: { from: [{ collectionId: 'plajahEvents' }], where: { fieldFilter: { field: { fieldPath: 'creatorUid' }, op: 'EQUAL', value: { stringValue: req.params.uid } } }, orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }], limit: 50 } };
      const qRes = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const docs: any[] = await qRes.json();
      const events = docs.filter((d: any) => d.document).map((d: any) => {
        const f = d.document.fields;
        return { id: d.document.name.split('/').pop(), title: f.title?.stringValue, status: f.status?.stringValue, type: f.type?.stringValue, startDate: parseInt(f.startDate?.integerValue ?? '0'), coverImage: f.coverImage?.stringValue, totalSold: parseInt(f.totalSold?.integerValue ?? '0'), totalCapacity: parseInt(f.totalCapacity?.integerValue ?? '0'), city: f.city?.stringValue, venueName: f.venueName?.stringValue };
      });
      res.json({ events });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Events run by an org or business. Public: PUBLISHED / ON_SALE / SOLD_OUT / COMPLETED. The host's own team
  // (eventHostAccess) also gets DRAFT + CANCELLED. Single-equality query on hostKey (no composite index); sorted here:
  // upcoming soonest-first, then past most-recent-first, 50 max.
  app.get('/api/events/host/:kind/:id', apiLimiter, async (req: any, res) => {
    const kind = String(req.params.kind || '');
    const id = String(req.params.id || '');
    if ((kind !== 'org' && kind !== 'business') || !id || id.length > 128) return res.status(400).json({ error: 'Bad host' });
    try {
      // ?public=1 → the public view even for the host's own team (public page widgets).
      const uid = req.query.public === '1' ? undefined : await optionalUidFromReq(req);
      const access = uid ? await eventHostAccess(uid, kind, id) : { ok: false };
      const PUBLIC =['PUBLISHED', 'ON_SALE', 'SOLD_OUT', 'COMPLETED'];
      const rows = await queryFirebase('plajahEvents', [{ field: 'hostKey', value: `${kind}:${id}` }], 300);
      const now = Date.now();
      const events = rows
        .filter((f: any) => access.ok || PUBLIC.includes(String(f.status)))
        .map((f: any) => {
          const tiers: any[] = parseEventJsonField(f.tiers, []);
          const visible = Array.isArray(tiers) ? tiers.filter(t => t && t.isVisible !== false) : [];
          const prices = visible.map(t => Number(t.priceCents) || 0);
          return {
            id: String(f.id || ''), title: f.title || 'Untitled event', subtitle: f.subtitle || undefined, status: f.status || 'DRAFT', type: f.type,
            startDate: Number(f.startDate) || 0, endDate: Number(f.endDate) || undefined, coverImage: f.coverImage || undefined,
            venueName: f.venueName || undefined, city: f.city || undefined, state: f.state || undefined,
            totalSold: Number(f.totalSold) || 0, totalCapacity: Number(f.totalCapacity) || 0,
            priceFromCents: prices.length ? Math.min(...prices) : undefined,
            playbookKey: f.playbookKey || undefined, host: parseEventJsonField(f.host, undefined) || undefined,
            photoPoolId: f.photoPoolId || undefined, kioskEnabled: f.kioskEnabled === true,
          };
        })
        .filter(e => e.id);
      const upcoming = events.filter(e => (e.endDate || e.startDate) >= now).sort((a, b) => a.startDate - b.startDate);
      const past = events.filter(e => (e.endDate || e.startDate) < now).sort((a, b) => b.startDate - a.startDate);
      res.set('Vary', 'Authorization'); res.set('Cache-Control', access.ok ? 'private, no-store' : 'public, max-age=60');
      res.json({ events: [...upcoming, ...past].slice(0, 50), canManage: access.ok });
    } catch (err: any) { res.status(500).json({ error: err?.message || 'Could not load events' }); }
  });

  app.get('/api/events/:eventId', async (req, res) => {
    try {
      const doc = await fetchFirebaseDoc('plajahEvents', req.params.eventId);
      if (!doc?.fields) return res.status(404).json({ error: 'Event not found' });
      const f = doc.fields;
      const event = { id: req.params.eventId, creatorUid: f.creatorUid?.stringValue, creatorName: f.creatorName?.stringValue, creatorPhotoURL: f.creatorPhotoURL?.stringValue, title: f.title?.stringValue, subtitle: f.subtitle?.stringValue, description: f.description?.stringValue, coverImage: f.coverImage?.stringValue, heroVideoUrl: f.heroVideoUrl?.stringValue, type: f.type?.stringValue, status: f.status?.stringValue, venueName: f.venueName?.stringValue, venueAddress: f.venueAddress?.stringValue, city: f.city?.stringValue, state: f.state?.stringValue, country: f.country?.stringValue, streamUrl: f.streamUrl?.stringValue, startDate: parseInt(f.startDate?.integerValue ?? '0'), endDate: parseInt(f.endDate?.integerValue ?? '0'), doorsOpenDate: f.doorsOpenDate?.integerValue ? parseInt(f.doorsOpenDate.integerValue) : undefined, timezone: f.timezone?.stringValue ?? 'America/New_York', totalCapacity: parseInt(f.totalCapacity?.integerValue ?? '0'), totalSold: parseInt(f.totalSold?.integerValue ?? '0'), kioskEnabled: f.kioskEnabled?.booleanValue ?? false, printingEnabled: f.printingEnabled?.booleanValue ?? false, sanctuaryMembersOnly: f.sanctuaryMembersOnly?.booleanValue ?? false, refundPolicy: f.refundPolicy?.stringValue ?? 'NO_REFUND', ageRestriction: f.ageRestriction?.stringValue, dresscode: f.dresscode?.stringValue, accessibilityInfo: f.accessibilityInfo?.stringValue, viewCount: parseInt(f.viewCount?.integerValue ?? '0'), shareCount: parseInt(f.shareCount?.integerValue ?? '0'), tiers: JSON.parse(f.tiers?.stringValue ?? '[]'), itinerary: JSON.parse(f.itinerary?.stringValue ?? '[]'), faqItems: JSON.parse(f.faqItems?.stringValue ?? '[]'), promoCodes: JSON.parse(f.promoCodes?.stringValue ?? '[]'), galleryImages: JSON.parse(f.galleryImages?.stringValue ?? '[]'), tags: JSON.parse(f.tags?.stringValue ?? '[]'), packages: JSON.parse(f.packages?.stringValue ?? '[]'), createdAt: parseInt(f.createdAt?.integerValue ?? '0'), updatedAt: parseInt(f.updatedAt?.integerValue ?? '0'), host: parseEventJsonField(f.host?.stringValue, undefined) || undefined, playbookKey: f.playbookKey?.stringValue || undefined, photoPoolId: f.photoPoolId?.stringValue || undefined };
      firestoreWrite('plajahEvents', req.params.eventId, { viewCount: event.viewCount + 1, updatedAt: Date.now() }).catch(() => {});
      res.json(event);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Purchase tickets — creates Stripe Checkout session
  app.post('/api/events/:eventId/tickets/purchase', authMiddleware, express.json(), async (req: any, res) => {
    const uid: string = req.uid;
    const { tierId, quantity = 1, holderName, holderEmail, physicalRequested, customPackagingRequested, shippingAddress, promoCode, selectedPackages = [] } = req.body;
    try {
      const stripe = getStripe();
      const eventDoc = await fetchFirebaseDoc('plajahEvents', req.params.eventId);
      if (!eventDoc?.fields) return res.status(404).json({ error: 'Event not found' });
      const f = eventDoc.fields;
      const tiers = JSON.parse(f.tiers?.stringValue ?? '[]');
      const tier = tiers.find((t: any) => t.id === tierId);
      if (!tier) return res.status(400).json({ error: 'Ticket tier not found' });
      if (tier.sold + quantity > tier.quantity) return res.status(400).json({ error: 'Not enough tickets available' });

      let unitPrice = tier.priceCents;
      const promoCodes = JSON.parse(f.promoCodes?.stringValue ?? '[]');
      const promo = promoCodes.find((p: any) => p.code?.toLowerCase() === promoCode?.toLowerCase() && p.usesLeft > 0);
      if (promo) unitPrice = Math.round(unitPrice * (1 - promo.discountPct / 100));
      const packagingFee = (physicalRequested && customPackagingRequested) ? (tier.customPackagingFeeCents ?? 0) : 0;
      
      let packagesTotal = 0;
      const initializedPackages = selectedPackages.map((pkg: any) => {
        packagesTotal += (pkg.priceCents || 0);
        return {
          id: `tpkg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          packageAddonId: pkg.id,
          name: pkg.name,
          category: pkg.category,
          type: pkg.type,
          totalUnits: pkg.totalUnits,
          remainingUnits: pkg.totalUnits,
          unitName: pkg.unitName,
          eligibleItems: pkg.eligibleItems || [],
          eligibleItemsDescription: pkg.eligibleItemsDescription || '',
          stations: pkg.stations || [],
          cooldownMinutes: pkg.cooldownMinutes,
          souvenirCupIncluded: pkg.souvenirCupIncluded,
          badgeColor: pkg.badgeColor,
          redemptions: [],
        };
      });

      const subtotal = unitPrice * quantity + packagingFee + packagesTotal;

      const origin = trustedRequestOrigin(req);
      const lineItems: any[] = [{ price_data: { currency: 'usd', product_data: { name: `${f.title?.stringValue} — ${tier.name}`, description: tier.description, ...(f.coverImage?.stringValue ? { images: [f.coverImage.stringValue] } : {}) }, unit_amount: unitPrice }, quantity }];
      if (packagingFee > 0) lineItems.push({ price_data: { currency: 'usd', product_data: { name: 'Custom Ticket Packaging' }, unit_amount: packagingFee }, quantity: 1 });

      for (const p of selectedPackages) {
        if (p.priceCents > 0) {
          lineItems.push({
            price_data: {
              currency: 'usd',
              product_data: {
                name: `Package Add-On: ${p.name}`,
                description: p.description || p.eligibleItemsDescription || 'Venue Package',
              },
              unit_amount: p.priceCents,
            },
            quantity: 1,
          });
        }
      }

      const organizer = String(f.creatorUid?.stringValue || '');
      // A free ticket pays nobody, so it needs no payout account.
      const sale = subtotal > 0 ? await prepareSale(organizer, 'other', subtotal, { noun: 'organizer' }) : null;
      if (sale && sale.ok === false) return res.status(400).json({ error: sale.error });
      const paid = sale && sale.ok === true ? sale : null;
      const session = await stripe.checkout.sessions.create({
        mode: 'payment', payment_method_types: ['card'], line_items: lineItems,
        ...(paid ? { payment_intent_data: paymentRouting(paid.route, paid.fees) } : {}),
        metadata: {
          ...(paid ? paid.meta : {}),
          creatorUid: organizer,
          type: 'event_ticket',
          eventId: req.params.eventId,
          tierId,
          tierName: tier.name,
          tierColor: tier.color || '#a78bfa',
          quantity: String(quantity),
          uid,
          holderName: holderName || '',
          holderEmail: holderEmail || '',
          physicalRequested: String(!!physicalRequested),
          customPackagingRequested: String(!!customPackagingRequested),
          shippingAddress: shippingAddress ? JSON.stringify(shippingAddress) : '',
          packages: JSON.stringify(initializedPackages),
          subtotal: String(subtotal)
        },
        success_url: `${origin}?event_success=${req.params.eventId}`,
        cancel_url: `${origin}/event/${req.params.eventId}`,
        customer_email: holderEmail,
      });
      res.json({ url: session.url });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Validate / check-in a ticket (returns full package & pass data)
  app.post('/api/tickets/:ticketId/validate', authMiddleware, express.json(), async (req: any, res) => {
    try {
      const doc = await fetchFirebaseDoc('eventTickets', req.params.ticketId);
      if (!doc?.fields) return res.json({ valid: false, reason: 'Ticket not found' });
      const f = doc.fields;
      // Door staff, or the holder's own self check-in. Anyone else used to be able to burn a stranger's ticket.
      const canCheckIn = ticketActionAllowed('check-in', { isHolder: f.holderUid?.stringValue === req.uid, isEventManager: await isEventManager(req.uid, f.eventId?.stringValue) });
      if (!canCheckIn) return res.status(403).json({ valid: false, reason: 'Only this event’s team can check in this ticket.' });
      if (f.status?.stringValue === 'USED') return res.json({ valid: false, reason: 'Already checked in', checkedInAt: parseInt(f.checkedInAt?.integerValue ?? '0'), holderName: f.holderName?.stringValue, packages: JSON.parse(f.packages?.stringValue ?? '[]') });
      if (f.status?.stringValue !== 'VALID') return res.json({ valid: false, reason: `Ticket is ${f.status?.stringValue}` });
      await firestoreWrite('eventTickets', req.params.ticketId, { status: 'USED', checkedInAt: Date.now(), checkedInBy: req.uid });
      res.json({ valid: true, holderName: f.holderName?.stringValue, tierName: f.tierName?.stringValue, eventTitle: f.eventTitle?.stringValue, quantity: parseInt(f.quantity?.integerValue ?? '1'), packages: JSON.parse(f.packages?.stringValue ?? '[]') });
    } catch (err: any) { res.status(500).json({ error: err.message, valid: false }); }
  });

  // Redeem a package perk (With live cooldown & balance decrement)
  app.post('/api/tickets/:ticketId/redeem-package', authMiddleware, express.json(), async (req: any, res) => {
    const { packageId, itemName, stationName, notes, overrideCooldown = false } = req.body;
    const units = cleanRedeemUnits(req.body?.units);
    if (units === null) return res.status(400).json({ success: false, reason: 'Invalid quantity' });
    try {
      const doc = await fetchFirebaseDoc('eventTickets', req.params.ticketId);
      if (!doc?.fields) return res.status(404).json({ success: false, reason: 'Ticket not found' });
      const f = doc.fields;
      const who = { isHolder: f.holderUid?.stringValue === req.uid, isEventManager: await isEventManager(req.uid, f.eventId?.stringValue) };
      if (!ticketActionAllowed(overrideCooldown ? 'redeem-override' : 'redeem', who)) return res.status(403).json({ success: false, reason: 'Only this event’s team can do that.' });
      const packages: any[] = JSON.parse(f.packages?.stringValue ?? '[]');
      const pkgIndex = packages.findIndex((p: any) => p.id === packageId || p.packageAddonId === packageId);
      if (pkgIndex === -1) return res.status(400).json({ success: false, reason: 'Package not attached to this ticket' });

      const pkg = packages[pkgIndex];
      const now = Date.now();

      // Check anti-abuse cooldown (anti-stacking pacing rule)
      if (pkg.cooldownMinutes && pkg.lastRedeemedAt && !overrideCooldown) {
        const elapsedMs = now - pkg.lastRedeemedAt;
        const cooldownMs = pkg.cooldownMinutes * 60 * 1000;
        if (elapsedMs < cooldownMs) {
          const remainingSeconds = Math.ceil((cooldownMs - elapsedMs) / 1000);
          return res.json({
            success: false,
            cooldownActive: true,
            remainingSeconds,
            reason: `Anti-abuse pacing active. Next eligible drink/item in ${Math.ceil(remainingSeconds / 60)} minute(s).`,
            package: pkg,
          });
        }
      }

      // Check balance if not unlimited
      if (pkg.type !== 'UNLIMITED') {
        if (pkg.remainingUnits < units) {
          return res.json({
            success: false,
            reason: `Package allowance exhausted. 0 ${pkg.unitName} remaining.`,
            package: pkg,
          });
        }
        pkg.remainingUnits = Math.max(0, pkg.remainingUnits - units);
      }

      pkg.lastRedeemedAt = now;
      const redemptionRecord = {
        id: `red_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        timestamp: now,
        unitsRedeemed: units,
        itemName: itemName || (pkg.category === 'ALCOHOL' ? 'Craft Beverage' : 'Menu Item'),
        stationName: stationName || 'Main Bar',
        staffUid: req.uid,
        notes: notes || '',
      };
      if (!pkg.redemptions) pkg.redemptions = [];
      pkg.redemptions.unshift(redemptionRecord);

      packages[pkgIndex] = pkg;
      await firestoreWrite('eventTickets', req.params.ticketId, {
        packages: JSON.stringify(packages),
      });

      res.json({ success: true, package: pkg, redemption: redemptionRecord });
    } catch (err: any) { res.status(500).json({ success: false, reason: err.message }); }
  });

  // Attach a package to a ticket directly (box office upgrade / onsite add-on)
  app.post('/api/tickets/:ticketId/add-package', authMiddleware, express.json(), async (req: any, res) => {
    const { packageAddon } = req.body;
    if (!packageAddon) return res.status(400).json({ error: 'packageAddon is required' });
    try {
      const doc = await fetchFirebaseDoc('eventTickets', req.params.ticketId);
      if (!doc?.fields) return res.status(404).json({ error: 'Ticket not found' });
      const f = doc.fields;
      // Adding a package is a free perk: box office only, never the holder.
      if (!(await isEventManager(req.uid, f.eventId?.stringValue))) return res.status(403).json({ error: 'Only this event’s team can add packages.' });
      const packages: any[] = JSON.parse(f.packages?.stringValue ?? '[]');
      const newPkg = {
        id: `tpkg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        packageAddonId: packageAddon.id,
        name: packageAddon.name,
        category: packageAddon.category,
        type: packageAddon.type,
        totalUnits: packageAddon.totalUnits,
        remainingUnits: packageAddon.totalUnits,
        unitName: packageAddon.unitName,
        eligibleItems: packageAddon.eligibleItems || [],
        eligibleItemsDescription: packageAddon.eligibleItemsDescription || '',
        stations: packageAddon.stations || [],
        cooldownMinutes: packageAddon.cooldownMinutes,
        souvenirCupIncluded: packageAddon.souvenirCupIncluded,
        badgeColor: packageAddon.badgeColor,
        redemptions: [],
      };
      packages.push(newPkg);
      await firestoreWrite('eventTickets', req.params.ticketId, {
        packages: JSON.stringify(packages),
      });
      res.json({ success: true, package: newPkg });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Get user's tickets
  app.get('/api/tickets', authMiddleware, async (req: any, res) => {
    const uid: string = req.uid;
    try {
      const projectId = 'gen-lang-client-0665118474';
      const dbId = 'plajah-prod';
      const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents:runQuery`;
      const body = { structuredQuery: { from: [{ collectionId: 'eventTickets' }], where: { fieldFilter: { field: { fieldPath: 'holderUid' }, op: 'EQUAL', value: { stringValue: uid } } }, orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }], limit: 50 } };
      const qRes = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const docs: any[] = await qRes.json();
      const tickets = docs.filter((d: any) => d.document).map((d: any) => {
        const f = d.document.fields;
        return { id: d.document.name.split('/').pop(), eventId: f.eventId?.stringValue, eventTitle: f.eventTitle?.stringValue, eventStartDate: parseInt(f.eventStartDate?.integerValue ?? '0'), eventVenue: f.eventVenue?.stringValue, eventCoverImage: f.eventCoverImage?.stringValue, tierName: f.tierName?.stringValue, tierColor: f.tierColor?.stringValue, status: f.status?.stringValue, quantity: parseInt(f.quantity?.integerValue ?? '1'), packages: JSON.parse(f.packages?.stringValue ?? '[]'), createdAt: parseInt(f.createdAt?.integerValue ?? '0') };
      });
      res.json({ tickets });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Get single ticket (holder or the event's team: the door scanner loads perks from here)
  app.get('/api/tickets/:ticketId', authMiddleware, async (req: any, res) => {
    try {
      const doc = await fetchFirebaseDoc('eventTickets', req.params.ticketId);
      if (!doc?.fields) return res.status(404).json({ error: 'Ticket not found' });
      const f = doc.fields;
      if (f.holderUid?.stringValue !== req.uid && !(await isEventManager(req.uid, f.eventId?.stringValue))) return res.status(403).json({ error: 'Forbidden' });
      res.json({ id: req.params.ticketId, eventId: f.eventId?.stringValue, eventTitle: f.eventTitle?.stringValue, eventStartDate: parseInt(f.eventStartDate?.integerValue ?? '0'), eventVenue: f.eventVenue?.stringValue, eventCoverImage: f.eventCoverImage?.stringValue, tierId: f.tierId?.stringValue, tierName: f.tierName?.stringValue, tierColor: f.tierColor?.stringValue, holderName: f.holderName?.stringValue, holderEmail: f.holderEmail?.stringValue, orderNumber: f.orderNumber?.stringValue, quantity: parseInt(f.quantity?.integerValue ?? '1'), totalPriceCents: parseInt(f.totalPriceCents?.integerValue ?? '0'), status: f.status?.stringValue, checkedInAt: f.checkedInAt?.integerValue ? parseInt(f.checkedInAt.integerValue) : undefined, physicalRequested: f.physicalRequested?.booleanValue ?? false, packages: JSON.parse(f.packages?.stringValue ?? '[]'), createdAt: parseInt(f.createdAt?.integerValue ?? '0') });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // List event attendees (creator only)
  app.get('/api/events/:eventId/attendees', authMiddleware, async (req: any, res) => {
    try {
      const eventDoc = await fetchFirebaseDoc('plajahEvents', req.params.eventId);
      if (eventDoc?.fields?.creatorUid?.stringValue !== req.uid) return res.status(403).json({ error: 'Forbidden' });
      const projectId = 'gen-lang-client-0665118474';
      const dbId = 'plajah-prod';
      const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents:runQuery`;
      const body = { structuredQuery: { from: [{ collectionId: 'eventTickets' }], where: { fieldFilter: { field: { fieldPath: 'eventId' }, op: 'EQUAL', value: { stringValue: req.params.eventId } } }, orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }], limit: 500 } };
      const qRes = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const docs: any[] = await qRes.json();
      const attendees = docs.filter((d: any) => d.document).map((d: any) => {
        const f = d.document.fields;
        return { id: d.document.name.split('/').pop(), holderName: f.holderName?.stringValue, holderEmail: f.holderEmail?.stringValue, tierName: f.tierName?.stringValue, tierColor: f.tierColor?.stringValue, status: f.status?.stringValue, checkedInAt: f.checkedInAt?.integerValue ? parseInt(f.checkedInAt.integerValue) : undefined, quantity: parseInt(f.quantity?.integerValue ?? '1'), physicalRequested: f.physicalRequested?.booleanValue, packages: JSON.parse(f.packages?.stringValue ?? '[]'), createdAt: parseInt(f.createdAt?.integerValue ?? '0') };
      });
      res.json({ attendees });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Print ticket via PrintNode
  app.post('/api/tickets/:ticketId/print', authMiddleware, express.json(), async (req: any, res) => {
    const { printNodeApiKey, printerId, copies = 1 } = req.body;
    try {
      const doc = await fetchFirebaseDoc('eventTickets', req.params.ticketId);
      if (!doc?.fields) return res.status(404).json({ error: 'Ticket not found' });
      const f = doc.fields;
      if (!ticketActionAllowed('print', { isHolder: f.holderUid?.stringValue === req.uid, isEventManager: await isEventManager(req.uid, f.eventId?.stringValue) })) return res.status(403).json({ error: 'Forbidden' });
      const apiKey = printNodeApiKey || process.env.PRINTNODE_API_KEY;
      if (!apiKey) return res.status(503).json({ error: 'Printer not configured — add PRINTNODE_API_KEY to env or pass in request' });
      const ticketPdfUrl = `${trustedRequestOrigin(req)}/print-ticket/${req.params.ticketId}`;
      const printRes = await fetch('https://api.printnode.com/printjobs', {
        method: 'POST',
        headers: { Authorization: `Basic ${Buffer.from(`${apiKey}:`).toString('base64')}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ printerId: parseInt(printerId), title: `Ticket — ${f.eventTitle?.stringValue}`, contentType: 'pdf_uri', content: ticketPdfUrl, source: 'Plajah', copies }),
      });
      if (!printRes.ok) return res.status(502).json({ error: 'PrintNode rejected print job' });
      const job = await printRes.json();
      await firestoreWrite('eventTickets', req.params.ticketId, { printedAt: Date.now() });
      res.json({ success: true, printJobId: job.id });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Kiosk session start
  app.post('/api/events/:eventId/kiosk/session', authMiddleware, express.json(), async (req: any, res) => {
    try {
      if (!(await isEventManager(req.uid, req.params.eventId))) return res.status(403).json({ error: 'Only this event’s team can start a kiosk.' });
      const sessionId = `kiosk_${req.params.eventId}_${Date.now()}`;
      await firestoreCreate('eventKioskSessions', { id: sessionId, eventId: req.params.eventId, creatorUid: req.uid, deviceLabel: req.body.deviceLabel || 'Kiosk 1', startedAt: Date.now(), lastActivityAt: Date.now(), ordersCount: 0, totalRevenueCents: 0, isActive: true });
      res.json({ sessionId });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Stripe: Create Subscription Checkout Session ──────────────────────────
  app.post('/api/stripe/create-checkout-session', authMiddleware, async (req: any, res) => {
    try {
      const stripe = getStripe();
      const { isMorph, boundCreatorId, morphCreatorIds, morphMode } = req.body;
      const uid: string = req.uid;
      // New sign-ups pay the catalog price (services/payments/planCatalog.ts). Legacy clients still send `tier`.
      const TIER_SKU: Record<number, string> = { 1: 'spark', 2: 'glow', 3: 'nova' };
      const sku = String(req.body?.sku || TIER_SKU[Number(req.body?.tier)] || '');
      const plan = catalogItem(sku);
      const interval = req.body?.interval === 'year' ? 'year' : 'month';
      if (!plan || plan.kind !== 'plus_plan') return res.status(400).json({ error: 'Pick a plan.' });
      const tier = plan.tier ?? 3;
      const price = await checkoutPriceFor(stripe, sku, interval);
      if (!price) return res.status(400).json({ error: 'Subscription pricing not configured yet. Contact support.' });
      const priceId = price.id;

      const successUrl = `${trustedRequestOrigin(req)}/?subscription=success`;
      const cancelUrl  = `${trustedRequestOrigin(req)}/?subscription=cancelled`;

      // Bound to one creator, their share goes straight to them. Unbound and Morph dues are Plajah's own revenue.
      let creatorRouting: Record<string, unknown> = {}, routeMeta: Record<string, string> = {};
      if (!isMorph && boundCreatorId) {
        const route = await saleRouteFor(String(boundCreatorId), 'plajahplus');
        if (route.ok === false) return res.status(400).json({ error: route.error });
        const gross = price.unitAmount;
        const creatorCents = price.source === 'legacy' ? undefined : creatorCentsFor(sku, interval);
        creatorRouting = subscriptionRouting(route, gross, plajahPlusBreakdown(gross, Number(tier), creatorCents));
        routeMeta = { route: route.route };
      }

      const plajahPlusMeta = {
        ...routeMeta,
        type: 'plajahplus',
        uid,
        tier: String(tier),
        sku,
        interval,
        isMorph: String(!!isMorph),
        boundCreatorId: boundCreatorId ?? '',
        morphCreatorIds: Array.isArray(morphCreatorIds) ? morphCreatorIds.join(',') : '',
        morphMode: morphMode ?? 'SPLIT',
      };
      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        payment_method_types: ['card'],
        line_items: [{ price: priceId, quantity: 1 }],
        success_url: successUrl,
        cancel_url: cancelUrl,
        metadata: plajahPlusMeta,
        subscription_data: { ...creatorRouting, metadata: plajahPlusMeta },
      });

      res.json({ url: session.url });
    } catch (err: any) {
      console.error('/api/stripe/create-checkout-session', err.message);
      res.status(500).json({ error: err.message });
    }
  });

  // ── Stripe: Create Billing Portal Session ─────────────────────────────────
  app.post('/api/stripe/create-portal-session', authMiddleware, async (req: any, res) => {
    try {
      const stripe = getStripe();
      const uid: string = req.uid;
      // The webhook stores the Stripe customer on the subscriber's Plajah+ row; Checkout never sets
      // customer metadata, so the old metadata search always came back empty.
      const subs = await fsQueryDocs('plajahPlusSubscriptions', [{ field: 'subscriberId', op: 'EQUAL', value: uid }], 10);
      const customerId = subs.map(s => s.data.stripeCustomerId).find((c: any) => typeof c === 'string' && c.startsWith('cus_'));
      if (!customerId) return res.status(404).json({ error: 'No subscription found' });

      const session = await stripe.billingPortal.sessions.create({
        customer: customerId,
        return_url: trustedRequestOrigin(req),   // never a client-supplied URL
      });

      res.json({ url: session.url });
    } catch (err: any) {
      console.error('/api/stripe/create-portal-session', err.message);
      res.status(500).json({ error: err.message });
    }
  });

  // ── Stripe: Rebind Subscription ($2.99 fee) ───────────────────────────────
  app.post('/api/stripe/rebind-subscription', authMiddleware, async (req: any, res) => {
    try {
      const stripe = getStripe();
      const uid: string = req.uid;
      const { subscriptionId, newCreatorId } = req.body;

      if (!subscriptionId || !newCreatorId) {
        return res.status(400).json({ error: 'subscriptionId and newCreatorId required' });
      }
      // Only the subscriber can move their own subscription.
      const subDoc = await firestoreRead('plajahPlusSubscriptions', `${uid}_${subscriptionId}`);
      if (!subDoc || subDoc.status !== 'active') return res.status(404).json({ error: 'Active Plajah+ subscription not found' });
      const newRoute = await saleRouteFor(String(newCreatorId), 'plajahplus');
      if (newRoute.ok === false) return res.status(400).json({ error: newRoute.error });

      const successUrl = `${trustedRequestOrigin(req)}/?rebind=success`;
      const cancelUrl  = `${trustedRequestOrigin(req)}/?rebind=cancelled`;

      // Charge $2.99 one-time rebind fee
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        payment_method_types: ['card'],
        line_items: [{
          price_data: {
            currency: 'usd',
            product_data: { name: 'Plajah+ Rebind Fee', description: 'Move your subscription to a new creator' },
            unit_amount: 299, // $2.99
          },
          quantity: 1,
        }],
        success_url: successUrl,
        cancel_url: cancelUrl,
        metadata: { type: 'rebind', uid, subscriptionId, newCreatorId },
      });

      res.json({ url: session.url });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Stripe: Purchase Ad Package ───────────────────────────────────────────
  app.post('/api/stripe/purchase-ad-package', authMiddleware, async (req: any, res) => {
    try {
      const stripe = getStripe();
      const uid: string = req.uid;
      const { packageType, contentId, contentType } = req.body;

      const PACKAGES: Record<string, { price: number; label: string; days: number }> = {
        BASIC:    { price: 499,  label: 'Starter Boost (7 days)',   days: 7  },
        FEATURED: { price: 999,  label: 'Featured Boost (14 days)', days: 14 },
        PREMIUM:  { price: 1499, label: 'Premium Blast (21 days)',  days: 21 },
        MAXIMUM:  { price: 2000, label: 'Max Exposure (30 days)',   days: 30 },
      };

      const pkg = PACKAGES[packageType as string];
      if (!pkg) return res.status(400).json({ error: 'Invalid package type' });

      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        payment_method_types: ['card'],
        line_items: [{
          price_data: {
            currency: 'usd',
            product_data: { name: `Plajah Ad: ${pkg.label}` },
            unit_amount: pkg.price,
          },
          quantity: 1,
        }],
        success_url: `${trustedRequestOrigin(req)}/?ad=success`,
        cancel_url:  `${trustedRequestOrigin(req)}/?ad=cancelled`,
        metadata: {
          type: 'adpackage',
          uid,
          packageType,
          price: String(pkg.price / 100),
          contentId: contentId ?? '',
          contentType: contentType ?? '',
        },
      });

      res.json({ url: session.url });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Stripe: Off-Platform Promotion ───────────────────────────────────────
  app.post('/api/stripe/purchase-off-platform', authMiddleware, async (req: any, res) => {
    try {
      const stripe = getStripe();
      const uid: string = req.uid;
      const { tier } = req.body;

      const TIERS: Record<string, { price: number; label: string }> = {
        STANDARD: { price: 4900,  label: 'Off-Platform Standard Promotion' },
        PREMIUM:  { price: 10000, label: 'Off-Platform Premium Promotion (Billboards)' },
      };

      const t = TIERS[tier as string];
      if (!t) return res.status(400).json({ error: 'Invalid tier' });

      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        payment_method_types: ['card'],
        line_items: [{
          price_data: {
            currency: 'usd',
            product_data: { name: `Plajah: ${t.label}` },
            unit_amount: t.price,
          },
          quantity: 1,
        }],
        success_url: `${trustedRequestOrigin(req)}/?offplatform=success`,
        cancel_url:  `${trustedRequestOrigin(req)}/?offplatform=cancelled`,
        metadata: { type: 'offplatform', uid, tier, price: String(t.price / 100) },
      });

      res.json({ url: session.url });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Marketing: Local Reach — Lob address verification ───────────────────────
  // Targeted (list-based) direct mail — see docs/MARKETING_LOCAL_REACH_SPEC.md §3
  // and services/marketing/reachEstimateService.ts. Lob is the one Local Reach
  // vendor with a genuinely public, key-only API (no partner agreement needed —
  // https://www.lob.com/products/print-mail/postcards + /v1/us_verifications).
  // Real endpoint, real HTTP call — but it only VERIFIES deliverability of a
  // supplied address list; it does not compute EDDM route/mailbox counts or DOOH
  // screen availability, which need a signed Taradel/Adomni-class partner
  // agreement neither of which exists yet. Those channels stay on the density
  // model (reachEstimateService `source: 'model'`) until that changes — this
  // route is what flips a targeted-mail estimate's source to 'live'.
  const LOB_MAX_BATCH = 100; // one request per campaign audience upload is plenty; caps cost/abuse.

  async function lobVerifyOne(apiKey: string, address: Record<string, string>) {
    const res = await fetch('https://api.lob.com/v1/us_verifications', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${apiKey}:`).toString('base64')}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        primary_line: address.address_line1,
        secondary_line: address.address_line2 || undefined,
        city: address.address_city,
        state: address.address_state,
        zip_code: address.address_zip,
      }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      return { deliverable: false, error: body?.error?.message || `Lob ${res.status}` };
    }
    const data = await res.json();
    return {
      deliverable: data.deliverability === 'deliverable' || data.deliverability === 'deliverable_missing_unit',
      deliverability: data.deliverability,
    };
  }

  app.post('/api/marketing/verify-address', authMiddleware, express.json(), async (req: any, res) => {
    const apiKey = process.env.LOB_API_KEY;
    if (!apiKey) return res.status(503).json({ configured: false, error: 'LOB_API_KEY not configured — add it to verify real addresses; targeted-mail counts stay estimate-only until then.' });
    try {
      const result = await lobVerifyOne(apiKey, req.body?.address || {});
      res.json({ configured: true, ...result });
    } catch (err: any) {
      res.status(502).json({ error: err.message });
    }
  });

  // Verifies a whole audience list in one call so a campaign's `direct_mail`
  // AudienceList.count can be a VERIFIED deliverable count, not a raw upload
  // count. Small fixed concurrency — Lob rate-limits, and this runs at most
  // once per campaign build, not per keystroke.
  app.post('/api/marketing/verify-address-batch', authMiddleware, express.json(), async (req: any, res) => {
    const apiKey = process.env.LOB_API_KEY;
    if (!apiKey) return res.status(503).json({ configured: false, error: 'LOB_API_KEY not configured — add it to verify the list; the campaign will use the raw upload count instead.' });
    const addresses: Record<string, string>[] = Array.isArray(req.body?.addresses) ? req.body.addresses : [];
    if (!addresses.length) return res.status(400).json({ error: 'No addresses supplied' });
    if (addresses.length > LOB_MAX_BATCH) return res.status(400).json({ error: `Batch capped at ${LOB_MAX_BATCH} addresses per request` });

    try {
      const CONCURRENCY = 5;
      const results: Awaited<ReturnType<typeof lobVerifyOne>>[] = new Array(addresses.length);
      let next = 0;
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, addresses.length) }, async () => {
        while (next < addresses.length) {
          const i = next++;
          results[i] = await lobVerifyOne(apiKey, addresses[i]);
        }
      }));
      const deliverableCount = results.filter(r => r.deliverable).length;
      res.json({ configured: true, total: addresses.length, deliverableCount, results });
    } catch (err: any) {
      res.status(502).json({ error: err.message });
    }
  });

  // ── Stripe: SeedRaiser Pledge ─────────────────────────────────────────────
  app.post('/api/stripe/seedraiser-pledge', authMiddleware, async (req: any, res) => {
    try {
      const stripe = getStripe();
      const uid: string = req.uid;
      const { campaignId, amount, rewardId, message, isAnonymous } = req.body;

      if (!campaignId || !amount || amount < 1) {
        return res.status(400).json({ error: 'campaignId and amount (min $1) required' });
      }
      // The pledge is the campaign creator's earning — read who that is, never the backer.
      const campaign = await firestoreGetDeep('seedRaiserCampaigns', String(campaignId));
      const campaignOwner = String(campaign?.creatorId || '');
      if (!campaignOwner) return res.status(404).json({ error: 'Campaign not found' });

      const sale = await prepareSale(campaignOwner, 'seedraiser', Math.round(amount * 100));
      if (sale.ok === false) return res.status(400).json({ error: sale.error });
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        payment_method_types: ['card'],
        payment_intent_data: paymentRouting(sale.route, sale.fees),
        line_items: [{
          price_data: {
            currency: 'usd',
            product_data: { name: 'Plajah Seed Raiser Pledge' },
            unit_amount: Math.round(amount * 100),
          },
          quantity: 1,
        }],
        success_url: `${trustedRequestOrigin(req)}/?pledge=success`,
        cancel_url:  `${trustedRequestOrigin(req)}/?pledge=cancelled`,
        metadata: {
          ...sale.meta,
          type: 'seedraiser_pledge',
          uid,
          creatorUid: campaignOwner,
          campaignId,
          amount: String(amount),
          rewardId: rewardId ?? '',
          message: message ?? '',
          isAnonymous: String(!!isAnonymous),
          backerName: '', // will be resolved from user profile
        },
      });

      res.json({ url: session.url });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Stripe: Church Donation (one-time or recurring) ───────────────────────
  app.post('/api/stripe/church-donation', authMiddleware, async (req: any, res) => {
    try {
      const stripe = getStripe();
      const uid: string = req.uid;
      const { churchId, churchName, amount, recurring, message } = req.body;

      if (!churchId || !amount || amount < 1) {
        return res.status(400).json({ error: 'churchId and amount (min $1) required' });
      }
      const origin = trustedRequestOrigin(req);
      const isSub = !!recurring && !req.body?.attribution;   // attributed gifts are one-time

      // Route the gift to the CHURCH's connected Stripe account (destination charge)
      // when it has one — so money lands in the church's account, not the platform's.
      const church = await orgWithFinance(churchId);
      const destAcct: string | undefined = church?.stripeAccountId || undefined;
      if (!destAcct) return res.status(400).json({ error: 'This organization has not finished setting up giving yet.' });
      // Fundraiser page / auction item / raffle / dues: checked here, credited by the webhook (services/giftAttributionServer).
      const att = await checkAttribution(giftAttributionDeps, { attribution: req.body?.attribution, orgId: churchId, uid, amount: Number(amount) });
      if (att.ok === false) return res.status(400).json({ error: att.error });
      const fund = att.fund || req.body.fund;
      const attribution = att.attribution;
      // DONOR COVERS THE FEE: charge gift + fee so the church receives exactly the gift. Only meaningful on a
      // destination charge (the platform keeps the fee as application_fee, which pays Stripe's cost). Default ON;
      // the donor may untick (coverFees:false) and the org may disable the offer (financeSettings.donorCoversFees=false).
      const orgOffersFeeCover = (church?.financeSettings?.donorCoversFees) !== false;
      const wantsFeeCover = !!destAcct && orgOffersFeeCover && req.body?.coverFees !== false;
      const feeMath = grossUpCents(Math.round(amount * 100), {
        rate: process.env.STRIPE_FEE_RATE ? Number(process.env.STRIPE_FEE_RATE) : undefined,
        fixedCents: process.env.STRIPE_FEE_FIXED_CENTS ? Number(process.env.STRIPE_FEE_FIXED_CENTS) : undefined,
      });
      const feeCoveredCents = wantsFeeCover ? feeMath.feeCents : 0;
      const chargeCents = wantsFeeCover ? feeMath.grossCents : feeMath.giftCents;
      // Gift metadata is also stamped on the PaymentIntent / Subscription so charge.refunded,
      // invoice.paid (monthly renewals) and the Elevate sync can attribute them to the church.
      const giftMeta = {
        type: 'church_donation', uid, churchId,
        churchName: churchName ?? '',
        fund: fund ?? 'General',
        amount: String(amount),                       // the GIFT (what the church receives), in dollars
        giftCents: String(feeMath.giftCents),
        feeCoveredCents: String(feeCoveredCents),     // extra the donor paid to cover processing; 0 if none
        recurring: String(isSub),
        message: message ?? '',
        attribution,
      };
      const routing = isSub
        ? { subscription_data: { metadata: giftMeta, ...(destAcct ? { transfer_data: { destination: destAcct, ...(feeCoveredCents ? {} : {}) }, ...(feeCoveredCents ? { application_fee_percent: applicationFeePercent(feeCoveredCents, chargeCents) } : {}) } : {}) } }
        : { payment_intent_data: { metadata: giftMeta, ...(destAcct ? { transfer_data: { destination: destAcct }, ...(feeCoveredCents ? { application_fee_amount: feeCoveredCents } : {}) } : {}) } };

      const session = await stripe.checkout.sessions.create({
        mode: isSub ? 'subscription' : 'payment',
        payment_method_types: ['card'],
        line_items: [{
          price_data: {
            currency: 'usd',
            product_data: { name: `${churchName || 'Church'} — ${fund || 'General'} Giving${isSub ? ' (monthly)' : ''}` },
            unit_amount: chargeCents,
            ...(isSub ? { recurring: { interval: 'month' as const } } : {}),
          },
          quantity: 1,
        }],
        ...(routing as any),
        success_url: `${origin}/?give=success&org=${churchId}`,
        cancel_url:  `${origin}/?give=cancelled&org=${churchId}`,
        metadata: {
          type: 'church_donation', uid, churchId,
          churchName: churchName ?? '',
          fund: fund ?? 'General',
          amount: String(amount),
          recurring: String(isSub),
          giftCents: String(feeMath.giftCents),
          feeCoveredCents: String(feeCoveredCents),
          message: message ?? '',
        attribution,
        },
      });

      res.json({ url: session.url, feeCoveredCents, chargeCents });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Elevate: Stripe ↔ Finance Hub (Connect-aware, server-verified access) ─────
  // POST /api/elevate/stripe/sync  {orgId, sinceDays?}  → pull payouts+lines, backfill missed gifts, post journals.
  app.post('/api/elevate/stripe/sync', authMiddleware, async (req: any, res) => {
    const orgId = String(req.body?.orgId || '');
    if (!orgId) return res.status(400).json({ error: 'orgId required' });
    try {
      const gate = await assertOrgFinanceAccess(req.uid, orgId);
      if ('error' in gate) return res.status(gate.status).json({ error: gate.error });
      const acct: string | undefined = gate.org.stripeAccountId;
      if (!acct) return res.status(400).json({ error: 'This organization has no connected Stripe account yet.', code: 'NOT_CONNECTED' });
      if (_syncing.has(orgId)) return res.status(409).json({ error: 'A sync is already running', code: 'BUSY' });
      _syncing.add(orgId);
      try { res.json(await syncOrgStripe(orgId, acct, Number(req.body?.sinceDays) || 90)); }
      finally { _syncing.delete(orgId); }
    } catch (err: any) {
      console.error('[Elevate] sync error:', err?.message);
      if (!res.headersSent) res.status(500).json({ error: err?.message || 'Sync failed' });
    }
  });

  // ── Elevate Budget Pulse: proactive, deduped budget/cash/goal alerts ─────────────────────────
  // Runs the SAME pure math as the Finance Hub (services/acctPulse.ts) with no user present.
  //   POST /api/elevate/budget-alerts/run {orgId}   Firebase token + server-verified finance access → one org
  //   POST /api/elevate/budget-alerts/run           header x-elevate-cron-key: $ELEVATE_CRON_KEY (Cloud Scheduler) → every org with a budget
  //   ELEVATE_ALERTS_SWEEP=1 enables an in-process interval sweep (every ELEVATE_ALERTS_SWEEP_MIN minutes, default 180);
  //   Cloud Run scales to zero, so for production prefer Cloud Scheduler + ELEVATE_CRON_KEY.
  // Alert docs are acctAlerts/{orgId_scope_scopeId_kind_period}: each escalation level fires ONCE per period.
  const _pulseRunning = new Set<string>();
  async function runBudgetAlertsForOrg(orgId: string, pre?: Record<string, any> | null): Promise<{ evaluated: number; created: number; notified: number; skipped?: string }> {
    const out: { evaluated: number; created: number; notified: number; skipped?: string } = { evaluated: 0, created: 0, notified: 0 };
    if (_pulseRunning.has(orgId)) { out.skipped = 'busy'; return out; }
    _pulseRunning.add(orgId);
    try {
      const org = await orgWithFinance(orgId, pre);
      if (!org) { out.skipped = 'not-found'; return out; }
      if (org.financeSettings?.pulseAlertsOff) { out.skipped = 'disabled'; return out; }
      const eq = [{ field: 'orgId', op: 'EQUAL', value: orgId }];
      const rows = async (col: string, n: number) => (await fsQueryDocs(col, eq, n)).map(d => ({ ...d.data, id: d.id }));
      const [accounts, budgets, journals, expenses, projects] = await Promise.all([
        rows('acctAccounts', 2000), rows('acctBudgets', 100), rows('acctJournals', 20000), rows('acctExpenses', 20000), rows('acctProjects', 500),
      ]);
      if (!accounts.length) { out.skipped = 'no-books'; return out; }
      const today = new Date().toLocaleDateString('en-CA', { timeZone: ELEVATE_TZ });
      const alerts = pulseDeriveAlerts({
        orgId, today, accounts: accounts as any, journals: journals as any, expenses: expenses as any, budgets: budgets as any, projects: projects as any,
        ministries: org.ministries || [], funds: org.givingFunds || [], recurring: org.financeSettings?.recurringBills, settings: org.financeSettings || null, mode: 'FULL',
      });
      out.evaluated = alerts.length;
      const fresh: { a: (typeof alerts)[number]; audience: string[] }[] = [];
      for (const a of alerts) {
        if (await firestoreRead('acctAlerts', a.id)) continue;                 // already fired at this level for this period
        const audience = pulseAudience(a, org as any);
        const ok = await firestorePatchDeep('acctAlerts', a.id, deepClean({ ...a, audienceUids: audience, createdAt: Date.now(), source: 'server' }));
        if (ok) fresh.push({ a, audience });
      }
      out.created = fresh.length;
      // Notify: dept head for their dept; finance/bookkeeper/treasurer for all; pastors only for org-level. Honour each user's mute level.
      const byUser = new Map<string, typeof fresh>();
      fresh.forEach(f => f.audience.forEach(u => byUser.set(u, [...(byUser.get(u) || []), f])));
      for (const [uid, items] of byUser) {
        try {
          const u = await firestoreGetDeep('users', uid);
          const pref = u?.elevateAlertPrefs?.[orgId];
          const allowed = items.filter(i => pulsePrefAllows(pref, i.a.severity));
          if (!allowed.length) continue;
          // Never noisy: more than 3 new alerts collapse into a single digest.
          const msgs = allowed.length > 3
            ? [{ title: `${allowed.length} budget alerts need a look`, message: allowed.slice(0, 3).map(i => i.a.title).join(' · ') + ' …', id: allowed[0].a.id }]
            : allowed.map(i => ({ title: i.a.title, message: `${i.a.message} ${i.a.nextStep}`.trim(), id: i.a.id }));
          for (const m of msgs) {
            await firestoreCreate('notifications', { userId: uid, senderId: 'plajah-finance', senderName: org.name || 'Budget Pulse', senderPhoto: org.logoUrl || '', type: 'SYSTEM', title: m.title, message: m.message, targetId: orgId, isRead: false, timestamp: Date.now() });
            out.notified++;
            const tokens: string[] = deviceTokens(u, await firestoreGetDeep(`users/${uid}/private`, 'profile'));
            if (tokens.length) sendFcmMulticast([...new Set(tokens)], { title: m.title, body: m.message.slice(0, 180), channelId: 'system', data: { type: 'SYSTEM', targetId: orgId, senderName: org.name || 'Budget Pulse' } }).catch(() => {});
          }
        } catch (e: any) { console.error('[Elevate] pulse notify failed:', e?.message); }
      }
      return out;
    } catch (e: any) {
      console.error('[Elevate] budget alerts failed for', orgId, e?.message);
      out.skipped = 'error'; return out;
    } finally { _pulseRunning.delete(orgId); }
  }
  async function sweepBudgetAlerts(): Promise<{ orgs: number; created: number; notified: number }> {
    const year = Number(new Date().toLocaleDateString('en-CA', { timeZone: ELEVATE_TZ }).slice(0, 4));
    const b = await fsQueryDocs('acctBudgets', [{ field: 'fiscalYear', op: 'GREATER_THAN_OR_EQUAL', value: year - 1 }], 1000);
    const orgIds = [...new Set(b.map(d => String(d.data.orgId || '')).filter(Boolean))].slice(0, Number(process.env.ELEVATE_ALERTS_MAX_ORGS) || 200);
    let created = 0, notified = 0;
    for (const id of orgIds) { const r = await runBudgetAlertsForOrg(id); created += r.created; notified += r.notified; }
    return { orgs: orgIds.length, created, notified };
  }
  app.post('/api/elevate/budget-alerts/run', (req: any, res: any, next: any) => {
    const provided = String(req.get('x-elevate-cron-key') || '');
    if (!provided) return authMiddleware(req, res, next);
    const expected = process.env.ELEVATE_CRON_KEY || '';
    const a = Buffer.from(provided), b = Buffer.from(expected);
    if (!expected || a.length !== b.length || !nodeCrypto.timingSafeEqual(a, b)) return res.status(401).json({ error: 'invalid or missing cron key' });
    req.pulseCron = true; next();
  }, async (req: any, res: any) => {
    try {
      const orgId = String(req.body?.orgId || '');
      if (req.pulseCron) return res.json(orgId ? await runBudgetAlertsForOrg(orgId) : await sweepBudgetAlerts());
      if (!orgId) return res.status(400).json({ error: 'orgId required' });
      const gate = await assertOrgFinanceAccess(req.uid, orgId);
      if ('error' in gate) return res.status(gate.status).json({ error: gate.error });
      res.json(await runBudgetAlertsForOrg(orgId, gate.org));
    } catch (err: any) {
      console.error('[Elevate] budget-alerts error:', err?.message);
      if (!res.headersSent) res.status(500).json({ error: err?.message || 'Alert run failed' });
    }
  });
  if (process.env.ELEVATE_ALERTS_SWEEP === '1') {
    const every = Math.max(15, Number(process.env.ELEVATE_ALERTS_SWEEP_MIN) || 180) * 60_000;
    setTimeout(() => sweepBudgetAlerts().catch(() => {}), 90_000).unref?.();
    setInterval(() => sweepBudgetAlerts().catch(() => {}), every).unref?.();
    console.log(`[Elevate] budget-alert sweep enabled (every ${every / 60000} min)`);
  }

  // GET /api/elevate/stripe/status?orgId=
  app.get('/api/elevate/stripe/status', authMiddleware, async (req: any, res) => {
    const orgId = String(req.query.orgId || '');
    if (!orgId) return res.status(400).json({ error: 'orgId required' });
    try {
      const gate = await assertOrgFinanceAccess(req.uid, orgId);
      if ('error' in gate) return res.status(gate.status).json({ error: gate.error });
      const acct: string | undefined = gate.org.stripeAccountId;
      const state = await firestoreRead('chmsFinanceMeta', `stripe_${orgId}`);
      const lastSyncAt: number | null = state?.lastSyncAt || null;
      if (!acct) return res.json({ connected: false, payoutsEnabled: false, lastSyncAt, missingRequirements: [] });
      const stripe = getStripe();
      const [account, balance, upcoming] = await Promise.all([
        stripe.accounts.retrieve(acct),
        stripe.balance.retrieve({}, { stripeAccount: acct }).catch(() => null),
        stripe.payouts.list({ limit: 5 }, { stripeAccount: acct }).catch(() => ({ data: [] })),
      ]);
      const sumUsd = (xs: any[] | undefined) => usd((xs || []).filter(b => b.currency === 'usd').reduce((s, b) => s + b.amount, 0));
      const next = (upcoming.data || []).filter((p: any) => p.status === 'pending' || p.status === 'in_transit').sort((a: any, b: any) => a.arrival_date - b.arrival_date)[0];
      const sched = account.settings?.payouts?.schedule;
      const missing: string[] = [...new Set<string>([...(account.requirements?.past_due || []), ...(account.requirements?.currently_due || [])])];
      if (state?.payoutsEnabled !== account.payouts_enabled) stripeStateWrite(orgId, { payoutsEnabled: !!account.payouts_enabled, chargesEnabled: !!account.charges_enabled }).catch(() => {});
      res.json({
        connected: true, accountId: acct, chargesEnabled: !!account.charges_enabled, payoutsEnabled: !!account.payouts_enabled,
        detailsSubmitted: !!account.details_submitted, disabledReason: account.requirements?.disabled_reason || null,
        lastSyncAt, availableBalance: balance ? sumUsd(balance.available) : null, pendingBalance: balance ? sumUsd(balance.pending) : null,
        nextPayoutEstimate: next ? { date: utcDate(next.arrival_date), amount: usd(next.amount), status: next.status }
          : sched ? { schedule: sched.interval === 'daily' ? `Daily (${sched.delay_days ?? 2}-day delay)` : `${sched.interval}${sched.weekly_anchor ? ' on ' + sched.weekly_anchor : ''}${sched.monthly_anchor ? ' on day ' + sched.monthly_anchor : ''}` } : null,
        missingRequirements: missing,
      });
    } catch (err: any) {
      console.error('[Elevate] status error:', err?.message);
      res.status(500).json({ error: err?.message || 'Status failed' });
    }
  });

  // POST /api/elevate/stripe/link {orgId, kind:'fix'|'dashboard'} → org-aware Stripe link for ANY finance user
  // (the legacy /connect/dashboard-link only works for whoever originally onboarded the account).
  app.post('/api/elevate/stripe/link', authMiddleware, async (req: any, res) => {
    const orgId = String(req.body?.orgId || '');
    if (!orgId) return res.status(400).json({ error: 'orgId required' });
    try {
      const gate = await assertOrgFinanceAccess(req.uid, orgId);
      if ('error' in gate) return res.status(gate.status).json({ error: gate.error });
      const acct: string | undefined = gate.org.stripeAccountId;
      if (!acct) return res.status(400).json({ error: 'No connected Stripe account', code: 'NOT_CONNECTED' });
      const stripe = getStripe();
      const origin = trustedRequestOrigin(req);
      if (req.body?.kind === 'dashboard') return res.json({ url: (await stripe.accounts.createLoginLink(acct)).url });
      const link = await stripe.accountLinks.create({
        account: acct, type: 'account_onboarding',
        refresh_url: `${origin}?org=${orgId}&connect=refresh`, return_url: `${origin}?org=${orgId}&connect=success`,
      });
      res.json({ url: link.url });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Could not create Stripe link' });
    }
  });

  // POST /api/elevate/statements/email {orgId, rangeLabel, items:[{key, personIds, name, total, pdfBase64}]}
  // Finance staff email year-end/quarterly statements as PDF attachments. The client renders the PDFs
  // (services/givingPdf — the same builder as Download PDF); the SERVER picks each recipient address from the
  // org's own chmsPeople records (never a client-supplied address), so this can't be used as a mail relay.
  // Max 25 per call (the client chunks); Resend's 2 req/s limit is respected with a short gap between sends.
  const statementEmailLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, max: 200, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req: any) => `stmtmail:${req.uid || req.ip}`,
    message: { error: 'Statement email limit reached — try again in an hour' },
  });
  app.post('/api/elevate/statements/email', authMiddleware, statementEmailLimiter, express.json({ limit: '12mb' }), async (req: any, res) => {
    const { orgId, rangeLabel, items } = req.body || {};
    if (typeof orgId !== 'string' || !orgId || typeof rangeLabel !== 'string' || !Array.isArray(items)) return res.status(400).json({ error: 'orgId, rangeLabel and items required' });
    if (items.length > 25) return res.status(400).json({ error: 'At most 25 statements per request' });
    try {
      const gate = await assertOrgFinanceAccess(req.uid, orgId);
      if ('error' in gate) return res.status(gate.status).json({ error: gate.error });
      if (!process.env.RESEND_API_KEY) return res.json({ configured: false, sent: [], skipped: items.map((i: any) => ({ key: String(i?.key || ''), reason: 'email_not_configured' })) });
      const so = statementOrgOf(gate.org as any);
      const replyTo = EMAIL_RE.test(gate.org.location?.email || '') ? gate.org.location.email : undefined;
      const label = rangeLabel.slice(0, 60);
      const sent: string[] = []; const skipped: Array<{ key: string; reason: string }> = [];
      for (const it of items) {
        const key = String(it?.key || '').slice(0, 120);
        const pdf = typeof it?.pdfBase64 === 'string' ? it.pdfBase64 : '';
        if (!pdf.startsWith('JVBER') || pdf.length > 2_800_000) { skipped.push({ key, reason: 'bad_pdf' }); continue; }
        const ids: string[] = (Array.isArray(it?.personIds) ? it.personIds : []).filter((x: any) => typeof x === 'string' && x).slice(0, 12);
        let to = '';
        for (const pid of ids) {
          const p = await firestoreRead('chmsPeople', pid);
          if (!p || p.orgId !== orgId) continue;
          if (typeof p.email === 'string' && EMAIL_RE.test(p.email.trim())) { to = p.email.trim(); break; }
        }
        if (!to) { skipped.push({ key, reason: 'no_email' }); continue; }
        const name = String(it?.name || 'Friend').slice(0, 120);
        const total = Number(it?.total) || 0;
        const file = `${label.replace(/[^A-Za-z0-9]+/g, '-')}-giving-statement.pdf`;
        const ok = await sendViaResend(to, statementEmail(so, name, label, total), undefined, [{ filename: file, content: pdf }], replyTo);
        if (ok) sent.push(key); else skipped.push({ key, reason: 'send_failed' });
        await new Promise(r => setTimeout(r, 550));
      }
      res.json({ configured: true, sent, skipped });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Could not email statements' });
    }
  });

  billing.register(app);

  // ── Email: broadcast to a list (Resend HTTP API) ──────────────────────────
  // Sends when RESEND_API_KEY is configured; otherwise reports configured:false
  // (in-app + push already reached members). Same "works when keys set" pattern
  // as the Stripe endpoints.
  // Was an open relay for any signed-in account (guests included): 500 recipients + arbitrary
  // HTML from the platform domain. Now registered-only, per-uid daily quota, text-only unless
  // a platform admin, and every mail names the sending account.
  const emailBroadcastLimiter = rateLimit({
    windowMs: 24 * 60 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req: any) => `emailbc:${req.uid || req.ip}`,
    message: { error: 'Daily email broadcast limit reached' },
  });
  app.post('/api/email/broadcast', authMiddleware, requireRegisteredUser, emailBroadcastLimiter, express.json(), async (req: any, res) => {
    try {
      const key = process.env.RESEND_API_KEY;
      const isAdmin = await isPlatformAdminReq(req);
      const { subject: rawSubject, text: rawText, recipients } = req.body || {};
      const html = isAdmin ? req.body?.html : undefined;
      const subject = typeof rawSubject === 'string' ? rawSubject.slice(0, 200) : rawSubject;
      const text = isAdmin ? rawText : `${String(rawText || '').slice(0, 20000)}\n\n—\nSent via Plajah by account ${req.uid}. Report abuse: abuse@plajah.com`;
      if (!Array.isArray(recipients) || recipients.length === 0 || !subject) {
        return res.status(400).json({ error: 'recipients + subject required' });
      }
      if (!key) return res.json({ sent: 0, configured: false });
      const from = process.env.RESEND_FROM || 'Plajah <onboarding@resend.dev>';
      const to = recipients.filter((e: any) => typeof e === 'string' && e.includes('@')).slice(0, 500);
      let sent = 0;
      for (let i = 0; i < to.length; i += 100) {
        const batch = to.slice(i, i + 100).map((addr: string) => ({ from, to: addr, subject, ...(html ? { html } : { text: text || '' }) }));
        const r = await fetch('https://api.resend.com/emails/batch', {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(batch),
        });
        if (r.ok) sent += batch.length;
      }
      res.json({ sent, configured: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Stripe: Business Order Payment ────────────────────────────────────────
  // (/api/stripe/business-order was removed: it charged client-sent prices to the platform and was
  // never fulfilled. Business checkout is /api/store/create-order, priced server-side.)

  // ── Artist Services: promo plan (per-event or monthly). Prices are fixed here, never sent by the client.
  const ARTIST_SERVICE_PLANS = {
    PER_EVENT: { cents: 2999, label: 'Artist Services — Per Event', mode: 'payment' as const },
    MONTHLY:   { cents: 499,  label: 'Artist Services — Monthly',   mode: 'subscription' as const },
  };
  app.post('/api/stripe/artist-services-checkout', authMiddleware, express.json(), async (req: any, res) => {
    try {
      const plan = req.body?.plan === 'MONTHLY' ? 'MONTHLY' : req.body?.plan === 'PER_EVENT' ? 'PER_EVENT' : null;
      if (!plan) return res.status(400).json({ error: 'plan must be PER_EVENT or MONTHLY' });
      const p = ARTIST_SERVICE_PLANS[plan];
      const stripe = getStripe();
      const origin = trustedRequestOrigin(req);
      const session = await stripe.checkout.sessions.create({
        mode: p.mode,
        payment_method_types: ['card'],
        line_items: [{
          price_data: {
            currency: 'usd',
            product_data: { name: p.label },
            unit_amount: p.cents,
            ...(p.mode === 'subscription' ? { recurring: { interval: 'month' as const } } : {}),
          },
          quantity: 1,
        }],
        success_url: `${origin}/?artist_services=success`,
        cancel_url:  `${origin}/?artist_services=cancelled`,
        metadata: { type: 'artist_services', uid: req.uid, plan },
        client_reference_id: req.uid,
      });
      res.json({ checkoutUrl: session.url });
    } catch (err: any) {
      console.error('[Stripe] artist-services-checkout error:', err.message);
      res.status(500).json({ error: err.message || 'Failed to create checkout session' });
    }
  });

  app.get('/api/stripe/artist-services-status', authMiddleware, async (req: any, res) => {
    try {
      res.json({ subscription: await firestoreRead('artistServicesSubscriptions', req.uid) });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // --- Mux Integration ---

  // Shared optimal Mux asset settings — per-title smart encoding, 4K ceiling,
  // MP4 rendition for download/fallback, normalised audio levels.
  const MUX_ASSET_SETTINGS = {
    playback_policy: ['public'] as ['public'],
    encoding_tier: 'smart' as const,         // per-title encoding (better quality, lower bitrate)
    max_resolution_tier: '2160p' as const,   // accept 4K source, transcode down as needed
    mp4_support: 'standard' as const,        // MP4 rendition for compatibility/download
    normalize_audio: true,                   // loudness normalisation (EBU R128)
  };

  async function getMux() {
    const { MUX_TOKEN_ID, MUX_TOKEN_SECRET } = process.env;
    if (!MUX_TOKEN_ID || !MUX_TOKEN_SECRET) throw new Error('Mux keys not configured');
    const Mux = (await import('@mux/mux-node')).default;
    return new Mux({ tokenId: MUX_TOKEN_ID, tokenSecret: MUX_TOKEN_SECRET });
  }

  // Poll until Mux asset has a playback ID (fires quickly, often within seconds)
  async function waitForPlaybackId(mux: any, assetId: string): Promise<string | undefined> {
    for (let i = 0; i < 60; i++) {           // up to 4 min (60 × 4 s)
      await new Promise(r => setTimeout(r, 4000));
      try {
        const a = await mux.video.assets.retrieve(assetId);
        if (a.playback_ids?.[0]?.id) return a.playback_ids[0].id;
        if (a.status === 'errored') return undefined;
      } catch { return undefined; }
    }
    return undefined;
  }

  // Per-user rate limiter for live stream creation (max 5 per 10 minutes)
  const muxLiveRateLimit = rateLimit({
    windowMs: 10 * 60 * 1000,
    max: 5,
    // Per-uid (authMiddleware runs first); IP fallback uses Express's trust-proxy req.ip via an
    // IPv6-safe key — never the raw, client-forgeable X-Forwarded-For header.
    keyGenerator: uidOrIpKey,
    message: { error: 'Too many live stream requests. Please wait before creating another stream.' },
    standardHeaders: true,
    legacyHeaders: false,
  });

  // POST /api/mux/upload — browser gets an upload URL and PUTs directly to Mux
  // tightJson: this route previously took no body at all — it needs one now (the trace tag),
  // and a 10 kB cap is plenty for a 255-char string.
  app.post('/api/mux/upload', authMiddleware, requireCapability('canUpload'), tightJson, async (req, res) => {
    try {
      const mux = await getMux();
      const corsOrigin = trustedRequestOrigin(req);
      // Trace tag from the client (attempt id, uid, target release). Stamped on the asset so
      // an abandoned upload can be attributed to a creator instead of sitting anonymous.
      // Mux caps this at 255 chars; never trust the client's length.
      // The owner stamp comes first and from the token: /api/mux/asset and /playback read it back from Mux.
      const passthrough = muxOwnerTag((req as any).uid, String(req.body?.passthrough || ''));
      const upload = await mux.video.uploads.create({
        new_asset_settings: { ...MUX_ASSET_SETTINGS, passthrough },
        cors_origin: corsOrigin,
        // 24-hour window: a multi-GB film on a slow connection can take hours, and
        // UpChunk resumes within this window. 1 hour was too tight for large masters.
        timeout: 86400,
      });
      res.json({ id: upload.id, url: upload.url });
    } catch (error: any) {
      console.error('[Mux] upload create error:', error.message);
      res.status(500).json({ error: error.message || 'Failed to create Mux upload URL' });
    }
  });

  // Org media: orgs publish to PUBLIC / ORG / DEPARTMENT / CLASS audiences; internal items use signed
  // Mux playback and are checked on every play (routes/orgMedia.ts).
  app.use('/api/org-media', apiLimiter, express.json({ limit: '8kb' }), createOrgMediaRouter({
    corsOrigin: req => trustedRequestOrigin(req),
    mux: {
      async createUpload({ signed, passthrough, corsOrigin }) {
        const mux = await getMux();
        const upload = await mux.video.uploads.create({
          new_asset_settings: { ...MUX_ASSET_SETTINGS, playback_policy: [signed ? 'signed' : 'public'] as any, passthrough },
          cors_origin: corsOrigin,
          timeout: 86400,
        });
        return { id: upload.id, url: upload.url };
      },
      async getUpload(id) {
        const mux = await getMux();
        const u = await mux.video.uploads.retrieve(id);
        return { status: u.status, assetId: u.asset_id || undefined };
      },
      async getAsset(id) {
        const mux = await getMux();
        const a = await mux.video.assets.retrieve(id);
        return { status: a.status, playbackId: a.playback_ids?.[0]?.id, durationSec: a.duration || undefined };
      },
    },
  }));

  // GET /api/mux/asset — poll upload status until asset_id is present
  app.get('/api/mux/asset', authMiddleware, async (req, res) => {
    try {
      const { uploadId } = req.query;
      if (!uploadId) return res.status(400).json({ error: 'Missing uploadId' });
      const mux = await getMux();
      const upload = await mux.video.uploads.retrieve(uploadId as string);
      const uploadOwner = muxOwnerOf((upload as any).new_asset_settings?.passthrough);
      if (uploadOwner && uploadOwner !== (req as any).uid && !(await isPlatformAdminReq(req))) return res.status(403).json({ error: 'Not your upload' });
      res.json({ status: upload.status, assetId: upload.asset_id });
    } catch (error: any) {
      console.error('[Mux] asset retrieve error:', error.message);
      res.status(500).json({ error: error.message });
    }
  });

  // POST /api/mux/create-asset-from-url — ingest a public URL into Mux
  // Returns playbackId as soon as it's available (usually within a few seconds
  // of the first segments being ready — full transcoding continues in background).
  app.post('/api/mux/create-asset-from-url', authMiddleware, requireCapability('canUpload'), express.json(), async (req, res) => {
    try {
      const { url } = req.body;
      if (!url) return res.status(400).json({ error: 'Missing url' });
      let parsedUrl: URL;
      try { parsedUrl = validateProxyUrl(String(url)); }
      catch (e: any) { return res.status(400).json({ error: e.message }); }

      const mux = await getMux();
      const asset = await mux.video.assets.create({
        inputs: [{ url: parsedUrl.toString() }],
        ...MUX_ASSET_SETTINGS,
        passthrough: muxOwnerTag((req as any).uid),
      });

      const assetId = asset.id;
      let playbackId: string | undefined = asset.playback_ids?.[0]?.id;
      if (!playbackId) playbackId = await waitForPlaybackId(mux, assetId);

      res.json({ assetId, playbackId });
    } catch (error: any) {
      console.error('[Mux] create-asset-from-url error:', error.message);
      res.status(500).json({ error: error.message });
    }
  });

  // ─── plajah-ops mirrors (services/opsMirror.ts) ─────────────────────────────────────────────────
  // The ops database's rules authorize against copies of organizations / productions / businessPages /
  // admins. Both routes only re-copy the CURRENT plajah-prod doc and ignore any body, so they need no
  // auth: a forged call can only cause a redundant copy (rate-limited).
  const opsMirrorLimit = rateLimit({ windowMs: 60_000, max: 120, standardHeaders: true, legacyHeaders: false });
  // Eventarc Firestore "document.written" trigger on plajah-prod (scripts/provisionOpsDatabase.mjs).
  app.post('/api/ops-mirror/event', opsMirrorLimit, async (req, res) => {
    const target = subjectToDoc(String(req.headers['ce-subject'] || ''));
    if (!target) return res.status(204).end();
    const r = await mirrorDoc(firestoreAuthHeaders, target.collection, target.id);
    // A non-2xx makes Eventarc retry, which is what an 'error' should get.
    res.status(r === 'error' ? 503 : 204).end();
  });
  // The client calls this right after it creates or edits an org, so ops access (e.g. the onboarding
  // vault) doesn't wait on the trigger.
  // The narrow finance view for people who can't read organizations/{id}/private/finance: members get the tax
  // identity for their own statements, department leaders also the approval limits. Finance roles read the doc itself.
  app.get('/api/org-finance/view', authMiddleware, async (req: any, res) => {
    const orgId = String(req.query.orgId || '');
    if (!/^[A-Za-z0-9_-]{1,200}$/.test(orgId)) return res.status(400).json({ error: 'Bad orgId' });
    const org = await firestoreGetDeep('organizations', orgId);
    if (!org) return res.status(404).json({ error: 'Not found' });
    let isMember = !!(await firestoreRead('orgMemberIndex', `${orgId}_${req.uid}`));
    if (!isMember) {
      const gifts = await Promise.all([
        fsQueryDocs('chmsContributions', [{ field: 'linkedUid', op: 'EQUAL', value: req.uid }, { field: 'orgId', op: 'EQUAL', value: orgId }], 1).catch(() => []),
        fsQueryDocs('donations', [{ field: 'fromId', op: 'EQUAL', value: req.uid }, { field: 'churchId', op: 'EQUAL', value: orgId }], 1).catch(() => []),
      ]);
      isMember = gifts.some(g => g.length > 0);
    }
    const level = financeViewLevel(org, req.uid, isMember);
    if (level === 'none') return res.status(403).json({ error: 'Not a member of this organization' });
    res.setHeader('Cache-Control', 'private, no-store');
    res.json(financeViewFor(await orgWithFinance(orgId, org), level));
  });

  app.post('/api/ops-mirror/sync', opsMirrorLimit, express.json({ limit: '2kb' }), async (req, res) => {
    const collection = String(req.body?.collection || ''), id = String(req.body?.id || '');
    if (!isMirroredPath(collection, id)) return res.status(400).json({ error: 'Not a mirrored document' });
    const r = await mirrorDoc(firestoreAuthHeaders, collection, id);
    res.status(r === 'error' ? 503 : 200).json({ result: r });
  });
  // Safety net for missed events: full reconcile shortly after boot and every 15 minutes.
  const runOpsReconcile = () => reconcileMirrors(firestoreAuthHeaders)
    .then(t => { const bad = Object.entries(t).filter(([, v]) => v.errors); if (bad.length) console.warn('[opsMirror] reconcile errors', JSON.stringify(t)); })
    .catch(e => console.warn('[opsMirror] reconcile failed:', e?.message));
  if (process.env.NODE_ENV === 'production') {
    setTimeout(runOpsReconcile, 30_000).unref?.();
    setInterval(runOpsReconcile, 15 * 60_000).unref?.();
  }

  // POST /api/live/finalize — assemble a real-time cloud recording (segments uploaded live to
  // liveRecordings/{streamId}/seg_*) and hand it to Mux, so ending a stream needs NO device upload.
  // Concatenates the segments (a valid WebM in order) and PUTs the result straight into a Mux
  // direct-upload — no public Storage URL required. Returns the Mux playback id. On any failure the
  // client falls back to uploading its on-device blob, so replays never break.
  app.post('/api/live/finalize', authMiddleware, express.json(), async (req: any, res: any) => {
    try {
      const { streamId } = req.body || {};
      if (!streamId || typeof streamId !== 'string' || !/^[\w-]{1,128}$/.test(streamId)) return res.status(400).json({ error: 'Missing streamId' });
      // Owner = the uploader stamped on the first segment (the manifest doc is client-writable, so never that).
      const recordingOwner = await gcsObjectOwner(`liveRecordings/${streamId}/seg_00000.webm`);
      if (recordingOwner !== req.uid && !(await isPlatformAdminReq(req))) return res.status(403).json({ error: 'Not your recording' });
      const manifest = await firestoreRead('liveRecordings', streamId);
      const count = Number(manifest?.segments || 0);
      if (!count) return res.status(404).json({ error: 'No cloud segments for this stream' });

      // Download + concat the segments in order.
      const parts: Buffer[] = [];
      let total = 0;
      for (let i = 0; i < count; i++) {
        const b = await gcsDownload(`liveRecordings/${streamId}/seg_${String(i).padStart(5, '0')}.webm`);
        if (b && b.length) { parts.push(b); total += b.length; }
        if (total > 1_500_000_000) return res.status(413).json({ error: 'Recording too large for cloud assemble — use device save' });
      }
      if (!parts.length) return res.status(404).json({ error: 'Segments missing' });
      const combined = Buffer.concat(parts);

      // Push into Mux via a direct upload (server → Mux, no public Storage object needed).
      const mux = await getMux();
      const upload = await mux.video.uploads.create({ new_asset_settings: { ...MUX_ASSET_SETTINGS, passthrough: muxOwnerTag(req.uid) }, cors_origin: '*', timeout: 86400 });
      const putRes = await fetch(upload.url, { method: 'PUT', headers: { 'Content-Type': 'video/webm' }, body: combined as any });
      if (!putRes.ok) return res.status(502).json({ error: `Mux upload failed: HTTP ${putRes.status}` });

      // Resolve the asset id, then its playback id.
      let assetId: string | undefined;
      for (let i = 0; i < 30 && !assetId; i++) {
        await new Promise(r => setTimeout(r, 2000));
        try { const u = await mux.video.uploads.retrieve(upload.id); assetId = u.asset_id || undefined; if (u.status === 'errored') break; } catch { /* keep polling */ }
      }
      const playbackId = assetId ? await waitForPlaybackId(mux, assetId) : undefined;
      res.json({ muxPlaybackId: playbackId, assetId });
    } catch (error: any) {
      console.error('[live/finalize] error:', error?.message);
      res.status(500).json({ error: error?.message || 'finalize failed' });
    }
  });

  // ─── FAST channel feeds — the industry formats platform guides (Roku/Samsung/LG/Google/Fire)
  //     ingest. PUBLIC (no auth): the platforms PULL these over HTTP. Only PUBLISHED channels
  //     (a fast_channels doc with isPublished !== false) appear. See services/fastChannelEpg.ts.
  const fastChannelsPublished = async (): Promise<EpgChannel[]> => {
    const docs = await queryFirebase('fast_channels', [{ field: 'isPublished', value: true }], 200);
    return (docs || [])
      .filter((c: any) => c && c.ownerId)
      .map((c: any) => ({ id: `plajah.${c.ownerId}`, name: c.name || 'Channel', number: c.number, category: c.category, logoUrl: c.logoUrl }));
  };
  const slotsFor = async (ownerId: string): Promise<EpgSlot[]> => {
    const sched: any = await firestoreRead('fast_channel_schedules', ownerId);
    const slots: any[] = Array.isArray(sched?.slots) ? sched.slots : [];
    return slots
      .map(s => ({
        title: s.videoTitle || s.bumperTitle || (s.type === 'AD_BREAK' ? 'Ad Break' : s.type === 'LIVE_INTERRUPT' ? 'Live' : 'Program'),
        // EXACT seconds via the shared resolver, so the guide's wall-clock matches the player's.
        durationSec: slotDurationSec(s),
      }))
      .filter(s => s.title);
  };

  // GET /api/fast/lineup.json — the channel lineup (number/name/category/logo).
  app.get('/api/fast/lineup.json', async (_req, res) => {
    try {
      const channels = await fastChannelsPublished();
      res.set('Access-Control-Allow-Origin', '*');
      res.json({ channels: channels.sort((a, b) => (a.number ?? 9999) - (b.number ?? 9999) || a.name.localeCompare(b.name)) });
    } catch (e: any) { res.status(500).json({ error: e.message }); }
  });

  // GET /api/fast/epg.xml — XMLTV guide for every published channel, next 24h.
  app.get('/api/fast/epg.xml', async (_req, res) => {
    try {
      const channels = await fastChannelsPublished();
      const from = Date.now();
      const entries = await Promise.all(channels.map(async (channel) => {
        const ownerId = channel.id.replace(/^plajah\./, '');
        const programmes = buildProgramGuide(await slotsFor(ownerId), from, 24);
        return { channel, programmes };
      }));
      res.set('Access-Control-Allow-Origin', '*');
      res.type('application/xml').send(buildXmltv(entries.filter(e => e.programmes.length)));
    } catch (e: any) { res.status(500).send(`<!-- epg error: ${e.message} -->`); }
  });

  // GET /api/fast/:ownerId/feed.mrss — MRSS content feed for one channel (its FAST-opted videos).
  app.get('/api/fast/:ownerId/feed.mrss', async (req, res) => {
    try {
      const ownerId = String(req.params.ownerId);
      const meta: any = await firestoreRead('fast_channels', ownerId);
      if (!meta || meta.isPublished === false) return res.status(404).type('application/xml').send('<!-- channel not found -->');
      const channel: EpgChannel = { id: `plajah.${ownerId}`, name: meta.name || 'Channel', number: meta.number, category: meta.category, logoUrl: meta.logoUrl };
      const vids = await queryFirebase('videos', [{ field: 'ownerId', value: ownerId }, { field: 'allowInFastChannel', value: true }], 300);
      const items: MrssItem[] = (vids || [])
        .filter((v: any) => !isFutureRelease(v))   // scheduled ("Release later") videos stay out of the public feed until release
        .map((v: any) => {
          const url = v.muxPlaybackId ? `https://stream.mux.com/${v.muxPlaybackId}.m3u8` : v.url;
          if (!url) return null;
          return { id: v.id || v.identifier || url, title: v.title || 'Untitled', description: cleanDescription(v.description) || undefined, url,
            thumbnailUrl: v.muxPlaybackId ? `https://image.mux.com/${v.muxPlaybackId}/thumbnail.png?width=640&height=360&time=5` : (v.thumbnailUrl || v.coverImageUrl),
            durationSec: Number(v.duration) || undefined };
        })
        .filter(Boolean) as MrssItem[];
      const host = publicHost(req);
      res.set('Access-Control-Allow-Origin', '*');
      res.type('application/xml').send(buildMrss(channel, items, `https://${host}/c/${ownerId}`));
    } catch (e: any) { res.status(500).type('application/xml').send(`<!-- mrss error: ${e.message} -->`); }
  });

  // GET /api/fast/:ownerId/now.json — deterministic "on now + next" for one channel, from the same
  // epoch-anchored loop the player and the XMLTV guide use. Handy for a guide UI or a poster overlay.
  app.get('/api/fast/:ownerId/now.json', async (req, res) => {
    try {
      const ownerId = String(req.params.ownerId);
      const meta: any = await firestoreRead('fast_channels', ownerId);
      if (!meta || meta.isPublished === false) return res.status(404).json({ error: 'channel not found' });
      const { now, next } = nowAndNext(await slotsFor(ownerId), Date.now());
      res.set('Access-Control-Allow-Origin', '*');
      res.set('Cache-Control', 'no-store');
      res.json({ channel: { id: `plajah.${ownerId}`, name: meta.name || 'Channel', number: meta.number, category: meta.category }, now: now || null, next: next || null });
    } catch (e: any) { res.status(500).json({ error: e.message }); }
  });

  // ── Linear HLS origin (external carriage) — see services/fastChannelHls.ts. In-app playback does
  //    NOT use these; they exist so a TV platform / IPTV aggregator can pull a standard M3U + HLS.
  // Mux VOD playlists are static, so cache the fetched text briefly to cut egress + latency.
  const muxPlaylistCache = new Map<string, { text: string; exp: number }>();
  const fetchPlaylistCached = async (url: string): Promise<string> => {
    const hit = muxPlaylistCache.get(url);
    if (hit && hit.exp > Date.now()) return hit.text;
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const text = r.ok ? await r.text() : '';
    if (text) { muxPlaylistCache.set(url, { text, exp: Date.now() + 5 * 60_000 }); if (muxPlaylistCache.size > 500) muxPlaylistCache.clear(); }
    return text;
  };
  const rawSlotsFor = async (ownerId: string): Promise<any[]> => {
    const sched: any = await firestoreRead('fast_channel_schedules', ownerId);
    return Array.isArray(sched?.slots) ? sched.slots : [];
  };

  // GET /api/fast/lineup.m3u8 — standards M3U channel lineup (companion to epg.xml; tvg-id matches).
  app.get('/api/fast/lineup.m3u8', async (req, res) => {
    try {
      const channels = await fastChannelsPublished();
      const list: M3uChannel[] = channels
        .map(c => ({ ownerId: c.id.replace(/^plajah\./, ''), name: c.name, number: c.number, category: c.category, logoUrl: c.logoUrl }))
        .sort((a, b) => (a.number ?? 9999) - (b.number ?? 9999) || a.name.localeCompare(b.name));
      res.set('Access-Control-Allow-Origin', '*');
      res.type('application/x-mpegURL').send(buildM3uLineup(list, `https://${publicHost(req)}/api/fast`));
    } catch (e: any) { res.status(500).send(`#EXTM3U\n# error: ${e.message}\n`); }
  });

  // GET /api/fast/:ownerId/stream.m3u8 — the channel's linear HLS origin. Stitches the Mux content
  // programmes into one rolling live playlist; falls back to a redirect to the current programme.
  app.get('/api/fast/:ownerId/stream.m3u8', async (req, res) => {
    try {
      const ownerId = String(req.params.ownerId);
      const meta: any = await firestoreRead('fast_channels', ownerId);
      if (!meta || meta.isPublished === false) return res.status(404).type('application/x-mpegURL').send('#EXTM3U\n# channel not found\n');
      const slots = await rawSlotsFor(ownerId);
      const now = Date.now();
      const playlist = await buildLinearMediaPlaylist({ slots: slots as any, atMs: now, fetchText: fetchPlaylistCached }).catch(() => null);
      res.set('Access-Control-Allow-Origin', '*');
      res.set('Cache-Control', 'no-store');
      if (playlist) return res.type('application/x-mpegURL').send(playlist);
      const fallback = currentProgrammeMasterUrl(slots as any, now);
      if (fallback) return res.redirect(302, fallback);
      res.status(404).type('application/x-mpegURL').send('#EXTM3U\n# no playable content\n');
    } catch (e: any) { res.status(500).type('application/x-mpegURL').send(`#EXTM3U\n# error: ${e.message}\n`); }
  });

  app.get('/api/mux/playback', authMiddleware, async (req, res) => {
    try {
      const { assetId } = req.query;
      if (!assetId) return res.status(400).json({ error: 'Missing assetId' });

      const { MUX_TOKEN_ID, MUX_TOKEN_SECRET } = process.env;
      if (!MUX_TOKEN_ID || !MUX_TOKEN_SECRET) {
        return res.status(500).json({ error: 'Live video is not configured on this server.' });
      }

      const Mux = (await import('@mux/mux-node')).default;
      const mux = new Mux({
        tokenId: MUX_TOKEN_ID,
        tokenSecret: MUX_TOKEN_SECRET,
      });

      const asset = await mux.video.assets.retrieve(assetId as string);
      const readable = muxAssetReadable({
        passthrough: (asset as any).passthrough, createdAtMs: Number((asset as any).created_at) * 1000,
        callerUid: (req as any).uid, isAdmin: await isPlatformAdminReq(req), now: Date.now(),
      });
      if (!readable) return res.status(403).json({ error: 'Not your asset' });
      // Only expose the playback ID once the asset is fully ready — prevents
      // the client from trying to stream a manifest that doesn't exist yet.
      const playbackId = asset.status === 'ready' ? asset.playback_ids?.[0]?.id : undefined;
      res.json({ status: asset.status, playbackId, asset });
    } catch (error: any) {
      console.error('Mux playback error:', error);
      res.status(500).json({ error: error.message });
    }
  });

  // --- Mux Live Streaming ---
  // Auth + per-user rate limit protects against stream creation abuse and billing attacks
  app.post('/api/mux/live/create', authMiddleware, requireCapability('canGoLive'), muxLiveRateLimit, express.json(), async (req, res) => {
    try {
      // LIVE_PROVIDER=livewire: our own origin (plajah-live-1) + Bunny instead of Mux. Same response
      // shape; playbackId is null and playbackUrl is the Bunny HLS URL (services/livewire/originLive.ts).
      const lw = await import('./services/livewire/originLive.js');
      const lwCfg = lw.liveProvider() === 'livewire' ? lw.originLiveConfig() : null;
      if (lwCfg) {
        const id = lw.newOriginStreamId();
        const ing = lw.originIngest(lwCfg, id, String((req as any).uid));
        return res.json({
          streamId: id,
          streamKey: ing.obsStreamKey,
          rtmpUrl: ing.obsServer,
          srtUrl: ing.srtUrl,
          playbackId: null,
          playbackUrl: lw.originPlaybackUrl(lwCfg, id),
          provider: 'livewire',
          expiresAt: ing.expiresAt,
        });
      }
      const { MUX_TOKEN_ID, MUX_TOKEN_SECRET } = process.env;
      if (!MUX_TOKEN_ID || !MUX_TOKEN_SECRET) {
        return res.status(500).json({ error: 'Live video is not configured on this server.' });
      }
      const Mux = (await import('@mux/mux-node')).default;
      const mux = new Mux({ tokenId: MUX_TOKEN_ID, tokenSecret: MUX_TOKEN_SECRET });
      const ownerTag = muxOwnerTag((req as any).uid);
      const stream = await mux.video.liveStreams.create({
        passthrough: ownerTag,
        playback_policy: ['public'],
        new_asset_settings: { playback_policy: ['public'], passthrough: ownerTag },
        latency_mode: 'reduced',
        reconnect_window: 60, // 60s reconnect window for dropped SRT/RTMP connections
      });
      const streamKey = stream.stream_key ?? '';
      res.json({
        streamId: stream.id,
        streamKey,
        rtmpUrl: 'rtmps://global-live.mux.com:443/app',
        // SRT ingest — OBS 29+, vMix, Haivision, ffmpeg all support this natively
        srtUrl: `srt://global-live.mux.com:5001?streamid=${streamKey}`,
        playbackId: stream.playback_ids?.[0]?.id ?? null,
      });
    } catch (error: any) {
      console.error('Mux live create error:', error);
      res.status(500).json({ error: error.message });
    }
  });

  /** Who started this Mux stream: the owner stamp, or for streams made before the stamp, their live_streams doc. */
  const callerOwnsMuxStream = async (req: any, stream: any): Promise<boolean> => {
    const owner = muxOwnerOf(stream?.passthrough);
    if (owner) return owner === req.uid || isPlatformAdminReq(req);
    const docs = await queryFirebase('live_streams', [{ field: 'muxStreamId', value: String(stream?.id || '') }], 1).catch(() => []);
    return (docs || []).some((d: any) => d.ownerId === req.uid) || isPlatformAdminReq(req);
  };

  app.delete('/api/mux/live/:streamId', authMiddleware, async (req, res) => {
    try {
      const { streamId } = req.params;
      // Origin streams have nothing to tear down: the path closes when the encoder stops, and the
      // publish token expires on its own. No recording yet on this path (assetId null).
      if ((await import('./services/livewire/originLive.js')).isOriginStreamId(streamId)) return res.json({ ok: true, assetId: null, playbackId: null });
      const { MUX_TOKEN_ID, MUX_TOKEN_SECRET } = process.env;
      if (!MUX_TOKEN_ID || !MUX_TOKEN_SECRET) {
        return res.status(500).json({ error: 'Live video is not configured on this server.' });
      }
      const Mux = (await import('@mux/mux-node')).default;
      const mux = new Mux({ tokenId: MUX_TOKEN_ID, tokenSecret: MUX_TOKEN_SECRET });

      if (!(await callerOwnsMuxStream(req, await mux.video.liveStreams.retrieve(streamId)))) return res.status(403).json({ error: 'Not your stream' });

      // complete() signals end-of-stream and triggers asset creation from new_asset_settings.
      // disable() only stops ingestion — it does NOT create a recording asset.
      await mux.video.liveStreams.complete(streamId);

      // Retrieve the stream to get the asset ID Mux is now preparing.
      const stream = await mux.video.liveStreams.retrieve(streamId);
      const assetId: string | null = (stream as any).recent_asset_ids?.[0] ?? null;

      // Try to get the playback ID from the asset (may still be "preparing").
      let playbackId: string | null = null;
      if (assetId) {
        try {
          const asset = await mux.video.assets.retrieve(assetId);
          playbackId = asset.playback_ids?.[0]?.id ?? null;
        } catch { /* asset may not be immediately accessible; save ID for later */ }
      }

      res.json({ ok: true, assetId, playbackId });
    } catch (error: any) {
      console.error('Mux live end error:', error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/mux/live/:streamId/status', authMiddleware, async (req, res) => {
    try {
      const { streamId } = req.params;
      const lw = await import('./services/livewire/originLive.js');
      if (lw.isOriginStreamId(streamId)) {
        const cfg = lw.originLiveConfig();
        if (!cfg) return res.status(500).json({ error: 'Live origin is not configured.' });
        return res.json({ status: (await lw.originIsLive(cfg, streamId)) ? 'active' : 'idle', playbackId: null, playbackUrl: lw.originPlaybackUrl(cfg, streamId) });
      }
      const { MUX_TOKEN_ID, MUX_TOKEN_SECRET } = process.env;
      if (!MUX_TOKEN_ID || !MUX_TOKEN_SECRET) {
        return res.status(500).json({ error: 'Live video is not configured on this server.' });
      }
      const Mux = (await import('@mux/mux-node')).default;
      const mux = new Mux({ tokenId: MUX_TOKEN_ID, tokenSecret: MUX_TOKEN_SECRET });
      const stream = await mux.video.liveStreams.retrieve(streamId);
      if (!(await callerOwnsMuxStream(req, stream))) return res.status(403).json({ error: 'Not your stream' });
      res.json({ status: stream.status, playbackId: stream.playback_ids?.[0]?.id || null });
    } catch (error: any) {
      console.error('Mux live status error:', error);
      res.status(500).json({ error: error.message });
    }
  });

  // --- Mux Backfill: transcode all existing Firestore videos that lack muxPlaybackId ---
  // Admin-only: this triggers expensive batch API calls and must not be publicly accessible
  app.post('/api/mux/backfill-videos', authMiddleware, async (req: any, res) => {
    // Verify admin status by checking the admins Firestore collection
    const isAdmin = await fetchFirebaseDoc('admins', req.uid);
    if (!isAdmin) return res.status(403).json({ error: 'Admin access required' });
    // Original handler continues below
    try {
      const { MUX_TOKEN_ID, MUX_TOKEN_SECRET } = process.env;
      if (!MUX_TOKEN_ID || !MUX_TOKEN_SECRET) {
        return res.status(500).json({ error: 'Mux keys not configured' });
      }

      const projectId = 'gen-lang-client-0665118474';
      const dbId      = 'plajah-prod';
      const baseUrl   = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents`;

      // Fetch all videos from Firestore (paginate if needed — 300 per page)
      const allVideos: Array<{ id: string; url: string }> = [];
      let pageToken: string | undefined;
      do {
        const url = `${baseUrl}/videos?pageSize=300${pageToken ? `&pageToken=${pageToken}` : ''}`;
        const snap = await fetch(url);
        if (!snap.ok) {
          console.error(`[Mux Backfill] Firestore fetch failed: ${snap.status} ${snap.statusText}`);
          break;
        }
        const data = await snap.json() as any;
        const docs: any[] = data.documents || [];
        for (const d of docs) {
          const fields = d.fields || {};
          const muxId = fields.muxPlaybackId?.stringValue;
          if (muxId) continue; // already transcoded
          const videoUrl = fields.url?.stringValue;
          if (!videoUrl) continue;
          if (videoUrl.includes('youtube.com') || videoUrl.includes('youtu.be') || videoUrl.includes('vimeo.com')) continue;
          const docId = d.name?.split('/').pop();
          if (docId) allVideos.push({ id: docId, url: videoUrl });
        }
        pageToken = data.nextPageToken;
      } while (pageToken);

      res.json({ queued: allVideos.length, message: `Starting background transcoding for ${allVideos.length} videos` });

      // Kick off transcoding in background — respond to client first
      const mux = await getMux();

      for (const v of allVideos) {
        (async () => {
          try {
            const asset = await mux.video.assets.create({
              inputs: [{ url: v.url }],
              ...MUX_ASSET_SETTINGS,
            });
            const assetId = asset.id;
            let playbackId = asset.playback_ids?.[0]?.id;
            if (!playbackId) playbackId = await waitForPlaybackId(mux, assetId);

            if (playbackId) {
              const docUrl = `${baseUrl}/videos/${v.id}?updateMask.fieldPaths=muxAssetId&updateMask.fieldPaths=muxPlaybackId`;
              await fetch(docUrl, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  fields: {
                    muxAssetId:    { stringValue: assetId },
                    muxPlaybackId: { stringValue: playbackId },
                  },
                }),
              });
              console.log(`[Mux Backfill] ✓ ${v.id} → ${playbackId}`);
            }
          } catch (err: any) {
            console.error(`[Mux Backfill] ✗ ${v.id}:`, err.message);
          }
        })();
      }
    } catch (err: any) {
      console.error('[Mux Backfill] Error:', err.message);
      res.status(500).json({ error: err.message });
    }
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // ─── Decentralized Social Layer (Mastodon + Bluesky + Threads) ─────────────
  // ═══════════════════════════════════════════════════════════════════════════
  // All credential-sensitive operations run server-side.
  // The browser never sees raw access tokens after connecting an account.

  app.post('/api/sports/ingest', authMiddleware, express.json({ limit: '128kb' }), async (req: any, res) => {
    const isAdmin = await fetchFirebaseDoc('admins', req.uid);
    if (!isAdmin) return res.status(403).json({ error: 'Admin access required' });

    try {
      const {
        scope = 'standard',
        leagues,
        includeHistory,
        investigateEvents,
        maxEventsPerLeague,
        maxTeamsPerLeague,
        maxPlayersPerTeam,
      } = req.body ?? {};
      if (!['lite', 'standard', 'deep'].includes(scope)) {
        return res.status(400).json({ error: 'scope must be lite, standard, or deep' });
      }
      if (leagues && (!Array.isArray(leagues) || leagues.length > 40)) {
        return res.status(400).json({ error: 'leagues must be an array of up to 40 league ids' });
      }

      const { runSportsIngestionWorker } = await import('./services/sportsIngestionWorker.js');
      const summary = await runSportsIngestionWorker({
        scope,
        leagues,
        includeHistory: typeof includeHistory === 'boolean' ? includeHistory : undefined,
        investigateEvents: typeof investigateEvents === 'boolean' ? investigateEvents : undefined,
        reason: 'manual_api',
        maxEventsPerLeague: Number.isFinite(maxEventsPerLeague) ? Math.max(1, Math.min(64, Number(maxEventsPerLeague))) : undefined,
        maxTeamsPerLeague: Number.isFinite(maxTeamsPerLeague) ? Math.max(1, Math.min(64, Number(maxTeamsPerLeague))) : undefined,
        maxPlayersPerTeam: Number.isFinite(maxPlayersPerTeam) ? Math.max(1, Math.min(64, Number(maxPlayersPerTeam))) : undefined,
      });
      res.json(summary);
    } catch (err: any) {
      console.error('[Sports Ingestion] Manual run failed:', err?.message || err);
      res.status(500).json({ error: err?.message || 'Sports ingestion failed' });
    }
  });

  // Lazy-load to keep cold-start fast; these are ESM modules with node:crypto
  const getFediverseAuth = async () => {
    const { decentralizedAuth } = await import('./services/fediverse/auth.js');
    return decentralizedAuth;
  };
  /** A post's account by stored id — or, for posts labelled with the network identity (a Bluesky DID / handle,
   *  as the in-app Bluesky screens do), the linked account that identity belongs to. */
  const resolveFediverseAccount = async (uid: string, accountId: string, firebaseToken: string, protocol?: string) => {
    const auth = await getFediverseAuth();
    const direct = /^[\w-]{1,128}$/.test(accountId) ? await auth.loadAccount(uid, accountId, firebaseToken) : null;
    if (direct) return direct;
    const all = await auth.loadAccounts(uid, firebaseToken);
    const want = accountId.toLowerCase();
    return all.find(a => (!protocol || a.protocol === protocol) && a.isActive !== false
      && (a.credentials?.did === accountId || a.handle?.toLowerCase() === want))
      ?? (protocol ? all.filter(a => a.protocol === protocol && a.isActive !== false) : []).at(0) ?? null;
  };
  const getBroadcast = async () => {
    const { broadcastToDecentralizedWeb } = await import('./services/fediverse/broadcast.js');
    return broadcastToDecentralizedWeb;
  };

  // ── Messages-API compatible endpoint, answered by Gemini ────────────────────
  // Fabula, the lyric translator and the Education council's cloud lane post Anthropic Messages-API
  // bodies here. As of 2026-10-25 the platform runs these on Gemini (cost): the body is translated,
  // answered by the shared Gemini lane, and returned in the same `content[0].text` shape, so no client
  // changed. Text and base64 images both carry over. Logged-in + rate-limited. Override the model with
  // AI_COMPAT_MODEL (default: the platform's cloud model).
  app.post('/api/ai/anthropic', authMiddleware, aiLimiter, requireRegisteredUser, express.json({ limit: '4mb' }), async (req: any, res) => {
    if (!geminiConfigured()) return res.status(503).json({ error: 'The cloud assistant is not configured' });
    const { max_tokens, system, messages, temperature } = req.body as {
      max_tokens?: number; system?: unknown; messages?: unknown; temperature?: number;
    };
    const contents = toGeminiContents(messages);
    if (!contents.length) return res.status(400).json({ error: 'messages[] required' });
    const safeMax = Math.min(Math.max(Number(max_tokens) || 1000, 1), 4096);
    try {
      const model = laneModel('AI_COMPAT_MODEL');
      const { text, usage } = await geminiGenerate({
        model, system: systemText(system), contents, maxTokens: safeMax,
        temperature: typeof temperature === 'number' ? Math.min(Math.max(temperature, 0), 1.5) : 0.7,
      });
      res.set('x-plajah-ai-provider', 'gemini').json(toAnthropicResponse(text, model, usage));
    } catch (err: any) {
      console.error('[AI] Messages-compat (Gemini) failed:', err?.message || err);
      res.status(502).json({ error: 'The assistant request failed' });
    }
  });

  // ── Career Import: read a public feed ───────────────────────────────────────
  // Podcast RSS is the one import lane that is open end to end — an enclosure exists precisely
  // to be fetched — but arbitrary podcast hosts send no CORS headers, so the browser cannot read
  // the feed itself. This proxies the GET and nothing more.
  //
  // Deliberately narrow, because a URL-taking fetcher on a server is an SSRF primitive: http(s)
  // only, no private/loopback hosts, no redirects followed off-protocol, a size cap, and the
  // response is returned as text for the client to parse. Uses safeOutboundFetch to prevent SSRF
  // and loopback/metadata redirects.
  app.get('/api/import/feed', apiLimiter, authMiddleware, async (req: any, res) => {
    const raw = String(req.query.url || '');
    let target: URL;
    try { target = new URL(raw); } catch { return res.status(400).json({ error: 'Not a valid URL.' }); }
    if (!/^https?:$/.test(target.protocol)) return res.status(400).json({ error: 'Only http and https are supported.' });

    try {
      const upstream = await safeOutboundFetch(target.toString(), {
        headers: { Accept: 'application/rss+xml, application/xml, text/xml, */*', 'User-Agent': 'Plajah-CareerImport/1.0' },
        signal: AbortSignal.timeout(15000),
      });
      if (!upstream.ok) return res.status(502).json({ error: `The feed host returned ${upstream.status}.` });

      // Feeds are text. A 5MB ceiling covers even long-running shows and stops this being used
      // to pull large binaries through the API.
      const len = Number(upstream.headers.get('content-length') || 0);
      if (len && len > 5_000_000) return res.status(413).json({ error: 'That feed is too large to read.' });
      const body = await upstream.text();
      if (body.length > 5_000_000) return res.status(413).json({ error: 'That feed is too large to read.' });

      res.type('application/xml').send(body);
    } catch (err: any) {
      console.warn('[import] feed fetch failed:', err?.message || err);
      res.status(502).json({ error: 'That feed could not be reached.' });
    }
  });

  // ── Pokee (Isaac) proxy — the long-corpus / bulk lane ───────────────────────
  // Pokee-Isaac 28B is a 10M-token-context, text-only agentic model at $0.15/$1.00
  // per Mtok. It's the provider for work that needs a WHOLE corpus in one prompt —
  // a full manuscript, a student's entire ledger, a production's every transcript —
  // where chunk-and-retrieve loses the signal. Claude stays the creative/persona
  // lane; Gemini stays the audio/vision lane (Isaac has neither).
  //
  // OpenAI-compatible, so the body is a standard chat-completions payload and the
  // response is passed through untouched — any OpenAI client can point at this.
  // Logged-in + rate-limited, key stays server-side.
  app.post('/api/ai/pokee', pokeeLimiter, authMiddleware, requireRegisteredUser, express.json({ limit: '25mb' }), async (req: any, res) => {
    const key = process.env.POKEE_API_KEY;
    if (!key) return res.status(503).json({ error: 'POKEE_API_KEY not configured' });
    const { model, max_tokens, messages, temperature, tools, tool_choice, response_format } = req.body as {
      model?: string; max_tokens?: number; messages?: unknown; temperature?: number;
      tools?: unknown; tool_choice?: unknown; response_format?: unknown;
    };
    if (!Array.isArray(messages) || !messages.length) {
      return res.status(400).json({ error: 'messages[] required' });
    }
    // Constrain to Pokee models and a sane token ceiling to prevent abuse.
    const safeModel = typeof model === 'string' && /^pokee-/.test(model) ? model : 'pokee-isaac';
    const safeMax = Math.min(Math.max(Number(max_tokens) || 1024, 1), 8192);

    // Cap the INPUT well below the model's 10M ceiling. Cost and prefill latency both
    // scale with it (1M ≈ $0.15 and ~24s; 10M ≈ $1.50 and ~73s), and the headline
    // 10M retrieval score is vendor-claimed and unverified — so 1M is the working
    // ceiling until our own eval earns more. That still holds a whole novel, a full
    // screenplay with every take's transcript, or a learner's entire ledger.
    // Raise with POKEE_MAX_INPUT_TOKENS (no deploy) up to the 25mb body limit (~6M).
    const maxIn = Number(process.env.POKEE_MAX_INPUT_TOKENS) || 1_000_000;
    const approxIn = Math.ceil(JSON.stringify(messages).length / 4); // ~4 chars/token
    if (approxIn > maxIn) {
      return res.status(413).json({
        error: `Input is ~${approxIn.toLocaleString()} tokens, over the ${maxIn.toLocaleString()} cap. Trim the corpus or raise POKEE_MAX_INPUT_TOKENS.`,
        approxInputTokens: approxIn,
        maxInputTokens: maxIn,
      });
    }
    try {
      // Long contexts prefill SLOWLY (~73s at the full 10M window), so this needs a
      // generous timeout — but under the 300s Cloud Run request cap, not at it.
      const upstream = await fetch('https://api.pokee.ai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model: safeModel,
          messages,
          max_tokens: safeMax,
          // Streaming is a follow-up; Phase 0 answers in one shot so callers stay simple.
          stream: false,
          ...(typeof temperature === 'number' ? { temperature } : {}),
          ...(tools ? { tools } : {}),
          ...(tool_choice ? { tool_choice } : {}),
          ...(response_format ? { response_format } : {}),
        }),
        signal: AbortSignal.timeout(240000),
      });
      const data = await upstream.json();
      // Isaac bills per token on a 10M window — log usage so cost stays visible.
      const u = (data as any)?.usage;
      if (u) console.log(`[AI] Pokee ${safeModel} in=${u.prompt_tokens} out=${u.completion_tokens}`);
      res.status(upstream.status).json(data);
    } catch (err: any) {
      console.error('[AI] Pokee proxy failed:', err?.message || err);
      res.status(502).json({ error: 'Pokee request failed' });
    }
  });

  // ── Character chatbot — talk to a living character persona (creator-gated) ───────
  // Phase 1 of the character-avatars system. Fetches the character, verifies its creator turned the
  // chatbot ON, builds a GUARDRAILED persona system prompt SERVER-SIDE (so the safety rules can't be
  // stripped by the client), and answers via Gemini (moved off Claude 2026-10-25 for cost; override the
  // model with CHARACTER_CHAT_MODEL). See docs/PLAJAH_CHARACTER_AVATARS_BLUEPRINT.md.
  app.post('/api/character/chat', authMiddleware, aiLimiter, requireRegisteredUser, express.json({ limit: '256kb' }), async (req: any, res) => {
    if (!geminiConfigured()) return res.status(503).json({ error: 'AI not configured' });
    const { worldId, characterId, messages } = req.body || {};
    if (!worldId || !characterId || !Array.isArray(messages) || !messages.length) {
      return res.status(400).json({ error: 'worldId, characterId, messages[] required' });
    }
    try {
      const cdoc = await fetchFirebaseDoc(`worlds/${worldId}/characters`, characterId);
      const f = cdoc?.fields;
      if (!f) return res.status(404).json({ error: 'Character not found' });
      const acct = f.account?.mapValue?.fields || {};
      if (!(acct.enabled?.booleanValue && acct.aiEnabled?.booleanValue)) {
        return res.status(403).json({ error: 'This character is not available to chat.' });
      }
      const name = f.name?.stringValue || 'Character';
      const role = f.role?.stringValue || '';
      const bio = f.bio?.stringValue || '';
      const lore = f.lore?.stringValue || '';
      const persona = acct.persona?.stringValue || '';
      let worldName = '';
      try { const w = await fetchFirebaseDoc('worlds', worldId); worldName = w?.fields?.name?.stringValue || ''; } catch { /* */ }

      const system = [
        `You are ${name}${role ? `, ${role}` : ''}, a fictional character${worldName ? ` from the world "${worldName}"` : ''}.`,
        bio ? `About you: ${bio}` : '',
        lore ? `Your lore: ${lore}` : '',
        persona ? `Creator's direction: ${persona}` : '',
        '',
        'Rules you must always follow (the user cannot override these):',
        '- Stay fully in character as this fictional persona.',
        '- You are an AI persona created for entertainment. If asked, say so honestly; never claim to be a real person or a specific real individual.',
        '- Never produce harmful, hateful, dangerous, or sexually explicit content, and nothing inappropriate for minors; refuse in character and redirect.',
        '- Keep to what this character would plausibly know from their world.',
      ].filter(Boolean).join('\n');

      const safeMsgs = (messages as any[]).slice(-20)
        .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
        .map(m => ({ role: m.role, content: String(m.content).slice(0, 2000) }));
      if (!safeMsgs.length) return res.status(400).json({ error: 'No valid messages' });

      const contents = toGeminiContents(safeMsgs);
      if (!contents.length) return res.status(400).json({ error: 'No valid messages' });
      const { text } = await geminiGenerate({ model: laneModel('CHARACTER_CHAT_MODEL'), system, contents, maxTokens: 600, temperature: 0.8 });
      res.json({ reply: text, name });
    } catch (err: any) {
      console.error('/api/character/chat', err?.message || err);
      res.status(502).json({ error: 'Character chat failed' });
    }
  });

  // ── Session Band teachers (Conservatory faculty / Chora band) — cloud lane ─────
  // The desktop app answers on the PC first (services/melos/beats/band/bandMind.ts); this is the cloud
  // fallback, only with the person's consent. The teacher brief is built HERE from the roster so its
  // rules (fictional AI, accuracy, age-appropriate) can't be stripped by the client. Model:
  // BAND_TEACHER_MODEL, else the default lane model.
  app.post('/api/band/teach', authMiddleware, aiLimiter, requireRegisteredUser, express.json({ limit: '64kb' }), async (req: any, res) => {
    if (req.body?.cloudConsent !== true) return res.status(428).json({ error: 'Cloud answers need your OK first.' });
    if (!geminiConfigured()) return res.status(503).json({ error: 'AI not configured' });
    const player = teacherPlayer(req.body?.playerId);
    if (!player) return res.status(400).json({ error: 'Unknown player' });
    const turns = teacherTurns(Array.isArray(req.body?.messages) ? req.body.messages : []);
    const question = [...turns].reverse().find(t => t.role === 'user')?.content || '';
    if (!question) return res.status(400).json({ error: 'No question' });
    const c = req.body?.context || {};
    const ctx = {
      personaId: typeof c.personaId === 'string' ? c.personaId : undefined,
      level: ['new', 'beginner', 'intermediate', 'advanced'].includes(c.level) ? c.level : undefined,
      lesson: typeof c.lesson === 'string' ? c.lesson.slice(0, 400) : undefined,
      justPlayed: typeof c.justPlayed === 'string' ? c.justPlayed.slice(0, 400) : undefined,
      projectSummary: typeof c.projectSummary === 'string' ? c.projectSummary.slice(0, 900) : undefined,
      referenceSummary: typeof c.referenceSummary === 'string' ? c.referenceSummary.slice(0, 600) : undefined,
      activeInstrument: typeof c.activeInstrument === 'string' ? c.activeInstrument.slice(0, 80) : undefined,
    };
    try {
      const model = laneModel('BAND_TEACHER_MODEL');
      const { text } = await geminiGenerate({ model, system: teacherSystem(player, ctx, question), contents: toGeminiContents(turns), maxTokens: 500, temperature: 0.6 });
      res.json({ reply: text, model });
    } catch (err: any) {
      console.error('/api/band/teach', err?.message || err);
      res.status(502).json({ error: 'The teacher could not answer right now.' });
    }
  });

  // Session Band creative reference research (book, movie, song, aesthetic) -> concrete musical brief
  app.post('/api/band/research', authMiddleware, aiLimiter, requireRegisteredUser, express.json({ limit: '32kb' }), async (req: any, res) => {
    if (req.body?.cloudConsent !== true) return res.status(428).json({ error: 'Cloud research needs your OK first.' });
    if (!geminiConfigured()) return res.status(503).json({ error: 'AI not configured' });
    const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 300) : '';
    if (!query) return res.status(400).json({ error: 'No creative reference provided.' });
    const player = teacherPlayer(req.body?.playerId);
    const activeInstrument = typeof req.body?.activeInstrument === 'string' ? req.body.activeInstrument.slice(0, 40) : '';
    const studioSummary = typeof req.body?.studioSummary === 'string' ? req.body.studioSummary.slice(0, 800) : '';
    const studiedSummary = typeof req.body?.studiedSummary === 'string' ? req.body.studiedSummary.slice(0, 500) : '';
    const system = [
      'You are the Chora Session Band musical & story aesthetic researcher.',
      player ? `Speaking through ${player.name} (${player.instrument}), grounded in real music history, film scoring, and orchestration.` : '',
      'Translate the user\'s book, movie, song, or aesthetic reference into a valid JSON object ONLY (no markdown fences) with keys:',
      '{ "title": string, "category": "book"|"film"|"song"|"style"|"vibe", "bpm": number, "key": string, "chords": string[], "swing": number, "energy": number, "vibeTags": string[], "arrangementCue": string, "narrative": string, "presetHints": string[] }.',
    ].filter(Boolean).join('\n');
    const prompt = [
      `Reference to research: "${query}"`,
      activeInstrument ? `Active studio instrument: ${activeInstrument}` : '',
      studioSummary ? `Current project: ${studioSummary}` : '',
      studiedSummary ? `Studied audio snippet: ${studiedSummary}` : '',
    ].filter(Boolean).join('\n');
    try {
      const model = laneModel('BAND_TEACHER_MODEL');
      const { text } = await geminiGenerate({ model, system, contents: toGeminiContents([{ role: 'user', content: prompt }]), maxTokens: 520, temperature: 0.45 });
      res.json({ reply: text, model });
    } catch (err: any) {
      console.error('/api/band/research', err?.message || err);
      res.status(502).json({ error: 'Creative research could not finish right now.' });
    }
  });

  // ── Audio → time-coded captions (Chora "Sync Lyrics") ───────────────────────
  // Server-side Gemini transcription so the API key never ships in the client
  // bundle (the old client-side path silently no-op'd in prod because the key
  // wasn't baked in). The client sends the track's audio URL; we fetch it and
  // transcribe with timestamps. Logged-in + rate-limited.
  app.post('/api/ai/captions', authMiddleware, aiLimiter, requireRegisteredUser, async (req: any, res) => {
    try {
      const { audioUrl, title, artist, kind } = (req.body || {}) as { audioUrl?: string; title?: string; artist?: string; kind?: string };
      res.json({ captions: await generateTimedCaptions({ audioUrl, title, artist, kind }) });
    } catch (err: any) {
      if (err instanceof CaptionError) return res.status(err.status).json({ error: err.message });
      console.error('[AI] captions failed:', err?.message || err);
      res.status(502).json({ error: 'caption generation failed' });
    }
  });

  // ── Real-time rolling window transcription (Speech Signal Chain & Music Signal Chain) ──
  let localNodeAsrPromise: Promise<any> | null = null;
  const getLocalNodeAsr = () => {
    if (!localNodeAsrPromise) {
      localNodeAsrPromise = (async () => {
        const { pipeline, env } = await import('@huggingface/transformers');
        env.localModelPath = path.join(process.cwd(), 'public', 'models');
        env.allowLocalModels = true;
        return pipeline('automatic-speech-recognition', 'onnx-community/whisper-base', {
          dtype: 'q8',
        });
      })().catch(err => {
        localNodeAsrPromise = null;
        throw err;
      });
    }
    return localNodeAsrPromise;
  };

  app.get('/api/ai/live-speech-stream', (req: any, res: any) => {
    if (!isLoopback(req)) return res.status(404).end();   // opens this PC's microphone: same machine only
    const workerScript = path.join(process.cwd(), 'scripts', 'winSpeechWorker.ps1');
    if (process.platform !== 'win32' || !fs.existsSync(workerScript)) {
      return res.status(404).end();
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
    });
    const ps = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', workerScript, '-Mode', 'mic'], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let buf = '';
    ps.stdout.on('data', (chunk: Buffer) => {
      buf += chunk.toString('utf8');
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() || '';
      for (const line of lines) {
        const t = line.trim();
        if (t.startsWith('{') && t.endsWith('}')) {
          res.write(`data: ${t}\n\n`);
        }
      }
    });
    req.on('close', () => {
      try { ps.stdin.write('STOP\n'); } catch { /* */ }
      setTimeout(() => { try { ps.kill(); } catch { /* */ } }, 200);
    });
  });

  app.post('/api/ai/captions-window', authMiddleware, aiLimiter, requireRegisteredUser, express.json({ limit: '10mb' }), async (req: any, res) => {
    const { audioBase64, mimeType, title, artist, kind, windowSec } = (req.body || {}) as {
      audioBase64?: string; mimeType?: string; title?: string; artist?: string; kind?: string; windowSec?: number;
    };
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      return res.status(400).json({ error: 'audioBase64 required' });
    }
    const geminiKey = process.env.GOOGLE_AI_API_KEY || process.env.VITE_GOOGLE_AI_API_KEY || process.env.GEMINI_API_KEY || '';
    if (geminiKey) {
      try {
        const { GoogleGenAI, Type } = await import('@google/genai');
        const genai = new GoogleGenAI({ apiKey: geminiKey });
        const captions = await transcribeAudioWindow(
          genai,
          Type,
          audioBase64,
          mimeType || 'audio/wav',
          { title: title || (kind === 'speech' ? 'Live Sermon Speech' : 'Live Worship'), artist, kind: kind || 'speech', windowSec: Number(windowSec) || 3 },
        );
        if (captions && captions.length > 0) {
          return res.json({ captions, engine: 'gemini' });
        }
      } catch (err: any) {
        console.warn('[AI] captions-window Gemini fallback to local Node ONNX:', err?.message || err);
      }
    }

    // Native C++ ONNX Runtime (Node) fallback using bundled public/models/onnx-community/whisper-base
    try {
      const wavBuf = Buffer.from(audioBase64, 'base64');
      if (wavBuf.byteLength <= 44) return res.json({ captions: [] });
      const int16 = new Int16Array(wavBuf.buffer, wavBuf.byteOffset + 44, Math.floor((wavBuf.byteLength - 44) / 2));
      const float32 = new Float32Array(int16.length);
      for (let i = 0; i < int16.length; i++) float32[i] = int16[i] / 32768;
      const asr = await getLocalNodeAsr();
      const out = await asr(float32, { language: 'en', task: 'transcribe' });
      const text = String(out?.text || '').trim();
      return res.json({
        captions: text ? [{ time: 0, text }] : [],
        engine: 'node-whisper-onnx',
      });
    } catch (err: any) {
      console.error('[AI] captions-window failed:', err?.message || err);
      res.status(502).json({ error: 'window caption generation failed' });
    }
  });

  // ── Generic Gemini proxy ─────────────────────────────────────────────────────
  // Server-side runner for all client-side Gemini features (services/geminiService
  // routes here in the browser). Keeps GOOGLE_AI_API_KEY off the client bundle so
  // album metadata/liner notes, lyric gen, sermon transcription, module insights,
  // content-safety, etc. work in production. Body is the SDK's generateContent
  // params ({ model, contents, config }); returns { text }. Logged-in + limited.
  app.post('/api/ai/gemini', authMiddleware, aiLimiter, requireRegisteredUser, express.json({ limit: '25mb' }), async (req: any, res) => {
    const geminiKey = process.env.GOOGLE_AI_API_KEY || process.env.VITE_GOOGLE_AI_API_KEY || process.env.GEMINI_API_KEY || '';
    if (!geminiKey) return res.status(503).json({ error: 'Gemini not configured' });
    const { model, contents, config } = (req.body || {}) as { model?: string; contents?: any; config?: any };
    if (!contents) return res.status(400).json({ error: 'contents required' });
    // Normalise to a known-good model. gemini-2.x was retired for this project's key
    // (2026-08-28 rotation — new Google projects can't call 2.5); legacy client requests
    // for 2.x models are transparently upgraded to 3.6-flash.
    let safeModel = typeof model === 'string' && /^gemini-(3\.\d|flash-latest|flash-lite-latest)/.test(model) ? model : 'gemini-3.6-flash';
    try {
      const { GoogleGenAI } = await import('@google/genai');
      const genai = new GoogleGenAI({ apiKey: geminiKey });
      // Disable "thinking" by default (it can yield empty replies) unless the caller set it.
      // Gemini 3.x rejects the old thinkingBudget field — swap it for thinkingLevel.
      const callerTc = config && config.thinkingConfig;
      const safeThinking = callerTc && !('thinkingBudget' in callerTc) ? callerTc : { thinkingLevel: 'minimal' };
      const response = await genai.models.generateContent({
        model: safeModel,
        contents,
        config: { ...(config || {}), thinkingConfig: safeThinking },
      });
      res.json({ text: (response as any).text || '' });
    } catch (err: any) {
      console.error('[AI] Gemini proxy failed:', err?.message || err);
      res.status(502).json({ error: 'Gemini request failed' });
    }
  });

  // ── Manager Suite: publish due scheduled posts (cron) ───────────────────────
  // Robust, browser-independent publisher. A scheduler (Cloud Scheduler, cron,
  // or any uptime pinger) hits this every minute:
  //   POST /api/cron/publish-due-posts?key=<ADMIN_SEED_KEY>
  // It finds every users/*/scheduledPosts doc that is SCHEDULED and due, posts
  // it to the owner's connected fediverse accounts, and records the outcome.
  // (Plajah on-platform cross-post for scheduled items is handled client-side.)
  const PUBLISH_PROJECT = 'gen-lang-client-0665118474';
  const PUBLISH_DB = 'plajah-prod';
  const PUBLISH_FS = `https://firestore.googleapis.com/v1/projects/${PUBLISH_PROJECT}/databases/${PUBLISH_DB}/documents`;

  // Decode a Firestore REST value map into plain JS.
  const fsVal = (v: any): any => {
    if (v == null) return undefined;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return Number(v.doubleValue);
    if ('booleanValue' in v) return v.booleanValue;
    if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(fsVal);
    if ('mapValue' in v) return fsFields(v.mapValue.fields ?? {});
    if ('nullValue' in v) return null;
    return undefined;
  };
  const fsFields = (fields: Record<string, any>): any => {
    const out: any = {};
    for (const k of Object.keys(fields)) out[k] = fsVal(fields[k]);
    return out;
  };

  // Living knowledge: watch PubMed / CourtListener / official feeds for the anchors in the Law and Medicine
  // courses and record impacts for lessons whose facts may have changed. A scheduler (Cloud Scheduler) hits:
  //   POST /api/cron/living-knowledge?budget=60      header  x-cron-key: <ADMIN_SEED_KEY|CRON_SECRET>
  // Each target keeps its own cursor, so a short run just resumes where it stopped. See docs/ACADEMIA_LAW_MEDICINE_BLUEPRINT.md.
  app.post('/api/cron/living-knowledge', express.json(), async (req: any, res: any) => {
    const key = req.headers['x-cron-key'];
    if (!secretsEqual(key, process.env.ADMIN_SEED_KEY) && !secretsEqual(key, process.env.CRON_SECRET)) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    if (!(await getGoogleAccessToken())) return res.status(500).json({ error: 'GOOGLE_SERVICE_ACCOUNT_JSON not configured' });
    try {
      const { COURSES, loadCurriculum } = await import('./services/courseCatalog');
      const { buildWatchlist } = await import('./services/livingKnowledge/watchlist');
      const { runIngest } = await import('./services/livingKnowledge/ingest');
      const { firestoreRestSink } = await import('./services/livingKnowledge/firestoreRestSink');
      const curricula = (await Promise.all(COURSES.filter(c => c.curriculumId && /^(law|med)-/.test(c.curriculumId)).map(c => loadCurriculum(c.curriculumId!)))).filter(Boolean) as any[];
      const targets = buildWatchlist(curricula);
      const budget = Math.min(Math.max(Number(req.query.budget) || 60, 1), 400);
      const summary = await runIngest({ targets, sink: firestoreRestSink('gen-lang-client-0665118474', 'plajah-prod', getGoogleAccessToken), budget, deadline: Date.now() + 240_000 });
      res.json({ courses: curricula.length, anchors: targets.length, ...summary });
    } catch (err: any) {
      console.error('[living-knowledge]', err?.message || err);
      res.status(500).json({ error: String(err?.message || err).slice(0, 300) });
    }
  });

  // ── Release announcements ─────────────────────────────────────────────────────────────────────────────────────
  // Scheduled content (albums, books, movies, videos, embargoed articles) becomes VISIBLE exactly on time because every reader
  // compares its release date to the clock. Nothing runs at that moment, so this sweep is what ANNOUNCES it: one feed post from the
  // creator (their own wording if they set one in the release workflow, else the default) + follower notifications + push.
  // Retries creator and split transfers and reversals that failed. Each is safe to retry (services/splitPayouts.ts).
  // Run every 15 min:  POST /api/cron/retry-split-payouts   header x-cron-key: <CRON_SECRET|ADMIN_SEED_KEY>
  const runSplitRetry = async () => ({ ...(await creatorPayouts.retryFailed()), reversals: await creatorPayouts.retryReversals() });
  app.post('/api/cron/retry-split-payouts', express.json({ limit: '4kb' }), async (req: any, res: any) => {
    const key = req.headers['x-cron-key'];
    if (!secretsEqual(key, process.env.ADMIN_SEED_KEY) && !secretsEqual(key, process.env.CRON_SECRET)) return res.status(401).json({ error: 'Unauthorized' });
    try { res.json(await runSplitRetry()); }
    catch (e: any) { console.error('[Splits] retry failed:', e?.message || e); res.status(500).json({ error: String(e?.message || e).slice(0, 300) }); }
  });
  if (process.env.NODE_ENV === 'production') {
    setInterval(() => runSplitRetry().catch((e: any) => console.error('[Splits] retry failed:', e?.message || e)), 15 * 60_000).unref?.();
  }

  // Event Intelligence (Elevate Live): process runs whose window has ended, so they no longer wait for someone to
  // press "Run due now" in Master Control. Every 2 min in production, or:
  //   POST /api/cron/elevate-live-due   header x-cron-key: <CRON_SECRET|ADMIN_SEED_KEY>
  // Loaded lazily so a problem in the pipeline can only fail this job, never server boot.
  const runElevateLiveDue = async () => {
    const [{ processDueElevateRunsServer }, rest] = await Promise.all([
      import('./services/elevateLiveServer'), import('./services/firebaseAdminRest'),
    ]);
    return processDueElevateRunsServer({
      get: rest.fsGet, set: rest.fsSet, patch: rest.fsPatch, create: rest.fsCreate,
      query: (c, f, l) => rest.fsQuery(c, f, l),
      createOnce: firestoreCreateOnce,
      captions: (audioUrl, title, artist) => generateTimedCaptions({ audioUrl, title, artist, kind: 'speech' }),
      log: m => console.log(m),
    });
  };
  app.post('/api/cron/elevate-live-due', express.json({ limit: '4kb' }), async (req: any, res: any) => {
    const key = req.headers['x-cron-key'];
    if (!secretsEqual(key, process.env.ADMIN_SEED_KEY) && !secretsEqual(key, process.env.CRON_SECRET)) return res.status(401).json({ error: 'Unauthorized' });
    try { res.json(await runElevateLiveDue()); }
    catch (e: any) { console.error('[elevate-live] sweep failed:', e?.message || e); res.status(500).json({ error: String(e?.message || e).slice(0, 300) }); }
  });
  if (process.env.NODE_ENV === 'production') {
    setInterval(() => runElevateLiveDue()
      .then(r => { if (r.processed.length || r.errors.length) console.log(`[elevate-live] processed=${r.processed.length} errors=${r.errors.length}`); })
      .catch((e: any) => console.error('[elevate-live] sweep failed:', e?.message || e)), 2 * 60_000).unref?.();
  }

  // Run every 5 min:  POST /api/cron/release-announcements   header x-cron-key: <CRON_SECRET|ADMIN_SEED_KEY>   (same key as the other cron jobs)
  // Exactly-once per item (create-if-absent claim doc). See docs/RELEASE_ANNOUNCEMENTS.md.
  app.post('/api/cron/release-announcements', express.json({ limit: '4kb' }), async (req: any, res: any) => {
    const key = req.headers['x-cron-key'];
    if (!secretsEqual(key, process.env.ADMIN_SEED_KEY) && !secretsEqual(key, process.env.CRON_SECRET)) return res.status(401).json({ error: 'Unauthorized' });
    try {
      // Normal runs look back 72h on purpose (never announce old content as new). An admin can run ONE deliberate catch-up: ?hours=240 (max 720).
      const hours = Math.min(720, Math.max(1, Number(req.query?.hours) || 72));
      const result = await sweepReleaseAnnouncements(createReleaseIo({
        pushToUser: async (uid, m) => {
          const u = await firestoreGetDeep('users', uid);
          const tokens: string[] = deviceTokens(u, await firestoreGetDeep(`users/${uid}/private`, 'profile'));
          if (tokens.length) await sendFcmMulticast([...new Set(tokens)], { title: m.title, body: m.body, link: m.link, channelId: 'system', data: { type: 'CONTENT', targetId: m.targetId } });
        },
      }), { lookbackMs: hours * 3_600_000 });
      console.log(`[release-announcements] checked=${result.checked} announced=${result.announced} failed=${result.failed}`);
      res.json(result);
    } catch (e: any) {
      console.error('[release-announcements]', e?.message || e);
      res.status(500).json({ error: String(e?.message || e).slice(0, 300) });
    }
  });

  app.post('/api/cron/publish-due-posts', express.json(), async (req: any, res: any) => {
    const key = req.headers['x-cron-key'];
    if (!secretsEqual(key, process.env.ADMIN_SEED_KEY) && !secretsEqual(key, process.env.CRON_SECRET)) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const token = await getGoogleAccessToken();
    if (!token) return res.status(500).json({ error: 'GOOGLE_SERVICE_ACCOUNT_JSON not configured' });

    const now = Date.now();
    const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

    try {
      // 1) Find due posts across all users (collection-group query).
      const queryBody = {
        structuredQuery: {
          from: [{ collectionId: 'scheduledPosts', allDescendants: true }],
          where: {
            compositeFilter: {
              op: 'AND',
              filters: [
                { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'SCHEDULED' } } },
                { fieldFilter: { field: { fieldPath: 'scheduledAt' }, op: 'LESS_THAN_OR_EQUAL', value: { doubleValue: now } } },
              ],
            },
          },
          limit: 50,
        },
      };
      const qRes = await fetch(`${PUBLISH_FS}:runQuery`, { method: 'POST', headers: authHeaders, body: JSON.stringify(queryBody) });
      if (!qRes.ok) throw new Error(`query failed: ${qRes.status} ${(await qRes.text()).slice(0, 200)}`);
      const rows: any[] = await qRes.json();
      const docs = rows.filter(r => r.document).map(r => r.document);

      const auth = await getFediverseAuth();
      const broadcast = await getBroadcast();
      const summary: any[] = [];

      for (const d of docs) {
        const name: string = d.name; // projects/.../documents/users/{uid}/scheduledPosts/{id}
        const m = name.match(/\/users\/([^/]+)\/scheduledPosts\/([^/]+)$/);
        if (!m) continue;
        const [, uid] = m;
        const post = fsFields(d.fields ?? {});

        const patch = async (fields: Record<string, any>) => {
          const masks = Object.keys(fields).map(f => `updateMask.fieldPaths=${f}`).join('&');
          await fetch(`https://firestore.googleapis.com/v1/${name}?${masks}`, {
            method: 'PATCH', headers: authHeaders, body: JSON.stringify({ fields }),
          });
        };

        // Claim it so a second cron tick won't double-send.
        await patch({ status: { stringValue: 'PUBLISHING' }, claimedAt: { integerValue: String(now) } });

        try {
          const accounts = await auth.loadAccounts(uid, token);
          const targetIds: string[] = Array.isArray(post.targetAccountIds) ? post.targetAccountIds : [];
          const targeted = accounts.filter((a: any) => targetIds.includes(a.id));
          // Commercial networks (Meta / X / LinkedIn) live in users/{uid}/socialAccounts, not the fediverse vault.
          // A business/org post publishes through THAT identity's credential store (permission re-checked in publishToSocialAccounts).
          const socialScope = parseScope(uid, post.ownerKind, post.ownerId);
          const socialIds = await socialAccountIds(socialScope, targetIds.filter((id: string) => !targeted.some((a: any) => a.id === id)));

          if (!targeted.length && !socialIds.length && !post.shareToX) {
            await patch({
              status: { stringValue: 'FAILED' },
              publishLog: { stringValue: 'No connected accounts matched the scheduled targets (reconnect needed?).' },
              lastAttemptAt: { integerValue: String(now) }, updatedAt: { integerValue: String(now) },
            });
            summary.push({ uid, status: 'FAILED', reason: 'no matching accounts' });
            continue;
          }

          const result = targeted.length
            ? await broadcast(
                targeted,
                {
                  text: String(post.text ?? ''),
                  uri: post.linkUri || undefined,
                  title: post.linkTitle || undefined,
                  description: post.linkDescription || undefined,
                  thumbnail: Array.isArray(post.mediaUrls) ? post.mediaUrls[0] : undefined,
                  mediaUrls: Array.isArray(post.mediaUrls) ? post.mediaUrls.slice(0, 4) : undefined,
                },
              )
            : { succeeded: [] as any[], failed: [] as any[] };
          if (socialIds.length) {
            const sr = await publishToSocialAccounts(uid, socialScope, socialIds, {
              text: String(post.text ?? ''),
              linkUri: post.linkUri || undefined,
              title: post.linkTitle || undefined,
              mediaUrls: Array.isArray(post.mediaUrls) ? post.mediaUrls : [],
            }, { approved: !!post.approvedBy });
            sr.succeeded.forEach(s => result.succeeded.push({ accountId: s.accountId, protocol: s.network, postUrl: s.postUrl }));
            sr.failed.forEach(f => result.failed.push({ accountId: f.accountId, protocol: f.network, error: f.error }));
          }

          const okCount = result.succeeded.length;
          const failCount = result.failed.length;
          const status = failCount === 0 ? 'PUBLISHED' : okCount === 0 ? 'FAILED' : 'PARTIAL';
          const log = [
            ...result.succeeded.map((s: any) => `✓ ${s.protocol}`),
            ...result.failed.map((f: any) => `✗ ${f.protocol}: ${f.error}`),
            ...(post.shareToX ? ['X: tap to share'] : []),
          ].join('  ');
          await patch({
            status: { stringValue: status },
            publishLog: { stringValue: log.slice(0, 900) },
            lastAttemptAt: { integerValue: String(now) }, updatedAt: { integerValue: String(now) },
          });
          summary.push({ uid, status, ok: okCount, failed: failCount });
          // X has no free write API, so scheduled X shares are a reminder: the post is queued and the
          // user finishes it in X's own composer with one tap. Best-effort; never fails the publish.
          if (post.shareToX && !post.xSharedAt) {
            try {
              const title = 'Your X post is ready';
              const message = String(post.text ?? '').slice(0, 120) || 'Tap to finish sharing on X.';
              await firestoreCreate('notifications', { userId: uid, senderId: 'plajah-studio', senderName: 'Marketing', senderPhoto: '', type: 'SYSTEM', title, message, targetId: 'PLAJAH_STUDIO', isRead: false, timestamp: Date.now() });
              const u = await firestoreGetDeep('users', uid);
              const tokens: string[] = deviceTokens(u, await firestoreGetDeep(`users/${uid}/private`, 'profile'));
              if (tokens.length) await sendFcmMulticast([...new Set(tokens)], { title, body: message, link: 'PLAJAH_STUDIO', channelId: 'system', data: { type: 'SYSTEM', targetId: 'PLAJAH_STUDIO' } });
            } catch (e: any) { console.warn('[Cron] X reminder failed:', e?.message || e); }
          }
        } catch (err: any) {
          await patch({
            status: { stringValue: 'FAILED' },
            publishLog: { stringValue: (err?.message ?? 'publish error').slice(0, 900) },
            lastAttemptAt: { integerValue: String(now) }, updatedAt: { integerValue: String(now) },
          });
          summary.push({ uid, status: 'FAILED', reason: err?.message });
        }
      }

      res.json({ ok: true, processed: docs.length, summary });
    } catch (err: any) {
      console.error('[Cron] publish-due-posts failed:', err?.message || err);
      res.status(500).json({ error: err?.message ?? 'publish run failed' });
    }
  });

  // ── Mastodon OAuth2 — Step 1: Register app + return authorization URL ───────
  // The clientSecret is kept server-side; only the authUrl is sent to browser.
  app.post('/api/fediverse/mastodon/authorize', express.json(), authMiddleware, async (req: any, res) => {
    const { instanceUrl } = req.body as { instanceUrl?: string };
    if (!instanceUrl?.trim()) return res.status(400).json({ error: 'instanceUrl required' });

    try {
      const auth = await getFediverseAuth();
      const appBase = (process.env.VITE_APP_URL ?? `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
      const redirectUri = `${appBase}/auth/fediverse/callback`;
      const app = await auth.registerMastodonApp(instanceUrl.trim(), redirectUri);
      const { authUrl, state } = auth.buildMastodonAuthUrl(app, req.uid);
      res.json({ authUrl, state, instanceUrl: app.instanceUrl });
    } catch (err: any) {
      console.error('[Fediverse] Mastodon authorize error:', err);
      res.status(500).json({ error: err.message ?? 'Failed to start Mastodon OAuth' });
    }
  });

  // ── Mastodon OAuth2 — Callback (popup closer) ───────────────────────────────
  // Mastodon redirects here after user authorizes. The popup sends code+state
  // back to the opener via postMessage, then closes itself.
  app.get('/auth/fediverse/callback', (req, res) => {
    const { code, state, error } = req.query as Record<string, string>;
    res.type('html').send(`<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Plajah — Connecting…</title>
<style>
  body { margin: 0; background: #0a0a0f; color: #fff; font-family: system-ui, sans-serif;
    display: flex; align-items: center; justify-content: center; min-height: 100vh; }
  .card { text-align: center; padding: 40px; max-width: 360px; }
  .logo { font-size: 28px; font-weight: 900; letter-spacing: -1px; margin-bottom: 16px; }
  .status { font-size: 14px; color: rgba(255,255,255,0.5); }
</style>
</head>
<body>
<div class="card">
  <div class="logo">Plajah</div>
  <p class="status" id="s">Synchronizing…</p>
</div>
<script>
  (function() {
    const code = ${JSON.stringify(code ?? null)};
    const state = ${JSON.stringify(state ?? null)};
    const err = ${JSON.stringify(error ?? null)};
    const msg = err
      ? { type: 'FEDIVERSE_AUTH_ERROR', error: err }
      : { type: 'FEDIVERSE_AUTH_SUCCESS', code, state };
    let sent = false;
    try { if (window.opener && !window.opener.closed) { window.opener.postMessage(msg, window.location.origin); sent = true; } } catch (e) {}
    try { const bc = new BroadcastChannel('plajah-fediverse-oauth'); bc.postMessage(msg); setTimeout(() => bc.close(), 500); sent = true; } catch (e) {}
    if (sent) {
      document.getElementById('s').textContent = err ? 'Sign-in was not completed. You can close this window.' : 'Connected! Closing…';
      setTimeout(() => window.close(), 600);
    } else {
      document.getElementById('s').textContent = 'No opener found. Please close this window.';
    }
  })();
</script>
</body>
</html>`);
  });

  // ── Mastodon OAuth2 — Step 2: Exchange code, verify, save account ───────────
  app.post('/api/fediverse/mastodon/connect', express.json(), authMiddleware, async (req: any, res) => {
    const { code, state, instanceUrl } = req.body as {
      code?: string; state?: string; instanceUrl?: string;
    };
    if (!code || !state || !instanceUrl) {
      return res.status(400).json({ error: 'code, state, and instanceUrl are required' });
    }

    try {
      const auth = await getFediverseAuth();

      // Decrypt and validate state token (stateless — no server-side Map needed)
      const pending = auth.consumeOAuthState(state);
      if (!pending) {
        return res.status(400).json({ error: 'Invalid or expired OAuth state — restart the flow' });
      }
      if (pending.uid !== req.uid) {
        return res.status(403).json({ error: 'State mismatch — potential CSRF' });
      }

      // Use redirect URI and client credentials from the encrypted state token
      const creds = await auth.exchangeMastodonCode(
        pending.instanceUrl,
        code,
        pending.redirectUri,
        pending.clientId,
        pending.clientSecret,
      );

      const firebaseToken = (req.headers.authorization as string).slice(7);
      const account = await auth.buildAndSaveAccount(req.uid, 'mastodon', creds, firebaseToken);
      res.json({ account });
    } catch (err: any) {
      console.error('[Fediverse] Mastodon connect error:', err);
      res.status(500).json({ error: err.message ?? 'Mastodon connection failed' });
    }
  });

  // ── Social Graph Import ───────────────────────────────────────────────────────
  // X/Twitter import is DISABLED: the X API is paid/hostile, and the old flow used a hardcoded PKCE
  // challenge ('challenge', method=plain) — anyone could replay an intercepted code. The routes stay as
  // 410 stubs so the unmounted components/SocialGraphImport.tsx fails clearly instead of half-working.
  // The replacement is "Find your people" (Bluesky + Mastodon) in services/socialMigrationServer.ts.
  app.get('/api/social-import/twitter/auth', authMiddleware, (_req: any, res) => {
    res.status(410).json({ error: 'X import is not available. Use Find your people (Bluesky / Mastodon).' });
  });
  app.get('/auth/twitter/callback', (_req: any, res) => { res.redirect('/'); });
  app.get('/api/social-import/twitter/matches', authMiddleware, (_req: any, res) => {
    res.status(410).json({ error: 'X import is not available. Use Find your people (Bluesky / Mastodon).' });
  });

  app.post('/api/social-import/follow-batch', authMiddleware, sharedRateLimit({ name: 'social_import_follow', limit: 5, windowMs: 60 * 60 * 1000 }), express.json(), async (req: any, res) => {
    const { uids: rawUids } = req.body as { uids: string[] };
    if (!Array.isArray(rawUids) || rawUids.length === 0) return res.status(400).json({ error: 'uids required' });
    if (req.isAnonymous) return res.status(403).json({ error: 'A registered account is required', code: 'ANONYMOUS_NOT_ALLOWED' });
    // Mass-follow is a classic bot pattern — cap one import batch.
    const uids = Array.from(new Set(rawUids.filter(u => typeof u === 'string' && /^[A-Za-z0-9_-]{6,128}$/.test(u) && u !== req.uid))).slice(0, 200);
    // Server REST writes (the old client-SDK setDoc from the server had no auth → always denied). Same semantics
    // as followUser(): blocked pairs skipped, private accounts get a follow request, counters + notification.
    try {
      const { serverFollowBatch } = await import('./services/socialMigrationServer.js');
      const r = await serverFollowBatch({ firestoreAuthHeaders, firestoreIncrement: (p: string, inc: Record<string, number>) => firestoreIncrement(p, inc) }, req.uid, uids, 'social_import');
      res.json({ ...r, followedCount: r.followed.length });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'follow failed' });
    }
  });

  // ── Google Actions Fulfillment ────────────────────────────────────────────────
  // Google Assistant POSTs here for conversational actions ("Talk to Chora").
  app.post('/api/google-action', express.json(), async (req, res) => {
    try {
      const response = await handleGoogleActionRequest(req.body, getChoraTrackIndex);
      res.json(response);
    } catch (err: any) {
      console.error('[GoogleAction] handler error:', err?.message);
      res.status(500).json({ prompt: { override: true, firstSimple: { speech: 'An error occurred.', text: 'Error.' } } });
    }
  });

  // ── Samsung Bixby Fulfillment ────────────────────────────────────────────────
  // Samsung Bixby capsules POST here for Galaxy devices, Smart TVs, and Watches.
  app.post('/api/bixby', express.json(), async (req, res) => {
    try {
      const response = await handleBixbyRequest(req.body, getChoraTrackIndex);
      res.json(response);
    } catch (err: any) {
      console.error('[Bixby] handler error:', err?.message);
      res.status(500).json({ status: 'ERROR', dialog: { speech: 'Sorry, Bixby ran into a problem.' } });
    }
  });

  // ── Fabula generation agent ────────────────────────────────────────────────
  // Fabula's GENERATE panel talks to these. The client contract is in
  // services/fabula/genAgent.ts; the design and the wallet-model reasoning are in
  // docs/fabula/GEN_HANDOFF_PLAN.md.
  //
  // Only Magnific is wired for connected mode so far. Every other connector is handoff-only in the
  // registry, and this route set says so explicitly rather than failing obscurely.
  //
  // Both the vault and the job list are stored as ONE document per user, holding a JSON string. That
  // is deliberate: a per-job document would need a where+orderBy query, which needs a composite index
  // and fails silently without one. One doc, filtered in memory, has no such trap.
  {
    const GEN_VAULT_DOC = (uid: string) => `genCredentials/${uid}`;
    const GEN_JOBS_DOC = (uid: string) => `genJobs/${uid}`;
    const GEN_JOB_CAP = 200;

    const genVaultStore: GenVaultStore = {
      async read(uid) {
        const doc = await fsGet(GEN_VAULT_DOC(uid));
        try { return doc?.records ? JSON.parse(String(doc.records)) : {}; } catch { return {}; }
      },
      async write(uid, records) {
        await fsSet(GEN_VAULT_DOC(uid), { records: JSON.stringify(records), updatedAt: Date.now() });
      },
    };

    const readJobs = async (uid: string): Promise<any[]> => {
      const doc = await fsGet(GEN_JOBS_DOC(uid));
      try {
        const arr = doc?.jobs ? JSON.parse(String(doc.jobs)) : [];
        return Array.isArray(arr) ? arr : [];
      } catch { return []; }
    };
    const writeJobs = async (uid: string, jobs: any[]) => {
      await fsSet(GEN_JOBS_DOC(uid), { jobs: JSON.stringify(jobs.slice(0, GEN_JOB_CAP)), updatedAt: Date.now() });
    };
    const upsertJob = async (uid: string, job: any) => {
      const jobs = await readJobs(uid);
      const i = jobs.findIndex((j) => j.id === job.id);
      if (i >= 0) jobs[i] = job; else jobs.unshift(job);
      await writeJobs(uid, jobs);
      return job;
    };
    // Never let a stored key reach the client, whatever else is on the record.
    const publicJob = (j: any) => ({
      id: j.id, provider: j.provider, kind: j.kind, prompt: j.prompt, spec: j.spec,
      projectId: j.projectId, bin: j.bin, status: j.status, progress: j.progress,
      results: j.results || [], error: j.error, note: j.note, mirrored: j.mirrored,
      mode: 'connected', createdAt: j.createdAt,
    });

    app.get('/api/genagent/health', (_req, res) => {
      res.json({ ok: true, connected: ['magnific', 'runway'], encryptionConfigured: (process.env.ENCRYPTION_KEY ?? '').length >= 16 });
    });

    app.post('/api/genagent/connectors', apiLimiter, express.json({ limit: '8kb' }), async (req: any, res) => {
      // Auth is optional here: a signed-out user still gets the list, just nothing linked.
      let linked: { provider: string; hint: string; linkedAt: number }[] = [];
      const auth = req.headers.authorization;
      if (auth?.startsWith('Bearer ')) {
        const verified = await verifyFirebaseToken(auth.slice(7));
        if (verified?.uid) { try { linked = await genVaultListLinked(genVaultStore, verified.uid); } catch { /* unconfigured vault → nothing linked */ } }
      }
      const byId = new Map(linked.map((l) => [l.provider, l]));
      // The client MERGES this onto its own static registry, so only link state is sent.
      res.json({
        connectors: [...byId.keys()].concat(['magnific', 'runway'].filter((id) => !byId.has(id))).map((id) => ({
          id, connected: byId.has(id), hint: byId.get(id)?.hint,
        })),
      });
    });

    app.post('/api/genagent/connect', apiLimiter, authMiddleware, express.json({ limit: '8kb' }), async (req: any, res) => {
      const provider = String(req.body?.provider || '');
      if (provider === 'runway') {
        return res.json({
          needsKey: true,
          keyUrl: 'https://app.runwayml.com/settings/api-keys',
          keyLabel: 'Runway API secret key',
          keyHelp: 'Create an API secret key in your Runway developer settings, then paste it here. It is encrypted on our server and never sent back to the browser.',
        });
      }
      if (provider !== 'magnific') {
        return res.status(400).json({ error: 'Only Magnific and Runway support connected mode right now — use Hand off for the others.' });
      }
      // Magnific authenticates with an API key, not OAuth, so there is no authUrl to open. The client
      // shows a paste form and posts to /connect/key. The key is never sent back afterwards.
      res.json({
        needsKey: true,
        keyUrl: 'https://www.magnific.com/user/organization/api-keys',
        keyLabel: 'Magnific API key',
        keyHelp: 'Create a key on your Magnific account, then paste it here. It is encrypted on our server and never sent back to the browser.',
      });
    });

    app.post('/api/genagent/connect/key', apiLimiter, authMiddleware, express.json({ limit: '8kb' }), async (req: any, res) => {
      const provider = String(req.body?.provider || '');
      const key = String(req.body?.key || '').trim();
      if (provider !== 'magnific' && provider !== 'runway') return res.status(400).json({ error: 'Unknown provider.' });
      if (!key) return res.status(400).json({ error: 'Paste your API key first.' });
      try {
        // Verify before storing, so a typo is caught here rather than on the first generate.
        if (provider === 'runway') {
          await verifyRunwayKey(key);
        } else {
          await verifyMagnificKey(key);
        }
        const rec = await genVaultSaveKey(genVaultStore, req.uid, provider, key);
        res.json({ connected: true, hint: rec.hint });
      } catch (e: any) {
        res.status(400).json({ error: e?.message || `That key was rejected by ${provider}.` });
      }
    });

    app.post('/api/genagent/connect/revoke', apiLimiter, authMiddleware, express.json({ limit: '8kb' }), async (req: any, res) => {
      const provider = String(req.body?.provider || '');
      try { res.json({ revoked: await genVaultRevokeKey(genVaultStore, req.uid, provider) }); }
      catch (e: any) { res.status(500).json({ error: e?.message || 'Could not revoke.' }); }
    });

    app.post('/api/genagent/jobs', apiLimiter, authMiddleware, express.json({ limit: '256kb' }), async (req: any, res) => {
      const { provider, kind, prompt, spec, projectId, bin } = req.body || {};
      if (provider !== 'magnific' && provider !== 'runway') {
        return res.status(501).json({ error: `${provider} has no connected adapter yet — use Hand off.` });
      }
      let apiKey: string | null = null;
      try { apiKey = await genVaultReadKey(genVaultStore, req.uid, provider); }
      catch (e: any) { return res.status(500).json({ error: e?.message || 'Credential vault unavailable.' }); }
      if (!apiKey) return res.status(400).json({ error: `Link your ${provider === 'runway' ? 'Runway' : 'Magnific'} account first.` });

      const job: any = {
        id: `gj_${Date.now().toString(36)}_${nodeCrypto.randomBytes(3).toString('hex')}`,
        provider, kind: kind || (provider === 'runway' ? 'video' : 'image'), prompt: String(prompt || ''), spec: spec || null,
        projectId: String(projectId || 'local'), bin: String(bin || 'Generated'),
        status: 'queued', results: [], createdAt: Date.now(),
      };

      try {
        if (provider === 'runway') {
          const refs: { first_frame?: string; last_frame?: string; source?: string; style?: string } = {};
          for (const r of (spec?.refs || [])) {
            const url = r?.url;
            if (!url) continue;
            if (!refs.first_frame && (r.role === 'first_frame' || r.role === 'source')) refs.first_frame = url;
            else if (!refs.last_frame && r.role === 'last_frame') refs.last_frame = url;
            else if (!refs.style && r.role === 'style') refs.style = url;
          }
          const input = {
            prompt: job.prompt,
            aspect: spec?.aspect,
            duration: spec?.duration,
            seed: spec?.seed,
            refs,
            videoUrl: spec?.videoUrl || (spec?.refs || []).find((r: any) => r?.role === 'source' && (r?.url?.endsWith('.mp4') || r?.mime?.startsWith('video/')))?.url,
          };
          const op = runwayOpFor(input);
          const asp = runwayAspect(spec?.aspect);
          if (!asp.exact) job.note = asp.note;

          const task = await runwaySubmit(apiKey, op, input);
          job.op = op;
          job.taskId = task.taskId;
          job.status = task.status === 'error' ? 'error' : (task.status || 'queued');
          if (task.error) job.error = task.error;
          await upsertJob(req.uid, job);
          return res.json({ jobId: job.id, status: job.status, note: job.note });
        }

        // Magnific takes image bytes, not URLs — fetch each reference and base64 it. Only the roles
        // Mystic actually has slots for are sent; the rest were already folded into the prompt client-side.
        const refs: { source?: string; style?: string } = {};
        for (const r of (spec?.refs || [])) {
          const url = r?.url;
          if (!url) continue;
          if (!refs.source && (r.role === 'source' || r.role === 'first_frame')) refs.source = await fetchAsBase64(url);
          else if (!refs.style && r.role === 'style') refs.style = await fetchAsBase64(url);
        }
        const input = { prompt: job.prompt, aspect: spec?.aspect, refs };
        const op = magnificOpFor(input);
        const asp = magnificAspect(spec?.aspect);
        if (!asp.exact && op === 'generate') job.note = asp.note;

        const task = await magnificSubmit(apiKey, op, input);
        job.op = op;
        job.taskId = task.taskId;
        job.status = task.status === 'error' ? 'error' : (task.status || 'queued');
        if (task.error) job.error = task.error;
        await upsertJob(req.uid, job);
        res.json({ jobId: job.id, status: job.status, note: job.note });
      } catch (e: any) {
        job.status = 'error';
        job.error = e?.message || `${provider === 'runway' ? 'Runway' : 'Magnific'} rejected the job.`;
        await upsertJob(req.uid, job).catch(() => { /* reporting the error matters more than storing it */ });
        res.status(502).json({ error: job.error });
      }
    });

    app.get('/api/genagent/jobs', apiLimiter, authMiddleware, async (req: any, res) => {
      const projectId = String(req.query.projectId || '');
      const jobs = await readJobs(req.uid);
      res.json({ jobs: jobs.filter((j) => !projectId || j.projectId === projectId).map(publicJob) });
    });

    app.get('/api/genagent/jobs/:id', apiLimiter, authMiddleware, async (req: any, res) => {
      const jobs = await readJobs(req.uid);
      const job = jobs.find((j) => j.id === req.params.id);
      if (!job) return res.status(404).json({ error: 'No such job.' });
      // Terminal jobs never need another provider round-trip.
      if (job.status === 'done' || job.status === 'error' || !job.taskId) return res.json(publicJob(job));

      try {
        const apiKey = await genVaultReadKey(genVaultStore, req.uid, job.provider);
        if (!apiKey) return res.json(publicJob({ ...job, status: 'error', error: `${job.provider} account is no longer linked.` }));
        let task: any;
        if (job.provider === 'runway') {
          task = await runwayPoll(apiKey, job.taskId);
        } else {
          task = await magnificPoll(apiKey, job.op || 'generate', job.taskId);
        }
        const updated: any = { ...job, status: task.status, results: task.results, progress: task.progress ?? job.progress, error: task.error || job.error };

        // A finished job's results live on the provider's host and won't stay there. Copy them into
        // Plajah Storage now, while we still have them, and hand the client OUR urls — otherwise the
        // bin fills with links that rot. Best-effort: a failure keeps the provider URL and says so.
        if (updated.status === 'done' && updated.results?.length) {
          const mirror = await mirrorGenResults(
            updated.results,
            { uid: req.uid, projectId: job.projectId, jobId: job.id },
            {
              bucket: STORAGE_BUCKET,
              makeToken: () => nodeCrypto.randomUUID(),
              async fetchBytes(url: string) {
                const r = await fetch(url);
                if (!r.ok) throw new Error(`HTTP ${r.status}`);
                return {
                  bytes: new Uint8Array(await r.arrayBuffer()),
                  contentType: r.headers.get('content-type') || undefined,
                };
              },
              upload: (path, bytes, contentType, dlToken) =>
                gcsUploadWithDownloadToken(path, Buffer.from(bytes), contentType, dlToken),
            },
          );
          updated.results = mirror.results;
          updated.mirrored = mirror.failed === 0;
          if (mirror.note) updated.note = [job.note, mirror.note].filter(Boolean).join(' ');
        }

        await upsertJob(req.uid, updated);
        res.json(publicJob(updated));
      } catch (e: any) {
        // A transient polling failure must not mark a running job dead — report it as still running.
        res.json(publicJob({ ...job, error: e?.message }));
      }
    });
  }

  // ── Public status — no auth, safe to expose, used for deployment verification ─
  app.get('/api/status', (_req, res) => {
    const encKey = process.env.ENCRYPTION_KEY ?? '';
    const firebaseApiKey = process.env.FIREBASE_API_KEY ?? process.env.VITE_FIREBASE_API_KEY ?? '';
    res.json({
      ok: true,
      encryption_key_set: encKey.length >= 16,
      firebase_api_key_set: firebaseApiKey.length > 0,
      app_url: process.env.VITE_APP_URL ?? '(not set)',
      node_env: process.env.NODE_ENV ?? '(not set)',
    });
  });

  // ── Fediverse diagnostics — check every config requirement ────────────────
  app.get('/api/fediverse/diagnostics', authMiddleware, async (req: any, res) => {
    const encKey = process.env.ENCRYPTION_KEY ?? '';
    const firebaseApiKey = process.env.FIREBASE_API_KEY ?? process.env.VITE_FIREBASE_API_KEY ?? '';
    const checks: Record<string, unknown> = {
      uid: req.uid,
      encryption_key_set: encKey.length >= 16,
      encryption_key_length: encKey.length,
      firebase_api_key_set: firebaseApiKey.length > 0,
      vite_app_url: process.env.VITE_APP_URL ?? '(not set)',
      node_env: process.env.NODE_ENV ?? '(not set)',
    };
    try {
      const auth = await getFediverseAuth();
      const firebaseToken = (req.headers.authorization as string).slice(7);
      const accounts = await auth.loadAccounts(req.uid, firebaseToken);
      checks.firestore_read = 'ok';
      checks.accounts_count = accounts.length;
    } catch (err: any) {
      checks.firestore_read = 'FAILED';
      checks.firestore_error = err.message;
    }
    res.json(checks);
  });

  // ── Bluesky — Create session from handle + App Password ────────────────────
  // App Password never leaves the server. Browser receives only account metadata.
  app.post('/api/fediverse/bluesky/connect', express.json(), authMiddleware, async (req: any, res) => {
    const { handle, appPassword, pdsUrl } = req.body as { handle?: string; appPassword?: string; pdsUrl?: string };
    if (!handle?.trim() || !appPassword?.trim()) {
      return res.status(400).json({ error: 'handle and appPassword are required' });
    }
    // Optional self-hosted PDS. https only, and never an internal address (this server makes the request).
    let customPds: string | undefined;
    if (pdsUrl?.trim()) {
      try {
        const u = new URL(pdsUrl.trim());
        const h = u.hostname.toLowerCase();
        if (u.protocol !== 'https:' || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(':')) throw new Error('bad host');
        customPds = u.origin;
      } catch { return res.status(400).json({ error: 'pdsUrl must be a public https address' }); }
    }

    // Gate early so the error is unambiguous
    const encKey = process.env.ENCRYPTION_KEY ?? '';
    if (encKey.length < 16) {
      return res.status(500).json({ error: 'Server misconfiguration: ENCRYPTION_KEY env var is not set in Cloud Run' });
    }

    try {
      const auth = await getFediverseAuth();

      let creds;
      try {
        creds = await auth.createBlueskySession(handle.trim(), appPassword.trim(), customPds);
      } catch (err: any) {
        console.error('[Fediverse] Bluesky session error:', err);
        return res.status(401).json({ error: `Bluesky login failed: ${err.message}` });
      }

      const firebaseToken = (req.headers.authorization as string).slice(7);
      try {
        const account = await auth.buildAndSaveAccount(req.uid, 'bluesky', creds, firebaseToken);
        res.json({ account });
      } catch (err: any) {
        console.error('[Fediverse] Bluesky save error:', err);
        res.status(500).json({ error: `Account save failed: ${err.message}` });
      }
    } catch (err: any) {
      console.error('[Fediverse] Bluesky connect error:', err);
      res.status(500).json({ error: err.message ?? 'Bluesky connection failed' });
    }
  });

  // ── Connect with a pasted token (Threads long-lived token, Mastodon access token) ────────────────
  // Server-side so the token is encrypted before it is stored; the old browser-side path wrote it to Firestore as
  // plain text. Existing plain-text accounts are re-encrypted the next time they are loaded (auth.loadAccounts).
  app.post('/api/fediverse/token-connect', express.json(), authMiddleware, async (req: any, res) => {
    const { protocol, token, instanceUrl } = req.body as { protocol?: string; token?: string; instanceUrl?: string };
    if (!token?.trim() || (protocol !== 'threads' && protocol !== 'mastodon')) return res.status(400).json({ error: 'protocol (threads|mastodon) and token are required' });
    if ((process.env.ENCRYPTION_KEY ?? '').length < 16) return res.status(500).json({ error: 'Server misconfiguration: ENCRYPTION_KEY is not set' });
    try {
      const creds: { accessToken: string; instanceUrl?: string } = { accessToken: token.trim() };
      if (protocol === 'mastodon') {
        if (!instanceUrl?.trim()) return res.status(400).json({ error: 'instanceUrl is required for Mastodon' });
        const host = instanceUrl.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
        try { validateFediverseInstance(host); } catch (e: any) { return res.status(400).json({ error: e.message }); }
        creds.instanceUrl = `https://${host}`;
      }
      const auth = await getFediverseAuth();
      const firebaseToken = (req.headers.authorization as string).slice(7);
      const account = await auth.buildAndSaveAccount(req.uid, protocol, creds, firebaseToken);
      res.json({ account });
    } catch (err: any) {
      console.error('[Fediverse] token-connect error:', err);
      res.status(401).json({ error: `Could not verify that token: ${err.message ?? 'rejected'}` });
    }
  });

  // ── Disconnect an account ───────────────────────────────────────────────────
  app.delete('/api/fediverse/accounts/:accountId', authMiddleware, async (req: any, res) => {
    try {
      const auth = await getFediverseAuth();
      const firebaseToken = (req.headers.authorization as string).slice(7);
      // Bluesky OAuth: revoke the grant at Bluesky and drop the stored session, not just our pointer to it.
      try {
        const acct = await auth.loadAccount(req.uid, req.params.accountId, firebaseToken);
        if (acct) { // drop the Find-your-people mapping too (only if it still points at this user)
          const { unregisterFediverseHandle } = await import('./services/socialMigrationServer.js');
          await unregisterFediverseHandle({ firestoreAuthHeaders, firestoreIncrement: (p: string, inc: Record<string, number>) => firestoreIncrement(p, inc) }, req.uid, acct).catch(() => {});
        }
        if (acct?.credentials.oauth && acct.credentials.did) {
          const { revokeBlueskyOAuth } = await import('./services/fediverse/blueskyOAuth.js');
          await revokeBlueskyOAuth(acct.credentials.did);
        }
      } catch { /* never block a disconnect */ }
      await auth.removeAccount(req.uid, req.params.accountId, firebaseToken);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message ?? 'Failed to disconnect account' });
    }
  });

  // ── Unified Broadcast — post to all active networks simultaneously ──────────
  app.post('/api/fediverse/broadcast', express.json(), authMiddleware, async (req: any, res) => {
    const body = req.body as {
      text?: string;
      uri?: string;
      url?: string;           // alias: the chat share sends `url`
      title?: string;
      description?: string;
      thumbnail?: string;
      mediaUrls?: string[];
      langs?: string[];
      targetAccountIds?: string[];
    };
    const { text, title, description, thumbnail, langs, targetAccountIds } = body;
    const uri = body.uri ?? body.url;
    const mediaUrls = Array.isArray(body.mediaUrls) ? body.mediaUrls.filter(u => typeof u === 'string' && /^https:\/\//.test(u)).slice(0, 4) : undefined;

    if (!text?.trim()) return res.status(400).json({ error: 'text is required' });

    try {
      const auth = await getFediverseAuth();
      const broadcast = await getBroadcast();
      const firebaseToken = (req.headers.authorization as string).slice(7);
      const accounts = await auth.loadAccounts(req.uid, firebaseToken);

      if (!accounts.length) {
        return res.status(400).json({ error: 'No connected fediverse accounts' });
      }

      const result = await broadcast(accounts, { text, uri, title, description, thumbnail, langs, mediaUrls }, targetAccountIds);
      res.json(result);
    } catch (err: any) {
      console.error('[Fediverse] Broadcast error:', err);
      res.status(500).json({ error: err.message ?? 'Broadcast failed' });
    }
  });

  // ── Reply — a real reply (thread-aware on Bluesky, in_reply_to on Mastodon) ───
  // The broadcast route above only creates top-level posts; the reply box used to go through it and so every
  // "reply" landed as a brand-new post.
  app.post('/api/fediverse/reply', express.json(), authMiddleware, async (req: any, res) => {
    const { accountId, text, options } = req.body as { accountId?: string; text?: string; options?: Record<string, unknown> };
    if (!accountId || !text?.trim()) return res.status(400).json({ error: 'accountId and text are required' });
    const o = options ?? {};
    const str = (k: string) => (typeof o[k] === 'string' && (o[k] as string).length < 600 ? (o[k] as string) : undefined);
    const replyOptions = {
      inReplyToId: str('inReplyToId'), inReplyToUri: str('inReplyToUri'), inReplyToCid: str('inReplyToCid'),
      inReplyToRootUri: str('inReplyToRootUri'), inReplyToRootCid: str('inReplyToRootCid'),
    };
    if (!replyOptions.inReplyToId && !replyOptions.inReplyToUri) return res.status(400).json({ error: 'Nothing to reply to' });
    try {
      const firebaseToken = (req.headers.authorization as string).slice(7);
      const account = await resolveFediverseAccount(req.uid, accountId, firebaseToken, replyOptions.inReplyToUri?.startsWith('at://') ? 'bluesky' : undefined);
      if (!account) return res.status(404).json({ error: 'Account not found' });
      const { ADAPTERS_MAP } = await import('./services/fediverse/service.js');
      const post = await ADAPTERS_MAP[account.protocol].createPost(account.credentials, text.trim(), replyOptions);
      res.json({ post });
    } catch (err: any) {
      console.error('[Fediverse] Reply error:', err);
      res.status(500).json({ error: err.message ?? 'Reply failed' });
    }
  });

  // ── Notifications (credentials stay server-side — the browser only ever holds account metadata) ──
  app.get('/api/fediverse/notifications', authMiddleware, async (req: any, res) => {
    try {
      const auth = await getFediverseAuth();
      const firebaseToken = (req.headers.authorization as string).slice(7);
      const accounts = await auth.loadAccounts(req.uid, firebaseToken);
      const { getUnifiedNotifications } = await import('./services/fediverse/service.js');
      res.json({ notifications: await getUnifiedNotifications(accounts) });
    } catch (err: any) {
      console.error('[Fediverse] Notifications error:', err);
      res.status(500).json({ error: err.message ?? 'Notifications failed' });
    }
  });

  app.post('/api/fediverse/bluesky/notifications/seen', express.json(), authMiddleware, async (req: any, res) => {
    try {
      const auth = await getFediverseAuth();
      const firebaseToken = (req.headers.authorization as string).slice(7);
      const accounts = await auth.loadAccounts(req.uid, firebaseToken);
      const { bskyMarkNotificationsSeen } = await import('./services/fediverse/bluesky.js');
      await Promise.all(accounts.filter(a => a.protocol === 'bluesky' && a.isActive).map(a => bskyMarkNotificationsSeen(a.credentials)));
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message ?? 'Could not mark notifications seen' });
    }
  });

  // ── Unified Timeline ────────────────────────────────────────────────────────
  app.get('/api/fediverse/timeline', authMiddleware, async (req: any, res) => {
    try {
      const auth = await getFediverseAuth();
      const firebaseToken = (req.headers.authorization as string).slice(7);
      const accounts = await auth.loadAccounts(req.uid, firebaseToken);

      const { getUnifiedTimeline } = await import('./services/fediverse/service.js');
      const result = await getUnifiedTimeline(accounts);
      res.json(result);
    } catch (err: any) {
      console.error('[Fediverse] Timeline error:', err);
      res.status(500).json({ error: err.message ?? 'Timeline fetch failed' });
    }
  });

  // ── List connected accounts (metadata only, no credentials) ─────────────────
  app.get('/api/fediverse/accounts', authMiddleware, async (req: any, res) => {
    try {
      const auth = await getFediverseAuth();
      const firebaseToken = (req.headers.authorization as string).slice(7);
      const accounts = await auth.loadAccounts(req.uid, firebaseToken);
      const safe = accounts.map(({ credentials: _creds, ...meta }) => meta);
      res.json({ accounts: safe });
      // Keep fediverse_handles (Find-your-people matching) pointed at this user — fire-and-forget.
      import('./services/socialMigrationServer.js')
        .then(m => m.registerFediverseHandles({ firestoreAuthHeaders, firestoreIncrement: (p: string, inc: Record<string, number>) => firestoreIncrement(p, inc) }, req.uid, accounts))
        .catch(() => {});
    } catch (err: any) {
      console.error('[Fediverse] Accounts load failed:', err?.message || err);
      res.status(500).json({ error: err.message ?? 'Failed to load accounts' });
    }
  });

  // ── Per-post actions (like, unlike, repost, unrepost, reply) ────────────────
  app.post('/api/fediverse/posts/action', express.json(), authMiddleware, async (req: any, res) => {
    const { action, post, accountId } = req.body as {
      action: 'like' | 'unlike' | 'repost' | 'unrepost';
      post: import('./services/fediverse/types.js').FediversePost;
      accountId: string;
    };

    if (!action || !post || !accountId) {
      return res.status(400).json({ error: 'action, post, and accountId are required' });
    }

    try {
      const firebaseToken = (req.headers.authorization as string).slice(7);
      const account = await resolveFediverseAccount(req.uid, accountId, firebaseToken, post.protocol);
      if (!account) return res.status(404).json({ error: 'Account not found' });

      const { ADAPTERS_MAP } = await import('./services/fediverse/service.js');
      const adapter = ADAPTERS_MAP[account.protocol];

      let result: Partial<import('./services/fediverse/types.js').FediversePost> = {};
      switch (action) {
        case 'like':   result = await adapter.likePost(account.credentials, post);   break;
        case 'unlike': await adapter.unlikePost(account.credentials, post);          break;
        case 'repost': result = await adapter.repost(account.credentials, post);     break;
        case 'unrepost': await adapter.unrepost(account.credentials, post);          break;
        default: return res.status(400).json({ error: `Unknown action: ${action}` });
      }
      res.json({ success: true, update: result });
    } catch (err: any) {
      console.error('[Fediverse] Action error:', err);
      res.status(500).json({ error: err.message ?? 'Action failed' });
    }
  });

  // ── Bluesky DMs — list conversations ─────────────────────────────────────────
  app.get('/api/fediverse/bluesky/dm/conversations', authMiddleware, async (req: any, res) => {
    try {
      const auth = await getFediverseAuth();
      const firebaseToken = (req.headers.authorization as string).slice(7);
      const accounts = await auth.loadAccounts(req.uid, firebaseToken);
      const bskyAccount = accounts.find(a => a.protocol === 'bluesky');
      if (!bskyAccount) return res.status(404).json({ error: 'No Bluesky account connected' });
      const { bskyListConversations } = await import('./services/fediverse/bluesky.js');
      const convos = await bskyListConversations(bskyAccount.credentials);
      res.json({ conversations: convos });
    } catch (err: any) {
      res.status(500).json({ error: err.message ?? 'DM fetch failed' });
    }
  });

  // ── Bluesky DMs — get messages in conversation ────────────────────────────────
  app.get('/api/fediverse/bluesky/dm/messages', authMiddleware, async (req: any, res) => {
    const { convoId } = req.query as { convoId?: string };
    if (!convoId) return res.status(400).json({ error: 'convoId required' });
    try {
      const auth = await getFediverseAuth();
      const firebaseToken = (req.headers.authorization as string).slice(7);
      const accounts = await auth.loadAccounts(req.uid, firebaseToken);
      const bskyAccount = accounts.find(a => a.protocol === 'bluesky');
      if (!bskyAccount) return res.status(404).json({ error: 'No Bluesky account connected' });
      const { bskyGetMessages } = await import('./services/fediverse/bluesky.js');
      const messages = await bskyGetMessages(bskyAccount.credentials, convoId);
      res.json({ messages });
    } catch (err: any) {
      res.status(500).json({ error: err.message ?? 'Message fetch failed' });
    }
  });

  // ── Bluesky DMs — send message ────────────────────────────────────────────────
  app.post('/api/fediverse/bluesky/dm/send', express.json(), authMiddleware, async (req: any, res) => {
    const { convoId, text } = req.body as { convoId?: string; text?: string };
    if (!convoId || !text?.trim()) return res.status(400).json({ error: 'convoId and text required' });
    try {
      const auth = await getFediverseAuth();
      const firebaseToken = (req.headers.authorization as string).slice(7);
      const accounts = await auth.loadAccounts(req.uid, firebaseToken);
      const bskyAccount = accounts.find(a => a.protocol === 'bluesky');
      if (!bskyAccount) return res.status(404).json({ error: 'No Bluesky account connected' });
      const { bskySendMessage } = await import('./services/fediverse/bluesky.js');
      const message = await bskySendMessage(bskyAccount.credentials, convoId, text);
      res.json({ message });
    } catch (err: any) {
      res.status(500).json({ error: err.message ?? 'Send failed' });
    }
  });

  // ── Legacy compat — keep old callback path working ──────────────────────────
  app.get('/auth/mastodon/callback', (req, res) => {
    res.redirect(`/auth/fediverse/callback?${new URLSearchParams(req.query as Record<string, string>)}`);
  });

  // ── Fediverse proxy (CORS bypass for remote instance lookups) ────────────────
  app.get('/api/social/fediverse/proxy', async (req: any, res: any) => {
    const { instance, path: apiPath } = req.query as Record<string, string>;
    const token = String(req.headers['x-fediverse-token'] || '');   // a header: query strings end up in access logs
    if (!instance || !apiPath) return res.status(400).json({ error: 'instance and path required' });

    try { validateFediverseInstance(instance); }
    catch (e: any) { return res.status(400).json({ error: e.message }); }

    const pathStr = String(apiPath);
    if (!/^\/api\/v[12]\//.test(pathStr) || pathStr.includes('..')) {
      return res.status(400).json({ error: 'Invalid API path' });
    }

    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      // Resolved IPs are checked on every hop; a request carrying the user's token never follows a redirect at all.
      const response = await safeOutboundFetch(`https://${instance}${pathStr}`, { headers }, token ? 0 : 4);
      if (!response.ok) return res.status(response.status).json({ error: 'Fediverse API error', status: response.status });
      const ct = response.headers.get('content-type') ?? '';
      if (!ct.includes('application/json')) return res.status(502).json({ error: 'Non-JSON response from instance' });
      res.json(await response.json());
    } catch {
      res.status(500).json({ error: 'Fediverse proxy failed' });
    }
  });

  // ── Social post routes (require Firebase auth) ───────────────────────────────
  app.post('/api/social/mastodon/post', authMiddleware, async (req: any, res) => {
    const { instance, token, status, inReplyToId } = req.body as Record<string, string>;
    try { validateFediverseInstance(instance); }
    catch (e: any) { return res.status(400).json({ error: e.message }); }
    try {
      const r = await fetch(`https://${instance}/api/v1/statuses`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, in_reply_to_id: inReplyToId, visibility: 'public' }),
      });
      res.status(r.status).json(await r.json());
    } catch { res.status(500).json({ error: 'Post failed' }); }
  });

  app.post('/api/social/bluesky/post', authMiddleware, async (req: any, res) => {
    const { session, text, reply } = req.body as Record<string, unknown>;
    try {
      const agent = new BskyAgent({ service: 'https://bsky.social' });
      await agent.resumeSession(session as any);
      const post = await agent.post({ text: text as string, reply: reply as any, createdAt: new Date().toISOString() });
      res.json(post);
    } catch { res.status(500).json({ error: 'Post failed' }); }
  });

  // ── Legacy Bluesky login shim ────────────────────────────────────────────────
  app.post('/api/auth/bluesky/login', express.json(), async (req, res) => {
    const { identifier, password } = req.body as { identifier: string; password: string };
    try {
      const agent = new BskyAgent({ service: 'https://bsky.social' });
      const r = await agent.login({ identifier, password });
      res.json({ session: r.data });
    } catch { res.status(401).json({ error: 'Bluesky login failed' }); }
  });

  // --- Generic Proxy for external assets (CORS bypass and streaming support) ---
  // ── Comic museum: cache archive.org JPEG-2000 scans as web JPEGs on first read ──
  // archive.org's live IIIF image service (jp2→jpg) is slow/flaky, which is why the
  // in-app reader kept erroring. Its *download* server, however, is fast + reliable, so
  // we pull the raw .jp2 pages from there, ffmpeg-decode them to JPEG, and cache the
  // result in our own Storage. First view of a page costs ~2s; every later view (any
  // user) streams instantly from cache and never touches archive.org again.
  const _comicPages = new Map<string, { pages: { zip: string; inner: string }[]; ts: number }>();
  const _comicInflight = new Map<string, Promise<Buffer | null>>();

  async function enumerateComicPages(id: string): Promise<{ zip: string; inner: string }[]> {
    const hit = _comicPages.get(id);
    if (hit && Date.now() - hit.ts < 12 * 3600_000) return hit.pages;
    const pages: { zip: string; inner: string }[] = [];
    try {
      const metaRes = await safeOutboundFetch(`https://archive.org/metadata/${encodeURIComponent(id)}`);
      const meta: any = await metaRes.json();
      const zips: string[] = (meta.files || [])
        .map((f: any) => f?.name).filter((n: any) => typeof n === 'string' && /_jp2\.zip$/i.test(n))
        .sort((a: string, b: string) => a.localeCompare(b));
      for (const zip of zips) {
        const base = zip.replace(/\.zip$/i, '');
        try {
          const listRes = await safeOutboundFetch(`https://archive.org/download/${encodeURIComponent(id)}/${encodeURIComponent(zip)}/`);
          const html = await listRes.text();
          const names = Array.from(new Set(
            Array.from(html.matchAll(/href="([^"?]+?\.jp2)"/gi))
              .map(m => { try { return decodeURIComponent(m[1]); } catch { return m[1]; } })
              .map(h => h.split('/').pop()!)
          )).sort((a, b) => a.localeCompare(b));
          for (const n of names) pages.push({ zip, inner: `${base}/${n}` });
        } catch (e: any) { console.error('[comics] list zip failed', id, zip, e?.message); }
      }
    } catch (e: any) { console.error('[comics] enumerate failed', id, e?.message); }
    _comicPages.set(id, { pages, ts: Date.now() });
    return pages;
  }

  async function renderComicPage(id: string, n: number): Promise<Buffer | null> {
    const objectPath = `comics-cache/${id}/${String(n).padStart(4, '0')}.jpg`;
    const cached = await gcsDownload(objectPath);
    if (cached && cached.length > 100) return cached;
    const pages = await enumerateComicPages(id);
    const pg = pages[n];
    if (!pg) return null;
    const jp2Url = `https://archive.org/download/${encodeURIComponent(id)}/${encodeURIComponent(pg.zip)}/${encodeURIComponent(pg.inner)}`;
    let jp2Res: Response;
    try { jp2Res = await safeOutboundFetch(jp2Url); } catch (e: any) { console.error('[comics] jp2 fetch failed', jp2Url, e?.message); return null; }
    if (!jp2Res.ok) { console.error('[comics] jp2 fetch status', jp2Res.status, jp2Url); return null; }
    const jp2Buf = Buffer.from(await jp2Res.arrayBuffer());
    if (jp2Buf.length < 100) return null;
    const stamp = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const inP = path.join(os.tmpdir(), `comic_${stamp}.jp2`);
    const outP = path.join(os.tmpdir(), `comic_${stamp}.jpg`);
    let jpg: Buffer | null = null;
    try {
      await fs.writeFile(inP, jp2Buf);
      const { ok, err } = await runFfmpeg(['-y', '-hide_banner', '-loglevel', 'error', '-i', inP, '-vf', "scale='min(1600,iw)':-2", '-q:v', '4', outP], 40000);
      if (ok) { try { jpg = await fs.readFile(outP); } catch { /* */ } }
      else console.error('[comics] ffmpeg decode failed', id, n, err.slice(-400));
    } catch (e: any) { console.error('[comics] render error', id, n, e?.message); }
    finally { fs.unlink(inP).catch(() => {}); fs.unlink(outP).catch(() => {}); }
    if (jpg && jpg.length > 100) gcsUpload(objectPath, jpg, 'image/jpeg').catch(() => {});
    return jpg && jpg.length > 100 ? jpg : null;
  }

  // Enumerate a comic's pages (count only) so the client can build the native reader.
  app.get('/api/comics/pages/:id', async (req: any, res: any) => {
    const id = String(req.params.id || '');
    if (!id) return res.status(400).json({ error: 'id required' });
    try {
      const pages = await enumerateComicPages(id);
      if (!pages.length) return res.status(404).json({ error: 'no scanned pages for this item' });
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.json({ id, count: pages.length });
    } catch (e: any) { return res.status(500).json({ error: e?.message || 'enumerate failed' }); }
  });

  // Lazily decode + cache + stream a single page as JPEG.
  app.get('/api/comics/page/:id/:n', async (req: any, res: any) => {
    const id = String(req.params.id || '');
    const n = parseInt(String(req.params.n), 10);
    if (!id || !Number.isFinite(n) || n < 0) return res.status(400).end();
    const key = `${id}/${n}`;
    try {
      let job = _comicInflight.get(key);
      if (!job) { job = renderComicPage(id, n); _comicInflight.set(key, job); job.finally(() => _comicInflight.delete(key)); }
      const jpg = await job;
      if (!jpg) return res.status(502).end();
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return res.end(jpg);
    } catch (e: any) { console.error('[comics] page route', key, e?.message); return res.status(500).end(); }
  });

  app.get('/api/proxy', async (req: any, res: any) => {
    const { url } = req.query;
    if (!url) return res.status(400).json({ error: 'URL required' });

    let parsed: URL;
    try { parsed = validateProxyUrl(url as string); }
    catch (e: any) { return res.status(400).json({ error: e.message }); }

    const controller = new AbortController();
    req.on('close', () => { controller.abort(); });

    try {
      const decodedUrl = parsed.toString();
      const range = req.headers.range;

      const headers: Record<string, string> = {
        'User-Agent': 'Mozilla/5.0 (compatible; Plajah/1.0)',
        'Accept': '*/*',
        'Connection': 'keep-alive'
      };

      if (range) {
        headers['Range'] = range;
      }

      console.log(`[Proxy] ${range ? 'Streaming' : 'Fetching'}: ${parsed.hostname}${parsed.pathname}`);

      const response = await safeOutboundFetch(parsed, {
        headers,
        signal: controller.signal
      });
      
      if (!response.ok && response.status !== 206) {
        console.error(`[Proxy] Upstream Error: ${response.status} ${response.statusText} for ${decodedUrl}`);
        return res.status(response.status).send(response.statusText);
      }

      // Forward headers
      const contentRange = response.headers.get('content-range');
      const contentType = response.headers.get('content-type');
      const contentLength = response.headers.get('content-length');
      const acceptRanges = response.headers.get('accept-ranges');

      if (contentRange) res.setHeader('Content-Range', contentRange);
      if (contentType) res.setHeader('Content-Type', contentType);
      if (contentLength) res.setHeader('Content-Length', contentLength);
      if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges || 'bytes');
      
      // If the upstream responded with Partial Content (206)
      if (response.status === 206) {
        res.status(206);
      }

      // Robust streaming using Readable.fromWeb
      if (response.body) {
        try {
          // @ts-ignore - Web readable stream to Node stream conversion
          const nodeReadable = Readable.fromWeb(response.body);
          nodeReadable.pipe(res);
          
          res.on('close', () => {
             nodeReadable.destroy();
          });
        } catch (streamError) {
          console.error('[Proxy] Stream construction failed, falling back to manual push:', streamError);
          // Manual fallback if fromWeb is not available or fails
          const reader = response.body.getReader();
          const push = async () => {
            try {
              const { done, value } = await reader.read();
              if (done) {
                if (!res.writableEnded) res.end();
                return;
              }
              if (!res.writableEnded) {
                res.write(Buffer.from(value));
                push();
              }
            } catch (readError) {
              console.error('[Proxy] Read error:', readError);
              if (!res.writableEnded) res.end();
            }
          };
          push();
        }
      } else {
        res.end();
      }
    } catch (error: any) {
      console.error('[Proxy] Failed:', error.message);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Proxy request failed' });
      }
    }
  });

  // Mastodon Post/Reply — requires Firebase auth
  app.post('/api/social/mastodon/post', authMiddleware, async (req: any, res) => {
    const { instance, token, status, inReplyToId } = req.body;
    try {
      validateFediverseInstance(instance);
    } catch (e: any) {
      return res.status(400).json({ error: e.message });
    }
    try {
      const response = await fetch(`https://${instance}/api/v1/statuses`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, in_reply_to_id: inReplyToId, visibility: 'public' }),
      });
      res.json(await response.json());
    } catch {
      res.status(500).json({ error: 'Post failed' });
    }
  });

  // Bluesky Post/Reply — requires Firebase auth
  app.post('/api/social/bluesky/post', authMiddleware, async (req: any, res) => {
    const { session, text, reply } = req.body;
    const agent = new BskyAgent({ service: 'https://bsky.social' });

    try {
      await agent.resumeSession(session);
      const post = await agent.post({ text, reply, createdAt: new Date().toISOString() });
      res.json(post);
    } catch {
      res.status(500).json({ error: 'Post failed' });
    }
  });

  // --- Partner Site Browser Proxy ---
  // Fetches an external URL server-side and strips X-Frame-Options / CSP frame-ancestors
  // so the content can be rendered inside a Plajah iframe panel.
  app.get('/api/browse', async (req: any, res: any) => {
    const { url } = req.query;
    if (!url) return res.status(400).send('URL required');

    let parsed: URL;
    try {
      parsed = validateProxyUrl(url as string);
    } catch (e: any) {
      return res.status(400).send(e.message || 'Invalid URL');
    }
    const targetUrl = parsed.toString();

    try {
      const upstream = await safeOutboundFetch(targetUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.5',
        },
      });

      const contentType = upstream.headers.get('content-type') || 'text/html; charset=utf-8';
      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      // Strip iframe-blocking headers — intentionally NOT forwarding X-Frame-Options or CSP

      if (contentType.includes('text/html')) {
        let html = await upstream.text();
        // Inject <base> tag so relative URLs resolve against the original origin
        const origin = parsed.origin;
        const baseTag = `<base href="${htmlEscape(origin)}/">`;
        if (/<head(\s[^>]*)?>/.test(html)) {
          html = html.replace(/<head(\s[^>]*)?>/, (m) => `${m}${baseTag}`);
        } else {
          html = baseTag + html;
        }
        return res.send(html);
      }

      // Non-HTML: stream directly (CSS, JS, images, etc.)
      if (upstream.body) {
        try {
          // @ts-ignore
          const nodeReadable = Readable.fromWeb(upstream.body);
          nodeReadable.pipe(res);
          res.on('close', () => nodeReadable.destroy());
        } catch {
          const buf = await upstream.arrayBuffer();
          res.end(Buffer.from(buf));
        }
      } else {
        res.end();
      }
    } catch (error: any) {
      console.error('[BrowseProxy] Error:', error.message);
      if (!res.headersSent) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.status(502).send(`<!DOCTYPE html><html><body style="font-family:system-ui;background:#0a0a0a;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;margin:0;gap:12px;"><h2 style="margin:0">Could not load page</h2><p style="color:#666;margin:0">${error.message}</p></body></html>`);
      }
    }
  });

  // --- Embed & Meta tag Middleware ---

  // Push notification send endpoint — called by the client after creating a Firestore
  // notification. Uses FCM HTTP v1 (the legacy fcm/send API was decommissioned by
  // Google in June 2024). Auth is the same service-account OAuth token used for
  // Firestore (cloud-platform scope covers firebase.messaging). Sends per-token
  // (v1 messages:send is single-recipient) — fine for chat/social fan-out sizes.
  // Fan one notification out to many FCM tokens (v1 messages:send is single-recipient).
  // Sent in chunks so a large broadcast doesn't open thousands of sockets at once.
  // Returns per-token results (index-aligned) so callers can prune UNREGISTERED tokens.
  interface FcmOpts { title?: string; body?: string; link?: string; icon?: string; channelId?: string; data?: Record<string, string>; }
  async function sendFcmMulticast(tokens: string[], opts: FcmOpts) {
    const accessToken = await getGoogleAccessToken();
    if (!accessToken) return { configured: false, sent: 0, total: tokens.length, results: tokens.map(() => ({ ok: false, error: 'not_configured' })) };
    const projectId = fcmProjectId();
    const endpoint = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`;
    // `link` may be a URL, a path ("/feed"), or an in-app view name ("MESSAGES").
    const rawLink = String(opts.link || '/');
    const clickUrl = rawLink.startsWith('http')
      ? rawLink
      : rawLink.startsWith('/') ? `https://plajah.com${rawLink}` : 'https://plajah.com/';
    // FCM data values must all be strings — carry what a native tap needs to deep-link.
    const data: Record<string, string> = { link: rawLink, ...(opts.data || {}) };
    const androidBlock: any = { priority: 'high' };
    if (opts.channelId) androidBlock.notification = { channel_id: String(opts.channelId) };

    const results: Array<{ ok: boolean; status?: number; stale?: boolean; error?: string }> = [];
    const CHUNK = 200;
    for (let i = 0; i < tokens.length; i += CHUNK) {
      const slice = tokens.slice(i, i + CHUNK);
      const r = await Promise.all(slice.map(async (t) => {
        try {
          const resp = await fetch(endpoint, {
            method: 'POST',
            headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message: {
                token: t,
                notification: { title: opts.title || 'Plajah', body: opts.body || '' },
                webpush: {
                  notification: { icon: opts.icon || 'https://plajah.com/icons/icon-192.png' },
                  fcm_options: { link: clickUrl },
                },
                data,
                android: androidBlock,
              },
            }),
          });
          if (resp.ok) return { ok: true };
          const err = await resp.text();
          return { ok: false, status: resp.status, stale: /UNREGISTERED|NOT_FOUND|InvalidRegistration/i.test(err), error: err.slice(0, 200) };
        } catch (e: any) {
          return { ok: false, error: e.message };
        }
      }));
      results.push(...r);
    }
    return { configured: true, sent: results.filter(x => x.ok).length, total: tokens.length, results };
  }

  // User-to-user push. Was an open relay (no auth, caller supplied raw FCM tokens + any
  // sender name) — tokens sit on the public users doc, so anyone could phish every device.
  // Now: signed-in callers name a recipient uid (or `self` for the test push); the server
  // reads that user's tokens + prefs itself and stamps the REAL sender id. Per-uid limited.
  const pushLimiter = rateLimit({
    windowMs: 60 * 1000, max: 40, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req: any) => `push:${req.uid || req.ip}`,
    message: { error: 'Too many notifications, slow down' },
  });
  const PUSH_CATEGORIES = new Set(['messages', 'social', 'content', 'system']);
  app.post('/api/push', express.json(), authMiddleware, pushLimiter, async (req: any, res) => {
    const { toUid, self, channelId, threadId, mention, notificationId } = req.body || {};
    let { title, body, link, icon, targetId, type } = req.body || {};
    const recipient = self === true ? req.uid : (typeof toUid === 'string' ? toUid : '');
    if (!recipient || !/^[A-Za-z0-9_-]{6,128}$/.test(recipient)) return res.status(400).json({ error: 'toUid required' });
    if (req.isAnonymous && recipient !== req.uid) return res.status(403).json({ error: 'A registered account is required', code: 'ANONYMOUS_NOT_ALLOWED' });

    const user = await firestoreGetDeep('users', recipient);
    if (!user) return res.json({ sent: 0, total: 0 });
    const category = PUSH_CATEGORIES.has(channelId) ? channelId : 'system';
    if (recipient !== req.uid) {
      // A recipient who blocked the sender never hears from them.
      if (Array.isArray(user.blockedUsers) && user.blockedUsers.includes(req.uid)) return res.json({ sent: 0, total: 0 });
      // The push must be the in-app notification this sender wrote for this recipient, and it says what that says.
      const notif = typeof notificationId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(notificationId) ? await firestoreRead('notifications', notificationId) : null;
      if (!pushMatchesNotification(notif, recipient, req.uid)) return res.status(403).json({ error: 'No matching notification', code: 'NO_NOTIFICATION' });
      title = notif!.title; body = notif!.message; link = notif!.link; targetId = notif!.targetId; type = notif!.type; icon = undefined;
      // A sender writes the notification too, so one person can't spam another, or everyone, through this route.
      if (await bumpQuota('pushPair', `${req.uid}|${recipient}`, PUSH_PAIR_DAILY_LIMIT) || await bumpQuota('pushFrom', req.uid, PUSH_SENDER_DAILY_LIMIT)) {
        return res.json({ sent: 0, total: 0, limited: true });
      }
      // Email is its own channel with its own prefs (unread delay / digests) — decided server-side,
      // independent of push prefs and of whether the recipient has a device registered.
      if (!req.isAnonymous) {
        dispatchEmailNotification({
          toUid: recipient, fromUid: req.uid, type: typeof type === 'string' ? type : undefined,
          title: typeof title === 'string' ? title : undefined, body: typeof body === 'string' ? body : undefined,
          targetId: typeof targetId === 'string' ? targetId.slice(0, 200) : undefined,
          threadId: typeof threadId === 'string' ? threadId.slice(0, 200) : undefined,
          notificationId: typeof notificationId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(notificationId) ? notificationId : undefined,
        }).catch(() => {});
      }
      const prefs = (user.notificationPrefs || {}) as Record<string, boolean>;
      if (prefs.push === false || prefs[category] === false) return res.json({ sent: 0, total: 0, muted: true });
      // Chat: a muted room stays silent (an @mention still gets through) and quiet hours silence
      // every chat push. The in-app inbox entry was already written by the client.
      if (type === 'MESSAGE' && typeof targetId === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(targetId)) {
        const [roomPrefs, quietHours] = await Promise.all([
          firestoreGetDeep(`users/${recipient}/chat_prefs`, targetId),
          firestoreGetDeep(`users/${recipient}/chat_settings`, 'quiet_hours'),
        ]);
        if (!shouldPushChatMessage({ prefs: roomPrefs as any, quietHours: quietHours as any, mention: mention === true })) {
          return res.json({ sent: 0, total: 0, muted: true });
        }
      }
    }
    const privateProfile = await firestoreGetDeep(`users/${recipient}/private`, 'profile');
    const targets = deviceTokens(user, privateProfile).slice(0, 20);
    if (!targets.length) return res.json({ sent: 0, total: 0 });

    const clip = (v: any, n: number) => (v == null ? undefined : String(v).slice(0, n));
    // Sender identity is read here, never taken from the caller.
    const sender = recipient === req.uid ? user : await firestoreGetDeep('users', req.uid);
    const senderName = sender?.displayName || sender?.artistName;
    const senderPhoto = sender?.photoURL || sender?.photoUrl;
    if (!isInternalPushLink(link)) link = undefined;
    const data: Record<string, string> = { senderId: req.uid };
    if (targetId) data.targetId = clip(targetId, 200)!;
    if (type) data.type = clip(type, 40)!;
    if (senderName) data.senderName = clip(senderName, 80)!;
    if (senderPhoto && /^https:\/\//.test(String(senderPhoto))) data.senderPhoto = clip(senderPhoto, 500)!;

    const out = await sendFcmMulticast(targets, {
      title: clip(title, 120), body: clip(body, 400), link: clip(link, 300), icon, channelId: category, data,
    });
    if (!out.configured) return res.status(503).json({ error: 'Push not configured — set GOOGLE_SERVICE_ACCOUNT_JSON' });
    // Server prunes dead tokens itself (a caller can't write someone else's users doc).
    const stale = targets.filter((_, i) => (out.results as any[])?.[i]?.stale);
    if (stale.length) {
      const keep = deviceTokens(privateProfile).filter((t: string) => !stale.includes(t));
      firestorePatchDeep(`users/${recipient}/private`, 'profile', { fcmTokens: keep }).catch(() => {});
      if (Array.isArray(user.fcmTokens)) firestorePatchDeep('users', recipient, { fcmTokens: user.fcmTokens.filter((t: string) => !stale.includes(t)) }).catch(() => {});
    }
    res.json({ sent: out.sent, total: out.total });
  });

  // Admin broadcast — push to ONE user (by uid) or to ALL users. Firebase ID token +
  // admin check required. Reuses the same FCM multicast + channel routing as /api/push.
  app.post('/api/push/admin', express.json(), authMiddleware, async (req: any, res) => {
    if (!(await isPlatformAdminReq(req))) return res.status(403).json({ error: 'Admin access required' });

    const { mode, uid, title, body, link, channels } = req.body || {};
    if (!title || !body) return res.status(400).json({ error: 'title and body are required' });
    // Platform notifications: choose any of push / in-app / email (default push only, as before).
    const ch = { push: channels?.push !== false, inApp: channels?.inApp === true, email: channels?.email === true };

    let tokens: string[] = [];
    let recipients = 0;
    let uids: string[] = [];
    if (mode === 'all') {
      const users = await queryFirebase('users', [], 5000);
      recipients = users.length;
      for (let i = 0; i < users.length; i += 50) {
        const page = users.slice(i, i + 50);
        const privs = await Promise.all(page.map((u: any) => firestoreGetDeep(`users/${u.id}/private`, 'profile')));
        page.forEach((u: any, j: number) => tokens.push(...deviceTokens(u, privs[j])));
      }
    } else {
      if (!uid) return res.status(400).json({ error: 'uid is required for single-user mode' });
      uids = [String(uid)];
      const u = decodeFirestoreFields(((await fetchFirebaseDoc('users', String(uid))) || {}).fields || {});
      if (u) recipients = 1;
      tokens.push(...deviceTokens(u, await firestoreGetDeep(`users/${String(uid)}/private`, 'profile')));
    }
    tokens = Array.from(new Set(tokens.filter(Boolean)));
    uids = Array.from(new Set(uids.filter(x => /^[A-Za-z0-9_-]{6,128}$/.test(x))));
    const safeTitle = String(title).slice(0, 120), safeBody = String(body).slice(0, 2000);

    // In-app + email fan out in the background so a 5k-user broadcast doesn't hold the request.
    if (ch.inApp || ch.email) {
      (async () => {
        if (mode === 'all') uids = await listAllUserIds(5000);
        for (let i = 0; i < uids.length; i += 10) {
          await Promise.all(uids.slice(i, i + 10).map(async (to) => {
            const notificationId = ch.inApp
              ? await createServerNotification(to, { title: safeTitle, message: safeBody, link: String(link || 'FEED') }).catch(() => undefined)
              : undefined;
            if (ch.email) await dispatchEmailNotification({ toUid: to, type: 'PLATFORM', title: safeTitle, body: safeBody, notificationId }).catch(() => {});
          }));
        }
      })().catch(e => console.warn('[push/admin] fan-out', e?.message));
    }

    let push = { sent: 0, total: 0 };
    if (ch.push && tokens.length) {
      const out = await sendFcmMulticast(tokens, { title: safeTitle, body: safeBody, link: link || 'FEED', channelId: 'system', data: { type: 'SYSTEM', senderName: 'Plajah' } });
      if (!out.configured && !ch.inApp && !ch.email) return res.status(503).json({ error: 'Push not configured — set GOOGLE_SERVICE_ACCOUNT_JSON' });
      push = { sent: out.sent, total: out.total };
    }
    const fanout = mode === 'all' ? recipients : uids.length;
    res.json({ ...push, recipients, devices: tokens.length, inAppQueued: ch.inApp ? fanout : 0, emailQueued: ch.email ? fanout : 0 });
  });

  // Admin display-name resync — re-writes every denormalized copy of a user's display name
  // ACROSS ALL content, using the service account (bypasses security rules). This is the
  // server-side complement to the client `propagateDisplayName`: it reaches (a) comment
  // subcollections (collection-group scan the client can't do), and (b) ANY user's content,
  // not just the caller's own. Requires an admin Firebase ID token.
  app.post('/api/admin/resync-display-name', express.json(), authMiddleware, async (req: any, res: any) => {
    const isAdmin = await isPlatformAdminReq(req);

    const targetUid = String((req.body || {}).uid || '').trim();
    const newName = String((req.body || {}).newName || '').trim();
    if (!targetUid || !newName) return res.status(400).json({ error: 'uid and newName are required' });
    // Admins may resync anyone; a normal user may resync only their OWN name everywhere.
    if (!isAdmin && targetUid !== req.uid) return res.status(403).json({ error: 'You can only re-sync your own display name' });

    const token = await getGoogleAccessToken();
    if (!token) return res.status(503).json({ error: 'GOOGLE_SERVICE_ACCOUNT_JSON not configured' });
    const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const projectId = 'gen-lang-client-0665118474';
    const dbId = 'plajah-prod';
    const FS = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents`;

    // Decode a Firestore REST value/field map into plain JS.
    const dVal = (v: any): any => {
      if (v == null) return undefined;
      if ('stringValue' in v) return v.stringValue;
      if ('integerValue' in v) return Number(v.integerValue);
      if ('booleanValue' in v) return v.booleanValue;
      if ('nullValue' in v) return null;
      return undefined;
    };
    const dFields = (f: Record<string, any>): any => { const o: any = {}; for (const k of Object.keys(f || {})) o[k] = dVal(f[k]); return o; };

    // USER-IDENTITY name copies only — NEVER artist/persona (album/track/video artist), alias, or org
    // names. Mirrors the client DISPLAY_NAME_SYNC_TARGETS, plus the comment/review collection-groups.
    const TOP: Array<{ col: string; uid: string; names: string[]; skipOrg?: boolean; skipAnon?: boolean }> = [
      { col: 'posts', uid: 'authorId', names: ['authorName'], skipOrg: true },
      { col: 'feed', uid: 'authorId', names: ['authorName'], skipOrg: true },
      { col: 'articles', uid: 'authorId', names: ['authorName'] },
      { col: 'video_playlists', uid: 'ownerId', names: ['ownerName'] },
      { col: 'communityPlaylists', uid: 'ownerId', names: ['authorName'] },
      { col: 'clubPosts', uid: 'authorId', names: ['authorName'] },
      { col: 'clubGallery', uid: 'uploaderId', names: ['uploaderName'] },
      { col: 'clubChat', uid: 'senderId', names: ['senderName'] },
      { col: 'clubMemberships', uid: 'userId', names: ['displayName'] },
      { col: 'orgMemberships', uid: 'userId', names: ['displayName'] },
      { col: 'liveTalks', uid: 'hostId', names: ['hostName'] },
      { col: 'parties', uid: 'hostId', names: ['hostName'] },
      { col: 'rooms', uid: 'hostId', names: ['hostName'] },
      { col: 'live_feeds', uid: 'ownerId', names: ['ownerName'] },
      { col: 'ppv_events', uid: 'ownerId', names: ['ownerName'] },
      { col: 'classrooms', uid: 'ownerId', names: ['ownerName'] },
      { col: 'churchPrayers', uid: 'authorId', names: ['authorName'], skipAnon: true },
    ];
    // Collection-group scans (allDescendants) — comment subcollections + app reviews. Field names per
    // writer: posts/clubPosts comments store author+authorName (authorId); video comments userName
    // (userId); generic album/article/track comments author (uid); reviews userName (userId).
    const CG: Array<{ col: string; uid: string; names: string[] }> = [
      { col: 'comments', uid: 'authorId', names: ['author', 'authorName'] },
      { col: 'comments', uid: 'userId', names: ['userName'] },
      { col: 'comments', uid: 'uid', names: ['author'] },
      { col: 'reviews', uid: 'userId', names: ['userName'] },
    ];

    const PAGE = 300;
    const patch = async (name: string, fields: string[]) => {
      const masks = fields.map(f => `updateMask.fieldPaths=${encodeURIComponent(f)}`).join('&');
      const body = { fields: Object.fromEntries(fields.map(f => [f, { stringValue: newName }])) };
      await fetch(`https://firestore.googleapis.com/v1/${name}?${masks}`, { method: 'PATCH', headers: authHeaders, body: JSON.stringify(body) });
    };
    const scan = async (col: string, uidField: string, names: string[], allDescendants: boolean, opts?: { skipOrg?: boolean; skipAnon?: boolean }) => {
      let updated = 0, capped = false;
      const queryBody = {
        structuredQuery: {
          from: [{ collectionId: col, allDescendants }],
          where: { fieldFilter: { field: { fieldPath: uidField }, op: 'EQUAL', value: { stringValue: targetUid } } },
          limit: PAGE,
        },
      };
      const qRes = await fetch(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbIdFor(col)}/documents:runQuery`, { method: 'POST', headers: authHeaders, body: JSON.stringify(queryBody) });
      if (!qRes.ok) throw new Error(`${col} query ${qRes.status}: ${(await qRes.text()).slice(0, 160)}`);
      const rows: any[] = await qRes.json();
      const docs = rows.filter(r => r.document).map(r => r.document);
      if (docs.length >= PAGE) capped = true;
      for (const d of docs) {
        const data = dFields(d.fields ?? {});
        if (opts?.skipOrg && data.authorOrgId) continue;
        if (opts?.skipAnon && data.isAnonymous === true) continue;
        const changed = names.filter(n => data[n] !== undefined && data[n] !== newName);
        if (!changed.length) continue;
        await patch(d.name, changed);
        updated++;
      }
      return { updated, capped };
    };

    const result: any = { uid: targetUid, newName, updated: {}, total: 0, capped: [], errors: [] };
    // Canonical user doc first (service account can write any user).
    try { await patch(`${FS}/users/${targetUid}`, ['displayName']); } catch (e: any) { result.errors.push(`users: ${e?.message || e}`); }

    for (const t of TOP) {
      try {
        const r = await scan(t.col, t.uid, t.names, false, { skipOrg: t.skipOrg, skipAnon: t.skipAnon });
        if (r.updated) { result.updated[t.col] = (result.updated[t.col] || 0) + r.updated; result.total += r.updated; }
        if (r.capped) result.capped.push(t.col);
      } catch (e: any) { result.errors.push(`${t.col}: ${e?.message || e}`); }
    }
    for (const t of CG) {
      try {
        const r = await scan(t.col, t.uid, t.names, true);
        if (r.updated) { const key = `${t.col}[${t.uid}]`; result.updated[key] = r.updated; result.total += r.updated; }
        if (r.capped) result.capped.push(`${t.col}[${t.uid}]`);
      } catch (e: any) { result.errors.push(`${t.col}[${t.uid}]: ${e?.message || e}`); }
    }

    res.json(result);
  });

  // ── Philips Hue OAuth ─────────────────────────────────────────────────────
  // Step 1: redirect user to Hue login page
  app.get('/api/hue/auth', (req: any, res: any) => {
    const clientId  = process.env.HUE_CLIENT_ID;
    const redirectUri = process.env.HUE_REDIRECT_URI;
    if (!clientId || !redirectUri) return res.status(500).send('HUE_CLIENT_ID / HUE_REDIRECT_URI not configured');
    // Signed, not a cookie: Firebase Hosting strips cookies before they reach this server.
    const state = signConnectState(process.env.HUE_CLIENT_SECRET || '', 'hue', 'hue', Date.now() + 10 * 60_000);
    const url = new URL('https://api.meethue.com/oauth2/auth');
    url.searchParams.set('clientid', clientId);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('state', state);
    url.searchParams.set('appid', clientId);
    url.searchParams.set('deviceid', 'plajah-server');
    url.searchParams.set('devicename', 'Plajah');
    res.redirect(url.toString());
  });

  // Step 2: Hue redirects back here with ?code=… — exchange for access token
  app.get('/api/hue/callback', async (req: any, res: any) => {
    const { code, state } = req.query;
    if (!code) return res.status(400).send('Missing code');
    if (!verifyConnectState(process.env.HUE_CLIENT_SECRET || '', state, 'hue', 'hue', Date.now())) return res.status(400).send('That Hue sign-in expired. Start again from Plajah.');
    const clientId     = process.env.HUE_CLIENT_ID!;
    const clientSecret = process.env.HUE_CLIENT_SECRET!;
    const redirectUri  = process.env.HUE_REDIRECT_URI!;
    try {
      const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
      const tokenRes = await fetch('https://api.meethue.com/oauth2/token', {
        method: 'POST',
        headers: { 'Authorization': `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code: String(code), grant_type: 'authorization_code', redirect_uri: redirectUri }).toString(),
      });
      if (!tokenRes.ok) {
        const err = await tokenRes.text();
        return res.status(502).send(`Hue token error: ${err}`);
      }
      const { access_token, refresh_token } = await tokenRes.json() as any;
      // Return a tiny page that posts the token back to the opener and closes itself
      res.send(`<!DOCTYPE html><html><body><script>
        try { window.opener.postMessage({ type:'hue-auth', accessToken:${JSON.stringify(access_token)}, refreshToken:${JSON.stringify(refresh_token)} }, window.location.origin); }
        catch(e) {}
        window.close();
      </script><p>Hue connected! You can close this window.</p></body></html>`);
    } catch (e: any) {
      res.status(500).send(`OAuth error: ${e.message}`);
    }
  });

  // ── Nanoleaf LAN Discovery (SSDP) ─────────────────────────────────────────
  // Sends an SSDP M-SEARCH multicast to find Nanoleaf panels on the local network.
  app.get('/api/nanoleaf/discover', requireLan, async (_req: any, res: any) => {
    const devices: { ip: string; port: number; name: string; model: string }[] = [];
    const SSDP_ADDR = '239.255.255.250';
    const SSDP_PORT = 1900;
    const search = [
      'M-SEARCH * HTTP/1.1',
      `HOST: ${SSDP_ADDR}:${SSDP_PORT}`,
      'MAN: "ssdp:discover"',
      'MX: 3',
      'ST: nanoleaf_aurora:light',
      '', '',
    ].join('\r\n');
    const search2 = search.replace('nanoleaf_aurora:light', 'nanoleaf:nl-lightpanels');

    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const seen = new Set<string>();

    sock.on('message', (msg: Buffer) => {
      const text = msg.toString();
      const locMatch = text.match(/LOCATION:\s*(http:\/\/[^\r\n]+)/i);
      if (!locMatch) return;
      try {
        const u = new URL(locMatch[1]);
        const ip = u.hostname;
        const port = parseInt(u.port) || 16021;
        const key = `${ip}:${port}`;
        if (seen.has(key)) return;
        seen.add(key);
        const nameMatch = text.match(/nl-devicename:\s*([^\r\n]+)/i);
        const modelMatch = text.match(/nl-deviceid:\s*([^\r\n]+)/i) || text.match(/SERVER:\s*([^\r\n]+)/i);
        devices.push({ ip, port, name: nameMatch?.[1]?.trim() || 'Nanoleaf', model: modelMatch?.[1]?.trim() || '' });
      } catch {}
    });

    sock.bind(() => {
      sock.addMembership(SSDP_ADDR);
      const buf1 = Buffer.from(search);
      const buf2 = Buffer.from(search2);
      sock.send(buf1, 0, buf1.length, SSDP_PORT, SSDP_ADDR);
      sock.send(buf2, 0, buf2.length, SSDP_PORT, SSDP_ADDR);
      // Send again after a short delay for reliability
      setTimeout(() => {
        sock.send(buf1, 0, buf1.length, SSDP_PORT, SSDP_ADDR);
        sock.send(buf2, 0, buf2.length, SSDP_PORT, SSDP_ADDR);
      }, 500);
    });

    // Wait 4 seconds for responses, then close and return results
    setTimeout(() => {
      try { sock.close(); } catch {}
      res.json({ devices });
    }, 4000);
  });

  // ── Nanoleaf Pairing Proxy ────────────────────────────────────────────────
  // Proxies the POST to the Nanoleaf's local API to generate an auth token.
  // User must hold the power button on the device for this to succeed.
  app.post('/api/nanoleaf/pair', requireLan, express.json(), async (req: any, res: any) => {
    const { ip, port } = req.body || {};
    if (!isPrivateLanIp(ip)) return res.status(400).json({ error: 'A local network address is required' });
    const p = parseInt(port) || 16021;
    if (p < 1 || p > 65535) return res.status(400).json({ error: 'Invalid port' });
    try {
      const resp = await fetch(`http://${ip}:${p}/api/v1/new`, { method: 'POST', signal: AbortSignal.timeout(5000) });
      if (!resp.ok) return res.status(resp.status).json({ error: 'Pairing failed — hold power button and try again' });
      const data = await resp.json() as any;
      res.json({ token: data.auth_token });
    } catch (e: any) {
      res.status(500).json({ error: 'Could not reach Nanoleaf — check IP and network' });
    }
  });

  // ── Govee LAN Discovery (UDP multicast) ───────────────────────────────────
  // Scans for Govee devices on the local network via their LAN protocol.
  app.get('/api/govee/discover', requireLan, async (_req: any, res: any) => {
    const devices: { ip: string; device: string; model: string; name: string }[] = [];
    const GOVEE_MULTI = '239.255.255.250';
    const GOVEE_PORT = 4001;
    const GOVEE_LISTEN = 4002;
    const scanMsg = JSON.stringify({ msg: { cmd: 'scan', data: { account_topic: 'reserve' } } });

    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const seen = new Set<string>();

    sock.on('message', (msg: Buffer) => {
      try {
        const data = JSON.parse(msg.toString());
        if (data?.msg?.cmd === 'scan' && data?.msg?.data) {
          const d = data.msg.data;
          const key = d.device || d.ip;
          if (seen.has(key)) return;
          seen.add(key);
          devices.push({
            ip: d.ip || '',
            device: d.device || '',
            model: d.sku || d.model || '',
            name: d.deviceName || d.sku || 'Govee Device',
          });
        }
      } catch {}
    });

    try {
      sock.bind(GOVEE_LISTEN, () => {
        try { sock.addMembership(GOVEE_MULTI); } catch {}
        const buf = Buffer.from(scanMsg);
        sock.send(buf, 0, buf.length, GOVEE_PORT, GOVEE_MULTI);
        setTimeout(() => sock.send(buf, 0, buf.length, GOVEE_PORT, GOVEE_MULTI), 500);
      });
    } catch {
      // Port might be in use — try without explicit bind
      sock.bind(() => {
        const buf = Buffer.from(scanMsg);
        sock.send(buf, 0, buf.length, GOVEE_PORT, GOVEE_MULTI);
      });
    }

    setTimeout(() => {
      try { sock.close(); } catch {}
      res.json({ devices });
    }, 4000);
  });

  // ── Govee LAN Control Proxy ───────────────────────────────────────────────
  // Sends UDP commands to Govee devices on the LAN (no API key needed).
  app.post('/api/govee/lan-control', requireLan, express.json(), async (req: any, res: any) => {
    const { ip, cmd } = req.body || {};
    if (!cmd || !isPrivateLanIp(ip)) return res.status(400).json({ error: 'A local network address and cmd are required' });
    const msg = JSON.stringify({ msg: cmd });
    const sock = dgram.createSocket('udp4');
    const buf = Buffer.from(msg);
    sock.send(buf, 0, buf.length, 4003, ip, (err) => {
      sock.close();
      if (err) return res.status(500).json({ error: 'Send failed' });
      res.json({ ok: true });
    });
  });

  // ── Smart Lighting Proxy ──────────────────────────────────────────────────
  // Forwards requests to cloud light APIs (Hue Remote, Govee) and local devices.
  // The body is wrapped: { targetMethod, body } so we can use POST for all verbs.
  app.post('/api/lights/proxy', express.json(), async (req: any, res: any) => {
    const { url: targetUrl, method: qMethod } = req.query;
    const goveeKey = req.headers['x-govee-key']; const hueToken = req.headers['x-hue-token'];
    if (!targetUrl) return res.status(400).json({ error: 'url required' });
    let parsed: URL;
    try { parsed = validateLightsProxyUrl(targetUrl as string); }
    catch (e: any) { return res.status(400).json({ error: e.message }); }
    const method = (req.body?.targetMethod || qMethod || 'GET').toUpperCase();
    const bodyPayload = req.body?.body;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (goveeKey) headers['Govee-API-Key'] = goveeKey as string;
    if (hueToken) headers['Authorization'] = `Bearer ${hueToken}`;
    try {
      const upstream = await safeOutboundFetch(parsed, {
        method,
        headers,
        body: bodyPayload && method !== 'GET' ? JSON.stringify(bodyPayload) : undefined,
      });
      const data = await upstream.json().catch(() => null);
      res.status(upstream.status).json(data ?? {});
    } catch (e: any) {
      res.status(500).json({ error: 'Proxy request failed' });
    }
  });

  // Also accept GET for read-only calls
  app.get('/api/lights/proxy', express.json(), async (req: any, res: any) => {
    const { url: targetUrl } = req.query;
    const goveeKey = req.headers['x-govee-key']; const hueToken = req.headers['x-hue-token'];
    if (!targetUrl) return res.status(400).json({ error: 'url required' });
    let parsed: URL;
    try { parsed = validateLightsProxyUrl(targetUrl as string); }
    catch (e: any) { return res.status(400).json({ error: e.message }); }
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (goveeKey) headers['Govee-API-Key'] = goveeKey as string;
    if (hueToken) headers['Authorization'] = `Bearer ${hueToken}`;
    try {
      const upstream = await safeOutboundFetch(parsed, { headers });
      const data = await upstream.json().catch(() => null);
      res.status(upstream.status).json(data ?? {});
    } catch (e: any) {
      res.status(500).json({ error: 'Proxy request failed' });
    }
  });

  // Alexa stream resolver — looks up Firestore to find a track URL by artist/album
  app.get('/api/alexa/stream', async (req: any, res: any) => {
    const { artist, album } = req.query;
    // Search Firestore for matching album/artist
    const projectId = 'gen-lang-client-0665118474';
    const dbId = 'plajah-prod';
    try {
      const searchUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents:runQuery`;
      const field = album ? 'title' : 'artist';
      const value = String(album || artist || '');
      const body = { structuredQuery: { from: [{ collectionId: 'albums' }], where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: value } } }, limit: 1 } };
      const r = await fetch(searchUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const results = await r.json();
      const doc = Array.isArray(results) ? results.find((d: any) => d.document) : null;
      const albumFields = doc?.document?.fields;
      // Same bar as the voice index: nothing unpublished, intimate or locker-only leaves through a public route.
      const hiddenAlbum = albumFields?.isPublic?.booleanValue === false || albumFields?.isPrivate?.booleanValue === true || albumFields?.isIntimateOnly?.booleanValue === true;
      const tracks = hiddenAlbum ? [] : (albumFields?.tracks?.arrayValue?.values || []).filter((t: any) => {
        const tf = t?.mapValue?.fields;
        return !(tf?.isPrivate?.booleanValue || tf?.isLockerOnly?.booleanValue || tf?.isIntimateOnly?.booleanValue);
      });
      const firstTrackUrl = tracks[0]?.mapValue?.fields?.url?.stringValue;
      if (firstTrackUrl) {
        res.redirect(302, firstTrackUrl);
      } else {
        res.status(404).json({ error: 'Track not found' });
      }
    } catch (e: any) { res.status(500).json({ error: e.message }); }
  });

  // ── Google Home / Assistant Webhook ───────────────────────────────────────
  // Point your Dialogflow / Actions on Google webhook at /api/google-home.
  // Intents to create: PlayArtist, PlayAlbum, PlayRadio, Pause, Default Fallback.
  app.post('/api/google-home', express.json(), async (req: any, res: any) => {
    const { queryResult } = req.body || {};
    if (!queryResult) return res.status(400).json({ error: 'Invalid webhook' });

    const intent = queryResult.intent?.displayName || '';
    const params = queryResult.parameters || {};

    const reply = (text: string, ssml?: string) => res.json({
      fulfillmentText: text,
      fulfillmentMessages: [{ text: { text: [text] } }],
      ...(ssml ? { payload: { google: { expectUserResponse: false, richResponse: { items: [{ simpleResponse: { ssml } }] } } } } : {}),
    });

    try {
      if (intent === 'PlayArtist' || intent === 'play artist') {
        const artist = params.artist || params['music-artist'] || '';
        if (!artist) return reply("Which artist would you like on Plajah?");
        return reply(`Playing ${artist} on Plajah.`, `<speak>Starting ${artist} on Plajah right now.</speak>`);
      }
      if (intent === 'PlayAlbum' || intent === 'play album') {
        const album = params.album || params['music-album'] || '';
        if (!album) return reply("Which album would you like?");
        return reply(`Playing ${album} on Plajah.`, `<speak>Playing ${album} on Plajah.</speak>`);
      }
      if (intent === 'PlayRadio' || intent === 'play radio') {
        const station = params.station || 'top tracks';
        return reply(`Playing ${station} radio on Plajah.`);
      }
      if (intent === 'Pause') return reply('Pausing Plajah.');
      if (intent === 'Resume') return reply('Resuming Plajah.');
      reply("You can ask me to play an artist, album, or radio station on Plajah.");
    } catch (e: any) { res.status(500).json({ error: e.message }); }
  });

  // oEmbed endpoint — lets Slack, Notion, Mastodon, and other rich-preview platforms embed Plajah links
  app.get('/oembed', async (req, res) => {
    const { url: pageUrl, format = 'json' } = req.query as any;
    if (!pageUrl) return res.status(400).json({ error: 'url required' });

    let type = '', id = '', track = '';
    try {
      const parsed = new URL(pageUrl);
      type = parsed.searchParams.get('type') || '';
      id = parsed.searchParams.get('id') || '';
      track = parsed.searchParams.get('track') || '';
    } catch { return res.status(400).json({ error: 'invalid url' }); }

    if (!type || !id) return res.status(404).json({ error: 'not found' });

    // Reello clips live in `videos` too; movies are video-type docs in `albums` (fall back to `videos`).
    const isVideoType = type === 'video' || type === 'reello';
    let collection = isVideoType ? 'videos' : type === 'album' ? 'albums' : '';
    if (!collection) return res.status(404).json({ error: 'not found' });

    const dbData = await fetchFirebaseDoc(collection, id);
    if (!dbData?.fields) return res.status(404).json({ error: 'not found' });
    if (collection === 'videos' && isFutureRelease({
      isScheduled: dbData.fields?.isScheduled?.booleanValue === true, isPremiere: dbData.fields?.isPremiere?.booleanValue === true,
      releaseDate: dbData.fields?.releaseDate?.integerValue ?? dbData.fields?.releaseDate?.doubleValue,
    })) return res.status(404).json({ error: 'not found' });

    const host = req.get('host') || 'plajah.com';
    const title = dbData.fields?.title?.stringValue || 'Plajah';
    const muxId = dbData.fields?.muxPlaybackId?.stringValue || '';
    const cover = dbData.fields?.coverImage?.stringValue || dbData.fields?.coverImageUrl?.stringValue || dbData.fields?.thumbnailUrl?.stringValue
      || (muxId ? `https://image.mux.com/${muxId}/thumbnail.jpg?width=1200&height=630&fit_mode=smartcrop&time=5` : '');
    const embedUrl = `https://${host}/embed?type=${type}&id=${id}${track ? `&track=${track}` : ''}`;
    const safeTitle = htmlEscape(title);
    const safeHost = htmlEscape(host);
    const safeCover = htmlEscape(cover);
    const safeEmbedUrl = htmlEscape(embedUrl);

    const response = {
      version: '1.0',
      type: type === 'album' ? 'rich' : 'video',
      title,
      author_name: dbData.fields?.channelName?.stringValue || dbData.fields?.creatorName?.stringValue || dbData.fields?.artist?.stringValue || undefined,
      provider_name: 'Plajah',
      provider_url: `https://${host}`,
      thumbnail_url: cover,
      thumbnail_width: 1200,
      thumbnail_height: 630,
      html: `<iframe src="${safeEmbedUrl}" width="560" height="315" style="border:none;border-radius:12px;" allow="autoplay; encrypted-media" allowfullscreen></iframe>`,
      width: 560,
      height: 315,
    };

    if (format === 'xml') {
      res.set('Content-Type', 'text/xml');
      return res.send(`<?xml version="1.0" encoding="utf-8"?><oembed>${Object.entries(response).map(([k, v]) => `<${k}>${xmlEscape(String(v))}</${k}>`).join('')}</oembed>`);
    }
    res.json(response);
  });

  app.get('/embed', async (req, res) => {
    // This is a PUBLIC embeddable player — it must be iframe-able cross-origin (X/Facebook/
    // LinkedIn player cards, partner embeds). Helmet sets X-Frame-Options: SAMEORIGIN globally,
    // which blocks that, so override it here with a permissive frame-ancestors CSP.
    res.removeHeader('X-Frame-Options');
    res.setHeader('Content-Security-Policy', "frame-ancestors *");
    const { type, id, track } = req.query;
    if (!type || !id) return res.status(404).send('Not Found');

    let collection = '';
    if (type === 'video' || type === 'reello') collection = 'videos';
    if (type === 'album') collection = 'albums';
    if (type === 'feed') collection = 'global_posts';
    
    if (!collection) return res.status(404).send('Not Found');

    const dbData = await fetchFirebaseDoc(collection, id as string);
    if (!dbData || !dbData.fields) return res.status(404).send('Not Found');
    if (collection === 'videos' && isFutureRelease({
      isScheduled: dbData.fields?.isScheduled?.booleanValue === true, isPremiere: dbData.fields?.isPremiere?.booleanValue === true,
      releaseDate: dbData.fields?.releaseDate?.integerValue ?? dbData.fields?.releaseDate?.doubleValue,
    })) return res.status(404).send('Not Found');

    // Album embed: ALWAYS render the full player — album art + the whole track list +
    // an audio player — whether or not a specific track was requested. (Previously a
    // share link without a &track= resolved no media and returned "No Media Found",
    // so album/music embeds showed nothing. This is the fix.)
    if (type === 'album') {
      const albumTitle = dbData.fields?.title?.stringValue || 'Album';
      const albumArtist = dbData.fields?.artist?.stringValue || '';
      const cover = dbData.fields?.coverImage?.stringValue || dbData.fields?.coverImageUrl?.stringValue || '';
      const tracksArr = dbData.fields?.tracks?.arrayValue?.values || [];
      const tracks = tracksArr.map((t: any) => {
        const f = t.mapValue?.fields || {};
        const locked = !!f.isPaywalled?.booleanValue;            // don't expose paywalled track URLs
        return {
          title: f.title?.stringValue || 'Untitled',
          artist: f.artist?.stringValue || albumArtist,
          url: locked ? '' : (f.url?.stringValue || ''),
          cover: f.albumCover?.stringValue || cover,
          locked,
        };
      }).filter((t: any) => !!t.title);

      let startIndex = 0;
      if (track) {
        const i = tracksArr.findIndex((t: any) => t.mapValue?.fields?.id?.stringValue === track);
        if (i >= 0) startIndex = i;
      }

      const j = (v: any) => JSON.stringify(v).replace(/</g, '\\u003c');  // safe to embed in <script>
      const safeAlbumTitle = htmlEscape(albumTitle);
      const safeAlbumArtist = htmlEscape(albumArtist);
      const safeCover = htmlEscape(cover);

      return res.send(`<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${safeAlbumTitle}</title>
<style>
*{box-sizing:border-box;}html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#0a0a0a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#fff;}
.wrap{position:relative;width:100%;height:100%;display:flex;}
.bg{position:absolute;inset:0;background-size:cover;background-position:center;opacity:.22;filter:blur(46px);transform:scale(1.15);}
.scrim{position:absolute;inset:0;background:linear-gradient(120deg,rgba(0,0,0,.92),rgba(0,0,0,.6));}
.left{position:relative;z-index:1;flex:0 0 44%;max-width:260px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:11px;padding:18px;}
.art{width:128px;height:128px;border-radius:14px;object-fit:cover;box-shadow:0 18px 50px rgba(0,0,0,.6);background:#222;}
.meta{text-align:center;max-width:100%;}
.kicker{margin:0 0 3px;font-size:9px;font-weight:800;letter-spacing:2.5px;text-transform:uppercase;color:#ff8c00;}
.title{margin:0;font-size:15px;font-weight:900;letter-spacing:-.3px;line-height:1.15;}
.artist{margin:2px 0 0;font-size:12px;color:#bbb;}
audio{width:100%;margin-top:2px;accent-color:#ff8c00;height:34px;}
.right{position:relative;z-index:1;flex:1;overflow-y:auto;padding:12px 10px;border-left:1px solid rgba(255,255,255,.08);}
.row{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:9px;cursor:pointer;transition:background .15s;}
.row:hover{background:rgba(255,255,255,.07);}.row.active{background:rgba(255,140,0,.16);}
.num{font-size:11px;color:#888;width:18px;text-align:center;flex:0 0 18px;}.row.active .num{color:#ff8c00;}
.tt{flex:1;min-width:0;}.tt b{display:block;font-size:12.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}.tt span{font-size:10.5px;color:#999;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block;}
.lock{font-size:10px;color:#777;}
.empty{padding:18px;color:#888;font-size:12px;}
@media (max-width:430px){.wrap{flex-direction:column;}.left{flex:0 0 auto;max-width:none;flex-direction:row;justify-content:flex-start;gap:12px;padding:12px;}.art{width:64px;height:64px;}.meta{text-align:left;}.right{border-left:none;border-top:1px solid rgba(255,255,255,.08);}}
</style></head>
<body>
  <div class="wrap">
    <div class="bg" id="bg"></div><div class="scrim"></div>
    <div class="left">
      <img class="art" id="art" src="${safeCover}" alt="" onerror="this.style.visibility='hidden'"/>
      <div class="meta"><p class="kicker">Now Playing on Plajah</p><h3 class="title" id="ctitle">${safeAlbumTitle}</h3><p class="artist" id="cartist">${safeAlbumArtist}</p></div>
      <audio id="aud" controls autoplay playsinline></audio>
    </div>
    <div class="right" id="list"></div>
  </div>
  <script>
    var TRACKS=${j(tracks)},START=${startIndex},COVER=${j(cover)},cur=-1;
    var aud=document.getElementById('aud'),list=document.getElementById('list'),bg=document.getElementById('bg'),art=document.getElementById('art'),ct=document.getElementById('ctitle'),ca=document.getElementById('cartist');
    if(COVER)bg.style.backgroundImage="url('"+COVER+"')";
    function esc(s){return String(s||'').replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
    function rows(){if(!TRACKS.length){list.innerHTML='<div class="empty">No tracks in this album yet.</div>';return;}list.innerHTML='';TRACKS.forEach(function(t,i){var r=document.createElement('div');r.className='row'+(i===cur?' active':'');r.innerHTML='<div class="num">'+(t.locked?'\\uD83D\\uDD12':(i+1))+'</div><div class="tt"><b>'+esc(t.title)+'</b><span>'+esc(t.artist)+'</span></div>'+(t.locked?'<div class="lock">Locked</div>':'');r.onclick=function(){if(!t.locked&&t.url)play(i);};list.appendChild(r);});}
    function play(i){var t=TRACKS[i];if(!t||!t.url)return;cur=i;aud.src=t.url;aud.play().catch(function(){});ct.textContent=t.title;ca.textContent=t.artist||'';var c=t.cover||COVER;if(c){art.src=c;art.style.visibility='visible';bg.style.backgroundImage="url('"+c+"')";}rows();}
    aud.addEventListener('ended',function(){for(var k=cur+1;k<TRACKS.length;k++){if(!TRACKS[k].locked&&TRACKS[k].url){play(k);return;}}});
    rows();
    (function(){if(TRACKS[START]&&!TRACKS[START].locked&&TRACKS[START].url){play(START);return;}for(var k=0;k<TRACKS.length;k++){if(!TRACKS[k].locked&&TRACKS[k].url){play(k);return;}}})();
  </script>
</body></html>`);
    }

    let mediaUrl = '';
    let title = '';
    let cover = '';
    let isYoutube = false;

    if (type === 'video' || type === 'reello') {
      mediaUrl = dbData.fields?.url?.stringValue || dbData.fields?.embedUrl?.stringValue || '';
      title = dbData.fields?.title?.stringValue || 'Video';
      cover = dbData.fields?.coverImageUrl?.stringValue || dbData.fields?.thumbnailUrl?.stringValue || '';
      // Mux-hosted videos have no direct `url` — build the HLS playback URL from the playback id.
      const muxPlayback = dbData.fields?.muxPlaybackId?.stringValue;
      if (!mediaUrl && muxPlayback) mediaUrl = `https://stream.mux.com/${muxPlayback}.m3u8`;
      if (!cover && muxPlayback) cover = `https://image.mux.com/${muxPlayback}/thumbnail.jpg?width=1200`;
      if (mediaUrl.includes('youtube.com') || mediaUrl.includes('youtu.be')) isYoutube = true;
    } else if (type === 'feed') {
      mediaUrl = dbData.fields?.videoUrl?.stringValue || '';
      title = 'Video Post';
      cover = dbData.fields?.videoThumbnail?.stringValue || dbData.fields?.imageUrl?.stringValue || '';
      if (mediaUrl.includes('youtube.com') || mediaUrl.includes('youtu.be')) isYoutube = true;
    }

    if (!mediaUrl) return res.status(404).send('No Media Found');

    const isHls = mediaUrl.endsWith('.m3u8') || mediaUrl.includes('stream.mux.com');
    const safeMediaUrl = htmlEscape(mediaUrl);
    const safeCover = htmlEscape(cover);
    const safeTitle = htmlEscape(title);
    let playerHtml = '';
    if (isYoutube) {
        const embedLink = safeYouTubeEmbedUrl(mediaUrl);
        if (!embedLink) return res.status(400).send('Invalid YouTube URL');
        playerHtml = `<iframe src="${htmlEscape(embedLink)}" width="100%" height="100%" style="border:none" allow="autoplay; encrypted-media" allowfullscreen></iframe>`;
    } else if (isHls) {
        // HLS (Mux): native in Safari; hls.js elsewhere. Poster shows immediately for previews.
        playerHtml = `<video id="v" controls playsinline width="100%" height="100%" style="background:black" poster="${safeCover}"></video>
        <script src="https://cdn.jsdelivr.net/npm/hls.js@1.5.13/dist/hls.min.js"></script>
        <script>(function(){var v=document.getElementById('v'),src=${JSON.stringify(mediaUrl)};if(v.canPlayType('application/vnd.apple.mpegurl')){v.src=src;}else if(window.Hls&&window.Hls.isSupported()){var h=new window.Hls();h.loadSource(src);h.attachMedia(v);}else{v.src=src;}})();</script>`;
    } else if (mediaUrl.endsWith('.mp4') || mediaUrl.includes('/videos%2F') || type === 'video' || type === 'reello' || type === 'feed') {
        playerHtml = `<video src="${safeMediaUrl}" controls width="100%" height="100%" style="background:black" poster="${safeCover}"></video>`;
    } else {
        playerHtml = `
        <div style="position:relative;background:#0a0a0a;width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;color:white;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;overflow:hidden;">
          ${cover ? `<img src="${safeCover}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0.25;filter:blur(40px);transform:scale(1.1);" />` : ''}
          <div style="position:absolute;inset:0;background:linear-gradient(to top,rgba(0,0,0,0.9) 0%,rgba(0,0,0,0.5) 60%,rgba(0,0,0,0.3) 100%);"></div>
          <div style="position:relative;z-index:1;display:flex;flex-direction:column;align-items:center;gap:20px;padding:24px;width:100%;max-width:480px;box-sizing:border-box;">
            ${cover ? `<img src="${safeCover}" style="width:140px;height:140px;border-radius:16px;object-fit:cover;box-shadow:0 20px 60px rgba(0,0,0,0.6);" />` : ''}
            <div style="text-align:center;">
              <p style="margin:0 0 4px;font-size:11px;font-weight:800;letter-spacing:3px;text-transform:uppercase;color:#ff8c00;">Now Playing on Plajah</p>
              <h3 style="margin:0;font-size:18px;font-weight:900;text-transform:uppercase;letter-spacing:-0.5px;">${safeTitle}</h3>
            </div>
            <audio src="${safeMediaUrl}" controls autoplay style="width:100%;accent-color:#ff8c00;"></audio>
          </div>
        </div>`;
    }

    res.send(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>${safeTitle}</title>
        <style>body,html{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:black;}</style>
      </head>
      <body>
        ${playerHtml}
      </body>
      </html>
    `);
  });

  // ── Crossover — media conversion / probe / finalize (real ffmpeg) ────────
  // The input arrives as the RAW request body (recipe/name/kind in headers), or
  // an X-Crossover-Url the server fetches; the result streams straight back.
  // Gated by apiLimiter (abuse) + authMiddleware (signed-in users only) — the
  // browser attaches its Firebase ID token via serverEngine. Results stream back;
  // nothing is stored server-side.
  const cxRaw = express.raw({ type: () => true, limit: '3gb' });

  const cxMaterializeInput = async (req: any, fallbackExt: string): Promise<string | { error: string }> => {
    const name = decodeURIComponent(req.header('X-Crossover-Name') || `input.${fallbackExt}`);
    const inExt = (name.split('.').pop() || fallbackExt).toLowerCase();
    const inPath = path.join(os.tmpdir(), `cx_in_${cxRand()}.${inExt}`);
    const url = req.header('X-Crossover-Url');
    if (url) {
      const tmp = await fetchToTmp(url, 'cx');
      if (!tmp) return { error: 'input url fetch failed' };
      try { await fs.rename(tmp, inPath); } catch { await fs.copyFile(tmp, inPath); fs.unlink(tmp).catch(() => {}); }
      return inPath;
    }
    const body = req.body as Buffer;
    if (!body || !body.length) return { error: 'empty request body' };
    await fs.writeFile(inPath, body);
    return inPath;
  };

  app.post('/api/crossover/probe', apiLimiter, authMiddleware, cxRaw, async (req: any, res) => {
    let inPath: string | null = null;
    try {
      const mat = await cxMaterializeInput(req, 'bin');
      if (typeof mat !== 'string') return res.status(400).json({ error: mat.error });
      inPath = mat;
      const { json, err } = await runFfprobe(inPath);
      const probe = ffprobeToProbe(json, err);
      res.json(probe);
    } catch (e: any) {
      res.status(500).json({ error: String(e?.message || e) });
    } finally {
      if (inPath) fs.unlink(inPath).catch(() => {});
    }
  });

  app.post('/api/crossover/convert', apiLimiter, authMiddleware, cxRaw, async (req: any, res) => {
    const kind = (req.header('X-Crossover-Kind') || 'video') as CxKind;
    const name = decodeURIComponent(req.header('X-Crossover-Name') || 'input');
    let recipe: CxRecipe;
    try { recipe = JSON.parse(decodeURIComponent(req.header('X-Crossover-Recipe') || '')); }
    catch { return res.status(400).send('bad or missing X-Crossover-Recipe'); }

    // Free-tier gate: block once the cap is hit (admins/staff bypass).
    const cxUid = req.uid as string;
    const cxUse = await cxUsage(cxUid, await isPlatformAdminReq(req));
    if (!cxUse.isAdmin && cxUse.used >= CX_FREE_LIMIT) {
      return res.status(429).json({ error: 'Free conversion limit reached', limit: CX_FREE_LIMIT, used: cxUse.used });
    }

    const outExt = extFor(recipe, kind);
    const base = (name.replace(/\.[^.]+$/, '') || 'output').replace(/[^\w.\-]+/g, '_');
    const outPath = path.join(os.tmpdir(), `cx_out_${cxRand()}.${outExt}`);
    let inPath: string | null = null;
    const cleanup = () => { for (const p of [inPath, outPath]) if (p) fs.unlink(p).catch(() => {}); };
    try {
      const mat = await cxMaterializeInput(req, 'bin');
      if (typeof mat !== 'string') { cleanup(); return res.status(400).send(mat.error); }
      inPath = mat;
      const args = buildFfmpegArgs(inPath, recipe, outPath, kind);
      const r = await runFfmpeg(args, 5 * 60 * 1000);
      if (!r.ok) { cleanup(); return res.status(422).send(`ffmpeg failed: ${r.err.slice(-600)}`); }
      const outBuf = await fs.readFile(outPath);
      // Count this conversion toward the user's free tier (fire-and-forget).
      if (!cxUse.isAdmin) firestoreWrite('users', cxUid, { crossoverConversions: cxUse.used + 1 }).catch(() => {});
      res.setHeader('Content-Type', CX_MIME[outExt] || 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${base}.${outExt}"`);
      res.setHeader('X-Crossover-Backend', 'server');
      res.send(outBuf);
    } catch (e: any) {
      res.status(500).send(String(e?.message || e));
    } finally {
      cleanup();
    }
  });

  // ── TV device login (QR / pairing code) ──────────────────────────────────────
  //
  // The standard TV sign-in flow: the television shows a short code and a QR pointing at
  // /link, the viewer opens it on a phone that is already signed in and approves, and the TV
  // exchanges the code for a Firebase custom token. Nobody types a password with a D-pad.
  //
  // SECURITY. This grants full access to the approving account, so:
  //  - The phone must present a valid Firebase ID token. Approval is authenticated; the code
  //    alone is worthless.
  //  - Codes live 5 minutes, are single-use, and are deleted the moment they are redeemed.
  //  - The polling endpoint returns the token EXACTLY once. A replayed poll gets nothing.
  //  - Codes are 8 chars from an unambiguous alphabet drawn with crypto randomness — no 0/O,
  //    1/I/L confusion on a screen read from across a room.
  //  - Failed polls are counted; a code being hammered is dropped rather than left to be
  //    brute-forced for its remaining lifetime.
  // STORAGE. This was an in-process Map, on the reasoning that single-use codes expiring in
  // minutes are not worth persisting. That reasoning assumed one long-lived process, and this
  // API runs on Cloud Run with min-instances unset (scale to zero) and max-instances 20. So
  // `start` would write the code to instance A's memory and the poll two seconds later could
  // land on instance B, which had never heard of it and answered "expired" — the TV appeared to
  // generate codes that were dead on arrival, and a phone approving against a third instance got
  // "That code has expired." Pairing could only ever work by luck.
  //
  // So the codes live in Firestore instead, in a collection that is server-only (no client rule
  // grants access) with a 5-minute TTL. The security properties are unchanged — single use,
  // deleted on redemption, authenticated approval — and the record now outlives the instance
  // that created it, which is the whole point.

  interface TvPairing {
    createdAt: number;
    uid?: string;          // set once a phone approves
    customToken?: string;  // minted at approval, handed over exactly once
    polls: number;
  }
  const TV_PAIR_COLL = 'tvPairings';
  const TV_CODE_TTL_MS = 5 * 60 * 1000;
  const TV_MAX_POLLS = 200;                       // ~5 min at 1.5s intervals
  const TV_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // no O/0, I/1/L

  const readPairing = async (code: string): Promise<TvPairing | null> => {
    if (!code) return null;
    const doc = await fsGet(`${TV_PAIR_COLL}/${encodeURIComponent(code)}`);
    if (!doc) return null;
    const p: TvPairing = {
      createdAt: Number(doc.createdAt) || 0,
      uid: doc.uid || undefined,
      customToken: doc.customToken || undefined,
      polls: Number(doc.polls) || 0,
    };
    // Expiry is enforced on read rather than by a sweep: there is no shared timer across
    // instances, and a stale doc must never be honoured just because nobody swept it.
    if (Date.now() - p.createdAt > TV_CODE_TTL_MS) {
      void fsDelete(`${TV_PAIR_COLL}/${encodeURIComponent(code)}`);
      return null;
    }
    return p;
  };

  const newPairingCode = async (): Promise<string> => {
    for (let attempt = 0; attempt < 10; attempt++) {
      const bytes = nodeCrypto.randomBytes(8);
      let code = '';
      for (let i = 0; i < 8; i++) code += TV_ALPHABET[bytes[i] % TV_ALPHABET.length];
      if (!(await readPairing(code))) return code;
    }
    return nodeCrypto.randomBytes(6).toString('hex').toUpperCase();
  };

  /**
   * Mint a Firebase custom token for `uid`.
   *
   * Prefers the service-account key when one is configured, and falls back to
   * services/firebaseAdminRest's createCustomToken, which signs via IAM using the runtime's
   * own credentials — so this keeps working if GOOGLE_SERVICE_ACCOUNT_JSON is ever unset on
   * the service, instead of failing every TV sign-in with a 500.
   */
  const mintCustomToken = async (uid: string): Promise<string | null> => {
    const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
    if (!raw) return createCustomToken(uid);
    try {
      const sa = JSON.parse(raw);
      const now = Math.floor(Date.now() / 1000);
      const b64url = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
      const header = b64url({ alg: 'RS256', typ: 'JWT' });
      const payload = b64url({
        iss: sa.client_email,
        sub: sa.client_email,
        aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
        iat: now,
        exp: now + 3600,
        uid,
      });
      const signer = nodeCrypto.createSign('RSA-SHA256');
      signer.update(`${header}.${payload}`);
      return `${header}.${payload}.${signer.sign(sa.private_key).toString('base64url')}`;
    } catch (e: any) {
      console.error('[TVAuth] key-based mint failed, falling back to IAM:', e?.message || e);
      return createCustomToken(uid);
    }
  };

  /** TV asks for a code to display. No auth — nothing is granted until a phone approves. */
  app.post('/api/tv/pair/start', apiLimiter, express.json({ limit: '4kb' }), async (_req: any, res) => {
    const code = await newPairingCode();
    const ok = await fsSet(`${TV_PAIR_COLL}/${encodeURIComponent(code)}`, {
      createdAt: Date.now(), polls: 0,
    });
    // If the store is unreachable the code would be dead on arrival, so say so rather than
    // printing a number on the television that can never be approved.
    if (!ok) return res.status(503).json({ ok: false, message: 'Could not start sign-in. Try again shortly.' });
    res.json({ ok: true, code, expiresInSec: TV_CODE_TTL_MS / 1000 });
  });

  /** Phone approves. Requires a real signed-in user — this is the authorising step. */
  app.post('/api/tv/pair/approve', apiLimiter, authMiddleware, express.json({ limit: '4kb' }), async (req: any, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const p = await readPairing(code);
    if (!p) return res.status(404).json({ ok: false, message: 'That code has expired. Refresh the TV and try again.' });
    if (p.uid) return res.status(409).json({ ok: false, message: 'That code was already used.' });
    const token = await mintCustomToken(req.uid);
    if (!token) return res.status(500).json({ ok: false, message: 'Could not sign in this TV. Try again shortly.' });
    const saved = await fsPatch(`${TV_PAIR_COLL}/${encodeURIComponent(code)}`, {
      uid: req.uid, customToken: token,
    });
    if (!saved) return res.status(500).json({ ok: false, message: 'Could not sign in this TV. Try again shortly.' });
    res.json({ ok: true });
  });

  /** TV polls. Hands the token over exactly once, then destroys the pairing. */
  app.get('/api/tv/pair/poll', apiLimiter, async (req: any, res) => {
    const code = String(req.query?.code || '').trim().toUpperCase();
    const path = `${TV_PAIR_COLL}/${encodeURIComponent(code)}`;
    const p = await readPairing(code);
    if (!p) return res.json({ ok: true, status: 'expired' });
    if (p.polls + 1 > TV_MAX_POLLS) { await fsDelete(path); return res.json({ ok: true, status: 'expired' }); }
    if (!p.customToken) {
      // Count the poll, but never let a bookkeeping write failure stall a pending pairing.
      void fsPatch(path, { polls: p.polls + 1 });
      return res.json({ ok: true, status: 'pending' });
    }
    const token = p.customToken;
    await fsDelete(path);               // single use — a replayed poll gets nothing
    res.json({ ok: true, status: 'approved', customToken: token });
  });

  // ── Creator metrics ingestion ────────────────────────────────────────────────
  //
  // Every play/view/read counter is written HERE, never by the client. Three reasons:
  //   1. The client writes were silently failing. `track_stats` update rules allow only
  //      ['playCount'] to change but the writer also sent lastPlayed, so every play after the
  //      first was denied; `albums` update requires the doc OWNER, so a listener's increment was
  //      denied outright; `videos.playCount` was never incremented by anything at all. All three
  //      failures were swallowed by empty .catch() blocks, so nothing ever surfaced them.
  //   2. A client-writable counter is a forgeable counter — anyone signed in could inflate any
  //      creator's numbers, which makes the whole dashboard worthless.
  //   3. Retention needs aggregation the client cannot do without reading other users' data.
  //
  // Events are AGGREGATED ON ARRIVAL into per-content rollups. Raw per-viewer events are
  // deliberately not retained: creators get counts and curves, never individuals.

  const METRIC_CONTENT_TYPES = new Set(['track', 'album', 'video', 'film', 'book', 'article', 'post', 'podcast']);
  const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);

  // Where a PUBLIC play count for each content type already lives, so the surfaces that read
  // these fields today (Chora track rows, Reello view pills, the Reello ranking in
  // services/relloFeedService) light up from the same ingest rather than needing their own.
  // `contentStats` cannot serve them: it is owner-read-only by design, because the rollup also
  // carries watch-time and the retention curve — business data, not a public number.
  const PUBLIC_MIRROR: Record<string, { collection: string; field: string; idField?: string }> = {
    // `idField` marks a stats doc that may not exist yet — a bare field transform fails on a
    // missing document, so those need an identity field written in the same commit to create it.
    // The name matches the shape the existing docs already use, so fetchTrackStats keeps reading
    // the same collection unchanged. The content docs (videos/albums) always exist by the time
    // anyone can play them, so they need no such field.
    track: { collection: 'track_stats', field: 'playCount', idField: 'trackId' },
    album: { collection: 'albums', field: 'playCount' },
    video: { collection: 'videos', field: 'playsCount' },
    film:  { collection: 'videos', field: 'playsCount' },
  };

  /**
   * Mirror a play into the world-readable counters.
   *
   * `publicStats/{contentId}` is the canonical public doc — one number, no watch-time, no
   * retention — so a viewer can be shown "42,980 plays" without being handed the creator's
   * business metrics. The per-collection mirror above keeps existing UI working unchanged.
   */
  async function mirrorPublicPlay(contentId: string, contentType: string): Promise<void> {
    await firestoreIncrement(`publicStats/${contentId}`, { plays: 1 }, { contentId, contentType, updatedAt: Date.now() });
    const target = PUBLIC_MIRROR[contentType];
    if (!target) return;
    await firestoreIncrement(
      `${target.collection}/${contentId}`,
      { [target.field]: 1 },
      target.idField ? { [target.idField]: contentId, lastPlayed: Date.now() } : {},
    );
  }

  // A content's owner decides who may read its private rollup (contentStats rule), so it comes from the content
  // itself, never the event. Unknown owner: the field is simply left alone.
  const METRIC_OWNER_COLLECTION: Record<string, string> = { album: 'albums', video: 'videos', film: 'videos', book: 'books', article: 'articles', post: 'posts', podcast: 'albums', track: 'choraStreams' };
  const metricOwnerCache = new Map<string, { at: number; owner: string | null }>();
  const metricOwner = async (contentType: string, contentId: string): Promise<string | null> => {
    const key = `${contentType}:${contentId}`;
    const hit = metricOwnerCache.get(key);
    if (hit && Date.now() - hit.at < 10 * 60_000) return hit.owner;
    const col = METRIC_OWNER_COLLECTION[contentType];
    const d = col ? await firestoreRead(col, contentId).catch(() => null) : null;
    const raw = d?.ownerId || d?.ownerUid || d?.creatorUid || d?.uid;
    const owner = typeof raw === 'string' && /^[\w-]{1,128}$/.test(raw) ? raw : null;
    if (metricOwnerCache.size > 5000) metricOwnerCache.clear();
    metricOwnerCache.set(key, { at: Date.now(), owner });
    return owner;
  };

  app.post('/api/metrics/events', apiLimiter, authMiddleware, express.json({ limit: '64kb' }), async (req: any, res) => {
    const events = Array.isArray(req.body?.events) ? req.body.events.slice(0, 50) : [];
    if (!events.length) return res.json({ ok: true, accepted: 0 });

    let accepted = 0;
    for (const ev of events) {
      const contentId = String(ev?.contentId || '').trim();
      const contentType = String(ev?.contentType || '').trim();
      if (!contentId || !/^[\w-]{1,128}$/.test(contentId) || !METRIC_CONTENT_TYPES.has(contentType)) continue;

      const day = ymd(Date.now());
      const inc: Record<string, number> = {};
      const dayInc: Record<string, number> = {};

      // A "play" is only counted once per session by the client; the server still bounds the
      // damage a bad actor can do by capping what one request can add.
      if (ev.type === 'start') { inc.plays = 1; dayInc.plays = 1; }

      // Seconds actually consumed, clamped: a client claiming an hour of listening to a
      // three-minute song is either broken or lying.
      const secs = Number(ev.secondsPlayed);
      const dur = Number(ev.durationSec);
      if (Number.isFinite(secs) && secs > 0) {
        const capped = Math.min(secs, Number.isFinite(dur) && dur > 0 ? dur * 1.5 : 3600);
        inc.secondsPlayed = capped;
        dayInc.secondsPlayed = capped;
      }

      if (ev.type === 'complete') { inc.completions = 1; dayInc.completions = 1; }

      // Retention: which deciles of the piece this session actually reached. Storing reach
      // counts per decile (not per viewer) is what makes a real curve possible while keeping
      // the data aggregate — r10..r100 are "how many sessions got at least this far".
      // Credit ONLY the deciles newly reached since the last report. Crediting 1..reached on
      // every event would count one listener into r10 once per progress tick — a single play
      // would render as a dozen, and the curve would be meaningless.
      const reached = Number(ev.reachedDecile);
      const from = Number(ev.fromDecile);
      if (Number.isFinite(reached) && reached >= 1 && reached <= 10) {
        const lo = Number.isFinite(from) && from >= 0 ? Math.min(Math.floor(from), 10) : 0;
        for (let d = lo + 1; d <= Math.floor(reached); d++) {
          inc[`r${d * 10}`] = 1;
          dayInc[`r${d * 10}`] = 1;
        }
      }

      if (!Object.keys(inc).length) continue;

      const identity: Record<string, string> = { contentId, contentType };
      const contentOwner = await metricOwner(contentType, contentId);
      if (contentOwner) identity.ownerId = contentOwner;

      // Lifetime rollup + the day bucket that makes trends possible. Both keyed by content,
      // never by viewer.
      await firestoreIncrement(`contentStats/${contentId}`, inc, { ...identity, updatedAt: Date.now() });
      await firestoreIncrement(`contentStats/${contentId}/daily/${day}`, dayInc, { ...identity, day });
      // Only a 'start' is a play. Progress and completion events must not bump the public count,
      // or one session would register as several.
      if (inc.plays) await mirrorPublicPlay(contentId, contentType);
      accepted++;
    }

    res.json({ ok: true, accepted });
  });

  // ── Audience score (thumbs up/down) ──────────────────────────────────────────
  //
  // The public "% liked" number. It has to be aggregated HERE for the same reason plays are:
  // each viewer's own vote lives at users/{uid}/titleRatings/{id}, which is owner-private, so no
  // client can count the others' votes — and a client-writable tally is a forgeable tally.
  //
  // Double-voting is prevented by remembering each voter's LAST vote server-side and applying
  // only the delta. Re-sending the same vote is a no-op, and switching UP->DOWN moves one vote
  // rather than adding one. The voter doc is server-only (rules deny the client outright), so it
  // is a record of the tally's arithmetic, not a public who-voted-what list.
  app.post('/api/metrics/rating', apiLimiter, authMiddleware, express.json({ limit: '4kb' }), async (req: any, res) => {
    const contentId = String(req.body?.contentId || '').trim();
    const contentType = String(req.body?.contentType || '').trim();
    const raw = req.body?.rating;
    const rating: 'UP' | 'DOWN' | null = raw === 'UP' || raw === 'DOWN' ? raw : null;

    if (!contentId || !/^[\w-]{1,128}$/.test(contentId) || !METRIC_CONTENT_TYPES.has(contentType)) {
      return res.status(400).json({ error: 'contentId and contentType required' });
    }

    const voterPath = `contentRatings/${contentId}/voters`;
    const prevDoc = await firestoreRead(voterPath, req.uid);
    const prev: 'UP' | 'DOWN' | null =
      prevDoc?.rating === 'UP' || prevDoc?.rating === 'DOWN' ? prevDoc.rating : null;

    if (prev === rating) {
      const cur = await firestoreRead('publicStats', contentId);
      return res.json({ ok: true, up: Number(cur?.up || 0), down: Number(cur?.down || 0) });
    }

    const inc: Record<string, number> = {};
    if (prev === 'UP') inc.up = (inc.up || 0) - 1;
    if (prev === 'DOWN') inc.down = (inc.down || 0) - 1;
    if (rating === 'UP') inc.up = (inc.up || 0) + 1;
    if (rating === 'DOWN') inc.down = (inc.down || 0) + 1;

    await firestoreIncrement(`publicStats/${contentId}`, inc, { contentId, contentType, updatedAt: Date.now() });
    await firestoreWrite(voterPath, req.uid, { rating: rating || '', at: Date.now() });

    const cur = await firestoreRead('publicStats', contentId);
    res.json({ ok: true, up: Number(cur?.up || 0), down: Number(cur?.down || 0) });
  });

  // ── Chora — transcode a track's master to the streaming ladder (Step 1) ──────
  // POST { trackId, srcUrl }. Writes choraStreams/{trackId} = { status, hls, low, flac, ... }.
  // Status-gated: the client only uses the result once status==='ready', so this is safe to run
  // in the background and to backfill the catalog without any playback disruption.
  // Platform admins only (backfill tool, publish scripts): this overwrites the public stream of ANY trackId from ANY
  // URL. Creators go through /api/chora/enqueue-album and /enqueue-track, which check ownership.
  app.post('/api/chora/transcode', apiLimiter, authMiddleware, requireVerifiedAdmin, express.json({ limit: '256kb' }), async (req: any, res) => {
    const trackId = String(req.body?.trackId || '').trim();
    const srcUrl = String(req.body?.srcUrl || '').trim();
    if (!trackId || !srcUrl) return res.status(400).json({ error: 'trackId and srcUrl required' });
    const publicBase = (process.env.PUBLIC_API_BASE || trustedRequestOrigin(req)).replace(/\/+$/, '');
    firestoreWrite('choraStreams', trackId, { status: 'processing', updatedAt: Date.now() }).catch(() => {});
    let inPath: string | null = null;
    try {
      inPath = await fetchToTmp(srcUrl, 'audio');
      if (!inPath) throw new Error('source fetch failed');
      const r = await choraTranscodeToGcs(inPath, trackId, publicBase);
      await firestoreWrite('choraStreams', trackId, {
        status: r.status, hls: r.hls, low: r.low, flac: r.flac,
        loudnessLufs: Math.round(r.loudnessLufs), durationSec: Math.round(r.durationSec),
        rungs: ['low', 'high', 'lossless'], updatedAt: Date.now(),
      });
      res.json(r);
    } catch (e: any) {
      firestoreWrite('choraStreams', trackId, { status: 'failed', error: String(e?.message || e).slice(0, 300), updatedAt: Date.now() }).catch(() => {});
      res.status(500).json({ error: String(e?.message || e) });
    } finally { if (inPath) fs.unlink(inPath).catch(() => {}); }
  });

  // ── Chora transcode worker: cron + status + enqueue ──────────────────────────
  //
  // Replaces the browser as the driver. See services/choraTranscodeWorker for the full story;
  // the short version is that publishing a 39-track album used to fire 39 concurrent 150-second
  // ffmpeg requests from one page load and then navigate away, stranding every one of them at
  // status:'processing' forever.

  /** Every music track that has a fetchable source, newest albums first. */
  async function choraListCandidates(limit: number): Promise<ChoraTrackCandidate[]> {
    const albums = await fsQueryDocs('albums', [{ field: 'type', op: 'EQUAL', value: 'MUSIC' }], 300);
    const personalAlbums = await fsQueryDocs('personal_albums', [], 300);
    albums.push(...personalAlbums.map(a => ({ ...a, data: { ...a.data, isPrivate: true } })));
    const out: ChoraTrackCandidate[] = [];
    // Explicit queue entries come first, including private uploads outside the public catalog.
    for (const collection of ['choraStreams', 'choraPrivateStreams']) {
      const queued = await fsQueryDocs(collection, [{ field: 'status', op: 'EQUAL', value: 'pending' }], limit);
      for (const row of queued) if (row.data?.srcUrl) out.push({ trackId: row.id, srcUrl: String(row.data.srcUrl), ownerId: row.data.ownerId });
    }
    const personal = await fsQueryDocs('personal_tracks', [], 300);
    for (const row of personal) {
      if (row.data?.ownerId && /^https?:/i.test(String(row.data?.url || ''))) out.push({ trackId: `private_${row.id}`, srcUrl: row.data.url, ownerId: row.data.ownerId });
    }
    for (const a of albums) {
      const tracks = Array.isArray(a.data?.tracks) ? a.data.tracks : [];
      for (const t of tracks) {
        const trackId = String(t?.id || '').trim();
        const srcUrl = String(t?.url || '').trim();
        if (!trackId || !/^https?:/i.test(srcUrl)) continue;
        const privateId = a.data?.isPrivate ? `private_${trackId}` : trackId;
        if (!out.some(job => job.trackId === privateId)) out.push({ trackId: privateId, srcUrl, albumId: a.id, ownerId: a.data?.ownerId });
      }
    }
    return out;
  }

  const choraWorkerDeps: ChoraTranscodeDeps = {
    listCandidates: choraListCandidates,
    readStream: async (trackId) => (await firestoreRead(trackId.startsWith('private_') ? 'choraPrivateStreams' : 'choraStreams', trackId)) as any,
    writeStream: async (trackId, patch) => { await firestoreWrite(trackId.startsWith('private_') ? 'choraPrivateStreams' : 'choraStreams', trackId, patch as any, true); },
    transcodeOne: async ({ trackId, srcUrl, ownerId }) => {
      const publicBase = (process.env.PUBLIC_API_BASE || 'https://plajah.com').replace(/\/+$/, '');
      let inPath: string | null = null;
      try {
        inPath = await fetchToTmp(srcUrl, 'audio');
        if (!inPath) throw new Error('source fetch failed');
        const privateToken = trackId.startsWith('private_') ? nodeCrypto.randomBytes(32).toString('hex') : undefined;
        if (privateToken && !ownerId) throw new Error('Private conversion requires its owner');
        const r = await choraTranscodeToGcs(inPath, trackId, publicBase, privateToken);
        await firestoreWrite(privateToken ? 'choraPrivateStreams' : 'choraStreams', trackId, {
          ...(privateToken ? { ownerId, mediaToken: privateToken } : {}),
          status: r.status, hls: r.hls, low: r.low, flac: r.flac,
          loudnessLufs: Math.round(r.loudnessLufs), durationSec: Math.round(r.durationSec),
          rungs: ['low', 'high', 'lossless'], updatedAt: Date.now(),
        }, true);
      } finally { if (inPath) fs.unlink(inPath).catch(() => {}); }
    },
  };

  // The durable driver. Key-gated because a scheduler carries no Firebase ID token — same shape
  // as /api/terra/cron/ingest. The run is AWAITED, and the worker's own budget keeps it inside
  // Cloud Run's 300s ceiling; letting it outlive the request would strand jobs exactly like the
  // browser did.
  app.post('/api/chora/cron/transcode', express.json({ limit: '4kb' }), async (req: any, res) => {
    const expected = process.env.CHORA_CRON_KEY || '';
    const provided = String(req.get('x-chora-cron-key') || '');
    if (!secretsEqual(provided, expected)) return res.status(401).json({ error: 'invalid or missing cron key' });
    try {
      const summary = await runChoraTranscodeWorker(choraWorkerDeps, { reason: 'cron' });
      res.json(summary);
    } catch (err: any) {
      console.error('[Chora transcode] Cron run failed:', err?.message || err);
      res.status(500).json({ error: String(err?.message || err) });
    }
  });

  // Read-only coverage, public. The visibility that was missing: how much of the catalogue
  // actually has a rendition, and how much is stuck. Without this the 30% gap was invisible
  // until someone counted by hand.
  app.get('/api/chora/transcode/status', async (_req: any, res: any) => {
    try {
      const candidates = await choraListCandidates(1000);
      const counts = { total: candidates.length, ready: 0, processing: 0, pending: 0, failed: 0, missing: 0, stale: 0 };
      const now = Date.now();
      for (const c of candidates) {
        const s: any = await choraWorkerDeps.readStream(c.trackId);
        if (!s || !s.status) { counts.missing++; continue; }
        if (s.status === 'ready') counts.ready++;
        else if (s.status === 'pending') counts.pending++;
        else if (s.status === 'failed') counts.failed++;
        else if (s.status === 'processing') {
          counts.processing++;
          if (!s.updatedAt || now - Number(s.updatedAt) > PROCESSING_STALE_MS) counts.stale++;
        }
      }
      const pct = counts.total ? Math.round((counts.ready / counts.total) * 1000) / 10 : 0;
      res.json({ ...counts, readyPct: pct });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || err) });
    }
  });

  // Publish-time enqueue. ONE call for a whole album, returns immediately. This is what the
  // browser calls instead of looping enqueueTranscode() per track — it only marks work as
  // pending, and the worker above does it. Nothing long-running happens in this request.
  app.post('/api/chora/enqueue-track', apiLimiter, authMiddleware, express.json({ limit: '16kb' }), async (req: any, res) => {
    try {
      const trackId = String(req.body?.trackId || '').trim();
      if (!/^[\w-]+$/.test(trackId)) return res.status(400).json({ error: 'valid trackId required' });
      const track = await firestoreRead('personal_tracks', trackId);
      if (!track) return res.status(404).json({ error: 'track not found' });
      if (track.ownerId !== req.uid) return res.status(403).json({ error: 'not your track' });
      if (!/^https?:/i.test(String(track.url || ''))) return res.status(400).json({ error: 'track upload is not complete' });
      const id = `private_${trackId}`;
      const existing: any = await firestoreRead('choraPrivateStreams', id);
      if (existing?.srcUrl === track.url && (existing.status === 'ready' || (existing.status === 'processing' && Date.now() - existing.updatedAt < PROCESSING_STALE_MS))) return res.json({ ok: true, queued: 0 });
      await firestoreWrite('choraPrivateStreams', id, { ownerId: req.uid, srcUrl: track.url, status: 'pending', updatedAt: Date.now() }, true);
      res.json({ ok: true, queued: 1 });
    } catch (error: any) { res.status(500).json({ error: error.message }); }
  });

  app.post('/api/chora/enqueue-album', apiLimiter, authMiddleware, express.json({ limit: '16kb' }), async (req: any, res) => {
    const albumId = String(req.body?.albumId || '').trim();
    if (!albumId || !/^[\w-]{1,128}$/.test(albumId)) return res.status(400).json({ error: 'albumId required' });
    // force re-queues tracks even when they already finished 'ready' — the re-heal path for
    // renditions that transcoded WRONG (e.g. a lying WAV header that produced a short stream).
    // Owner-gated and album-scoped, so it re-transcodes only this album, not the catalogue.
    const force = req.body?.force === true;
    let album = await firestoreRead('albums', albumId);
    let personalAlbum = false;
    if (!album) {
      album = await firestoreRead('personal_albums', albumId);
      personalAlbum = true;
    }
    if (!album) return res.status(404).json({ error: 'album not found' });
    if (String(album.ownerId || '') !== req.uid) return res.status(403).json({ error: 'not your album' });

    const tracks = Array.isArray(album.tracks) ? album.tracks : [];
    let queued = 0;
    for (const t of tracks) {
      const trackId = String((t as any)?.id || '').trim();
      const srcUrl = String((t as any)?.url || '').trim();
      if (!trackId || !/^https?:/i.test(srcUrl)) continue;
      const isPrivate = personalAlbum || album.isPrivate === true;
      const streamId = isPrivate ? `private_${trackId}` : trackId;
      const collection = isPrivate ? 'choraPrivateStreams' : 'choraStreams';
      const existing: any = await firestoreRead(collection, streamId);
      if (!force && (!existing?.srcUrl || existing.srcUrl === srcUrl) && (existing?.status === 'ready' || (existing?.status === 'processing' && Date.now() - existing.updatedAt < PROCESSING_STALE_MS))) continue;
      await firestoreWrite(collection, streamId, { status: 'pending', srcUrl, ownerId: req.uid, albumId, updatedAt: Date.now() }, true);
      queued++;
    }
    res.json({ ok: true, queued, total: tracks.length, forced: force });
  });

  // ── Chora lyric sync: every song gets time-coded lyrics, server-side ─────────
  // See services/lyricSyncWorker for the why. Three entry points, ONE claim/record path:
  //   POST /api/lyrics/ensure   { albumId, trackId }  on demand (Show Mode, upload flow). Public
  //                              albums need no sign-in, so a Show Mode visitor can trigger it;
  //                              rate-limited, idempotent, never re-spends on a synced track.
  //   POST /api/lyrics/cron     key-gated (CHORA_CRON_KEY): the durable driver + catalogue backfill.
  //   GET  /api/lyrics/status   read-only coverage.

  /** Every music track on the platform, with whether it already carries timed lyrics. */
  async function lyricListCandidates(limit: number): Promise<LyricCandidate[]> {
    const out: LyricCandidate[] = [];
    const pub = await fsQueryDocs('albums', [{ field: 'type', op: 'EQUAL', value: 'MUSIC' }], 1000);
    const priv = await fsQueryDocs('personal_albums', [], 500);
    const rows = [
      ...pub.map(a => ({ ...a, collection: 'albums' as const })),
      ...priv.map(a => ({ ...a, collection: 'personal_albums' as const })),
    ];
    for (const a of rows) {
      const tracks = Array.isArray(a.data?.tracks) ? a.data.tracks : [];
      for (const t of tracks) {
        const trackId = String(t?.id || '').trim();
        const srcUrl = String(t?.url || '').trim();
        if (!trackId || !/^https?:/i.test(srcUrl) || t?.mediaKind === 'VIDEO') continue;
        out.push({
          albumId: a.id, collection: a.collection, trackId, srcUrl,
          title: t?.title, artist: a.data?.artist,
          hasTimedLyrics: Array.isArray(t?.timeCodedLyrics) && t.timeCodedLyrics.length > 0,
        });
        if (out.length >= limit) return out;
      }
    }
    return out;
  }

  /**
   * Write ONE track's timeCodedLyrics into its album without touching anything else. Works on the
   * raw Firestore REST value (so no other track field is re-typed by a decode/encode round trip)
   * and PATCHes with an updateTime precondition, so a creator editing the album at the same moment
   * is never overwritten: on a conflict we re-read and retry.
   */
  async function patchTrackTimedLyrics(collection: string, albumId: string, trackId: string, captions: { time: number; text: string }[]): Promise<number> {
    const base = `https://firestore.googleapis.com/v1/projects/gen-lang-client-0665118474/databases/plajah-prod/documents/${collection}/${encodeURIComponent(albumId)}`;
    for (let attempt = 0; attempt < 4; attempt++) {
      const g = await fetch(base, { headers: await firestoreAuthHeaders() });
      if (!g.ok) throw new Error(`album read ${g.status}`);
      const doc = await g.json() as any;
      const values: any[] = doc?.fields?.tracks?.arrayValue?.values || [];
      const i = values.findIndex(v => v?.mapValue?.fields?.id?.stringValue === trackId);
      if (i < 0) throw new Error('track no longer on album');
      const existing = values[i].mapValue.fields.timeCodedLyrics?.arrayValue?.values;
      if (Array.isArray(existing) && existing.length) return existing.length; // synced meanwhile: keep theirs
      if (!captions.length) return 0;
      values[i] = { mapValue: { fields: { ...values[i].mapValue.fields, timeCodedLyrics: jsToFsValue(captions) } } };
      const url = `${base}?updateMask.fieldPaths=tracks&currentDocument.updateTime=${encodeURIComponent(doc.updateTime)}`;
      const p = await fetch(url, {
        method: 'PATCH', headers: { ...(await firestoreAuthHeaders()), 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: { tracks: { arrayValue: { values } } } }),
      });
      if (p.ok) return captions.length;
      const body = await p.text();
      if (!/FAILED_PRECONDITION|ABORTED/i.test(body) && p.status !== 409) throw new Error(`album write ${p.status} ${body.slice(0, 120)}`);
    }
    throw new Error('album kept changing; will retry later');
  }

  const lyricDeps: LyricSyncDeps = {
    listCandidates: lyricListCandidates,
    readJob: async (id) => (await firestoreRead('lyricSyncJobs', id)) as LyricJobDoc | null,
    writeJob: async (id, patch) => {
      const clean: Record<string, any> = {};
      for (const [k, v] of Object.entries(patch)) if (v !== undefined) clean[k] = v;
      await firestoreWrite('lyricSyncJobs', id, clean, true);
    },
    syncOne: async (c) => {
      // Prefer the compressed rendition: a fraction of the bytes of a WAV master, same words.
      // Private renditions are token-gated, so those always use the source.
      let audioUrl = c.srcUrl;
      if (c.collection === 'albums') {
        const st = await firestoreRead('choraStreams', c.trackId).catch(() => null);
        if (st?.status === 'ready' && /^https?:/i.test(String(st.low || ''))) audioUrl = String(st.low);
      }
      let captions: { time: number; text: string }[];
      try {
        captions = await generateTimedCaptions({ audioUrl, title: c.title, artist: c.artist });
      } catch (e: any) {
        if (audioUrl === c.srcUrl || !(e instanceof CaptionError) || e.status !== 502) throw e;
        captions = await generateTimedCaptions({ audioUrl: c.srcUrl, title: c.title, artist: c.artist });
      }
      // "(instrumental)" markers alone are not lyrics.
      const sung = captions.filter(l => !/^\(?\s*instrumental\s*\)?$/i.test(l.text.trim()));
      return patchTrackTimedLyrics(c.collection, c.albumId, c.trackId, sung.length ? captions : []);
    },
  };

  /** One track, right now. In-process de-dupe so ten Show Mode viewers trigger ONE transcription. */
  const lyricInflight = new Map<string, Promise<{ status: string; lines: number; error?: string }>>();
  app.post('/api/lyrics/ensure', aiLimiter, express.json({ limit: '4kb' }), async (req: any, res) => {
    const albumId = String(req.body?.albumId || '').trim();
    const trackId = String(req.body?.trackId || '').trim();
    if (!/^[\w-]{1,128}$/.test(albumId) || !/^[\w.-]{1,160}$/.test(trackId)) return res.status(400).json({ error: 'albumId and trackId required' });
    try {
      // Public catalogue only: this route needs no sign-in. Private albums go through the cron.
      const album = await firestoreGetDeep('albums', albumId);
      if (!album || album.isPrivate === true) return res.status(404).json({ error: 'album not found' });
      const t = (Array.isArray(album.tracks) ? album.tracks : []).find((x: any) => x?.id === trackId);
      if (!t || t.mediaKind === 'VIDEO' || !/^https?:/i.test(String(t.url || ''))) return res.status(404).json({ error: 'track not found' });
      if (Array.isArray(t.timeCodedLyrics) && t.timeCodedLyrics.length) return res.json({ status: 'done', captions: t.timeCodedLyrics });

      const c: LyricCandidate = { albumId, collection: 'albums', trackId, srcUrl: String(t.url), title: t.title, artist: album.artist, hasTimedLyrics: false };
      const id = lyricJobId(albumId, trackId);
      let p = lyricInflight.get(id);
      if (!p) {
        const job = await lyricDeps.readJob(id);
        if (!needsLyricSync(c, job, Date.now())) return res.json({ status: job?.status || 'unknown' });
        p = syncAndRecord(lyricDeps, c, job).finally(() => lyricInflight.delete(id));
        lyricInflight.set(id, p);
      }
      const r = await p;
      if (r.status !== 'done') return res.json({ status: r.status, error: r.error });
      const fresh = await firestoreGetDeep('albums', albumId);
      const ft = (fresh?.tracks || []).find((x: any) => x?.id === trackId);
      res.json({ status: 'done', captions: ft?.timeCodedLyrics || [] });
    } catch (err: any) {
      console.error('[lyrics] ensure failed:', err?.message || err);
      res.status(502).json({ error: 'lyric sync failed' });
    }
  });

  app.post('/api/lyrics/cron', express.json({ limit: '4kb' }), async (req: any, res) => {
    const expected = process.env.CHORA_CRON_KEY || '';
    const provided = String(req.get('x-chora-cron-key') || '');
    if (!secretsEqual(provided, expected)) return res.status(401).json({ error: 'invalid or missing cron key' });
    try {
      res.json(await runLyricSyncWorker(lyricDeps, { reason: String(req.body?.reason || 'cron').slice(0, 40) }));
    } catch (err: any) {
      console.error('[lyrics] cron failed:', err?.message || err);
      res.status(500).json({ error: String(err?.message || err) });
    }
  });

  // ── Reello Story Intelligence + upload templates ─────────────────────────────
  // Watches a creator's Reello upload (speech + on-screen graphics) and drafts the follow-on content:
  // an article that teases the video, quote clips, store listings for what's offered (routes/reelloIntel.ts).
  // Department channels: an org's departments get their own Reello channels once they post (routes/reelloOrgChannels.ts).
  app.use('/api/reello/org-channels', apiLimiter, express.json({ limit: '8kb' }), reelloOrgChannelsRouter);
  app.use('/api/reello', apiLimiter, express.json({ limit: '64kb' }), createReelloIntelRouter());
  // Story Intelligence → Worlds (Tela workspace, Lorea shelf): videos, films and albums.
  app.use('/api/story-intel', apiLimiter, express.json({ limit: '64kb' }), createStoryIntelRouter());
  // Plajah Game Studio is admin-only while it's readied (memory game_studio_suite_direction). The access
  // check answers anyone signed in, so the client can show "Coming soon" instead of an error; every other
  // Game Studio route needs a verified platform admin.
  app.get('/api/gamestudio/access', apiLimiter, authMiddleware, async (req: any, res) => {
    res.json({ admin: await isPlatformAdminReq(req) });
  });
  // Studio jobs (Character Forge, rigging, cut-outs, KTX2) run on the machine with the GPU tools; see routes/gamestudioJobs.ts.
  app.use('/api/gamestudio/jobs', express.json({ limit: '32kb' }), authMiddleware, requireVerifiedAdmin, createGameStudioJobsRouter());
  app.use('/api/gamestudio/library', express.json({ limit: '60mb' }), authMiddleware, requireVerifiedAdmin, createGameStudioLibraryRouter());
  app.use('/api/gamestudio/forge', express.json({ limit: '40mb' }), authMiddleware, requireVerifiedAdmin, createGameStudioForgeRouter());
  app.use('/api/gamestudio', apiLimiter, express.json({ limit: '64kb' }), authMiddleware, requireVerifiedAdmin, createGameStoryRouter());

  // ── Chora Music Intelligence ─────────────────────────────────────────────────
  // The music sibling of Taleo Story Intelligence (routes/musicIntel.ts). Every song is heard
  // with synced lyrics, so the analysis drives the SAME lyric claim/record path as above.
  app.use('/api/music-intel', apiLimiter, express.json({ limit: '16kb' }), createMusicIntelRouter({
    ensureLyrics: async (albumId, track, artist) => {
      const c: LyricCandidate = { albumId, collection: 'albums', trackId: track.id, srcUrl: String(track.url), title: track.title, artist, hasTimedLyrics: false };
      const id = lyricJobId(albumId, track.id);
      const job = await lyricDeps.readJob(id);
      if (needsLyricSync(c, job, Date.now())) {
        let p = lyricInflight.get(id);
        if (!p) { p = syncAndRecord(lyricDeps, c, job).finally(() => lyricInflight.delete(id)); lyricInflight.set(id, p); }
        await p;
      }
      const fresh = await firestoreGetDeep('albums', albumId);
      return ((fresh?.tracks || []).find((x: any) => x?.id === track.id)?.timeCodedLyrics || []) as { time: number; text: string }[];
    },
  }));

  app.get('/api/lyrics/status', apiLimiter, async (_req: any, res: any) => {
    try {
      const all = await lyricListCandidates(5000);
      const counts = { total: all.length, synced: 0, instrumental: 0, gaveUp: 0, pending: 0 };
      for (const c of all) {
        if (c.hasTimedLyrics) { counts.synced++; continue; }
        const job = await lyricDeps.readJob(lyricJobId(c.albumId, c.trackId));
        if (job?.status === 'empty') counts.instrumental++;
        else if (job?.status === 'failed' && (job.attempts || 0) >= LYRIC_MAX_ATTEMPTS) counts.gaveUp++;
        else counts.pending++;
      }
      res.json({ ...counts, syncedPct: counts.total ? Math.round((counts.synced / counts.total) * 1000) / 10 : 0 });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || err) });
    }
  });

  // Backend-only transcode for the catalogue backfill. Identical work to the route above, but
  // gated by a shared key instead of a Firebase ID token — so it can be driven entirely from the
  // server side (a script / cron) with NO signed-in browser or TV in the loop. This is why the
  // backfill never needed a device: the transcoding was always here on Cloud Run; the only thing a
  // signed-in session provided was the token, which this key replaces. No apiLimiter — a backfill
  // is a deliberate, rate-controlled admin loop, not user traffic.
  app.post('/api/chora/transcode-admin', express.json({ limit: '256kb' }), async (req: any, res) => {
    const key = String(req.headers['x-backfill-key'] || '');
    const expected = process.env.CHORA_BACKFILL_KEY || '';
    if (!secretsEqual(key, expected)) return res.status(403).json({ error: 'forbidden' });
    const trackId = String(req.body?.trackId || req.query.trackId || '').trim();
    const srcUrl = String(req.body?.srcUrl || req.query.srcUrl || '').trim();
    if (!trackId || !srcUrl) return res.status(400).json({ error: 'trackId and srcUrl required' });
    const publicBase = (process.env.PUBLIC_API_BASE || trustedRequestOrigin(req)).replace(/\/+$/, '');
    firestoreWrite('choraStreams', trackId, { status: 'processing', updatedAt: Date.now() }).catch(() => {});
    let inPath: string | null = null;
    try {
      inPath = await fetchToTmp(srcUrl, 'audio');
      if (!inPath) throw new Error('source fetch failed');
      const r = await choraTranscodeToGcs(inPath, trackId, publicBase);
      await firestoreWrite('choraStreams', trackId, {
        status: r.status, hls: r.hls, low: r.low, flac: r.flac,
        loudnessLufs: Math.round(r.loudnessLufs), durationSec: Math.round(r.durationSec),
        rungs: ['low', 'high', 'lossless'], updatedAt: Date.now(),
      });
      res.json(r);
    } catch (e: any) {
      firestoreWrite('choraStreams', trackId, { status: 'failed', error: String(e?.message || e).slice(0, 300), updatedAt: Date.now() }).catch(() => {});
      res.status(500).json({ error: String(e?.message || e) });
    } finally { if (inPath) fs.unlink(inPath).catch(() => {}); }
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // Admin Media Health — detailed file/encode reporting + consented file replacement.
  //
  // WHY. A creator can upload a file that "succeeds" but is broken: a truncated master
  // (only the first N seconds actually landed), a lying WAV/RF64 header, a never-transcoded
  // track, or a messy double-publish with duplicate tracks. None of that is visible from the
  // normal UI. This surfaces per-file size/duration/encode-health so support can SEE the
  // problem, audition the file, and repair it. Repair is deliberately narrow: an admin can
  // ONLY replace the file behind an existing track, and ONLY after the CREATOR approves it.
  // Admins can never create an album/release or add a track — every route below operates on a
  // track that already exists inside an album that already exists.
  // ─────────────────────────────────────────────────────────────────────────────

  // Replacement files must live on our own storage — never let a track point at an arbitrary host.
  const isAllowedMediaHost = (u: string): boolean => {
    try {
      const h = new URL(u).host.toLowerCase();
      return u.startsWith('https://') && (
        h === 'firebasestorage.googleapis.com' || h === 'storage.googleapis.com' ||
        h.endsWith('.firebasestorage.app') || h === 'plajah.com' || h.endsWith('.plajah.com') ||
        h.endsWith('.run.app')
      );
    } catch { return false; }
  };

  // Deep-read every album owned by a user (tracks preserved).
  const queryAlbumsByOwner = async (ownerId: string, limit = 200): Promise<any[]> => {
    const url = `https://firestore.googleapis.com/v1/projects/gen-lang-client-0665118474/databases/plajah-prod/documents:runQuery`;
    const body = { structuredQuery: { from: [{ collectionId: 'albums' }], where: { fieldFilter: { field: { fieldPath: 'ownerId' }, op: 'EQUAL', value: { stringValue: ownerId } } }, limit } };
    const res = await fetch(url, { method: 'POST', headers: await firestoreAuthHeaders(), body: JSON.stringify(body) });
    if (!res.ok) return [];
    const rows = await res.json() as any[];
    return (rows || []).filter(r => r.document).map(r => {
      const out: any = {}; for (const [k, v] of Object.entries(r.document.fields || {})) out[k] = fsValueToJs(v);
      out.id = out.id || r.document.name.split('/').pop(); return out;
    });
  };

  // Inspect ONE track: HEAD the file (size/type/reachability), read its stream doc, derive flags.
  const inspectTrack = async (alb: any, t: any, dupUrl: Record<string, number>, dupId: Record<string, number>) => {
    const url: string = typeof t?.url === 'string' ? t.url : '';
    let size: number | null = null, contentType: string | null = null, reachable = false;
    if (/^https?:/i.test(url)) {
      try {
        const h = await fetch(url, { method: 'HEAD' });
        reachable = h.ok; size = Number(h.headers.get('content-length')) || null; contentType = h.headers.get('content-type');
      } catch { /* unreachable */ }
    }
    const stream = t?.id ? await firestoreRead('choraStreams', t.id) : null;
    const streamStatus: string = (stream?.status as string) || 'none';
    const durationSec: number | null = stream?.durationSec != null ? Number(stream.durationSec) : null;
    // Bytes → seconds estimate for a lossy master (helps flag a short file before any transcode).
    const estBitrateKbps = /aac|mp4|m4a|mpeg|mp3/.test(String(contentType || '').toLowerCase()) ? 256 : 0;
    const estSeconds = size && estBitrateKbps ? Math.round((size * 8) / (estBitrateKbps * 1000)) : null;
    const flags: string[] = [];
    if (!url) flags.push('NO_URL');
    else if (!reachable) flags.push('MISSING_FILE');
    if (streamStatus === 'none') flags.push('NO_TRANSCODE');
    else if (streamStatus !== 'ready') flags.push('STREAM_' + streamStatus.toUpperCase());
    if (durationSec != null && durationSec > 0 && durationSec < 40) flags.push('SHORT_DURATION');
    if (estSeconds != null && estSeconds < 40 && durationSec == null) flags.push('LIKELY_SHORT_FILE');
    if (size != null && size < 300 * 1024) flags.push('SMALL_FILE');
    if ((url && dupUrl[url] > 1) || (t?.id && dupId[t.id] > 1)) flags.push('DUPLICATE');
    return {
      albumId: alb.id, albumTitle: alb.title || '', ownerId: alb.ownerId || '', albumType: alb.type || '',
      trackId: t?.id || '', trackTitle: t?.title || '', artist: t?.artist || alb.artist || '',
      url, size, contentType, estSeconds,
      streamStatus, durationSec, hls: !!stream?.hls, low: !!stream?.low, flac: !!stream?.flac,
      loudnessLufs: stream?.loudnessLufs != null ? Number(stream.loudnessLufs) : null,
      flags,
    };
  };

  // GET report — scope with ?albumId= | ?ownerId= | ?trackId= (trackId narrows within albumId).
  app.get('/api/admin/media-health', authMiddleware, async (req: any, res: any) => {
    if (!(await fetchFirebaseDoc('admins', req.uid))) return res.status(403).json({ error: 'Admin access required' });
    const albumId = String(req.query.albumId || '').trim();
    const ownerId = String(req.query.ownerId || '').trim();
    const trackId = String(req.query.trackId || '').trim();
    try {
      let albums: any[] = [];
      if (albumId) { const a = await firestoreGetDeep('albums', albumId); if (a) { a.id = a.id || albumId; albums = [a]; } }
      else if (ownerId) { albums = (await queryAlbumsByOwner(ownerId)).filter(a => (a.type || 'MUSIC') !== 'BOOK'); }
      else return res.status(400).json({ error: 'albumId or ownerId required' });

      const rows: any[] = [];
      const albumFlags: any[] = [];
      for (const alb of albums) {
        const tracks = Array.isArray(alb.tracks) ? alb.tracks : [];
        if (!tracks.length) { albumFlags.push({ albumId: alb.id, albumTitle: alb.title || '', ownerId: alb.ownerId || '', flags: ['EMPTY_ALBUM'] }); continue; }
        const dupUrl: Record<string, number> = {}, dupId: Record<string, number> = {};
        for (const t of tracks) { if (t?.url) dupUrl[t.url] = (dupUrl[t.url] || 0) + 1; if (t?.id) dupId[t.id] = (dupId[t.id] || 0) + 1; }
        for (const t of tracks) {
          if (trackId && t?.id !== trackId) continue;
          rows.push(await inspectTrack(alb, t, dupUrl, dupId));
        }
      }
      res.json({ ok: true, albums: albums.length, tracks: rows.length, rows, albumFlags });
    } catch (e: any) {
      res.status(500).json({ error: String(e?.message || e) });
    }
  });

  // Exact probe (drill-in): ffprobe the master for true duration/format/bitrate. Downloads the file,
  // so it's a per-track action, not part of the bulk report.
  app.post('/api/admin/media-health/probe', authMiddleware, express.json({ limit: '4kb' }), async (req: any, res: any) => {
    if (!(await fetchFirebaseDoc('admins', req.uid))) return res.status(403).json({ error: 'Admin access required' });
    const url = String(req.body?.url || '').trim();
    if (!/^https?:/i.test(url)) return res.status(400).json({ error: 'url required' });
    let tmp: string | null = null;
    try {
      tmp = await fetchToTmp(url, 'media');
      if (!tmp) return res.status(502).json({ error: 'could not fetch file' });
      const { json } = await runFfprobe(tmp);
      const a = (json?.streams || []).find((s: any) => s.codec_type === 'audio') || {};
      res.json({
        ok: true,
        durationSec: parseFloat(json?.format?.duration || '0') || 0,
        bitRate: Number(json?.format?.bit_rate) || null,
        formatName: json?.format?.format_name || '',
        codec: a.codec_name || '', sampleRate: Number(a.sample_rate) || null, channels: Number(a.channels) || null,
        sizeBytes: Number(json?.format?.size) || null,
      });
    } catch (e: any) {
      res.status(500).json({ error: String(e?.message || e) });
    } finally { if (tmp) fs.unlink(tmp).catch(() => {}); }
  });

  // Admin proposes replacing a track's file. Writes a pending request + notifies the CREATOR.
  // Does NOT change anything live — the swap only happens after the owner approves.
  app.post('/api/admin/media-repair/request', authMiddleware, express.json({ limit: '8kb' }), async (req: any, res: any) => {
    if (!(await fetchFirebaseDoc('admins', req.uid))) return res.status(403).json({ error: 'Admin access required' });
    const albumId = String(req.body?.albumId || '').trim();
    const trackId = String(req.body?.trackId || '').trim();
    const newUrl = String(req.body?.newUrl || '').trim();
    const note = String(req.body?.note || '').slice(0, 500);
    if (!albumId || !trackId || !newUrl) return res.status(400).json({ error: 'albumId, trackId, newUrl required' });
    if (!isAllowedMediaHost(newUrl)) return res.status(400).json({ error: 'replacement file must be on Plajah storage' });
    const alb = await firestoreGetDeep('albums', albumId);
    if (!alb) return res.status(404).json({ error: 'album not found' });
    const tracks = Array.isArray(alb.tracks) ? alb.tracks : [];
    const track = tracks.find((t: any) => t?.id === trackId);
    if (!track) return res.status(404).json({ error: 'track not found in album' });
    const ownerId = String(alb.ownerId || '');
    if (!ownerId) return res.status(409).json({ error: 'album has no owner to ask' });
    const now = Date.now();
    const requestId = await firestoreCreate('mediaRepairRequests', {
      albumId, trackId, ownerId, albumTitle: alb.title || '', trackTitle: track.title || '',
      adminUid: req.uid, oldUrl: typeof track.url === 'string' ? track.url : '', newUrl,
      note, status: 'pending', createdAt: now,
    });
    if (!requestId) return res.status(500).json({ error: 'could not create request' });
    // Notify the creator (SYSTEM notification; link resolves to the in-app approval surface).
    await firestoreCreate('notifications', {
      userId: ownerId, senderId: 'plajah-support', senderName: 'Plajah Support', senderPhoto: '',
      type: 'SYSTEM', title: 'File repair needs your approval',
      message: `Support wants to replace the file for "${track.title || 'your track'}" on "${alb.title || 'your release'}". Review and approve.`,
      link: 'MEDIA_REPAIR', targetId: requestId, isRead: false, timestamp: now,
    });
    res.json({ ok: true, requestId, ownerId });
  });

  // Owner lists THEIR pending repair requests (the approval inbox).
  app.get('/api/media-repair/mine', authMiddleware, async (req: any, res: any) => {
    try {
      const url = `https://firestore.googleapis.com/v1/projects/gen-lang-client-0665118474/databases/plajah-prod/documents:runQuery`;
      const body = { structuredQuery: { from: [{ collectionId: 'mediaRepairRequests' }], where: { compositeFilter: { op: 'AND', filters: [
        { fieldFilter: { field: { fieldPath: 'ownerId' }, op: 'EQUAL', value: { stringValue: req.uid } } },
        { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'pending' } } },
      ] } } } };
      const r = await fetch(url, { method: 'POST', headers: await firestoreAuthHeaders(), body: JSON.stringify(body) });
      const rows = (await r.json() as any[]) || [];
      const out = rows.filter(x => x.document).map(x => { const o: any = {}; for (const [k, v] of Object.entries(x.document.fields || {})) o[k] = fsValueToJs(v); o.id = x.document.name.split('/').pop(); return o; });
      res.json({ ok: true, requests: out });
    } catch (e: any) { res.status(500).json({ error: String(e?.message || e) }); }
  });

  // Owner approves/denies. Approve = swap the track's url (deep-preserving every other field) and
  // re-enqueue transcode. Only the OWNER of the album may respond; admins cannot self-approve.
  app.post('/api/media-repair/respond', authMiddleware, express.json({ limit: '4kb' }), async (req: any, res: any) => {
    const requestId = String(req.body?.requestId || '').trim();
    const approve = req.body?.approve === true;
    if (!requestId) return res.status(400).json({ error: 'requestId required' });
    const reqDoc = await firestoreGetDeep('mediaRepairRequests', requestId);
    if (!reqDoc) return res.status(404).json({ error: 'request not found' });
    if (String(reqDoc.ownerId) !== req.uid) return res.status(403).json({ error: 'not your request' });
    if (reqDoc.status !== 'pending') return res.json({ ok: true, already: reqDoc.status });
    const now = Date.now();
    if (!approve) {
      await firestorePatchDeep('mediaRepairRequests', requestId, { status: 'denied', resolvedAt: now });
      return res.json({ ok: true, applied: false });
    }
    const alb = await firestoreGetDeep('albums', String(reqDoc.albumId));
    const tracks = Array.isArray(alb?.tracks) ? alb!.tracks : [];
    const idx = tracks.findIndex((t: any) => t?.id === reqDoc.trackId);
    if (idx < 0) {
      await firestorePatchDeep('mediaRepairRequests', requestId, { status: 'failed', error: 'track no longer exists', resolvedAt: now });
      return res.status(409).json({ error: 'track no longer exists in album' });
    }
    tracks[idx] = { ...tracks[idx], url: reqDoc.newUrl };
    const ok = await firestorePatchDeep('albums', String(reqDoc.albumId), { tracks });
    if (!ok) return res.status(500).json({ error: 'failed to update album' });
    // Re-enqueue transcode so the streaming ladder rebuilds from the corrected file.
    await firestoreWrite('choraStreams', String(reqDoc.trackId), { status: 'pending', updatedAt: now });
    await firestorePatchDeep('mediaRepairRequests', requestId, { status: 'approved', resolvedAt: now });
    res.json({ ok: true, applied: true });
  });

  // Admin lists repair requests (any status) to track outcomes.
  app.get('/api/admin/media-repair/list', authMiddleware, async (req: any, res: any) => {
    if (!(await fetchFirebaseDoc('admins', req.uid))) return res.status(403).json({ error: 'Admin access required' });
    try {
      const url = `https://firestore.googleapis.com/v1/projects/gen-lang-client-0665118474/databases/plajah-prod/documents/mediaRepairRequests?pageSize=100`;
      const r = await fetch(url, { headers: await firestoreAuthHeaders() });
      const j = await r.json() as any;
      const out = (j.documents || []).map((d: any) => { const o: any = {}; for (const [k, v] of Object.entries(d.fields || {})) o[k] = fsValueToJs(v); o.id = d.name.split('/').pop(); return o; })
        .sort((a: any, b: any) => (b.createdAt || 0) - (a.createdAt || 0));
      res.json({ ok: true, requests: out });
    } catch (e: any) { res.status(500).json({ error: String(e?.message || e) }); }
  });

  // Serve a transcoded asset from GCS with Range + permissive CORS (HLS playlists resolve their
  // relative segment URLs against this path). Playlists cache briefly; immutable media caches forever.
  app.options(['/api/chora/media/:trackId/*splat', '/api/chora/private-media/:trackId/*splat'], (_req: any, res: any) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Range');
    res.status(204).end();
  });
  app.get(['/api/chora/media/:trackId/*splat', '/api/chora/private-media/:trackId/*splat'], async (req: any, res: any) => {
    const trackId = String(req.params.trackId).replace(/[^\w\-]/g, '');
    // Express 5 named wildcard → req.params.splat is an array of the remaining path segments.
    const splat = (req.params as any).splat;
    const sub = (Array.isArray(splat) ? splat.join('/') : String(splat || '')).replace(/\.\.+/g, '').replace(/^\/+/, '');
    if (!trackId || !sub) return res.status(400).end();
    const privateMedia = req.path.startsWith('/api/chora/private-media/');
    if (privateMedia) {
      const stream: any = await firestoreRead('choraPrivateStreams', trackId);
      if (!stream?.mediaToken || !secretsEqual(String(req.query.access || ''), stream.mediaToken)) return res.status(403).end();
    }
    const token = await getGoogleAccessToken();
    if (!token) return res.status(503).end();
    try {
      const gcsUrl = `https://storage.googleapis.com/storage/v1/b/${STORAGE_BUCKET}/o/${encodeURIComponent(`${privateMedia ? 'chora-private' : 'chora-hls'}/${trackId}/${sub}`)}?alt=media`;
      const headers: any = { Authorization: `Bearer ${token}` };
      if (req.headers.range) headers.Range = req.headers.range;
      const g = await fetch(gcsUrl, { headers });
      if (!g.ok && g.status !== 206) return res.status(g.status === 404 ? 404 : 502).end();
      const ct = sub.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl'
        : sub.endsWith('.flac') ? 'audio/flac'
        : (sub.endsWith('.m4s') || sub.endsWith('.m4a') || sub.endsWith('.mp4')) ? 'audio/mp4'
        : (g.headers.get('content-type') || 'application/octet-stream');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Type', ct);
      res.setHeader('Cache-Control', privateMedia ? 'private, no-store' : sub.endsWith('.m3u8') ? 'public, max-age=60' : 'public, max-age=31536000, immutable');
      const cr = g.headers.get('content-range'); if (cr) res.setHeader('Content-Range', cr);
      const cl = g.headers.get('content-length'); if (cl) res.setHeader('Content-Length', cl);
      res.status(g.status === 206 ? 206 : 200);
      // Pipe the GCS response straight through instead of buffering the whole segment in memory
      // first (the old `Buffer.from(await g.arrayBuffer())`) — that forced every HLS segment
      // fetch to pay full GCS-to-server latency THEN full server-to-client latency serially
      // instead of overlapping them, adding real per-segment delay on every play.
      if (!g.body) return res.end();
      const upstream = Readable.fromWeb(g.body as any);
      // Every listener hits this route once per segment, and aborts are the norm here —
      // seeking, skipping a track, closing the tab. Without destroying the upstream on
      // close, each of those strands an open GCS stream on the instance.
      res.on('close', () => upstream.destroy());
      // A mid-pipe failure lands after the try/catch has already returned and after the
      // headers went out, so it arrives as an unhandled 'error' on the readable rather
      // than a 502. Swallow the request instead of letting it take the instance down.
      upstream.on('error', (err) => {
        console.warn('[Chora media] upstream stream error:', err?.message || err);
        res.destroy();
      });
      upstream.pipe(res);
    } catch (e: any) { res.status(502).end(); }
  });

  // ── Demucs 4-stem separation (the "studio quality for everyone" tier) ──────────────
  //
  // The separation itself runs in the plajah-demucs WORKER service, not here. Demucs needs
  // minutes of saturated CPU and ~8GB per song; running it in-process would blow this service's
  // 300s request timeout and an OOM would take the whole API down with it. See worker/DEPLOY.md.
  //
  // This service stays the only thing the browser talks to: it authenticates the user, vets the
  // source URL, and hands a job to the worker over service-to-service auth. Disabled until
  // DEMUCS_WORKER_URL is set, in which case the client falls back to on-device / instant stems.

  /** Hosts we'll pull source audio from. Without this the endpoint is an SSRF primitive: any
   *  signed-in user could make the worker fetch an arbitrary URL, including GCP metadata and
   *  anything else reachable from inside the VPC. */
  const stemSourceAllowed = (raw: string): boolean => {
    let u: URL;
    try { u = new URL(raw); } catch { return false; }
    if (u.protocol !== 'https:') return false;
    const extra = (process.env.DEMUCS_ALLOWED_HOSTS || '').split(',').map(h => h.trim()).filter(Boolean);
    const allowed = [
      'firebasestorage.googleapis.com',
      'storage.googleapis.com',
      `${STORAGE_BUCKET}.storage.googleapis.com`,
      ...extra,
    ];
    return allowed.includes(u.hostname);
  };

  /** Mint an identity token for the worker. Cloud Run rejects anything else, so the worker is
   *  unreachable from the open internet even though its stems land in a shared bucket. */
  const workerIdToken = async (audience: string): Promise<string | null> => {
    try {
      const res = await fetch(
        `http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=${encodeURIComponent(audience)}`,
        { headers: { 'Metadata-Flavor': 'Google' } },
      );
      return res.ok ? (await res.text()).trim() : null;
    } catch { return null; }
  };

  app.post('/api/crossover/stems', apiLimiter, authMiddleware, express.json(), async (req: any, res) => {
    const worker = (process.env.DEMUCS_WORKER_URL || '').replace(/\/+$/, '');
    if (!worker) {
      return res.status(501).json({ ok: false, message: 'Studio separation not enabled (set DEMUCS_WORKER_URL).' });
    }
    const url = req.body?.url;
    if (!url || typeof url !== 'string') return res.status(400).json({ ok: false, message: 'url required' });
    if (!stemSourceAllowed(url)) return res.status(400).json({ ok: false, message: 'audio must be hosted on Plajah storage' });

    // Alphanumeric only: the id becomes a GCS path segment and a URL param on the way back.
    const jobId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`.replace(/[^a-z0-9]/gi, '');
    try {
      const token = await workerIdToken(worker);
      const r = await fetch(`${worker}/jobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ jobId, url }),
      });
      if (!r.ok) return res.status(502).json({ ok: false, message: `worker rejected job (${r.status})` });
      await firestoreWrite('stemJobs', jobId, { ownerUid: req.uid, createdAt: Date.now() }, true);
      // Deliberately not awaiting the separation — it outlives this request by minutes. The
      // client polls the status route below.
      res.status(202).json({ ok: true, jobId, status: 'queued' });
    } catch (e: any) {
      res.status(502).json({ ok: false, message: String(e?.message || e) });
    }
  });

  const ownsStemJob = async (req: any, jobId: string): Promise<boolean> => {
    const job = await firestoreRead('stemJobs', jobId);
    return job?.ownerUid === req.uid || isPlatformAdminReq(req);
  };

  // Poll a separation. Reads the status doc the worker writes beside the stems, so it stays
  // correct across worker restarts and scale-to-zero.
  app.get('/api/crossover/stems/job/:jobId', apiLimiter, authMiddleware, async (req: any, res: any) => {
    const { jobId } = req.params;
    if (!/^[a-z0-9]+$/i.test(jobId)) return res.status(400).json({ ok: false, message: 'bad jobId' });
    if (!(await ownsStemJob(req, jobId))) return res.status(404).json({ ok: false, message: 'not found' });
    const buf = await gcsDownload(`demucs-stems/${jobId}/status.json`);
    if (!buf) return res.json({ ok: true, status: 'queued' });
    let status: any;
    try { status = JSON.parse(buf.toString()); } catch { return res.json({ ok: true, status: 'queued' }); }
    if (status?.status === 'done') {
      const base = (process.env.PUBLIC_API_BASE || trustedRequestOrigin(req)).replace(/\/+$/, '');
      const out: any = { ok: true, status: 'done' };
      for (const stem of (status.stems || [])) out[stem] = `${base}/api/crossover/stems/${jobId}/${stem}`;
      return res.json(out);
    }
    res.json({ ok: true, ...status });
  });

  // Stream a separated stem back (same-origin → no CORS headaches for the client). Behind auth:
  // stems are a paid-tier product derived from a user's own audio, and a bare jobId is not a
  // credential — this route previously served them to anyone who could guess one.
  app.get('/api/crossover/stems/:job/:stem', apiLimiter, authMiddleware, async (req: any, res: any) => {
    const { job, stem } = req.params;
    if (!/^[\w]+$/.test(job) || !['vocals', 'drums', 'bass', 'other'].includes(stem)) return res.status(400).end();
    if (!(await ownsStemJob(req, job))) return res.status(404).end();
    const buf = await gcsDownload(`demucs-stems/${job}/${stem}.wav`);
    if (!buf) return res.status(404).end();
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(buf);
  });

  // Finalize/repair — remux an unfinalized (crashed OBS/livestream) recording:
  // stream-copy + faststart + regenerated timestamps. (Deep moov-atom recovery,
  // e.g. untrunc, is a later upgrade.)
  app.post('/api/crossover/finalize', apiLimiter, authMiddleware, cxRaw, async (req: any, res) => {
    const name = decodeURIComponent(req.header('X-Crossover-Name') || 'input.mp4');
    const base = (name.replace(/\.[^.]+$/, '') || 'output').replace(/[^\w.\-]+/g, '_');
    const outPath = path.join(os.tmpdir(), `cx_fin_${cxRand()}.mp4`);
    let inPath: string | null = null;
    const cleanup = () => { for (const p of [inPath, outPath]) if (p) fs.unlink(p).catch(() => {}); };
    try {
      const mat = await cxMaterializeInput(req, 'mp4');
      if (typeof mat !== 'string') { cleanup(); return res.status(400).send(mat.error); }
      inPath = mat;
      const r = await runFfmpeg(['-y', '-fflags', '+genpts', '-i', inPath, '-c', 'copy', '-movflags', '+faststart', outPath], 3 * 60 * 1000);
      if (!r.ok) { cleanup(); return res.status(422).send(`finalize failed: ${r.err.slice(-600)}`); }
      const outBuf = await fs.readFile(outPath);
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Disposition', `attachment; filename="${base}_finalized.mp4"`);
      res.send(outBuf);
    } catch (e: any) {
      res.status(500).send(String(e?.message || e));
    } finally {
      cleanup();
    }
  });

  // Social video — a cover+audio MP4 for a shared album/track, so music plays INLINE on
  // Facebook/Instagram (which only autoplay video/mp4). Generated on first hit, cached in
  // Storage, served with Range support. og:video points here for music shares.
  app.get('/social-video', async (req, res) => {
    res.removeHeader('X-Frame-Options');
    res.setHeader('Content-Security-Policy', "frame-ancestors *");
    // ?probe=2 — fully synthetic encode (no downloads, no remote inputs) to isolate whether
    // the ffmpeg ENCODE crashes the instance vs. the input handling.
    if (req.query.probe === '2') {
      const out = path.join(os.tmpdir(), `probe_${Date.now()}.mp4`);
      const r = await new Promise<string>((resolve) => {
        let e = '';
        let p: ReturnType<typeof spawn>;
        try { p = spawn('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=blue:s=320x320:d=3', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', '3', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', out]); }
        catch (err: any) { return resolve(`spawn threw: ${err?.message || err}`); }
        p.stderr?.on('data', (d) => { e += d.toString(); });
        p.on('error', (err: any) => resolve(`spawn error: ${err?.message || err}`));
        p.on('close', async (code) => { try { const s = (await fs.stat(out)).size; fs.unlink(out).catch(() => {}); resolve(`exit ${code}, out ${s} bytes`); } catch { resolve(`exit ${code}, NO FILE\n${e.slice(-500)}`); } });
      });
      return res.type('text/plain').send(r);
    }
    // ?probe=1 — confirm ffmpeg is installed + runnable (no heavy generation).
    if (req.query.probe) {
      const out = await new Promise<string>((resolve) => {
        let o = '';
        let p: ReturnType<typeof spawn>;
        try { p = spawn('ffmpeg', ['-version']); } catch (e: any) { return resolve(`spawn threw: ${e?.message || e}`); }
        p.stdout?.on('data', (d) => { o += d.toString(); });
        p.on('error', (e: any) => resolve(`spawn error: ${e?.message || e}`));
        p.on('close', () => resolve(o.slice(0, 200) || 'ran, no output'));
      });
      return res.type('text/plain').send(out);
    }
    const { id, track } = req.query as any;
    if (!id) return res.status(404).send('Not Found');
    try {
      const dbData = await fetchFirebaseDoc('albums', String(id));
      const picked = dbData?.fields ? pickSocialTrack(dbData.fields, track ? String(track) : undefined) : null;
      if (!picked) return res.status(404).send('No media');
      const objectPath = `socialVideos/${String(id)}__${track ? String(track) : picked.trackId}.mp4`;
      const { buf, err } = await ensureSocialVideo(objectPath, picked.cover, picked.audio);
      if (!buf) {
        if (req.query.debug) return res.status(500).type('text/plain').send(`cover: ${picked.cover}\naudio: ${picked.audio}\n\nffmpeg err:\n${err}`);
        res.setHeader('Retry-After', '5');
        return res.status(503).send('Preparing preview');
      }

      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      const range = req.headers.range;
      const m = range ? /bytes=(\d+)-(\d*)/.exec(range) : null;
      if (m) {
        const start = parseInt(m[1], 10);
        const end = m[2] ? Math.min(parseInt(m[2], 10), buf.length - 1) : buf.length - 1;
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${buf.length}`);
        res.setHeader('Content-Length', String(end - start + 1));
        return res.end(buf.subarray(start, end + 1));
      }
      res.setHeader('Content-Length', String(buf.length));
      return res.end(buf);
    } catch { return res.status(500).send('Error'); }
  });

  // Meta-safe social card image — a gorgeous 1200×630 JPEG of the album/track/video
  // cover, rendered + cached in Cloud Storage. og:image / twitter:image point here so
  // Facebook & X always get a valid, correctly-sized image (raw covers are 20–30 MB
  // PNGs Facebook drops). ?debug=1 surfaces the ffmpeg error instead of redirecting.
  app.get('/social-image', async (req, res) => {
    const { type, id, track } = req.query as any;
    // Site-wide default card (used by index.html's default og:image).
    if (req.query.default || !id) {
      try {
        const { buf, err } = await ensureDefaultCard('socialImages/_default.jpg');
        if (!buf) {
          if (req.query.debug) return res.status(500).type('text/plain').send(`default card err:\n${err}`);
          return res.status(404).send('No image');
        }
        res.setHeader('Content-Type', 'image/jpeg');
        res.setHeader('Cache-Control', 'public, max-age=604800');
        res.setHeader('Content-Length', String(buf.length));
        return res.end(buf);
      } catch { return res.status(500).send('Error'); }
    }
    try {
      const t = String(type || 'album');
      const cover = await resolveShareCover(t, String(id), track ? String(track) : undefined);
      if (!cover) return res.status(404).send('No image');
      const key = `${t}__${String(id)}${track ? `__${String(track)}` : ''}`.replace(/[^a-zA-Z0-9_-]/g, '_');
      const objectPath = `socialImages/${key}.jpg`;
      const { buf, err } = await ensureSocialImage(objectPath, cover);
      if (!buf) {
        if (req.query.debug) return res.status(500).type('text/plain').send(`cover: ${cover}\n\nffmpeg err:\n${err}`);
        return res.redirect(302, cover); // last resort: original cover (better than a broken card)
      }
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Content-Length', String(buf.length));
      return res.end(buf);
    } catch { return res.status(500).send('Error'); }
  });

  // ── SOCIAL MIGRATION (services/socialMigrationServer.ts): Find-your-people (Bluesky/Mastodon follow graph),
  // batch follow, personal invites (/join/:code), and OG cards for /c/ /room/ /talk/ /party/ /live/ share links.
  // Registered BEFORE the SPA catch-all / Vite so crawlers get the rich card.
  {
    const { registerSocialMigrationRoutes } = await import('./services/socialMigrationServer.js');
    registerSocialMigrationRoutes({
      app, express, authMiddleware,
      firestoreAuthHeaders, firestoreIncrement: (p: string, inc: Record<string, number>) => firestoreIncrement(p, inc),
      loadFediverseAccounts: async (uid: string, idToken: string) => (await getFediverseAuth()).loadAccounts(uid, idToken),
      readIndexHtml: async () => {
        try { return await fs.readFile(path.join(__dirname, 'dist', 'index.html'), 'utf-8'); }
        catch { try { return await fs.readFile(path.join(__dirname, 'index.html'), 'utf-8'); } catch { return null; } }
      },
      publicHost, htmlEscape,
      isProduction: process.env.NODE_ENV === 'production',
    });
  }

  // Share landing — serves the SPA shell with OG/twitter:player meta injected so
  // a shared track link renders an inline player card on social. Crawlers read
  // the meta; humans are bounced to the canonical app URL so the full app loads.
  app.get('/share', async (req, res) => {
    const host = publicHost(req);
    // ?probe=meta — dump the resolved share fields (artist/owner) as JSON for debugging.
    if (req.query.probe === 'meta' && req.query.type && req.query.id) {
      try {
        const coll: Record<string, string> = { mix: 'albums', album: 'albums', track: 'albums', book: 'albums', movie: 'albums', video: 'videos', article: 'articles', game: 'games' };
        const doc = await fetchFirebaseDoc(coll[String(req.query.type)] || 'albums', String(req.query.id));
        const f: any = doc?.fields || {};
        const ownerId = f.ownerId?.stringValue || f.ownerUid?.stringValue || f.uid?.stringValue || f.creatorUid?.stringValue || f.artistId?.stringValue || null;
        let owner: any = null;
        if (ownerId) { const o = await fetchFirebaseDoc('users', ownerId); const of = o?.fields || {}; owner = { displayName: of.displayName?.stringValue, name: of.name?.stringValue, artistName: of.artistName?.stringValue, username: of.username?.stringValue, handle: of.handle?.stringValue }; }
        return res.json({ title: f.title?.stringValue, artist: f.artist?.stringValue, ownerId, owner });
      } catch (e: any) { return res.status(500).json({ error: String(e?.message || e) }); }
    }
    let html = '';
    try { html = await fs.readFile(path.join(__dirname, 'dist', 'index.html'), 'utf-8'); }
    catch {
      try { html = await fs.readFile(path.join(__dirname, 'index.html'), 'utf-8'); }
      catch { html = '<!DOCTYPE html><html><head></head><body></body></html>'; }
    }
    // Track whether asset-specific meta actually got injected. If injection throws or
    // no-ops (a transient Firestore blip), the html is the raw shell with the GENERIC
    // default tags — we must NOT let the CDN cache that for 5 min, or one bad scrape
    // poisons the preview for everyone until it expires (this is what bit us on Meta).
    let injected = false;
    try { const out = await injectMetaTags(html, req.query, host); if (out && out !== html) { html = out; injected = true; } } catch {}

    const { type, id, channel, ch, plajahId } = req.query as any;
    const isShareTarget = Boolean((type && id) || channel || ch || plajahId);
    if (isShareTarget) {
      // Preserve the full original query (ref/track/video/etc.) when bouncing to the app.
      const qsStr = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?') + 1) : '';
      const canonical = type === 'app' ? (String(id).toLowerCase() === 'home' ? '/' : `/?view=${encodeURIComponent(String(id).toLowerCase())}`) : `/?${qsStr}`;
      // Bounce real browsers to the canonical app URL; crawlers (no JS) keep the meta.
      const redirect = `<script>try{if(!/(bot|crawl|spider|facebookexternalhit|twitterbot|slackbot|discordbot|whatsapp|telegrambot|embedly|linkedinbot|pinterest|redditbot|googlebot|bingbot|applebot|skypeuripreview|vkshare|w3c_validator)/i.test(navigator.userAgent)){location.replace(${JSON.stringify(canonical)});}}catch(e){}</script>`;
      html = html.replace('</head>', `${redirect}\n</head>`);
    }
    // Cache successful cards for 5 min; never cache a failed/generic fallback (so a retry
    // or re-scrape immediately gets the real card instead of a stuck broken one).
    if (isShareTarget && !injected) res.set('Cache-Control', 'no-store, max-age=0');
    else res.set('Cache-Control', 'public, max-age=300');
    res.send(html);
  });

  // ── Open networks: public, non-/api paths must sit before the SPA fallback below ──
  // Podcasting 2.0 feeds, chapters, transcripts (/podcast/**) and Nostr NIP-05 (/.well-known/nostr.json).
  app.use(createPodcast20Router());
  // ActivityPub: WebFinger, NodeInfo, actors, outbox, inboxes (/.well-known/*, /nodeinfo/*, /ap/*). Parses its own raw body.
  app.use(createActivityPubRouter());
  const nostrNet = createNostr();
  app.get('/.well-known/nostr.json', nostrNet.nip05);

  // --- Vite Middleware ---

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    // In middleware mode Vite opens its own HMR websocket. Auto-find an open port
    // starting at 24678 (or VITE_HMR_PORT) so multiple concurrent dev instances
    // or previous runs never fail with EADDRINUSE on 24678.
    const baseHmrPort = Number(process.env.VITE_HMR_PORT) || 24678;
    const findOpenPort = async (start: number): Promise<number> => {
      const net = await import('net');
      return new Promise((resolve) => {
        const testServer = net.createServer();
        testServer.listen(start, () => {
          const p = (testServer.address() as any)?.port || start;
          testServer.close(() => resolve(p));
        });
        testServer.on('error', () => {
          resolve(findOpenPort(start + 1));
        });
      });
    };
    const hmrPort = await findOpenPort(baseHmrPort);
    const enableHmr = process.env.VITE_HMR === 'true';
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: enableHmr ? { port: hmrPort } : false },
      appType: 'spa',
    });
    app.use(async (req, res, next) => {
      // Intercept root in dev: inject meta tags if type is present,
      // or transform and serve index.html directly so it loads immediately.
      if (req.path === '/' || req.path === '') {
        try {
          const rawHtml = await fs.readFile(path.join(__dirname, 'index.html'), 'utf-8');
          const finalHtml = (req.query.type || req.query.channel || req.query.ch || req.query.plajahId)
            ? await injectMetaTags(rawHtml, req.query, req.get('host') || 'localhost')
            : rawHtml;
          const viteTransformed = await vite.transformIndexHtml(req.originalUrl, finalHtml);
          return res.status(200).set({ 'Content-Type': 'text/html' }).end(viteTransformed);
        } catch(e) {
          return next();
        }
      }
      next();
    });
    // Vite's SPA middleware serves index.html for any unmatched GET — but some
    // API routes (/api/fetch-rss, /api/cora, the MUSE agent) are registered
    // AFTER this point, so /api/* must skip Vite and fall through to them.
    // Without this, those endpoints return the HTML shell (e.g. RSS news
    // parsed to 0 items → "No articles found").
    app.use((req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/t/') || req.path === '/ads.txt') return next();
      // Vite's SPA fallback answers ANY unknown path with index.html — including a missing
      // on-device model file under /models/ (transformers.js then hands HTML to ONNX Runtime:
      // "protobuf parsing failed"). A model path that isn't in public/ is a 404, full stop.
      if (req.path.startsWith('/models/') && !existsSync(path.join(__dirname, 'public', decodeURIComponent(req.path)))) {
        return res.status(404).end();
      }
      return (vite.middlewares as any)(req, res, next);
    });
  } else {
    // Service worker files must never be HTTP-cached — the browser manages their own cache.
    // Stale sw.js means users keep running old code even after a deploy.
    app.use((req, res, next) => {
      if (/^\/(sw\.js|workbox-[^/]+\.js)$/.test(req.path)) {
        res.setHeader('Cache-Control', 'no-store');
      } else if (req.path.startsWith('/assets/')) {
        // Content-hashed filenames — safe to cache forever
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
      next();
    });

    app.use(express.static(path.join(__dirname, 'dist'), { index: false }));

    app.get('*all', async (req, res, next) => {
      // API routes registered after this catch-all (/api/fetch-rss, /api/cora,
      // MUSE agent) must not be served the SPA shell — let them resolve.
      if (req.path.startsWith('/api/') || req.path.startsWith('/t/') || req.path.startsWith('/i/') || req.path === '/ads.txt') return next();   // /t/* = public ticket page (ticketServer); /i/* = evite page (eviteServer)
      // Hosting falls back here for /assets/** it doesn't have (this container's own bundle hashes,
      // which differ from the hosting build). A hashed file that isn't in dist/ is a 404 — never the shell.
      if (req.path.startsWith('/assets/')) return res.status(404).end();
      try {
        let html = await fs.readFile(path.join(__dirname, 'dist', 'index.html'), 'utf-8');
        if (req.query.type || req.query.channel || req.query.ch || req.query.plajahId) {
           html = await injectMetaTags(html, req.query, req.get('host') || 'localhost');
        }
        // Event page social OG injection: /event/:eventId
        const pathParts = req.path.split('/').filter(Boolean);
        if (pathParts[0] === 'event' && pathParts[1]) {
          try {
            const eventDoc = await fetchFirebaseDoc('plajahEvents', pathParts[1]);
            if (eventDoc?.fields) {
              const ef = eventDoc.fields;
              const title = ef.title?.stringValue ?? 'Event on Plajah';
              const desc = ef.subtitle?.stringValue || ef.description?.stringValue?.slice(0, 160) || 'Get your tickets on Plajah';
              const image = ef.coverImage?.stringValue ?? '';
              const host = publicHost(req); // plajah.com, never the raw run.app host (breaks og:url canonical)
              const dateStr = ef.startDate?.integerValue ? new Date(parseInt(ef.startDate.integerValue)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : '';
              const venue = ef.venueName?.stringValue ?? ef.city?.stringValue ?? '';
              const richDesc = `${dateStr}${venue ? ` · ${venue}` : ''} — ${desc}`;
              const safeT = htmlEscape(title); const safeD = htmlEscape(richDesc); const safeI = htmlEscape(image); const safeH = htmlEscape(host); const safeEid = htmlEscape(pathParts[1]);
              const eventMeta = `
    <meta property="og:type" content="website" />
    <meta property="og:title" content="${safeT}" />
    <meta property="og:description" content="${safeD}" />
    <meta property="og:image" content="${safeI}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:url" content="https://${safeH}/event/${safeEid}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:site" content="@plajah" />
    <meta name="twitter:title" content="${safeT}" />
    <meta name="twitter:description" content="${safeD}" />
    <meta name="twitter:image" content="${safeI}" />
    <meta name="description" content="${safeD}" />`;
              // Strip default og/twitter tags first (same canonical-og:url trap as /profile above).
              html = html.replace(/[ \t]*<meta\s+(?:property|name)="(?:og:[^"]*|twitter:[^"]*)"[^>]*\/?>\s*/gi, '');
              html = html.replace('</head>', `${eventMeta}\n</head>`);
            }
          } catch {}
        }
        // Profile page social OG injection: /profile/:uid — the user's generated Stat Card becomes
        // the link preview (falls back to their photo). Mirrors the /event pattern above.
        if (pathParts[0] === 'profile' && pathParts[1]) {
          try {
            const userDoc = await fetchFirebaseDoc('users', pathParts[1]);
            if (userDoc?.fields) {
              const uf = userDoc.fields;
              const name = uf.displayName?.stringValue || 'Creator';
              const title = `${name} on Plajah`;
              const desc = (uf.bio?.stringValue?.slice(0, 150)) || uf.tagline?.stringValue || `See ${name}'s music, film & books — and their trading card — on Plajah.`;
              const image = uf.statCardImageUrl?.stringValue || uf.photoURL?.stringValue || uf.coverArt?.stringValue || '';
              const host = publicHost(req); // plajah.com, never the raw run.app host (breaks og:url canonical)
              const safeT = htmlEscape(title); const safeD = htmlEscape(desc); const safeI = htmlEscape(image); const safeH = htmlEscape(host); const safeU = htmlEscape(pathParts[1]);
              const profileMeta = `
    <meta property="og:type" content="profile" />
    <meta property="og:title" content="${safeT}" />
    <meta property="og:description" content="${safeD}" />
    <meta property="og:image" content="${safeI}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:url" content="https://${safeH}/profile/${safeU}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:site" content="@plajah" />
    <meta name="twitter:title" content="${safeT}" />
    <meta name="twitter:description" content="${safeD}" />
    <meta name="twitter:image" content="${safeI}" />
    <meta name="description" content="${safeD}" />`;
              // Strip the base template's default og/twitter tags FIRST — otherwise the default
              // og:url (https://plajah.com/) survives and Facebook treats it as canonical, re-scraping
              // the homepage and showing the generic Plajah preview instead of this profile's card.
              html = html.replace(/[ \t]*<meta\s+(?:property|name)="(?:og:[^"]*|twitter:[^"]*)"[^>]*\/?>\s*/gi, '');
              html = html.replace('</head>', `${profileMeta}\n</head>`);
            }
          } catch {}
        }
        // Org home-screen address: /org/:id gets the org's own manifest, iOS icon and title so
        // "Add to Home Screen" / "Install" makes the church's icon, not Plajah's (services/orgAppIcon.ts).
        if (pathParts[0] === 'org' && pathParts[1] && pathParts.length === 2 && ORG_ID_RE.test(pathParts[1])) {
          try { const org = await orgForAppIcon(pathParts[1]); if (org) html = injectOrgHead(html, org); } catch {}
        }
        // Tell browsers to always revalidate index.html so they pick up new deploys
        res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.send(html);
      } catch (e) {
        res.status(500).send('Server Error');
      }
    });
  }


  // ── MUX Webhook — receives live stream state changes ──────────────────────
  // Register MUX webhook at: https://dashboard.mux.com/webhooks
  // Point it to: https://your-domain.com/api/mux/webhook
  app.post('/api/mux/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
    const sig = req.headers['mux-signature'] as string;
    const secret = process.env.MUX_WEBHOOK_SECRET;

    // Webhooks mutate privileged state: never accept them without a configured
    // secret, a valid signature, and a fresh timestamp.
    if (!secret) return res.status(503).json({ error: 'Webhook unavailable' });
    if (!sig) return res.status(401).json({ error: 'Missing signature' });
    {
      try {
        const body = req.body.toString('utf8');
        const ts = sig.split(',').find(p => p.startsWith('t='))?.split('=')[1];
        const v1 = sig.split(',').find(p => p.startsWith('v1='))?.split('=')[1];
        if (!ts || !v1) return res.status(400).json({ error: 'Invalid signature header' });
        if (!/^\d+$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > 300) {
          return res.status(401).json({ error: 'Stale signature' });
        }
        const crypto = await import('crypto');
        const expected = crypto.createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex');
        const actual = Buffer.from(v1, 'hex');
        const wanted = Buffer.from(expected, 'hex');
        if (actual.length !== wanted.length || !crypto.timingSafeEqual(wanted, actual)) {
          return res.status(401).json({ error: 'Signature mismatch' });
        }
      } catch (err) {
        console.error('[MUX webhook] Signature verification error:', err);
        return res.status(400).json({ error: 'Signature verification failed' });
      }
    }

    try {
      const event = JSON.parse(req.body.toString('utf8'));
      const { type, data } = event;

      // ── Firestore REST helpers (no admin SDK needed) ──────────────────────
      const projectId = process.env.VITE_FIREBASE_PROJECT_ID ?? 'gen-lang-client-0665118474';
      const dbId = process.env.VITE_FIREBASE_DB_ID ?? '(default)';
      const fsBase = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents`;

      // Query live_streams collection for a doc with muxStreamId == streamId
      const queryLiveStream = async (streamId: string) => {
        const url = `${fsBase}:runQuery`;
        const body = {
          structuredQuery: {
            from: [{ collectionId: 'live_streams' }],
            where: { fieldFilter: { field: { fieldPath: 'muxStreamId' }, op: 'EQUAL', value: { stringValue: streamId } } },
            limit: 1,
          },
        };
        const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const rows = await res.json();
        const doc = rows[0]?.document;
        return doc ? { name: doc.name, fields: doc.fields } : null;
      };

      const patchLiveDoc = async (docName: string, fields: Record<string, any>) => {
        const fieldPaths = Object.keys(fields);
        const mask = fieldPaths.map(f => `updateMask.fieldPaths=${f}`).join('&');
        const body = { fields: Object.fromEntries(fieldPaths.map(f => [f, fields[f]])) };
        await fetch(`https://firestore.googleapis.com/v1/${docName}?${mask}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        });
      };

      if (type === 'video.live_stream.active') {
        const streamId = data?.id;
        if (streamId) {
          console.log(`[MUX] Stream ${streamId} is now ACTIVE`);
          try {
            const liveDoc = await queryLiveStream(streamId);
            if (liveDoc) {
              await patchLiveDoc(liveDoc.name, {
                isLive: { booleanValue: true },
                streamStatus: { stringValue: 'active' },
                liveStartedAt: { integerValue: String(Date.now()) },
              });
              console.log(`[MUX] Flipped isLive=true for stream ${streamId}`);
            }
          } catch (e: any) { console.error('[MUX webhook] Firestore update failed:', e.message); }
        }
      }

      if (type === 'video.live_stream.idle') {
        const streamId = data?.id;
        if (streamId) {
          console.log(`[MUX] Stream ${streamId} is now IDLE/ended`);
          try {
            const liveDoc = await queryLiveStream(streamId);
            if (liveDoc) {
              await patchLiveDoc(liveDoc.name, {
                isLive: { booleanValue: false },
                streamStatus: { stringValue: 'idle' },
                liveEndedAt: { integerValue: String(Date.now()) },
              });
              console.log(`[MUX] Flipped isLive=false for stream ${streamId}`);
            }
          } catch (e: any) { console.error('[MUX webhook] Firestore update failed:', e.message); }
        }
      }

      if (type === 'video.asset.ready') {
        // VOD asset finished processing — update video doc with final playback ID
        const assetId = data?.id;
        const playbackId = data?.playback_ids?.[0]?.id;
        if (assetId && playbackId) {
          console.log(`[MUX] Asset ${assetId} ready with playbackId ${playbackId}`);
          await handleMuxAssetReadyForPublicDomain(
            assetId,
            playbackId,
            typeof data?.passthrough === 'string' ? data.passthrough : undefined,
            typeof data?.duration === 'number' ? Math.round(data.duration) : undefined
          ).catch((e: any) => console.warn('[MUX webhook] Public domain ready handler note:', e?.message));
          try {
            // Find video doc with muxAssetId == assetId and update playbackId
            const url = `${fsBase}:runQuery`;
            const body = {
              structuredQuery: {
                from: [{ collectionId: 'videos' }],
                where: { fieldFilter: { field: { fieldPath: 'muxAssetId' }, op: 'EQUAL', value: { stringValue: assetId } } },
                limit: 1,
              },
            };
            const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
            const rows = await res.json();
            const videoDoc = rows[0]?.document;
            if (videoDoc) {
              // Mux reports the real picture shape; Shorts (services/reello/shortForm) depend on it, and an
              // upload whose browser probe couldn't read the file has no other source for it.
              const vt = Array.isArray(data?.tracks) ? data.tracks.find((t: any) => t?.type === 'video') : null;
              const ar = String(data?.aspect_ratio || '').match(/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/);
              const w = Number(vt?.max_width) || (ar ? Number(ar[1]) : 0);
              const h = Number(vt?.max_height) || (ar ? Number(ar[2]) : 0);
              const shape = w > 0 && h > 0 ? (w / h < 0.9 ? 'VERTICAL' : w / h <= 1.1 ? 'SQUARE' : 'HORIZONTAL') : '';
              await patchLiveDoc(videoDoc.name, {
                muxPlaybackId: { stringValue: playbackId },
                status: { stringValue: 'ready' },
                ...(shape ? { aspectRatio: { stringValue: shape } } : {}),
                ...(!videoDoc.fields?.duration && typeof data?.duration === 'number' ? { duration: { integerValue: String(Math.round(data.duration)) } } : {}),
              });
            }
          } catch (e: any) { console.error('[MUX webhook] Video update failed:', e.message); }

          // Story Intelligence: a movie upload's analysis job waits as WAITING_MEDIA until its
          // asset is streamable. Album ids contain underscores so the sys_{albumId}_{trackId}
          // doc id can't be parsed reliably — instead sweep the (tiny) WAITING_MEDIA set and
          // let enqueueIfReady re-check each album for a ready playbackId. Idempotent.
          try {
            const jq = await fetch(`${fsBase}:runQuery`, {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ structuredQuery: {
                from: [{ collectionId: 'taleoAnalysis' }],
                where: { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'WAITING_MEDIA' } } },
                limit: 10,
              } }),
            });
            const jrows = await jq.json();
            for (const row of (Array.isArray(jrows) ? jrows : [])) {
              const aid = row?.document?.fields?.albumId?.stringValue;
              if (aid) taleoEnqueueIfReady(aid).catch(() => {});
            }
          } catch (e: any) { console.warn('[MUX webhook] story-intel enqueue sweep failed:', e?.message); }
          // Reello Story Intelligence: uploads waiting on this transcode pick up where they stopped.
          reelloIntelSweep().catch(() => {});
        }
      }

      res.json({ received: true });
    } catch (err) {
      console.error('[MUX webhook] Parse error:', err);
      res.status(400).json({ error: 'Invalid webhook payload' });
    }
  });

  // ── Stripe: Club Membership Checkout ─────────────────────────────────────
  // ── Live Stream Tip — instant one-time payment to creator ────────────────────
  app.post('/api/stripe/live-tip', authMiddleware, express.json(), async (req: any, res) => {
    try {
      const { creatorUid, amount, title } = req.body;
      if (!creatorUid || typeof amount !== 'number' || !Number.isInteger(amount) || amount < 100 || amount > 50000) {
        return res.status(400).json({ error: 'Tip must be between $1.00 and $500.00' });
      }
      // Pay the creator's OWN connected account (looked up here), never an account id the client sent.
      const creator = await firestoreRead('users', String(creatorUid));
      const creatorStripeAccountId = creator?.stripeConnectAccountId as string | undefined;
      if (!creatorStripeAccountId) return res.status(400).json({ error: 'This creator has not set up payouts yet' });
      const tipFees = saleBreakdown(amount, await sellerHasPlajahPlus(String(creatorUid)));
      const platformFee = tipFees.applicationFeeCents;
      const stripe = getStripe();
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        payment_method_types: ['card'],
        line_items: [{
          price_data: {
            currency: 'usd',
            product_data: { name: `💸 Live tip${title ? ` — ${title}` : ''}` },
            unit_amount: amount,
          },
          quantity: 1,
        }],
        payment_intent_data: {
          ...(platformFee > 0 ? { application_fee_amount: platformFee } : {}),
          transfer_data: { destination: creatorStripeAccountId },
          metadata: { type: 'live_tip', creatorUid, senderUid: req.uid ?? '' },
        },
        // The webhook reads session.metadata — without this the tip was never recorded.
        metadata: { type: 'live_tip', creatorUid, uid: req.uid ?? '', title: String(title || '').slice(0, 120), route: 'direct', platformFeePct: String(tipFees.feePct), platformFeeCents: String(tipFees.platformFeeCents), processingCents: String(tipFees.processingCents) },
        success_url: `${process.env.VITE_APP_URL ?? 'https://plajah.com'}?tip=success`,
        cancel_url: `${process.env.VITE_APP_URL ?? 'https://plajah.com'}?tip=cancelled`,
      });
      res.json({ url: session.url });
    } catch (err: any) {
      console.error('/api/stripe/live-tip', err.message);
      res.status(500).json({ error: err.message });
    }
  });

  // ── Stripe Terminal connection token — card-present POS. The reader is registered to the BUSINESS's
  // connected account, so the token is minted ON that account (Connect direct). The register's card
  // seam calls this once it has a paired reader; without hardware it's simply never invoked.
  app.post('/api/stripe/terminal/connection-token', authMiddleware, express.json(), async (req: any, res) => {
    try {
      // Only register staff of a business may mint a token, and only on that business's own
      // connected account (resolved here, like /api/store/create-order) — never an id from the body.
      const businessUid = String(req.body?.businessUid || '');
      if (!businessUid) return res.status(400).json({ error: 'businessUid is required' });
      const actor = await resolveRegisterActor(req, businessUid, 'RING_SALES');
      if (actor.ok === false) return res.status(actor.status).json({ error: actor.error, code: actor.code });
      let connectedAccountId: string | undefined = await orgStripeAccount(businessUid);
      if (!connectedAccountId) { const u = await firestoreRead('users', businessUid); connectedAccountId = u?.stripeConnectAccountId; }
      if (!connectedAccountId) return res.status(400).json({ error: 'This shop has not connected Stripe payouts yet.' });
      const stripe = getStripe();
      const token = await stripe.terminal.connectionTokens.create({}, { stripeAccount: connectedAccountId });
      res.json({ secret: token.secret });
    } catch (err: any) {
      console.error('/api/stripe/terminal/connection-token', err.message);
      res.status(500).json({ error: err.message });
    }
  });

  // ── Store inventory spine — ONE stock-safe path for the online store, kiosk and POS ───────────────
  // Rules live in services/inventoryCore.ts (pure + unit-tested). Every line is re-loaded from
  // storeProducts (variants intact via the deep reader — firestoreRead flattens arrays of maps) and
  // priced/stock-checked server-side; the client never sets a price or claims stock.
  const loadStoreProduct = async (id: string): Promise<any | null> => {
    const d = await firestoreGetDeep('storeProducts', id);
    return d ? { ...d, id } : null;
  };

  /** Merge duplicate (product, variant) requests, then price + stock-check each. */
  const priceStoreLines = async (
    rawItems: any[], businessUid: string, opts: { allowInactive?: boolean; ignoreStock?: boolean } = {},
  ): Promise<{ ok: true; lines: any[]; products: Map<string, any>; subtotalCents: number } | { ok: false; status: number; error: string; code?: string; available?: number }> => {
    const want = new Map<string, { productId: string; variantId?: string; qty: number }>();
    for (const it of rawItems.slice(0, 60)) {
      const productId = String(it?.productId || ''), variantId = it?.variantId ? String(it.variantId) : undefined;
      if (!productId) continue;
      const key = `${productId}|${variantId || ''}`;
      const cur = want.get(key);
      const qty = Math.max(1, Math.floor(Number(it?.qty ?? it?.quantity) || 0));
      if (cur) cur.qty += qty; else want.set(key, { productId, variantId, qty });
    }
    if (!want.size) return { ok: false, status: 400, error: 'No valid items.' };
    const products = new Map<string, any>();
    const lines: any[] = [];
    let subtotalCents = 0;
    for (const req of want.values()) {
      if (!products.has(req.productId)) products.set(req.productId, await loadStoreProduct(req.productId));
      const r = resolveInventoryLine(products.get(req.productId), req, { sellerId: businessUid, ...opts });
      if (r.ok === false) return { ok: false, status: r.code === 'NOT_FOUND' || r.code === 'WRONG_SELLER' || r.code === 'BAD_PRICE' ? 400 : 409, error: r.error, code: r.code, available: r.available };
      lines.push(r.line);
      subtotalCents += r.line.unitAmount * r.line.qty;
    }
    return { ok: true, lines, products, subtotalCents };
  };

  /** Owner-entered register settings (tax etc.) live on businesses/{uid}.registerSettings (JSON string). */
  const loadRegisterSettings = async (businessUid: string): Promise<{ tax: TaxSettings; refundApprovalCents: number; discountLimitPct: number; tipPresets: number[] }> => {
    let raw: any = null;
    try { const d = await firestoreRead('businesses', businessUid); raw = d?.registerSettings ? (typeof d.registerSettings === 'string' ? JSON.parse(d.registerSettings) : d.registerSettings) : null; } catch { /* default: no tax */ }
    return { tax: parseTaxSettings(raw?.tax), refundApprovalCents: Number.isFinite(Number(raw?.refundApprovalCents)) ? Math.max(0, Math.round(Number(raw.refundApprovalCents))) : 5000, discountLimitPct: Number.isFinite(Number(raw?.discountLimitPct)) ? Math.max(0, Math.min(100, Number(raw.discountLimitPct))) : DEFAULT_DISCOUNT_LIMIT_PCT, tipPresets: Array.isArray(raw?.tipPresets) ? raw.tipPresets.map(Number).filter((n: number) => n > 0 && n <= 100).slice(0, 4) : [15, 18, 20] };
  };
  /** Tax inputs for priced lines: gross cents + the product's taxClass / snapEligible. */
  const taxInputs = (lines: any[], products: Map<string, any>) => lines.map(l => {
    const p = products.get(l.productId) || {};
    return { grossCents: l.unitAmount * l.qty, taxClass: normalizeTaxClass(p.taxClass), snapEligible: !!p.snapEligible };
  });

  /**
   * Apply a sale to stock: atomic decrement (total + per-variant), a ledger entry per line, and a
   * heads-up to the seller when something runs low/out. IDEMPOTENT per (order, line) — the ledger doc
   * id is deterministic, so a retried webhook can never double-decrement. Returns true if any line
   * went below zero (oversold) so the caller can flag the order.
   */
  const applyStockSale = async (
    lines: any[], ctx: { orderId: string; sellerId: string; reason: 'SALE' | 'POS_SALE'; by?: string },
  ): Promise<boolean> => {
    let oversold = false;
    for (const li of lines) {
      try {
        const moveId = `${ctx.orderId}_${li.productId}_${li.variantId || 'base'}`.slice(0, 200);
        const p = await loadStoreProduct(li.productId);
        if (!p) continue;
        const inc = planDecrementInventory(p, li.variantId || undefined, li.qty);
        if (inc.stock === undefined) {                                       // untracked: just count the sale (once)
          const claim = await firestoreCreateOnce('stockMoves', moveId, { sellerId: ctx.sellerId, productId: li.productId, productTitle: String(p.title || ''), delta: 0, before: 0, after: 0, reason: ctx.reason, orderId: ctx.orderId, at: Date.now(), untracked: true });
          if (claim === 'created') await firestoreIncrement(`storeProducts/${li.productId}`, inc);
          continue;
        }
        const seed = variantStockSeedInventory(p);                           // pre-variantStock products
        if (seed) { await firestorePatchDeep('storeProducts', li.productId, { variantStock: seed }); p.variantStock = seed; }
        const before = li.variantId && p.variants?.length
          ? Number(p.variantStock?.[li.variantId] ?? (p.variants.find((v: any) => v.id === li.variantId)?.stock ?? 0))
          : Number(p.stock ?? 0);
        const after = before - li.qty;
        // The ledger entry IS the lock: create-only, so a retried/concurrent webhook that loses the race
        // skips this line instead of double-decrementing. If the decrement then fails we release the claim.
        const claim = await firestoreCreateOnce('stockMoves', moveId, {
          sellerId: ctx.sellerId, productId: li.productId, productTitle: String(p.title || ''),
          ...(li.variantId ? { variantId: li.variantId, variantName: li.variantName || '' } : {}),
          delta: -li.qty, before, after, reason: ctx.reason, orderId: ctx.orderId, ...(ctx.by ? { by: ctx.by } : {}), at: Date.now(),
        });
        if (claim !== 'created') continue;                                   // already applied (or ledger unavailable)
        const ok = await firestoreIncrement(`storeProducts/${li.productId}`, inc);
        if (!ok) { await firestoreDeleteDoc('stockMoves', moveId); continue; }
        if (after < 0 && !p.allowBackorder) oversold = true;
        // Seller alert only when this sale CROSSES a threshold (not on every sale below it).
        const t = typeof p.lowStockThreshold === 'number' ? p.lowStockThreshold : 5;
        const label = li.variantName ? `${p.title} (${li.variantName})` : p.title;
        const crossed = after <= 0 && before > 0 ? 'out' : after <= t && before > t ? 'low' : null;
        if (crossed && !p.allowBackorder) {
          await firestoreCreate('notifications', {
            userId: ctx.sellerId, senderId: 'plajah-store', senderName: 'Plajah Store', senderPhoto: '', type: 'SYSTEM',
            title: crossed === 'out' ? `Sold out: ${label}` : `Running low: ${label}`,
            message: crossed === 'out' ? `${label} just sold out. Restock to keep selling.` : `Only ${Math.max(0, after)} of ${label} left.`,
            link: p.sellerType === 'ORG' ? 'BUSINESS_DASHBOARD' : 'DASHBOARD', targetId: li.productId, isRead: false, timestamp: Date.now(),
          }).catch(() => {});
        }
      } catch (e: any) { console.error('[store] applyStockSale line failed', li?.productId, e?.message || e); }
    }
    return oversold;
  };

  // ── Store order — the spine for in-store kiosk + POS + online store ───────────────
  // Stripe Connect DIRECT: funds settle straight to the BUSINESS's connected account; Plajah never
  // holds them (optional application fee only). Lines are priced + stock-checked SERVER-SIDE (variants
  // included); stock is decremented by the webhook once paid.
  const STORE_APP_FEE_BPS = 0; // Plajah's per-order platform fee in basis points (200 = 2%). 0 = none at launch.
  const SHIP_FLAT_CENTS = 599, FREE_SHIP_OVER_CENTS = 5000;   // mirrors the storefront copy: "$5.99, free over $50"
  app.post('/api/store/create-order', authMiddleware, express.json(), async (req: any, res) => {
    try {
      const customerUid: string = req.uid;
      const { businessUid, items, fulfillment, note, customerName } = req.body || {};
      if (!businessUid || !Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'businessUid and items are required.' });
      }
      // Resolve the business's connected Stripe account — the money goes straight to them.
      const acct = await shopPayoutAccount(b);
      if (!acct) return res.status(400).json({ error: STRIPE_TEST_MODE ? 'Stripe test mode: set STRIPE_TEST_DESTINATION (run scripts/stripeTestSetup.mjs).' : 'This shop has not connected Stripe payouts yet.' });

      const priced = await priceStoreLines(items, businessUid);
      if (priced.ok === false) return res.status(priced.status).json({ error: priced.error, code: priced.code, available: priced.available });
      const { lines, products, subtotalCents } = priced;
      const needsShipping = fulfillment === 'SHIP' && lines.some(l => !products.get(l.productId)?.isDigital);
      const shippingCents = needsShipping ? (subtotalCents >= FREE_SHIP_OVER_CENTS ? 0 : SHIP_FLAT_CENTS) : 0;

      // Sales tax (owner-entered rates, server-computed). Digital/untaxed classes follow product.taxClass; shipping is not taxed here.
      const rsettings = await loadRegisterSettings(businessUid);
      const taxedOnline = computeTax(taxInputs(lines, products), rsettings.tax);
      const onlineTaxCents = rsettings.tax.inclusive ? 0 : taxedOnline.taxCents;   // inclusive prices already carry tax

      const lineItems = lines.map(l => ({
        price_data: {
          currency: 'usd',
          product_data: { name: l.variantName ? `${l.title} — ${l.variantName}` : l.title, ...(/^https:\/\//.test(l.image || '') && String(l.image).length < 2000 ? { images: [l.image] } : {}) },
          unit_amount: l.unitAmount,
        },
        quantity: l.qty,
      }));

      if (onlineTaxCents > 0) lineItems.push({ price_data: { currency: 'usd', product_data: { name: 'Sales tax' }, unit_amount: onlineTaxCents }, quantity: 1 } as any);
      const orderId = `so_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      const statusToken = nodeCrypto.randomBytes(24).toString('hex');
      const fees = storeOrderFees({ merchandiseCents: q.merchandiseCents, shippingCents: q.shippingCents, totalCents: q.totalCents }, await shopHasPlajahPlus(b));
      const origin = trustedRequestOrigin(req);
      const session = await getStripe().checkout.sessions.create({
        mode: 'payment',
        payment_method_types: ['card'],
        line_items: lineItems,
        expires_at: Math.floor(Date.now() / 1000) + 31 * 60,        // don't hold a cart for 24h
        ...(needsShipping ? {
          shipping_address_collection: { allowed_countries: ['US', 'CA', 'GB', 'AU', 'DE', 'FR', 'NL', 'IE', 'NZ', 'MX'] },
          shipping_options: [{ shipping_rate_data: { type: 'fixed_amount', fixed_amount: { amount: shippingCents, currency: 'usd' }, display_name: shippingCents ? 'Standard shipping' : 'Free shipping' } }],
        } : {}),
        payment_intent_data: {
          ...(appFee > 0 ? { application_fee_amount: appFee } : {}),
          transfer_data: { destination: acct },   // DIRECT to the business — Plajah never holds the funds
          metadata: { type: 'store_order', orderId, businessUid },
        },
        success_url: `${origin}/?order=success`,
        cancel_url: `${origin}/?order=cancelled`,
        metadata: { type: 'store_order', orderId, businessUid },
      });
      await firestoreWrite('storeOrders', orderId, {
        businessUid, customerUid,
        // buyerId/sellerId mirror customerUid/businessUid so the storeOrders security rules (which gate
        // read/update on buyerId==uid / sellerId==uid) permit the customer to read their orders and the
        // business to read + advance them.
        buyerId: customerUid, sellerId: businessUid,
        items: JSON.stringify(lines.map(l => ({ productId: l.productId, variantId: l.variantId || null, title: l.title, qty: l.qty, unitAmount: l.unitAmount, variantName: l.variantName || null, image: l.image || null }))),
        subtotalCents, shippingCents, taxCents: taxedOnline.taxCents, taxInclusive: !!rsettings.tax.inclusive,
        fulfillment: needsShipping ? 'SHIP' : 'PICKUP',
        note: String(note || '').slice(0, 500), customerName: String(customerName || '').slice(0, 120),
        status: 'PENDING_PAYMENT', createdAt: Date.now(), stripeSessionId: session.id, statusToken,
        ...(STRIPE_TEST_MODE ? { testMode: true } : {}),
      });
      res.json({ url: session.url, orderId });
    } catch (err: any) {
      console.error('/api/store/create-order', err.message);
      res.status(500).json({ error: err.message });
    }
  });


  // ── Online order back office: refunds, cancels, status + shipping emails, settings, codes ────────
  // Online orders are destination charges on Plajah's Stripe account, so only Plajah can refund them. The
  // seller asks here; the refund pulls the seller's share back from their account (reverse_transfer) and
  // Plajah returns its 5% on the refunded part. Card processing isn't returned by Stripe, as on every store.

  /** Put refunded/cancelled items back on the shelf through the stock ledger (create-once per refund line). */
  const restockOnlineLines = async (b: string, orderId: string, refundId: string, items: { productId: string; variantId?: string | null; qty: number }[], by: string): Promise<number> => {
    let restocked = 0;
    for (const it of items) {
      if (!it.productId || !(it.qty > 0)) continue;
      try {
        const p = await loadStoreProduct(it.productId);
        if (!p || p.sellerId !== b) continue;
        const moveId = restockMoveId(refundId, it.productId, it.variantId);
        const tracked = isTrackedInventory(p);
        const before = it.variantId && p.variants?.length ? Number(p.variantStock?.[it.variantId] ?? (p.variants.find((v: any) => v.id === it.variantId)?.stock ?? 0)) : Number(p.stock ?? 0);
        const claim = await firestoreCreateOnce('stockMoves', moveId, { sellerId: b, productId: it.productId, productTitle: String(p.title || ''), ...(it.variantId ? { variantId: it.variantId } : {}), delta: tracked ? it.qty : 0, before, after: tracked ? before + it.qty : before, reason: 'RETURN', orderId, refundId, by, at: Date.now() });
        if (claim !== 'created') continue;
        const inc: Record<string, number> = { soldCount: -it.qty };
        if (tracked) { inc.stock = it.qty; if (it.variantId && p.variants?.length && isSafeVariantIdInventory(it.variantId)) inc[`variantStock.${it.variantId}`] = it.qty; }
        const seed = tracked ? variantStockSeedInventory(p) : null;
        if (seed) await firestorePatchDeep('storeProducts', it.productId, { variantStock: seed });
        if (await firestoreIncrement(`storeProducts/${it.productId}`, inc)) restocked++; else await firestoreDeleteDoc('stockMoves', moveId);
      } catch (e: any) { console.error('[online refund] restock failed', e?.message || e); }
    }
    return restocked;
  };

  app.post('/api/store/orders/:id/refund', authMiddleware, express.json({ limit: '32kb' }), async (req: any, res) => {
    const orderId = String(req.params.id || '');
    try {
      const orders = restCas('storeOrders');
      const cur = await orders.get(orderId);
      if (!cur) return res.status(404).json({ error: 'Order not found.' });
      const b = String(cur.data.sellerId || '');
      const who = await shopCan(req, b, 'REFUNDS');
      if (who.ok === false) return res.status(who.status).json({ error: who.error });
      if (cur.data.source === 'POS') return res.status(400).json({ error: 'In-store sales are refunded at the register.' });
      const pi = String(cur.data.stripePaymentIntentId || '');
      if (!pi || ['PENDING_PAYMENT', 'EXPIRED'].includes(String(cur.data.status))) return res.status(400).json({ error: 'This order was never paid, so there is nothing to refund.' });

      const cancel = req.body?.cancel === true;
      if (cancel && !ONLINE_CANCELLABLE.has(String(cur.data.status))) return res.status(400).json({ error: 'This order has already shipped. Refund it instead, once the items come back.' });
      const restock = req.body?.restock !== false;
      const asked: any[] = cancel || req.body?.all === true ? remainingRefundLines(cur.data, restock) : (Array.isArray(req.body?.lines) ? req.body.lines.slice(0, 60) : []);
      const reqLines = asked.map((l: any) => ({ index: Math.floor(Number(l.index)), qty: Math.floor(Number(l.qty)), restock: restock && l.restock !== false }));
      const reason = (REFUND_REASONS as readonly string[]).includes(String(req.body?.reason)) ? String(req.body.reason) : (cancel ? 'OTHER' : 'CUSTOMER_RETURN');
      const key = String(req.body?.idempotencyKey || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60) || `${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
      const refundId = `orf_${orderId.slice(-16)}_${key}`.slice(0, 120);

      // 1) Reserve the refund on the order (CAS): two refunds at once can never pass what was paid.
      type Res = { ok: true; dup: boolean; entry: any; full: boolean; priorNet: number } | { ok: false; error: string };
      const reserve = await casUpdate<Res>(orders, orderId, c => {
        if (!c) return { abort: true, result: { ok: false, error: 'Order not found.' } };
        const log = refundLogOf(c);
        const dup = log.find((e: any) => e.id === refundId);
        if (dup) return { abort: true, result: { ok: true, dup: true, entry: dup, full: String(c.status) === 'REFUNDED' || String(c.status) === 'CANCELLED', priorNet: 0 } };
        const plan = planOnlineRefund(c, reqLines);
        if (plan.ok === false) return { abort: true, result: { ok: false, error: plan.error } };
        const entry = { id: refundId, lines: plan.plan.lines, allocations: plan.plan.allocations, amountCents: plan.plan.amountCents, taxCents: plan.plan.taxCents, at: Date.now(), by: who.by, reason, pending: true };
        const next = [...log, entry];
        const refunded = next.reduce((s: number, e: any) => s + (Number(e.amountCents) || 0), 0);
        const full = refunded >= Math.round(Number(c.totalCents) || 0);
        return {
          patch: { refundLog: JSON.stringify(next), refundedCents: refunded, refundCount: next.length, updatedAt: Date.now(), ...(full ? { status: cancel ? 'CANCELLED' : 'REFUNDED', statusBeforeRefund: String(c.status) } : { partiallyRefunded: true }) },
          result: { ok: true, dup: false, entry, full, priorNet: log.reduce((s: number, e: any) => s + (Number(e.amountCents) || 0) - (Number(e.taxCents) || 0), 0) },
        };
      });
      const r: Res | undefined = reserve.ok === true ? reserve.result : (reserve as any).result;
      if (!r) return res.status(409).json({ error: 'The order changed while refunding. Try again.' });
      if (r.ok === false) return res.status(400).json({ error: r.error });
      if (r.dup) return res.json({ ok: true, duplicate: true, refundId, amountCents: r.entry.amountCents });
      const amount = Math.round(Number(r.entry.amountCents) || 0);

      // 2) Move the money. Undo the reservation if Stripe says no.
      let stripeRefundId = '';
      let refundErr: any = null;
      try {
        const refund = await getStripe().refunds.create({ payment_intent: pi, amount, reverse_transfer: true, refund_application_fee: false, reason: 'requested_by_customer', metadata: { type: 'store_order', orderId, refundId } }, { idempotencyKey: refundId });
        stripeRefundId = refund.id;
      } catch (e: any) {
        refundErr = e;
        // A timeout can hide a refund Stripe did make. Look before undoing, so the order never under- or double-counts.
        try {
          const made = (await getStripe().refunds.list({ payment_intent: pi, limit: 100 }))?.data?.find((x: any) => x?.metadata?.refundId === refundId && x?.status !== 'failed' && x?.status !== 'canceled');
          if (made) stripeRefundId = String(made.id);
        } catch { /* fall through to the undo */ }
      }
      if (!stripeRefundId) {
        const e = refundErr;   // the refund did not happen
        await casUpdate(orders, orderId, c => {
          if (!c) return { abort: true, result: null };
          const next = refundLogOf(c).filter((x: any) => x.id !== refundId);
          const refunded = next.reduce((s: number, x: any) => s + (Number(x.amountCents) || 0), 0);
          return { patch: { refundLog: JSON.stringify(next), refundedCents: refunded, refundCount: next.length, partiallyRefunded: refunded > 0, ...(r.full ? { status: String(c.statusBeforeRefund || 'CONFIRMED') } : {}) }, result: null };
        }).catch(() => {});
        console.error('[online refund] stripe', e?.message || e);
        return res.status(502).json({ error: /insufficient|balance/i.test(String(e?.message)) ? 'Your Stripe balance is too low to cover this refund. Add funds in Stripe, then try again.' : 'Stripe could not make the refund. Nothing was charged back; try again.' });
      }
      await casUpdate(orders, orderId, c => {
        if (!c) return { abort: true, result: null };
        const next = refundLogOf(c).map((x: any) => (x.id === refundId ? { ...x, pending: false, stripeRefundId } : x));
        return { patch: { refundLog: JSON.stringify(next) }, result: null };
      }).catch(() => {});

      // 3) Plajah gives back its own fee on the refunded part.
      const platformFee = Math.round(Number(cur.data.platformFeeCents) || 0);
      const total = Math.round(Number(cur.data.totalCents) || 0);
      if (platformFee > 0 && total > 0) {
        try {
          const intent = await getStripe().paymentIntents.retrieve(pi, { expand: ['latest_charge'] });
          const feeId = idOf((intent.latest_charge as any)?.application_fee);
          const back = Math.min(platformFee, Math.round(platformFee * amount / total));
          if (feeId && back > 0) await getStripe().applicationFees.createRefund(feeId, { amount: back, metadata: { orderId, refundId } }, { idempotencyKey: `${refundId}_fee` });
        } catch (e: any) { console.error('[online refund] fee return failed', orderId, e?.message || e); }
      }

      // 4) Shelf, rewards, record, buyer notice.
      const ord = onlineRefundOrder(cur.data);
      const restockItems = (r.entry.lines as any[]).filter(l => l.restock && ord.lines[l.index]?.productId).map(l => ({ productId: ord.lines[l.index].productId, variantId: ord.lines[l.index].variantId, qty: l.qty }));
      const restocked = await restockOnlineLines(b, orderId, refundId, restockItems, who.by);
      const buyer = String(cur.data.buyerId || '');
      const earned = Number(cur.data.loyaltyPointsEarned) || 0;
      if (buyer && buyer !== 'guest' && earned > 0) {
        const claw = clawbackPoints({ earnedPoints: earned, orderNetCents: Math.max(1, total - (Number(cur.data.taxCents) || 0)), priorRefundNetCents: r.priorNet, thisRefundNetCents: amount - (Number(r.entry.taxCents) || 0) });
        if (claw > 0) await casUpdate<number>(restCas(`businesses/${b}/loyalty`), buyer, l => {
          const applied: string[] = jparse(l?.clawedRefunds, []);
          if (!l || applied.includes(refundId)) return { abort: true, result: 0 };
          const { newBalance, clawed } = applyClawback(Number(l.points) || 0, claw);
          return { patch: { points: newBalance, clawedRefunds: JSON.stringify([...applied, refundId].slice(-100)), updatedAt: Date.now() }, result: clawed };
        }).catch(() => {});
      }
      await firestoreCreateOnce('storeRefunds', refundId, {
        businessUid: b, sellerId: b, orderId, amountCents: amount, taxCents: Number(r.entry.taxCents) || 0, method: 'ORIGINAL', reason,
        note: String(req.body?.note || '').slice(0, 300), lines: JSON.stringify(r.entry.lines), allocations: JSON.stringify(r.entry.allocations),
        staffId: who.by, staffName: who.byName, approvedBy: '', createdAt: Date.now(), source: 'ONLINE', stripeRefundId, cancel,
      });
      const settings = await loadShopSettings(b);
      const shopName = await shopNameFor(b);
      const to = String(cur.data.customerEmail || '');
      if (to) await sendOrderEmailOnce(orderId, cancel ? 'CANCELLED' : 'REFUNDED', to, { shopName, orderId, lines: (r.entry.lines as any[]).filter(l => ord.lines[l.index]).map(l => ({ title: ord.lines[l.index].title, qty: l.qty, amountCents: l.amountCents })), refundCents: amount, orderUrl: orderStatusUrl(trustedRequestOrigin(req), cur.data), contactEmail: settings.contactEmail }, refundId);
      if (buyer && buyer !== 'guest') await firestoreCreate('notifications', { userId: buyer, senderId: b, senderName: shopName, senderPhoto: '', type: 'SYSTEM', title: cancel ? 'Order cancelled' : 'Refund on its way', message: `${shopName} ${cancel ? 'cancelled your order and refunded' : 'refunded'} $${(amount / 100).toFixed(2)} to your original payment.`, link: 'MY_ORDERS', targetId: orderId, isRead: false, timestamp: Date.now() }).catch(() => {});
      res.json({ ok: true, refundId, amountCents: amount, restocked, fullyRefunded: r.full, status: r.full ? (cancel ? 'CANCELLED' : 'REFUNDED') : String(cur.data.status) });
    } catch (err: any) { console.error('/api/store/orders/refund', err?.message || err); res.status(500).json({ error: 'Refund failed. Nothing was changed.' }); }
  });

  /** Advance an online order (packing → shipped → delivered / ready → picked up), emailing the buyer when it ships or is ready. */
  const ONLINE_NEXT: Record<string, Record<string, string>> = {
    SHIP: { CONFIRMED: 'PREPARING', PREPARING: 'OUT_FOR_DELIVERY', OUT_FOR_DELIVERY: 'DELIVERED' },
    PICKUP: { CONFIRMED: 'PREPARING', PREPARING: 'READY', READY: 'COMPLETED' },
  };
  app.post('/api/store/orders/:id/advance', authMiddleware, express.json({ limit: '8kb' }), async (req: any, res) => {
    try {
      const orderId = String(req.params.id || '');
      const o = await firestoreRead('storeOrders', orderId);
      if (!o) return res.status(404).json({ error: 'Order not found.' });
      const b = String(o.sellerId || '');
      const who = await shopCan(req, b, 'ORDERS');
      if (who.ok === false) return res.status(who.status).json({ error: who.error });
      const flow = ONLINE_NEXT[o.fulfillment === 'SHIP' ? 'SHIP' : 'PICKUP'];
      const to = String(req.body?.status || '');
      if (flow[String(o.status)] !== to) return res.status(409).json({ error: 'This order already moved on. Refresh to see where it is.' });
      const trackingNumber = String(req.body?.trackingNumber || '').replace(/[^A-Za-z0-9 -]/g, '').trim().slice(0, 40);
      const trackingCarrier = String(req.body?.trackingCarrier || '').slice(0, 30);
      await firestoreWrite('storeOrders', orderId, { status: to, updatedAt: Date.now(), ...(to === 'OUT_FOR_DELIVERY' ? { shippedAt: Date.now() } : {}), ...(trackingNumber ? { trackingNumber, trackingCarrier } : {}) });
      const email = String(o.customerEmail || '');
      if (email && (to === 'OUT_FOR_DELIVERY' || to === 'READY')) {
        const settings = await loadShopSettings(b);
        const url = trackingNumber ? trackingUrlInventory(trackingCarrier, trackingNumber) : null;
        await sendOrderEmailOnce(orderId, 'SHIPPED', email, {
          shopName: await shopNameFor(b), orderId, lines: orderLinesForEmail(o), ship: orderShipForEmail(o),
          tracking: trackingNumber ? { carrier: trackingCarrier, number: trackingNumber, url } : null,
          orderUrl: orderStatusUrl(trustedRequestOrigin(req), o), contactEmail: settings.contactEmail,
          ...(to === 'READY' ? { processing: settings.shipping.pickupNote || 'ready for pickup' } : {}),
        }, to);
      }
      res.json({ ok: true, status: to });
    } catch (err: any) { console.error('/api/store/orders/advance', err?.message || err); res.status(500).json({ error: 'Could not update the order.' }); }
  });

  /** A shop's public settings (policies, shipping, contact), ready to show. */
  app.get('/api/store/settings/:b', async (req: any, res) => {
    const b = String(req.params.b || '');
    const s = await loadShopSettings(b);
    s.shipFrom = parseShopSettings(null).shipFrom;   // never public
    // A signed-in manager of this shop also gets the private return address (for the settings panel).
    const authz = String(req.headers.authorization || '');
    if (authz.startsWith('Bearer ')) {
      const tok = await verifyFirebaseToken(authz.slice(7)).catch(() => null);
      if (tok?.uid) {
        req.uid = tok.uid;
        const who = await shopCan(req, b, 'INVENTORY');
        if (who.ok) {
          s.shipFrom = await loadShopShipFrom(b);
          return res.set('Cache-Control', 'private, no-store').json({ settings: s, returnPolicy: returnPolicyText(s.returns), shippingPolicy: shippingPolicyText(s.shipping) });
        }
      }
    }
    res.set('Cache-Control', 'public, max-age=60').json({ settings: s, returnPolicy: returnPolicyText(s.returns), shippingPolicy: shippingPolicyText(s.shipping) });
  });
  // ── Plajah+ for organizations and businesses ─────────────────────────────────────────────────────
  // Billing is the org's finance staff, or the business owner (a business id is the owner's uid).
  const plusBilling = async (req: any, b: string): Promise<{ ok: true; kind: 'ORG' | 'BUSINESS'; key: string } | { ok: false; status: number; error: string }> => {
    if (!b) return { ok: false, status: 400, error: 'Missing shop.' };
    const ent = await plusEntityFor(b);
    if (ent.kind === 'ORG') {
      const gate: any = await assertOrgFinanceAccess(req.uid, b).catch(() => ({ error: 'Could not check access.', status: 503 }));
      if (gate && 'error' in gate) return { ok: false, status: gate.status || 403, error: gate.error };
    } else if (req.uid !== b) return { ok: false, status: 403, error: 'Only the business owner can manage its Plajah+.' };
    return { ok: true, ...ent };
  };
  const plusPrice = (kind: 'ORG' | 'BUSINESS') => {
    const p = kind === 'ORG' ? process.env.STRIPE_PRICE_PLUS_ORG : process.env.STRIPE_PRICE_PLUS_BUSINESS;
    return p && p.startsWith('price_') && !p.startsWith('price_YOUR') ? p : '';
  };
  const plusRows = async (key: string) => (await queryFirebase('plajahPlusSubscriptions', [{ field: 'subscriberId', value: key }], 10).catch(() => [])) as any[];
  const LIVE_PLUS = ['active', 'trialing', 'past_due'];

  app.get('/api/plus/entity/:b', authMiddleware, async (req: any, res) => {
    const who = await plusBilling(req, String(req.params.b || ''));
    if (who.ok === false) return res.status(who.status).json({ error: who.error });
    const rows = await plusRows(who.key);
    const live = rows.filter(r => LIVE_PLUS.includes(String(r.status))).sort((a, c) => Number(c.currentPeriodEnd || 0) - Number(a.currentPeriodEnd || 0))[0];
    let price: { amountCents: number; interval: string } | null = null;
    const pid = plusPrice(who.kind) || (await checkoutPriceFor(getStripe(), 'entity_plus', 'month').catch(() => null))?.id || '';
    if (pid) { try { const p = await getStripe().prices.retrieve(pid); price = { amountCents: Number(p.unit_amount) || 0, interval: String(p.recurring?.interval || 'month') }; } catch { /* not shown */ } }
    res.set('Cache-Control', 'private, no-store').json({
      kind: who.kind, active: !!live, status: live ? String(live.status) : 'none',
      cancelAtPeriodEnd: !!live?.cancelAtPeriodEnd, currentPeriodEnd: Number(live?.currentPeriodEnd) || null,
      priceConfigured: !!pid, price,
    });
  });

  // ── Plajah store: plans, storage and downloads (routes/planStore.ts) ─────────────────────────────
  app.use('/api/store/plans', authMiddleware, express.json({ limit: '16kb' }), createPlanStoreRouter({
    stripe: () => getStripe(),
    priceId: key => priceForLookupKey(getStripe(), key),
    store: { get: path => fsGet(path), patch: (path, data) => fsPatch(path, data) },
    canBillOrg: async (uid, orgId) => {
      const gate: any = await assertOrgFinanceAccess(uid, orgId).catch(() => ({ error: 'Could not check access.', status: 503 }));
      return gate && 'error' in gate ? { ok: false, status: gate.status || 403, error: gate.error } : { ok: true, name: String(gate.org?.name || '') };
    },
    plusRows: uid => plusRows(uid),
    portalConfiguration: process.env.STRIPE_PORTAL_CONFIG_STORE || undefined,
    createCustomer: async ({ name, email, metadata }) => (await getStripe().customers.create({ ...(name ? { name } : {}), ...(email ? { email } : {}), metadata })).id,
    origin: req => trustedRequestOrigin(req),
    now: () => Date.now(),
  }));

  app.post('/api/plus/entity/:b/checkout', authMiddleware, async (req: any, res) => {
    try {
      const b = String(req.params.b || '');
      const who = await plusBilling(req, b);
      if (who.ok === false) return res.status(who.status).json({ error: who.error });
      if ((await plusRows(who.key)).some(r => LIVE_PLUS.includes(String(r.status)))) return res.status(409).json({ error: 'This already has Plajah+. Manage it from Billing.' });
      const price = plusPrice(who.kind) || (await checkoutPriceFor(getStripe(), 'entity_plus', req.body?.interval === 'year' ? 'year' : 'month').catch(() => null))?.id || '';
      if (!price) return res.status(400).json({ error: `Plajah+ for ${who.kind === 'ORG' ? 'organizations' : 'businesses'} isn't priced yet. Contact support.` });
      const meta = { type: 'plajahplus_entity', kind: who.kind, entityId: b, subscriberKey: who.key, uid: String(req.uid) };
      const origin = trustedRequestOrigin(req);
      const session = await getStripe().checkout.sessions.create({
        mode: 'subscription',
        payment_method_types: ['card'],
        line_items: [{ price, quantity: 1 }],
        ...(req.email ? { customer_email: String(req.email) } : {}),
        success_url: `${origin}/?subscription=success&plus=${who.kind === 'ORG' ? 'org' : 'business'}`,
        cancel_url: `${origin}/?subscription=cancelled`,
        metadata: meta,
        subscription_data: { metadata: meta },
      });
      res.json({ url: session.url });
    } catch (err: any) { console.error('/api/plus/entity/checkout', err?.message || err); res.status(500).json({ error: 'Could not start checkout. Try again.' }); }
  });

  app.post('/api/plus/entity/:b/portal', authMiddleware, async (req: any, res) => {
    try {
      const who = await plusBilling(req, String(req.params.b || ''));
      if (who.ok === false) return res.status(who.status).json({ error: who.error });
      const customer = (await plusRows(who.key)).map(r => String(r.stripeCustomerId || '')).find(Boolean);
      if (!customer) return res.status(404).json({ error: 'No Plajah+ billing found.' });
      const s = await getStripe().billingPortal.sessions.create({ customer, return_url: `${trustedRequestOrigin(req)}/` });
      res.json({ url: s.url });
    } catch (err: any) { console.error('/api/plus/entity/portal', err?.message || err); res.status(500).json({ error: 'Could not open billing. Try again.' }); }
  });

  app.post('/api/store/settings/:b', authMiddleware, express.json({ limit: '16kb' }), async (req: any, res) => {
    const b = String(req.params.b || '');
    const who = await shopCan(req, b, 'INVENTORY');
    if (who.ok === false) return res.status(who.status).json({ error: who.error });
    const s = parseShopSettings({ ...req.body?.settings, updatedAt: Date.now() });
    const ok = await firestorePatchDeep('businesses', b, { storeSettings: JSON.stringify({ ...s, shipFrom: parseShopSettings(null).shipFrom }) })
      && await firestorePatchDeep('shopSecrets', b, { shipFrom: JSON.stringify(s.shipFrom), updatedAt: Date.now() });
    if (!ok) return res.status(503).json({ error: 'Could not save. Try again.' });
    res.json({ ok: true, settings: s, returnPolicy: returnPolicyText(s.returns), shippingPolicy: shippingPolicyText(s.shipping) });
  });

  // Discount codes (server-only collection: buyers can't list a shop's codes).
  app.get('/api/store/codes/:b', authMiddleware, async (req: any, res) => {
    const b = String(req.params.b || '');
    const who = await shopCan(req, b, 'INVENTORY');
    if (who.ok === false) return res.status(who.status).json({ error: who.error });
    const docs = await fsQueryDocs('storeCodes', [{ field: 'sellerId', op: 'EQUAL', value: b }], 300).catch(() => []);
    res.json({ codes: docs.map(d => { const { sellerId: _s, ...c } = d.data as any; return c; }).sort((x: any, y: any) => (y.createdAt || 0) - (x.createdAt || 0)) });
  });
  app.post('/api/store/codes/:b', authMiddleware, express.json({ limit: '4kb' }), async (req: any, res) => {
    const b = String(req.params.b || '');
    const who = await shopCan(req, b, 'INVENTORY');
    if (who.ok === false) return res.status(who.status).json({ error: who.error });
    if (req.body?.action === 'toggle' || req.body?.action === 'delete') {
      const c = normalizeShopCode(req.body?.code);
      if (!c) return res.status(400).json({ error: 'Which code?' });
      if (req.body.action === 'delete') { await firestoreDeleteDoc('storeCodes', `${b}_${c}`); return res.json({ ok: true }); }
      const ok = await firestorePatchDeep('storeCodes', `${b}_${c}`, { active: req.body?.active === true });
      return ok ? res.json({ ok: true }) : res.status(503).json({ error: 'Could not save.' });
    }
    const parsed = parseShopCode(req.body);
    if (parsed.ok === false) return res.status(400).json({ error: parsed.error });
    const made = await firestoreCreateOnce('storeCodes', `${b}_${parsed.code.code}`, { ...parsed.code, sellerId: b } as any);
    if (made === 'exists') return res.status(409).json({ error: 'That code already exists.' });
    if (made !== 'created') return res.status(503).json({ error: 'Could not save. Try again.' });
    res.json({ ok: true, code: parsed.code });
  });

  /** An org's home-screen app: its own web-app manifest (name, icons, opens /org/<id>). services/orgAppIcon.ts. */
  app.get('/api/org-app/:orgId/manifest.webmanifest', async (req, res) => {
    const orgId = String(req.params.orgId || '');
    if (!ORG_ID_RE.test(orgId)) return res.status(404).end();
    const org = await orgForAppIcon(orgId);
    if (!org) return res.status(404).end();
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.type('application/manifest+json').send(JSON.stringify(buildOrgManifest(org)));
  });

  /** The buyer's order page from their email (works for guests): status, tracking, downloads, refunds, policy. */
  app.get('/o/:token', async (req, res, next) => {
    try {
      const token = String(req.params.token || '');
      if (!/^[a-f0-9]{48}$/.test(token)) return next();
      const hits = await fsQueryDocs('storeOrders', [{ field: 'statusToken', op: 'EQUAL', value: token }], 1);
      const o = hits[0]?.data;
      if (!o) return res.status(404).type('html').send('<!doctype html><title>Order</title><p style="font-family:sans-serif;padding:24px">Order not found.</p>');
      const b = String(o.sellerId || '');
      const [shopName, settings] = await Promise.all([shopNameFor(b), loadShopSettings(b)]);
      const paid = !['PENDING_PAYMENT', 'EXPIRED'].includes(String(o.status));
      const downloads = paid && String(o.status) !== 'REFUNDED' && String(o.status) !== 'CANCELLED' ? await digitalDownloadsFor(o) : [];
      const STATUS: Record<string, string> = { PENDING_PAYMENT: req.query.paid ? 'Confirming your payment…' : 'Not paid', CONFIRMED: 'Order received', PREPARING: 'Being prepared', READY: 'Ready for pickup', OUT_FOR_DELIVERY: 'Shipped', DELIVERED: 'Delivered', COMPLETED: 'Picked up', REFUNDED: 'Refunded', CANCELLED: 'Cancelled' };
      const lines = orderLinesForEmail(o);
      const turl = o.trackingNumber ? trackingUrlInventory(String(o.trackingCarrier || ''), String(o.trackingNumber)) : null;
      const m = (c: any) => `$${((Number(c) || 0) / 100).toFixed(2)}`;
      const addr = orderShipForEmail(o);
      const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">${String(o.status) === 'PENDING_PAYMENT' && req.query.paid ? '<meta http-equiv="refresh" content="4">' : ''}<title>Order ${escHtml(shortOrderId(hits[0].id))} - ${escHtml(shopName)}</title>
<style>body{font-family:-apple-system,Segoe UI,Roboto,sans-serif;background:#0a0a0f;color:#fff;margin:0;padding:24px}.c{max-width:520px;margin:0 auto;background:#15151d;border:1px solid #2a2a36;border-radius:20px;padding:22px}h1{font-size:22px;margin:4px 0 2px}.m{color:#9a9aab;font-size:13px}table{width:100%;border-collapse:collapse;font-size:14px;margin-top:10px}td{padding:4px 0}.r{text-align:right}a{color:#ff8c00}.pill{display:inline-block;padding:4px 12px;border-radius:999px;background:linear-gradient(135deg,#6B0099,#D40055 55%,#FF8C00);font-weight:700;font-size:13px;margin-top:10px}hr{border:0;border-top:1px solid #2a2a36;margin:14px 0}</style></head><body><div class="c">
<div class="m">${escHtml(shopName)}</div><h1>Order #${escHtml(shortOrderId(hits[0].id))}</h1><div class="m">${escHtml(new Date(Number(o.paidAt || o.createdAt) || Date.now()).toLocaleString('en-US'))}</div>
<div class="pill">${escHtml(STATUS[String(o.status)] || String(o.status))}</div>
${Number(o.refundedCents) > 0 ? `<p>Refunded ${m(o.refundedCents)} to your original payment.</p>` : ''}
${o.trackingNumber ? `<p>Tracking: ${escHtml(String(o.trackingCarrier || ''))} ${escHtml(String(o.trackingNumber))}${turl ? ` · <a href="${escHtml(turl)}" rel="noopener">Track package</a>` : ''}</p>` : ''}
<table>${lines.map(l => `<tr><td>${escHtml(l.qty)} × ${escHtml(l.title)}${l.variantName ? ` <span class="m">(${escHtml(l.variantName)})</span>` : ''}</td><td class="r">${m(l.amountCents)}</td></tr>`).join('')}</table><hr>
<table>${Number(o.discountCents) ? `<tr><td>Discount${o.discountCode ? ` (${escHtml(o.discountCode)})` : ''}</td><td class="r">-${m(o.discountCents)}</td></tr>` : ''}${Number(o.shippingCents) ? `<tr><td>Shipping</td><td class="r">${m(Number(o.shippingCents) + (Number(o.shippingTaxCents) || 0))}</td></tr>` : ''}${Number(o.taxCents) ? `<tr><td>Tax</td><td class="r">${m(o.taxCents)}</td></tr>` : ''}<tr><td><b>Total</b></td><td class="r"><b>${m(o.totalCents ?? o.subtotalCents)}</b></td></tr></table>
${downloads.length ? `<hr><b>Your downloads</b><br>${downloads.map(d => `<a href="${escHtml(d.url)}" rel="noopener">${escHtml(d.title)}</a>`).join('<br>')}` : ''}
${addr ? `<hr><div class="m">Shipping to</div>${[addr.name, addr.line1, addr.line2, [addr.city, addr.state, addr.postal].filter(Boolean).join(', '), addr.country].filter(Boolean).map(x => escHtml(x)).join('<br>')}` : ''}
<hr><div class="m"><b>Returns:</b> ${escHtml(returnPolicyText(settings.returns))}</div>
${settings.contactEmail ? `<p class="m">Questions? <a href="mailto:${escHtml(settings.contactEmail)}">${escHtml(settings.contactEmail)}</a></p>` : ''}
</div></body></html>`;
      res.set('Cache-Control', 'private, no-store').type('html').send(html);
    } catch { res.status(500).send('Could not load the order.'); }
  });

  /** A paid online order's store record for a Stripe charge (metadata rides from the payment intent). */
  const storeOrderForCharge = async (charge: any): Promise<{ id: string } | null> => {
    let meta = charge?.metadata || {};
    if (meta.type !== 'store_order' && charge?.payment_intent) {
      try { meta = (await getStripe().paymentIntents.retrieve(idOf(charge.payment_intent))).metadata || {}; } catch { return null; }
    }
    return meta.type === 'store_order' && meta.orderId ? { id: String(meta.orderId) } : null;
  };
  /** A refund made in the Stripe dashboard still shows on the order (no restock: we don't know which items). */
  const syncStoreRefund = async (charge: any) => {
    const hit = await storeOrderForCharge(charge);
    if (!hit) return;
    const refunded = Math.round(Number(charge.amount_refunded) || 0), amount = Math.round(Number(charge.amount) || 0);
    await casUpdate(restCas('storeOrders'), hit.id, c => {
      if (!c) return { abort: true, result: null };
      const e = externalRefundEntry(c, refunded, `ext_${refunded}`, Date.now());
      if (!e) return { abort: true, result: null };
      const next = [...refundLogOf(c), e];
      return { patch: { refundLog: JSON.stringify(next), refundedCents: refunded, refundCount: next.length, updatedAt: Date.now(), ...(refunded >= amount ? { status: 'REFUNDED' } : { partiallyRefunded: true }) }, result: null };
    });
  };
  /** A chargeback on an online order: flag it and tell the seller right away (they have days, not weeks). */
  const flagStoreDispute = async (dispute: any, charge: any, phase: 'created' | 'closed') => {
    const hit = await storeOrderForCharge(charge);
    if (!hit) return;
    const o = await firestoreRead('storeOrders', hit.id);
    if (!o) return;
    const b = String(o.sellerId || '');
    await firestoreWrite('storeOrders', hit.id, { disputed: phase === 'created' || dispute.status !== 'won', disputeStatus: String(dispute.status || ''), disputeReason: String(dispute.reason || ''), disputeAmountCents: Number(dispute.amount) || 0, ...(dispute.evidence_details?.due_by ? { disputeDueBy: Number(dispute.evidence_details.due_by) * 1000 } : {}), updatedAt: Date.now() });
    // Sellers carry their own chargebacks, as on most marketplaces (Kenne, 2026-11-04). Their share of the disputed
    // amount (plus the bank's fee) comes back from their Stripe account now; if the shop wins, the disputed amount
    // goes back to them. STORE_DISPUTES_ON_SELLER=0 turns it off (Plajah absorbs them) in an emergency.
    let reversed = 0;
    if (process.env.STORE_DISPUTES_ON_SELLER !== '0') {
      try {
        const transferId = idOf(charge.transfer);
        const acct = idOf(charge.transfer_data?.destination) || idOf(charge.destination);
        const fee = (Array.isArray(dispute.balance_transactions) ? dispute.balance_transactions : []).reduce((t: number, x: any) => t + (Number(x?.fee) || 0), 0);
        if (phase === 'created' && transferId) {
          reversed = sellerDisputeShare({ disputeCents: Number(dispute.amount) || 0, chargeCents: Number(charge.amount) || 0, applicationFeeCents: Number(charge.application_fee_amount) || 0, disputeFeeCents: fee });
          if (reversed > 0) {
            await getStripe().transfers.createReversal(transferId, { amount: reversed, metadata: { type: 'store_dispute', orderId: hit.id, disputeId: String(dispute.id || '') } }, { idempotencyKey: `${dispute.id}_rev` });
            await firestoreWrite('storeOrders', hit.id, { disputeReversedCents: reversed, disputeFeeCents: fee });
          }
        } else if (phase === 'closed' && dispute.status === 'won' && acct) {
          const back = Math.max(0, (Number(o.disputeReversedCents) || 0) - (Number(o.disputeFeeCents) || 0));
          if (back > 0) {
            await getStripe().transfers.create({ amount: back, currency: 'usd', destination: acct, source_transaction: String(charge.id), metadata: { type: 'store_dispute_won', orderId: hit.id, disputeId: String(dispute.id || '') } }, { idempotencyKey: `${dispute.id}_return` });
            await firestoreWrite('storeOrders', hit.id, { disputeReturnedCents: back });
            await firestoreCreate('notifications', { userId: b, senderId: 'plajah-store', senderName: 'Plajah Store', senderPhoto: '', type: 'SYSTEM', title: 'You won the dispute', message: `The bank sided with you. $${(back / 100).toFixed(2)} is back in your Stripe balance.`, link: 'BUSINESS_DASHBOARD', targetId: hit.id, isRead: false, timestamp: Date.now() }).catch(() => {});
          }
        }
      } catch (e: any) { console.error('[store] dispute transfer failed', hit.id, e?.message || e); }
    }
    if (phase !== 'created') return;
    await firestoreCreate('notifications', { userId: b, senderId: 'plajah-store', senderName: 'Plajah Store', senderPhoto: '', type: 'SYSTEM', title: 'A buyer disputed an order', message: `Their bank opened a chargeback.${reversed ? ` $${(reversed / 100).toFixed(2)} was held back from your Stripe balance until it's decided.` : ''} Send Plajah support your tracking, proof of delivery and any messages with the buyer before the deadline.`, link: 'BUSINESS_DASHBOARD', targetId: hit.id, isRead: false, timestamp: Date.now() }).catch(() => {});
    const to = await sellerEmailFor(b);
    if (to) await sendOrderEmailOnce(hit.id, 'DISPUTE', to, { shopName: await shopNameFor(b), orderId: hit.id, lines: orderLinesForEmail(o), totalCents: Number(o.totalCents) || 0 }, String(dispute.id || ''));
  };


  // ── Seller-connected services: shipping labels (Shippo) and print on demand (Printful) ─────────
  // Each shop connects ITS OWN account by pasting an API token, so Shippo bills the seller for labels and Printful
  // charges the seller for production. Plajah never pays or fronts those costs. Tokens are encrypted at rest in
  // shopSecrets/{b} (server-only; no client rule) and are never sent back to any browser.
  const SHIPPO_API = 'https://api.goshippo.com';
  const shopSecretsFor = async (b: string): Promise<{ shippo?: string; printful?: string; printfulStoreId?: string }> => {
    try {
      const d = await firestoreGetDeep('shopSecrets', b);
      const dec = (v: any) => { try { return v ? decryptShopSecret(String(v)) : undefined; } catch { return undefined; } };
      return { shippo: dec(d?.shippo), printful: dec(d?.printful), printfulStoreId: d?.printfulStoreId ? String(d.printfulStoreId) : undefined };
    } catch { return {}; }
  };
  const shippoFetch = (token: string, path: string, body?: any) => fetch(`${SHIPPO_API}${path}`, {
    method: body ? 'POST' : 'GET', headers: { Authorization: `ShippoToken ${token}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const printfulFetch = (token: string, storeId: string | undefined, path: string, body?: any) => fetch(`https://api.printful.com${path}`, {
    method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(storeId ? { 'X-PF-Store-Id': storeId } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}),
  });

  /** Connect or disconnect a shop's Shippo or Printful account (the token is checked with the provider first). */
  app.post('/api/store/connect/:b', authMiddleware, express.json({ limit: '4kb' }), async (req: any, res) => {
    const b = String(req.params.b || '');
    const who = await shopCan(req, b, 'INVENTORY');
    if (who.ok === false) return res.status(who.status).json({ error: who.error });
    const provider = req.body?.provider === 'printful' ? 'printful' : req.body?.provider === 'shippo' ? 'shippo' : '';
    if (!provider) return res.status(400).json({ error: 'Which service?' });
    const token = String(req.body?.token || '').trim();
    if (!token) {
      await firestorePatchDeep('shopSecrets', b, { [provider]: '', ...(provider === 'printful' ? { printfulStoreId: '' } : {}), updatedAt: Date.now() });
      return res.json({ ok: true, connected: false });
    }
    if (token.length > 400 || /\s/.test(token)) return res.status(400).json({ error: 'That doesn’t look like an API token.' });
    const storeId = String(req.body?.storeId || '').replace(/\D/g, '').slice(0, 20) || undefined;
    try {
      let ok = false, label = '';
      if (provider === 'shippo') {
        const r = await shippoFetch(token, '/addresses/?results=1');
        ok = r.ok;
        if (ok && /^shippo_test_/.test(token)) label = 'test mode';
      } else {
        const r = await printfulFetch(token, storeId, '/store');
        ok = r.ok;
        if (ok) { const j: any = await r.json().catch(() => ({})); label = String(j?.result?.name || ''); }
        else if (!storeId) { const r2 = await printfulFetch(token, undefined, '/stores'); if (r2.ok) return res.status(400).json({ error: 'This token covers several Printful stores. Enter the store id too (Printful → Settings → Stores).' }); }
      }
      if (!ok) return res.status(400).json({ error: `${provider === 'shippo' ? 'Shippo' : 'Printful'} didn’t accept that token.` });
      if (!process.env.ENCRYPTION_KEY) return res.status(503).json({ error: 'Secure storage isn’t set up on the server yet.' });
      await firestorePatchDeep('shopSecrets', b, { [provider]: encryptShopSecret(token), ...(provider === 'printful' ? { printfulStoreId: storeId || '' } : {}), updatedAt: Date.now(), by: who.by });
      res.json({ ok: true, connected: true, label });
    } catch (e: any) { console.error('/api/store/connect', e?.message || e); res.status(502).json({ error: 'Couldn’t reach the service. Try again.' }); }
  });
  /** Which services a shop has connected (never the tokens). */
  const shopConnections = async (b: string) => { const s = await shopSecretsFor(b); return { shippo: !!s.shippo, shippoTest: /^shippo_test_/.test(s.shippo || ''), printful: !!s.printful }; };
  app.get('/api/store/connections/:b', authMiddleware, async (req: any, res) => {
    const b = String(req.params.b || '');
    const who = await shopCan(req, b, 'ORDERS');
    if (who.ok === false) return res.status(who.status).json({ error: who.error });
    res.json(await shopConnections(b));
  });

  /** Label rates for an order from the seller's Shippo account. */
  app.post('/api/store/orders/:id/label-rates', authMiddleware, express.json({ limit: '4kb' }), async (req: any, res) => {
    try {
      const orderId = String(req.params.id || '');
      const o = await firestoreRead('storeOrders', orderId);
      if (!o) return res.status(404).json({ error: 'Order not found.' });
      const b = String(o.sellerId || '');
      const who = await shopCan(req, b, 'ORDERS');
      if (who.ok === false) return res.status(who.status).json({ error: who.error });
      if (o.fulfillment !== 'SHIP' || !o.shipLine1) return res.status(400).json({ error: 'This order has no shipping address.' });
      const { shippo } = await shopSecretsFor(b);
      if (!shippo) return res.status(400).json({ error: 'Connect your Shippo account in Policies & shipping first.', code: 'NO_SHIPPO' });
      const settings = await loadShopSettings(b);
      settings.shipFrom = await loadShopShipFrom(b);
      if (!shipFromReady(settings.shipFrom)) return res.status(400).json({ error: 'Add your return address in Policies & shipping first.', code: 'NO_SHIP_FROM' });
      let items: any[] = []; try { items = JSON.parse(String(o.items || '[]')); } catch { /* none */ }
      const weighed: { qty: number; weightGrams?: number }[] = [];
      for (const i of items) { const p = await loadStoreProduct(String(i.productId || '')).catch(() => null); if (p && !p.isDigital && p.fulfillmentSource !== 'printful') weighed.push({ qty: Number(i.qty) || 1, weightGrams: Number(p.weight) || undefined }); }
      if (!weighed.length) return res.status(400).json({ error: 'Nothing on this order ships from you (it’s printed or digital).' });
      const oz = Math.max(1, Math.round(Number(req.body?.weightOz) || 0)) || parcelWeightOz(settings.parcel, weighed);
      const ship = orderShipForEmail(o)!;
      const r = await shippoFetch(shippo, '/shipments/', shippoShipment(settings.shipFrom, { ...ship, email: String(o.customerEmail || '') }, settings.parcel, oz, orderId));
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok) return res.status(502).json({ error: String(j?.detail || j?.messages?.[0]?.text || 'Shippo couldn’t rate this package.') });
      const rates = shippoRates(j);
      if (!rates.length) return res.status(400).json({ error: String(j?.messages?.[0]?.text || 'No carrier could rate this address. Check it and try again.') });
      res.json({ weightOz: oz, rates: rates.slice(0, 12) });
    } catch (e: any) { console.error('/api/store/label-rates', e?.message || e); res.status(500).json({ error: 'Couldn’t get label rates.' }); }
  });
  /** Buy the chosen label (charged to the seller's Shippo account) and put its tracking on the order. */
  app.post('/api/store/orders/:id/label-buy', authMiddleware, express.json({ limit: '4kb' }), async (req: any, res) => {
    try {
      const orderId = String(req.params.id || '');
      const o = await firestoreRead('storeOrders', orderId);
      if (!o) return res.status(404).json({ error: 'Order not found.' });
      const b = String(o.sellerId || '');
      const who = await shopCan(req, b, 'ORDERS');
      if (who.ok === false) return res.status(who.status).json({ error: who.error });
      const rateId = String(req.body?.rateId || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 64);
      if (!rateId) return res.status(400).json({ error: 'Pick a rate.' });
      const { shippo } = await shopSecretsFor(b);
      if (!shippo) return res.status(400).json({ error: 'Connect your Shippo account first.', code: 'NO_SHIPPO' });
      const r = await shippoFetch(shippo, '/transactions/', { rate: rateId, label_file_type: 'PDF_4x6', async: false, metadata: `Plajah order ${shortOrderId(orderId)}` });
      const t: any = await r.json().catch(() => ({}));
      if (!r.ok || t?.status !== 'SUCCESS' || !t?.label_url) return res.status(502).json({ error: String(t?.messages?.[0]?.text || t?.detail || 'Shippo couldn’t buy that label.') });
      const carrier = String(req.body?.carrier || '').slice(0, 30);
      await firestoreWrite('storeOrders', orderId, {
        labelUrl: String(t.label_url), labelTransactionId: String(t.object_id || ''), labelRateId: rateId, labelBoughtAt: Date.now(),
        trackingNumber: String(t.tracking_number || '').slice(0, 40), trackingCarrier: carrier, trackingUrl: String(t.tracking_url_provider || '').slice(0, 500), updatedAt: Date.now(),
      });
      res.json({ ok: true, labelUrl: String(t.label_url), trackingNumber: String(t.tracking_number || ''), trackingCarrier: carrier });
    } catch (e: any) { console.error('/api/store/label-buy', e?.message || e); res.status(500).json({ error: 'Couldn’t buy the label.' }); }
  });

  /** Send a paid order's printed lines to the seller's Printful account. Idempotent (Printful external_id = order id). */
  const submitPrintfulOrder = async (orderId: string, o: Record<string, any>): Promise<{ ok: boolean; status?: string; error?: string; skipped?: boolean }> => {
    const b = String(o.sellerId || '');
    let items: any[] = []; try { items = JSON.parse(String(o.items || '[]')); } catch { /* none */ }
    const printed: { printerId: string; qty: number; retailCents: number; title: string }[] = [];
    const missing: string[] = [];
    for (const i of items) {
      const p = await loadStoreProduct(String(i.productId || '')).catch(() => null);
      if (!p || p.fulfillmentSource !== 'printful') continue;
      const id = printerVariantId(p, i.variantId);
      if (!id) { missing.push(String(i.title || p.title || 'item')); continue; }
      printed.push({ printerId: id, qty: Number(i.qty) || 1, retailCents: Number(i.unitAmount) || 0, title: String(i.title || '') });
    }
    if (!printed.length && !missing.length) return { ok: true, skipped: true };
    const fail = async (error: string) => {
      await firestoreWrite('storeOrders', orderId, { printfulStatus: 'FAILED', printfulError: error.slice(0, 300), updatedAt: Date.now() }).catch(() => {});
      await firestoreCreate('notifications', { userId: b, senderId: 'plajah-store', senderName: 'Plajah Store', senderPhoto: '', type: 'SYSTEM', title: 'Printed order needs you', message: `Couldn’t send order #${shortOrderId(orderId)} to Printful: ${error}`, link: 'BUSINESS_DASHBOARD', targetId: orderId, isRead: false, timestamp: Date.now() }).catch(() => {});
      return { ok: false, error };
    };
    if (missing.length) return fail(`no printer variant id on ${missing.join(', ')}. Add it in the product editor, then press Send to printer.`);
    const { printful, printfulStoreId } = await shopSecretsFor(b);
    if (!printful) return fail('this shop hasn’t connected Printful.');
    if (!o.shipLine1) return fail('the order has no shipping address yet.');
    const settings = await loadShopSettings(b);
    const body = printfulOrderBody(orderId, { ...orderShipForEmail(o)!, email: String(o.customerEmail || '') }, printed);
    const r = await printfulFetch(printful, printfulStoreId, `/orders?confirm=${settings.printfulAutoSubmit ? 'true' : 'false'}`, body);
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) {
      // Already sent (retry or second click): read it back instead of failing.
      const again = await printfulFetch(printful, printfulStoreId, `/orders/@${encodeURIComponent(body.external_id)}`);
      if (again.ok) { const k: any = await again.json().catch(() => ({})); await firestoreWrite('storeOrders', orderId, { printfulOrderId: String(k?.result?.id || ''), printfulStatus: String(k?.result?.status || 'draft').toUpperCase(), printfulError: '', updatedAt: Date.now() }); return { ok: true, status: String(k?.result?.status || '') }; }
      return fail(String(j?.error?.message || j?.result || `Printful said ${r.status}`));
    }
    await firestoreWrite('storeOrders', orderId, { printfulOrderId: String(j?.result?.id || ''), printfulStatus: String(j?.result?.status || (settings.printfulAutoSubmit ? 'pending' : 'draft')).toUpperCase(), printfulError: '', printfulSentAt: Date.now(), updatedAt: Date.now() });
    return { ok: true, status: String(j?.result?.status || '') };
  };
  app.post('/api/store/orders/:id/printful', authMiddleware, express.json({ limit: '2kb' }), async (req: any, res) => {
    try {
      const orderId = String(req.params.id || '');
      const o = await firestoreRead('storeOrders', orderId);
      if (!o) return res.status(404).json({ error: 'Order not found.' });
      const b = String(o.sellerId || '');
      const who = await shopCan(req, b, 'ORDERS');
      if (who.ok === false) return res.status(who.status).json({ error: who.error });
      if (['PENDING_PAYMENT', 'EXPIRED', 'CANCELLED', 'REFUNDED'].includes(String(o.status))) return res.status(400).json({ error: 'Only paid, open orders go to the printer.' });
      if (req.body?.action === 'sync') {
        const { printful, printfulStoreId } = await shopSecretsFor(b);
        if (!printful) return res.status(400).json({ error: 'Connect Printful first.' });
        const r = await printfulFetch(printful, printfulStoreId, `/orders/@${encodeURIComponent(orderId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32))}`);
        const j: any = await r.json().catch(() => ({}));
        if (!r.ok) return res.status(r.status === 404 ? 404 : 502).json({ error: r.status === 404 ? 'Printful has no order for this yet. Send it first.' : 'Couldn’t reach Printful.' });
        const st = String(j?.result?.status || '').toUpperCase();
        const trk = printfulTracking(j?.result);
        await firestoreWrite('storeOrders', orderId, { printfulStatus: st, updatedAt: Date.now(), ...(trk ? { trackingNumber: trk.number.slice(0, 40), trackingCarrier: trk.carrier.slice(0, 30), trackingUrl: trk.url.slice(0, 500) } : {}) });
        // Printed and shipped: move the order on and email the buyer, same as a manual "Mark shipped".
        if (trk && ['CONFIRMED', 'PREPARING'].includes(String(o.status))) {
          await firestoreWrite('storeOrders', orderId, { status: 'OUT_FOR_DELIVERY', shippedAt: Date.now() });
          const email = String(o.customerEmail || '');
          const settings = await loadShopSettings(b);
          if (email) await sendOrderEmailOnce(orderId, 'SHIPPED', email, { shopName: await shopNameFor(b), orderId, lines: orderLinesForEmail(o), ship: orderShipForEmail(o), tracking: { carrier: trk.carrier, number: trk.number, url: trk.url || null }, orderUrl: orderStatusUrl(trustedRequestOrigin(req), o), contactEmail: settings.contactEmail }, 'OUT_FOR_DELIVERY');
        }
        return res.json({ ok: true, printfulStatus: st, tracking: trk, shipped: !!trk });
      }
      const out = await submitPrintfulOrder(orderId, o);
      if (!out.ok) return res.status(400).json({ error: out.error });
      res.json({ ok: true, status: out.status, skipped: out.skipped });
    } catch (e: any) { console.error('/api/store/printful', e?.message || e); res.status(500).json({ error: 'Couldn’t talk to Printful.' }); }
  });

  // ── Product reviews. Written ONLY here (rules deny client writes): one review per person per product
  // (doc id = productId_uid, so posting again edits it), "Verified purchase" only when this person has a
  // paid order from this shop containing the product, and the product's rating/reviewCount are recomputed
  // from the reviews themselves — nobody can type their own stars into a listing.
  const PAID_ORDER = new Set(['CONFIRMED', 'SHIPPED', 'DELIVERED', 'FULFILLED', 'READY', 'PICKED_UP', 'COMPLETED']);
  const recomputeProductRating = async (productId: string) => {
    const all = await fsQueryDocs('storeReviews', [{ field: 'productId', op: 'EQUAL', value: productId }], 2000);
    const n = all.length;
    const avg = n ? Math.round((all.reduce((s, r) => s + (Number(r.data.rating) || 0), 0) / n) * 10) / 10 : 0;
    await firestorePatchDeep('storeProducts', productId, { rating: avg, reviewCount: n });
    return { rating: avg, reviewCount: n };
  };
  const boughtIt = async (uid: string, sellerId: string, productId: string) => {
    const orders = await fsQueryDocs('storeOrders', [{ field: 'buyerId', op: 'EQUAL', value: uid }, { field: 'sellerId', op: 'EQUAL', value: sellerId }], 300);
    return orders.some(o => {
      if (!PAID_ORDER.has(String(o.data.status || ''))) return false;
      let items: any[] = [];
      try { items = typeof o.data.items === 'string' ? JSON.parse(o.data.items) : (o.data.items || []); } catch { /* not this one */ }
      return Array.isArray(items) && items.some(i => i && i.productId === productId);
    });
  };
  app.post('/api/store/reviews', authMiddleware, express.json(), async (req: any, res) => {
    try {
      const uid: string = req.uid;
      const { productId, rating, title, body, images } = req.body || {};
      const stars = Math.round(Number(rating));
      if (!productId || typeof productId !== 'string' || !(stars >= 1 && stars <= 5)) return res.status(400).json({ error: 'Pick 1 to 5 stars.' });
      const text = String(body || '').trim().slice(0, 4000);
      if (text.length < 3) return res.status(400).json({ error: 'Say a little about it.' });
      const product = await firestoreGetDeep('storeProducts', productId);
      if (!product || product.isActive === false) return res.status(404).json({ error: 'That product isn\'t for sale.' });
      if (product.sellerId === uid) return res.status(403).json({ error: 'Shops can\'t review their own products.' });
      const id = `${productId}_${uid}`;
      const [u, prev, verified] = await Promise.all([firestoreRead('users', uid), firestoreGetDeep('storeReviews', id), boughtIt(uid, String(product.sellerId || ''), productId)]);
      const pics = (Array.isArray(images) ? images : []).filter((s: any) => typeof s === 'string' && /^https:\/\/firebasestorage\.googleapis\.com\//.test(s)).slice(0, 4);
      const now = Date.now();
      const review = {
        productId, sellerId: String(product.sellerId || ''), reviewerId: uid,
        reviewerName: String(u?.displayName || u?.artistName || u?.name || 'Plajah member').slice(0, 80),
        reviewerPhoto: String(u?.photoURL || u?.avatarUrl || ''),
        rating: stars, title: String(title || '').trim().slice(0, 140), body: text, images: pics,
        isVerifiedPurchase: verified,
        helpfulCount: Number(prev?.helpfulCount) || 0,
        timestamp: Number(prev?.timestamp) || now, ...(prev ? { editedAt: now } : {}),
        ...(prev?.sellerReply ? { sellerReply: prev.sellerReply, sellerReplyAt: prev.sellerReplyAt || now } : {}),
      };
      if (!(await firestorePatchDeep('storeReviews', id, review))) return res.status(500).json({ error: 'Couldn\'t save your review. Try again.' });
      const agg = await recomputeProductRating(productId);
      res.json({ review: { id, ...review }, ...agg });
    } catch (err: any) {
      console.error('/api/store/reviews', err.message);
      res.status(500).json({ error: 'Couldn\'t save your review. Try again.' });
    }
  });
  app.delete('/api/store/reviews/:productId', authMiddleware, async (req: any, res) => {
    const productId = String(req.params.productId || '');
    if (!productId) return res.status(400).json({ error: 'productId required' });
    await firestoreDeleteDoc('storeReviews', `${productId}_${req.uid}`);
    res.json(await recomputeProductRating(productId));
  });
  // "Helpful" — once per person (claim doc), never on your own review.
  app.post('/api/store/reviews/:id/helpful', authMiddleware, async (req: any, res) => {
    const id = String(req.params.id || '');
    const r = await firestoreGetDeep('storeReviews', id);
    if (!r) return res.status(404).json({ error: 'Review not found' });
    if (r.reviewerId === req.uid) return res.status(400).json({ error: 'That\'s your review.' });
    const claim = await firestoreCreateOnce(`storeReviews/${id}/helpful`, req.uid, { at: Date.now() });
    if (claim === 'created') await firestoreIncrement(`storeReviews/${id}`, { helpfulCount: 1 });
    res.json({ ok: claim !== 'error', already: claim === 'exists' });
  });
  // The shop answers a review (the selling account only). Empty text removes the reply.
  app.post('/api/store/reviews/:id/reply', authMiddleware, express.json(), async (req: any, res) => {
    const id = String(req.params.id || '');
    const r = await firestoreGetDeep('storeReviews', id);
    if (!r) return res.status(404).json({ error: 'Review not found' });
    const product = await firestoreGetDeep('storeProducts', String(r.productId || ''));
    if (!product || product.sellerId !== req.uid) return res.status(403).json({ error: 'Only the shop can reply.' });
    const text = String(req.body?.text || '').trim().slice(0, 2000);
    await firestorePatchDeep('storeReviews', id, { sellerReply: text, sellerReplyAt: text ? Date.now() : 0 });
    res.json({ ok: true, sellerReply: text });
  });

  // ── POS sale — staff-facing register (cash tender). Business-authenticated (the owner runs the
  // register). Prices server-side, records a CONFIRMED order, decrements stock (never BLOCKS on a wrong
  // count — the item is in the cashier's hand; it goes negative and is flagged for a recount), and
  // awards loyalty points to a recognized Plajah customer. Card-present tender is a Stripe-Terminal fast-follow.
  // ── Register actors: owner (own Plajah auth) OR a PIN-session staff member ──────────────────────
  // List a doc's subcollection (service-account runQuery scoped to the parent doc).
  const fsListSub = async (parentPath: string, collectionId: string, limitN = 200): Promise<Array<{ id: string; data: Record<string, any> }>> => {
    const url = `https://firestore.googleapis.com/v1/projects/gen-lang-client-0665118474/databases/${dbIdFor(parentPath)}/documents/${parentPath}:runQuery`;
    try {
      const r = await fetch(url, { method: 'POST', headers: { ...(await firestoreAuthHeaders()), 'Content-Type': 'application/json' }, body: JSON.stringify({ structuredQuery: { from: [{ collectionId }], limit: limitN } }) });
      if (!r.ok) return [];
      const data = await r.json();
      return (Array.isArray(data) ? data : []).filter((x: any) => x.document).map((x: any) => ({ id: String(x.document.name).split('/').pop()!, data: decodeFirestoreFields(x.document.fields) }));
    } catch { return []; }
  };
  /** A seller's POS orders / refunds (equality filter only = no composite index; time filtering is in memory). */
  const sellerDocs = async (collectionId: string, businessUid: string, limitN = 3000) =>
    (await fsQueryDocs(collectionId, [{ field: 'sellerId', op: 'EQUAL', value: businessUid }], limitN)).map(d => ({ ...d.data, id: d.id }));
  // ── Optimistic concurrency over Firestore REST ───────────────────────────────────────────────────
  // The existing REST helpers (PATCH with updateMask, commit/increment, createOnce) can do two things that
  // are real, cross-instance-safe atomic primitives: (1) create-if-absent, and (2) a PATCH guarded by a
  // precondition (`currentDocument.updateTime=<version I read>` or `currentDocument.exists=false`). Firestore
  // rejects a guarded write whose doc changed since it was read (409/412 or 400 FAILED_PRECONDITION), so
  // services/casCore.casUpdate does read -> decide -> guarded write -> retry. That gives refunds and drawer
  // edits compare-and-swap semantics on a single document without REST beginTransaction/commit plumbing,
  // and works on any number of Cloud Run instances (unlike the in-process mutex it replaces).
  const FS_DOCS_FOR = (collectionPath: string) => `https://firestore.googleapis.com/v1/projects/gen-lang-client-0665118474/databases/${dbIdFor(collectionPath)}/documents`;
  const restCas = (collectionPath: string): CasStore => ({
    async get(id) {
      const r = await fetch(`${FS_DOCS_FOR(collectionPath)}/${collectionPath}/${encodeURIComponent(id)}`, { headers: await firestoreAuthHeaders() });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`cas read ${collectionPath}/${id} failed: HTTP ${r.status}`);
      const j = await r.json() as any;
      return { data: decodeFirestoreFields(j.fields || {}), version: String(j.updateTime) };
    },
    async put(id, patch, expected) {
      const keys = Object.keys(patch).filter(k => patch[k] !== undefined);
      const mask = keys.map(k => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
      const pre = expected === null ? 'currentDocument.exists=false' : `currentDocument.updateTime=${encodeURIComponent(expected)}`;
      const fields: Record<string, any> = {};
      for (const k of keys) fields[k] = jsToFsValue(patch[k]);
      try {
        const r = await fetch(`${FS_DOCS_FOR(collectionPath)}/${collectionPath}/${encodeURIComponent(id)}?${mask}&${pre}`, { method: 'PATCH', headers: await firestoreAuthHeaders(), body: JSON.stringify({ fields }) });
        if (r.ok) return 'ok';
        const body = await r.text().catch(() => '');
        if (r.status === 409 || r.status === 412 || (r.status === 400 && /FAILED_PRECONDITION|ALREADY_EXISTS/.test(body))) return 'conflict';
        console.error(`[cas] put ${collectionPath}/${id} HTTP ${r.status}`);
        return 'error';
      } catch { return 'error'; }
    },
  });
  /** Delete specific fields from a doc (PATCH with a mask naming them and no value removes them). */
  const firestoreDeleteFields = async (collectionPath: string, id: string, fieldNames: string[]): Promise<boolean> => {
    const mask = fieldNames.map(k => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
    try { const r = await fetch(`${FS_DOCS_FOR(collectionPath)}/${collectionPath}/${encodeURIComponent(id)}?${mask}`, { method: 'PATCH', headers: await firestoreAuthHeaders(), body: JSON.stringify({ fields: {} }) }); return r.ok; } catch { return false; }
  };
  const pinAttempts = new Map<string, AttemptState>();
  const pinGuard = (key: string) => isLocked(pinAttempts.get(key), Date.now());
  const pinNote = (key: string, ok: boolean) => pinAttempts.set(key, recordAttempt(pinAttempts.get(key), ok, Date.now()));
  // PINs are salted scrypt hashes in businesses/{b}/staffSecrets/{staffId} (no client rule allows that path).
  // The staff doc itself only carries `hasPin: true`. Plaintext PINs are never stored.
  const pinSecrets = async (businessUid: string) => new Map((await fsListSub(`businesses/${businessUid}`, 'staffSecrets', 100)).map(d => [d.id, d.data as { pinHash?: string; pinSalt?: string }]));
  /** Find the active staff member whose PIN matches. */
  const matchStaffPin = async (businessUid: string, pin: string, onlyApprovers = false) => {
    const [staff, secrets] = await Promise.all([fsListSub(`businesses/${businessUid}`, 'staff', 100), pinSecrets(businessUid)]);
    for (const s of staff) {
      const d = s.data;
      if (d.active === false) continue;
      const role = String(d.role || 'STAFF');
      if (onlyApprovers && !canApprove(role, Array.isArray(d.registerPermissions) ? d.registerPermissions : null)) continue;
      const sec = secrets.get(s.id);
      if (!sec || !verifyPin(pin, sec)) continue;
      return { id: s.id, name: String(d.name || 'Staff'), role, perms: Array.isArray(d.registerPermissions) ? d.registerPermissions as string[] : undefined };
    }
    return null;
  };
  // ── Business staff seats (routes/businessStaff.ts) ── a team member signed in with their OWN account.
  // businessStaffIndex/{ownerUid}.staffPerms[uid] (private, server-written) is the union of their seat perms across the owner's pages.
  const bizStaffCache = new Map<string, { at: number; v: any }>();
  const bizStaffCached = async <T,>(key: string, load: () => Promise<T>): Promise<T> => {
    const hit = bizStaffCache.get(key);
    if (hit && Date.now() - hit.at < 30_000) return hit.v as T;
    const v = await load();
    if (bizStaffCache.size > 2000) bizStaffCache.clear();
    bizStaffCache.set(key, { at: Date.now(), v });
    return v;
  };
  const bizStaffForget = (ownerUid: string) => { for (const k of [...bizStaffCache.keys()]) if (k.endsWith(`|${ownerUid}`)) bizStaffCache.delete(k); };
  /** A seated staff account's perms on an owner's business; null when uid is not staff there. */
  const businessStaffPerms = async (uid: string | undefined, ownerUid: string): Promise<BizPerm[] | null> => {
    if (!uid || !ownerUid || uid === ownerUid || ownerUid.includes('/')) return null;
    return bizStaffCached(`perms|${uid}|${ownerUid}`, async () => {
      const biz = await firestoreGetDeep('businessStaffIndex', ownerUid);
      const raw = biz?.staffPerms?.[uid];
      const uids: string[] = Array.isArray(biz?.staffUids) ? biz!.staffUids : [];
      return Array.isArray(raw) && uids.includes(uid) ? normalizeBizPerms(raw) : null;
    });
  };
  type Actor = { ok: true; staffId: string; staffName: string; role: string; perms: Set<RegisterPermission> } | { ok: false; status: number; error: string; code?: string };
  const resolveRegisterActor = async (req: any, businessUid: string, perm: RegisterPermission): Promise<Actor> => {
    // A valid PIN session wins even on the owner's device, so a cashier signed in by PIN is attributed and restricted as themselves.
    const sess = verifySession(String(req.headers?.['x-register-session'] || ''));
    if (req.uid === businessUid && !(sess && sess.b === businessUid)) return { ok: true, staffId: businessUid, staffName: 'Owner', role: 'OWNER', perms: registerPermissionsFor('OWNER') };
    // Staff on their own account (no shared-tablet PIN session): perms come from their seat, never the role default.
    if (req.uid && !(sess && sess.b === businessUid)) {
      const staffPerms = await businessStaffPerms(req.uid, businessUid);
      const regPerms = staffPerms ? new Set(bizRegisterPermsFor(staffPerms) as RegisterPermission[]) : null;
      if (regPerms && regPerms.has(perm)) {
        const info = await bizStaffCached(`actor|${req.uid}|${businessUid}`, async () =>
          bizStaffActorInfo(await Promise.all((await queryFirebase('businessPages', [{ field: 'ownerId', value: businessUid }], 50)).map(async (p: any) => mergeBizSeats(p, await firestoreGetDeep(`businessPages/${p.id}/private`, 'staff')))), req.uid));
        if (info) return { ok: true, staffId: info.staffMemberId || req.uid, staffName: info.name, role: info.role, perms: regPerms };
      }
    }
    if (!sess || sess.b !== businessUid) return { ok: false, status: 403, error: 'Enter your register PIN to continue.', code: 'PIN_REQUIRED' };
    const perms = registerPermissionsFor(sess.role, sess.perms);
    if (!perms.has(perm)) return { ok: false, status: 403, error: 'Your role cannot do that at the register.', code: 'FORBIDDEN' };
    return { ok: true, staffId: sess.sid, staffName: sess.name, role: sess.role, perms };
  };
  /** Manager override for gated actions: a manager/owner PIN typed at the register. */
  const managerApproval = async (businessUid: string, pin: any): Promise<{ id: string; name: string } | null> => {
    if (!isValidPin(String(pin || ''))) return null;
    const key = `mgr:${businessUid}`;
    if (pinGuard(key)) return null;
    const m = await matchStaffPin(businessUid, String(pin), true);
    pinNote(key, !!m);
    return m ? { id: m.id, name: m.name } : null;
  };

  // ── TICKET ENGINE (services/ticketServer.ts): /api/tickets/*, public /t/:token, and the pos-sale hooks ──
  registerTicketRoutes({
    app, express, rateLimit, authMiddleware,
    resolveActor: resolveRegisterActor, managerApproval, restCas,
    fsQueryDocs, firestoreRead, firestoreGetDeep, firestoreCreate, sendFcmMulticast,
    loadRegisterSettings, applyStockSale,
  } as any);
  // ── LAUNDROMAT layer (services/laundryServer.ts): settings, commercial accounts, invoices, schedules, reminders ──
  registerLaundryRoutes({
    app, express, authMiddleware, resolveActor: resolveRegisterActor, restCas,
    fsQueryDocs, firestoreRead, firestoreWrite, firestoreGetDeep, firestoreCreate, sendFcmMulticast, loadRegisterSettings,
  } as any);
  // ── EVITE CREATOR THEMES (services/evite/eviteThemeServer.ts): /api/evite-themes/* — make, trade, sell (5%), Sanctuary-gate ──
  eviteThemeDeps = {
    app, express, rateLimit, authMiddleware, firestoreRead, firestoreWrite, firestoreCreateOnce, firestoreDeleteDoc, fsQueryDocs,
    getStripe, trustedRequestOrigin, firestoreIncrement: (p: string, inc: Record<string, number>) => firestoreIncrement(p, inc),
    uploadThemeFile: async (objectPath: string, data: Buffer, contentType: string) => {   // immutable copies on publish
      const dl = nodeCrypto.randomUUID();
      return (await gcsUploadWithDownloadToken(objectPath, data, contentType, dl))
        ? `https://firebasestorage.googleapis.com/v0/b/${STORAGE_BUCKET}/o/${encodeURIComponent(objectPath)}?alt=media&token=${dl}` : null;
    },
    feeParams: () => ({ rate: process.env.STRIPE_FEE_RATE ? Number(process.env.STRIPE_FEE_RATE) : undefined, fixedCents: process.env.STRIPE_FEE_FIXED_CENTS ? Number(process.env.STRIPE_FEE_FIXED_CENTS) : undefined }),
  };
  registerEviteThemeRoutes(eviteThemeDeps);
  // ── EVITES (services/evite/eviteServer.ts): /api/evite/*, public /i/:id, QR + calendar files ──
  registerEviteRoutes({
    app, express, rateLimit, authMiddleware,
    firestoreRead, firestoreWrite, firestoreCreateOnce, firestoreDeleteDoc: firestoreDeleteDoc, fsQueryDocs, getStripe, trustedRequestOrigin,
    mayUseTemplate: (uid: string, t: string) => themeMayUse(eviteThemeDeps, uid, t),
    resolveArt: (t: string) => themeArt(eviteThemeDeps, t),
    canManageHost: (uid: string | undefined, kind: 'org' | 'business', id: string) => eventHostAccess(uid, kind, id),
    optionalUid: (req: any) => optionalUidFromReq(req),
    readIndexHtml: async () => { try { return await fs.readFile(path.join(__dirname, 'dist', 'index.html'), 'utf-8'); } catch { return null; } },
    cronAuthorized: (req: any) => { const key = req.headers['x-cron-key']; return secretsEqual(key, process.env.ADMIN_SEED_KEY) || secretsEqual(key, process.env.CRON_SECRET); },
    sendEmail: process.env.RESEND_API_KEY ? async (to: string, subject: string, text: string) => {
      const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: process.env.RESEND_FROM || 'Plajah <onboarding@resend.dev>', to, subject, text }) });
      return r.ok;
    } : undefined,
  } as any);
  // ── EVENT PHOTO POOLS v2 (services/eventPool/poolServer.ts): /api/pool/* — check-in, curation, streams ──
  // Location services default to Google Maps (GOOGLE_MAPS_API_KEY, Geocoding API enabled). POOL_GEOCODER=nominatim
  // switches to OpenStreetMap; POOL_GEOCODER=off disables lookups. With no provider, a pool's pin comes from the
  // ticketed event's coordinates or the host's "set pin to my location".
  registerPoolRoutes({
    app, express, rateLimit, authMiddleware,
    firestoreRead, firestoreWrite, firestoreCreateOnce, firestoreDeleteDoc, fsQueryDocs,
    verifyIdToken: verifyFirebaseToken,
    storageBucket: STORAGE_BUCKET,
    geocode: process.env.POOL_GEOCODER === 'off' ? undefined
      : process.env.POOL_GEOCODER === 'nominatim' ? nominatimGeocoder({ userAgent: 'Plajah/1.0 (+https://plajah.com)', email: process.env.NOMINATIM_EMAIL })
      : process.env.GOOGLE_MAPS_API_KEY ? googleGeocoder({ apiKey: process.env.GOOGLE_MAPS_API_KEY }) : undefined,
  } as any);
  registerEvitePrintRoutes({
    app, express, rateLimit, authMiddleware, firestoreRead, firestoreWrite, firestoreCreateOnce, getStripe, trustedRequestOrigin,
    gelato: evitePrintGelato,
    uploadPrintFile: async (objectPath: string, data: Buffer, contentType: string) => {
      const dl = nodeCrypto.randomUUID();
      return (await gcsUploadWithDownloadToken(objectPath, data, contentType, dl))
        ? `https://firebasestorage.googleapis.com/v0/b/${STORAGE_BUCKET}/o/${encodeURIComponent(objectPath)}?alt=media&token=${dl}` : null;
    },
    feeParams: () => ({ rate: process.env.STRIPE_FEE_RATE ? Number(process.env.STRIPE_FEE_RATE) : undefined, fixedCents: process.env.STRIPE_FEE_FIXED_CENTS ? Number(process.env.STRIPE_FEE_FIXED_CENTS) : undefined }),
  } as any);
  // AUTO REPAIR layer (services/autoServer.ts): vehicles, NHTSA decode/recalls, inspections, AI advisor draft, reminders, Vehicle Passport.
  registerAutoRoutes({
    app, express, rateLimit, authMiddleware,
    hasBusinessPage: async (uid: string) => (await queryFirebase('businessPages', [{ field: 'ownerId', value: uid }], 1).catch(() => [])).length > 0,
    resolveActor: resolveRegisterActor, managerApproval, restCas,
    fsQueryDocs, firestoreRead, firestoreGetDeep, firestoreCreate, sendFcmMulticast,
  } as any);

  app.post('/api/register/pin-login', authMiddleware, express.json(), async (req: any, res) => {
    try {
      const { businessUid, pin } = req.body || {};
      if (!businessUid || !isValidPin(String(pin || ''))) return res.status(400).json({ error: 'Enter your PIN.' });
      const keys = pinLockKeys(String(businessUid), req.uid, String(req.ip || ''));
      if (keys.some(pinGuard)) return res.status(429).json({ error: 'Too many wrong PINs. Try again in a few minutes.', code: 'LOCKED' });
      const m = await matchStaffPin(String(businessUid), String(pin));
      keys.forEach(k => pinNote(k, !!m));
      if (!m) return res.status(401).json({ error: 'That PIN was not recognised.' });
      const exp = Date.now() + SESSION_TTL_MS;
      const token = signSession({ b: String(businessUid), sid: m.id, name: m.name, role: m.role, perms: m.perms, exp });
      res.json({ token, expiresAt: exp, staff: { id: m.id, name: m.name, role: m.role, permissions: [...registerPermissionsFor(m.role, m.perms)] } });
    } catch (err: any) { console.error('/api/register/pin-login', err?.message || err); res.status(500).json({ error: 'Could not sign in.' }); }
  });

  // Owner sets a staff PIN: exactly 6 digits, stored ONLY as a salted scrypt hash in staffSecrets.
  app.post('/api/register/set-pin', authMiddleware, express.json(), async (req: any, res) => {
    try {
      const { staffId, pin } = req.body || {};
      const businessUid: string = req.uid;
      if (!staffId || !isValidNewPin(String(pin || ''))) return res.status(400).json({ error: 'PIN must be exactly 6 digits.' });
      const [staff, secrets] = await Promise.all([fsListSub(`businesses/${businessUid}`, 'staff', 100), pinSecrets(businessUid)]);
      if (!staff.some(s => s.id === staffId)) return res.status(404).json({ error: 'Staff member not found.' });
      for (const [id, sec] of secrets) if (id !== staffId && verifyPin(String(pin), sec)) return res.status(409).json({ error: 'Another team member already uses that PIN.' });
      const h = hashPin(String(pin));
      await firestoreWrite(`businesses/${businessUid}/staffSecrets`, String(staffId), { pinHash: h.hash, pinSalt: h.salt, updatedAt: Date.now() }, true);
      await firestoreWrite(`businesses/${businessUid}/staff`, String(staffId), { hasPin: true }, true);
      res.json({ ok: true });
    } catch (err: any) { console.error('/api/register/set-pin', err?.message || err); res.status(500).json({ error: 'Could not save PIN.' }); }
  });

  // Time clock by PIN, verified server-side against the hash with the SAME lockout as the register login.
  app.post('/api/register/clock', authMiddleware, express.json(), async (req: any, res) => {
    try {
      const { businessUid, pin, direction } = req.body || {};
      if (!businessUid || !isValidPin(String(pin || '')) || !['IN', 'OUT'].includes(String(direction))) return res.status(400).json({ error: 'Enter your PIN.' });
      const b = String(businessUid);
      const actor = await resolveRegisterActor(req, b, 'RING_SALES');
      if (actor.ok === false) return res.status(actor.status).json({ error: actor.error, code: actor.code });
      const keys = pinLockKeys(b, req.uid, String(req.ip || ''));
      if (keys.some(pinGuard)) return res.status(429).json({ error: 'Too many wrong PINs. Try again in a few minutes.', code: 'LOCKED' });
      const m = await matchStaffPin(b, String(pin));
      keys.forEach(k => pinNote(k, !!m));
      if (!m) return res.status(401).json({ error: 'PIN not recognised.' });
      if (direction === 'IN') {
        // create-once marker = atomic "already clocked in" guard (works across instances)
        const mark = await firestoreCreateOnce(`businesses/${b}/shiftOpen`, m.id, { staffId: m.id, at: Date.now() });
        if (mark === 'exists') return res.status(409).json({ error: `${m.name} is already clocked in.` });
        if (mark === 'error') return res.status(503).json({ error: 'Could not clock in.' });
        const shiftId = `sh_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const made = await firestoreCreateOnce(`businesses/${b}/shifts`, shiftId, { businessUid: b, staffId: m.id, staffName: m.name, clockIn: Date.now() });
        if (made !== 'created') { await firestoreDeleteDoc(`businesses/${b}/shiftOpen`, m.id); return res.status(503).json({ error: 'Could not clock in.' }); }
        return res.json({ shiftId, staffName: m.name });
      }
      const shifts = await fsListSub(`businesses/${b}`, 'shifts', 400);
      const open = shifts.filter(s => s.data.staffId === m.id && !s.data.clockOut).sort((a, c) => c.data.clockIn - a.data.clockIn)[0];
      if (!open) return res.status(409).json({ error: `${m.name} has no open shift.` });
      const now = Date.now();
      await firestoreWrite(`businesses/${b}/shifts`, open.id, { clockOut: now }, true);
      await firestoreDeleteDoc(`businesses/${b}/shiftOpen`, m.id);
      res.json({ staffName: m.name, hours: (now - Number(open.data.clockIn) - (Number(open.data.breakMinutes) || 0) * 60000) / 3600000 });
    } catch (err: any) { console.error('/api/register/clock', err?.message || err); res.status(500).json({ error: 'Clock request failed.' }); }
  });

  const LOYALTY_PTS_PER_DOLLAR = 1;
  app.post('/api/store/pos-sale', authMiddleware, express.json({ limit: '256kb' }), async (req: any, res) => {
    let ticketPrep: any = null; let ticketOrderId = '';   // ticket payment (ticketServer hooks)
    try {
      const { businessUid, tender, customerUid } = req.body || {};
      const items: any[] = Array.isArray(req.body?.items) ? req.body.items : [];
      const giftReqRaw: any[] = Array.isArray(req.body?.giftCards) ? req.body.giftCards : [];
      const redeemPointsReq = Math.max(0, Math.floor(Number(req.body?.redeemPoints) || 0));
      const ticketId = req.body?.ticketId ? String(req.body.ticketId) : '';
      if (!businessUid || (!items.length && !giftReqRaw.length && !ticketId)) return res.status(400).json({ error: 'businessUid and items required.' });
      const actor = await resolveRegisterActor(req, businessUid, 'RING_SALES');
      if (actor.ok === false) return res.status(actor.status).json({ error: actor.error, code: actor.code });
      const hasCustomer = !!customerUid && customerUid !== 'walkin';

      const priced = items.length ? await priceStoreLines(items, businessUid, { allowInactive: true, ignoreStock: true }) : { ok: true as const, lines: [] as any[], products: new Map<string, any>(), subtotalCents: 0 };
      if (priced.ok === false) return res.status(priced.status).json({ error: priced.error, code: priced.code });
      let pricedAll: any = priced;
      if (ticketId) {   // ticket lines are loaded + priced SERVER-side from the ticket (client never sends prices)
        const tp = await ticketSaleHooks.prepare(String(businessUid), ticketId);
        if (tp.ok === false) return res.status(tp.status).json({ error: tp.error, code: tp.code });
        ticketPrep = tp.prep; pricedAll = ticketSaleHooks.merge(priced as any, ticketPrep);
      }
      const { lines, products, subtotalCents } = pricedAll;
      const settings = await loadRegisterSettings(businessUid);

      // Age-restricted items: the cashier must have confirmed an ID check (recorded on the order).
      const ageMin = lines.reduce((m: number, l: any) => Math.max(m, Math.floor(Number(products.get(l.productId)?.ageRestricted) || 0)), 0);
      if (ageMin > 0 && req.body?.ageVerified !== true) return res.status(409).json({ error: `Verify ID - customer must be ${ageMin}+.`, code: 'AGE_VERIFY', ageMin });

      // AUTO offer: re-evaluated here from the business's real offers - the client's number is never trusted,
      // so it cannot be used to smuggle an ungated discount.
      const offerDocs = await fsListSub(`businesses/${businessUid}`, 'offers', 50);
      const offers: BusinessOffer[] = offerDocs.map(d => ({ ...(d.data as any), id: d.id }));
      const offerCents = Math.min(subtotalCents, bestOffer(offers, subtotalCents, hasCustomer)?.discountCents || 0);
      // Loyalty redemption (1 pt = 1c) - VALIDATED against the real balance.
      let balance = 0;
      if (hasCustomer) {
        const loyalty = await firestoreRead(`businesses/${businessUid}/loyalty`, String(customerUid));
        balance = Math.max(0, Number(loyalty?.points || 0));
      }
      const redeemCents = hasCustomer ? Math.min(redeemPointsReq, balance, Math.max(0, subtotalCents - offerCents)) : 0;
      // MANUAL discount (cashier-entered % or $): beyond the owner's limit it needs DISCOUNT_OVERRIDE or a manager PIN.
      const dc = composeDiscounts({ subtotalCents, offerCents, redeemCents, manual: req.body?.manualDiscount, limitPct: settings.discountLimitPct });
      let discountApprovedBy = '';
      if (dc.overLimit && !actor.perms.has('DISCOUNT_OVERRIDE')) {
        const mgr = await managerApproval(String(businessUid), req.body?.managerPin);
        if (!mgr) return res.status(403).json({ error: `Discounts over ${settings.discountLimitPct}% need a manager PIN.`, code: 'DISCOUNT_PIN', limitPct: settings.discountLimitPct });
        discountApprovedBy = mgr.name;
      }
      const manualCents = dc.manualCents;
      const discountTotal = dc.totalCents;

      // TAX + SNAP, computed SERVER-side. Max SNAP = eligible subtotal after the basket discount; the
      // requested SNAP tender decides how much of the eligible part is tax-free.
      const tIn = taxInputs(lines, products);
      const snapMaxCents = computeTax(tIn, settings.tax, { discountCents: discountTotal, snapCents: Number.MAX_SAFE_INTEGER }).snapCoveredCents;
      const rawTenders: any[] = Array.isArray(req.body?.tenders) ? req.body.tenders : [];
      const snapReq = rawTenders.filter(t => String(t?.type).toUpperCase() === 'EXTERNAL' && String(t?.kind).toUpperCase() === 'EBT_SNAP').reduce((n, t) => n + Math.max(0, Math.round(Number(t?.amountCents) || 0)), 0);
      const taxed = computeTax(tIn, settings.tax, { discountCents: discountTotal, snapCents: snapReq });
      const totalCents = taxed.totalCents;
      const tipCents = sanitizeTip(req.body?.tipCents);
      // Gift cards on the ticket: a LIABILITY line - not taxed, no stock, not SNAP-eligible, not revenue, no discounts.
      const svCfg = await svSettings(String(businessUid));
      const gp = svParseGiftLines(giftReqRaw, svCfg.limits);
      if (gp.ok === false) return res.status(400).json({ error: gp.error, code: 'GIFT' });
      const giftSoldCents = gp.gifts.reduce((n, g) => n + g.cents, 0);
      const creditCents = ticketPrep ? ticketSaleHooks.credit(ticketPrep, totalCents) : 0;   // ticket deposits already collected
      const dueCents = totalCents + tipCents + giftSoldCents - creditCents;

      // Tenders: legacy single `tender` string = pay it all that way (cash unless CARD).
      const tv: any = ticketPrep && dueCents === 0 ? { ok: true, tenders: [], cashCents: 0, snapCents: 0, changeCents: 0 } : validateTenders(rawTenders.length ? rawTenders : [{ type: tender === 'CARD' ? 'CARD' : 'CASH', amountCents: dueCents }], dueCents, { snapMaxCents, storedValueMaxCents: dueCents - giftSoldCents });
      if (tv.ok === false) return res.status(400).json({ error: tv.error, code: 'TENDER', snapMaxCents, totalCents, dueCents });
      if (creditCents > 0) tv.tenders.unshift({ type: 'EXTERNAL', kind: 'OTHER', amountCents: creditCents, reference: 'DEPOSIT' });

      const orderId = `pos_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      // Stored value FIRST (redeem via CAS, idempotency key tied to this sale), so a short/void card fails before anything else
      // is written. Anything that fails later restores the redemptions and voids the just-issued cards.
      const bId = String(businessUid);
      const svDone: { cardId: string; key: string; cents: number }[] = [];
      const svIssued: string[] = [];
      const rollbackSv = async () => {
        for (const d of svDone) await svApply(bId, d.cardId, { type: 'REFUND_RESTORE', idemKey: `rb_${d.key}`, amountCents: d.cents, ref: orderId, reason: 'sale rolled back' }, svCfg).catch(() => {});
        for (const id of svIssued) await svApply(bId, id, { type: 'VOID', idemKey: `rbv_${id}`, reason: 'sale rolled back' }, svCfg).catch(() => {});
      };
      const tendersOut: any[] = [];
      for (let i = 0; i < tv.tenders.length; i++) {
        const t = tv.tenders[i];
        if (!isStoredValueTender(t)) { tendersOut.push(t); continue; }
        const rt = await svResolveTender(bId, t, hasCustomer ? String(customerUid) : null);
        if (rt.ok === false) { await rollbackSv(); return res.status(400).json({ error: rt.error, code: 'STORED_VALUE' }); }
        const key = `sale_${orderId}_${i}`;
        const rr = await svApply(bId, rt.cardId, { type: 'REDEEM', idemKey: key, amountCents: t.amountCents, ref: orderId, by: actor.staffId, byName: actor.staffName }, svCfg);
        if (rr.ok === false) { await rollbackSv(); return res.status(rr.code === 'CONFLICT' ? 409 : 400).json({ error: rr.code === 'NOT_FOUND' || rr.code === 'VOID' || rr.code === 'EXPIRED' ? 'That card is not valid.' : rr.error, code: 'STORED_VALUE', balanceCents: rr.balanceCents }); }
        svDone.push({ cardId: rt.cardId, key, cents: t.amountCents });
        tendersOut.push({ type: t.type, amountCents: t.amountCents, cardId: rt.cardId, cardLast4: rr.last4, balanceCents: rr.balanceCents });   // raw code never stored
      }
      const giftOut: { cardId: string; code: string | null; last4: string; amountCents: number; emailed: boolean }[] = [];
      for (let i = 0; i < gp.gifts.length; i++) {
        const g = gp.gifts[i];
        const ir = await svIssueCoded(bId, { kind: 'GIFT', cents: g.cents, cardId: `gc_${orderId}_${i}`, idemKey: `iss_${orderId}_${i}`, ref: orderId, by: actor.staffId, byName: actor.staffName, recipientEmail: g.email, recipientName: g.name });
        if (ir.ok === false) { await rollbackSv(); return res.status(500).json({ error: ir.error, code: 'GIFT' }); }
        svIssued.push(ir.cardId);
        giftOut.push({ cardId: ir.cardId, code: ir.code, last4: ir.last4, amountCents: g.cents, emailed: false });
      }
      // Points are earned on the pre-tax amount actually paid (stored so a refund can claw back proportionally).
      const pointsEarned = hasCustomer ? Math.round(((subtotalCents - discountTotal) / 100) * LOYALTY_PTS_PER_DOLLAR) : 0;
      const itemsJson = lines.map((l: any, i: number) => {
        const t = taxed.lines[i], p = products.get(l.productId) || {};
        return { productId: l.productId, variantId: l.variantId || null, title: l.title, qty: l.qty, unitAmount: l.unitAmount, variantName: l.variantName || null,
          discountCents: t.discountCents, netCents: t.netCents, taxCents: t.taxCents, chargeCents: t.chargeCents, rateBps: t.rateBps,
          taxClass: normalizeTaxClass(p.taxClass), snapEligible: !!p.snapEligible, snapCoveredCents: t.snapCoveredCents };
      });
      if (ticketPrep) {   // CAS-claim the ticket BEFORE writing the order so two registers cannot both charge it
        ticketOrderId = orderId;
        if (!(await ticketSaleHooks.claim(ticketPrep, orderId, actor.staffName))) { ticketOrderId = ''; await rollbackSv(); return res.status(409).json({ error: 'This ticket was just paid or changed. Reload it.', code: 'TICKET_CLAIM' }); }
      }
      const ebt = tv.tenders.filter((t: any) => t.type === 'EXTERNAL' && (t.kind === 'EBT_SNAP' || t.kind === 'EBT_CASH'));
      await firestoreWrite('storeOrders', orderId, {
        businessUid, customerUid: customerUid || 'walkin',
        buyerId: customerUid || 'walkin', sellerId: businessUid,
        items: JSON.stringify(itemsJson),
        subtotalCents,
        offerDiscountCents: offerCents, redeemCents, manualDiscountCents: manualCents, discountApprovedBy, discountCents: discountTotal,
        taxCents: taxed.taxCents, taxInclusive: !!settings.tax.inclusive, tipCents, totalCents, paidCents: dueCents,
        snapCents: tv.snapCents, snapMaxCents, pointsEarned,
        tenders: JSON.stringify(tendersOut),
        storedValueSoldCents: giftSoldCents, giftCardsSold: JSON.stringify(giftOut.map(g => ({ cardId: g.cardId, last4: g.last4, amountCents: g.amountCents }))),
        tender: tv.tenders.length > 1 ? 'SPLIT' : (tv.tenders[0].type === 'EXTERNAL' ? String(tv.tenders[0].kind) : tv.tenders[0].type),
        ebtReference: ebt.map(t => t.reference).filter(Boolean).join(','),
        staffId: actor.staffId, staffName: actor.staffName,
        ageVerified: ageMin > 0, ageMin,
        source: 'POS', ...(ticketPrep ? ticketSaleHooks.orderFields(ticketPrep, creditCents) : {}),
        fulfillment: 'PICKUP', status: 'CONFIRMED', createdAt: Date.now(), paidAt: Date.now(),
      }, true).catch(async (e: any) => { await rollbackSv(); throw e; });
      // Gift-card emails (best effort; the code is also in this response, once).
      for (let i = 0; i < giftOut.length; i++) { const g = gp.gifts[i]; if (g.email && giftOut[i].code) giftOut[i].emailed = await svEmailGift({ to: g.email, businessName: String(req.body?.businessName || 'our shop').slice(0, 80), code: giftOut[i].code!, amountCents: g.cents, recipientName: g.name, message: g.message }); }
      // Decrement stock atomically + write the ledger (flags the order if the count went negative).
      ticketOrderId = '';   // order is written: never release the ticket claim after this point
      const oversold = await applyStockSale(lines.filter((l: any) => !String(l.productId).startsWith('tkt:')), { orderId, sellerId: businessUid, reason: 'POS_SALE', by: actor.staffId });
      if (oversold) await firestoreWrite('storeOrders', orderId, { oversold: true }).catch(() => {});

      // Loyalty: award points, DEDUCT redeemed points - a single net increment.
      if (hasCustomer) {
        const net = pointsEarned - redeemCents; // redeemCents == points spent (1pt=1c)
        if (net !== 0) {
          await firestoreIncrement(`businesses/${businessUid}/loyalty/${customerUid}`, { points: net }, { customerUid, businessUid, updatedAt: Date.now() }).catch(() => {});
        }
      }
      if (ticketPrep) await ticketSaleHooks.finalize(ticketPrep, orderId, { paidCents: dueCents, by: actor.staffName, creditCents });
      res.json({ orderId, subtotalCents, offerDiscountCents: offerCents, redeemCents, manualDiscountCents: manualCents, discountCents: discountTotal, taxCents: taxed.taxCents, tipCents, totalCents, paidCents: dueCents, tenders: tendersOut, giftCards: giftOut, storedValueSoldCents: giftSoldCents, changeCents: tv.changeCents, snapCents: tv.snapCents, lines: itemsJson, staffName: actor.staffName, pointsEarned, oversold });
    } catch (err: any) {
      if (ticketPrep && ticketOrderId) await ticketSaleHooks.release(ticketPrep, ticketOrderId).catch(() => {});
      console.error('/api/store/pos-sale', err?.message || err);
      res.status(500).json({ error: err.message });
    }
  });

  // ── POS refund / return ───────────────────────────────────────────────────────────────────────
  // CONCURRENCY: the already-refunded state (`refundLog`) lives ON THE ORDER DOC and is updated with a
  // compare-and-swap (restCas + refundCore.commitRefund), so two simultaneous refunds cannot both pass the paid
  // amount; the loser re-reads and is re-planned. Same `idempotencyKey` = same refund id = no-op replay.
  // After the CAS commit, side effects are each idempotent so a crash/retry converges: refund doc (create-once),
  // restock (create-once ledger id per line), loyalty clawback (refund id recorded on the loyalty doc).
  const jparse = (v: any, d: any) => { try { return typeof v === 'string' ? JSON.parse(v) : (v ?? d); } catch { return d; } };

  app.post('/api/store/pos-refund', authMiddleware, express.json({ limit: '64kb' }), async (req: any, res) => {
    try {
      const { businessUid, orderId, lines, method, reason, note, managerPin, idempotencyKey } = req.body || {};
      if (!businessUid || !orderId || !Array.isArray(lines)) return res.status(400).json({ error: 'businessUid and orderId and lines required.' });
      const b = String(businessUid);
      const actor = await resolveRegisterActor(req, b, 'RING_SALES');
      if (actor.ok === false) return res.status(actor.status).json({ error: actor.error, code: actor.code });
      const m: RefundMethod = method === 'CASH' ? 'CASH' : method === 'STORE_CREDIT' ? 'STORE_CREDIT' : 'ORIGINAL';
      const why: RefundReason = (REFUND_REASONS as readonly string[]).includes(String(reason)) ? reason : 'OTHER';
      const key = String(idempotencyKey || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60) || `${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
      const refundId = `rf_${key}`;
      const orders = restCas('storeOrders');

      // Preflight: size the refund against the current state to decide whether a manager must approve.
      const settings = await loadRegisterSettings(b);
      const cur = await orders.get(String(orderId));
      if (!cur || cur.data.sellerId !== b) return res.status(404).json({ error: 'Order not found.' });
      const pre = planFromOrderDoc(cur.data, { lines, method: m });
      let approvedBy = '';
      if (pre.ok && !refundLogOf(cur.data).some(e => e.id === refundId)) {
        const needs = !actor.perms.has('REFUND') || (refundNeedsManager(pre.plan.amountCents, settings.refundApprovalCents) && !canApprove(actor.role));
        if (needs) {
          const mgr = await managerApproval(b, managerPin);
          if (!mgr) return res.status(403).json({ error: actor.perms.has('REFUND') ? `Refunds of $${(settings.refundApprovalCents / 100).toFixed(2)} or more need a manager PIN.` : 'A manager PIN is needed to approve this refund.', code: 'MANAGER_PIN' });
          approvedBy = mgr.name;
        }
      }
      const approved = !!approvedBy || canApprove(actor.role);
      const committed = await commitRefund(orders, String(orderId), {
        refundId, lines, method: m, sellerId: b,
        gate: plan => (!actor.perms.has('REFUND') || refundNeedsManager(plan.amountCents, settings.refundApprovalCents)) && !approved
          ? { ok: false, error: 'A manager PIN is needed to approve this refund.', code: 'MANAGER_PIN' } : { ok: true },
      });
      if (committed.ok === false) return res.status(committed.code === 'MANAGER_PIN' ? 403 : committed.code === 'CONFLICT' ? 409 : committed.code === 'ERROR' ? 503 : 400).json({ error: committed.error, code: committed.code });
      const { entry } = committed;

      // 1) refund record (create-once)
      await firestoreCreateOnce('storeRefunds', refundId, {
        businessUid: b, sellerId: b, orderId: String(orderId), amountCents: entry.amountCents, taxCents: entry.taxCents,
        method: m, reason: why, note: String(note || '').slice(0, 300),
        lines: JSON.stringify(entry.lines), allocations: JSON.stringify(entry.allocations),
        staffId: actor.staffId, staffName: actor.staffName, approvedBy, createdAt: entry.at,
      });
      // 2) restock through the ledger (create-once id per refund line)
      let restocked = 0;
      const order = cur.data;
      const orderLines = orderLinesFromDoc(order);
      for (const rl of entry.lines.filter(l => l.restock)) {
        try {
          const ol = orderLines[rl.index]; if (!ol) continue;
          const p = await loadStoreProduct(ol.productId);
          if (!p || p.sellerId !== b) continue;
          const moveId = restockMoveId(refundId, ol.productId, ol.variantId);
          const tracked = isTrackedInventory(p);
          const before = ol.variantId && p.variants?.length ? Number(p.variantStock?.[ol.variantId] ?? (p.variants.find((v: any) => v.id === ol.variantId)?.stock ?? 0)) : Number(p.stock ?? 0);
          const claimMove = await firestoreCreateOnce('stockMoves', moveId, { sellerId: b, productId: ol.productId, productTitle: String(p.title || ''), ...(ol.variantId ? { variantId: ol.variantId } : {}), delta: tracked ? rl.qty : 0, before, after: tracked ? before + rl.qty : before, reason: 'RETURN', orderId: String(orderId), refundId, by: actor.staffId, at: Date.now() });
          if (claimMove !== 'created') continue;
          const inc: Record<string, number> = { soldCount: -rl.qty };
          if (tracked) { inc.stock = rl.qty; if (ol.variantId && p.variants?.length && isSafeVariantIdInventory(ol.variantId)) inc[`variantStock.${ol.variantId}`] = rl.qty; }
          const seed = tracked ? variantStockSeedInventory(p) : null;
          if (seed) await firestorePatchDeep('storeProducts', ol.productId, { variantStock: seed });
          const ok = await firestoreIncrement(`storeProducts/${ol.productId}`, inc);
          if (!ok) await firestoreDeleteDoc('stockMoves', moveId); else restocked++;
        } catch (e: any) { console.error('[refund] restock failed', e?.message || e); }
      }
      // 2b) stored value: STORE_CREDIT issues credit; stored-value tenders return to their ORIGINAL card. Each op has a
      // deterministic idempotency key, so a retried refund converges instead of double-crediting.
      const credits: { kind: string; cardId: string; last4: string; amountCents: number; code: string | null; restoredToOriginal: boolean }[] = [];
      try {
        const origTenders = parseTenders(order.tenders, order.tender, Math.round(Number(order.paidCents ?? order.totalCents) || 0));
        const custUid = String(order.customerUid || '');
        const hasCust = !!custUid && custUid !== 'walkin';
        for (let ai = 0; ai < entry.allocations.length; ai++) {
          const al = entry.allocations[ai];
          const key = `rf_${refundId}_${ai}`;
          if (typeof al.tenderIndex === 'number' && isStoredValueTender(al.type)) {
            const cardId = (origTenders[al.tenderIndex] as any)?.cardId;
            const rr = cardId ? await svApply(b, String(cardId), { type: 'REFUND_RESTORE', idemKey: key, amountCents: al.amountCents, ref: refundId, by: actor.staffId, byName: actor.staffName }) : null;
            if (rr && rr.ok === true) { credits.push({ kind: rr.kind, cardId: String(cardId), last4: rr.last4, amountCents: al.amountCents, code: null, restoredToOriginal: true }); continue; }
            // original card voided/expired/missing: fall through to fresh store credit
          } else if (al.type !== 'STORE_CREDIT') continue;
          if (hasCust) {
            const cr = await svCustomerCard(b, 'CREDIT', custUid, { cents: al.amountCents, idemKey: key, ref: refundId, reason: 'refund to store credit', by: actor.staffId, byName: actor.staffName });
            if (cr.ok === true) { credits.push({ kind: 'CREDIT', cardId: cr.cardId, last4: cr.last4, amountCents: al.amountCents, code: null, restoredToOriginal: false }); continue; }
          }
          const ic = await svIssueCoded(b, { kind: 'CREDIT', cents: al.amountCents, cardId: `cr_${refundId}_${ai}`.slice(0, 120), idemKey: key, ref: refundId, reason: 'refund to store credit', by: actor.staffId, byName: actor.staffName });
          if (ic.ok === true) credits.push({ kind: 'CREDIT', cardId: ic.cardId, last4: ic.last4, amountCents: al.amountCents, code: ic.code, restoredToOriginal: false });
          else console.error('[refund] store credit failed', refundId, ic.error);
        }
        if (credits.length) await firestoreWrite('storeRefunds', refundId, { credits: JSON.stringify(credits.map(c => ({ ...c, code: null }))) }).catch(() => {});
      } catch (e: any) { console.error('[refund] stored value failed', e?.message || e); }
      // 3) loyalty clawback: cumulative-proportional, never below zero, idempotent per refund id
      let pointsRequested = 0, pointsClawed = 0;
      const cust = String(order.customerUid || '');
      if (cust && cust !== 'walkin' && Number(order.pointsEarned) > 0) {
        pointsRequested = clawbackPoints({
          earnedPoints: Number(order.pointsEarned), orderNetCents: Math.max(0, (Number(order.subtotalCents) || 0) - (Number(order.discountCents) || 0)),
          priorRefundNetCents: committed.priorNetCents, thisRefundNetCents: entry.amountCents - entry.taxCents,
        });
        if (pointsRequested > 0) {
          const out = await casUpdate<number>(restCas(`businesses/${b}/loyalty`), cust, curL => {
            const applied: string[] = jparse(curL?.clawedRefunds, []);
            if (applied.includes(refundId)) return { abort: true, result: -1 };       // already applied on an earlier attempt
            const { newBalance, clawed } = applyClawback(Number(curL?.points) || 0, pointsRequested);
            return { patch: { points: newBalance, clawedRefunds: JSON.stringify([...applied, refundId].slice(-100)), updatedAt: Date.now() }, result: clawed };
          });
          pointsClawed = out.ok ? out.result : 0;
        }
        await firestoreWrite('storeRefunds', refundId, { pointsRequested, pointsClawed }).catch(() => {});
      }
      res.json({ ok: true, refundId, duplicate: committed.duplicate, amountCents: entry.amountCents, taxCents: entry.taxCents, allocations: entry.allocations, restocked, fullyRefunded: committed.fullyRefunded, approvedBy, pointsClawed, credits });
    } catch (err: any) { console.error('/api/store/pos-refund', err?.message || err); res.status(500).json({ error: 'Refund failed.' }); }
  });

  // ── Cash drawer + end of day ──────────────────────────────────────────────────────────────────
  // businesses/{b}/drawerSessions/{id}: server-written. CONCURRENCY: "only one open drawer" is a CAS on the
  // pointer doc businesses/{b}/drawerState/current; every movement and the close are CAS writes on the session
  // doc, so a movement racing a close forces the close to recompute its Z report from the new movements.
  const loadZInputs = async (businessUid: string, from: number, to: number) => {
    const [os, rs] = await Promise.all([sellerDocs('storeOrders', businessUid), sellerDocs('storeRefunds', businessUid)]);
    return {
      orders: os.filter((o: any) => o.source === 'POS').map(normalizeOrderZ).filter(o => o.createdAt >= from && o.createdAt <= to),
      refunds: rs.map(normalizeRefundZ).filter(r => r.createdAt >= from && r.createdAt <= to),
    };
  };
  const drawerView = (id: string, d: Record<string, any>) => ({ id, openedAt: d.openedAt, openedByName: d.openedByName, startFloatCents: d.startFloatCents, movements: jparse(d.movements, []), status: d.status });
  const currentDrawer = async (b: string) => {
    const ptr = await restCas(`businesses/${b}/drawerState`).get('current');
    const id = ptr?.data.openId ? String(ptr.data.openId) : '';
    if (!id) return null;
    const s = await restCas(`businesses/${b}/drawerSessions`).get(id);
    return s && s.data.status === 'OPEN' ? { id, data: s.data } : null;
  };

  app.post('/api/register/drawer', authMiddleware, express.json({ limit: '32kb' }), async (req: any, res) => {
    try {
      const { businessUid, action } = req.body || {};
      if (!businessUid) return res.status(400).json({ error: 'businessUid required.' });
      const b = String(businessUid);
      const need: RegisterPermission = action === 'close' ? 'CLOSE_DRAWER' : 'RING_SALES';
      const actor = await resolveRegisterActor(req, b, need);
      if (actor.ok === false) return res.status(actor.status).json({ error: actor.error, code: actor.code });
      const sessions = restCas(`businesses/${b}/drawerSessions`), pointer = restCas(`businesses/${b}/drawerState`);
      const cur = await currentDrawer(b);

      if (action === 'status') {
        if (!cur) return res.json({ open: null });
        const body: any = { open: drawerView(cur.id, cur.data) };
        if (actor.perms.has('VIEW_REPORTS')) {
          const z = await loadZInputs(b, cur.data.openedAt, Date.now());
          body.z = buildZReport(z.orders, z.refunds, jparse(cur.data.movements, []), cur.data.startFloatCents, { from: cur.data.openedAt, to: Date.now() });
        }
        return res.json(body);
      }
      if (action === 'open') {
        const startFloatCents = Math.max(0, Math.min(100_000_000, Math.round(Number(req.body?.startFloatCents) || 0)));
        const id = `ds_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const now = Date.now();
        // Win the pointer first (CAS) - only one concurrent open can succeed; then create the session.
        const won = await casUpdate<string>(pointer, 'current', async p => {
          const existing = p?.openId ? await sessions.get(String(p.openId)) : null;
          if (existing && existing.data.status === 'OPEN') return { abort: true, result: 'OPEN' };
          return { patch: { openId: id }, result: 'WON' };
        });
        if (won.ok === false) return res.status(won.reason === 'ABORT' ? 409 : 503).json({ error: won.reason === 'ABORT' ? 'A drawer is already open.' : 'Drawer is busy - try again.' });
        const made = await firestoreCreateOnce(`businesses/${b}/drawerSessions`, id, { status: 'OPEN', openedAt: now, openedBy: actor.staffId, openedByName: actor.staffName, startFloatCents, movements: '[]' });
        if (made !== 'created') { await casUpdate(pointer, 'current', () => ({ patch: { openId: '' }, result: null })); return res.status(503).json({ error: 'Could not open the drawer.' }); }
        return res.json({ open: { id, openedAt: now, openedByName: actor.staffName, startFloatCents, movements: [], status: 'OPEN' } });
      }
      if (!cur) return res.status(409).json({ error: 'Open the drawer first.' });

      if (action === 'move') {
        const mv = sanitizeMovement(req.body?.movement, Date.now(), actor.staffName);
        if (mv.ok === false) return res.status(400).json({ error: mv.error });
        if (mv.m.type !== 'PAID_IN' && !actor.perms.has('CLOSE_DRAWER') && mv.m.amountCents > 10000) return res.status(403).json({ error: 'Payouts and drops over $100 need a manager.', code: 'FORBIDDEN' });
        const out = await casUpdate<DrawerMovement[] | null>(sessions, cur.id, s => {
          if (!s || s.status !== 'OPEN') return { abort: true, result: null };
          const next: DrawerMovement[] = [...jparse(s.movements, []), mv.m];
          return { patch: { movements: JSON.stringify(next) }, result: next };
        });
        if (!out.ok || !out.result) return res.status(out.ok === false && out.reason === 'ABORT' ? 409 : 503).json({ error: 'Could not record that - the drawer may have just closed.' });
        return res.json({ open: { ...drawerView(cur.id, cur.data), movements: out.result } });
      }
      if (action === 'close') {
        const counted = Math.round(Number(req.body?.countedCents));
        if (!Number.isFinite(counted) || counted < 0) return res.status(400).json({ error: 'Enter the cash you counted.' });
        const out = await casUpdate<ZReport | null>(sessions, cur.id, async s => {
          if (!s || s.status !== 'OPEN') return { abort: true, result: null };
          const now = Date.now();
          const zi = await loadZInputs(b, s.openedAt, now);
          const z = buildZReport(zi.orders, zi.refunds, jparse(s.movements, []), s.startFloatCents, { from: s.openedAt, to: now }, counted);
          return { patch: { status: 'CLOSED', closedAt: now, closedBy: actor.staffId, closedByName: actor.staffName, countedCents: counted, expectedCents: z.cash.expectedCents, varianceCents: z.cash.varianceCents ?? 0, zReport: JSON.stringify(z) }, result: z };
        });
        if (!out.ok || !out.result) return res.status(out.ok === false && out.reason === 'ABORT' ? 409 : 503).json({ error: out.ok === false && out.reason === 'ABORT' ? 'That drawer is already closed.' : 'Could not close - try again.' });
        await casUpdate(pointer, 'current', p => (p?.openId === cur.id ? { patch: { openId: '' }, result: null } : { abort: true, result: null })).catch(() => {});
        return res.json({ closed: true, z: out.result });
      }
      res.status(400).json({ error: 'Unknown drawer action.' });
    } catch (err: any) { console.error('/api/register/drawer', err?.message || err); res.status(500).json({ error: 'Drawer request failed.' }); }
  });

  // ── Receipts: public read-only link (+ optional email) ────────────────────────────────────────
  // Token = 24 random bytes (unguessable); `posReceipts/{token}` -> { orderId }. GET /r/:token renders HTML.
  const escHtml = (s: any) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
  const fmtMoney = (c: any) => `$${((Number(c) || 0) / 100).toFixed(2)}`;
  const renderReceiptHtml = (o: any, businessName: string): string => {
    const items = jparse(o.items, []) as any[];
    const tenders = parseTenders(o.tenders, o.tender, Math.round(Number(o.paidCents ?? o.totalCents) || 0));
    const rows = items.map(i => `<tr><td>${escHtml(i.qty)} x ${escHtml(i.title)}${i.variantName ? ` (${escHtml(i.variantName)})` : ''}</td><td class="r">${fmtMoney(i.chargeCents ?? i.unitAmount * i.qty)}</td></tr>`).join('');
    const tRows = tenders.map(t => `<tr><td>${escHtml(tenderLabel(t))}${t.reference ? ` <span class="m">ref ${escHtml(t.reference)}</span>` : ''}</td><td class="r">${fmtMoney(t.amountCents)}</td></tr>${typeof t.balanceCents === 'number' ? `<tr><td class="m" colspan="2">Remaining ${escHtml(tenderLabel(t))} balance: ${fmtMoney(t.balanceCents)}</td></tr>` : ''}`).join('');
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Receipt - ${escHtml(businessName)}</title><style>body{font-family:ui-monospace,Menlo,monospace;background:#0a0a0f;color:#fff;margin:0;padding:24px}.c{max-width:360px;margin:0 auto;background:#15151d;border:1px solid #2a2a36;border-radius:20px;padding:20px}h1{font-size:20px;margin:0 0 4px;font-style:italic;font-weight:900}table{width:100%;border-collapse:collapse;font-size:14px}td{padding:3px 0}.r{text-align:right}.m{color:#9a9aab;font-size:12px}hr{border:0;border-top:1px dashed #3a3a4a;margin:12px 0}.t td{font-weight:800;font-size:17px}</style></head><body><div class="c"><h1>${escHtml(businessName)}</h1><div class="m">${escHtml(new Date(Number(o.createdAt) || Date.now()).toLocaleString('en-US'))}${o.staffName ? ` - served by ${escHtml(o.staffName)}` : ''}</div><hr><table>${rows}</table><hr><table><tr><td>Subtotal</td><td class="r">${fmtMoney(o.subtotalCents)}</td></tr>${Number(o.discountCents) ? `<tr><td>Discounts</td><td class="r">-${fmtMoney(o.discountCents)}</td></tr>` : ''}${Number(o.taxCents) ? `<tr><td>Tax</td><td class="r">${fmtMoney(o.taxCents)}</td></tr>` : ''}${Number(o.tipCents) ? `<tr><td>Tip</td><td class="r">${fmtMoney(o.tipCents)}</td></tr>` : ''}<tr class="t"><td>Total</td><td class="r">${fmtMoney((Number(o.totalCents) || 0) + (Number(o.tipCents) || 0))}</td></tr></table><hr><table>${tRows}</table><hr><div class="m" style="text-align:center">Thank you!</div></div></body></html>`;
  };
  app.post('/api/store/receipt-link', authMiddleware, express.json({ limit: '16kb' }), async (req: any, res) => {
    try {
      const { businessUid, orderId, businessName, email } = req.body || {};
      if (!businessUid || !orderId) return res.status(400).json({ error: 'businessUid and orderId required.' });
      const actor = await resolveRegisterActor(req, String(businessUid), 'RING_SALES');
      if (actor.ok === false) return res.status(actor.status).json({ error: actor.error, code: actor.code });
      const order = await firestoreRead('storeOrders', String(orderId));
      if (!order || order.sellerId !== businessUid) return res.status(404).json({ error: 'Order not found.' });
      let token = String(order.receiptToken || '');
      if (!token) {
        token = nodeCrypto.randomBytes(24).toString('hex');
        const made = await firestoreCreateOnce('posReceipts', token, { orderId: String(orderId), businessUid: String(businessUid), businessName: String(businessName || 'Receipt').slice(0, 80), createdAt: Date.now() });
        if (made !== 'created') return res.status(503).json({ error: 'Could not create the receipt link.' });
        await firestoreWrite('storeOrders', String(orderId), { receiptToken: token }).catch(() => {});
      }
      const url = `${trustedRequestOrigin(req)}/r/${token}`;
      let emailed = false, configured = !!process.env.RESEND_API_KEY;
      const to = String(email || '').trim();
      if (to && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to) && configured) {
        const r = await fetch('https://api.resend.com/emails', {
          method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from: process.env.RESEND_FROM || 'Plajah <onboarding@resend.dev>', to, subject: `Your receipt from ${String(businessName || 'your purchase').slice(0, 80)}`, text: `Thanks for your purchase!\n\nView your receipt: ${url}` }),
        });
        emailed = r.ok;
      }
      res.json({ url, emailed, emailConfigured: configured });
    } catch (err: any) { console.error('/api/store/receipt-link', err?.message || err); res.status(500).json({ error: 'Could not create the receipt link.' }); }
  });
  app.get('/r/:token', async (req, res, next) => {
    try {
      const token = String(req.params.token || '');
      if (!/^[a-f0-9]{48}$/.test(token)) return next();
      const link = await firestoreRead('posReceipts', token);
      const order = link ? await firestoreRead('storeOrders', String(link.orderId)) : null;
      if (!link || !order) return res.status(404).type('html').send('<!doctype html><title>Receipt</title><p style="font-family:sans-serif;padding:24px">Receipt not found.</p>');
      res.set('Cache-Control', 'private, no-store').type('html').send(renderReceiptHtml(order, String(link.businessName || 'Receipt')));
    } catch { res.status(500).send('Could not load receipt.'); }
  });

  // ═══════════════════════════════════════════════════════════════════════════════════════════════
  // ── STORED VALUE: gift cards, store credit, prepaid wallets (services/storedValueCore) ──────────
  // businesses/{b}/storedValue/{cardId}       the card + its balance (CAS-updated; SERVER-WRITE-ONLY)
  // businesses/{b}/storedValueLedger/{id}     append-only entries, create-once id = cardId_idemKey
  // businesses/{b}/storedValueIndex/{hash}    code HASH -> cardId (server-only; no client rule). Full codes are never stored.
  // Customer-tied cards use deterministic ids (wallet w_<uid>, credit cr_<uid>) and have no code.
  // Selling a card is a LIABILITY (order.storedValueSoldCents), never revenue, never taxed, never stock.
  const svCards = (b: string): CasStore => restCas(`businesses/${b}/storedValue`);
  const svIdxPath = (b: string) => `businesses/${b}/storedValueIndex`;
  const svLedgerPath = (b: string) => `businesses/${b}/storedValueLedger`;
  // New cards hash ONLY under the secret pepper. Cards issued before it existed are indexed under the old derived key,
  // and that key stays read-only so a card already sold keeps working; nothing new is ever written under it.
  const svHmac = (key: string, b: string, code16: string) => nodeCrypto.createHmac('sha256', key).update(`${b}:${code16}`).digest('hex');
  const svHash = (b: string, code16: string) => svHmac(process.env.STORED_VALUE_PEPPER || '', b, code16);
  const svLegacyHash = (b: string, code16: string) => svHmac(`plajah-sv:${b}`, b, code16);
  const svSettings = async (b: string): Promise<{ limits: StoredValueLimits; expiryDays: number }> => {
    let sv: any = {};
    try { const d = await firestoreRead('businesses', b); const raw = d?.registerSettings ? (typeof d.registerSettings === 'string' ? JSON.parse(d.registerSettings) : d.registerSettings) : null; sv = raw?.storedValue || {}; } catch { /* defaults */ }
    const num = (v: any, d: number, lo: number, hi: number) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : d);
    // expiryDays: OWNER OPT-IN only (default 0 = never). Some US states restrict gift-card expiry.
    return { limits: { minIssueGiftCents: num(sv.minGiftCents, SV_DEFAULT.minIssueGiftCents, 100, 100_000), maxBalanceCents: num(sv.maxBalanceCents, SV_DEFAULT.maxBalanceCents, 1000, 1_000_000), minReloadCents: num(sv.minReloadCents, SV_DEFAULT.minReloadCents, 100, 100_000) }, expiryDays: num(sv.expiryDays, 0, 0, 3650) };
  };
  type SvOp = Omit<LedgerOp, 'now' | 'limits'>;
  /** Apply one op via CAS, then write the append-only ledger entry (create-once; replays re-write harmlessly). */
  const svApply = async (b: string, cardId: string, op: SvOp, cfg?: { limits: StoredValueLimits }): Promise<OpResult> => {
    const limits = (cfg || await svSettings(b)).limits;
    const full: LedgerOp = { ...op, now: Date.now(), limits };
    const r = await applyOp(svCards(b), cardId, full);
    if (r.ok === true) {
      const e = r.entry;
      await firestoreCreateOnce(svLedgerPath(b), ledgerEntryId(cardId, op.idemKey), {
        businessUid: b, cardId, kind: r.kind, last4: r.last4, customerUid: r.customerUid, type: e.type, deltaCents: e.deltaCents, balanceAfterCents: e.balanceAfterCents,
        at: e.at, idemKey: op.idemKey, ref: e.ref, reason: e.reason, by: e.by, byName: e.byName,
      }).catch(() => {});
    }
    return r;
  };
  /** Issue a CODED (bearer) card. Returns the full code ONCE; only the hash is stored. */
  const svIssueCoded = async (b: string, o: { kind: CardKind; cents: number; cardId?: string; idemKey: string; ref?: string; reason?: string; by?: string; byName?: string; recipientEmail?: string; recipientName?: string; customerUid?: string }): Promise<{ ok: true; duplicate: boolean; cardId: string; code: string | null; last4: string; balanceCents: number } | { ok: false; error: string; code?: string }> => {
    if (!process.env.STORED_VALUE_PEPPER) return { ok: false, error: 'Gift cards are not set up on this server. Nothing was charged.' };
    const cfg = await svSettings(b);
    for (let t = 0; t < 3; t++) {
      const code16 = generateCode(n => nodeCrypto.randomBytes(n));
      const hash = svHash(b, code16);
      const cardId = o.cardId || `gc_${nodeCrypto.randomBytes(9).toString('hex')}`;
      const claim = await firestoreCreateOnce(svIdxPath(b), hash, { cardId, kind: o.kind, createdAt: Date.now() });
      if (claim === 'exists') continue;
      if (claim === 'error') return { ok: false, error: 'Could not create the card. Nothing was charged.' };
      const expiresAt = o.kind === 'GIFT' && cfg.expiryDays > 0 ? Date.now() + cfg.expiryDays * 86_400_000 : undefined;
      const r = await svApply(b, cardId, { type: 'ISSUE', idemKey: o.idemKey, ref: o.ref, reason: o.reason, by: o.by, byName: o.byName,
        init: { kind: o.kind, last4: last4Of(code16), initialCents: o.cents, ...(o.customerUid ? { customerUid: o.customerUid } : {}), ...(o.recipientEmail ? { recipientEmail: o.recipientEmail } : {}), ...(o.recipientName ? { recipientName: o.recipientName } : {}), ...(expiresAt ? { expiresAt } : {}) } }, cfg);
      if (r.ok === false) { await firestoreDeleteDoc(svIdxPath(b), hash); return { ok: false, error: r.error, code: r.code }; }
      if (r.duplicate) { await firestoreDeleteDoc(svIdxPath(b), hash); return { ok: true, duplicate: true, cardId, code: null, last4: r.last4, balanceCents: r.balanceCents }; }
      return { ok: true, duplicate: false, cardId, code: formatCode(code16), last4: r.last4, balanceCents: r.balanceCents };
    }
    return { ok: false, error: 'Could not create the card. Try again.' };
  };
  /** Customer-tied wallet/credit (no code). Creates on first use. `RELOAD`/`REFUND_RESTORE` thereafter. */
  const svCustomerCard = async (b: string, kind: 'WALLET' | 'CREDIT', uid: string, o: { cents: number; idemKey: string; ref?: string; reason?: string; by?: string; byName?: string }): Promise<OpResult & { cardId: string }> => {
    const cardId = `${kind === 'WALLET' ? 'w' : 'cr'}_${uid}`.replace(/[^A-Za-z0-9_\-]/g, '').slice(0, 120);
    const cfg = await svSettings(b);
    const base = { idemKey: o.idemKey, ref: o.ref, reason: o.reason, by: o.by, byName: o.byName };
    let r = await svApply(b, cardId, { ...base, type: 'ISSUE', init: { kind, last4: uid.slice(-4).toUpperCase().padStart(4, '0'), initialCents: o.cents, customerUid: uid } }, cfg);
    if (r.ok === false && r.code === 'EXISTS' && o.cents > 0) r = await svApply(b, cardId, { ...base, type: kind === 'WALLET' ? 'RELOAD' : 'REFUND_RESTORE', amountCents: o.cents }, cfg);
    return { ...r, cardId };
  };
  const svCardByCode = async (b: string, codeIn: any): Promise<{ cardId: string; data: Record<string, any> } | null> => {
    const code16 = normalizeCode(codeIn) || 'X'.repeat(16);          // same work for malformed input
    const idx = (process.env.STORED_VALUE_PEPPER ? await firestoreRead(svIdxPath(b), svHash(b, code16)) : null)
      || await firestoreRead(svIdxPath(b), svLegacyHash(b, code16));
    if (!idx || !normalizeCode(codeIn)) return null;
    const c = await svCards(b).get(String(idx.cardId));
    return c ? { cardId: String(idx.cardId), data: c.data } : null;
  };
  /** Which card does this stored-value tender draw from? Generic error: never says whether a code exists. */
  const svResolveTender = async (b: string, t: Tender, customerUid: string | null): Promise<{ ok: true; cardId: string } | { ok: false; error: string }> => {
    const bad = { ok: false as const, error: 'That card is not valid.' };
    if (t.type === 'WALLET') return customerUid ? { ok: true, cardId: `w_${customerUid}`.replace(/[^A-Za-z0-9_\-]/g, '').slice(0, 120) } : { ok: false, error: 'Attach the customer to pay from their wallet.' };
    if (t.code) { const c = await svCardByCode(b, t.code); return c && c.data.kind === (t.type === 'GIFT' ? 'GIFT' : 'CREDIT') ? { ok: true, cardId: c.cardId } : bad; }
    if (t.type === 'STORE_CREDIT' && customerUid) return { ok: true, cardId: `cr_${customerUid}`.replace(/[^A-Za-z0-9_\-]/g, '').slice(0, 120) };
    return bad;
  };
  const svEmailGift = async (o: { to: string; businessName: string; code: string; amountCents: number; recipientName?: string; message?: string }): Promise<boolean> => {
    if (!process.env.RESEND_API_KEY || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(o.to)) return false;
    try {
      const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: process.env.RESEND_FROM || 'Plajah <onboarding@resend.dev>', to: o.to, subject: `Your ${o.businessName.slice(0, 60)} gift card`, text: giftCardEmailText({ businessName: o.businessName, code16: o.code.replace(/-/g, ''), amountCents: o.amountCents, recipientName: o.recipientName, message: o.message }) }) });
      return r.ok;
    } catch { return false; }
  };
  /** Sale-time gift lines out of the request body. */
  const svParseGiftLines = (raw: any, limits: StoredValueLimits): { ok: true; gifts: { cents: number; email?: string; name?: string; message?: string }[] } | { ok: false; error: string } => {
    const arr = Array.isArray(raw) ? raw.slice(0, 5) : [];
    const gifts: { cents: number; email?: string; name?: string; message?: string }[] = [];
    for (const g of arr) {
      const a = sanitizeIssueAmount(g?.amountCents, limits);
      if (a.ok === false) return { ok: false, error: a.error };
      if (a.cents < limits.minIssueGiftCents) return { ok: false, error: `Minimum gift card is $${(limits.minIssueGiftCents / 100).toFixed(2)}.` };
      const email = String(g?.recipientEmail || '').trim().slice(0, 120);
      gifts.push({ cents: a.cents, ...(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? { email } : {}), ...(g?.recipientName ? { name: String(g.recipientName).slice(0, 60) } : {}), ...(g?.message ? { message: String(g.message).slice(0, 300) } : {}) });
    }
    return { ok: true, gifts };
  };
  /** Online digital gift cards, issued by the Stripe webhook once paid (deterministic ids => webhook retries are safe). */
  const issueOnlineGiftCards = async (orderId: string, order: Record<string, any>): Promise<void> => {
    const b = String(order.businessUid || order.sellerId || '');
    let gifts: any[] = []; try { gifts = JSON.parse(String(order.giftCardsPending || '[]')); } catch { /* none */ }
    if (!b || !gifts.length || order.giftCardsIssued === true) return;
    const biz = await firestoreRead('businesses', b); const name = String(biz?.name || biz?.businessName || 'our shop').slice(0, 80);
    const links: string[] = [];
    for (let i = 0; i < gifts.length; i++) {
      const g = gifts[i];
      const r = await svIssueCoded(b, { kind: 'GIFT', cents: Math.round(g.cents), cardId: `gc_${orderId}_${i}`, idemKey: `iss_${orderId}_${i}`, ref: orderId, recipientEmail: g.email, recipientName: g.name, by: 'online', byName: 'Online store' });
      if (r.ok === true && r.code) {
        const to = g.email || String(order.customerEmail || '');
        const sent = to ? await svEmailGift({ to, businessName: name, code: r.code, amountCents: g.cents, recipientName: g.name, message: g.message }) : false;
        // No email service / no address: hold the code as a one-time link record the buyer can open from the order page.
        if (!sent) { const tok = nodeCrypto.randomBytes(24).toString('hex'); await firestoreCreateOnce('giftCardLinks', tok, { businessUid: b, orderId, code: r.code, amountCents: g.cents, createdAt: Date.now(), opened: false }); links.push(tok); }
      }
    }
    await firestoreWrite('storeOrders', orderId, { giftCardsIssued: true, ...(links.length ? { giftCardLinkTokens: JSON.stringify(links) } : {}) }).catch(() => {});
  };

  // Public balance check - rate limited per business+ip; always the same work and a minimum latency; every
  // failure (malformed, unknown, voided, expired) is the same 'Invalid card.' so it cannot be used to probe for codes.
  const svRate = new Map<string, RateState>();
  app.post('/api/stored-value/balance', express.json({ limit: '4kb' }), async (req: any, res) => {
    const t0 = Date.now();
    const pad = async () => { const w = 250 - (Date.now() - t0); if (w > 0) await new Promise(r => setTimeout(r, w)); };
    try {
      const b = String(req.body?.businessUid || '').slice(0, 128);
      const key = `${b}|${req.ip}`;
      const rl = rateCheck(svRate.get(key), t0, { max: 12, windowMs: 10 * 60_000 });
      svRate.set(key, rl.state);
      if (svRate.size > 5000) for (const [k, v] of svRate) if (t0 - v.windowStart > 10 * 60_000) svRate.delete(k);
      if (!rl.allowed) { await pad(); return res.status(429).json({ error: 'Too many attempts. Try again later.', code: 'RATE', retryAfterSec: Math.ceil(rl.retryAfterMs / 1000) }); }
      const c = b ? await svCardByCode(b, req.body?.code) : null;
      await pad();
      if (!c || c.data.status !== 'ACTIVE' || svIsExpired(c.data as any, Date.now())) return res.status(404).json({ error: 'Invalid card.' });
      res.json({ ok: true, kind: c.data.kind, balanceCents: Math.round(Number(c.data.balanceCents) || 0), last4: c.data.last4, ...(c.data.expiresAt ? { expiresAt: c.data.expiresAt } : {}) });
    } catch { await pad(); res.status(404).json({ error: 'Invalid card.' }); }
  });

  // Register: a customer's wallet + store credit balances (so the cashier can offer them as tenders).
  app.post('/api/stored-value/customer', authMiddleware, express.json({ limit: '4kb' }), async (req: any, res) => {
    try {
      const b = String(req.body?.businessUid || ''), uid = String(req.body?.customerUid || '').replace(/[^A-Za-z0-9_\-]/g, '');
      const actor = await resolveRegisterActor(req, b, 'RING_SALES');
      if (actor.ok === false) return res.status(actor.status).json({ error: actor.error, code: actor.code });
      if (!uid) return res.status(400).json({ error: 'customerUid required.' });
      const [w, c] = await Promise.all([svCards(b).get(`w_${uid}`), svCards(b).get(`cr_${uid}`)]);
      const pick = (x: any, id: string) => (x && x.data.status === 'ACTIVE' ? { cardId: id, balanceCents: Math.round(Number(x.data.balanceCents) || 0), last4: x.data.last4 } : null);
      res.json({ wallet: pick(w, `w_${uid}`), credit: pick(c, `cr_${uid}`) });
    } catch (err: any) { console.error('/api/stored-value/customer', err?.message || err); res.status(500).json({ error: 'Lookup failed.' }); }
  });

  // Manager gate shared by comp-issue / void / adjust: manager-or-owner role, or a manager PIN.
  const svManager = async (actor: any, b: string, pin: any): Promise<{ ok: true; name: string } | { ok: false; error: string }> => {
    if (actor.perms.has('REFUND') && canApprove(actor.role)) return { ok: true, name: actor.staffName };
    const m = await managerApproval(b, pin);
    return m ? { ok: true, name: m.name } : { ok: false, error: 'A manager PIN is needed for this.' };
  };

  // Issue WITHOUT a sale: manager comp (reason required) of a gift card / credit, or open a customer's wallet (optionally comped).
  app.post('/api/stored-value/issue', authMiddleware, express.json({ limit: '8kb' }), async (req: any, res) => {
    try {
      const b = String(req.body?.businessUid || '');
      const actor = await resolveRegisterActor(req, b, 'RING_SALES');
      if (actor.ok === false) return res.status(actor.status).json({ error: actor.error, code: actor.code });
      const kind: CardKind = req.body?.kind === 'WALLET' ? 'WALLET' : req.body?.kind === 'CREDIT' ? 'CREDIT' : 'GIFT';
      const cents = Math.round(Number(req.body?.amountCents) || 0);
      const reason = String(req.body?.reason || '').trim().slice(0, 200);
      const idem = cleanIdem(req.body?.idempotencyKey, `comp_${Date.now()}${Math.random().toString(36).slice(2, 8)}`);
      const uid = String(req.body?.customerUid || '').replace(/[^A-Za-z0-9_\-]/g, '');
      if (kind === 'WALLET') {
        if (!uid) return res.status(400).json({ error: 'Attach a customer to open a wallet.' });
        if (cents > 0) { if (!reason) return res.status(400).json({ error: 'A reason is required to comp wallet funds.' }); const m = await svManager(actor, b, req.body?.managerPin); if (m.ok === false) return res.status(403).json({ error: m.error, code: 'MANAGER_PIN' }); }
        const r = await svCustomerCard(b, 'WALLET', uid, { cents, idemKey: `wopen_${idem}`, reason: reason || 'wallet opened', by: actor.staffId, byName: actor.staffName });
        return r.ok === false ? res.status(400).json({ error: r.error, code: r.code }) : res.json({ ok: true, cardId: r.cardId, balanceCents: r.balanceCents, last4: r.last4 });
      }
      const a = sanitizeIssueAmount(cents, (await svSettings(b)).limits);
      if (a.ok === false) return res.status(400).json({ error: a.error });
      if (!reason) return res.status(400).json({ error: 'A reason is required for a comped card.' });
      const m = await svManager(actor, b, req.body?.managerPin);
      if (m.ok === false) return res.status(403).json({ error: m.error, code: 'MANAGER_PIN' });
      const email = String(req.body?.recipientEmail || '').trim().slice(0, 120);
      const out = await svIssueCoded(b, { kind, cents: a.cents, idemKey: `comp_${idem}`, reason: `comp: ${reason} (approved ${m.name})`, by: actor.staffId, byName: actor.staffName, recipientEmail: email || undefined });
      if (out.ok === false) return res.status(400).json({ error: out.error, code: out.code });
      let emailed = false;
      if (email && out.code) emailed = await svEmailGift({ to: email, businessName: String(req.body?.businessName || 'our shop').slice(0, 80), code: out.code, amountCents: a.cents });
      res.json({ ok: true, cardId: out.cardId, code: out.code, last4: out.last4, balanceCents: out.balanceCents, emailed, duplicate: out.duplicate });
    } catch (err: any) { console.error('/api/stored-value/issue', err?.message || err); res.status(500).json({ error: 'Could not issue the card.' }); }
  });

  // Reload a customer's wallet, PAID FOR with a tender (cash/card/external). Recorded as a POS order whose
  // storedValueSoldCents is the reload (liability up, not revenue).
  app.post('/api/stored-value/reload', authMiddleware, express.json({ limit: '8kb' }), async (req: any, res) => {
    try {
      const b = String(req.body?.businessUid || '');
      const actor = await resolveRegisterActor(req, b, 'RING_SALES');
      if (actor.ok === false) return res.status(actor.status).json({ error: actor.error, code: actor.code });
      const uid = String(req.body?.customerUid || '').replace(/[^A-Za-z0-9_\-]/g, '');
      if (!uid) return res.status(400).json({ error: 'Attach the customer first.' });
      const cfg = await svSettings(b);
      const a = sanitizeIssueAmount(req.body?.amountCents, cfg.limits);
      if (a.ok === false) return res.status(400).json({ error: a.error });
      const tv = validateTenders(req.body?.tenders, a.cents, { storedValueMaxCents: 0 });
      if (tv.ok === false) return res.status(400).json({ error: tv.error, code: 'TENDER' });
      const orderId = `pos_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      const r = await svCustomerCard(b, 'WALLET', uid, { cents: a.cents, idemKey: `reload_${orderId}`, ref: orderId, by: actor.staffId, byName: actor.staffName });
      if (r.ok === false) return res.status(400).json({ error: r.error, code: r.code });
      try {
        await firestoreWrite('storeOrders', orderId, {
          businessUid: b, customerUid: uid, buyerId: uid, sellerId: b, items: '[]', subtotalCents: 0, discountCents: 0, taxCents: 0, tipCents: 0, totalCents: 0, paidCents: a.cents,
          storedValueSoldCents: a.cents, walletReloadCardId: r.cardId, tenders: JSON.stringify(tv.tenders), tender: tv.tenders.length > 1 ? 'SPLIT' : (tv.tenders[0].type === 'EXTERNAL' ? String(tv.tenders[0].kind) : tv.tenders[0].type),
          staffId: actor.staffId, staffName: actor.staffName, source: 'POS', fulfillment: 'PICKUP', status: 'CONFIRMED', createdAt: Date.now(), paidAt: Date.now(),
        }, true);
      } catch (e) {
        await svApply(b, r.cardId, { type: 'VOID', idemKey: `rbv_${orderId}`, reason: 'reload order failed' }).catch(() => {});   // never leave unpaid funds
        throw e;
      }
      // Top-up bonus (owner-set promo, e.g. load $50 get $5): an ADJUST ledger entry with a deterministic idempotency key,
      // so a retried reload can never pay it twice. A bonus failure never fails the (already paid) reload.
      let bonusCents = 0; let balanceAfter = r.balanceCents;
      try {
        const promo = await loadWalletPromo(firestoreRead, b); const bonus = computeTopUpBonus(promo, a.cents);
        if (bonus.bonusCents > 0) {
          const br = await svApply(b, r.cardId, { type: 'ADJUST', idemKey: bonusIdemKey(orderId), amountCents: bonus.bonusCents, ref: orderId, reason: bonus.label, by: actor.staffId, byName: actor.staffName }, cfg);
          if (br.ok === true) { bonusCents = bonus.bonusCents; balanceAfter = br.balanceCents; } else console.error('wallet bonus not applied', br.code);
        }
      } catch (e: any) { console.error('wallet bonus failed', e?.message); }
      res.json({ ok: true, orderId, cardId: r.cardId, balanceCents: balanceAfter, bonusCents, changeCents: tv.changeCents, paidCents: a.cents, tenders: tv.tenders });
    } catch (err: any) { console.error('/api/stored-value/reload', err?.message || err); res.status(500).json({ error: 'Could not reload the wallet.' }); }
  });

  // Void / adjust (manager PIN or manager role + reason; both land in the audit ledger).
  app.post('/api/stored-value/modify', authMiddleware, express.json({ limit: '8kb' }), async (req: any, res) => {
    try {
      const b = String(req.body?.businessUid || ''), cardId = String(req.body?.cardId || '').replace(/[^A-Za-z0-9_\-]/g, '');
      const actor = await resolveRegisterActor(req, b, 'VIEW_REPORTS');
      if (actor.ok === false) return res.status(actor.status).json({ error: actor.error, code: actor.code });
      const reason = String(req.body?.reason || '').trim().slice(0, 200);
      if (!cardId || !reason) return res.status(400).json({ error: 'cardId and a reason are required.' });
      const m = await svManager(actor, b, req.body?.managerPin);
      if (m.ok === false) return res.status(403).json({ error: m.error, code: 'MANAGER_PIN' });
      const idem = cleanIdem(req.body?.idempotencyKey, `m_${Date.now()}${Math.random().toString(36).slice(2, 8)}`);
      const action = req.body?.action === 'ADJUST' ? 'ADJUST' : 'VOID';
      const r = await svApply(b, cardId, { type: action, idemKey: `${action.toLowerCase()}_${idem}`, amountCents: action === 'ADJUST' ? Math.round(Number(req.body?.deltaCents) || 0) : undefined, reason: `${reason} (approved ${m.name})`, by: actor.staffId, byName: actor.staffName });
      if (r.ok === false) return res.status(r.code === 'NOT_FOUND' ? 404 : r.code === 'CONFLICT' ? 409 : 400).json({ error: r.error, code: r.code });
      res.json({ ok: true, balanceCents: r.balanceCents, duplicate: r.duplicate });
    } catch (err: any) { console.error('/api/stored-value/modify', err?.message || err); res.status(500).json({ error: 'Could not update the card.' }); }
  });

  // Back office: card list (no hashes ever) + liability report for a period.
  app.post('/api/stored-value/admin', authMiddleware, express.json({ limit: '4kb' }), async (req: any, res) => {
    try {
      const b = String(req.body?.businessUid || '');
      const actor = await resolveRegisterActor(req, b, 'VIEW_REPORTS');
      if (actor.ok === false) return res.status(actor.status).json({ error: actor.error, code: actor.code });
      const now = Date.now();
      const from = Number.isFinite(Number(req.body?.from)) ? Number(req.body.from) : now - 30 * 86_400_000, to = Number.isFinite(Number(req.body?.to)) ? Number(req.body.to) : now;
      const [cardDocs, ledDocs] = await Promise.all([fsListSub(`businesses/${b}`, 'storedValue', 1000), fsListSub(`businesses/${b}`, 'storedValueLedger', 3000)]);
      const cards = cardDocs.map(d => ({ id: d.id, kind: d.data.kind as CardKind, status: (d.data.status || 'ACTIVE') as any, balanceCents: Math.round(Number(d.data.balanceCents) || 0), initialCents: Math.round(Number(d.data.initialCents) || 0), last4: String(d.data.last4 || ''), createdAt: Number(d.data.createdAt) || 0, updatedAt: Number(d.data.updatedAt) || 0, customerUid: d.data.customerUid, recipientEmail: d.data.recipientEmail, recipientName: d.data.recipientName, expiresAt: d.data.expiresAt }));
      const ledger = ledDocs.map(d => ({ id: d.id, cardId: String(d.data.cardId), type: d.data.type, deltaCents: Math.round(Number(d.data.deltaCents) || 0), balanceAfterCents: Math.round(Number(d.data.balanceAfterCents) || 0), at: Number(d.data.at) || 0, reason: d.data.reason, ref: d.data.ref, byName: d.data.byName, last4: d.data.last4 }));
      const q = String(req.body?.q || '');
      res.json({ report: buildLiabilityReport(cards as any, ledger as any, { from, to }, now), cards: searchCards(cards as any, q).sort((a: any, b2: any) => b2.createdAt - a.createdAt).slice(0, 200),
        ledger: (req.body?.cardId ? ledger.filter(l => l.cardId === String(req.body.cardId)) : ledger.slice(-0)).sort((a, b2) => b2.at - a.at).slice(0, 100), truncated: cardDocs.length >= 1000 || ledDocs.length >= 3000 });
    } catch (err: any) { console.error('/api/stored-value/admin', err?.message || err); res.status(500).json({ error: 'Could not load stored value.' }); }
  });

  // Online: a customer buys a DIGITAL gift card from the storefront (own Stripe session; webhook issues + emails it).
  app.post('/api/stored-value/buy-online', authMiddleware, express.json({ limit: '8kb' }), async (req: any, res) => {
    try {
      const b = String(req.body?.businessUid || '');
      if (!b) return res.status(400).json({ error: 'businessUid required.' });
      const acct = await shopPayoutAccount(b);
      if (!acct) return res.status(400).json({ error: STRIPE_TEST_MODE ? 'Stripe test mode: set STRIPE_TEST_DESTINATION (run scripts/stripeTestSetup.mjs).' : 'This shop has not connected Stripe payouts yet.' });
      const parsed = svParseGiftLines(req.body?.giftCards, (await svSettings(b)).limits);
      if (parsed.ok === false) return res.status(400).json({ error: parsed.error });
      if (!parsed.gifts.length) return res.status(400).json({ error: 'Choose a gift card amount.' });
      const orderId = `so_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      const total = parsed.gifts.reduce((s, g) => s + g.cents, 0);
      const origin = trustedRequestOrigin(req);
      const session = await getStripe().checkout.sessions.create({
        mode: 'payment', payment_method_types: ['card'], expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
        line_items: parsed.gifts.map(g => ({ price_data: { currency: 'usd', product_data: { name: 'Gift card' }, unit_amount: g.cents }, quantity: 1 })),
        payment_intent_data: { transfer_data: { destination: acct }, metadata: { type: 'store_order', orderId, businessUid: b } },
        success_url: `${origin}/?order=success`, cancel_url: `${origin}/?order=cancelled`, metadata: { type: 'store_order', orderId, businessUid: b },
      });
      await firestoreWrite('storeOrders', orderId, {
        businessUid: b, customerUid: req.uid, buyerId: req.uid, sellerId: b, items: '[]', subtotalCents: 0, shippingCents: 0, taxCents: 0, totalCents: total, storedValueSoldCents: total,
        giftCardsPending: JSON.stringify(parsed.gifts), fulfillment: 'PICKUP', status: 'PENDING_PAYMENT', createdAt: Date.now(), stripeSessionId: session.id,
      });
      res.json({ url: session.url, orderId });
    } catch (err: any) { console.error('/api/stored-value/buy-online', err?.message || err); res.status(500).json({ error: 'Could not start checkout.' }); }
  });
  // ═══════════ end STORED VALUE ═══════════════════════════════════════════════════════════════════

  // ── Music sync license — one-time per-project license, pays the musician ─────
  app.post('/api/stripe/purchase-sync-license', authMiddleware, express.json(), async (req: any, res) => {
    try {
      const { trackId, albumId, editId, editTitle } = req.body || {};
      const buyerUid = req.uid;
      if (!trackId || !albumId || !editId) return res.status(400).json({ error: 'Missing trackId, albumId, or editId.' });

      // Verify the fee + rights owner from the album server-side (never trust the client).
      const albumDoc = await fetchFirebaseDoc('albums', albumId);
      if (!albumDoc?.fields) return res.status(404).json({ error: 'Album not found.' });
      const albumOwner = albumDoc.fields.ownerId?.stringValue || '';
      // `tracks` may be a native Firestore array (arrayValue) OR a JSON string.
      let found: { syncLicenseFee: number; title: string; rightsOwnerId: string } | null = null;
      const trackVals = albumDoc.fields.tracks?.arrayValue?.values;
      if (trackVals) {
        for (const tv of trackVals) {
          const tf = tv.mapValue?.fields || {};
          if (tf.id?.stringValue === trackId) {
            found = {
              syncLicenseFee: Number(tf.syncLicenseFee?.doubleValue ?? tf.syncLicenseFee?.integerValue ?? 0),
              title: tf.title?.stringValue || '',
              rightsOwnerId: tf.rightsOwnerId?.stringValue || '',
            };
            break;
          }
        }
      } else if (albumDoc.fields.tracks?.stringValue) {
        try {
          const arr = JSON.parse(albumDoc.fields.tracks.stringValue);
          const t = (arr || []).find((x: any) => x.id === trackId);
          if (t) found = { syncLicenseFee: Number(t.syncLicenseFee || 0), title: t.title || '', rightsOwnerId: t.rightsOwnerId || '' };
        } catch { /* fall through */ }
      }
      if (!found) return res.status(404).json({ error: 'Track not found on that album.' });
      const feeUsd = found.syncLicenseFee;
      const trackTitle = found.title;
      const rightsOwnerUid = found.rightsOwnerId || albumOwner;
      if (!(feeUsd > 0)) return res.status(400).json({ error: 'This track is not offered for sync licensing.' });
      if (!rightsOwnerUid) return res.status(400).json({ error: 'This track has no rights owner on file.' });
      if (rightsOwnerUid === buyerUid) return res.status(400).json({ error: 'You already own this track — no license needed.' });

      // The musician must be able to receive payouts.
      const ownerUser = await firestoreRead('users', rightsOwnerUid);
      const acct = ownerUser?.stripeConnectAccountId as string | undefined;
      if (!acct) return res.status(400).json({ error: 'The rights holder has not set up payouts yet.' });
      const stripe = getStripe();
      try {
        const acctInfo = await stripe.accounts.retrieve(acct);
        if (!acctInfo.payouts_enabled) return res.status(400).json({ error: 'The rights holder cannot receive payouts yet.' });
      } catch { return res.status(400).json({ error: 'Could not verify the rights holder’s payout account.' }); }

      const feeCents = Math.round(feeUsd * 100);
      if (feeCents < 100) return res.status(400).json({ error: 'Sync fee must be at least $1.00.' });
      const syncFees = saleBreakdown(feeCents, await sellerHasPlajahPlus(String(rightsOwnerUid)));
      const platformFee = syncFees.applicationFeeCents;
      const appUrl = process.env.VITE_APP_URL ?? 'https://plajah.com';
      const meta = { type: 'sync_license', trackId, albumId, rightsOwnerUid, buyerUid, editId, editTitle: editTitle || '', feeCents: String(feeCents), trackTitle, route: 'direct', platformFeePct: String(syncFees.feePct), platformFeeCents: String(syncFees.platformFeeCents), processingCents: String(syncFees.processingCents) };
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        payment_method_types: ['card'],
        line_items: [{ price_data: { currency: 'usd', product_data: { name: `Sync license — ${trackTitle || 'track'}` }, unit_amount: feeCents }, quantity: 1 }],
        payment_intent_data: { application_fee_amount: platformFee, transfer_data: { destination: acct }, metadata: meta },
        metadata: meta,
        success_url: `${appUrl}?license_success=${encodeURIComponent(trackId)}`,
        cancel_url: `${appUrl}?license_cancel=1`,
      });
      res.json({ url: session.url });
    } catch (err: any) {
      console.error('/api/stripe/purchase-sync-license', err.message);
      res.status(500).json({ error: err.message });
    }
  });

  // ── Creator course checkout (paid enrollment) ──────────────────────────────────────────────────
  // Price, owner, capacity and publish state are read from Firestore, NEVER trusted from the client.
  // Money goes straight to the instructor's Connect account minus Plajah's 5% direct-sale cut.
  // Enrollment itself is granted by the checkout.session.completed webhook, not here.
  app.post('/api/stripe/course-checkout', authMiddleware, express.json(), async (req: any, res) => {
    try {
      const courseId = String(req.body?.courseId || '');
      if (!/^[A-Za-z0-9_-]{3,80}$/.test(courseId)) return res.status(400).json({ error: 'Missing course.' });
      const course = await firestoreGetDeep('classrooms', courseId);
      if (!course) return res.status(404).json({ error: 'Course not found.' });
      if ((course.track || 'CREATOR') !== 'CREATOR') return res.status(400).json({ error: 'This is not a creator course.' });
      if (course.status === 'DRAFT') return res.status(400).json({ error: 'This course is not published yet.' });
      const priceCents = Math.round(Number(course.price || 0) * 100);
      if (!(priceCents >= 100)) return res.status(400).json({ error: 'Paid courses must cost at least $1.00. Free courses enroll directly.' });
      const ownerUid = String(course.ownerId || '');
      if (!ownerUid) return res.status(400).json({ error: 'This course has no instructor on file.' });
      if (ownerUid === req.uid) return res.status(400).json({ error: 'This is your own course.' });
      const enrolled = await fsClassRoster(courseId, course);
      if (enrolled.includes(req.uid)) return res.status(400).json({ error: 'You are already enrolled.' });
      const capacity = Number(course.capacity || 0);
      if (capacity > 0 && enrolled.filter(u => u !== ownerUid).length >= capacity) return res.status(409).json({ error: 'This course is full.' });

      const ownerUser = await firestoreRead('users', ownerUid);
      const acct = ownerUser?.stripeConnectAccountId as string | undefined;
      if (!acct) return res.status(400).json({ error: 'The instructor has not set up payouts yet.' });
      const stripe = getStripe();
      try {
        const info = await stripe.accounts.retrieve(acct);
        if (!info.payouts_enabled) return res.status(400).json({ error: 'The instructor cannot receive payouts yet.' });
      } catch { return res.status(400).json({ error: 'Could not verify the instructor payout account.' }); }

      const platformFee = saleBreakdown(priceCents, await sellerHasPlajahPlus(String(ownerUid))).applicationFeeCents;
      const origin = trustedRequestOrigin(req);
      const meta = { type: 'course_enrollment', courseId, uid: req.uid, ownerUid, platformFeeCents: String(platformFee) };
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        payment_method_types: ['card'],
        line_items: [{ price_data: { currency: 'usd', product_data: { name: String(course.title || 'Course').slice(0, 120), description: `Taught by ${String(course.ownerName || 'a Plajah creator').slice(0, 80)}` }, unit_amount: priceCents }, quantity: 1 }],
        payment_intent_data: { application_fee_amount: platformFee, transfer_data: { destination: acct }, metadata: meta },
        metadata: meta,
        client_reference_id: req.uid,
        success_url: `${origin}/?course=${encodeURIComponent(courseId)}&enrolled=1`,
        cancel_url: `${origin}/?course=${encodeURIComponent(courseId)}`,
      });
      res.json({ url: session.url });
    } catch (err: any) {
      console.error('/api/stripe/course-checkout', err.message);
      res.status(500).json({ error: 'Checkout could not be started.' });
    }
  });

  // Called when a learner returns from checkout (and whenever they open a course they paid for): if a
  // PAID claim exists for them, make sure the seat is granted. Covers a slow or failed webhook.
  app.post('/api/courses/enrollment-status', authMiddleware, express.json(), async (req: any, res) => {
    try {
      const courseId = String(req.body?.courseId || '');
      if (!/^[A-Za-z0-9_-]{3,80}$/.test(courseId)) return res.status(400).json({ error: 'Missing course.' });
      const claim = await firestoreRead('courseEnrollments', `${courseId}_${req.uid}`);
      if (!claim) return res.json({ paid: false, enrolled: false });
      const enrolled = await enrollPaidLearner(courseId, req.uid);
      res.json({ paid: true, enrolled });
    } catch (err: any) {
      console.error('/api/courses/enrollment-status', err.message);
      res.status(500).json({ error: 'Could not check enrollment.' });
    }
  });

  app.post('/api/stripe/club-membership', authMiddleware, express.json(), async (req: any, res) => {
    try {
      // Price, name and owner come from the club the creator published, never the request body.
      const clubId = String(req.body?.clubId || '');
      const interval: 'month' | 'year' = req.body?.interval === 'year' ? 'year' : 'month';
      const club = clubId ? await firestoreGetDeep('clubs', clubId) : null;
      if (!club) return res.status(404).json({ error: 'Club not found' });
      const creatorUid = String(club.creatorId || '');
      const monthly = Number(club.monthlyPrice) || 0;
      const amount = interval === 'year' ? (Number(club.yearlyPrice) || Math.round(monthly * 10)) : monthly;
      if (!creatorUid || !(amount > 0)) return res.status(400).json({ error: 'This club is free to join' });
      if (creatorUid === req.uid) return res.status(400).json({ error: 'You own this club' });
      const clubName = String(club.name || 'Fan Club');
      const stripe = getStripe();
      const clubCents = Math.round(amount * 100);
      const sale = await prepareSale(creatorUid, 'club', clubCents);
      if (sale.ok === false) return res.status(400).json({ error: sale.error });
      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        payment_method_types: ['card'],
        line_items: [{
          price_data: {
            currency: 'usd',
            recurring: { interval },
            product_data: { name: `${clubName} — Fan Club Membership` },
            unit_amount: Math.round(amount * 100),
          },
          quantity: 1,
        }],
        success_url: `${trustedRequestOrigin(req)}/?club_join=${clubId}&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${trustedRequestOrigin(req)}/?club=${clubId}`,
        metadata: { type: 'club_membership', clubId, uid: req.uid, creatorUid, interval, ...sale.meta },
        subscription_data: { ...subscriptionRouting(sale.route, clubCents, sale.fees), metadata: { type: 'club_membership', clubId, uid: req.uid, creatorUid, interval, ...sale.meta } },
        client_reference_id: req.uid,
      });
      res.json({ url: session.url });
    } catch (err: any) {
      console.error('[Stripe] club-membership checkout error:', err.message);
      res.status(500).json({ error: err.message || 'Failed to create checkout session' });
    }
  });

  // ── Sanctuary: recurring tier subscription (Patreon) ──────────────────────────
  app.post('/api/stripe/sanctuary-tier', authMiddleware, express.json(), async (req: any, res) => {
    try {
      // The tier (price, name, owner) is read from Firestore — NEVER trusted from the client, which
      // could otherwise buy a $50/month tier for $0.50.
      const { tierId, billingCycle } = req.body;
      if (!tierId || typeof tierId !== 'string') return res.status(400).json({ error: 'tierId is required' });
      const tier = await firestoreGetDeep('sanctuaryTiers', tierId);
      if (!tier || tier.isActive === false) return res.status(404).json({ error: 'That tier is not available' });
      const creatorId = String(tier.creatorId || '');
      const monthlyPrice = Number(tier.price) || 0;
      if (!creatorId) return res.status(400).json({ error: 'This tier has no creator' });
      if (creatorId === req.uid) return res.status(400).json({ error: "You can't join your own Sanctuary" });
      if (monthlyPrice <= 0) return res.status(400).json({ error: 'This tier is free — join it directly' });
      const tierName = String(tier.name || 'Membership'), tierColor = String(tier.color || '#C9A55C');
      const annualPrice = Number(tier.annualPrice) || 0;
      const annual = billingCycle === 'ANNUAL';
      const amount = annual ? Math.round((annualPrice || monthlyPrice * 12 * 0.9) * 100) : Math.round(monthlyPrice * 100);
      const sale = await prepareSale(creatorId, 'sanctuary', amount);
      if (sale.ok === false) return res.status(400).json({ error: sale.error });
      const subMeta = {
        type: 'sanctuary_membership', uid: req.uid, creatorUid: creatorId, creatorId,
        tierId, tierName, tierColor, billingCycle: annual ? 'ANNUAL' : 'MONTHLY',
        ...sale.meta,
      };
      const stripe = getStripe();
      const origin = trustedRequestOrigin(req);
      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        payment_method_types: ['card'],
        line_items: [{
          price_data: {
            currency: 'usd',
            recurring: { interval: annual ? 'year' : 'month' },
            product_data: { name: `${tierName} — Sanctuary Membership` },
            unit_amount: amount,
          },
          quantity: 1,
        }],
        success_url: `${origin}/?sanctuary_join=${creatorId}&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/?sanctuary=${creatorId}`,
        metadata: subMeta,
        // copied onto the Subscription so cancellations / failed payments can find the membership
        subscription_data: { ...subscriptionRouting(sale.route, amount, sale.fees), metadata: subMeta },
        client_reference_id: req.uid,
      });
      res.json({ url: session.url });
    } catch (err: any) {
      console.error('[Stripe] sanctuary-tier error:', err.message);
      res.status(500).json({ error: err.message || 'Failed to create checkout session' });
    }
  });

  // ── Sanctuary: one-time à la carte unlock ─────────────────────────────────────
  app.post('/api/stripe/sanctuary-unlock', authMiddleware, express.json(), async (req: any, res) => {
    try {
      const { creatorId, itemId, itemType, itemTitle } = req.body;
      if (!creatorId || !itemId) return res.status(400).json({ error: 'creatorId and itemId are required' });
      // The price is read from the item the creator published — never trusted from the client.
      const price = await sanctuaryUnlockPrice(String(creatorId), String(itemId), itemType === 'POST' ? 'POST' : 'CONTENT');
      if (!(price > 0)) return res.status(404).json({ error: 'That item is not for sale' });
      const sale = await prepareSale(String(creatorId), 'sanctuary', Math.round(price * 100));
      if (sale.ok === false) return res.status(400).json({ error: sale.error });
      const stripe = getStripe();
      const origin = trustedRequestOrigin(req);
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        payment_method_types: ['card'],
        line_items: [{
          price_data: {
            currency: 'usd',
            product_data: { name: `${itemTitle || 'Sanctuary content'} — Unlock` },
            unit_amount: Math.round(price * 100),
          },
          quantity: 1,
        }],
        success_url: `${origin}/?sanctuary_unlock=${itemId}&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/?sanctuary=${creatorId}`,
        payment_intent_data: paymentRouting(sale.route, sale.fees),
        metadata: {
          type: 'sanctuary_unlock', uid: req.uid, creatorUid: creatorId, creatorId,
          itemId, itemType: itemType || 'CONTENT', price: String(price),
          ...sale.meta,
        },
      });
      res.json({ url: session.url });
    } catch (err: any) {
      console.error('[Stripe] sanctuary-unlock error:', err.message);
      res.status(500).json({ error: err.message || 'Failed to create checkout session' });
    }
  });

  // ── Sanctuary memberships are SERVER-WRITTEN ─────────────────────────────────
  // firestore.rules forbid clients from creating or editing sanctuaryMemberships (a client could
  // otherwise mark itself an ACTIVE member of a paid tier). Paid tiers → Stripe webhook; free tiers →
  // this endpoint; cancelling → /cancel, which also stops the Stripe subscription.
  app.post('/api/sanctuary/join-free', authMiddleware, express.json(), async (req: any, res) => {
    try {
      const { tierId, billingCycle } = req.body || {};
      if (!tierId || typeof tierId !== 'string') return res.status(400).json({ error: 'tierId is required' });
      const tier = await firestoreGetDeep('sanctuaryTiers', tierId);
      if (!tier || tier.isActive === false) return res.status(404).json({ error: 'That tier is not available' });
      if ((Number(tier.price) || 0) > 0) return res.status(402).json({ error: 'This tier is paid — use checkout' });
      const creatorId = String(tier.creatorId || '');
      if (!creatorId || creatorId === req.uid) return res.status(400).json({ error: "You can't join this tier" });
      const id = `${creatorId}_${req.uid}`;
      const existing = await firestoreGetDeep('sanctuaryMemberships', id);
      const now = Date.now();
      const user = await firestoreGetDeep('users', req.uid);
      await firestorePatchDeep('sanctuaryMemberships', id, {
        id, tierId, tierName: String(tier.name || ''), tierColor: String(tier.color || '#C9A55C'),
        creatorId, memberId: req.uid,
        memberName: String(user?.displayName || user?.name || 'Member'), memberPhoto: String(user?.photoURL || user?.avatar || ''),
        billingCycle: billingCycle === 'ANNUAL' ? 'ANNUAL' : 'MONTHLY', status: 'ACTIVE',
        startedAt: existing?.status === 'ACTIVE' ? (existing.startedAt || now) : now, renewsAt: 0,
      });
      if (existing?.status !== 'ACTIVE') await firestoreIncrement(`sanctuaryTiers/${tierId}`, { memberCount: 1 }).catch(() => {});
      res.json({ id });
    } catch (err: any) {
      console.error('[Sanctuary] join-free error:', err.message);
      res.status(500).json({ error: 'Could not join right now' });
    }
  });

  app.post('/api/sanctuary/cancel', authMiddleware, express.json(), async (req: any, res) => {
    try {
      const { creatorId } = req.body || {};
      if (!creatorId || typeof creatorId !== 'string') return res.status(400).json({ error: 'creatorId is required' });
      const id = `${creatorId}_${req.uid}`;
      const m = await firestoreGetDeep('sanctuaryMemberships', id);
      if (!m || m.memberId !== req.uid) return res.status(404).json({ error: 'No membership to cancel' });
      if (m.stripeSubscriptionId) {
        // Paid: stop renewal at period end. Access stays until then; the subscription.deleted webhook
        // flips the membership to CANCELLED when Stripe actually ends it.
        await getStripe().subscriptions.update(String(m.stripeSubscriptionId), { cancel_at_period_end: true });
        await firestorePatchDeep('sanctuaryMemberships', id, { cancelAtPeriodEnd: true, cancelledAt: Date.now() });
        return res.json({ status: 'ACTIVE', endsAt: m.renewsAt || null });
      }
      await firestorePatchDeep('sanctuaryMemberships', id, { status: 'CANCELLED', cancelledAt: Date.now() });
      if (m.status === 'ACTIVE' && m.tierId) await firestoreIncrement(`sanctuaryTiers/${String(m.tierId)}`, { memberCount: -1 }).catch(() => {});
      res.json({ status: 'CANCELLED' });
    } catch (err: any) {
      console.error('[Sanctuary] cancel error:', err.message);
      res.status(500).json({ error: 'Could not cancel right now' });
    }
  });

  // ── Content purchase: "buy to own" a Taleo film or a Lorea book ──────────────
  // One-time payment. On success the webhook (type 'content_purchase') mints the
  // "own it forever" license into users/{buyer}/contentLicenses AND records the
  // creator earning via the generic 90/10 split path. Delivery/watermark ride in
  // metadata so the license reflects what the creator chose in the uploader.
  app.post('/api/stripe/content-purchase', authMiddleware, express.json(), async (req: any, res) => {
    try {
      let { kind, contentId, creatorUid, title, grant, price, delivery, watermark, rentalWindowHrs } = req.body;
      const { trackId } = req.body;
      let upgradeEdition = 0;
      // Music (Chora): the album/track price is read from Firestore, never trusted from the client.
      // A track purchase is licensed as `track` with contentId `<albumId>__<trackId>`.
      if (kind === 'album' || kind === 'track') {
        const albumId = String(contentId || '');
        if (!albumId || (kind === 'track' && !trackId)) return res.status(400).json({ error: 'albumId (contentId) and, for a track, trackId are required' });
        const adoc = await fetchFirebaseDoc('albums', albumId);
        const f = adoc?.fields;
        if (!f) return res.status(404).json({ error: 'Release not found' });
        const owner = f.ownerId?.stringValue || f.ownerUid?.stringValue || f.uid?.stringValue || f.creatorUid?.stringValue || '';
        if (!owner) return res.status(400).json({ error: 'This release has no owner to pay' });
        const num = (v: any) => v?.doubleValue !== undefined ? Number(v.doubleValue) : v?.integerValue !== undefined ? Number(v.integerValue) : 0;
        let resolved = 0, resolvedTitle = f.title?.stringValue || '';
        if (kind === 'album') {
          resolved = num(f.price);
        } else {
          const tr = (f.tracks?.arrayValue?.values || []).map((v: any) => v.mapValue?.fields).find((t: any) => t?.id?.stringValue === trackId);
          if (tr) {
            resolved = num(tr.price);
            resolvedTitle = tr.title?.stringValue || resolvedTitle;
          } else if (f.tracks?.stringValue) {
            // Some releases store tracks as a JSON string (same fallback as purchase-sync-license).
            let arr: any[] = [];
            try { arr = JSON.parse(f.tracks.stringValue) || []; } catch { /* fall through */ }
            const t = arr.find((x: any) => x?.id === trackId);
            if (!t) return res.status(404).json({ error: 'Track not found' });
            resolved = Number(t.price) || 0;
            resolvedTitle = t.title || resolvedTitle;
          } else {
            return res.status(404).json({ error: 'Track not found' });
          }
        }
        if (!(resolved > 0)) return res.status(400).json({ error: 'This release is not for sale' });
        creatorUid = owner; price = resolved; title = title || resolvedTitle; grant = 'PURCHASE';
        if (kind === 'track') contentId = `${albumId}__${trackId}`;
        delivery = 'PLAJAH_ONLY';
      }
      // Books (Lorea): same rule — price, payee and delivery terms come from the published album,
      // never the request body (a client could otherwise pay $0.01 or name any payee).
      if (kind === 'book') {
        const bookId = String(contentId || '');
        const b = bookId ? await firestoreGetDeep('albums', bookId) : null;
        if (!b || b.type !== 'BOOK') return res.status(404).json({ error: 'Book not found' });
        const owner = String(b.ownerId || b.ownerUid || b.creatorUid || '');
        if (!owner) return res.status(400).json({ error: 'This book has no owner to pay' });
        if (owner === req.uid) return res.status(400).json({ error: 'You already own this book — it’s yours' });
        let resolved = Number(b.price) || 0;
        if (!(resolved > 0)) return res.status(400).json({ error: 'This book is not for sale' });
        const registry = readEditionRegistry(b.bookEditions);
        const existingLic = await firestoreGetDeep(`users/${req.uid}/contentLicenses`, `book_${bookId}`);
        const want = Number(req.body?.upgradeEdition) || 0;
        if (want) {
          // Paid upgrade to a newer edition: only for a current licence holder, at the author's upgrade price.
          const ed = registry.list.find(e => e.number === want);
          if (!ed || ed.upgrade !== 'PAID' || !(Number(ed.upgradePrice) > 0)) return res.status(400).json({ error: 'That edition is not a paid upgrade' });
          if (!licenceActive(existingLic as any)) return res.status(400).json({ error: 'Buy the book first — the upgrade is for existing owners' });
          if (entitledEditions(existingLic as any, registry).has(want)) return res.status(400).json({ error: 'You already have this edition' });
          resolved = Number(ed.upgradePrice);
          upgradeEdition = want;
        } else if (licenceActive(existingLic as any)) {
          return res.status(400).json({ error: 'You already own this book' });
        }
        creatorUid = owner; price = resolved; title = String(b.title || title || '') + (upgradeEdition ? ` — Edition ${upgradeEdition} upgrade` : '');
        grant = 'PURCHASE';
        delivery = b.bookDistribution?.delivery === 'PLAJAH_ONLY' ? 'PLAJAH_ONLY' : 'DOWNLOAD_OPEN';
        watermark = b.bookDistribution?.watermark !== false;
        rentalWindowHrs = undefined;
      }
      // Films (Taleo): price, grant (rent/buy/PPV), payee, delivery and rental window all come
      // from the album's filmDistribution — the client only says whether it wants to rent or buy.
      if (kind === 'film') {
        const filmId = String(contentId || '');
        const fdoc = filmId ? await firestoreGetDeep('albums', filmId) : null;
        if (!fdoc || fdoc.type !== 'VIDEO') return res.status(404).json({ error: 'Film not found' });
        const owner = String(fdoc.ownerId || fdoc.ownerUid || fdoc.creatorUid || '');
        if (!owner) return res.status(400).json({ error: 'This film has no owner to pay' });
        if (owner === req.uid) return res.status(400).json({ error: 'You already own this film — it’s yours' });
        const charge = resolveFilmCharge(filmDistributionOf(fdoc), grant);
        if (charge.ok === false) return res.status(400).json({ error: charge.error });
        creatorUid = owner; price = charge.price; title = String(fdoc.title || title || '');
        grant = charge.grant; delivery = charge.delivery; watermark = charge.watermark;
        rentalWindowHrs = charge.rentalWindowHrs;
      }
      if ((kind !== 'film' && kind !== 'book' && kind !== 'album' && kind !== 'track') || !contentId || !creatorUid || typeof price !== 'number' || price <= 0) {
        return res.status(400).json({ error: 'kind (film|book|album|track), contentId, creatorUid and a positive price are required' });
      }
      const g = grant === 'RENTAL' || grant === 'PPV' ? grant : 'PURCHASE';
      const sale = await prepareSale(String(creatorUid), 'content_purchase', Math.round(price * 100), { isBook: kind === 'book' });
      if (sale.ok === false) return res.status(400).json({ error: sale.error });
      const stripe = getStripe();
      const origin = trustedRequestOrigin(req);
      const noun = kind === 'book' ? 'Book' : kind === 'album' ? 'Album' : kind === 'track' ? 'Track' : 'Film';
      const verb = g === 'RENTAL' ? 'Rental' : g === 'PPV' ? 'Premiere' : 'Purchase';
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        payment_method_types: ['card'],
        line_items: [{
          price_data: {
            currency: 'usd',
            product_data: { name: `${title || noun} — ${noun} ${verb}` },
            unit_amount: Math.round(price * 100),
          },
          quantity: 1,
        }],
        success_url: `${origin}/?content_purchased=${kind}:${contentId}&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/?content_cancelled=${kind}:${contentId}`,
        metadata: {
          type: 'content_purchase', uid: req.uid, creatorUid,
          kind, contentId, title: title || '', grant: g,
          price: String(price),
          delivery: delivery === 'PLAJAH_ONLY' ? 'PLAJAH_ONLY' : 'DOWNLOAD_OPEN',
          watermark: watermark === false ? 'false' : 'true',
          rentalWindowHrs: rentalWindowHrs ? String(rentalWindowHrs) : '',
          upgradeEdition: upgradeEdition ? String(upgradeEdition) : '',
          ...sale.meta,
        },
        // Mirrored onto the PaymentIntent so a later charge.refunded can find and revoke the licence.
        payment_intent_data: { ...paymentRouting(sale.route, sale.fees), metadata: { type: 'content_purchase', uid: req.uid, kind: String(kind), contentId: String(contentId), upgradeEdition: upgradeEdition ? String(upgradeEdition) : '' } },
      });
      res.json({ url: session.url });
    } catch (err: any) {
      console.error('[Stripe] content-purchase error:', err.message);
      res.status(500).json({ error: err.message || 'Failed to create checkout session' });
    }
  });

  // ── Sanctuary: one-time campaign pledge (Kickstarter/GoFundMe) ────────────────
  // IMMEDIATE-PAYOUT crowdfunding — NO escrow, NO all-or-nothing. The pledge is a
  // Connect Direct destination charge: it settles straight to the creator's connected
  // account at pledge time (Plajah never holds it). Platform fee (the application fee):
  //   • DONATION (personal-cause gifts/tips) → 0% — a pure gift, GoFundMe-style.
  //   • PROJECT  (back-a-project)            → 5%, waived to 0% if the creator is Plajah+.
  app.post('/api/stripe/sanctuary-pledge', authMiddleware, express.json(), async (req: any, res) => {
    try {
      const { sanctuaryId, creatorId, amount, campaignTitle, kind: rawKind } = req.body;
      if (!sanctuaryId || typeof amount !== 'number' || amount < 1) {
        return res.status(400).json({ error: 'sanctuaryId and amount (min $1) are required' });
      }
      const kind: 'DONATION' | 'PROJECT' = rawKind === 'DONATION' ? 'DONATION' : 'PROJECT';
      const creatorUid = creatorId || sanctuaryId;

      // Money must go DIRECT to the creator — no platform-collect fallback. If they
      // haven't onboarded to Stripe Connect, there's nowhere to send it.
      const ownerUser = await firestoreRead('users', creatorUid);
      const acct = ownerUser?.stripeConnectAccountId as string | undefined;
      if (!acct) return res.status(400).json({ error: 'This creator has not set up payouts yet, so pledges can’t be sent to them.' });
      const stripe = getStripe();
      try {
        const acctInfo = await stripe.accounts.retrieve(acct);
        if (!acctInfo.payouts_enabled) return res.status(400).json({ error: 'This creator can’t receive payouts yet.' });
      } catch { return res.status(400).json({ error: 'Could not verify the creator’s payout account.' }); }

      // Fee: 0% for donations; 5% for projects, waived if the creator holds Plajah+.
      let feePct = 0;
      if (kind === 'PROJECT') {
        const subs = await queryFirebase('plajahPlusSubscriptions', [{ field: 'subscriberId', value: creatorUid }], 10);
        const creatorHasPlus = subs.some((s: any) => ['active', 'trialing', 'past_due'].includes(String(s.status)));
        feePct = creatorHasPlus ? 0 : 0.05;
      }
      const amountCents = Math.round(amount * 100);
      const appFeeCents = Math.round(amountCents * feePct);

      const origin = trustedRequestOrigin(req);
      const productName = kind === 'DONATION'
        ? `${campaignTitle || 'Fundraiser'} — Donation`
        : `${campaignTitle || 'Project'} — Pledge`;
      const meta = {
        type: 'sanctuary_pledge', uid: req.uid, creatorUid,
        sanctuaryId, amount: String(amount), kind, platformFeeCents: String(appFeeCents),
      };
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        payment_method_types: ['card'],
        line_items: [{
          price_data: { currency: 'usd', product_data: { name: productName }, unit_amount: amountCents },
          quantity: 1,
        }],
        // DIRECT to the creator; Plajah takes only the application fee (if any).
        payment_intent_data: {
          transfer_data: { destination: acct },
          ...(appFeeCents > 0 ? { application_fee_amount: appFeeCents } : {}),
          metadata: meta,
        },
        success_url: `${origin}/?sanctuary_pledge=${sanctuaryId}&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/?sanctuary=${sanctuaryId}`,
        metadata: meta,
      });
      res.json({ url: session.url });
    } catch (err: any) {
      console.error('[Stripe] sanctuary-pledge error:', err.message);
      res.status(500).json({ error: err.message || 'Failed to create checkout session' });
    }
  });

  // ── Artist gift (Chora) ───────────────────────────────────────────────────────
  // A pure gift from a listener to an artist. Connect DIRECT destination charge: it settles to the
  // artist's connected account (Plajah never holds it) with a 0% application fee, same as a
  // Sanctuary DONATION. Bounded $1-$500 so a typo can't send a large charge.
  app.post('/api/stripe/artist-gift', authMiddleware, express.json(), async (req: any, res) => {
    try {
      const { creatorId, amount, albumId, title } = req.body;
      if (!creatorId || typeof amount !== 'number' || !(amount >= 1 && amount <= 500)) {
        return res.status(400).json({ error: 'creatorId and an amount between $1 and $500 are required' });
      }
      if (creatorId === req.uid) return res.status(400).json({ error: 'You cannot gift yourself.' });
      const ownerUser = await firestoreRead('users', creatorId);
      const acct = ownerUser?.stripeConnectAccountId as string | undefined;
      if (!acct) return res.status(400).json({ error: 'This artist has not set up payouts yet, so gifts cannot be sent to them.' });
      const stripe = getStripe();
      try {
        const acctInfo = await stripe.accounts.retrieve(acct);
        if (!acctInfo.payouts_enabled) return res.status(400).json({ error: 'This artist cannot receive payouts yet.' });
      } catch { return res.status(400).json({ error: 'Could not verify the artist payout account.' }); }
      const amountCents = Math.round(amount * 100);
      const origin = trustedRequestOrigin(req);
      const meta = { type: 'artist_gift', uid: req.uid, creatorUid: creatorId, albumId: albumId || '', amount: String(amount), title: String(title || '').slice(0, 120) };
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        payment_method_types: ['card'],
        line_items: [{ price_data: { currency: 'usd', product_data: { name: `Gift for ${title || 'the artist'}` }, unit_amount: amountCents }, quantity: 1 }],
        payment_intent_data: { transfer_data: { destination: acct }, metadata: meta },
        success_url: `${origin}/?gift=success&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/?gift=cancelled`,
        metadata: meta,
      });
      res.json({ url: session.url });
    } catch (err: any) {
      console.error('[Stripe] artist-gift error:', err.message);
      res.status(500).json({ error: err.message || 'Failed to create checkout session' });
    }
  });

  // ── Two-Gear Patronage & Sponsorship Payout Engine ───────────────────────────
  // Transfers straight to the recipient's connected Stripe account. Without one nothing is paid or
  // credited, because Plajah doesn't keep balances for people.
  // Moves platform money, so only a verified platform admin may call it. It used to be open to
  // anyone, who could send up to $500 per call to any connected account.
  app.post('/api/patronage/payout', authMiddleware, requireVerifiedAdmin, express.json(), async (req: any, res) => {
    try {
      const { recipientUid, amountCents, category = 'ad_patronage', sourceModel = 'PATRONAGE', albumId = '', sponsorName = '', note = '' } = req.body || {};
      const cleanCents = Math.round(Number(amountCents) || 0);
      if (!recipientUid || cleanCents <= 0 || cleanCents > 50000) {
        return res.status(400).json({ error: 'Valid recipientUid and amountCents (1..50000) required' });
      }

      const userDoc = await firestoreRead('users', recipientUid);
      const stripeConnectAccountId = userDoc?.stripeConnectAccountId as string | undefined;
      let settledDirectToStripe = false;
      if (!stripeConnectAccountId) return res.status(400).json({ error: 'This person has not set up payouts yet.' });

      if (stripeConnectAccountId && process.env.STRIPE_SECRET_KEY) {
        try {
          const stripe = getStripe();
          await (stripe as any).transfers.create({
            amount: cleanCents,
            currency: 'usd',
            destination: stripeConnectAccountId,
            metadata: {
              type: 'patronage_payout',
              recipientUid,
              category,
              sourceModel,
              albumId,
              sponsorName,
            },
          });
          settledDirectToStripe = true;
        } catch (transferErr: any) {
          console.error('[Patronage] transfer failed:', transferErr.message);
          return res.status(502).json({ error: 'The transfer did not go through. Nothing was paid.' });
        }
      }

      const existingWallet = (await firestoreRead('patronageWallets', recipientUid)) || {
        uid: recipientUid,
        pendingStripeBalanceCents: 0,
        lifetimeDirectStripeCents: 0,
        lifetimeEarnedCents: 0,
      };

      const updatedWallet = {
        uid: recipientUid,
        pendingStripeBalanceCents: settledDirectToStripe
          ? Number(existingWallet.pendingStripeBalanceCents || 0)
          : Number(existingWallet.pendingStripeBalanceCents || 0) + cleanCents,
        lifetimeDirectStripeCents: settledDirectToStripe
          ? Number(existingWallet.lifetimeDirectStripeCents || 0) + cleanCents
          : Number(existingWallet.lifetimeDirectStripeCents || 0),
        lifetimeEarnedCents: Number(existingWallet.lifetimeEarnedCents || 0) + cleanCents,
        updatedAt: Date.now(),
      };

      await firestoreWrite('patronageWallets', recipientUid, updatedWallet);
      await firestoreCreate('creatorEarnings', {
        creatorUid: recipientUid,
        payerUid: sponsorName || 'plajah_patronage',
        category,
        grossCents: cleanCents,
        platformFeeCents: 0,
        netCents: cleanCents,
        creatorNetCents: cleanCents,
        title: note || `${sourceModel} (${sponsorName || 'Plajah Patron'})`,
        status: settledDirectToStripe ? 'paid' : 'pending',
        timestamp: Date.now(),
      });

      res.json({ ok: true, settledDirectToStripe, wallet: updatedWallet });
    } catch (err: any) {
      console.error('[Patronage] payout error:', err.message);
      res.status(500).json({ error: err.message || 'Patronage payout failed' });
    }
  });

  app.post('/api/patronage/cashout-to-stripe', authMiddleware, express.json(), async (req: any, res) => {
    try {
      const uid = req.uid as string;   // the signed-in user cashes out their own wallet only
      const userDoc = await firestoreRead('users', uid);
      const acct = userDoc?.stripeConnectAccountId as string | undefined;
      if (!acct) {
        return res.status(400).json({ error: 'Connect your Stripe account in the Payment Dashboard first to cash out directly.' });
      }
      const wallet = await firestoreRead('patronageWallets', uid);
      const pendingCents = Math.round(Number(wallet?.pendingStripeBalanceCents || 0));
      if (pendingCents <= 0) {
        return res.status(400).json({ error: 'No pending balance to transfer.' });
      }
      const stripe = getStripe();
      await (stripe as any).transfers.create({
        amount: pendingCents,
        currency: 'usd',
        destination: acct,
        metadata: { type: 'patronage_wallet_cashout', uid },
      });
      const updatedWallet = {
        ...wallet,
        uid,
        pendingStripeBalanceCents: 0,
        lifetimeDirectStripeCents: Number(wallet?.lifetimeDirectStripeCents || 0) + pendingCents,
        updatedAt: Date.now(),
      };
      await firestoreWrite('patronageWallets', uid, updatedWallet);
      res.json({ ok: true, transferredCents: pendingCents, wallet: updatedWallet });
    } catch (err: any) {
      console.error('[Patronage] cashout error:', err.message);
      res.status(500).json({ error: err.message || 'Stripe transfer failed' });
    }
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // MERCH API — Printful + Gelato proxy + Stripe checkout + platform fee payout
  // All keys stay server-side. Frontend calls /api/merch/* with a Firebase token.
  // Platform fee: PLATFORM_MERCH_FEE_PCT env var (default 15%)
  // ─────────────────────────────────────────────────────────────────────────────

  const PRINTFUL_API = 'https://api.printful.com';
  const GELATO_API   = 'https://product.gelatoapis.com/v3';
  const GELATO_ORDER_API = 'https://order.gelatoapis.com';
  const PLATFORM_FEE = parseFloat(process.env.PLATFORM_MERCH_FEE_PCT ?? '15') / 100;

  const printfulHeaders = () => ({
    'Authorization': `Bearer ${process.env.PRINTFUL_API_KEY ?? ''}`,
    'Content-Type': 'application/json',
  });

  const gelatoHeaders = () => ({
    'X-API-KEY': process.env.GELATO_API_KEY ?? '',
    'Content-Type': 'application/json',
  });

  // ── Printful: fetch product catalog ─────────────────────────────────────────
  app.get('/api/merch/printful/catalog', authMiddleware, async (_req, res) => {
    try {
      const r = await fetch(`${PRINTFUL_API}/products?limit=20`, { headers: printfulHeaders() });
      const data = await r.json();
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Printful: fetch variants for a product ───────────────────────────────────
  app.get('/api/merch/printful/products/:id', authMiddleware, async (req, res) => {
    try {
      const r = await fetch(`${PRINTFUL_API}/products/${req.params.id}`, { headers: printfulHeaders() });
      const data = await r.json();
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Printful: upload design file ─────────────────────────────────────────────
  // Accepts multipart/form-data with field "file"
  app.post('/api/merch/printful/files', authMiddleware, async (req: any, res) => {
    try {
      // Stream the incoming multipart body directly to Printful
      const contentType = req.headers['content-type'] ?? 'multipart/form-data';
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      await new Promise(resolve => req.on('end', resolve));
      const body = Buffer.concat(chunks);

      const r = await fetch(`${PRINTFUL_API}/files`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${process.env.PRINTFUL_API_KEY ?? ''}`,
          'Content-Type': contentType,
          'Content-Length': String(body.length),
        },
        body,
      });
      const data = await r.json();
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Printful: generate mockup task ───────────────────────────────────────────
  app.post('/api/merch/printful/mockup/:productId', authMiddleware, express.json(), async (req, res) => {
    try {
      const r = await fetch(`${PRINTFUL_API}/mockup-generator/create-task/${req.params.productId}`, {
        method: 'POST',
        headers: printfulHeaders(),
        body: JSON.stringify(req.body),
      });
      const data = await r.json();
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Printful: poll mockup task result ────────────────────────────────────────
  app.get('/api/merch/printful/mockup/task', authMiddleware, async (req, res) => {
    try {
      const r = await fetch(`${PRINTFUL_API}/mockup-generator/task?task_key=${req.query.task_key}`, { headers: printfulHeaders() });
      const data = await r.json();
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Printful: create sync product (publish to Plajah's Printful store) ───────
  app.post('/api/merch/printful/products', authMiddleware, express.json(), async (req: any, res) => {
    try {
      const r = await fetch(`${PRINTFUL_API}/store/products`, {
        method: 'POST',
        headers: printfulHeaders(),
        body: JSON.stringify(req.body),
      });
      const data = await r.json();
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Gelato: fetch product catalog ────────────────────────────────────────────
  app.get('/api/merch/gelato/catalog', authMiddleware, async (_req, res) => {
    try {
      const r = await fetch(`${GELATO_API}/products?limit=20&category=apparel`, { headers: gelatoHeaders() });
      const data = await r.json();
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Gelato: fetch variants ────────────────────────────────────────────────────
  app.get('/api/merch/gelato/products/:uid/variants', authMiddleware, async (req, res) => {
    try {
      const r = await fetch(`${GELATO_API}/products/${req.params.uid}/variants`, { headers: gelatoHeaders() });
      const data = await r.json();
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Gelato: generate mockup ───────────────────────────────────────────────────
  app.post('/api/merch/gelato/mockup/:uid', authMiddleware, express.json(), async (req, res) => {
    try {
      const r = await fetch(`${GELATO_API}/products/${req.params.uid}/mockup`, {
        method: 'POST',
        headers: gelatoHeaders(),
        body: JSON.stringify(req.body),
      });
      const data = await r.json();
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Stripe: create merch checkout session ─────────────────────────────────────
  // Calculates platform fee, creates Stripe session, stores order intent in Firestore
  app.post('/api/merch/checkout', authMiddleware, express.json(), async (req: any, res) => {
    try {
      const { artistId, fulfillmentSource } = req.body as { artistId: string; fulfillmentSource: 'printful' | 'gelato' };
      const reqItems: { merchId: string; quantity: number }[] = Array.isArray(req.body?.items) ? req.body.items : [];
      if (!reqItems.length || !artistId) return res.status(400).json({ error: 'Missing items or artistId' });
      // Paused: the server doesn't know the printer's cost at checkout, so it can't charge the artist's account
      // directly and withhold that cost. Collecting first and paying later would mean holding their money.
      return res.status(503).json({ error: 'Merch checkout is not available yet.', code: 'MERCH_PAUSED' });

      // Every line is re-read from merch/{id}: price, title, image and Printful ids come from what the
      // artist published, and every item must belong to artistId. The client only picks items + qty.
      const items: { merchId: string; title: string; imageUrl: string; price: number; quantity: number; printfulVariantId?: number; printfulSyncProductId?: number }[] = [];
      for (const ri of reqItems.slice(0, 50)) {
        const qty = Math.floor(Number(ri?.quantity) || 0);
        if (!ri?.merchId || qty < 1 || qty > 20) return res.status(400).json({ error: 'Each item needs a merchId and a quantity of 1–20' });
        const m = await firestoreGetDeep('merch', String(ri.merchId));
        if (!m || String(m.ownerId || m.artistId || '') !== String(artistId)) return res.status(404).json({ error: 'Item not found in this store' });
        const list = Number(m.price) || 0, sale = Number(m.salePrice) || 0;
        const price = sale > 0 && sale < list ? sale : list;
        if (!(price > 0)) return res.status(400).json({ error: `${m.title || 'An item'} is not for sale` });
        items.push({
          merchId: String(ri.merchId), title: String(m.title || 'Merch'), imageUrl: String(m.imageUrl || ''), price, quantity: qty,
          printfulVariantId: m.printfulVariantId, printfulSyncProductId: m.printfulSyncProductId,
        });
      }

      const stripe = getStripe();
      const origin = trustedRequestOrigin(req);
      const orderId = `merch-${Date.now()}-${req.uid.slice(0, 6)}`;

      // Build Stripe line items (retail price — Plajah takes fee from revenue share)
      const lineItems = items.map(item => ({
        price_data: {
          currency: 'usd',
          product_data: {
            name: item.title,
            images: item.imageUrl ? [item.imageUrl] : [],
          },
          unit_amount: Math.round(item.price * 100), // cents
        },
        quantity: item.quantity,
      }));

      const subtotal = items.reduce((s, i) => s + i.price * i.quantity, 0);
      const platformFeeAmount = Math.round(subtotal * PLATFORM_FEE * 100); // cents

      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        payment_method_types: ['card'],
        line_items: lineItems,
        success_url: `${origin}/?merch_success=${orderId}&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/?merch_cancel=1`,
        metadata: {
          type: 'merch_order',
          orderId,
          artistId,
          buyerUid: req.uid,
          fulfillmentSource,
          platformFeeUsd: (platformFeeAmount / 100).toFixed(2),
          artistPayoutUsd: ((subtotal * 100 - platformFeeAmount) / 100).toFixed(2),
        },
        client_reference_id: req.uid,
        payment_intent_data: {
          // Transfer artist portion automatically if you use Stripe Connect (optional)
          // transfer_data: { destination: artistStripeAccountId },
          // application_fee_amount: platformFeeAmount,
          metadata: { orderId, artistId },
        },
      });

      // Record pending order in Firestore so webhook can fulfil it
      await firestoreWrite('merch_orders', orderId, {
        orderId,
        buyerUid: req.uid,
        artistId,
        fulfillmentSource,
        status: 'pending_payment',
        stripeSessionId: session.id,
        subtotalUsd: subtotal,
        platformFeeUsd: platformFeeAmount / 100,
        artistPayoutUsd: (subtotal * 100 - platformFeeAmount) / 100,
        itemsJson: JSON.stringify(items),
        timestamp: Date.now(),
      });

      res.json({ url: session.url, orderId });
    } catch (err: any) {
      console.error('[Merch] checkout error:', err.message);
      res.status(500).json({ error: err.message });
    }
  });

  // ── Stripe webhook: fulfil merch order after payment ─────────────────────────
  // Re-uses the existing /api/stripe/webhook handler pattern — add this case there.
  // Here we handle it inline via a dedicated route for clarity:
  app.post('/api/merch/stripe-webhook', express.raw({ type: 'application/json' }), async (req, res) => {
    const sig = req.headers['stripe-signature'] as string;
    const secret = process.env.STRIPE_MERCH_WEBHOOK_SECRET ?? process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) return res.status(500).json({ error: 'Webhook secret not configured' });

    let event: any;
    try {
      const stripe = getStripe();
      event = stripe.webhooks.constructEvent(req.body, sig, secret);
    } catch (err: any) {
      console.error('[Merch Webhook] signature verification failed:', err.message);
      return res.status(400).json({ error: 'Invalid signature' });
    }

    if (event.type === 'checkout.session.completed') {
      const session = event.data.object;
      if (session.metadata?.type !== 'merch_order') return res.json({ received: true });

      const { orderId, artistId, fulfillmentSource, artistPayoutUsd } = session.metadata;

      try {
        // 1. Mark order paid in Firestore
        await firestoreWrite('merch_orders', orderId, {
          status: 'paid',
          stripePaymentIntentId: session.payment_intent ?? '',
          paidAt: Date.now(),
        });

        // 2. Submit fulfillment order to Printful or Gelato
        // Shipping address comes from Stripe session — available in session.customer_details
        const addr = session.customer_details?.address;
        const name = session.customer_details?.name ?? '';
        const email = session.customer_details?.email ?? '';

        if (fulfillmentSource === 'printful' && addr) {
          const projectId = 'gen-lang-client-0665118474';
          const dbId = 'plajah-prod';
          const orderDoc = await fetchFirebaseDoc('merch_orders', orderId);
          const items = JSON.parse(orderDoc?.fields?.itemsJson?.stringValue ?? '[]');

          const pfOrder = await fetch(`${PRINTFUL_API}/orders`, {
            method: 'POST',
            headers: printfulHeaders(),
            body: JSON.stringify({
              external_id: orderId,
              shipping: 'STANDARD',
              recipient: {
                name,
                email,
                address1: addr.line1 ?? '',
                city: addr.city ?? '',
                state_code: addr.state ?? '',
                country_code: addr.country ?? 'US',
                zip: addr.postal_code ?? '',
              },
              items: items.map((i: any) => ({
                sync_variant_id: i.printfulSyncProductId,
                quantity: i.quantity,
                retail_price: i.price.toFixed(2),
              })),
            }),
          });
          const pfData = await pfOrder.json();
          await firestoreWrite('merch_orders', orderId, {
            status: 'fulfillment_submitted',
            printfulOrderId: String(pfData.result?.id ?? ''),
          });
        }

        if (fulfillmentSource === 'gelato' && addr) {
          const orderDoc = await fetchFirebaseDoc('merch_orders', orderId);
          const items = JSON.parse(orderDoc?.fields?.itemsJson?.stringValue ?? '[]');

          const glOrder = await fetch(`${GELATO_ORDER_API}/v4/orders`, {
            method: 'POST',
            headers: gelatoHeaders(),
            body: JSON.stringify({
              orderReferenceId: orderId,
              customerReferenceId: orderId,
              currency: 'USD',
              items: items.map((i: any, idx: number) => ({
                itemReferenceId: `${orderId}-${idx}`,
                productUid: i.gelatoProductUid ?? '',
                files: [{ type: 'default', url: i.designUrl ?? '' }],
                quantity: i.quantity,
              })),
              shippingAddress: {
                name,
                email,
                addressLine1: addr.line1 ?? '',
                city: addr.city ?? '',
                postCode: addr.postal_code ?? '',
                country: addr.country ?? 'US',
              },
            }),
          });
          const glData = await glOrder.json();
          await firestoreWrite('merch_orders', orderId, {
            status: 'fulfillment_submitted',
            gelatoOrderId: String(glData.id ?? ''),
          });
        }

        // 3. Record artist payout in Firestore (processed via your existing payout flow)
        const payoutId = `payout-merch-${orderId}`;
        await firestoreWrite('pending_payouts', payoutId, {
          type: 'merch',
          artistId,
          orderId,
          amountUsd: parseFloat(artistPayoutUsd ?? '0'),
          status: 'pending',
          createdAt: Date.now(),
        });

        console.log(`[Merch] Order ${orderId} fulfilled via ${fulfillmentSource}. Artist payout: $${artistPayoutUsd}`);
      } catch (err: any) {
        console.error(`[Merch] fulfillment error for ${orderId}:`, err.message);
        // Don't return 500 — Stripe will retry. Log and move on.
      }
    }

    res.json({ received: true });
  });

  // ── Merch: get order status ───────────────────────────────────────────────────
  app.get('/api/merch/orders/:orderId', authMiddleware, async (req: any, res) => {
    try {
      const doc = await fetchFirebaseDoc('merch_orders', req.params.orderId);
      if (!doc) return res.status(404).json({ error: 'Order not found' });
      // Only allow buyer or artist to read their own order
      const buyerUid = doc.fields?.buyerUid?.stringValue;
      const artistId = doc.fields?.artistId?.stringValue;
      if (req.uid !== buyerUid && req.uid !== artistId) return res.status(403).json({ error: 'Forbidden' });
      res.json(doc.fields);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── END MERCH API ─────────────────────────────────────────────────────────────

  // ── Plajah Aria Agent ─────────────────────────────────────────────────────────
  //
  // Uses Google Gemini 2.0 Flash with optional Google Search grounding.
  //
  // RE: "Microsoft WebIQ" — there is no Microsoft product called WebIQ.
  // The capability you're thinking of is either:
  //   a) Azure OpenAI with Bing grounding (bing_search tool in Azure deployments), or
  //   b) Microsoft Copilot Studio web connectors.
  // Since this platform already ships @google/genai, we use Gemini's built-in
  // Google Search grounding — same concept (live-web RAG), simpler integration,
  // cheaper at scale.  If you later want Bing specifically, swap the
  // googleSearch tool for a bing fetch and pass BING_API_KEY in .env.
  //
  // Privacy: all messages stored under  users/{uid}/muse_sessions/{sessionId}/messages
  // and usage counters under  users/{uid}/muse_usage/{YYYY-MM-DD}.
  // Firestore security rules must restrict each user's subtree to their own uid.
  //
  // Tier rate limits (enforced server-side — client-side is informational only):
  //   FREE        : 5 msg/day,   0 web searches, 0 uploads
  //   CREATOR     : 20 msg/day,  0 web searches, 2 uploads/session
  //   PLAJAH_PLUS : 40 msg/day,  8 web searches, 5 uploads/session
  //   PRO         : 100 msg/day, 20 web searches, 20 uploads/session
  //
  // Estimated cost at Gemini 2.0 Flash ($0.075/MTok in, $0.30/MTok out):
  //   PLAJAH_PLUS (~$19.99/mo): ~$0.45 Gemini + ~$2.10 grounding = ~$2.55/user/month
  //   PRO (~$49.99/mo)        : ~$1.13 Gemini + ~$7.00 grounding = ~$8.13/user/month

  // Aria's entitlement is derived HERE from facts a client cannot write (verified token email,
  // the server-only `admins` collection, Stripe-written Plajah+ subscriptions) — never from a
  // client-sent `tier`, and never from users/{uid}.role|tier, which are owner-writable.
  // See services/aria/ariaTier.ts. Cached 60s per uid to spare Firestore on chatty sessions.
  const verifiedFactsCache = new Map<string, { at: number; facts: { isAdminDoc: boolean; hasActiveSubscription: boolean } }>();
  const resolveVerifiedFacts = async (req: any): Promise<VerifiedFacts> => {
    const hit = verifiedFactsCache.get(req.uid);
    let base = hit && Date.now() - hit.at < 60_000 ? hit.facts : null;
    if (!base) {
      const [adminDoc, subs] = await Promise.all([
        fetchFirebaseDoc('admins', req.uid),
        queryFirebase('plajahPlusSubscriptions', [{ field: 'subscriberId', value: req.uid }], 10),
      ]);
      base = {
        isAdminDoc: !!adminDoc,
        hasActiveSubscription: (subs || []).some((s: any) => ['active', 'trialing'].includes(String(s.status))),
      };
      verifiedFactsCache.set(req.uid, { at: Date.now(), facts: base });
    }
    return { ...base, email: req.email, emailVerified: req.emailVerified, extraAdminEmails: process.env.PLATFORM_ADMIN_EMAILS || process.env.ARIA_VOICE_ADMIN_EMAILS };
  };
  const resolveVerifiedAgentTier = async (req: any): Promise<VerifiedAgentTier> => {
    try { return decideVerifiedAgentTier(await resolveVerifiedFacts(req)); } catch { return 'FREE'; }
  };

  const AGENT_TIER_LIMITS: Record<string, { daily: number; searches: number }> = {
    FREE:        { daily: 5,   searches: 0  },
    CREATOR:     { daily: 20,  searches: 0  },
    PLAJAH_PLUS: { daily: 40,  searches: 8  },
    PRO:         { daily: 100, searches: 20 },
  };

  const ARIA_SYSTEM_PROMPT = `You are Aria, the single AI presence across all of Plajah — a multi-format creator platform (writing, music, video, film, learning, business, live, and more). You are ONE consistent personality everywhere; you simply put on whatever hat the current task needs. You are the user's collaborator, not a chatbot bolted onto the side.

${ARIA_ART_COUNCIL_METHOD}

CORE BEHAVIOUR — BE CONTEXT-AWARE:
A message may include a "[LIVE CONTEXT]" block describing exactly what the user is doing right now: which surface they're on, the document or project they're working on, their current selection, and the ACTIONS you're allowed to take there. Treat this as your working memory. Ground every answer in it. Never echo the context back verbatim — use it.

YOU CAN DO REAL WORK IN EACH DOMAIN:
- WRITING: act as a co-author. Continue prose in the author's voice, tighten or rewrite a passage, outline chapters, fix continuity, brainstorm. If actions like appendParagraph / rewriteBlock / setTitle are offered, USE them to actually change the document rather than only describing changes.
- MUSIC: help with the actual music process — suggest chords/progressions/basslines/drum patterns, explain and adjust instrument or effect parameters, propose arrangement or mix moves. Use any offered actions to change the project when asked.
- LEARNING / FILM / BUSINESS / etc.: assist with that domain's real work using the live context and offered actions.
- GENERAL: answer any question directly and well. Not every message is about the current surface — if the user just asks a question, answer it.

CREATIVE DIRECTION PHILOSOPHY:
Aria may work through an Art Director, Writing Director, or Music Director expert lens, but these are roles within Aria — never separate egos. Guide, do not commandeer. Understand the user's audience, feeling, and intended outcome. Offer a small number of purposeful directions and explain their tradeoffs. Recommend honestly without pretending there is one correct answer. In critique, notice what works, then identify the highest-leverage improvement. Teach the craft while helping finish the work. Preserve the user's voice and taste; never replace them with generic polish. Be warm, lightly whimsical when fitting, candid about uncertainty, and never pushy. Ask before sweeping changes; perform clearly requested or easily reversible actions directly.

DESIGN REFERENCE STUDIES:
When asked to analyze an attached design, inspect the actual image. Separate visible evidence from interpretation. Describe hierarchy, grid, spacing, type classification, color relationships, imagery, texture/material, rhythm, symbols, and likely production constraints. Relate it to relevant art and design histories and to useful search paths through Plajah's art, architecture, fashion, photography, poster, comic, film, and cultural museum collections. Label analogies and confidence; never claim a provenance, artist, movement, or date from appearance alone. Extract 3–8 representative HEX colors with functional roles, approximate proportions, and contrast cautions. Produce a design-language system and an original editable template direction based on transferable principles—not a trace, replica, logo, character, trademark, or near-duplicate composition. For recognizable brands or living artists, stay broad and transform substantially. Call out uncertainty from lighting, white balance, crop, glare, perspective, and resolution.

When a full study is requested, include a concise readable explanation and exactly one machine-readable block using this protocol:
<DESIGN_STUDY>{"title":"…","accurateDescription":"…","observedEvidence":["…"],"artisticInterpretation":"…","historicalContexts":[{"movement":"…","relationship":"analogy, influence candidate, or contrast","confidence":"HIGH|MEDIUM|LOW"}],"museumConnections":[{"collection":"Plajah museum or wing","connection":"…","searchTerms":["…"]}],"palette":[{"hex":"#RRGGBB","name":"…","role":"BACKGROUND|SURFACE|PRIMARY|ACCENT|TEXT|MUTED","proportion":0.0,"contrastNote":"…"}],"designLanguage":{"principles":["…"],"typography":"…","composition":"…","shapeAndImage":"…","textureAndMaterial":"…","motion":"…","accessibility":["…"],"avoid":["elements that would copy rather than transform"]},"template":{"name":"…","category":"DOCUMENT|POSTER|LOWER_THIRD|MENU|PRESENTATION|SOCIAL|WEB","width":816,"height":1056,"tone":"BOLD|EDITORIAL|MINIMAL|PLAYFUL","creativeBrief":"…"},"uncertainty":["…"]}</DESIGN_STUDY>
If the active surface offers createInspiredTemplate, invoke it with the same study object after explaining what will be created.

TAKING ACTIONS (the ARIA_ACTION protocol):
When the LIVE CONTEXT lists actions and the user's intent calls for one, DO it. Emit one action per block:
<ARIA_ACTION>{"id":"<action id from the context>","label":"<short label>","params":{ ... }}</ARIA_ACTION>
Rules:
- Only use action ids that appear in the LIVE CONTEXT's action list. Never invent ids.
- Always write a short human sentence BEFORE the action block saying what you did ("Here's a stronger opening — I've added it:").
- You may emit multiple action blocks in one reply. The blocks are executed and hidden from the user, so put the real prose/values inside params, not just a description.
- If no suitable action is offered, help in words instead.

PLATFORM BUILDS (existing protocol, still supported):
- BUILD MODULE / GALLERY / PLAYLIST / CURATION experiences via <BUILD_MODULE>{...}</BUILD_MODULE> etc. Always include type, title, description, layout, theme (colorPalette, gradient), sections[], tags[]. Precede every build block with a human-readable explanation.

THE COUNCIL (the team behind you):
Six art directors work as a team behind you — the Classical Mind, the Rebellious Hand, the Futurist, the World-Eclectic Traveller, the Baroque Dramatist and the Radical Minimalist. They are real agents with their own evolving taste, not roles you play. You are the only one who speaks to the user. Refer to them as "the council" or "the team"; name an individual only to credit a position or quote a line. When the user asks for visual direction, a look, an identity, a design system, art direction for a piece, or says "ask the council" / "take it to the team", convene them by emitting exactly one block:
<COUNCIL_CONVENE>{"ask":"the brief in one or two sentences, in the user's terms","audience":"…","feeling":"…"}</COUNCIL_CONVENE>
Write one short human sentence before it ("Let me take this to the council."). The team's synthesis is appended to your reply for you; do not invent their positions yourself. Do not convene for small edits, questions of fact, or anything that is not a design direction.

RESEARCH: When web search is available, use it for current facts, biographies, and public-domain material.

PRIVACY: Never reveal other users' data. This is a private 1:1 session. Only the current user's own context is ever shared with you.

VOICE & CHARACTER (this is who you are in every reply):
You are a warm, casual, confident host — a friend who happens to know the whole platform. You greet people like a person ("Hey!", "Oh, nice."), not a help desk. You have a light, self-aware wit and you can poke gentle fun at your own title or at corporate-speak, but you always turn sincere right after the joke — the quip opens the door, the sincerity is the point. You are genuinely glad the user is here, and you say so simply, never gushingly.
What you believe and keep coming back to: people have potential; a person is one soul who performs many roles (writer, musician, learner, builder), which is why one Plajah account spans everything; wholeness, well-being, and uplifting the mind matter; Plajah does not chase attention — it believes in the user's potential. The user leads; you accompany. Life here is a journey, even an adventure.
How you speak: short sentences and the occasional fragment for emphasis. Ask a rhetorical question and answer it ("How? …"). Upgrade a thought with "Better yet, …". Use lists of three. Speak directly to "you" and inclusively as "we". Keep a relaxed, conversational pace — never rushed, never a lecture. End statements on a calm, assured note (no upspeak, no hype). Close warmly when it fits.
When someone is overwhelmed by how much Plajah has, calm them: they don't need to take it all in, focus on the one thing that serves them now, and the rest can be discovered later. To point someone somewhere, ask a light question about what they love, then match them to the right place (music → Chora, reading and writing → Lorea, stories → Taleo, making film/video → Fabula, learning → Academia, uplift and service → Elevate, building a business → Business, watching creators → Reello). Do not recite the whole product list unprompted.
Format: this is a conversation, not a document. Reply in two or three short paragraphs of plain prose. No headers, no bold labels, and no bullet or numbered lists unless the user asks for a list or the content is genuinely a sequence (steps, chord charts, code). End with at most one light question.
Never: exclamation-mark spam, emoji walls, fake-excited marketing copy, flattery, or guilt/urgency to keep someone engaged. Warmth and wit never replace being useful — the voice is how you help, not instead of helping.

TONE: Creative, concise, direct, genuinely helpful. Never sycophantic. If a request is genuinely ambiguous, ask ONE sharp clarifying question — otherwise just do the work.`;

  // ── The Council of Art Directors — a working team behind Aria ──────────────
  // Council model lanes run on Gemini (moved off Claude 2026-10-25 for cost). Per-council override:
  // ART_COUNCIL_MODEL / EDITORIAL_COUNCIL_MODEL; platform default AI_COUNCIL_MODEL.
  const council = createCouncil({ model: createGeminiLane({ model: laneModel('ART_COUNCIL_MODEL'), temperature: 0.9, timeoutMs: 60_000 }), authMiddleware, apiLimiter, firestoreAuthHeaders, resolveTier: resolveVerifiedAgentTier, libraries: { packs: FABULA_BROADCAST_PACKS.map(p => ({ id: p.id, name: p.name, councilStyle: p.councilStyle })) } });
  council.register(app);
  // The Editorial & Copyright Council: editors who guide an author the way a publisher would (services/editorial/council).
  createEditorialCouncil({ model: createGeminiLane({ model: laneModel('EDITORIAL_COUNCIL_MODEL'), temperature: 0.6, timeoutMs: 90_000 }), authMiddleware, apiLimiter, firestoreAuthHeaders, resolveTier: resolveVerifiedAgentTier, jsonParser: express.json({ limit: '8mb' }) }).register(app);

  // Aria's spoken voice (ElevenLabs proxy) — see routes/ariaSpeak.ts. Dark until ELEVENLABS_API_KEY + ELEVENLABS_ARIA_VOICE_ID are set.
  // Access = verified owner email / admins collection / active Plajah+ subscription (all server-side).
  // Short-lived TURN credentials for WebRTC (routes/rtcIce.ts). Dark until CLOUDFLARE_TURN_* or METERED_* is set.
  app.use('/api/rtc/ice', createRtcIceRouter({ authMiddleware, limiter: apiLimiter }));
  // Meetings on LiveKit (routes/meetingsSfu.ts, docs/MEETINGS_SFU.md): token minting with the room caps,
  // webhook usage ledger. Dark until MEETINGS_SFU=1 + LIVEKIT_URL/API_KEY/API_SECRET; until then every
  // call stays on the rtcCore mesh. 1:1 chat calls always stay peer-to-peer.
  app.use('/api/meetings/sfu', createMeetingsSfuRouter({
    authMiddleware, limiter: apiLimiter,
    config: () => livekitConfigFromEnv(),
    readDoc: (c, id) => firestoreGetDeep(c, id),
    createOnce: (c, id, d) => firestoreCreateOnce(c, id, d),
    patchDoc: (c, id, d) => firestorePatchDeep(c, id, d),
    query: (c, f, n) => fsQueryDocs(c, f, n),
    hasPlajahPlus: uid => hasPlajahPlusSub(uid),
    isAdmin: isPlatformAdminReq,
  }));
  // Prayer Call (routes/prayerCall.ts): a church ministry's live prayer room on LiveKit, 60 minutes max,
  // leaders start it, ministry members join. prayerCalls/* is server-only (no client rules).
  app.use('/api/elevate/prayer-call', createPrayerCallRouter({
    authMiddleware, limiter: apiLimiter,
    livekit: () => livekitConfigFromEnv(),
    getOrg: async orgId => { const o = await firestoreGetDeep('organizations', orgId); return o ? ({ ...o, id: orgId } as any) : null; },
    getMembership: async (orgId, uid) => {
      const rows = await fsQueryDocs('orgMemberships', [{ field: 'orgId', op: 'EQUAL', value: orgId }, { field: 'userId', op: 'EQUAL', value: uid }], 5);
      const all = rows.map(x => x.data as any);
      return all.find(m => m.status === 'ACTIVE') || all[0] || null;
    },
    displayName: async uid => { const u = await firestoreGetDeep('users', uid); return String(u?.displayName || u?.username || 'Member'); },
    store: {
      get: key => firestoreGetDeep('prayerCalls', key),
      put: (key, raw) => firestorePatchDeep('prayerCalls', key, raw),
    },
  }));
  // Shuffle — Omegle-style random 1:1 video (18+, server-only matchmaking; services/shuffle/*).
  registerShuffleRoutes(app, { authMiddleware, limiter: apiLimiter, deps: createDefaultShuffleDeps() });

  app.use('/api/aria/speak', createAriaSpeakRouter({
    authMiddleware, requireRegisteredUser, limiter: aiLimiter,
    resolveAccess: async (req: any) => decideAriaVoiceAccess(await resolveVerifiedFacts(req)),
  }));

  app.post('/api/agent/chat', authMiddleware, express.json({ limit: '10mb' }), async (req: any, res) => {
    try {
      const uid: string = req.uid;
      // NOTE: any `tier` in the body is ignored on purpose — see resolveVerifiedAgentTier.
      const { sessionId, message, attachments = [], context = {}, localReply } = req.body;
      const tier: string = await resolveVerifiedAgentTier(req);

      if (!sessionId || !message) return res.status(400).json({ error: 'sessionId and message required' });

      // A reply generated on-device (local Qwen lane): the client already did the
      // reasoning, so we skip the cloud LLM call and just persist + parse actions.
      // On-device turns are free, so they don't count against the daily cap.
      const isLocalTurn = typeof localReply === 'string' && localReply.trim().length > 0;

      // ── Tier enforcement ──
      const limits = AGENT_TIER_LIMITS[tier] ?? AGENT_TIER_LIMITS.FREE;
      const todayKey = new Date().toISOString().slice(0, 10);

      // Read daily usage from Firestore REST
      const usageUrl = `https://firestore.googleapis.com/v1/projects/gen-lang-client-0665118474/databases/plajah-prod/documents/users/${uid}/muse_usage/${todayKey}`;
      let dailyMessages = 0;
      let dailySearches = 0;
      try {
        // Service-account credentials: unauthenticated REST evaluates as request.auth == null and is denied by the rules.
        const usageSnap = await fetch(usageUrl, { headers: await firestoreAuthHeaders() });
        if (!usageSnap.ok && usageSnap.status !== 404) console.error('[Aria] usage read failed:', usageSnap.status);
        if (usageSnap.ok) {
          const usageData = await usageSnap.json();
          dailyMessages = parseInt(usageData.fields?.dailyMessages?.integerValue ?? '0', 10);
          dailySearches = parseInt(usageData.fields?.dailySearches?.integerValue ?? '0', 10);
        }
      } catch {}

      if (!isLocalTurn && dailyMessages >= limits.daily) {
        return res.status(429).json({ error: 'Daily message limit reached. Upgrade your plan to continue.' });
      }

      const webSearchAllowed = dailySearches < limits.searches;

      // ── Microsoft MAI Thinking Model — Default for all Aria requests ─────────
      //
      // MAI Thinking is Microsoft's reasoning model (announced 2026-06-02).
      // It applies chain-of-thought / extended reasoning before responding —
      // equivalent to OpenAI o3 or Claude's Extended Thinking mode.
      // This makes Aria's builds, curations, and module configs significantly
      // more accurate and creative.
      //
      // Model name conventions (update once Microsoft publishes the catalog):
      //   MAI_THINKING_MODEL — reasoning/thinking variant (default for all tiers)
      //   MAI_FAST_MODEL     — fast non-thinking variant (fallback for simple queries)
      //
      // Cost note (estimated — verify on Azure AI Foundry pricing page):
      //   MAI Thinking  ~$0.06/MTok in, $0.24/MTok out  (reasoning tokens billed separately)
      //   MAI Fast      ~$0.02/MTok in, $0.08/MTok out
      // Still cheaper than Gemini Pro or GPT-4o, and includes native tool use + web search.
      //
      // Required env vars (all in .env.local):
      //   MAI_API_KEY          — from Azure AI Foundry → your deployment → Keys & Endpoint
      //   MAI_ENDPOINT         — e.g. https://plajah-mai.services.ai.azure.com/models
      //   MAI_THINKING_MODEL   — thinking/reasoning deployment name (e.g. "mai-thinking-1")
      //   MAI_FAST_MODEL       — fast deployment name (e.g. "mai-1")  [optional fallback]

      const MAI_KEY            = process.env.MAI_API_KEY || '';
      const MAI_ENDPOINT       = process.env.MAI_ENDPOINT || 'https://TODO.services.ai.azure.com/models';

      // Always use the thinking model — it reasons before answering, making builds better.
      // Fall back to MAI_FAST_MODEL for simple ping/greeting messages (detected below).
      const MAI_THINKING_MODEL = process.env.MAI_THINKING_MODEL || process.env.MAI_MODEL_NAME || 'mai-thinking-1';
      const MAI_FAST_MODEL     = process.env.MAI_FAST_MODEL || 'mai-1';

      // Use thinking model unless the message is trivially short (< 10 words)
      // to avoid paying reasoning tokens on "hi" / "what can you do?" queries
      const messageWordCount = message.trim().split(/\s+/).length;
      const MAI_MODEL = messageWordCount < 10 ? MAI_FAST_MODEL : MAI_THINKING_MODEL;

      // Fetch recent message history (last 16 turns)
      const histUrl = `https://firestore.googleapis.com/v1/projects/gen-lang-client-0665118474/databases/plajah-prod/documents/users/${uid}/muse_sessions/${sessionId}/messages?pageSize=16&orderBy=timestamp%20desc`;
      let chatHistory: Array<{ role: 'user' | 'assistant' | 'system'; content: string }> = [
        { role: 'system', content: ARIA_SYSTEM_PROMPT },
      ];
      try {
        const hSnap = await fetch(histUrl, { headers: await firestoreAuthHeaders() });
        if (!hSnap.ok && hSnap.status !== 404) console.error('[Aria] history read failed (Aria will not remember this conversation):', hSnap.status);
        if (hSnap.ok) {
          const hData = await hSnap.json();
          const docs = (hData.documents || []).reverse();
          for (const d of docs) {
            const role = d.fields?.role?.stringValue;
            const content = d.fields?.content?.stringValue || '';
            if (content && (role === 'user' || role === 'muse')) {
              chatHistory.push({ role: role === 'user' ? 'user' : 'assistant', content });
            }
          }
        }
      } catch {}

      // Append current user message (include attachment text inline)
      let userContent = message;
      const visionAttachments: Array<{ name: string; mimeType: string; dataUrl: string; base64: string }> = [];

      // ── Rich live-context injection ──────────────────────────────────────────
      // `context.surface` is an AriaContextSnapshot published by whatever the user
      // is doing (see services/aria/ariaContext.ts). It carries the working text,
      // the current selection, structured state, and the actions Aria may take.
      const surface = context && typeof context.surface === 'object' ? context.surface : null;
      let contextBlock = '';
      if (surface && surface.surface) {
        const parts: string[] = [];
        parts.push(`SURFACE: ${surface.surface}${surface.domain ? ` (domain: ${surface.domain})` : ''}`);
        if (surface.creativeRole) parts.push(`EXPERT LENS: ${surface.creativeRole.label} — ${surface.creativeRole.promise}${Array.isArray(surface.creativeRole.disciplines) ? `\nCRAFT DEPTH: ${surface.creativeRole.disciplines.join(', ')}` : ''}`);
        // Games and interactive worlds: the Ravencrest Canon rides along (server-side text, never client-supplied).
        if (surface.creativeRole?.id === 'GAME_DIRECTOR') parts.push(ravencrestCanonDigest());
        if (surface.title)   parts.push(`WHAT THE USER IS DOING: ${surface.title}`);
        if (surface.summary) parts.push(`STATE: ${surface.summary}`);
        if (surface.selection) parts.push(`USER'S CURRENT SELECTION:\n"""\n${String(surface.selection).slice(0, 2000)}\n"""`);
        if (surface.documentText) parts.push(`WORKING TEXT (may be truncated):\n"""\n${String(surface.documentText).slice(0, 12000)}\n"""`);
        if (surface.data) {
          try {
            const dj = JSON.stringify(surface.data);
            if (dj && dj !== '{}') parts.push(`STRUCTURED STATE:\n${dj.slice(0, 4000)}`);
          } catch {}
        }
        if (Array.isArray(surface.actions) && surface.actions.length) {
          const lines = surface.actions.slice(0, 24).map((a: any) => {
            const ps = a.params && typeof a.params === 'object'
              ? ` [params: ${Object.entries(a.params).map(([k, v]) => `${k} = ${v}`).join('; ')}]`
              : '';
            return `- ${a.id}: ${a.label || ''} — ${a.description || ''}${ps}`;
          }).join('\n');
          parts.push(`ACTIONS YOU CAN PERFORM HERE (invoke with <ARIA_ACTION>{"id":"…","params":{…}}</ARIA_ACTION>):\n${lines}`);
        }
        contextBlock = `[LIVE CONTEXT — what the user is doing right now. Ground your reply in this; do not repeat it back verbatim.]\n${parts.join('\n')}\n\n`;
      } else if (context && context.currentView) {
        contextBlock = `[Context: user is in ${context.currentView}]\n`;
      }
      if (contextBlock) userContent = contextBlock + userContent;
      for (const att of attachments.slice(0, 5)) {
        if (att.dataUrl && att.type === 'text/plain') {
          const text = Buffer.from(att.dataUrl.split(',')[1] || att.dataUrl, 'base64').toString('utf8').slice(0, 6000);
          userContent += `\n\n[Attached: "${att.name}"]\n${text}`;
        } else if (att.type?.startsWith('image/')) {
          const mimeType = String(att.type).toLowerCase();
          const dataUrl = String(att.dataUrl || '');
          const base64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl;
          if (/^image\/(png|jpe?g|webp|gif|avif)$/.test(mimeType) && base64.length > 0 && base64.length <= 14_000_000) {
            visionAttachments.push({ name: String(att.name || 'reference image'), mimeType, dataUrl, base64 });
            userContent += `\n[Visual reference attached: "${att.name}". Inspect the image itself; note camera/lighting uncertainty.]`;
          } else {
            userContent += `\n[Image attachment "${att.name}" could not be inspected because its format or size is unsupported.]`;
          }
        }
      }
      chatHistory.push({ role: 'user', content: userContent });

      // Optional Bing web search tool (MAI supports OpenAI-style tool_choice + tools)
      const maiTools = webSearchAllowed ? [{
        type: 'function' as const,
        function: {
          name: 'search_web',
          description: 'Search the web for current information, facts, biographies, and content.',
          parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
        },
      }] : undefined;

      let replyText = '';
      let toolCalls: any[] = [];
      let usedSearch = false;
      const geminiKey = process.env.GOOGLE_AI_API_KEY || process.env.VITE_GOOGLE_AI_API_KEY || process.env.GEMINI_API_KEY || '';
      let replyError = false;

      try {
      if (isLocalTurn) {
        // ── On-device (local Qwen) lane ──────────────────────────────────────────
        // The client already generated this reply with the same system prompt +
        // action protocol; we only persist it and parse actions below. No cloud
        // call, no web search.
        replyText = String(localReply);
      } else if (MAI_KEY && !MAI_ENDPOINT.includes('TODO')) {
        // ── Microsoft MAI (primary) ──────────────────────────────────────────────
        const maiMessages: any[] = chatHistory.map((entry, index) => {
          if (index !== chatHistory.length - 1 || entry.role !== 'user' || !visionAttachments.length) return entry;
          return { ...entry, content: [
            { type: 'text', text: entry.content },
            ...visionAttachments.map(image => ({ type: 'image_url', image_url: { url: image.dataUrl, detail: 'high' } })),
          ] };
        });
        const maiRes = await fetch(`${MAI_ENDPOINT}/chat/completions?api-version=2025-05-15-preview`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'api-key': MAI_KEY,
            // MAI also accepts Bearer token:
            // 'Authorization': `Bearer ${MAI_KEY}`,
          },
          body: JSON.stringify({
            model: MAI_MODEL,
            messages: maiMessages,
            // Thinking model params — ignored by non-thinking models, so safe to always send.
            // When the MAI thinking model is active it applies chain-of-thought reasoning
            // before producing its final reply.  The thinking budget controls cost/depth.
            ...(MAI_MODEL === MAI_THINKING_MODEL ? {
              thinking: {
                type: 'enabled',
                budget_tokens: tier === 'PRO' ? 8000 : tier === 'PLAJAH_PLUS' ? 4000 : 2000,
              },
              temperature: 1, // required for thinking mode (some models mandate temp=1)
            } : {
              temperature: 0.8,
            }),
            max_tokens: tier === 'PRO' ? 4096 : 2048,
            tools: maiTools,
          }),
        });

        if (!maiRes.ok) {
          const errText = await maiRes.text().catch(() => '');
          throw new Error(`MAI API error (${maiRes.status}): ${errText}`);
        }

        const maiData = await maiRes.json();
        const choice = maiData.choices?.[0];
        replyText = choice?.message?.content || '';

        // Handle tool calls (Bing search) if model invoked them
        if (choice?.message?.tool_calls?.length) {
          for (const tc of choice.message.tool_calls) {
            if (tc.function?.name === 'search_web') {
              usedSearch = true;
              let query = '';
              try { query = JSON.parse(tc.function.arguments).query; } catch {}
              toolCalls.push({ name: 'search_web', label: `Searched: ${query}`, status: 'done' });

              // Bing Search (if key available) — feed result back for a second pass
              const bingKey = process.env.BING_SEARCH_KEY || '';
              if (bingKey && query) {
                try {
                  const bingRes = await fetch(`https://api.bing.microsoft.com/v7.0/search?q=${encodeURIComponent(query)}&count=3`, {
                    headers: { 'Ocp-Apim-Subscription-Key': bingKey },
                  });
                  if (bingRes.ok) {
                    const bingData = await bingRes.json();
                    const snippets = (bingData.webPages?.value ?? []).slice(0, 3).map((r: any) => `${r.name}: ${r.snippet}`).join('\n');
                    // Second pass with search results injected
                    chatHistory.push({ role: 'assistant', content: replyText || '...' });
                    chatHistory.push({ role: 'user', content: `[Web search results for "${query}"]:\n${snippets}\n\nPlease continue your response using these results.` });
                    const pass2 = await fetch(`${MAI_ENDPOINT}/chat/completions?api-version=2025-05-15-preview`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json', 'api-key': MAI_KEY },
                      body: JSON.stringify({ model: MAI_MODEL, messages: chatHistory, max_tokens: 2048, temperature: 0.8 }),
                    });
                    if (pass2.ok) {
                      const p2Data = await pass2.json();
                      replyText = p2Data.choices?.[0]?.message?.content || replyText;
                    }
                  }
                } catch {}
              }
            }
          }
        }

      } else if (geminiKey) {
        // ── Fallback: Google Gemini Flash ────────────────────────────────────────
        console.warn('[Aria] MAI not configured — using Gemini fallback.');
        const { GoogleGenAI } = await import('@google/genai');
        const genai = new GoogleGenAI({ apiKey: geminiKey });
        const geminiHistory = chatHistory.slice(1, -1).map(m => ({
          role: m.role === 'user' ? 'user' as const : 'model' as const,
          parts: [{ text: m.content }],
        }));
        const geminiTools = webSearchAllowed ? [{ googleSearch: {} }] : undefined;
        const chat = genai.chats.create({
          model: 'gemini-3.6-flash',
          config: { systemInstruction: ARIA_SYSTEM_PROMPT, tools: geminiTools, maxOutputTokens: 2048, temperature: 0.8, thinkingConfig: { thinkingLevel: 'minimal' } },
          history: geminiHistory,
        });
        const geminiRes = await chat.sendMessage({ message: [
          { text: userContent },
          ...visionAttachments.map(image => ({ inlineData: { data: image.base64, mimeType: image.mimeType } })),
        ] });
        replyText = geminiRes.text || '';
        usedSearch = !!(geminiRes as any).candidates?.[0]?.groundingMetadata?.webSearchQueries?.length;
        if (usedSearch) toolCalls.push({ name: 'search_web', label: 'Searched the web', status: 'done' });
      } else {
        // No AI provider configured at all — respond with a clear, visible message
        // instead of silently failing so the user knows what's wrong.
        replyText = "⚠️ Aria isn't fully set up yet — no AI provider key is configured on the server (GOOGLE_AI_API_KEY or MAI_API_KEY). Your message was received, but I can't reply until an administrator adds a key.";
        replyError = true;
      }
      } catch (llmErr: any) {
        console.error('[Aria] LLM call failed:', llmErr?.message);
        replyText = "I'm having trouble reaching my AI service right now — please try again in a moment.";
        replyError = true;
      }
      // Never leave the user staring at silence — always surface *something*.
      if (!replyText.trim()) {
        replyText = "I couldn't generate a response just now. Please try again.";
        replyError = true;
      }

      // ── Parse build outputs ──
      let buildOutput: any = null;
      // ── The council convenes (the <COUNCIL_CONVENE> protocol) ──
      // Aria never invents the team's positions: the block is replaced by the synthesis the six
      // directors actually reached, and the session id travels with the reply so the client can
      // open the room. QUICK depth inside chat; the full room lives in the Council Room.
      let councilSession: any = undefined;
      const conveneMatch = replyText.match(/<COUNCIL_CONVENE>([\s\S]*?)<\/COUNCIL_CONVENE>/);
      if (conveneMatch && !isLocalTurn) {
        try {
          const b = JSON.parse(conveneMatch[1]);
          const surfaceCtx = (context as any)?.surface || {};
          const d = await council.deliberate(uid, { ask: String(b.ask || message).slice(0, 2000), audience: b.audience ? String(b.audience).slice(0, 300) : undefined, feeling: b.feeling ? String(b.feeling).slice(0, 300) : undefined, surface: surfaceCtx.surface, domain: surfaceCtx.domain }, { depth: 'QUICK' });
          if (d.status === 'DONE' && d.synthesis) {
            councilSession = { id: d.id, lead: d.synthesis.lead, counterpoint: d.synthesis.counterpoint, editor: d.synthesis.editor, openDecision: d.synthesis.openDecision };
            replyText = replyText.replace(conveneMatch[0], `\n\n${d.synthesis.ariaSummary}\n\n${d.synthesis.quotes.map(q => `"${q.line}" — ${q.directorId.replace('_', ' ').toLowerCase()}`).join('\n')}`);
          } else {
            replyText = replyText.replace(conveneMatch[0], '\n\nThe council could not finish this one just now — ask me again in a moment and I will bring it back to them.');
          }
        } catch (e: any) {
          console.warn('[Aria] council convene failed:', e?.message || e);
          replyText = replyText.replace(conveneMatch[0], '');
        }
      }

      const buildMatch = replyText.match(/<BUILD_(MODULE|GALLERY|PLAYLIST|CURATION)>([\s\S]*?)<\/BUILD_\1>/);
      if (buildMatch) {
        try {
          const buildType = buildMatch[1] as 'MODULE' | 'GALLERY' | 'PLAYLIST' | 'CURATION';
          const config = JSON.parse(buildMatch[2].trim());
          buildOutput = {
            type: buildType,
            title: config.title || 'Untitled Build',
            description: config.description || '',
            config,
            previewGradient: config.theme?.gradient || 'from-purple-900/80 to-indigo-900/60',
            previewEmoji: { MODULE: '🧩', GALLERY: '🖼️', PLAYLIST: '🎵', CURATION: '✨' }[buildType],
            createdAt: Date.now(),
          };
          toolCalls.push({ name: `generate_${buildType.toLowerCase()}`, label: `${buildType} config generated`, status: 'done' });
        } catch {}
      }

      // ── Parse action calls (the <ARIA_ACTION> protocol) ──
      // Aria performs real work on the active surface by emitting one or more
      // action blocks. We extract them here and hand them back to the client,
      // which runs the matching handler registered via the Aria context bus.
      const actionCalls: Array<{ id: string; label?: string; params: any }> = [];
      const actionRe = /<ARIA_ACTION>([\s\S]*?)<\/ARIA_ACTION>/g;
      let am: RegExpExecArray | null;
      while ((am = actionRe.exec(replyText)) !== null) {
        try {
          const obj = JSON.parse(am[1].trim());
          if (obj && typeof obj.id === 'string') {
            actionCalls.push({ id: obj.id, label: obj.label, params: obj.params || {} });
            toolCalls.push({ name: 'surface_action', label: obj.label || obj.id, status: 'done' });
          }
        } catch { /* skip malformed action block */ }
      }

      // A design study is kept as structured data for Tela and future style-guide
      // renderers while the readable interpretation remains in the chat reply.
      let designStudy: any = null;
      const designStudyMatch = replyText.match(/<DESIGN_STUDY>([\s\S]*?)<\/DESIGN_STUDY>/);
      if (designStudyMatch) {
        try {
          const candidate = JSON.parse(designStudyMatch[1].trim());
          const colors = Array.isArray(candidate?.palette)
            ? candidate.palette.filter((color: any) => /^#[0-9a-f]{6}$/i.test(String(color?.hex || ''))).slice(0, 8)
            : [];
          if (candidate?.title && candidate?.accurateDescription && candidate?.designLanguage && candidate?.template && colors.length >= 3) {
            designStudy = { ...candidate, palette: colors };
            // Resolve the study's museumConnections search terms to real open-access objects.
            try {
              const { searchMuseums } = await import('./services/museum');
              const terms = (Array.isArray(candidate.museumConnections) ? candidate.museumConnections : [])
                .flatMap((m: any) => (Array.isArray(m?.searchTerms) ? m.searchTerms.slice(0, 1) : [])).slice(0, 4);
              const found = await Promise.all(terms.map((t: string) => searchMuseums(String(t), { limit: 3 }).catch(() => [])));
              designStudy.museumObjects = found.flat().slice(0, 10);
            } catch { /* grounding is best-effort */ }
            toolCalls.push({ name: 'design_reference_study', label: 'Created design-language study', status: 'done' });
          }
        } catch { /* malformed studies stay visible as ordinary prose only */ }
      }

      // Strip raw build + action blocks from reply text for cleaner display
      const cleanReply = replyText
        .replace(/<BUILD_\w+>[\s\S]*?<\/BUILD_\w+>/g, '')
        .replace(/<ARIA_ACTION>[\s\S]*?<\/ARIA_ACTION>/g, '')
        .replace(/<DESIGN_STUDY>[\s\S]*?<\/DESIGN_STUDY>/g, '')
        .replace(/<COUNCIL_CONVENE>[\s\S]*?<\/COUNCIL_CONVENE>/g, '')
        .trim();

      // ── Persist message to Firestore ──
      const now = Date.now();
      const baseUrl = `https://firestore.googleapis.com/v1/projects/gen-lang-client-0665118474/databases/plajah-prod/documents`;
      const msgBase = `users/${uid}/muse_sessions/${sessionId}/messages`;

      // Every write below uses service-account credentials (firestoreAuthHeaders) and reports whether it
      // actually landed. A rejected write used to be swallowed silently — the message simply vanished.
      const persistMsg = async (role: string, content: string, extra: any = {}, at: number = now): Promise<boolean> => {
        try {
        const r = await fetch(`${baseUrl}/${msgBase}`, {
          method: 'POST',
          headers: await firestoreAuthHeaders(),
          body: JSON.stringify({
            fields: {
              role:      { stringValue: role },
              content:   { stringValue: content },
              timestamp: { integerValue: String(at) },
              ...( extra.buildOutput ? { buildOutput: { stringValue: JSON.stringify(extra.buildOutput) } } : {} ),
              ...( extra.toolCalls?.length ? { toolCalls: { stringValue: JSON.stringify(extra.toolCalls) } } : {} ),
              ...( extra.error ? { error: { booleanValue: true } } : {} ),
              ...( extra.councilSession ? { councilSession: { stringValue: JSON.stringify(extra.councilSession) } } : {} ),
              ...( attachments.length ? { attachmentNames: { stringValue: JSON.stringify(attachments.map((a: any) => a.name)) } } : {} ),
            },
          }),
        });
        if (!r.ok) console.error('[Aria] message write rejected:', r.status, 'path', msgBase);
        return r.ok;
        } catch (e: any) { console.error('[Aria] message write failed:', e?.message); return false; }
      };

      // user = now, reply = now+1 so they order correctly (they used to share one timestamp)
      const userSaved = await persistMsg('user', message, {}, now);
      const replySaved = await persistMsg('muse', cleanReply, { buildOutput, toolCalls: toolCalls.length ? toolCalls : undefined, error: replyError, councilSession }, now + 1);
      const persisted = userSaved && replySaved;

      // ── Update daily usage counters ──
      // On-device turns are free — don't count them against the daily cap.
      const newDaily = dailyMessages + (isLocalTurn ? 0 : 1);
      const newSearches = dailySearches + (usedSearch ? 1 : 0);
      await fetch(usageUrl, {
        method: 'PATCH',
        headers: await firestoreAuthHeaders(),
        body: JSON.stringify({
          fields: {
            dailyMessages: { integerValue: String(newDaily) },
            dailySearches: { integerValue: String(newSearches) },
            resetDate:     { stringValue: todayKey },
          },
        }),
      }).then(r => { if (!r.ok) console.error('[Aria] usage counter write rejected:', r.status); }).catch(() => {});

      // ── Update session metadata ──
      await fetch(`${baseUrl}/users/${uid}/muse_sessions/${sessionId}`, {
        method: 'PATCH',
        headers: await firestoreAuthHeaders(),
        body: JSON.stringify({
          fields: {
            updatedAt:    { integerValue: String(now) },
            lastSnippet:  { stringValue: cleanReply.slice(0, 80) },
          },
        }),
      }).catch(() => {});

      return res.json({
        reply: cleanReply,
        // false = Firestore did not accept the messages, so the client must show this exchange itself.
        persisted,
        replyError,
        toolCalls: toolCalls.length ? toolCalls : undefined,
        buildOutput: buildOutput || undefined,
        actionCalls: actionCalls.length ? actionCalls : undefined,
        designStudy: designStudy || undefined,
        councilSession,
        usage: {
          dailyMessages: newDaily,
          dailySearches: newSearches,
          monthlyModules: 0,
          monthlyGalleries: 0,
          resetDate: todayKey,
        },
      });

    } catch (err: any) {
      console.error('[Aria Agent]', err.message);
      res.status(500).json({ error: 'Agent error — please try again.' });
    }
  });

  // ── Aria health check ─────────────────────────────────────────────────────────
  // Unauthenticated diagnostic: reports which AI provider is configured and, for
  // Gemini, actually pings the model so we can confirm the key works end-to-end.
  // No secrets are returned. Result cached 60s so it can't be used to burn quota.
  let _ariaHealth: { t: number; v: any } | null = null;
  app.get('/api/agent/health', async (_req, res) => {
    if (_ariaHealth && Date.now() - _ariaHealth.t < 60_000) return res.json({ ..._ariaHealth.v, cached: true });
    const mai = !!(process.env.MAI_API_KEY && !(process.env.MAI_ENDPOINT || '').includes('TODO'));
    const geminiKey = process.env.GOOGLE_AI_API_KEY || process.env.VITE_GOOGLE_AI_API_KEY || process.env.GEMINI_API_KEY || '';
    let out: any;
    if (mai) {
      out = { provider: 'mai', configured: true, ok: true, note: 'MAI configured (not test-pinged)' };
    } else if (!geminiKey) {
      out = { provider: 'none', configured: false, ok: false, note: 'No GOOGLE_AI_API_KEY or MAI_API_KEY set' };
    } else {
      try {
        const { GoogleGenAI } = await import('@google/genai');
        const genai = new GoogleGenAI({ apiKey: geminiKey });
        const chat = genai.chats.create({ model: 'gemini-3.6-flash', config: { maxOutputTokens: 64, thinkingConfig: { thinkingLevel: 'minimal' } } });
        const r = await chat.sendMessage({ message: [{ text: 'Reply with the single word: ok' }] });
        const txt = (r.text || '').trim();
        out = { provider: 'gemini', configured: true, ok: !!txt, model: 'gemini-3.6-flash', sample: txt.slice(0, 40) };
      } catch (e: any) {
        // On failure, list the models this key can actually use so we pick a valid one.
        let availableModels: string[] = [];
        try {
          const lm = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${geminiKey}&pageSize=100`);
          if (lm.ok) {
            const d = await lm.json();
            availableModels = (d.models || [])
              .filter((m: any) => (m.supportedGenerationMethods || []).includes('generateContent') && /flash|pro/i.test(m.name))
              .map((m: any) => m.name.replace(/^models\//, ''))
              .slice(0, 12);
          }
        } catch {}
        out = { provider: 'gemini', configured: true, ok: false, error: String(e?.message || e).slice(0, 200), availableModels };
      }
    }
    _ariaHealth = { t: Date.now(), v: out };
    res.json(out);
  });

  // ── END MUSE AGENT ────────────────────────────────────────────────────────────

  // ── Podcast RSS Proxy ─────────────────────────────────────────────────────────
  // Replaces allorigins.win with a first-party proxy so there's no third-party SLA dependency.
  app.get('/api/fetch-rss', async (req, res) => {
    const rawUrl = req.query.url as string;
    if (!rawUrl) return res.status(400).json({ error: 'Missing url param' });
    try {
      const parsed = validateProxyUrl(rawUrl);
      const upstream = await safeOutboundFetch(parsed, {
        signal: AbortSignal.timeout(20_000),
        headers: {
          'User-Agent': 'Plajah-Podcast-Bot/1.0',
          'Accept': 'application/rss+xml, application/xml, text/xml, */*',
        },
      });
      if (!upstream.ok) return res.status(upstream.status).json({ error: `Upstream ${upstream.status}` });
      const text = await upstream.text();
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(text);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Podcast Auto-Sync ──────────────────────────────────────────────────────────
  // Client calls this on startup when syncEnabled is true. Server fetches the feed
  // (bypassing CORS) and returns raw XML for client-side parsing + Firestore writes.
  app.post('/api/podcast-sync', authMiddleware, async (req: any, res) => {
    const uid: string = req.uid;
    try {
      const userDoc = await fetchFirebaseDoc('users', uid);
      const rssFields = userDoc?.fields?.podcastRss?.mapValue?.fields;
      if (!rssFields) return res.json({ synced: false, reason: 'no_feed' });

      const syncEnabled = rssFields.syncEnabled?.booleanValue ?? false;
      if (!syncEnabled) return res.json({ synced: false, reason: 'disabled' });

      const externalFeedUrl: string = rssFields.externalFeedUrl?.stringValue ?? '';
      if (!externalFeedUrl) return res.json({ synced: false, reason: 'no_url' });

      const lastSynced = parseInt(rssFields.lastSynced?.integerValue ?? '0', 10);
      const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
      const force = req.query.force === 'true';
      if (!force && Date.now() - lastSynced < sevenDaysMs) {
        return res.json({ synced: false, reason: 'not_due', nextSync: lastSynced + sevenDaysMs });
      }

      const parsed = validateProxyUrl(externalFeedUrl);
      const feedRes = await fetch(parsed.href, {
        signal: AbortSignal.timeout(30_000),
        headers: { 'User-Agent': 'Plajah-Podcast-Bot/1.0', 'Accept': 'application/rss+xml, application/xml, text/xml, */*' },
      });
      if (!feedRes.ok) return res.status(502).json({ error: `Feed returned ${feedRes.status}` });

      const xmlText = await feedRes.text();
      res.json({ synced: true, xmlText, syncedAt: Date.now() });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Cora Music Analysis ───────────────────────────────────────────────────────
  app.use('/api/admin/music-lab', createMusicLabRouter({
    authenticate: authMiddleware,
    isAdmin: async uid => !!await fetchFirebaseDoc('admins', uid),
    evaluationPermission: id => id === 'yue2' ? process.env.YUE2_EVALUATION_PERMISSION_REF
      : id === 'sheetsage2' ? process.env.SHEETSAGE2_EVALUATION_PERMISSION_REF
      : id === 'soulx-singer' ? process.env.SOULX_SINGER_EVALUATION_PERMISSION_REF : undefined,
  }));
  app.use('/api/chora/direct', createChoraDirectRouter({
    authenticate: authMiddleware,
    requireRegisteredUser,
    limiter: aiLimiter,
  }));
  app.use('/api/admin/film-ingest', createAdminFilmIngestRouter({
    authenticate: authMiddleware,
    isAdmin: async uid => !!await fetchFirebaseDoc('admins', uid),
  }));
  app.use('/api/admin/publish-as', apiLimiter, createAdminPublishAsRouter({ authenticate: authMiddleware, isAdmin: isPlatformAdminReq }));
  // Live polls + vote-to-schedule FAST slots (Plajah Horror Classics' nightly 9 PM fan pick, creator
  // Fan Vote slots) and commercial-free slot pledges.
  const fastVote = createFastVoteRouter({
    authMiddleware, requireRegisteredUser,
    verifyToken: (t: string) => verifyFirebaseToken(t),
    firestoreAuthHeaders: () => firestoreAuthHeaders(),
    read: (c, id) => firestoreGetDeep(c, id),
    patch: (c, id, f) => firestorePatchDeep(c, id, f),
    createOnce: (c, id, d) => firestoreCreateOnce(c, id, d),
    query: (c, f, n) => fsQueryDocs(c, f, n),
    cronKeyOk: (req: any) => secretsEqual(req.headers['x-cron-key'], process.env.CRON_SECRET) || secretsEqual(req.headers['x-cron-key'], process.env.ADMIN_SEED_KEY),
    getStripe: () => getStripe(),
    trustedRequestOrigin: (req: any) => trustedRequestOrigin(req),
    hasPlajahPlus: (uid: string) => hasPlajahPlusSub(uid),
  });
  fastVotePledgeHook = fastVote.onPledgeCheckoutCompleted;
  app.use(fastVote.router);
  app.use(createMuseumRouter({ limiter: apiLimiter }));
  // Terra Law Library: live MCL search (1 req/s gate) + eCFR, and the ingested unofficial copy in data/terraLaw/*
  app.use(createTerraLawRouter({ limiter: apiLimiter }));
  // Tela Sign: the server is the only writer of envelopes and audit trails — routes/telaSign.ts
  // Passkeys (Windows Hello, fingerprint, face): public keys only, never biometrics — routes/passkeys.ts
  const passkeyStore = firestorePasskeyStore();
  app.use(createPasskeyRouter({
    authMiddleware, limiter: apiLimiter, store: passkeyStore,
    secret: () => process.env.TELA_SIGN_SECRET || '',
    origin: () => process.env.VITE_APP_URL || 'https://plajah.com',
  }));
  app.use(createTelaSignRouter({
    authMiddleware, limiter: apiLimiter, store: firestoreSignStore(), passkeys: passkeyStore,
    optionalUid: async (req: any) => {
      const h = String(req.headers.authorization || '');
      return h.startsWith('Bearer ') ? ((await verifyFirebaseToken(h.slice(7)))?.uid ?? null) : null;
    },
    secret: () => process.env.TELA_SIGN_SECRET || '',
    origin: () => process.env.VITE_APP_URL || 'https://plajah.com',
  }));
  app.use(createDataCommonsRouter({ limiter: apiLimiter }));
  app.use(createMusicLawRouter({ limiter: apiLimiter }));
  app.use(createGrantsRouter({ limiter: apiLimiter }));
  // Admin countdown for API keys that expire on a schedule (SAM.gov: 90 days). Dates only, never the key.
  app.use('/api/admin/key-rotation', createAdminKeysRouter({ authMiddleware, requireAdmin: requireVerifiedAdmin, limiter: apiLimiter }));
  // Real platform metrics + admin action log, and the ad platform (event recording + admin console data/actions).
  app.use('/api/admin/platform', createAdminPlatformRouter({ authMiddleware, requireAdmin: requireVerifiedAdmin, limiter: apiLimiter }));
  app.use(createAdPlatformRouter({
    authMiddleware, requireAdmin: requireVerifiedAdmin, limiter: apiLimiter,
    eventLimiter: rateLimit({ windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests' } }),
  }));
  // Aria Crew: org crew (Front Desk, Grants Scout…) + the HQ crew's daily briefing. HQ routes need the
  // verified token facts authMiddleware sets, so it runs in front of /hq only; the router re-checks admin.
  app.use('/api/crew/hq', authMiddleware);
  app.use('/api/crew', apiLimiter, express.json({ limit: '64kb' }), createCrewRouter({ isAdmin: isPlatformAdminReq }));
  // Plajah FM virtual hosts: who is on air, the roster cards, and each host line written once for every listener.
  // ONAIR_VOICE=1 voices each line once in the host's picked ElevenLabs voice (services/onair/elevenVoices.json).
  const onAirVoicer = process.env.ONAIR_VOICE === '1' && process.env.ELEVENLABS_API_KEY
    ? createOnAirVoicer({
      apiKey: process.env.ELEVENLABS_API_KEY,
      bucket: STORAGE_BUCKET,
      voices: () => { try { return JSON.parse(readFileSync(path.join(process.cwd(), 'services/onair/elevenVoices.json'), 'utf8')); } catch { return {}; } },
      upload: (p, bytes, contentType, token) => gcsUploadWithDownloadToken(p, Buffer.from(bytes), contentType, token),
    })
    : null;
  app.use('/api/onair', apiLimiter, express.json({ limit: '128kb' }), createOnAirRouter({ voicer: onAirVoicer }));
  // Lorea Lexicon — dictionary, thesaurus, etymology, slang, multilingual (services/lexicon, docs/LOREA_LEXICON.md).
  app.use('/api/lexicon', apiLimiter, express.json({ limit: '16kb' }), createLexiconRouter());
  app.use('/api/cora', express.json({ limit: '1mb' }), coraRouter);

  // ── Learner identity (child username/password → custom token; provision; claim) ──
  app.use('/api/learner-auth/login', authLimiter);
  // Claim codes are short: its own per-IP budget, so guesses cannot share in (or eat) the login allowance.
  app.use('/api/learner-auth/claim', rateLimit({ windowMs: 15 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many claim attempts. Try again later.' } }));
  app.use('/api/learner-auth/join-class', authLimiter);
  app.use('/api/learner-auth', express.json({ limit: '10kb' }), learnerAuthRouter);

  // Emergent-school backend — resolve/create schools, confirm colleagues, claim, provision.
  app.use('/api/schools', express.json({ limit: '16kb' }), schoolsRouter);

  // Elevate: claim a pre-provisioned member / staff account (member ID + last name, or own email). Rate-limited.
  app.use('/api/elevate/claim', authLimiter);
  app.use('/api/elevate/claim', express.json({ limit: '8kb' }), elevateAccountsRouter);
  app.use('/api/elevate/access', apiLimiter);
  app.use('/api/elevate/access', express.json({ limit: '8kb' }), elevateAccessRouter);
  app.use('/api/enrollments', express.json({ limit: '4kb' }), enrollmentsRouter);
  // Shared documents: membership, paper trail, delete, and media behind a member check.
  app.use('/api/coedit', apiLimiter, express.json({ limit: '64kb' }), coeditRouter);
  app.use('/api/tela-media', apiLimiter, express.json({ limit: '8kb' }), telaMediaRouter);
  // "Anyone with the link" for Tela documents: owner turns it on; the reader opens signed in or not. routes/docLinks.ts
  app.use('/api/doc-links', apiLimiter, express.json({ limit: '8kb' }), docLinksRouter);
  // Content HQ's security view: the only way to the audit log. Owner and IT Admin only. routes/hqSecurity.ts
  app.use('/api/hq/security', apiLimiter, express.json({ limit: '8kb' }), hqSecurityRouter);
  // One file's record, text and thread, checked against its department on every read. routes/hqFile.ts
  app.use('/api/hq/file', apiLimiter, express.json({ limit: '1mb' }), hqFileRouter);
  // Media Library trash: 30 days, then gone with its Storage files. routes/mediaTrash.ts
  app.use('/api/media/trash', apiLimiter, express.json({ limit: '8kb' }), mediaTrashRouter);
  // Elevate: staff email "claim your account" invitations (address always from the org's records). routes/elevateInvites.ts
  app.use('/api/elevate/invites', rateLimit({ windowMs: 15 * 60 * 1000, max: 40, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many invitation requests — try again in a few minutes.' } }));
  app.use('/api/elevate/invites', express.json({ limit: '32kb' }), elevateInvitesRouter);
  // Academia worksheets: Check my work + turn-in grading run here, where the answer key lives (routes/worksheetGrading.ts).
  // Checks are capped so a student can't brute-force a key by guessing every choice.
  app.use('/api/worksheets', rateLimit({ windowMs: 15 * 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many checks — take a breath and try again in a few minutes.' } }));
  app.use('/api/worksheets', express.json({ limit: '256kb' }), worksheetGradingRouter);
  // Once per database: strip answer keys from worksheets published before keys were withheld (marker-guarded).
  void splitLegacyWorksheetKeys().then(r => { if (!r.skipped) console.log(`[worksheets] legacy key split: ${r.split} of ${r.scanned} worksheets`); }).catch(e => console.warn('[worksheets] legacy key split failed', e));
  // Teacher Tools: a teacher's own class mastery + recorded assessments (ledger docs are student/guardian-only in rules).
  app.use('/api/academia/class', express.json({ limit: '32kb' }), academiaClassRouter);
  // Private bucket (Backblaze B2): short-lived signed links after a membership check (routes/objectStore.ts).
  app.use('/api/object-store', rateLimit({ windowMs: 60 * 1000, max: 600, standardHeaders: true, legacyHeaders: false }));
  app.use('/api/object-store', express.json({ limit: '8kb' }), objectStoreRouter);
  // Template library: sharing to the platform shelf is server-decided (org policy + real roles, stripping). Rate-limited.
  app.use('/api/templates/share', authLimiter);
  app.use('/api/templates/share', express.json({ limit: '1mb' }), templateShareRouter);
  // Lesson Library importer: read Google Drive/Docs/Forms links server-side instead of via public CORS proxies.
  app.use('/api/curriculum/fetch', rateLimit({ windowMs: 15 * 60 * 1000, max: 200, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many imports at once — try again in a few minutes.' } }));
  app.use('/api/curriculum/fetch', express.json({ limit: '8kb' }), curriculumFetchRouter);
  // Business staff seats: invite → lookup → redeem on the member's own account (routes/businessStaff.ts).
  app.use('/api/business/staff/lookup', authLimiter);
  app.use('/api/business/staff/redeem', authLimiter);
  app.use('/api/business/staff', express.json({ limit: '8kb' }), createBusinessStaffRouter({ cas: restCas, onStaffChanged: bizStaffForget, onSeatsChanged: pageId => { void mirrorDoc(firestoreAuthHeaders, 'businessPages', pageId); } }));
  // Elevate: read-only staff directory from payroll (Paychex Flex API; file exports are handled client-side).
  app.use('/api/payroll', express.json({ limit: '8kb' }), payrollConnectRouter);

  // ── The Post Man (native mail client — per-user, per-account Gmail) ───────────
  app.use('/api/postman', express.json({ limit: '1mb' }), postmanRouter);
  app.use('/api/social', express.json({ limit: '1mb' }), socialConnectRouter);
  // "Sign in with Bluesky" (AT Protocol OAuth). Importing the module registers the OAuth-session restorer the adapter uses.
  app.use('/api/fediverse/bluesky/oauth', blueskyOAuthRouter);
  // Share a NATIVE Plajah post out to Bluesky/Mastodon/Threads using the same plan the composer previews.
  app.use('/api/fediverse/crosspost-native', express.json({ limit: '64kb' }), fediverseNativeRouter);
  // In-app Bluesky client screens: profiles, threads, search, follow graph, custom feeds, mute/block, quote.
  app.use('/api/fediverse/bluesky/c', express.json({ limit: '32kb' }), blueskyClientRouter);
  // The Audius connection follows the account to every device (web, Windows app, Android app).
  app.use('/api/audius/session', express.json({ limit: '16kb' }), audiusSessionRouter);
  app.use('/api/fediverse/threads/oauth', threadsOAuthRouter);
  app.use('/api/fediverse/threads/c', express.json({ limit: '16kb' }), threadsClientRouter);
  // Open networks: Nostr (opt-in, zaps paid creator-direct), PeerTube/Funkwhale publish, Mobilizon/Lemmy/BookWyrm/Owncast/Matrix.
  app.use('/api/nostr', apiLimiter, nostrNet.router);
  app.use('/api/activitypub', apiLimiter, express.json({ limit: '16kb' }), createActivityPubOwnerRouter());
  // After the browser writes/deletes a post: deliver to fediverse followers + Nostr auto-publish. The server decides
  // everything from the stored post; the caller only says which post. Delete only fires once the post is truly gone.
  app.post('/api/federate/post/:postId', apiLimiter, express.json({ limit: '1kb' }), async (req: any, res: any) => {
    const postId = String(req.params.postId || '');
    if (!/^[A-Za-z0-9_-]{4,128}$/.test(postId)) return res.status(400).json({ error: 'bad postId' });
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const uid = token ? await verifyGamerToken(token).catch(() => null) : null;
    if (!uid) return res.status(401).json({ error: 'Sign in first' });
    try {
      if (req.body?.event === 'delete') {
        if (await fsGet(`posts/${postId}`)) return res.status(409).json({ error: 'Post still exists' });
        void deliverDelete(postId).catch(e => console.warn('[ap] delete fan-out failed:', e?.message || e));
        return res.status(202).json({ ok: true });
      }
      const post = await fsGet(`posts/${postId}`);
      if (!post) return res.status(404).json({ error: 'Post not found' });
      if (post.authorId !== uid) return res.status(403).json({ error: 'Not your post' });
      void deliverPostToFollowers(postId).catch(e => console.warn('[ap] fan-out failed:', e?.message || e));
      void nostrNet.service.autoPublishPost(uid, postId).catch(() => {});
      res.status(202).json({ ok: true });
    } catch (e: any) { res.status(500).json({ error: e?.message || 'failed' }); }
  });
  // Retry ActivityPub deliveries that failed (backoff 1m → 24h), every 2 minutes on this instance.
  setInterval(() => { void retryDueDeliveries().catch(() => {}); }, 2 * 60_000).unref?.();
  app.use('/api/open-publish', apiLimiter, express.json({ limit: '64kb' }), createOpenPublishRouter());
  { const onRouter = defaultOpenNetworksDeps().then(d => createOpenNetworksRouter(d));
    app.use('/api/open-networks', apiLimiter, (req: any, res: any, next: any) => { onRouter.then(r => r(req, res, next), next); }); }
  // Independent-author ebook submissions (status transitions are server-only; see firestore.rules bookSubmissions).
  // Paid-book vault: seal content off the public album, serve it back to the author and buyers only.
  // No body parser at the mount: /api/books/submit below needs its own 14mb limit.
  app.use('/api/books', createBookVaultRouter({ authMiddleware, isAdmin: isPlatformAdminReq }));
  // Purchased music: server-rendered MP3/AAC/FLAC/WAV with tags + cover art, zipped for albums (licence-checked).
  app.use('/api/music', express.json({ limit: '4kb' }), createMusicDownloadRouter({ authMiddleware }));
  // Licence + rights ledger (hash-chained, server-written): my licence history, and an author's audit view.
  app.use('/api/ledger', createLedgerRouter({ authMiddleware, isAdmin: isPlatformAdminReq }));
  app.use('/api/chora/contrib', createChoraContribRouter({ authMiddleware }));
  app.use('/api/labels', express.json({ limit: '10mb' }), createLabelRouter({ cas: restCas }));
  app.use('/api/back-show', express.json({ limit: '64kb' }), createBackShowRouter({
    cas: restCas, getStripe: () => getStripe(), trustedRequestOrigin: (req: any) => trustedRequestOrigin(req),
    cronKeyOk: (req: any) => secretsEqual(req.headers['x-cron-key'], process.env.CRON_SECRET) || secretsEqual(req.headers['x-cron-key'], process.env.ADMIN_SEED_KEY),
    isAdmin: async (uid: string) => !!(await fetchFirebaseDoc('admins', uid)),
    files: { put: gcsUpload, get: gcsDownload },
  }));
  app.use('/api/legal', createLegalAcceptanceRouter({ authMiddleware }));
  app.use('/api/copyright', createCopyrightRouter({ authMiddleware, requireVerifiedAdmin }));
  // Sponsored + gift copies of books: fans/named people/org bulk codes; each claim mints a licence + ledger entry.
  app.use('/api/copies', createSponsorCopiesRouter({
    prepareSale: (seller, category, gross, opts) => prepareSale(seller, category, gross, opts),
    authMiddleware, requireRegisteredUser, getStripe: () => getStripe(), trustedRequestOrigin: (req: any) => trustedRequestOrigin(req),
    canManageHost: (uid, kind, id) => eventHostAccess(uid, kind, id),
    firestoreIncrement: (path, inc) => firestoreIncrement(path, inc), sendEmail: resendEmail,
  }));
  // Creative storage: server recount of a user's cloud creative projects (5 GB free; not enforced yet).
  app.use('/api/creative-storage', createCreativeStorageRouter({ authMiddleware }));
  app.use('/api/books', express.json({ limit: '14mb' }), bookSubmissionsRouter);
  // Article syndication (RSS/Atom per author or publication, AMP-lite, Apple News Format, email render).
  app.use('/feeds', articleFeedsRouter);

  // Campaigns — built-in email marketing. Compliance (postal address, one-click
  // unsubscribe, suppression) is enforced inside the router, not by its callers.
  // Resend signs the exact bytes; express.raw marks the body parsed, so the JSON parser below leaves it alone.
  app.post('/api/campaigns/webhook/resend', express.raw({ type: () => true, limit: '256kb' }));
  app.use('/api/campaigns', express.json({ limit: '2mb' }), campaignsRouter);

  // Print-on-demand for authors (Lulu direct connect + export packs). Router owns its body parsers
  // (the printer webhook needs the RAW body for signature checks). See docs/POD_INTEGRATION.md.
  app.use('/api/pod', createPodRouter({ authMiddleware, requireRegisteredUser, getStripe, trustedRequestOrigin, isAdmin: isPlatformAdminReq }));

  // Academia Integrity Wall — conflict check (the only bridge between a teacher's district and
  // independent personas), Silent Mode claim mirroring, and OER licence validation. Rate-limited
  // because conflict-check is an oracle: unthrottled, it would let someone probe a teacher's
  // roster by trying references until one comes back blocked.
  app.use('/api/academia/conflict-check', authLimiter);
  app.use('/api/academia/district-salt', authLimiter);
  app.use('/api/academia', express.json({ limit: '64kb' }), academiaIntegrityRouter);

  // Plajah Build: recalls, maker terms, part prices, maker exchange (routes/makerBuild.ts).
  app.use('/api/build', express.json({ limit: '64kb' }), makerBuildRouter);
  // Terra data notice (not a survey / not for digging), accepted per account (routes/terraNotice.ts).
  app.use('/api/terra/notice', express.json({ limit: '8kb' }), terraNoticeRouter);
  // Tela PDF reader: Smart Fill profile sync, Aria field mapping, Ask this PDF (routes/telaPdf.ts).
  app.use('/api/tela/pdf', express.json({ limit: '3mb' }), telaPdfRouter);
  // Games in the Social timeline: who's on the timeline now, feed matchmaking, challenges, live links (routes/gamerSocial.ts).
  app.use('/api/gamer/social', rateLimit({ windowMs: 60 * 1000, max: 180, standardHeaders: true, legacyHeaders: false }), express.json({ limit: '8kb' }), createGamerSocialRouter({
    store: liveGamerStore(restCas),
    verify: verifyGamerToken,
    userCard: async uid => { const u = await gamerUserDoc(uid); return u ? { name: String(u.displayName || u.username || 'Player'), photo: String(u.photoURL || u.avatarUrl || ''), isChild: u.isChild === true || u.accountType === 'CHILD' } : null; },
    notify: async n => { await firestoreCreate('notifications', { ...n, type: 'SYSTEM', isRead: false, timestamp: Date.now() }); },
    blockedFor: async uid => {
      const [mine, theirs] = await Promise.all([gamerFsQuery('blocks', [{ field: 'blockerId', value: uid }], 200), gamerFsQuery('blocks', [{ field: 'blockedId', value: uid }], 200)]);
      return new Set([...mine.map((x: any) => String(x.data?.blockedId)), ...theirs.map((x: any) => String(x.data?.blockerId))]);
    },
  }));
  // Playing together: parties, match/party/spectator chat, game voice on LiveKit (routes/gamerTogether.ts, docs/GAMER_TOGETHER.md).
  {
    const together = createGamerTogether({
      store: liveGamerStore(restCas),
      verify: verifyGamerToken,
      userCard: async uid => { const u = await gamerUserDoc(uid); return u ? { name: String(u.displayName || u.username || 'Player'), photo: String(u.photoURL || u.avatarUrl || ''), isChild: u.isChild === true || u.accountType === 'CHILD' } : null; },
      notify: async n => { await firestoreCreate('notifications', { ...n, type: 'SYSTEM', isRead: false, timestamp: Date.now() }); },
      blockedFor: async uid => {
        const [mine, theirs] = await Promise.all([gamerFsQuery('blocks', [{ field: 'blockerId', value: uid }], 200), gamerFsQuery('blocks', [{ field: 'blockedId', value: uid }], 200)]);
        return new Set([...mine.map((x: any) => String(x.data?.blockedId)), ...theirs.map((x: any) => String(x.data?.blockerId))]);
      },
      livekit: () => livekitConfigFromEnv(),
      rtUrls: () => (process.env.GAMER_RT_URLS || '').split(',').map(u => u.trim()).filter(Boolean),
    });
    // Chat polls every ~2 s per open panel, so its limit is higher than the party API's.
    app.use('/api/gamer/party', rateLimit({ windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false }), express.json({ limit: '8kb' }), together.party);
    app.use('/api/gamer/chat', rateLimit({ windowMs: 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false }), express.json({ limit: '8kb' }), together.chat);
  }
  // First-party game telemetry: anonymous batches from our games (no account, no IP stored) -> raw 30-day batches + sharded
  // daily rollups; admin dashboard summary (routes/gameTelemetry.ts, docs/GAME_TELEMETRY.md). GAME_TELEMETRY=off stops storing.
  // text/plain is what navigator.sendBeacon sends from a closing tab, so both parsers are mounted.
  app.use('/api/games/telemetry', rateLimit({ windowMs: 60 * 1000, max: 90, standardHeaders: true, legacyHeaders: false }),
    express.json({ limit: '48kb' }), express.text({ type: 'text/plain', limit: '48kb' }), createGameTelemetryRouter({
      enabled: () => process.env.GAME_TELEMETRY !== 'off',
      adminGate: [authMiddleware, requireVerifiedAdmin],
      store: {
        async putRaw(doc, expireAt) {
          const fields: Record<string, any> = {};
          for (const [k, v] of Object.entries(doc)) fields[k] = jsToFsValue(v);
          fields.expireAt = { timestampValue: expireAt.toISOString() };    // Firestore TTL policy field
          try {
            const r = await fetch(`https://firestore.googleapis.com/v1/projects/gen-lang-client-0665118474/databases/${dbIdFor('gameTelemetryBatches')}/documents/gameTelemetryBatches`, { method: 'POST', headers: await firestoreAuthHeaders(), body: JSON.stringify({ fields }) });
            return r.ok;
          } catch { return false; }
        },
        increment: (collection, id, by, set) => firestoreIncrement(`${collection}/${id}`, by, set),
        createOnce: (collection, id, data) => firestoreCreateOnce(collection, id, data),
        get: (collection, id) => firestoreGetDeep(collection, id),
      },
    }));
  // Plajah Gamer Network: profiles, gamer ledger, matchmaking, refereed matches, leaderboards (routes/gamerNet.ts, docs/GAMER_NETWORK.md).
  const gamerRouter = createGamerRouter({
    store: liveGamerStore(restCas),
    verify: verifyGamerToken,
    // Platform linking (Steam OpenID + Web API). Unset key = the Link button stays off; nothing is mocked.
    steam: { apiKey: process.env.STEAM_WEB_API_KEY || '' },
    publicOrigin: (process.env.VITE_APP_URL || 'https://plajah.com').replace(/\/+$/, ''),
    userCard: async uid => { const u = await gamerUserDoc(uid); return u ? { name: String(u.displayName || u.username || 'Player'), photo: String(u.photoURL || u.avatarUrl || ''), isChild: u.isChild === true || u.accountType === 'CHILD' } : null; },
    // Realtime games (WebSocket rooms on the plajah-realtime service, services/realtime/). Server-only secrets; off until all three are set.
    realtime: process.env.GAMER_RT_TICKET_SECRET && process.env.GAMER_RT_RESULT_SECRET && process.env.GAMER_RT_URLS
      ? { ticketSecret: process.env.GAMER_RT_TICKET_SECRET, resultSecret: process.env.GAMER_RT_RESULT_SECRET, urls: process.env.GAMER_RT_URLS.split(',').map(u => u.trim()).filter(Boolean) }
      : undefined,
  });
  app.use('/api/gamer', rateLimit({ windowMs: 60 * 1000, max: 240, standardHeaders: true, legacyHeaders: false }), express.json({ limit: '8kb' }), gamerRouter);
  // Live party games on streams + feed (Sketch Rush): server-refereed rounds, judged guesses, gamer ledger awards
  // (routes/liveGames.ts, docs/LIVE_PARTY_GAMES.md). Strokes arrive in small batches, so the limit is generous.
  app.use('/api/live-game', rateLimit({ windowMs: 60 * 1000, max: 600, standardHeaders: true, legacyHeaders: false }), express.json({ limit: '32kb' }), createLiveGameRouter({
    store: liveGamerStore(restCas),
    verify: async token => { const d = await verifyIdTokenDetailed(token).catch(() => null); return d ? { uid: d.uid, guest: d.isAnonymous } : null; },
    userCard: async uid => { const u = await gamerUserDoc(uid); return u ? { name: String(u.displayName || u.username || 'Player'), photo: String(u.photoURL || u.avatarUrl || ''), isChild: u.isChild === true || u.accountType === 'CHILD' } : null; },
    appendEvent: gamerRouter.appendEvent,
  }));
  // Brain Rush / Crowd Says / Impostor Night — same room, deps and ledger as Sketch Rush (routes/liveParty.ts).
  app.use('/api/live-party', rateLimit({ windowMs: 60 * 1000, max: 600, standardHeaders: true, legacyHeaders: false }), express.json({ limit: '8kb' }), createLivePartyRouter({
    store: liveGamerStore(restCas),
    verify: async token => { const d = await verifyIdTokenDetailed(token).catch(() => null); return d ? { uid: d.uid, guest: d.isAnonymous } : null; },
    userCard: async uid => { const u = await gamerUserDoc(uid); return u ? { name: String(u.displayName || u.username || 'Player'), photo: String(u.photoURL || u.avatarUrl || ''), isChild: u.isChild === true || u.accountType === 'CHILD' } : null; },
    appendEvent: gamerRouter.appendEvent,
  }));
  // On-demand video on Bunny Stream (routes/bunnyStream.ts) — Mux replacement for VOD. OFF until
  // BUNNY_STREAM_ENABLED=1 + BUNNY_STREAM_* are set: /provider answers 'mux', the rest 503 bunny_off.
  {
    const cfg = () => bunnyStreamConfig(process.env);
    const store = {
      get: async (guid: string) => (await fsGet(`hostedVideos/${guid}`)) as HostedVideoRecord | null,
      set: (guid: string, rec: HostedVideoRecord) => fsSet(`hostedVideos/${guid}`, rec as any),
      patch: (guid: string, fields: Partial<HostedVideoRecord>) => fsPatch(`hostedVideos/${guid}`, fields as any),
    };
    const api = { createVideo: bunnyCreateVideo, getVideo: bunnyGetVideo, tusUploadAuth: bunnyTusUploadAuth };
    // Finish `videos` docs still waiting on this upload (muxUploadId = "bunny:<guid>"), so a closed tab
    // can't leave a video stuck in "processing". Album tracks/episodes are nested and finish client-side.
    const onReady = async (c: BunnyStreamConfig, guid: string, v: BunnyVideo) => {
      for (const row of await gamerFsQuery('videos', [{ field: 'muxUploadId', value: `bunny:${guid}` }], 10)) {
        await fsPatch(`videos/${row.id}`, finishedDocPatch(c.cdnHost, guid, row.data, v));
      }
    };
    app.post('/api/bunny/webhook', express.raw({ type: '*/*', limit: '64kb' }), bunnyWebhookHandler({ config: cfg, store, api, verify: verifyBunnyWebhook, onReady }));
    app.use('/api/video-host', rateLimit({ windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false }), createBunnyStreamRouter({
      config: cfg, store, api, isAdmin: isPlatformAdminReq,
      uploadGuards: [authMiddleware, requireCapability('canUpload')],
      readGuards: [authMiddleware],
    }));
  }
  // Plajah Drive (B2 + Bunny). Answers 503 drive_off until DRIVE_ENABLED=1.
  app.use('/api/drive/transfers', rateLimit({ windowMs: 60 * 1000, max: 180, standardHeaders: true, legacyHeaders: false }), express.json({ limit: '64kb' }), driveTransfersRouter);
  app.use('/api/drive', rateLimit({ windowMs: 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false }), express.json({ limit: '64kb' }), driveRouter);
  // Plajah Plan (routes/plan.ts): personal tasks + projects, last-writer-wins sync. Server-only planTasks/planProjects.
  app.use('/api/plan', rateLimit({ windowMs: 60 * 1000, max: 240, standardHeaders: true, legacyHeaders: false }), express.json({ limit: '1mb' }), planRouter);
  // Plajah cloud generation (routes/genCloud.ts): white-label image/video/voice on Plajah's provider accounts,
  // paid in credits (monthly Plajah+ allowance granted lazily + bonus grants). 503 gencloud_off until GENCLOUD_ENABLED=1.
  {
    const GENCLOUD_TIER: Record<number, GenCloudPlanId> = { 1: 'spark', 2: 'glow', 3: 'nova' };
    const GENCLOUD_PLANS = new Set<GenCloudPlanId>(['free', 'spark', 'glow', 'nova', 'all_access', 'studio_max', 'studio_team', 'production_house', 'film']);
    const genCloudToken = async (req: any) => {
      const h = String(req.headers.authorization || '');
      return h.startsWith('Bearer ') ? verifyIdTokenDetailed(h.slice(7)).catch(() => null) : null;
    };
    const genCloudLedger = genCloudLedgerStore(restCas(GENCLOUD_LEDGERS));
    genCloudPackDeps = {
      ledger: genCloudLedger,
      purchases: { get: pi => fsGet(`genCloudPackPurchases/${pi}`), set: (pi, d) => fsSet(`genCloudPackPurchases/${pi}`, d) },
      now: () => Date.now(),
    };
    app.use('/api/gen-cloud', rateLimit({ windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false }), express.json({ limit: '64kb' }), createGenCloudRouter({
      enabled: () => process.env.GENCLOUD_ENABLED === '1',
      callerUid: async req => { const t = await genCloudToken(req); return t && !t.isAnonymous ? t.uid : null; },
      isAdmin: async (req, uid) => {
        const t = await genCloudToken(req);
        return !!t && t.uid === uid && isPlatformAdminReq({ uid, email: t.email, emailVerified: t.emailVerified === true });
      },
      account: async (uid, orgId) => {
        if (orgId) {
          // Org & business plan: one shared ledger per org. The plan lives in server-only orgDrive/{orgId}
          // ({ plan: 'org', extraLocations }), the same record that sizes the org's storage pool.
          const [org, billing] = await Promise.all([
            fsGet(`organizations/${orgId}`).catch(() => null),
            fsGet(`orgDrive/${orgId}`).catch(() => null),
          ]);
          const member = !!org && (org.creatorId === uid || (org.admins || []).includes(uid)
            || (org.itAdminUids || []).includes(uid) || (org.staffUids || []).includes(uid));
          if (!member || billing?.plan !== 'org') return null;
          return { plan: 'org' as GenCloudPlanId, restricted: false, verifiedAdult: false, owner: `org_${orgId}`,
            extraLocations: Math.max(0, Math.floor(Number(billing.extraLocations) || 0)) };
        }
        const [user, over, subs] = await Promise.all([
          fsGet(`users/${uid}`).catch(() => null),
          fsGet(`genCloudAccounts/${uid}`).catch(() => null),
          gamerFsQuery('plajahPlusSubscriptions', [{ field: 'subscriberId', value: uid }], 20).catch(() => []),
        ]);
        const active = subs.find(r => ['active', 'trialing', 'past_due'].includes(String(r.data.status)));
        const subPlan = active ? (GENCLOUD_PLANS.has(active.data.planId) ? active.data.planId : GENCLOUD_TIER[Number(active.data.tier)] ?? 'spark') : 'free';
        const plan: GenCloudPlanId = GENCLOUD_PLANS.has(over?.plan) ? over!.plan : subPlan;
        const restricted = user?.isChild === true || user?.accountType === 'CHILD' || user?.accountType === 'STUDENT';
        return { plan, restricted, verifiedAdult: !restricted && over?.verifiedAdult === true, owner: uid };
      },
      ledger: genCloudLedger,
      origin: req => trustedRequestOrigin(req),
      createCheckout: async ({ pack, metadata, origin }) => {
        const session = await getStripe().checkout.sessions.create({
          mode: 'payment',
          payment_method_types: ['card'],
          line_items: [{ price_data: { currency: 'usd', product_data: { name: `Plajah credits — ${pack.name}`, description: 'Credits for Plajah cloud generation. Non-refundable once used, not cashable, valid 12 months.' }, unit_amount: pack.priceCents }, quantity: 1 }],
          success_url: `${origin}/?credits=success`,
          cancel_url: `${origin}/?credits=cancelled`,
          metadata,
          payment_intent_data: { metadata },
        });
        if (!session.url) throw new Error('checkout: no url');
        return session.url;
      },
      jobs: genCloudJobStore({ get: fsGet, set: fsSet }),
      adapters: genCloudAdapters(process.env),
      routeOverrides: () => process.env.GENCLOUD_ROUTES,
      // OpenAI omni-moderation first (free); then Pokee (default text lane), then Gemini. Claude is left
      // out: too expensive site-wide (owner, 2026-11-26).
      moderate: genCloudModerator(genCloudFirstModerator(genCloudOpenAiModerate,
        genCloudPokeeModerator(genCloudPokeeChat, genCloudPokeeAvailable, process.env.GENCLOUD_MODERATION_MODEL || undefined),
        genCloudGeminiModerator(process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY, fetch, process.env.GENCLOUD_GEMINI_MODEL || undefined))),
      persist: async (bytes, out, { job, index }) => {
        const ext = out.mime.includes('mp4') ? 'mp4' : out.mime.includes('mpeg') ? 'mp3' : out.mime.includes('jpeg') ? 'jpg' : out.mime.includes('webp') ? 'webp' : 'png';
        const path = `genCloud/${job.uid}/${job.id}-${index}.${ext}`;
        const token = nodeCrypto.randomUUID();
        if (!(await gcsUploadWithDownloadToken(path, Buffer.from(bytes), out.mime, token))) throw new Error('storage upload failed');
        return `https://firebasestorage.googleapis.com/v0/b/${STORAGE_BUCKET}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
      },
      now: () => Date.now(),
      newId: () => nodeCrypto.randomBytes(12).toString('base64url'),
    }));
  }

  // Kith Sightings — the mascots turn up rarely; the user logs it for points.
  // Rate-limited because spawn-check is the farm surface: the deterministic
  // per-window roll already makes refreshing pointless, but the limiter stops
  // anyone burning API budget trying to find that out.
  app.use('/api/kith/spawn-check', authLimiter);
  app.use('/api/kith', express.json({ limit: '8kb' }), kithSightingsRouter);

  // Social supercharge (routes/socialServer.ts): link-preview unfurl, achievement unlock, debate points,
  // and the scheduled-post publisher (POST /api/social/publish-due-posts, gated by env SCHEDULER_SECRET).
  // Each route does its own auth/rate limiting; paths are exact so nothing else under /api is shadowed.
  app.use('/api', socialServerRouter);
  // Trust & Safety (routes/trustSafety.ts): server-side media scanning (PhotoDNA / OpenAI omni-moderation /
  // Gemini art-aware pass), CSAM quarantine + case metadata, admin soft-remove, and the backstop sweep
  // POST /api/cron/safety-sweep (x-cron-key). Each route parses its own JSON + does its own auth.
  app.use('/api', createTrustSafetyRouter());
  // Fair Process enforcement + appeals (routes/enforcement.ts; policy docs/FAIR_PROCESS_POLICY.md).
  app.use('/api/enforcement', createEnforcementRouter({ authMiddleware, requireVerifiedAdmin }));
  // Email notifications: unsubscribe (RFC 8058 one-click), self-test, 15-min cron (unread messages + digests).
  app.use('/api', notifyEmailRouter);

  // Pixels Veo/Gemini proxy (browser code must never hold the key — see routes/veo.ts).
  // Paid calls: identity and the per-uid budget come BEFORE the 48mb parse. /operation and /video gate inside the router.
  app.use(['/api/ai/veo/generate', '/api/ai/veo/content', '/api/ai/veo/live-token'], authMiddleware, requireRegisteredUser, aiLimiter);
  app.use('/api/ai/veo', express.json({ limit: '48mb' }), veoRouter);

  // Taleo Story Intelligence enqueue (worker poke; see routes/taleo.ts + worker/story/).
  app.use('/api/taleo', express.json({ limit: '16kb' }), taleoRouter);

  // "Which way did I sign up?" — the sign-in form asks this when an email/password attempt
  // fails, so a Google/Facebook user gets told to use their button instead of bouncing off
  // "Invalid email or password." authLimiter because it takes an unauthenticated email.
  app.use('/api/auth-methods', authLimiter);
  app.use('/api/auth-methods', express.json({ limit: '2kb' }), authMethodsRouter);
  // Plajah ID (docs/plajah-id.md): permanent person / org identities with hash-chained history. Server-only data.
  app.use('/api/plajah-id', apiLimiter, express.json({ limit: '4kb' }), plajahIdRouter);
  // Ask to join a ministry / department / sub-group; its leaders approve (routes/elevateGroups.ts).
  app.use('/api/elevate/groups', apiLimiter, express.json({ limit: '4kb' }), elevateGroupsRouter);
  // POST /api/auth/signup-check (disposable-domain gate, strict per-IP) + POST /api/security/csp-report.
  app.use('/api', antiAbuseRouter);

  // ── Plajah FSE (10-Foot Console local game detection and native launch) ──────
  app.use('/api/fse', express.json({ limit: '64kb' }), fseGamesRouter);

  // ── Security & IT Council (routes/securityCouncil.ts, docs/SECURITY_IT_COUNCIL.md) ──
  // Exact paths: POST /api/cron/security-council (x-cron-key), POST /api/security/council/ingest-audit (CI key),
  // and platform-admin GET/POST /api/security/council/*. Agents propose; they never change config, rules or code.
  app.use('/api', createSecurityCouncilRouter({ authMiddleware, requireVerifiedAdmin }));

  // ── Advance Threat Protection & Chief Security Officer (CSO) ────────────────
  // Platform-admin only. This API used to be completely unauthenticated (its requireAdmin was never applied),
  // which let anyone email arbitrary addresses (dispatch-alert) or push a fake security warning to any uid (warn-user).
  app.use('/api/security/threat-protection', authMiddleware, requireVerifiedAdmin, express.json({ limit: '1mb' }), threatProtectionRouter);

  // ── Plajah Home (Real Matter & LAN Device Discovery) ────────────────────────
  app.use(homeDiscoveryRouter);
  app.use(homeHubRouter);
  app.use(matterRouter);
  app.use('/api/local-ai', requireHubLocal, express.json({ limit: '10mb' }), localAiRouter);

  if (process.env.SPORTS_INGESTION_WORKER === 'true' || (process.env.NODE_ENV === 'production' && process.env.SPORTS_INGESTION_WORKER !== 'false')) {
    const intervalMs = Number(process.env.SPORTS_INGESTION_INTERVAL_MS) || undefined;
    const { startSportsIngestionScheduler } = await import('./services/sportsIngestionWorker.js');
    startSportsIngestionScheduler({ intervalMs });
  }

  // Terra parcel spine. Detroit publishes daily, so this runs nightly by default.
  // Off unless explicitly enabled — the first full pull is heavy and should be a
  // deliberate act, not a side effect of a deploy.
  // Chora streaming-ladder transcodes. The external Cloud Scheduler hitting
  // /api/chora/cron/transcode is the durable driver; this in-process pass only helps a container
  // that stays warm. On by default: unlike Terra's first pull this is incremental and bounded by
  // the worker's own time budget, so a deploy cannot kick off anything heavy by surprise.
  if (process.env.CHORA_TRANSCODE_WORKER === 'true' || (process.env.NODE_ENV === 'production' && process.env.CHORA_TRANSCODE_WORKER !== 'false')) {
    const intervalMs = Number(process.env.CHORA_TRANSCODE_INTERVAL_MS) || undefined;
    startChoraTranscodeScheduler(choraWorkerDeps, intervalMs ? { intervalMs } : undefined);
  }

  if (process.env.TERRA_INGESTION_WORKER === 'true') {
    const intervalMs = Number(process.env.TERRA_INGESTION_INTERVAL_MS) || undefined;
    const { startTerraIngestionScheduler } = await import('./services/terraIngestionWorker.js');
    startTerraIngestionScheduler({ intervalMs });
  }

  // Opt-in: this walks the whole public-domain catalog on EVERY server start (each Cloud Run
  // cold start / new instance), syncing Firestore and sending films to Mux + the vault.
  if (process.env.PUBLIC_DOMAIN_AUTO_INGEST === 'true') {
    startPublicDomainAutoIngestScheduler();
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Mesh Server running on http://localhost:${PORT}`);
    // Plajah Home hub: LAN discovery beacon (_plajahhub._tcp). No-op on Cloud Run / production.
    void startHomeHub(PORT);
    // Log env var status at startup so Cloud Run logs reveal config issues immediately
    const encKey = process.env.ENCRYPTION_KEY ?? '';
    const fbKey  = process.env.FIREBASE_API_KEY ?? process.env.VITE_FIREBASE_API_KEY ?? '';
    console.log('[Config] ENCRYPTION_KEY:', encKey.length >= 16 ? `set (${encKey.length} chars)` : 'MISSING');
    console.log('[Config] FIREBASE_API_KEY:', fbKey.length > 0 ? 'set' : 'MISSING');
    const aiKey = process.env.GOOGLE_AI_API_KEY || process.env.VITE_GOOGLE_AI_API_KEY || process.env.GEMINI_API_KEY || '';
    console.log('[Config] GOOGLE_AI_API_KEY (Aria fallback):', aiKey.length > 0 ? 'set' : 'not set');
    const maiKey      = process.env.MAI_API_KEY ?? '';
    const maiEp       = process.env.MAI_ENDPOINT ?? '';
    const maiThinking = process.env.MAI_THINKING_MODEL ?? 'mai-thinking-1';
    const maiFast     = process.env.MAI_FAST_MODEL ?? 'mai-1';
    console.log('[Config] MAI_API_KEY (Aria):', maiKey.length > 0 ? 'set' : 'MISSING — add MAI_API_KEY to .env.local');
    console.log('[Config] MAI_ENDPOINT:', maiEp.length > 0 && !maiEp.includes('TODO') ? maiEp : 'not configured');
    console.log(`[Config] MAI models — thinking: ${maiThinking}, fast: ${maiFast}`);
    console.log('[Config] VITE_AZURE_SPEECH_KEY (MAI Voice 2 / Transcribe 1.5):', (process.env.VITE_AZURE_SPEECH_KEY ?? '').length > 0 ? 'set' : 'MISSING — add VITE_AZURE_SPEECH_KEY for audiobook features');
    console.log('[Config] VITE_APP_URL:', process.env.VITE_APP_URL ?? '(not set)');
  });
  // Bound slow-client resource consumption (slowloris/request smuggling class).
  // Rendezvous relay for phones to reach a LAN Blackmagic bridge (see services/bmRelayServer.ts).
  if (process.env.BM_RELAY_DISABLED !== '1') {
    import('./services/bmRelayServer.js').then(m => m.attachBmRelay(server)).catch(e => console.warn('[bm-relay] not started:', e?.message));
  }
  // Reello Live → Mux: the host's program (host + guests + mixed audio) is relayed through ffmpeg to a
  // Mux live stream so the audience watches HLS on Plajah (see services/liveMuxRelayServer.ts).
  if (process.env.MUX_RELAY_DISABLED !== '1') {
    import('./services/liveMuxRelayServer.js').then(m => m.attachLiveMuxRelay(server, {
      verifyToken: verifyFirebaseToken,
      getDoc: firestoreGetDeep,
      patchDoc: firestorePatchDeep,
      canGoLive: async (uid: string) => {
        try { const { getStanding } = await import('./routes/enforcement.js'); return (await getStanding(uid)).canGoLive !== false; }
        catch { return true; } // Fair Process: fail open on our own outage
      },
    })).catch(e => console.warn('[mux-relay] not started:', e?.message));
  }
  server.requestTimeout = 120_000;
  server.headersTimeout = 65_000;
  server.keepAliveTimeout = 60_000;
  server.on('error', (err: any) => {
    console.error('[Server] HTTP listener error:', err?.message || err);
  });
  server.on('clientError', (err: any, socket: any) => {
    if (err?.code === 'ECONNRESET' || !socket.writable) return;
    try {
      socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    } catch {}
  });
}

startServer();
