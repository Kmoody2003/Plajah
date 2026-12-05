"""Build MEKA factory kits from open-licensed multi-sampled drum libraries.

For every pad: discover the takes (velocity layer x round robin x mic), mix the mics of one take
into a single one-shot (close mics centred, stereo room/overheads kept wide), trim the pre-roll
and the dead tail, keep the natural level differences between velocity layers, write FLAC named
by its sha256 (MEKA's content address) and a manifest.json the TS generator reads.

usage: python -E -P build_kits.py <kit-id|all> [--dry]
"""
import glob, hashlib, io, json, os, re, sys
import numpy as np
import soundfile as sf

DL = 'D:/plajah-tmp/drumkits'
OUT = 'D:/plajah-tmp/meka-kits/out'
FILES = f'{OUT}/files'

COL = {'kick': '#FF8C00', 'snare': '#00DAF3', 'hat': '#F5F0FA', 'tom': '#FFB86B', 'cym': '#E8E2A8', 'perc': '#D0BCFF'}
# Level each category sits at after per-pad peak normalisation (a peak-normalised hat is far louder than a kit hat).
CAT_DB = {'kick': 0.0, 'snare': -1.0, 'hat': -7.0, 'tom': -2.5, 'cym': -8.0, 'perc': -6.0}
MAXLEN = {'kick': 1.4, 'snare': 1.6, 'hat': 0.9, 'tom': 2.2, 'cym': 4.5, 'perc': 1.4}
VEL_SPLITS = {1: [127], 2: [84, 127], 3: [52, 98, 127], 4: [40, 76, 106, 127]}


def src(dir_, regex, gain=1.0, pan=0.0):
    """One mic of a piece: files in DIR matching REGEX with named groups vl and rr."""
    return {'dir': dir_, 're': re.compile(regex, re.I), 'gain': gain, 'pan': pan}


def pad(name, cat, sources, *, choke=0, layers=3, rr=2, maxlen=None, db=0.0, p=0.0):
    return {'name': name, 'cat': cat, 'sources': sources, 'choke': choke, 'layers': layers, 'rr': rr,
            'maxlen': maxlen or MAXLEN[cat], 'db': db, 'pan': p}


# ── Karoryfer layout: Samples/<piece>/<base>_vlN_rrN[_mic].wav, room in Samples/wet/<piece>/ ──
def kar(root, piece, base, mics=None, wet=0.5, wet_mics=None):
    mics = mics or {'': 1.0}
    out = []
    for mic, g in mics.items():
        suf = f'_{mic}' if mic else ''
        out.append(src(f'{root}/{piece}', rf'^{base}_vl(?P<vl>\d+)_rr(?P<rr>\d+){suf}\.wav$', g))
    if wet:
        for mic, g in (wet_mics or mics).items():
            suf = f'_{mic}' if mic else ''
            out.append(src(f'{root}/wet/{piece}', rf'^{base}_vl(?P<vl>\d+)_rr(?P<rr>\d+){suf}\.wav$', g * wet))
    return out


SW = f'{DL}/swirly-drums/src/Samples'
GG = f'{DL}/gogodze-phu-ii/src/Gogodze_Phu_vol_II/Samples'


def gog(code, own=None, others=0.6):
    """Gogodze: one folder per mic, files <code>_vlN_rrN.wav. Close mics centred, OH right, side left."""
    mics = [('kick_mic', 0.0), ('snare_mic', 0.0), ('front_mic', 0.0), ('oh_mic', 0.85), ('side_mic', -0.85)]
    out = []
    for m, pan in mics:
        g = 1.0 if (own is None or m == own or m in ('oh_mic', 'side_mic', 'front_mic')) else others
        out.append(src(f'{GG}/{m}', rf'^{code}_vl(?P<vl>\d+)_rr(?P<rr>\d+)\.wav$', g, pan))
    return out

UR = f'{DL}/unruly-drums/src/Samples'
FS = f'{DL}/frankensnare/src/Samples'


