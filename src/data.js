// Static game data: fictional countries, people, goods, rules, ranks, upgrades.

export const HOME = 'ZOLVANIA';
export const COUNTRIES = {
  ZOLVANIA: { code: 'ZV', adj: 'Zolvanian', cities: ['Pinevar', 'Mudlitz', 'Barholm', 'Sosnova', 'Kapusta'], passport: '#8a2a22' },
  OSTRAVIA: { code: 'OS', adj: 'Ostravian', cities: ['Velmograd', 'Krinka', 'Dobrovar'], passport: '#2f5a3a' },
  KERVENIA: { code: 'KV', adj: 'Kervenian', cities: ['Kervograd', 'Lantsk', 'Moldarny'], passport: '#5a2a4a' },
  VALMORA: { code: 'VM', adj: 'Valmoran', cities: ['Valport', 'San Mirel', 'Ardenza'], passport: '#2a3f6a' },
  GRUNLAND: { code: 'GR', adj: 'Grunlander', cities: ['Grunfeld', 'Holzbach', 'Kaltenau'], passport: '#6a4a2a' },
};
export const FOREIGN = ['OSTRAVIA', 'KERVENIA', 'VALMORA', 'GRUNLAND'];

export const FIRST_M = ['Bogdan', 'Lajos', 'Miro', 'Tibor', 'Vlado', 'Ferko', 'Gustav', 'Pavol', 'Radek', 'Emil', 'Oskar', 'Imre', 'Kasimir', 'Dusan', 'Anton', 'Jozef', 'Bertil', 'Marek', 'Otto', 'Viktor', 'Laszlo', 'Ignac', 'Stepan', 'Rudi'];
export const FIRST_F = ['Agata', 'Zsofi', 'Milena', 'Olga', 'Hedvika', 'Irina', 'Klara', 'Vera', 'Magda', 'Rozalia', 'Eszter', 'Lenka', 'Dorota', 'Greta', 'Ilona', 'Nadia', 'Petra', 'Zuzka'];
export const LAST = ['Kovacz', 'Bubnik', 'Pfefferkorn', 'Grozny', 'Mlinar', 'Hrabek', 'Szikra', 'Kalapacz', 'Dumbrava', 'Brinza', 'Popelka', 'Krumpli', 'Zeleny', 'Tortenik', 'Paprikov', 'Halusky', 'Knedlik', 'Morkov', 'Gulyasz', 'Vondra', 'Szalonna', 'Petrezsel', 'Brumbar', 'Kolbaszky', 'Mazurek', 'Fazolka', 'Cibulka', 'Tvaroh', 'Sardel', 'Vaclavik', 'Holub', 'Rakosi', 'Smetana', 'Kaposzta'];

// Typo-style forgeries of names
export function forgeName(n, rng) {
  const ops = [
    (s) => s.replace(/([aeiou])/, '$1$1'),
    (s) => s.replace(/(.)\1/, '$1'),
    (s) => s.replace(/k/i, (m) => (m === 'k' ? 'c' : 'C')),
    (s) => s.replace(/y$/, 'i'),
    (s) => s.replace(/i/, 'y'),
    (s) => s.replace(/v/i, (m) => (m === 'v' ? 'w' : 'W')),
    (s) => s.slice(0, -1) + (s.endsWith('a') ? 'o' : 'a'),
    (s) => s.replace(/z/, 's'),
  ];
  for (let i = 0; i < 12; i++) {
    const op = ops[Math.floor(rng() * ops.length)];
    const parts = n.split(' ');
    const k = rng() < 0.6 ? parts.length - 1 : 0;
    const f = op(parts[k]);
    if (f !== parts[k]) { parts[k] = f; return parts.join(' '); }
  }
  return n + 'a';
}

export const PURPOSES = ['Tourism', 'Transit', 'Visiting family', 'Work', 'Trade'];

// Contraband (kid-friendly but still "illegal at this border")
export const CONTRABAND = [
  { id: 'caviar', name: 'Black caviar tins', value: 70, color: '#2a3a6a' },
  { id: 'cassettes', name: 'Bootleg cassettes', value: 35, color: '#222' },
  { id: 'jeans', name: 'Smuggled blue jeans', value: 45, color: '#3a5a8a' },
  { id: 'watches', name: 'Fake gold watches', value: 60, color: '#d8b24a' },
  { id: 'parrot', name: 'Undeclared parrot', value: 90, color: '#3aa84a', alive: true },
  { id: 'cheese', name: 'Unlicensed smelly cheese', value: 30, color: '#f2c84a' },
  { id: 'fireworks', name: 'Illegal fireworks', value: 55, color: '#c4392d' },
  { id: 'sausage', name: 'Untaxed salami', value: 25, color: '#8a3a2a' },
  { id: 'painting', name: 'Stolen painting', value: 120, color: '#8a6a3a' },
  { id: 'gold', name: 'Gold bars', value: 150, color: '#e8c050' },
  { id: 'perfume', name: 'Counterfeit perfume', value: 40, color: '#c884c8' },
  { id: 'stamps', name: 'Rare stamp album', value: 80, color: '#6a3a2a' },
];
export const CONTRABAND_BY_ID = Object.fromEntries(CONTRABAND.map((c) => [c.id, c]));

