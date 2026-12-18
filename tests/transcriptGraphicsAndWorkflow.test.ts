import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  downsampleTo16kMono,
  isSilentPcm,
  stitchTranscriptChunks,
  parseSrtOrVtt,
  segmentsToSrt,
  formatTimecode,
} from '../services/transcriptGraphics/mediaTranscriber';
import {
  analyzeScriptureVisuals,
  compileScriptureImagePrompt,
} from '../services/transcriptGraphics/scriptureImagery';
import {
  DEFAULT_CRITERIA_RULES,
  SAMPLE_SERMON_TRANSCRIPT,
  extractGraphicsFromTranscript,
} from '../services/transcriptGraphics/criteriaEngine';
import {
  graphicsToEdl,
  graphicFileName,
  STAGE_LOWER_THIRD_STYLES,
} from '../services/transcriptGraphics/graphicRenderer';
import {
  canRecordLiveFeed,
  LiveFeedPermissionError,
  type LiveFeedDescriptor,
  type LiveFeedRecordActor,
} from '../services/productionWorkflow/liveFeedPermissions';
import {
  collectStageProjectAssets,
  buildFabulaWorkflowPlan,
} from '../services/productionWorkflow/fabulaWorkflowBridge';
import type { CriteriaRule, GraphicCueItem, TranscriptDocument } from '../services/transcriptGraphics/types';

describe('Cue Graphics — Long-form Audio/Video Transcription Helpers', () => {
  it('downsamples stereo/high-rate PCM cleanly to 16 kHz mono and detects silence', () => {
    const sampleRate = 48000;
    const durationSec = 1;
    const left = new Float32Array(sampleRate * durationSec);
    const right = new Float32Array(sampleRate * durationSec);
    for (let i = 0; i < left.length; i++) {
      left[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.5;
      right[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.5;
    }

    const mono16k = downsampleTo16kMono([left, right], sampleRate);
    assert.equal(mono16k.length, 16000);
    assert.equal(isSilentPcm(mono16k), false);

    const silent = new Float32Array(16000);
    assert.equal(isSilentPcm(silent), true);
  });

  it('stitches overlapping 28-second chunks without duplicating boundary words', () => {
    const stitched = stitchTranscriptChunks([
      {
        offsetSec: 0,
        segments: [
          {
            startSec: 0,
            endSec: 28,
            text: 'Welcome church please open your Bibles with me to John chapter 3',
          },
        ],
      },
      {
        offsetSec: 26,
        segments: [
          {
            startSec: 26,
            endSec: 54,
            text: 'to John chapter 3 verse 16 for God so loved the world',
          },
        ],
      },
      {
        offsetSec: 52,
        segments: [
          {
            startSec: 52,
            endSec: 80,
            text: 'loved the world that he gave his only begotten Son',
          },
        ],
      },
    ]);

    assert.equal(stitched.length, 3);
    assert.ok(stitched[0].text.includes('John chapter 3'));
    assert.ok(!stitched[1].text.toLowerCase().startsWith('to john chapter 3'));
    assert.ok(stitched[1].text.includes('verse 16'));
    assert.ok(!stitched[2].text.toLowerCase().startsWith('loved the world'));
    assert.equal(stitched[0].startSec, 0);
    assert.equal(stitched[2].endSec, 80);
  });

  it('round-trips SRT and WebVTT subtitles accurately with timecode formatting', () => {
    assert.equal(formatTimecode(0), '00:00');
    assert.equal(formatTimecode(125), '02:05');
    assert.equal(formatTimecode(3665), '01:01:05');

    const srt = segmentsToSrt([
      { id: '1', startSec: 1.5, endSec: 5.25, text: 'Let us read Psalm 23 verse 1.' },
      { id: '2', startSec: 6.0, endSec: 11.0, text: 'The Lord is my shepherd.' },
    ]);
    assert.ok(srt.includes('00:00:01,500 --> 00:00:05,250'));

    const parsed = parseSrtOrVtt(srt);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].text, 'Let us read Psalm 23 verse 1.');
    assert.ok(Math.abs(parsed[0].startSec - 1.5) < 0.01);

    const vtt = `WEBVTT\n\n00:01:02.500 --> 00:01:07.000\nOpen to Romans 8:28.\n`;
    const parsedVtt = parseSrtOrVtt(vtt);
    assert.equal(parsedVtt.length, 1);
    assert.equal(parsedVtt[0].startSec, 62.5);
    assert.equal(parsedVtt[0].text, 'Open to Romans 8:28.');
  });
});