def ur(piece, base, mics):
    """Unruly: <piece>/<mic>/rrN/<base>_vlN_rrN.flac. MICS = {mic: (gain, pan)}."""
    return [src(f'{UR}/{piece}/{m}/rr*', rf'^{base}_vl(?P<vl>\d+)_rr(?P<rr>\d+)\.(?:flac|wav)$', g, pn) for m, (g, pn) in mics.items()]


UR_KICK = {'in': (1.0, 0), 'out': (0.75, 0), 'oh': (0.45, 0)}
UR_SN = {'top': (1.0, 0), 'btm': (0.4, 0), 'ohl': (0.45, -0.8), 'ohr': (0.45, 0.8)}
UR_TOM = {'top': (1.0, 0), 'ohl': (0.45, -0.8), 'ohr': (0.45, 0.8)}
UR_HAT = {'cl': (1.0, 0), 'ohl': (0.4, -0.8), 'ohr': (0.4, 0.8)}
UR_CYM = {'cl': (1.0, 0), 'oh': (0.6, 0)}


def fr(folder, code):
    """Frankensnare: <folder>/<top|btm|oh>/<code>_vlN_rrN.wav."""
    return [src(f'{FS}/{folder}/{m}', rf'^{code}_vl(?P<vl>\d+)_rr(?P<rr>\d+)\.(?:flac|wav)$', g)
            for m, g in (('top', 1.0), ('btm', 0.4), ('oh', 0.5))]


BR = f'{DL}/big-rusty-drums/src/Samples'


def br(piece, artic, base, mics):
    """Big Rusty: <piece>/<articulation>/<mic>/<base>_vlN_rrN.flac. MICS = {mic: gain} (oh is stereo)."""
    return [src(f'{BR}/{piece}/{artic}/{m}', rf'^{base}_vl(?P<vl>\d+)_rr(?P<rr>\d+)\.(?:flac|wav)$', g) for m, g in mics.items()]


BR_KICK = {'kick': 1.0, 'sn': 0.25, 'oh': 0.5}
BR_SN = {'top': 1.0, 'btm': 0.4, 'oh': 0.5}
BR_TOM = {'cl': 1.0, 'oh': 0.5, 'sn': 0.2}
BR_CL = {'cl': 1.0, 'oh': 0.5}

ND = f'{DL}/naked-drums/src/WilkinsonAudio.NakedDrums-master/Wilkinson Audio/Naked Drums'
RR_WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']


def _nd_defines(path):
    d = {}
    for m in re.finditer(r'#define\s+\$(\w+)\s+(\S+)', open(path, encoding='utf-8', errors='replace').read()):
        d[m.group(1)] = m.group(2)
    return d


def nd_map(group, key):
    """Naked Drums: find the first <group> for KEY in Data/group/<group>.txt, decode its file + region
    includes into {(vel, rr): path}. Code index = (rr-1) * layers + vel (region/vN.txt layout)."""
    txt = open(f'{ND}/Data/group/{group}.txt', encoding='utf-8', errors='replace').read()
    for block in txt.split('<group>')[1:]:
        if re.search(rf'key=\$KEY_{key}\b', block):
            fid = re.search(r'file/(\w+)\.txt', block).group(1)
            n = int(re.search(r'region/v(\d)\.txt', block).group(1))
            break
    else:
        raise SystemExit(f'naked: no key {key} in {group}')
    d = _nd_defines(f'{ND}/Data/file/{fid}.txt')
    out = {}
    for rr in range(1, 11):
        for v in range(1, n + 1):
            code = d.get(f'CODE_{(rr - 1) * n + v:02d}')
            if not code: continue
            f = f"{ND}/Samples/{d['MIC']}_{d['ART']}_{d[f'VEL{v}']}_{RR_WORDS[rr - 1]}-{code}.flac"
            if os.path.exists(f): out[(v, rr)] = f
    return out


def nd(key, mics):
    """MICS = [(group-file, gain)]: close mic(s) first, then overheads / rooms."""
    return [{'map': nd_map(g, key), 'dir': f'{ND}/{g}', 'gain': gn, 'pan': 0.0} for g, gn in mics]


