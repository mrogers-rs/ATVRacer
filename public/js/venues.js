// Venue definitions. Stadium paths are polygons with corner radii [x, z, r];
// outdoor paths are closed splines through [x, z]. Units are metres.
/** Mountain road: long sweeping legs round the peak, joined by hairpins, then a spiral to the summit. */
function climb() {
  const pts = [], STEP = 9; let r = 334, a = -2.2, dir = 1, s = 0;
  const run = (L, c, amp) => { for (let q = 0; q < L; q += STEP) { r -= c * STEP; a += dir * STEP / r; s += STEP; const o = Math.sin(s / 34) * amp * Math.max(0, Math.min(1, q / 70, (L - q) / 70)); pts.push([Math.cos(a) * (r + o), Math.sin(a) * (r + o)]); } };
  const hairpin = R => { const cx = Math.cos(a) * (r - R), cz = Math.sin(a) * (r - R); for (let t = 0.4; t < 2.9; t += 0.46) { const g = a + dir * t; pts.push([cx + Math.cos(g) * R, cz + Math.sin(g) * R]); } r -= 2 * R; dir = -dir; };
  run(1060, 0.029, 9); hairpin(18); run(420, 0.034, 5); hairpin(17); run(800, 0.04, 10); hairpin(17); run(400, 0.036, 5); hairpin(17); run(560, 0.095, 3);
  return pts;
}