describe('Cue Graphics — Content-Driven Scripture Imagery', () => {
  it('selects content-matched scenic moods and no-text prompts from verse imagery', () => {
    const psalm23 = analyzeScriptureVisuals('Psalm 23:1-2', 'The Lord is my shepherd; He leadeth me beside the still waters and green pastures.');
    assert.equal(psalm23.mood, 'still-waters');

    const isaiah40 = analyzeScriptureVisuals('Isaiah 40:31', 'They shall mount up with wings as eagles above the mountain peak.');
    assert.equal(isaiah40.mood, 'mountain-eagles');

    const psalm119 = analyzeScriptureVisuals('Psalm 119:105', 'Thy word is a lamp unto my feet, and a light unto my path.');
    assert.equal(psalm119.mood, 'lantern-path');

    const gen1 = analyzeScriptureVisuals('Genesis 1:1', 'He created the heavens, stars, and universe in the beginning.');
    assert.equal(gen1.mood, 'starry-cosmos');

    const prompt = compileScriptureImagePrompt(
      'Psalm 23:1-2',
      'He maketh me to lie down in green pastures: he leadeth me beside the still waters.',
      'painterly-sacred',
    );
    assert.ok(prompt.toLowerCase().includes('no text'));
    assert.ok(prompt.length > 60);
  });
});