def ndt(n):
    return nd(f'TOM{n}', [(f'tom{n}_di', 1.0), (f'tom{n}_oh', 0.55), (f'tom{n}_cr', 0.4)])


def ndc(name, key):
    return nd(key, [(f'{name}_oh', 1.0), (f'{name}_cr', 0.5)])


def ndh(key):
    return nd(f'HH_{key}', [('hats_di', 1.0), ('hats_oh', 0.5), ('hats_cr', 0.35)])

DRS = f'{DL}/drskit/src/DrumGizmo.DRSKit-master/DrumGizmo/DRSKit'


def drs_map(instr, mic):
    """DRSKit: Data/region/<instr>.txt lists regions per velocity band ($v8Nl) with seq_position;
    sample = Samples/<instr>/<n>-<instr>-<mic>.flac. Layers are numbered by velocity band."""
    txt = open(f'{DRS}/Data/region/{instr}.txt', encoding='utf-8', errors='replace').read()
    out = {}
    for m in re.finditer(r'lovel=\$v\d(\d)l.*?sample=\$instr/(\d+)-\$instr-\$mic\.\$ext.*?seq_position=(\d+)', txt):
        f = f'{DRS}/Samples/{instr}/{m.group(2)}-{instr}-{mic}.flac'
        if os.path.exists(f): out[(int(m.group(1)), int(m.group(3)))] = f
    return out


def drs(instr, close):
    """CLOSE = [(mic, gain)] centred; then the overhead pair and the room pair, panned wide."""
    mics = [(m, g, 0.0) for m, g in close] + [('OHL', 0.55, -0.8), ('OHR', 0.55, 0.8), ('AmbL', 0.35, -0.9), ('AmbR', 0.35, 0.9)]
    return [{'map': drs_map(instr, m), 'dir': f'{DRS}/{instr}/{m}', 'gain': g, 'pan': pn} for m, g, pn in mics]


def drs_cym(instr, close=()):
    mics = [(m, g, 0.0) for m, g in close] + [('OHL', 1.0, -0.8), ('OHR', 1.0, 0.8), ('AmbL', 0.4, -0.9), ('AmbR', 0.4, 0.9)]
    return [{'map': drs_map(instr, m), 'dir': f'{DRS}/{instr}/{m}', 'gain': g, 'pan': pn} for m, g, pn in mics]

