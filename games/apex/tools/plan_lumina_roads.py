"""
Lumina's roads (the new lakefront city south of Halcyon, tools/grow_south.py), designed by tools/design_scenic_roads.py:
    python games/apex/tools/design_scenic_roads.py --lumina        -> region/lumina_roads.json (built in game by src/lumina/)

The Lumina Bay Bridge itself is not here (src/lumina/bridge.ts builds both its decks); Bayfront Drive and Corniche Lumen start on its landing
benches (grow_south.py PAD_N / PAD_S, both 30 m), the full 22 m width of the two decks side by side.
Order matters: a road can only join (startOn / endOn) or cross a road listed before it.
"""

BRIDGE_N = (-7250, 5130)
BRIDGE_S = (-6350, 7440)

ROADS = [
    # the north landing along Halcyon Point, down the cliff road to the Bayfront beach promenade and into the CBD (6 lanes)
    {"name": "Bayfront Drive", "surface": "paved", "half": 11.0, "speed": 70, "minR": 60.0, "grade": 0.06, "bank": 0.03, "cut": 8.0,
     "cp": [BRIDGE_N, (-7150, 5066), (-6950, 5040), (-6700, 5090), (-6450, 5190), (-6100, 5265), (-5700, 5340), (-5300, 5470), (-4980, 5600), (-4700, 5650)]},
    # the city's link to the rest of the map: from the East Terminal Access Road, round the airport's east end and across the farmland
    {"name": "Lumina Parkway", "surface": "paved", "half": 9.0, "speed": 100, "minR": 180.0, "grade": 0.05, "bank": 0.05, "cut": 10.0, "endOn": "Bayfront Drive",
     "cp": [(-1900, 4214), (-1930, 4480), (-2120, 4800), (-2650, 5110), (-3300, 5360), (-3900, 5510), (-4400, 5590), (-4705, 5652)]},
    # the waterfront boulevard along the seawall at the head of the bay (the downtown's front)
    {"name": "Lumina Esplanade", "surface": "paved", "half": 9.0, "speed": 60, "minR": 80.0, "grade": 0.05, "bank": 0.02, "cut": 6.0, "startOn": "Bayfront Drive",
     "cp": [(-4720, 5650), (-4785, 5880), (-4780, 6180), (-4770, 6450), (-4820, 6700), (-4950, 6930), (-5150, 7090), (-5280, 7150)]},
    # round Port Lumen's basin and up the south headland's cliff bench to the bridge's south landing (Monaco's harbour road)
    {"name": "Corniche Lumen", "surface": "paved", "half": 7.5, "speed": 60, "minR": 45.0, "grade": 0.075, "bank": 0.05, "cut": 14.0, "startOn": "Lumina Esplanade",
     "cp": [(-5280, 7150), (-5250, 7300), (-5330, 7460), (-5550, 7480), (-5800, 7450), (-6050, 7455), BRIDGE_S]},
    # the downtown grid: three avenues north-south from the parkway, five streets east from the esplanade
    {"name": "Lantern Avenue", "surface": "paved", "half": 8.0, "speed": 50, "minR": 40.0, "grade": 0.05, "bank": 0.0, "cut": 4.0, "startOn": "Lumina Parkway",
     "cp": [(-4450, 5598), (-4450, 6000), (-4450, 6500), (-4450, 6990)]},
    {"name": "Jade Avenue", "surface": "paved", "half": 8.0, "speed": 50, "minR": 40.0, "grade": 0.05, "bank": 0.0, "cut": 4.0, "startOn": "Lumina Parkway",
     "cp": [(-4050, 5545), (-4050, 6000), (-4050, 6500), (-4050, 6990)]},
    {"name": "Skyline Avenue", "surface": "paved", "half": 8.0, "speed": 50, "minR": 40.0, "grade": 0.05, "bank": 0.0, "cut": 4.0, "startOn": "Lumina Parkway",
     "cp": [(-3650, 5450), (-3650, 6000), (-3650, 6500), (-3650, 6990)]},
    {"name": "Harbour Street", "surface": "paved", "half": 6.5, "speed": 50, "minR": 30.0, "grade": 0.05, "bank": 0.0, "cut": 4.0, "startOn": "Lumina Esplanade",
     "cp": [(-4785, 5820), (-4300, 5820), (-3800, 5820), (-3380, 5820)]},
    {"name": "Pearl Street", "surface": "paved", "half": 6.5, "speed": 50, "minR": 30.0, "grade": 0.05, "bank": 0.0, "cut": 4.0, "startOn": "Lumina Esplanade",
     "cp": [(-4782, 6130), (-4300, 6130), (-3800, 6130), (-3380, 6130)]},
    {"name": "Lumen Street", "surface": "paved", "half": 6.5, "speed": 50, "minR": 30.0, "grade": 0.05, "bank": 0.0, "cut": 4.0, "startOn": "Lumina Esplanade",
     "cp": [(-4776, 6430), (-4300, 6430), (-3800, 6430), (-3380, 6430)]},
    {"name": "Orchid Street", "surface": "paved", "half": 6.5, "speed": 50, "minR": 30.0, "grade": 0.05, "bank": 0.0, "cut": 4.0, "startOn": "Lumina Esplanade",
     "cp": [(-4800, 6710), (-4300, 6710), (-3800, 6710), (-3380, 6710)]},
    {"name": "Southgate Street", "surface": "paved", "half": 6.5, "speed": 50, "minR": 30.0, "grade": 0.05, "bank": 0.0, "cut": 4.0, "startOn": "Lumina Esplanade",
     "cp": [(-4990, 6990), (-4450, 6995), (-4050, 6995), (-3650, 6995), (-3380, 6995)]},
]