describe('Cue Graphics — Criteria Extraction (Default Scripture + Custom Rules)', () => {
  it('defaults to Scripture rule enabled and produces paired Full Page Verse + Address-Only Lower Third', async () => {
    const defaultScripture = DEFAULT_CRITERIA_RULES.find((r) => r.kind === 'scripture');
    assert.ok(defaultScripture);
    assert.equal(defaultScripture.enabled, true);
    assert.equal(defaultScripture.outputMode, 'both');
    assert.equal(defaultScripture.lowerThirdAddressOnly, true);

    const items = await extractGraphicsFromTranscript(SAMPLE_SERMON_TRANSCRIPT.segments, DEFAULT_CRITERIA_RULES);

    const fullPages = items.filter((g) => g.kind === 'full-page' && g.ruleKind === 'scripture');
    const lowerThirds = items.filter((g) => g.kind === 'lower-third' && g.ruleKind === 'scripture');

    assert.ok(fullPages.length >= 3, `Expected >= 3 scripture full pages, got ${fullPages.length}`);
    assert.equal(lowerThirds.length, fullPages.length, 'Every scripture should produce a paired address-only lower third');

    // Verify full-page carries verse body + address, while lower-third is strictly Address-Only + transparent!
    for (const lt of lowerThirds) {
      assert.equal(lt.addressOnly, true);
      assert.equal(lt.transparentBackground, true);
      assert.ok(lt.reference && lt.reference.length > 0);
      assert.equal(lt.headline, lt.reference);
      assert.equal(lt.renderer, 'stage-address-lt');
    }

    // Verify detected references across the sample sermon
    const refs = fullPages.map((g) => g.reference.toLowerCase());
    assert.ok(refs.some((r) => r.includes('john 3:16')), `Missing John 3:16 in ${refs.join(', ')}`);
    assert.ok(refs.some((r) => r.includes('psalms 23:1')), `Missing Psalms 23:1 in ${refs.join(', ')}`);
    assert.ok(refs.some((r) => r.includes('isaiah 40:31')), `Missing Isaiah 40:31 in ${refs.join(', ')}`);
    assert.ok(refs.some((r) => r.includes('romans 8:28')), `Missing Romans 8:28 in ${refs.join(', ')}`);

    // Verify contextual follow-up ("verse 17" right after John 3:16) resolves to John 3:17
    const followUp = await extractGraphicsFromTranscript(
      [
        { id: 'c1', startSec: 1, endSec: 8, text: 'Let us read John 3:16 together.' },
        { id: 'c2', startSec: 10, endSec: 18, text: 'And look right below it at verse 17.' },
      ],
      DEFAULT_CRITERIA_RULES,
    );
    const followUpRefs = followUp.filter((g) => g.kind === 'full-page').map((g) => g.reference.toLowerCase());
    assert.ok(followUpRefs.some((r) => r.includes('john 3:17')), `Expected contextual John 3:17 in ${followUpRefs.join(', ')}`);

    // Verify Stage lower-third styles and EDL/filename helpers
    assert.ok(STAGE_LOWER_THIRD_STYLES.length >= 5);
    const edl = graphicsToEdl(items, 'Sunday Service');
    assert.ok(edl.includes('TITLE: SUNDAY SERVICE'));
    assert.ok(edl.includes('FROM CLIP NAME:'));
    assert.ok(graphicFileName(lowerThirds[0], 0).endsWith('.png'));
    assert.ok(graphicFileName(lowerThirds[0], 0).includes('_LT_'));
    assert.ok(graphicFileName(fullPages[0], 0).includes('_FP_'));
  });

  it('supports optional Point, Quote, Speaker, and Regex criteria rules', async () => {
    const customDoc: TranscriptDocument = {
      sourceName: 'Keynote.mp4',
      sourceKind: 'video',
      durationSec: 120,
      engine: 'manual',
      fullText: '',
      segments: [
        { id: 's1', startSec: 5, endSec: 14, text: 'Point 1: Faith moves mountains when we act with courage.' },
        { id: 's2', startSec: 25, endSec: 34, text: 'Remember this: grace meets you where your strength ends.' },
        { id: 's3', startSec: 45, endSec: 54, text: 'Please welcome Pastor Elena Rivera to the stage.' },
        { id: 's4', startSec: 65, endSec: 74, text: 'Our launch promo code is GRACE2026 for free registration.' },
      ],
    };

    const rules: CriteriaRule[] = [
      ...DEFAULT_CRITERIA_RULES.map((r) => ({
        ...r,
        enabled: ['rule_points', 'rule_quotes', 'rule_speakers'].includes(r.id),
      })),
      {
        id: 'rule_promo',
        name: 'Promo Codes',
        kind: 'regex',
        enabled: true,
        outputMode: 'lower-third',
        description: 'Extract promo codes',
        regex: 'promo code is ([A-Z0-9]+)',
        fullPageRenderer: 'stage-slide',
        fullPageLayoutId: 'big-quote',
        fullPageThemeId: 'midnight-gold',
        lowerThirdRenderer: 'stage-address-lt',
        lowerThirdStyleId: 'stage-gold-bar',
        lowerThirdAddressOnly: false,
        showTranslationInLowerThird: false,
        accent: '#00DAF3',
        translation: 'KJV',
        versesPerGraphic: 1,
        defaultImageMode: 'template',
      },
    ];

    const cues = await extractGraphicsFromTranscript(customDoc.segments, rules);
    assert.ok(cues.some((c) => c.ruleKind === 'point'), 'Expected Point graphic');
    assert.ok(cues.some((c) => c.ruleKind === 'quote'), 'Expected Quote graphic');
    assert.ok(cues.some((c) => c.ruleKind === 'speaker' && c.kind === 'lower-third'), 'Expected Speaker lower third');
    assert.ok(cues.some((c) => c.ruleId === 'rule_promo' && c.transparentBackground === true), 'Expected Regex lower third');
  });
});