export const VENUES = [
  {
    id: 'pikespeak', name: "Pike's Peak", kind: 'outdoor', blurb: 'One run to the summit: pavement, dirt, then snow',
    seed: 41, laps: 1, width: 12, sky: 'day', biome: 'alpine', open: true, modes: ['race', 'trial', 'free'], alt: [4115, 14115], rise: 235,
    zones: [0.3, 0.64], // share of the climb where pavement turns to dirt, and dirt to snow
    pts: climb(),
    light: { sun: [-0.5, 0.52, 0.42], color: 0xffeed6, power: 3.8, env: 0.95, exposure: 0.92 },
    fog: [0xb4c4d2, 0.0011], ground: 'alpine', tint: [0.86, 0.62, 0.48], dust: 0xa88268, ambience: 'wind', snowfall: true,
  },
  {
    id: 'ironworks', name: 'Ironworks Arena', kind: 'stadium', blurb: 'Tight night supercross under the lights',
    seed: 11, laps: 3, width: 10.5, floor: [88, 54], sky: 'night',
    poly: [[-66, -40, 11], [70, -40, 12], [70, -15, 12], [-34, -15, 12], [-34, 10, 12], [70, 10, 11.5], [70, 34, 11.5], [-66, 34, 13]],
    straights: [['start', 'triple', 'rollers'], [], ['table', 'double', 'single'], [], ['whoops', 'table'], [], ['double', 'finish', 'triple'], ['single', 'single']],
    light: { sun: [0.35, 0.9, 0.3], color: 0xfff1dc, power: 3.4, env: 0.55, exposure: 1.05 },
    fog: [0x14161d, 0.0022], ground: 'stadium', tint: [0.86, 0.68, 0.52], crowd: 1, dust: 0x9a7a5c, ambience: 'crowd',
  },
  {
    id: 'sundown', name: 'Sundown Bowl', kind: 'stadium', blurb: 'Open-air stadium with long rhythm lanes',
    seed: 23, laps: 3, width: 11, floor: [92, 56], sky: 'sunset',
    poly: [[-72, 38, 13], [-72, -40, 12], [-46, -40, 12], [-46, 12, 11.5], [-22, 12, 11.5], [-22, -40, 13], [74, -40, 12], [74, -14, 12], [4, -14, 12], [4, 11, 12], [74, 11, 12], [74, 38, 13]],
    startStraight: 11,
    straights: [['single', 'double'], [], ['rollers'], [], ['single', 'single'], ['table', 'triple'], [], ['whoops'], [], ['double', 'single'], [], ['start', 'finish', 'table']],
    light: { sun: [0.62, 0.3, 0.42], color: 0xffb27a, power: 3.6, env: 0.95, exposure: 1.0 },
    fog: [0xb98d93, 0.0026], ground: 'stadium', tint: [0.95, 0.72, 0.55], crowd: 1, dust: 0xb98a68, ambience: 'crowd',
  },
  {
    id: 'skyline', name: 'Skyline Park', kind: 'stadium', blurb: 'Freestyle arena stacked with big kickers',
    seed: 37, laps: 3, width: 12, floor: [92, 58], sky: 'day', bestFor: 'tricks',
    poly: [[-74, -42, 14], [74, -42, 14], [74, 42, 14], [-74, 42, 14]],
    straights: [['start', 'big', 'big'], ['single'], ['big', 'finish'], ['single']],
    ramps: [
      { x: -34, z: -18, a: Math.PI / 2, w: 8, up: 9, h: 4.4, gap: 14, down: 13 },
      { x: 34, z: -2, a: -Math.PI / 2, w: 8, up: 9, h: 4.8, gap: 16, down: 14 },
      { x: -34, z: 16, a: Math.PI / 2, w: 8, up: 9, h: 4.4, gap: 14, down: 13 },
    ],
    light: { sun: [-0.45, 0.62, 0.5], color: 0xfff0d8, power: 3.6, env: 0.95, exposure: 0.95 },
    fog: [0xa9c0d2, 0.0018], ground: 'stadium', tint: [0.98, 0.78, 0.6], crowd: 0.8, dust: 0xb99a78, ambience: 'crowd',
  },
  {
    id: 'redmesa', name: 'Red Mesa', kind: 'outdoor', blurb: 'Fast desert canyon with sandstone mesas',
    seed: 5, laps: 2, width: 13, sky: 'day', biome: 'desert',
    pts: [[-40, -250], [80, -262], [190, -225], [262, -130], [215, -20], [250, 95], [180, 200], [60, 178], [-20, 95], [-95, 150], [-120, 245], [-235, 240], [-270, 110], [-190, 20], [-262, -80], [-225, -205]],
    light: { sun: [-0.5, 0.5, 0.45], color: 0xffe2bd, power: 4.0, env: 0.95, exposure: 0.92 },
    fog: [0xcfc0ae, 0.0011], ground: 'desert', tint: [1.0, 0.72, 0.52], dust: 0xc78f62, ambience: 'wind',
  },
  {
    id: 'timber', name: 'Timber Ridge', kind: 'outdoor', blurb: 'Loamy single-track through old pine forest',
    seed: 8, laps: 2, width: 11.5, sky: 'day', biome: 'forest',
    pts: [[0, -230], [115, -245], [215, -190], [235, -70], [140, -20], [130, 75], [235, 140], [210, 245], [85, 255], [15, 165], [-85, 190], [-150, 260], [-250, 200], [-235, 75], [-130, 35], [-140, -70], [-250, -120], [-215, -230], [-105, -215]],
    light: { sun: [-0.55, 0.55, 0.35], color: 0xffeccb, power: 3.6, env: 0.9, exposure: 0.95 },
    fog: [0xa7bac4, 0.0019], ground: 'forest', tint: [0.62, 0.47, 0.36], dust: 0x7d6148, ambience: 'forest',
  },
  {
    id: 'saltwind', name: 'Saltwind Dunes', kind: 'outdoor', blurb: 'Rolling beach dunes beside a sunset sea',
    seed: 14, laps: 2, width: 14, sky: 'sunset', biome: 'dunes',
    pts: [[-30, -240], [95, -255], [185, -170], [150, -60], [195, 50], [190, 175], [95, 245], [-15, 200], [-50, 90], [-140, 60], [-185, 150], [-275, 120], [-290, -10], [-210, -95], [-235, -200], [-140, -262]],
    light: { sun: [0.62, 0.3, 0.42], color: 0xffb888, power: 3.5, env: 1.0, exposure: 1.0 },
    fog: [0xc79f9a, 0.0014], ground: 'dunes', tint: [0.93, 0.76, 0.6], dust: 0xd1a986, ambience: 'waves', water: 0,
  },
  {
    id: 'frostline', name: 'Frostline Pass', kind: 'outdoor', blurb: 'Snowbound mountain loop, light on grip',
    seed: 29, laps: 2, width: 12.5, sky: 'winter', biome: 'snow', grip: 0.86,
    pts: [[20, -255], [150, -235], [235, -140], [180, -30], [245, 70], [225, 200], [110, 250], [40, 150], [-50, 120], [-75, 230], [-190, 260], [-265, 165], [-215, 50], [-105, 10], [-130, -95], [-250, -125], [-240, -240], [-110, -265]],
    light: { sun: [0.45, 0.42, 0.5], color: 0xffe3c2, power: 3.2, env: 1.05, exposure: 0.95 },
    fog: [0xa9b9c9, 0.0019], ground: 'snow', tint: [0.6, 0.5, 0.44], dust: 0xdfe6ee, ambience: 'wind', snowfall: true,
  },
];
export const venueById = id => VENUES.find(v => v.id === id);