// Harmless luggage contents (decoys)
export const HARMLESS = ['some socks', 'a thermos of tea', 'holiday photos', 'a stuffed bear', 'knitting', 'a jar of pickles', 'old newspapers', 'a spare jumper', 'a picnic blanket', 'a chess set', 'a toolkit', 'a bag of apples'];

// Truck cargo
export const CARGO = [
  { goods: 'Cabbages', company: 'CABBAGE KING', prop: 'cabbage' },
  { goods: 'Pickled cucumbers', company: 'GHERKIN & SONS', prop: 'jars' },
  { goods: 'Wooden toys', company: 'TOYVARO', prop: 'toys' },
  { goods: 'Potatoes', company: 'KRUMPLI CO-OP', prop: 'potato' },
  { goods: 'Radios', company: 'ELEKTRA', prop: 'radio' },
  { goods: 'Tyres', company: 'ZOLTRANS', prop: 'tyre' },
  { goods: 'Apples', company: 'ORCHARD UNION', prop: 'apple' },
];

// Rules that may appear on the daily bulletin (cumulative)
export const RULES = {
  passport: { text: 'Foreigners must show a valid passport.' },
  id: { text: 'Zolvanian citizens must show a valid ID card.' },
  photo: { text: 'Photo must match the driver.' },
  plate: { text: 'Vehicle registration must match the vehicle (plate, model, colour).' },
  owner: { text: 'Driver must be the registered owner.' },
  permit: { text: 'Foreigners need an entry permit (name and passport no. must match).' },
  stamp: { text: 'Entry permits need the official green ministry stamp.' },
  manifest: { text: 'Trucks need a cargo manifest. Crate count must match.' },
  workpermit: { text: 'Purpose "Work" requires a work permit.' },
};
export const RULE_SCHEDULE = [
  ['passport', 'id', 'photo'],
  ['plate'],
  ['permit'],
  ['manifest', 'owner'],
  ['stamp'],
  ['workpermit'],
];
export function rulesForDay(day) {
  const out = [];
  for (let i = 0; i < Math.min(day, RULE_SCHEDULE.length); i++) out.push(...RULE_SCHEDULE[i]);
  return out;
}

export const RANKS = [
  { name: 'Cadet', xp: 0, wage: 40 },
  { name: 'Private', xp: 120, wage: 55 },
  { name: 'Corporal', xp: 320, wage: 70 },
  { name: 'Sergeant', xp: 650, wage: 90 },
  { name: 'Staff Sergeant', xp: 1100, wage: 110 },
  { name: 'Lieutenant', xp: 1700, wage: 135 },
  { name: 'Captain', xp: 2500, wage: 165 },
  { name: 'Major', xp: 3600, wage: 200 },
  { name: 'Colonel', xp: 5000, wage: 240 },
  { name: 'General', xp: 7000, wage: 300 },
];
export function rankFor(xp) {
  let r = 0;
  for (let i = 0; i < RANKS.length; i++) if (xp >= RANKS[i].xp) r = i;
  return r;
}

export const TOOLS = [
  { id: 'hand', name: 'Hand', key: 1 },
  { id: 'screwdriver', name: 'Screwdriver', key: 2 },
  { id: 'uv', name: 'UV Lamp', key: 3 },
  { id: 'crowbar', name: 'Crowbar', key: 4 },
  { id: 'knife', name: 'Utility Knife', key: 5 },
];

export const UPGRADES = [
  { id: 'uv', tab: 'tools', name: 'UV Lamp', price: 90, desc: 'Reveals glowing smudges and scratches on tampered panels. Hold LMB to shine.' },
  { id: 'crowbar', tab: 'tools', name: 'Crowbar', price: 140, desc: 'Pry open crates, toolboxes and false floors.' },
  { id: 'knife', tab: 'tools', name: 'Utility Knife', price: 110, desc: 'Slice open seat cushions, roof linings and suspicious parcels.' },
  { id: 'drill', tab: 'tools', name: 'Power Screwdriver', price: 260, desc: 'Unscrews panels three times faster. Bzzzt.' },
  { id: 'gloves', tab: 'tools', name: 'Lucky Gloves', price: 180, desc: 'All searching is 35% faster.' },
  { id: 'dog', tab: 'post', name: 'Sniffer Dog "Paprika"', price: 650, desc: 'A very good girl. Sniffs every vehicle and barks at hidden goods.' },
  { id: 'coffee', tab: 'post', name: 'Coffee Machine', price: 160, desc: 'Strong Zolvanian coffee: you walk 20% faster.' },
  { id: 'radio', tab: 'post', name: 'Booth Radio', price: 120, desc: 'Radio Pinevar FM plays cheesy synth hits while you work.' },
  { id: 'spikes', tab: 'post', name: 'Spike Strip', price: 320, desc: 'Runaway vehicles start the chase slower.' },
  { id: 'turbo', tab: 'post', name: 'Van Turbo Kit', price: 420, desc: 'Your patrol van gets +25% top speed in chases.' },
  { id: 'lights', tab: 'post', name: 'Floodlights', price: 220, desc: 'Bright lights for evening shifts (and they look cool).' },
  { id: 'scanner', tab: 'post', name: 'Weight Scanner', price: 900, desc: 'Shows a "suspicious weight" warning for vehicles carrying hidden goods.' },
];

