// Every kind of record Plajah stores, and what deleting an account does to it.
// tests/accountDeletionRecords.test.ts fails when the rules files or the server name a collection that is not here, and
// the job itself stops when the live database holds one, so a new feature cannot be forgotten.
//
// One line per collection:   name | how to find this person's rows | flags
//   field            the field equals the account id              field[]   the list contains it
//   @id              the document's own id is the account id      @=u_{uid} the document id is exactly this
//   @pre             the document id starts with "{uid}_"
//   +hide            taken out of sight during the waiting period
//   +sell            kept, unlisted, if someone bought or was given a copy
//   +shared:a,b      kept, with its credit, when any of these lists or maps names someone else
//   +shared:coedit   kept when coedit/{same id} has other members
//   +with:c.field    rows of collection c whose field is this row's id go with it
//   +scan             people sit inside these records, where no search reaches: every record is read, and this person is taken out
//   +off:a,b         other people's rows may list this person here (likes, assignees): they are taken out of those rows
//   +mentions:a,b    other people's rows may name this person here; that is not theirs to delete
//   @email:field     the field equals the account's email address
// Dependency-free: the browser never imports it, but tests and scripts do.

export type Action =
  | 'DELETE'   // the row and everything under it go
  | 'LEAVE'    // the row belongs to others: this person is taken off its lists, nothing else changes
  | 'STRIP'    // the row stays without the account id, name, photo or address
  | 'KEEP'     // kept as it is, for the stated reason
  | 'ORG'      // an organisation, school or business is responsible for it
  | 'NONE'     // not about a person
  | 'REVIEW';  // nobody has settled this yet: real deletion cannot be switched on while any remain

export interface RecordRule { name: string; action: Action; find: string[]; hide: boolean; sell: boolean; shared: string[]; mentions: string[]; off: string[]; scan: boolean; children: Array<{ name: string; field: string }>; why: string }

const parse = (action: Action, why: string, table: string): RecordRule[] => table.trim().split('\n').map(l => l.trim()).filter(Boolean).map(line => {
  const [name, finds = '', flags = ''] = line.split('|').map(x => x.trim());
  const shared = /\+shared:([\w,]+)/.exec(flags)?.[1].split(',') ?? [];
  const children = (/\+with:([\w.,@]+)/.exec(flags)?.[1].split(',') ?? []).map(x => ({ name: x.split('.')[0], field: x.split('.')[1] }));
  const mentions = /\+mentions:([\w,]+)/.exec(flags)?.[1].split(',') ?? [];
  const off = /\+off:([\w,]+)/.exec(flags)?.[1].split(',') ?? [];
  return { name, action, why, children, mentions, off, scan: /\+scan\b/.test(flags), find: finds.split(/\s+/).filter(Boolean), hide: /\+hide\b/.test(flags), sell: /\+sell\b/.test(flags), shared };
});
const names = (action: Action, why: string, list: string): RecordRule[] => list.trim().split(/\s+/).map(name => ({ name, action, why, find: [], hide: false, sell: false, shared: [], mentions: [], off: [], scan: false, children: [] }));