KITS = {
    'swirly': {
        'name': 'Swirly Kit', 'library': 'Karoryfer Swirly Drums', 'license': 'CC0-1.0', 'color': '#00DAF3',
        'blurb': 'Warm, roomy acoustic kit: marching kick, deep snare, dark cymbals.',
        'credit': 'Swirly Drums by Karoryfer Lecolds (CC0)',
        'pads': [
            pad('Kick', 'kick', kar(SW, 'marching_kick', 'marching_kick', {'beater': 1.0, 'reso': 0.7}, wet_mics={'reso': 0.8}), layers=4, rr=3),
            pad('Kick Buzz', 'kick', kar(SW, 'kick_buzz', 'buzz_kick_with_snare_buzz')),
            pad('Snare', 'snare', kar(SW, 'snare_main', 'snare_hit', {'top': 1.0, 'btm': 0.45}), layers=4, rr=3),
            pad('Snare Edge', 'snare', kar(SW, 'snare_edge', 'snare_edge', {'top': 1.0, 'btm': 0.45})),
            pad('Closed Hat', 'hat', kar(SW, 'hat_closed', 'hh_closed'), choke=1, layers=4, rr=3, maxlen=0.6),
            pad('Pedal Hat', 'hat', kar(SW, 'hat_foot', 'hh_foot'), choke=1, maxlen=0.6),
            pad('Half Hat', 'hat', kar(SW, 'hat_half', 'hh_half'), choke=1, maxlen=1.4),
            pad('Open Hat', 'hat', kar(SW, 'hat_open', 'hh_open'), choke=1, maxlen=2.6),
            pad('Tom Hi', 'tom', kar(SW, 'tom_mhi', 'tom_mhi'), p=0.25),
            pad('Tom Mid', 'tom', kar(SW, 'tom_mlow', 'tom_mlow'), p=0.05),
            pad('Floor Tom', 'tom', kar(SW, 'tom_floor', 'tom_floor'), p=-0.25),
            pad('Crash', 'cym', kar(SW, 'crash', 'crash', wet=0.6), p=0.3),
            pad('Ride', 'cym', kar(SW, 'ride', 'ride', wet=0.6), layers=3, rr=3, p=-0.3, maxlen=4.0),
            pad('Splash', 'cym', kar(SW, 'splash', 'splash', wet=0.6), p=0.4, maxlen=2.4),
            pad('China', 'cym', kar(SW, 'china', 'china', wet=0.6), p=-0.4),
            pad('Cowbell', 'perc', kar(SW, 'cowbell', 'cowbell'), maxlen=1.0),
        ],
    },
    'gogodze': {
        'name': 'Gogodze 73', 'library': 'Karoryfer Gogodze Phu Vol II', 'license': 'CC0-1.0', 'color': '#FFB86B',
        'blurb': 'Dry early-70s kit: tight kick, papery snare, small toms, many hat sounds.',
        'credit': 'Gogodze Phu Vol II by Karoryfer Lecolds (CC0)',
        'pads': [
            pad('Kick', 'kick', gog('ks', own='kick_mic'), layers=4, rr=3),
            None,
            pad('Snare', 'snare', gog('sc'), layers=4, rr=3),
            pad('Snare Edge', 'snare', gog('se')),
            pad('Closed Hat', 'hat', gog('hc'), choke=1, layers=3, rr=3, maxlen=0.6),
            pad('Pedal Hat', 'hat', gog('hf'), choke=1, maxlen=0.6),
            pad('Loose Hat', 'hat', gog('hl'), choke=1, maxlen=1.2),
            pad('Open Hat', 'hat', gog('ho'), choke=1, maxlen=2.4),
            pad('Tom Hi', 'tom', gog('th')),
            pad('Tom Mid', 'tom', gog('tm')),
            pad('Tom Low', 'tom', gog('tl')),
            pad('Hat Tip', 'hat', gog('ht'), choke=1, maxlen=0.6),
            pad('Hat Half', 'hat', gog('hh'), choke=1, maxlen=1.2),
            pad('Side Stick', 'snare', gog('ss'), maxlen=0.8),
            None,
            None,
        ],
    },
    'unruly': {
        'name': 'Unruly Kit', 'library': 'Karoryfer Unruly Drums', 'license': 'CC0-1.0', 'color': '#FF8C00',
        'blurb': 'Big open rock kit: 20" kick, three snares, snares-off toms, washy cymbals.',
        'credit': 'Unruly Drums by Karoryfer Lecolds (CC0)',
        'pads': [
            pad('Kick', 'kick', ur('k20', 'kick_clean', UR_KICK), layers=4, rr=3),
            pad('Kick Dirty', 'kick', ur('k20', 'kick_dirty', UR_KICK)),
            pad('Snare', 'snare', ur('s14', 's14_center', UR_SN), layers=4, rr=3),
            pad('Rimshot', 'snare', ur('s14', 's14_rimshot', UR_SN)),
            pad('Closed Hat', 'hat', ur('h14', 'hh_closed_tip', UR_HAT), choke=1, layers=3, rr=3, maxlen=0.6),
            pad('Foot Hat', 'hat', ur('h14', 'hh_footchik', UR_HAT), choke=1, maxlen=0.6),
            pad('Half Hat', 'hat', ur('h14', 'hh_half_tip', UR_HAT), choke=1, maxlen=1.4),
            pad('Open Hat', 'hat', ur('h14', 'hh_open_tip', UR_HAT), choke=1, maxlen=2.6),
            pad('Tom Hi', 'tom', ur('s13', 's13_tom_clean', UR_TOM), p=0.25),
            pad('Tom Mid', 'tom', ur('s14', 's14_tom_clean', UR_TOM), p=0.05),
            pad('Tom Low', 'tom', ur('s22', 's22_tom_clean', UR_TOM), p=-0.25),
            pad('Crash', 'cym', ur('c16', 'cr_edge', UR_CYM), p=0.3),
            pad('Ride', 'cym', ur('r20', 'ride_bow', UR_CYM), rr=3, p=-0.3, maxlen=4.0),
            pad('Ride Bell', 'cym', ur('r20', 'ride_bell', UR_CYM), p=-0.3, maxlen=3.0),
            pad('Side Stick', 'snare', ur('s14', 's14_sstick', UR_SN), maxlen=0.8),
            pad('Deep Snare', 'snare', ur('s22', 's22_center', UR_SN)),
        ],
    },
    'frankensnare': {
        'name': 'Snare Shelf', 'library': 'Karoryfer Frankensnare', 'license': 'CC0-1.0', 'color': '#00DAF3',
        'blurb': 'Sixteen recorded snares, 10" piccolo to 22" deep, rimshots, brushes, claps.',
        'credit': 'Frankensnare by Karoryfer Lecolds (CC0)',
        'pads': [
            pad('Piccolo 10"', 'snare', fr('10_basic', 'sn')),
            pad('Snare 12"', 'snare', fr('12_basic', 'sn')),
            pad('Snare 13"', 'snare', fr('13b_basic', 'sn'), layers=4, rr=3),
            pad('Rimshot 13"', 'snare', fr('13b_rimshot', 'sn')),
            pad('Snare 14" A', 'snare', fr('14a_basic', 'sn'), layers=4, rr=3),
            pad('Rimshot 14"', 'snare', fr('14a_rimshot', 'sr')),
            pad('Snare 14" D', 'snare', fr('14d_basic', 'sn')),
            pad('Muted 14"', 'snare', fr('14p_muted', 'sm')),
            pad('Snare 14" S', 'snare', fr('14s_basic', 'sn')),
            pad('Snare 16"', 'snare', fr('16_basic', 'sn')),
            pad('Snare 20"', 'snare', fr('20_basic', 'sn')),
            pad('Snare 22"', 'snare', fr('22_basic', 'sn')),
            pad('Spring 22"', 'snare', fr('22_spring', 'sn')),
            pad('Side Stick', 'snare', fr('13b_basic', 'ss'), maxlen=0.8),
            pad('Brush 14"', 'snare', fr('14d_brush', 'sb')),
            pad('Tamb Snare', 'snare', fr('13b_tamb', 'sn')),
        ],
    },
    'big-rusty': {
        'name': 'Big Rusty Kit', 'library': 'Karoryfer Big Rusty Drums', 'license': 'CC0-1.0', 'color': '#D40055',
        'blurb': 'Huge vintage kit: 24" kick, fat 14" snare, big toms, trashy rides.',
        'credit': 'Big Rusty Drums by Karoryfer Lecolds (CC0)',
        'pads': [
            pad('Kick', 'kick', br('kick_24', 'kick', 'k', BR_KICK), layers=4, rr=3),
            pad('Kick Open', 'kick', br('kick_24_nodamp', 'kick', 'k_nodamp', BR_KICK)),
            pad('Snare', 'snare', br('snare_14', 'center', 'sn_center', BR_SN), layers=4, rr=3),
            pad('Rimshot', 'snare', br('snare_14', 'rimshot', 'sn_rims', BR_SN)),
            pad('Closed Hat', 'hat', br('hihat_14', 'cl', 'ht_cl', BR_CL), choke=1, layers=3, rr=3, maxlen=0.6),
            pad('Foot Hat', 'hat', br('hihat_14', 'chik', 'ht_chik', BR_CL), choke=1, maxlen=0.6),
            pad('Loose Hat', 'hat', br('hihat_14', 'lc', 'ht_lc', BR_CL), choke=1, maxlen=1.4),
            pad('Open Hat', 'hat', br('hihat_14', 'open', 'ht_open', BR_CL), choke=1, maxlen=2.6),
            pad('Tom Hi', 'tom', br('tom_14', 'center', 't14', BR_TOM), p=0.25),
            pad('Tom Mid', 'tom', br('tom_18', 'center', 't18', BR_TOM), p=0.05),
            pad('Floor Tom', 'tom', br('tom_22', 'center', 't22', BR_TOM), p=-0.25),
            pad('Crash', 'cym', br('crash_17', 'cr', 'cr', BR_CL), p=0.3),
            pad('Ride', 'cym', br('ride_22', 'rd', 'rd', BR_CL), rr=3, p=-0.3, maxlen=4.0),
            pad('Ride Bell', 'cym', br('ride_22', 'bl', 'rd_bl', BR_CL), p=-0.3, maxlen=3.0),
            pad('Side Stick', 'snare', br('snare_14', 'sidestick', 'sn_ss', BR_SN), maxlen=0.8),
            pad('China', 'cym', br('china_18', 'cn', 'cn', BR_CL), p=-0.4),
        ],
    },
    'naked': {
        'name': 'Naked Kit', 'library': 'Wilkinson Audio Naked Drums', 'license': 'CC-BY-4.0', 'color': '#6FE3A1',
        'blurb': 'Clean, natural studio kit: five toms, two crashes, splash and china.',
        'credit': 'Naked Drums by Wilkinson Audio, CC BY 4.0',
        'pads': [
            pad('Kick', 'kick', nd('KICK', [('kick_in', 1.0), ('kick_sub', 0.45), ('kick_oh', 0.5), ('kick_cr', 0.4)]), layers=4, rr=3),
            pad('Tom 5', 'tom', ndt(5), p=-0.35),
            pad('Snare', 'snare', nd('SNR1', [('snare_top1', 1.0), ('snare_bot', 0.4), ('snare_oh', 0.5), ('snare_cr', 0.4)]), layers=4, rr=3),
            pad('Side Stick', 'snare', nd('SIDE', [('snare_top1', 1.0), ('snare_oh', 0.5), ('snare_cr', 0.4)]), maxlen=0.8),
            pad('Closed Hat', 'hat', ndh('CLS'), choke=1, layers=3, rr=3, maxlen=0.6),
            pad('Pedal Hat', 'hat', ndh('PDL'), choke=1, maxlen=0.6),
            pad('Half Hat', 'hat', ndh('HLF'), choke=1, maxlen=1.4),
            pad('Open Hat', 'hat', ndh('OPN'), choke=1, maxlen=2.6),
            pad('Tom 1', 'tom', ndt(1), p=0.3),
            pad('Tom 2', 'tom', ndt(2), p=0.15),
            pad('Tom 3', 'tom', ndt(3), p=-0.05),
            pad('Crash', 'cym', ndc('crash1', 'CRS1_EDG'), p=0.3),
            pad('Ride', 'cym', nd('RD_BOW', [('ride_di', 1.0), ('ride_oh', 0.6), ('ride_cr', 0.4)]), rr=3, p=-0.3, maxlen=4.0),
            pad('Ride Bell', 'cym', nd('RD_BEL', [('ride_di', 1.0), ('ride_oh', 0.6), ('ride_cr', 0.4)]), p=-0.3, maxlen=3.0),
            pad('Crash 2', 'cym', ndc('crash2', 'CRS2_EDG'), p=-0.35),
            pad('China', 'cym', ndc('china1', 'CHN1'), p=0.4),
        ],
    },
    'drskit': {
        'name': 'DRS Kit', 'library': 'DrumGizmo DRSKit', 'license': 'CC-BY-4.0', 'color': '#9B7BFF',
        'blurb': 'Punchy modern rock kit with real room sound and deep velocity detail.',
        'credit': 'DRSKit by Lars Muldjord and Bent Bisballe Nyeng (DrumGizmo), CC BY 4.0',
        'pads': [
            pad('Kick', 'kick', drs('Kdrum_with_contact', [('Kdrum_back', 1.0), ('Kdrum_front', 0.6)]), layers=4, rr=3),
            pad('Kick Soft', 'kick', drs('Kdrum_without_contact', [('Kdrum_back', 1.0), ('Kdrum_front', 0.6)])),
            pad('Snare', 'snare', drs('Snare', [('Snare_top', 1.0), ('Snare_bottom', 0.4)]), layers=4, rr=3),
            pad('Rimshot', 'snare', drs('Snare_rim', [('Snare_top', 1.0), ('Snare_bottom', 0.4)])),
            pad('Closed Hat', 'hat', drs_cym('Hihat_closed', [('Hihat', 1.0)]), choke=1, layers=3, rr=3, maxlen=0.6),
            pad('Foot Hat', 'hat', drs_cym('Hihat_foot', [('Hihat', 1.0)]), choke=1, maxlen=0.6),
            pad('Half Hat', 'hat', drs_cym('Hihat_semi_open', [('Hihat', 1.0)]), choke=1, maxlen=1.4),
            pad('Open Hat', 'hat', drs_cym('Hihat_open', [('Hihat', 1.0)]), choke=1, maxlen=2.6),
            pad('Tom Hi', 'tom', drs('Tom1', [('Tom1', 1.0)]), p=0.25),
            pad('Floor Tom', 'tom', drs('Tom2', [('Tom2', 1.0)]), p=-0.1),
            pad('Floor Tom 2', 'tom', drs('Tom3', [('Tom3', 1.0)]), p=-0.3),
            pad('Crash', 'cym', drs_cym('Crash_left_tip'), p=-0.2),
            pad('Ride', 'cym', drs_cym('Ride_tip', [('Ride', 1.0)]), rr=3, maxlen=4.0),
            pad('Ride Bell', 'cym', drs_cym('Ride_tip_bell', [('Ride', 1.0)]), maxlen=3.0),
            pad('Crash 2', 'cym', drs_cym('Crash_right_tip'), p=0.2),
            pad('Snare Brush', 'snare', drs('Snare_whisker', [('Snare_top', 1.0), ('Snare_bottom', 0.4)])),
        ],
    },
}


