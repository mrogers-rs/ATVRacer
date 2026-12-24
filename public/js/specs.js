// Machines and rider kits. All makes, teams and names are fictional.
export const ATVS = [
  { id: 'vandal', name: 'Vandal 450R', cls: 'Race four-stroke', style: 'sport', accel: 10.6, top: 30, grip: 1.0, handling: 1.0, air: 1.0, spring: 1.0, engine: { type: 'single', idle: 1500, red: 10200, tone: 1 }, colors: ['#c8191e', '#f4f2ee', '#17171a'], number: 27 },
  { id: 'kestrel', name: 'Kestrel 250X', cls: 'Two-stroke flyer', style: 'light', accel: 10.2, top: 28.4, grip: 0.97, handling: 1.1, air: 1.24, spring: 0.95, engine: { type: 'twostroke', idle: 1700, red: 11000, tone: 1.12 }, colors: ['#f2b705', '#17171a', '#f4f2ee'], number: 88 },
  { id: 'marauder', name: 'Marauder 700', cls: 'Big-bore single', style: 'bigbore', accel: 11.5, top: 31.5, grip: 0.98, handling: 0.93, air: 0.88, spring: 1.08, engine: { type: 'single', idle: 1250, red: 8200, tone: 0.8 }, colors: ['#1646a8', '#f4f2ee', '#17171a'], number: 4 },
  { id: 'bulwark', name: 'Bulwark 1000', cls: 'V-twin brute', style: 'utility', accel: 11.9, top: 29.2, grip: 1.12, handling: 0.9, air: 0.8, spring: 1.16, engine: { type: 'vtwin', idle: 1100, red: 7600, tone: 0.74 }, colors: ['#3d5a34', '#17171a', '#d8a13a'], number: 61 },
];
export const PAINTS = [
  ['#c8191e', '#f4f2ee', '#17171a'], ['#1646a8', '#f4f2ee', '#17171a'], ['#f2b705', '#17171a', '#f4f2ee'], ['#1f8a3b', '#f4f2ee', '#17171a'],
  ['#e2590f', '#17171a', '#f4f2ee'], ['#f1efe9', '#c8191e', '#17171a'], ['#26262a', '#d9d6cf', '#c8191e'], ['#3d5a34', '#17171a', '#d8a13a'],
];
export const RIVALS = [
  { name: 'Reyes', number: 19, paint: 1 }, { name: 'Halvorsen', number: 7, paint: 4 }, { name: 'Okafor', number: 52, paint: 3 },
  { name: 'Tanaka', number: 33, paint: 5 }, { name: 'Delacroix', number: 71, paint: 2 }, { name: 'Brandt', number: 14, paint: 6 },
];
