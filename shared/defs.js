// Jungle Front – game rules shared by server and browser.
(function (root) {
  const DEFS = {
    TILE: 32, MAP: 48, TICK: 100,                 // ms per simulation tick
    START_MONEY: 1500, UNIT_CAP: 40, BUILD_RADIUS: 7, MAX_CONSTRUCT: 2,
    T: { GRASS: 0, JUNGLE: 1, WATER: 2, ROCK: 3, SAND: 4 },
    // armor classes: 0 infantry, 1 vehicle, 2 building
    UNITS: {
      rifle:  { name: 'Rifleman',  cls: 0, hp: 90,  speed: 1.6, dmg: 9,  range: 3.5, cd: 0.8, mult: [1, 0.35, 0.4], cost: 100, time: 5,  from: 'barracks', sight: 6, r: 0.28, shot: 'bullet' },
      rocket: { name: 'Rocketeer', cls: 0, hp: 80,  speed: 1.4, dmg: 42, range: 4.5, cd: 2.2, mult: [0.35, 1.2, 0.9], cost: 200, time: 7,  from: 'barracks', sight: 6, r: 0.28, shot: 'rocket' },
      jeep:   { name: 'Jeep',      cls: 1, hp: 190, speed: 3.2, dmg: 10, range: 4,   cd: 0.5, mult: [1.2, 0.4, 0.3], cost: 250, time: 7,  from: 'factory',  sight: 8, r: 0.42, shot: 'bullet' },
      tank:   { name: 'Tank',      cls: 1, hp: 460, speed: 1.8, dmg: 48, range: 4.5, cd: 1.6, mult: [0.6, 1, 1],     cost: 600, time: 12, from: 'factory',  sight: 7, r: 0.5,  shot: 'shell' },
    },
    BUILDINGS: {
      hq:       { name: 'HQ',           size: 2, hp: 2200, cost: 0,   time: 0,  power: 6,   income: 5, sight: 8 },
      power:    { name: 'Power Plant',  size: 2, hp: 650,  cost: 300, time: 10, power: 10,  sight: 5 },
      barracks: { name: 'Barracks',     size: 2, hp: 850,  cost: 400, time: 12, power: -3,  sight: 5, trains: ['rifle', 'rocket'], needs: 'power' },
      pump:     { name: 'Oil Pump',     size: 2, hp: 550,  cost: 500, time: 12, power: -1,  income: 8, sight: 5, onOil: true },
      factory:  { name: 'Factory',      size: 2, hp: 1100, cost: 700, time: 18, power: -5,  sight: 5, trains: ['jeep', 'tank'], needs: 'barracks' },
      turret:   { name: 'Turret',       size: 1, hp: 750,  cost: 450, time: 10, power: -2,  sight: 7, dmg: 28, range: 6, cd: 1.0, mult: [1, 0.9, 0.5], shot: 'shell', needs: 'barracks' },
    },
    BUILD_ORDER: ['power', 'barracks', 'pump', 'factory', 'turret'],
    COLORS: ['#3b82f6', '#ef4444'], COLORS_DARK: ['#1e3a8a', '#7f1d1d'], COLORS_LIGHT: ['#93c5fd', '#fca5a5'],
  };
  if (typeof module !== 'undefined') module.exports = DEFS; else root.DEFS = DEFS;
})(this);