describe('Live Stream Feed Recording Permissions — Strict Enforcement', () => {
  const ownReelloFeed: LiveFeedDescriptor = {
    id: 'reello_own_1',
    title: 'My Reello Live',
    origin: 'reello',
    ownerId: 'user_alice',
    isLive: true,
  };

  const otherUserTvFeed: LiveFeedDescriptor = {
    id: 'tv_bob_1',
    title: 'Bob Plajah TV Channel',
    origin: 'plajah-tv',
    ownerId: 'user_bob',
    channelNumber: 142,
    isLive: true,
  };

  const orgMainFeed: LiveFeedDescriptor = {
    id: 'org_feed_1',
    title: 'Grace Church Main Broadcast',
    origin: 'plajah-tv',
    ownerId: 'org_account_uid',
    orgId: 'org_grace',
    orgName: 'Grace Church',
    isLive: true,
  };

  const orgYouthDeptFeed: LiveFeedDescriptor = {
    id: 'org_dept_youth',
    title: 'Grace Youth Live',
    origin: 'reello',
    ownerId: 'org_account_uid',
    orgId: 'org_grace',
    orgName: 'Grace Church',
    departmentId: 'dept_youth',
    isLive: true,
  };

  const groupFeed: LiveFeedDescriptor = {
    id: 'group_feed_1',
    title: 'Filmmakers Guild Stream',
    origin: 'user-account',
    ownerId: 'user_charlie',
    groupId: 'club_film',
    groupName: 'Filmmakers Guild',
    isLive: true,
  };

  it('denies unauthenticated actors unconditionally', () => {
    const v = canRecordLiveFeed({ uid: null }, ownReelloFeed);
    assert.equal(v.allowed, false);
    assert.equal(v.scope, 'denied');
  });

  it('allows recording own Account, own Reello, and own Plajah TV feeds, but denies other users', () => {
    const alice: LiveFeedRecordActor = { uid: 'user_alice' };

    const ownOk = canRecordLiveFeed(alice, ownReelloFeed);
    assert.equal(ownOk.allowed, true);
    assert.equal(ownOk.scope, 'own-account');

    const ownTvOk = canRecordLiveFeed(alice, {
      ...otherUserTvFeed,
      id: 'tv_alice',
      ownerId: 'user_alice',
    });
    assert.equal(ownTvOk.allowed, true);
    assert.equal(ownTvOk.scope, 'own-account');

    const otherDenied = canRecordLiveFeed(alice, otherUserTvFeed);
    assert.equal(otherDenied.allowed, false);
    assert.equal(otherDenied.scope, 'denied');
  });

  it('enforces Organization membership, content/broadcast role, and department scope', () => {
    const org = {
      id: 'org_grace',
      name: 'Grace Church',
      creatorId: 'user_pastor',
      admins: ['user_admin'],
      itAdminUids: ['user_it'],
      ministries: [
        { id: 'dept_youth', name: 'Youth', headUids: ['user_youth_lead'] },
        { id: 'dept_worship', name: 'Worship', headUids: ['user_worship_lead'] },
      ],
    };

    // 1. Non-member -> DENIED
    const outsider: LiveFeedRecordActor = { uid: 'user_outsider', organizations: [], memberships: [] };
    assert.equal(canRecordLiveFeed(outsider, orgMainFeed).allowed, false);

    // 2. Plain MEMBER without MANAGE_CONTENT / POST_AS_ORG -> DENIED
    const plainMember: LiveFeedRecordActor = {
      uid: 'user_member',
      organizations: [org],
      memberships: [
        {
          id: 'm1',
          orgId: 'org_grace',
          userId: 'user_member',
          role: 'MEMBER',
          status: 'ACTIVE',
          joinedAt: Date.now(),
        } as any,
      ],
    };
    assert.equal(canRecordLiveFeed(plainMember, orgMainFeed).allowed, false);

    // 3. Org STAFF with broadcast permission -> ALLOWED for main feed
    const staffActor: LiveFeedRecordActor = {
      uid: 'user_staff',
      organizations: [org],
      memberships: [
        {
          id: 'm2',
          orgId: 'org_grace',
          userId: 'user_staff',
          role: 'STAFF',
          status: 'ACTIVE',
          joinedAt: Date.now(),
        } as any,
      ],
    };
    const staffVerdict = canRecordLiveFeed(staffActor, orgMainFeed);
    assert.equal(staffVerdict.allowed, true);
    assert.equal(staffVerdict.scope, 'org');

    // 4. Org Owner -> ALLOWED for both main and department feeds
    const ownerActor: LiveFeedRecordActor = {
      uid: 'user_pastor',
      organizations: [org],
      memberships: [],
    };
    assert.equal(canRecordLiveFeed(ownerActor, orgMainFeed).allowed, true);
    assert.equal(canRecordLiveFeed(ownerActor, orgYouthDeptFeed).allowed, true);

    // 5. Department-scoped check: member assigned ONLY to worship dept cannot record youth dept feed
    const wrongDeptStaff: LiveFeedRecordActor = {
      uid: 'user_worship_staff',
      organizations: [org],
      memberships: [
        {
          id: 'm3',
          orgId: 'org_grace',
          userId: 'user_worship_staff',
          role: 'STAFF',
          status: 'ACTIVE',
          ministryIds: ['dept_worship'],
          joinedAt: Date.now(),
        } as any,
      ],
    };
    assert.equal(canRecordLiveFeed(wrongDeptStaff, orgYouthDeptFeed).allowed, false);

    // 6. Member assigned to youth dept with content role -> ALLOWED
    const rightDeptStaff: LiveFeedRecordActor = {
      uid: 'user_youth_staff',
      organizations: [org],
      memberships: [
        {
          id: 'm4',
          orgId: 'org_grace',
          userId: 'user_youth_staff',
          role: 'STAFF',
          status: 'ACTIVE',
          ministryIds: ['dept_youth'],
          joinedAt: Date.now(),
        } as any,
      ],
    };
    const deptOk = canRecordLiveFeed(rightDeptStaff, orgYouthDeptFeed);
    assert.equal(deptOk.allowed, true);
    assert.equal(deptOk.scope, 'org-department');
  });

  it('enforces Group / Club membership and recording permissions', () => {
    const baseClub = {
      id: 'club_film',
      name: 'Filmmakers Guild',
      creatorId: 'user_charlie',
      admins: ['user_admin_g'],
      moderatorUids: ['user_mod_g'],
      memberUids: ['user_charlie', 'user_admin_g', 'user_mod_g', 'user_plain_g', 'user_allowed_g'],
      recordAllowedUids: ['user_allowed_g'],
      allowMemberRecording: false,
    };

    // Non-member -> DENIED
    assert.equal(canRecordLiveFeed({ uid: 'user_stranger', groups: [] }, groupFeed).allowed, false);

    // Plain member when allowMemberRecording is false -> DENIED
    assert.equal(canRecordLiveFeed({ uid: 'user_plain_g', groups: [baseClub] }, groupFeed).allowed, false);

    // Admin / Moderator / Explicit allowlisted member -> ALLOWED
    assert.equal(canRecordLiveFeed({ uid: 'user_admin_g', groups: [baseClub] }, groupFeed).allowed, true);
    assert.equal(canRecordLiveFeed({ uid: 'user_mod_g', groups: [baseClub] }, groupFeed).allowed, true);
    assert.equal(canRecordLiveFeed({ uid: 'user_allowed_g', groups: [baseClub] }, groupFeed).allowed, true);

    // Plain member when allowMemberRecording is true -> ALLOWED
    const openClub = { ...baseClub, allowMemberRecording: true };
    const openVerdict = canRecordLiveFeed({ uid: 'user_plain_g', groups: [openClub] }, groupFeed);
    assert.equal(openVerdict.allowed, true);
    assert.equal(openVerdict.scope, 'group');
  });
});