export const RECORDS: RecordRule[] = [
  // ── Theirs: deleted ──
  ...parse('DELETE', 'Belongs to this person', `
    choraPrivateStreams | ownerId
    scripts | ownerId
    themePresets | creatorId
    liveTalks | hostId
    photo_albums | ownerId | +hide
    notifications | userId senderId
    posts | authorId uid | +hide +off:likedBy +with:ap_reactions.postId,ap_replies.postId
    videos | ownerId | +hide +sell
    tracks | artistId | +hide +sell
    live_clips | clippedBy | +hide
    video_playlists | ownerId | +hide
    teacherVerificationRequests | @id
    homeschool | @id
    readingProgress | @id
    vocaProgress | @id
    handwritingProgress | @id
    handwritingSettings | @id
    languageProgress | @id
    ventures | @id
    walkiePrefs | @id
    podcastLibrary | @id
    studioAds | @id
    userHealth | @id
    walkiePresence | @id
    rateLimits | @id
    oraCornerStatus | @id uid
    learnerProficiency | @id
    learningLedger | @id
    competencyAssertions | @id
    chatRequests | childUid guardianUid
    clubProposals | proposerUid | +mentions:sponsorUid
    liveRecordings | ownerUid
    rooms | hostId createdBy
    walkieChannels | fromUid
    uploadAttempts | ownerId
    taleoAnalysis | ownerId
    smartProductions | ownerId
    follows | followerId followingId
    follow_requests | requesterId targetId
    blocks | blockerId blockedId
    bookSubmissions | ownerId
    public_meetings | hostUid
    private_posts | authorId | +hide +off:likedBy
    circle_posts | authorId | +hide +off:likedBy
    feed | authorId uid | +hide
    albums | ownerId | +hide +sell
    live_feeds | ownerId | +hide
    merch | artistId | +hide
    businessPages | ownerId | +hide
    staffPageIndex | @id
    passports | ownerUid
    passportEntries | ownerUid
    tv_channels | @id | +hide
    photos | ownerId | +hide
    classMembers | uid
    nibbleInvites | inviterUid accepterUid
    fabula_projects | ownerId | +shared:coedit
    collab_projects | ownerId | +shared:participants,coedit
    productionRooms | ownerUid | +shared:memberUids
    calls | callerId receiverId
    ppv_events | ownerId | +hide +sell
    liveClassSessions | hostId
    courseEnrollments | uid | +mentions:ownerUid
    mailing_lists | artistId subscriberId @email:subscriberEmail
    newsletters | artistId
    campaign_senders | @id
    campaigns | ownerId
    campaign_suppression | ownerId
    articles | authorId | +hide +sell
    newsroom_sources | ownerId
    newsroom_source_log | ownerId
    newsroom_interviews | ownerId
    newsroom_stories | ownerId
    newsroom_pitches | ownerId
    newsroom_claims | ownerId
    publications | ownerId | +hide
    publicationFollows | uid
    journalist_badges | @id
    press_credentials | ownerId
    brand_accounts | adminId | +hide +shared:managers
    fan_pages | ownerId | +hide +shared:members
    personal_tracks | ownerId
    personal_albums | ownerId
    personal_playlists | ownerId
    mediaAssets | artistId
    spatial_mixes | ownerId
    personal_videos | ownerId
    personal_books | ownerId
    playlists | ownerId | +hide
    worlds | creatorId | +hide +sell
    ip_worlds | ownerId creatorId | +hide +sell
    world_characters | ownerId creatorId | +hide
    world_lore | ownerId creatorId | +hide
    games | ownerId | +hide
    web_apps | ownerId userId | +hide
    hideNSeekProgress | userId
    contentStats | ownerId
    postStats | authorId
    userAchievements | @id userId uid
    publicAchievements | userId
    userPoints | @id
    pointsTransactions | userId
    kithSightings | userId
    kithHunters | @id
    kithSightingLog | @id
    clubMemberIndex | userId
    clubMemberships | userId
    applications | applicantUid
    orgFollowers | userId
    orgMemberIndex | userId
    orgMemberships | userId
    clubPosts | authorId uid | +hide
    stories | ownerId | +hide
    polls | creatorId | +hide
    clubGallery | uploaderId | +hide
    clubChat | senderId
    sanctuaries | @id | +hide
    sanctuaryTiers | creatorId | +hide
    sanctuaryContent | creatorId | +hide
    sanctuaryPosts | authorId | +hide
    sanctuaryGallery | uploaderId | +hide
    sanctuaryEvents | hostId | +hide
    sanctuaryChat | senderId
    live_streams | ownerId | +hide
    fast_channel_schedules | @id
    fast_channels | @id | +hide
    linked_stations | ownerUid | +hide
    broadcast_destinations | @id
    channel_sources | @id
    channel_bumpers | userId
    fast_channel_access | fromUserId toUserId
    fast_channel_library | ownerUserId
    wcFollowedPlayers | @id
    wcHistPlayerFollows | @id
    wcPicks | @id
    bibleNotes | uid
    communityPlaylists | ownerId | +hide
    streams | ownerUid uid | +shared:memberUids
    scriptureSessions | hostId
    parties | hostId | +off:coHostIds
    note_contributors | @id
    productions | ownerUid | +shared:memberUids
    family_calendar_shares | ownerUid
    creators | @id
    tela_docs | ownerId | +shared:coedit
    creativeProjects | ownerId | +shared:coedit
    hellos | fromUid toUid
    tv_pairings | uid claimedBy
    chmsClaims | usedBy
    memberTasks | uid
    churchPrayers | authorId
    eduTeacherLooks | uid
    businessStaffIndex | @id
    lectioServiceNotes | uid @id
    scheduled_posts | authorId
    scheduledPosts | uid
    photoCritiques | @id
    oraRestLoops | authorUid
    oraCorner | ownerUid | +shared:memberUids
    discussionPosts | authorId | +hide
    discussionComments | authorId
    discussionVotes | userId
    discussionAliases | userId
    now_active | @id
    gameSaves | uid
    melosProductions | ownerUid | +shared:memberUids
    garageSale | sellerId | +hide
    mediaTrash | ownerUid
    orgAssets | scopeId | +with:hqAssetVersions.assetId,hqComments.assetId,hqActivity.assetId,hqShareLinks.assetId,hqReviewRequests.assetId,orgAssetText.@id
    storeCodes | sellerId
    userBadges | userId
    veoOwners | uid
    liveFeed | uid
    errorReports | userId @email:userEmail
    loginIssues | @email:email
    evite_rsvps | uid
    evite_wall | uid
    hqUploads | uid
    backShowSellers | @id
    openNetworkAccounts | uid @pre
    openPublishAccounts | uid @id @pre
    openPublishJobs | uid
    buildTermsAcceptance | @id
    docLinks | ownerId
    driveAccounts | @id
    email_notify_state | @id
    eventKioskSessions | creatorUid
    evites | ownerUid | +scan +with:evite_rsvps.inviteId,evite_wall.inviteId
    evite_themes | ownerUid | +hide +sell
    evite_print_files | ownerUid
    event_photo_pools | ownerId | +with:pool_meta.@id
    pool_items | ownerUid
    pool_checkins | uid
    gamerProfiles | @id uid | +hide
    gamerQueue | uid
    gamerLinks | uid @id @pre
    gamerLinkClaims | uid
    gamerLinkStates | uid
    gamerLobby | uid @id
    gamerPartyOf | @id
    genCloudAccounts | @id
    musicIntel | ownerId
    reelloIntel | ownerId
    tvPairings | uid
    bskyOauthPending | uid
    threadsOauthPending | uid
    postmanOauthStates | uid
    socialOauthStates | uid
    admins | @id uid
    genCredentials | @id
    genJobs | uid
    hostedVideos | ownerUid
    livePolls | uid
    makerShops | @id | +hide
    mediaRepairRequests | ownerId
    meetingSfuSessions | ownerId
    nostr_accounts | @id
    nostr_keys | @id
    nostr_published | @pre
    passkeys | uid
    pdfFillProfiles | @id
    planPrefs | @id
    planTasks | ownerUid uid | +shared:assigneeUids +off:assigneeUids,cheerUids +with:planComments.taskId
    planProjects | ownerUid | +shared:memberUids
    prUploads | uid
    reelloUploadPrefs | @id
    releaseAnnouncements | uid
    shopperListShares | uid
    stemJobs | ownerUid
    supportRepairUsage | @id
    threadsUserIndex | uid
    trainerProfiles | @id uid | +hide
    userGameCourses | ownerId | +hide
    workspaceProfiles | @id
    museionProfiles | @id
    fastWatch | @id | +scan
    fastLiveFeeds | @id | +mentions:createdBy
    loginIndex | @id
    gamerChallenges | from to
    ap_replies | actorKey=u_{uid}
    driveFolders | ownerKey=u_{uid}
    driveFiles | ownerKey=u_{uid}
    driveShares | ownerKey=u_{uid} granteeUid | +mentions:createdBy
    driveTransfers | ownerUid
    driveUploads | uid
    driveUsage | @id=u_{uid}
    driveSendUsage | @pre
    planComments | authorUid
    shuffle_profiles | @id
    shuffle_queue | @id
    fediverse_handles | uid
    invites | inviterUid
    invite_owners | @id
    invite_redemptions | @id | +mentions:inviterUid
    pulseVotes | uid
    radio_schedules | @id
    marketProducers | @id | +hide
    marketRequests | ownerUid | +hide`),

  // ── Other people's: this person is taken off the list ──
  ...parse('LEAVE', 'Belongs to other people too', `
    chat_rooms | participants[] ownerId lastSenderId
    couplesDiaries | participantUids[]
    clubs | admins[] creatorId
    clubEvents | attendeeIds[]
    telaMediaRelease | uids[] by`),

  // ── Stays without the name ──
  ...parse('STRIP', 'Other people answered it or rely on it', `
    community_notes | authorId
    storeReviews | uid reviewerId
    discussionBoards | creatorId
    supportTickets | uid
    lexiconSlang | uid
    museionRequests | uid
    museionReviewAsks | by to
    debates | challengerId defenderId
    wcMatchRooms | uid
    wcVideoRooms | uid | +off:participantUids
    video_chats | | +scan
    platform_media | createdBy
    achievements | createdBy
    wcFanClubs | uid
    planWork | by
    gamerChat | | +scan
    gamerParties | | +scan
    gamerTourneys | | +scan
    callerLines | openedBy | +scan`),

  // ── Museion: work and credit are never deleted ──
  ...names('KEEP', 'Museion work and credit are never erased', `
    museionProjects museionTeam museionWork museionPapers museionCards museionCredits museionSeals museionSources museionBatches
    museionImports museionPeople museionOrcids proofEpochs proofLeaves choraContrib choraContribHeads choraContribPrivate choraContribProjects`),
  // ── Money ──
  ...names('KEEP', 'Payment, tax and order records are kept for the legal period', `
    purchases sanctuaryMemberships sanctuaryPurchases sanctuaryPledges sanctuaryUnlocks sanctuaryPledgeTotals pay_it_forward pay_it_forward_donations
    pay_it_forward_winners podOrders podEditions storeOrders storeRefunds stockMoves donations fundraiserPages fundraiserGifts auctionItems auctionBids
    raffles raffleEntries plajahPlusSubscriptions artistServicesSubscriptions outletMemberships artistGifts patronageWallets creatorEarnings creatorSplits
    pending_payouts merch_orders ppvPurchases eventTickets plajahEvents genCloudPackPurchases genCloudLedgers driveSendTopups seedRaiserCampaigns seedRaiserPledges offPlatformPromotions
    adPackages promoBookings ad_campaigns ads fastAds fastAdInvoices fastAdEntries fastAdSigns livePollPledges backShowCampaigns backShowSponsorships backShowRecords
    backShowHeads backShowAnchors evite_gifts evite_print_orders evite_prints evite_theme_sales evite_theme_transfers giftCardLinks stripeSessionsFulfilled
    stripeAccountOrgs planStoreAlerts makerRequests labels labelCatalog labelInvites labelImports labelStatements labelRecoupables storeProducts businesses meetingUsage`),
  // ── Rights that other people hold ──
  ...names('KEEP', 'Proves what other people bought or were licensed', `
    bookVault bookVaultIndex licenseLedger ledgerHeads ledgerReceipts copyPools copyPoolSecrets copyCodes copyClaims choraLicenses syncLicenseGrants
    licenseRequests registryWorks registryManifestations registryProducts registryRefs evite_theme_licenses evite_theme_uses telaSignEnvelopes telaSignLocks`),
  // ── Safety and law ──
  ...names('KEEP', 'Safety, legal and security records are kept for the legal period', `
    enforcement_actions user_sanctions appeals contentReports content_reports moderation csam_cases copyrightHolds copyrightNotices copyrightNoticesPrivate
    copyrightStrikes evite_theme_reports gamerChatReports termsAcceptances agreementAcceptances agreementAcceptancesPrivate terraNoticeAcceptance accountAudit
    adminAuditLog adminPublishLog adminKeyRotations supportRepairAudit security_audit security_events security_findings security_briefs security_mitigations
    security_council_runs security_council_recommendations security_council_state security_telemetry shuffle_matches shuffle_pairs hqAuditLog threadsDeletions`),
  ...names('KEEP', 'Holds a name or number so nobody else can be given it', 'fast_channel_numbers ap_handles nostr_names nostr_pubkeys'),
  ...names('KEEP', 'Needed to keep asking other networks to remove their copies', 'ap_actors ap_published ap_deliveries ap_followers ap_counts'),
  ...names('KEEP', 'Sealed history that other people’s results depend on', 'gamerLedger gamerMatches docAudit'),
  ...names('KEEP', 'A closed Plajah ID keeps its number and sealed history, without the person', 'identities'),
  ...names('KEEP', 'The record of this deletion', 'accountDeletions accountDeletionReceipts'),

  // ── Organisations, schools and businesses ──
  ...names('ORG', 'The organisation, school or business is responsible for it', `
    organizations jobPostings productionInvites program_feeds elevate_mobilize_bundles orgInvites org_calendar_events serviceRecaps lessonOverlays
    schools schoolMemberships schoolClaims schoolAudit learnerCredentials claimTokens supportPlans classrooms classroom_modules submissions studentGrades
    attendance classWeather integrityLog districtSecrets businessStaffInvites serviceReminders ticketCounters
    billingCustomers billingItems billingEstimates billingPaymentLinks billingInvoices billingCounters billingSettings posReceipts crmContacts crmActivities
    laundrySettings laundryAccounts laundryInvoices laundryInvoiced laundryCounters laundryReminders congregants orgOnboardingVault orgSecurityEvents
    chmsContributions chmsBatches chmsPledges chmsFinanceMeta chmsAudit chmsCareFlags orgYahrzeits chmsDues chmsImports chmsPeople chmsTasks chmsShifts
    chmsMessages chmsHouseholds chmsAttendance chmsNotes chmsPayouts chmsPayoutLines acctAccounts acctJournals acctVendors acctExpenses acctBankAccounts
    acctBankTxns acctBudgets acctProjects acctAlerts acctPeriods filmProductions orgAssetText hqAssetVersions hqComments hqReviewRequests hqActivity
    hqShareLinks hqGuestDecisions hqAlertState churchPrograms churchOpenClasses churchClassAttendance churchEduAssignments churchEduSubmissions
    churchEduAnswerKeys churchEduExtensions churchEduLedger churchEduJoinRequests orgAnnouncements announcementResponses docTemplates classThreads classMedia
    liveSources enrollments lessonLibrary orgTemplatePolicies elevateLiveConfigs elevateLiveRuns elevateBriefings contentRepurposeJobs educationCouncilMembers
    educationCommons signageSlides tickets vehicles inspections progress_reports bulletins periodicalIssues wellbeingRequests digital_worksheets
    digital_worksheet_keys worksheet_assignments worksheet_submissions assignment_quality_events assignment_quality_feedback assignment_quality
    teacherIntegrity districtPersona assignmentTemplates templateAssignments templateSubmissions templateLibrary classJoinCodes groupJoinRequests orgCrew
    orgDrive orgIdentityIndex orgMedia orgSocialApprovals orgSocialSettings openNetworkOrgSettings nostr_orgs payrollConnections payrollPaychexApprovals
    reelloDeptChannels shopSecrets libraryItems supportDesk museionCampuses museionDomains museionOfficers museionCampusProjects businessVenues hqCrew grantWorkspaces orgSocialAccounts apexPlaces`),

  // ── Not about a person ──
  ...names('NONE', 'Shared catalogue, public data or settings', `
    archiveAssets sports_ingestion_runs sports_game_event_research sports_source_registry sports_league_teams sports_league_news sports_league_scores
    sports_league_standings sports_league_leaders sports_team_pages sports_team_rosters sports_team_schedules sports_player_profiles sports_player_stats
    sports_team_stats sports_wikipedia_summaries experiences experienceFilms serverMigrations systemConfig config vinCache recallCache test
    badges knowledge_items knowledge_state knowledge_impacts terraParcels terraCivic terraEnergy terraBusiness terraRental terraZoningRules
    terraIngestionRuns terraListings hashtags lexiconCache curated_inflection_points ap_config fastVoteState livePollLocks podLocks
    safety_sweep_state gameTelemetryDaily liveGameSecrets clubCoverSettings clubCoverMedia council_directors pulseTaste pulseTasteDays adMetrics postThemeBackgrounds universes sounds`),
  ...names('NONE', 'Counts or notes about a work, naming nobody', 'choraStreams trackAnalysis publicStats track_stats video_stats hideNSeekStats contentRatings gameStoryIntel storyIntelRules lyricSyncJobs usageCounters'),
  ...names('NONE', 'Short-lived: it expires by itself', `
    elevateLiveRunClaims rate_limits rtc_sessions presence museionOrcidStates meetingSfuRooms
    fabula_remote_rooms gameTelemetryBatches gameTelemetrySeen backShowVerifyLinks muxIngestClaims liveGames liveGameStrokes liveGameFeed liveGamePlayers
    liveGameAnswers gamerMatchLive gamerRtMatches gamerRtQueue prayerCalls endlessHourCompanions halloweenVaultRooms photoSalons bskyOauthState`),

  ...names('NONE', 'A copy of a pool’s settings, made again from the pool itself', 'pool_meta'),
  ...names('NONE', 'About accounts on other networks. Goes when the post goes', 'ap_inbox ap_reactions'),

  // ── Handled by its own step ──
  ...names('NONE', 'Kept under a Bluesky id: ended by the step that disconnects accounts', 'bskyOauthSessions'),
  ...names('KEEP', 'Deleted by its own step at the end', 'users coedit'),

  // ── Not settled. Each one here would block real deletion until someone who knows the feature decides: ──
  // ...names('REVIEW', 'What is unclear about it', 'someCollection'),
];