export const COMET_STAGES = [
  { name: 'Tow it home', price: 0, desc: 'A rusty dream on bricks.' },
  { name: 'Rust removal', price: 120, desc: 'Sand off the worst of the rust.' },
  { name: 'Engine rebuild', price: 190, desc: 'Get the old V8 rumbling again.' },
  { name: 'New tyres', price: 260, desc: 'Off the bricks, onto rubber.' },
  { name: 'Body filler', price: 340, desc: 'Smooth out every dent.' },
  { name: 'Primer coat', price: 430, desc: 'An even grey base.' },
  { name: 'Golden paint', price: 540, desc: 'The famous Comet gold.' },
  { name: 'Leather seats', price: 660, desc: 'Cream & red, like in the brochure.' },
  { name: 'Whitewalls', price: 790, desc: 'Classic whitewall tyres and hubcaps.' },
  { name: 'Chrome & lights', price: 940, desc: 'Headlights that sparkle.' },
  { name: 'Final polish', price: 1150, desc: 'Take her for a drive. You earned it!' },
];

export const OBJECTIVE_POOL = [
  { id: 'process', text: (n) => `Process ${n} vehicles`, n: [5, 6, 7, 8], stat: 'processed', reward: 40 },
  { id: 'correct', text: (n) => `Make ${n} correct decisions`, n: [4, 5, 6], stat: 'correct', reward: 50 },
  { id: 'seize', text: (n) => `Seize ${n} contraband item${n > 1 ? 's' : ''}`, n: [1, 2, 3], stat: 'seized', reward: 60, minDay: 1 },
  { id: 'deny', text: (n) => `Catch ${n} bad document${n > 1 ? 's' : ''}`, n: [1, 2, 3], stat: 'caughtDocs', reward: 50 },
  { id: 'arrest', text: (n) => `Arrest ${n} smuggler${n > 1 ? 's' : ''}`, n: [1, 2], stat: 'arrests', reward: 70, minDay: 2 },
  { id: 'streak', text: (n) => `Reach a streak of ${n}`, n: [3, 4, 5], stat: 'bestStreak', reward: 60 },
  { id: 'earn', text: (n) => `Earn Ƶ${n} today`, n: [150, 220, 300], stat: 'earned', reward: 50 },
  { id: 'uv', text: () => 'Find a hidden compartment', n: [1], stat: 'hiddenFound', reward: 60, minDay: 2 },
];

// Gibberish phrase snippets for the voice synth + subtitles
export const LINES = {
  greet: ['Good morning, officer!', 'Lovely weather for a border, eh?', 'Hello hello! Long drive today.', 'Officer! I have nothing to hide. Nothing at all.', 'Dobry den! Is this the queue for cheese?', 'Greetings from the road!', 'My papers are perfect, I ironed them.'],
  nervous: ['Wh-what? No, I am just... sweating normally.', 'Is it hot in here or is it just the border?', 'I promise there is nothing in the trunk. Why do you look at the trunk?', 'Haha. Ha. Nice uniform. Can I go now?'],
  handover: ['Here are my papers.', 'Everything is in order, I think.', 'Here you go, officer.', 'Papers! Fresh from the glovebox.'],
  approved: ['Thank you, officer!', 'Wonderful! Goodbye!', 'You are the best border guard I have ever met!', 'Hooray! Off we go!'],
  denied: ['What?! I drove six hours!', 'This is an outrage! I will write a strongly worded letter!', 'Fine. FINE. I am going.', 'My aunt will be so disappointed...'],
  arrested: ['No! It was not mine! It was... my cousin!', 'Okay, okay, you got me.', 'Can I at least keep the salami?', 'This is a misunderstanding!'],
  found: ['How did that get there?!', 'That... is a gift. For my grandmother.', 'Oh no. Oh no no no.', 'I have never seen that before in my life!'],
  innocent: ['Hey, careful with my car!', 'Are you done? My ice cream is melting.', 'You will not find anything, I am a good citizen!'],
  bribe: ['Officer... perhaps this little gift helps the paperwork go faster?', 'Look, here is something for your coffee fund. Wink wink.'],
  wait: ['Is it going to take long?', 'Hello? Officer?', '*hums a folk song*', 'My grandma is faster than this.'],
  flee: ['FLOOR IT!', 'Sorry officer, gotta go!', 'You will never catch me!'],
};