def discover(s):
    """{(vl, rr): path} for one mic source. DIR may hold a glob (Unruly keeps each rr in rrN/)."""
    if 'map' in s:
        return s['map']
    out = {}
    dirs = glob.glob(s['dir']) if any(c in s['dir'] for c in '*?[') else [s['dir']]
    for d in dirs:
        if not os.path.isdir(d):
            continue
        for f in os.listdir(d):
            m = s['re'].match(f)
            if m:
                out[(int(m.group('vl')), int(m.group('rr')))] = os.path.join(d, f)
    return out


def read_st(path, gain, pan, sr_want):
    x, sr = sf.read(path, dtype='float32', always_2d=True)
    if sr != sr_want:
        n = int(round(len(x) * sr_want / sr))
        t = np.linspace(0, len(x) - 1, n)
        x = np.stack([np.interp(t, np.arange(len(x)), x[:, c]) for c in range(x.shape[1])], 1).astype('float32')
    if x.shape[1] == 1:
        a = (pan + 1) * np.pi / 4  # constant-power pan
        x = np.concatenate([x * np.cos(a), x * np.sin(a)], 1)
    else:
        x = x[:, :2]
    return x * gain


def mix_take(paths, sr):
    parts = [read_st(p, g, pn, sr) for p, g, pn in paths]
    n = max(len(p) for p in parts)
    out = np.zeros((n, 2), 'float32')
    for p in parts:
        out[:len(p)] += p
    return out