describe('Stage → Fabula Project & Edit Workflow Bridge', () => {
  it('collects Stage project assets, builds structured Media Bins, jumpstarts a multitrack Edit, and blocks unauthorized feeds', () => {
    const fakeStageProject: any = {
      id: 'proj_sunday',
      name: 'Sunday Service',
      savedAssets: [
        { id: 'sa1', name: 'Motion Loop Gold', kind: 'video', url: 'https://cdn.example/loop.mp4', duration: 30 },
        { id: 'sa2', name: 'Welcome Pad', kind: 'audio', url: 'https://cdn.example/pad.mp3', duration: 120 },
      ],
      shows: [
        {
          id: 'show_1',
          title: 'Opening Worship',
          slides: [
            {
              id: 'sl_1',
              label: 'Title Slide',
              layers: [
                { slot: 'background', content: { kind: 'VIDEO', src: 'https://cdn.example/loop.mp4' } },
                { slot: 'media', content: { kind: 'IMAGE', src: 'https://cdn.example/banner.png' } },
              ],
            },
          ],
        },
      ],
    };

    const collected = collectStageProjectAssets(fakeStageProject);
    // Deduplicates loop.mp4 across savedAssets + slides -> 3 distinct assets
    assert.equal(collected.length, 3);

    const actor: LiveFeedRecordActor = { uid: 'user_alice' };
    const ownFeed: LiveFeedDescriptor = {
      id: 'feed_own_reello',
      title: 'Alice Reello Stream',
      origin: 'reello',
      ownerId: 'user_alice',
      hlsUrl: 'https://stream.example/alice.m3u8',
      isLive: true,
    };

    const sampleLtCue: GraphicCueItem = {
      id: 'g1',
      groupId: 'grp_1',
      ruleId: 'rule_scripture',
      ruleKind: 'scripture',
      kind: 'lower-third',
      startSec: 12,
      endSec: 20,
      matchedSnippet: 'John 3:16',
      headline: 'John 3:16',
      body: '',
      reference: 'John 3:16',
      translation: 'KJV',
      kicker: 'SCRIPTURE',
      subtitle: 'KJV',
      addressOnly: true,
      showTranslationInLowerThird: false,
      position: 'bottom-left',
      renderer: 'stage-address-lt',
      layoutId: 'stage-gold-bar',
      themeId: 'midnight-gold',
      accent: '#D4AF37',
      refScale: 1,
      transparentBackground: true,
      trimToBounds: false,
      imageMode: 'template',
      imagePrompt: '',
      imageMood: 'sanctuary-arch',
      imageStyle: 'painterly-sacred',
      imageScrimOpacity: 0.45,
      selected: true,
    };

    const plan = buildFabulaWorkflowPlan({
      title: 'Sunday Service Edit',
      stageAssets: collected,
      actor,
      liveFeeds: [ownFeed],
      isoTracks: [
        {
          sourceId: 'cam_2',
          label: 'Switcher ISO · Cam 2',
          kind: 'ndi',
          durationSec: 60,
          bytes: 2048,
          blob: new Blob([new Uint8Array([9, 10, 11])], { type: 'video/webm' }),
        },
      ],
      multiCorderTracks: [
        {
          id: 'stage:secondary-bus',
          label: 'Stage Secondary Record Bus (Mix)',
          kind: 'secondary-bus-mix',
          mime: 'video/webm',
          bytes: 1024,
          durationSec: 60,
          startedAt: Date.now() - 60000,
          active: false,
          blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'video/webm' }),
        },
        {
          id: 'stage:clean:cam1',
          label: 'Clean Feed · Camera 1',
          kind: 'clean-feed',
          mime: 'video/webm',
          bytes: 1024,
          durationSec: 60,
          startedAt: Date.now() - 60000,
          active: false,
          blob: new Blob([new Uint8Array([4, 5, 6])], { type: 'video/webm' }),
        },
        {
          id: 'stage:audio-master',
          label: 'Stage Master Audio',
          kind: 'audio-mix',
          mime: 'audio/webm',
          bytes: 512,
          durationSec: 60,
          startedAt: Date.now() - 60000,
          active: false,
          blob: new Blob([new Uint8Array([7, 8])], { type: 'audio/webm' }),
        },
      ],
      transcript: SAMPLE_SERMON_TRANSCRIPT,
      renderedGraphics: [
        {
          item: sampleLtCue,
          filename: '001_00-12_lower-third_john-3-16.png',
          blob: new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }),
          hasAlpha: true,
        },
      ],
    });

    assert.equal(plan.stageAssetCount, 3);
    assert.equal(plan.recordingCount, 4);
    assert.equal(plan.graphicCount, 1);
    assert.equal(plan.authorizedLiveFeeds.length, 1);
    assert.ok(plan.clips.some((c) => c.trackId === 'v1'), 'Expected V1 Program Mix clip');
    assert.ok(plan.clips.some((c) => c.trackId === 'v2'), 'Expected V2 Clean Feed / ISO clip');
    assert.ok(plan.clips.some((c) => c.trackId === 'v3' && c.start === 12), 'Expected V3 timecoded Alpha PNG clip at 12s');
    assert.ok(plan.clips.some((c) => c.trackId === 'a1'), 'Expected A1 Master Audio clip');
    assert.ok(plan.mediaPool.some((m) => m.bin === 'Live Stream Feeds'));
    assert.ok(plan.mediaPool.some((m) => m.bin === 'Stage · Project Assets'));
    assert.ok(plan.mediaPool.some((m) => m.bin === 'Graphics · Lower Thirds (Alpha)'));

    // Unauthorized live stream feed MUST throw LiveFeedPermissionError!
    assert.throws(
      () =>
        buildFabulaWorkflowPlan({
          title: 'Unauthorized Attempt',
          stageAssets: [],
          multiCorderTracks: [],
          isoTracks: [],
          renderedGraphics: [],
          actor,
          liveFeeds: [
            {
              id: 'stolen_feed',
              title: 'Someone Elses Stream',
              origin: 'reello',
              ownerId: 'user_bob',
              isLive: true,
            },
          ],
        }),
      LiveFeedPermissionError,
    );
  });
});
