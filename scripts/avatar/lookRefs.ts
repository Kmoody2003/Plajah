/** look → reference sheet (by the sheet's hash suffix) */
export const LOOK_REFS: Record<string, string> = {
  'runner-f': 'd1e78802', 'athletic-casual': '6308f246', 'athletic-woman': '2a20397e', 'asset-sheet': 'cf2ebe50',
  'character-sheet': 'd65b2688', 'character-woman': '7e3b758b', doctor: 'c016487d', minimal: 'c6e4d06f',
  craftsman: '9b3dca05', 'elder-gent': 'ba7c77b7', architect: 'f369020e', artist: '1ef0f4c7', 'field-jacket': '45a94060',
  executive: '8edec53c', 'character-f1': '70bed6e4', 'character-f2': '7fb1c6ec', 'game-avatar': 'fe04ed91',
  biker: '03a9e11a', 'character-m1': '8e3a9835', worker: '9ada3bbd', 'smart-casual': '407b14f3', weekend: '42832bc3',
  'city-woman': '09ba7897', 'young-male': 'f1b1f00e',
  // head and face builder people (sheets in that folder)
  maker: '18f49dff', outdoorsman: '43fd90d4', grandmother: '33902a78', trainer: 'e1076794', 'weekend-dad': 'e7e616e3',
  suit: '0fcea94a', counsel: '93de309d',
  // the Apex Race Day anchor: the sheet's front panel, cropped (D:/plajah-tmp/rhea/refs; run with AVATAR_REFS_DIR there)
  rhea: 'rhea0001',
  sayo: 'sayo0001',                                       // Era Clash: her Flow sheet's front panel (AVATAR_REFS_DIR=D:/plajah-tmp/sayo-rig/refs)
};

/** look → its 360° head turntable in the head and face builder folder (by hash), paired by ArcFace + by eye
 *  (scripts/avatar/turntablePair.py); scripts/avatar/turntableViews.py cuts the head views from it */
export const LOOK_TURNTABLES: Record<string, string> = {
  'elder-gent': '65f43ebc', biker: 'bfd59734', 'city-woman': '5084e871',
  maker: 'de0225f3', outdoorsman: 'a13a2441', grandmother: '076c951d', trainer: 'fd7adb75', 'weekend-dad': '8d21d16c',
  suit: '5923050e', counsel: '026f3445',
  rhea: 'rheatt01',
  sayo: 'sayott01',                                       // Era Clash: from her Flow sheet by sheetTurntable.py (HEAD_CLIPS=D:/plajah-tmp/sayo-rig/clips)                                       // no clip: made from her turnaround sheet + portrait by scripts/avatar/sheetTurntable.py (run with HEAD_CLIPS at its folder)
  // Era Clash cast: head clips from each Flow sheet (D:/plajah-tmp/ec-cast/headsheet.py → sheetTurntable.py; HEAD_CLIPS=D:/plajah-tmp/ec-cast/clips)
  'era-knight': 'eraknt01',
  'era-monk': 'eramnk01',
  'era-daimyo': 'eradmy01',
  'era-fisherman': 'erafsh01',
  'era-magistrate': 'eramag01',
  'era-chieftain': 'erachf01',
  'era-raider': 'erarad01',
  'era-tf-woman': 'eratfw01',
  'era-tf-carpenter': 'eratfc01',
  'era-tf-boy': 'eratfb01',
  'era-tf-acolyte': 'eratfa01',
  'era-tf-labourer': 'eratfl01',
  'era-tf-ashigaru': 'eratfs01',
  'era-haru': 'eraharu01',
};