def trim(x, sr, maxlen):
    env = np.abs(x).max(1)
    peak = env.max() or 1.0
    on = int(np.argmax(env > peak * 0.01))            # -40 dB of this take's peak
    start = max(0, on - int(0.0015 * sr))            # keep 1.5 ms of pre-roll
    x = x[start:]
    env = env[start:]
    # The tail: stop where the take stays under -60 dB of its peak, or at maxlen.
    above = np.nonzero(env > peak * 0.001)[0]
    end = min(len(x), (above[-1] + 1) if len(above) else len(x), int(maxlen * sr))
    x = x[:end].copy()
    fade = min(len(x) // 3, int((0.25 if maxlen > 2 else 0.04) * sr))
    if fade > 0:
        x[-fade:] *= (np.cos(np.linspace(0, np.pi, fade)) * 0.5 + 0.5)[:, None] ** 1.5
    return x


def pick(vals, k):
    vals = sorted(vals)
    if len(vals) <= k:
        return vals
    return [vals[round((i + 1) * len(vals) / k) - 1] for i in range(k)]


def build_pad(spec, sr):
    maps = [(s, discover(s)) for s in spec['sources']]
    main = maps[0][1]
    if not main:
        raise SystemExit(f"no files for pad {spec['name']} in {spec['sources'][0]['dir']}")
    vls = pick({v for v, _ in main}, spec['layers'])
    layers = []
    for vl in vls:
        rrs = sorted({r for v, r in main if v == vl})[:spec['rr']]
        takes = []
        for r in rrs:
            paths = [(m[(vl, r)], s['gain'], s['pan']) for s, m in maps if (vl, r) in m]
            takes.append(trim(mix_take(paths, sr), sr, spec['maxlen']))
        layers.append(takes)
    # One gain for the whole pad keeps the natural soft→hard difference between layers.
    peak = max(np.abs(t).max() for L in layers for t in L) or 1.0
    g = 0.89 / peak
    mono = all(s['pan'] == 0 for s in spec['sources']) and all(
        sf.info(next(iter(m.values()))).channels == 1 for _, m in maps if m)
    return [[(t * g)[:, :1] if mono else t * g for t in L] for L in layers]


def flac_bytes(x, sr):
    bio = io.BytesIO()
    sf.write(bio, np.clip(x, -1, 1), sr, format='FLAC', subtype='PCM_16')
    return bio.getvalue()


def build_kit(kid, dry=False):
    k = KITS[kid]
    sr = 44100
    os.makedirs(FILES, exist_ok=True)
    pads_out, total = [], 0
    for spec in k['pads']:
        if spec is None:
            pads_out.append(None)
            continue
        layers = build_pad(spec, sr)
        L = []
        splits = VEL_SPLITS[len(layers)]
        for li, takes in enumerate(layers):
            ts = []
            for t in takes:
                b = flac_bytes(t, sr)
                h = hashlib.sha256(b).hexdigest()
                total += len(b)
                if not dry:
                    with open(f'{FILES}/{h}.flac', 'wb') as fh:
                        fh.write(b)
                ts.append({'h': h, 'd': round(len(t) / sr, 3)})
            L.append([splits[li], ts])
        out = {'n': spec['name'], 'c': COL[spec['cat']], 'L': L}
        if spec['choke']:
            out['ch'] = spec['choke']
        db = CAT_DB[spec['cat']] + spec['db']
        if db:
            out['g'] = db
        if spec['pan']:
            out['p'] = spec['pan']
        pads_out.append(out)
        print(f"  {spec['name']:12s} {len(layers)} layers x {[len(t) for t in layers]} takes")
    print(f"{kid}: {total / 1e6:.1f} MB")
    return {'id': kid, 'name': k['name'], 'blurb': k['blurb'], 'color': k['color'], 'library': k['library'],
            'license': k['license'], 'credit': k['credit'], 'pads': pads_out}


if __name__ == '__main__':
    which = sys.argv[1] if len(sys.argv) > 1 else 'all'
    dry = '--dry' in sys.argv
    man_path = f'{OUT}/manifest.json'
    man = json.load(open(man_path)) if os.path.exists(man_path) else {}
    for kid in (KITS if which == 'all' else [which]):
        man[kid] = build_kit(kid, dry)
    if not dry:
        os.makedirs(OUT, exist_ok=True)
        json.dump(man, open(man_path, 'w'), indent=1)