/** Rows that sit under someone else's record, found across the whole database. Each needs a collection-group index
 *  (scripts/accountDeletionIndexes.ts). `under` matters: unrelated features use the same short names. */
export interface GroupRule { group: string; field: string; action: 'DELETE' | 'BLANK'; db: 'PROD' | 'OPS'; under: string[] }
const g = (db: 'PROD' | 'OPS', group: string, field: string, under: string, action: 'DELETE' | 'BLANK' = 'DELETE'): GroupRule => ({ db, group, field, action, under: under.split(' ') });
export const GROUPS: GroupRule[] = [
  g('PROD', 'comments', 'uid', 'posts feed clubPosts private_posts circle_posts albums articles videos'),
  g('PROD', 'comments', 'userId', 'posts feed clubPosts private_posts circle_posts albums articles videos'),
  g('PROD', 'likes', 'userId', 'videos'),
  g('PROD', 'reviews', 'userId', 'web_apps'),
  g('PROD', 'messages', 'senderId', 'chat_rooms', 'BLANK'),
  g('PROD', 'letters', 'authorId', 'chat_rooms'),
  g('PROD', 'captions', 'uid', 'chat_rooms'),
  g('PROD', 'clubPosts', 'authorId', 'clubs'),
  g('PROD', 'clubPosts', 'authorUid', 'classrooms'),
  g('PROD', 'clubGallery', 'uploaderId', 'clubs'),
  g('PROD', 'clubChatMessages', 'senderId', 'clubs', 'BLANK'),
  g('PROD', 'clubStickyNotes', 'authorId', 'clubs'),
  g('PROD', 'posts', 'authorId', 'debates'),
  g('PROD', 'chat', 'senderId', 'liveTalks live_streams'),
  g('PROD', 'chat', 'uid', 'rooms parties live_streams streams'),
  g('PROD', 'votes', 'uid', 'rooms parties livePolls'),
  g('PROD', 'views', 'viewerId', 'stories'),
  g('OPS', 'chat', 'uid', 'wcMatchRooms wcVideoRooms halloweenVaultRooms'),
  g('OPS', 'posts', 'uid', 'wcFanClubs'),
  g('OPS', 'entries', 'ownerId', 'photoSalons'),
  g('OPS', 'ratings', 'raterId', 'community_notes'),
  g('OPS', 'bids', 'bidderId', 'garageSale'),
  g('PROD', 'quotes', 'producerUid', 'marketRequests'),
];

/** Every field name that has ever held an account id. The last check looks for the person under each of them. */
export const ID_FIELDS = `uid ownerId ownerUid userId authorId authorUid creatorId creatorUid artistId hostId hostUid senderId uploaderId uploaderUid
  uploadedByUid createdBy createdByUid sellerId buyerId buyerUid fromUid toUid fromUserId toUserId followerId followingId requesterId requesterUid subscriberId
  memberId memberUid backerId donorId participantId studentId studentUid teacherUid guardianUid childUid clippedBy actorUid reviewerId ownerUserId holderUid
  proposerUid inviterUid applicantUid adminId recipientUid producerUid`.split(/\s+/);
export const ID_LISTS = 'participants participantUids memberUids memberIds members admins managers audienceUids recipientUids attendeeIds likedBy'.split(' ');

export const HELD = 'accountHeld_';
const BY_NAME = new Map(RECORDS.map(r => [r.name, r]));
export const ruleFor = (collection: string): RecordRule | undefined => BY_NAME.get(collection.startsWith(HELD) ? collection.slice(HELD.length) : collection);
export const unsettled = (): string[] => RECORDS.filter(r => r.action === 'REVIEW').map(r => r.name);
