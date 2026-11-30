import type { Biome } from "./land.js";

export type PointOfInterest = {
  id: string;
  name: string;
  description: string;
};

export type PlaceDef = {
  id: string;
  name: string;
  biome: Biome;
  x: number;
  z: number;
  radius: number;
  description: string;
  seed: number;
  points: PointOfInterest[];
};

export const VILLAGE_PLACE = "village";

export const PLACES: PlaceDef[] = [
  {
    id: "whispering-woods",
    name: "Whispering Woods",
    biome: "forest",
    x: -90,
    z: 55,
    radius: 28,
    seed: 11,
    description: "A close stand of broad trees. The path narrows and the light comes through in patches.",
    points: [
      { id: "hollow-oak", name: "Hollow oak", description: "A wide trunk, open on the lee side, with a dry floor of leaves." },
      { id: "ring-of-stones", name: "Ring of stones", description: "Seven pale stones set in a rough circle, moss on the north faces." },
      { id: "fallen-log", name: "Fallen log", description: "A log across the path, bark peeled, shelf fungus along one side." },
      { id: "birds-nest", name: "Low nest", description: "A twig nest in a fork, empty, lined with pale grass." },
    ],
  },
  {
    id: "mirror-lake",
    name: "Mirror Lake",
    biome: "lake",
    x: 55,
    z: -70,
    radius: 26,
    seed: 22,
    description: "A still lake in a shallow bowl. The far bank is reeds. A short dock reaches the water.",
    points: [
      { id: "dock", name: "Short dock", description: "Four posts and a plank deck, the end board darker where it stays wet." },
      { id: "reed-bed", name: "Reed bed", description: "A dense stand of reeds on the south bank, taller than a person." },
      { id: "flat-stone", name: "Flat stone", description: "A broad stone at the waterline, warm in the sun, with a ring of dried foam." },
      { id: "rowboat", name: "Upturned boat", description: "A small boat turned over on the grass, one oar underneath." },
    ],
  },
  {
    id: "driftwood-beach",
    name: "Driftwood Beach",
    biome: "beach",
    x: 148,
    z: 35,
    radius: 30,
    seed: 33,
    description: "A pale beach where the land meets the sea. Driftwood lies above the last tide line.",
    points: [
      { id: "tide-pool", name: "Tide pool", description: "A rock pool left by the tide, anemones and a small crab." },
      { id: "driftwood-arch", name: "Driftwood arch", description: "Two silver logs leaned together, shells tucked in the crook." },
      { id: "keel", name: "Buried keel", description: "The curved rib of a boat, half in the sand, pegs still in the wood." },
      { id: "dune-grass", name: "Dune grass", description: "A low dune held by stiff grass, footprints from something small." },
    ],
  },
  {
    id: "stonebrook-ruins",
    name: "Stonebrook Ruins",
    biome: "hills",
    x: -35,
    z: 130,
    radius: 22,
    seed: 44,
    description: "Low stone walls on a rise, the brook running along the south side. The roof is gone.",
    points: [
      { id: "carved-stone", name: "Carved stone", description: "A standing stone with a worn spiral, lichen in the grooves." },
      { id: "collapsed-arch", name: "Collapsed arch", description: "Two jambs and a fallen lintel, the opening still readable." },
      { id: "brook-step", name: "Brook step", description: "Flat stones set as a crossing, water clear enough to see the bed." },
      { id: "hearth-slab", name: "Hearth slab", description: "A blackened slab inside the wall line, charcoal in the cracks." },
    ],
  },
  {
    id: "windmill-hill",
    name: "Windmill Hill",
    biome: "hills",
    x: 70,
    z: 115,
    radius: 22,
    seed: 55,
    description: "A round windmill on a grassy hill. The sails still turn when the wind comes up the slope.",
    points: [
      { id: "mill-door", name: "Mill door", description: "A round tower door, paint flaked, a sack hook beside the frame." },
      { id: "sail-shadow", name: "Sail shadow", description: "The four sails cross a slow circle on the grass." },
      { id: "millstone", name: "Spare millstone", description: "A stone disc leant on the wall, the centre hole full of leaves." },
      { id: "bench-view", name: "Hill bench", description: "A bench facing the village, the wood silvered." },
    ],
  },
  {
    id: "old-harbour",
    name: "Old Harbour",
    biome: "beach",
    x: 128,
    z: -55,
    radius: 26,
    seed: 66,
    description: "A small harbour and a lighthouse on the point. The pier is short and the lamp room is glass.",
    points: [
      { id: "lighthouse-step", name: "Lighthouse step", description: "Stone steps up to a red door, the lamp glowing above." },
      { id: "pier", name: "Pier", description: "A timber pier with bollards, ropes coiled and stiff with salt." },
      { id: "bell", name: "Harbour bell", description: "A brass bell on a post, the clapper tied so it does not ring itself." },
      { id: "net-hut", name: "Net hut", description: "A shed of pale boards, nets hung on the wall to dry." },
    ],
  },
  {
    id: "observatory-peak",
    name: "Observatory Peak",
    biome: "rocky",
    x: -150,
    z: -160,
    radius: 24,
    seed: 77,
    description: "The highest ground nearby. A small dome sits on the rock, the slit aimed at the sky.",
    points: [
      { id: "dome", name: "Dome slit", description: "A copper dome with an open slit, a telescope just inside." },
      { id: "cairn", name: "Summit cairn", description: "A stack of flat rocks, a strip of cloth under the top stone." },
      { id: "wind-shelf", name: "Wind shelf", description: "A ledge where the wind is constant, lichen maps on the stone." },
      { id: "survey-peg", name: "Survey peg", description: "A brass peg hammered into the rock, numbers worn smooth." },
    ],
  },
  {
    id: "crystal-caves",
    name: "Crystal Caves",
    biome: "rocky",
    x: -170,
    z: 90,
    radius: 20,
    seed: 88,
    description: "A cave mouth in a rocky hill. The first chamber catches light on pale crystals.",
    points: [
      { id: "cave-mouth", name: "Cave mouth", description: "An arch of dark rock, cooler air coming out." },
      { id: "crystal-wall", name: "Crystal wall", description: "A face of pale crystals, none of them loose." },
      { id: "drip-stone", name: "Drip stone", description: "A wet pillar, the floor beneath it stained darker." },
      { id: "lantern-hook", name: "Lantern hook", description: "An iron hook by the entrance, a stub of candle wax below it." },
    ],
  },
  {
    id: "market-town",
    name: "Market Town",
    biome: "meadow",
    x: 100,
    z: 60,
    radius: 24,
    seed: 99,
    description: "A small market of stalls and a well. The awnings are striped. Nobody is trading today.",
    points: [
      { id: "well", name: "Old well", description: "A stone well with a wooden cover, the bucket on the rim." },
      { id: "fruit-stall", name: "Fruit stall", description: "A stall with an empty crate and a painted apple on the board." },
      { id: "cloth-stall", name: "Cloth stall", description: "A striped awning, folded cloth in moss and clay colours." },
      { id: "notice-post", name: "Notice post", description: "A post with a blank paper pinned, the pin a brass tack." },
    ],
  },
  {
    id: "meadow-farm",
    name: "Meadow Farm",
    biome: "meadow",
    x: -20,
    z: -100,
    radius: 24,
    seed: 101,
    description: "A farm in open meadow. A barn, a fence, and rows of low crops. The gate is latched.",
    points: [
      { id: "barn-door", name: "Barn door", description: "A tall red door, a horseshoe nail used as the latch." },
      { id: "crop-row", name: "Crop row", description: "A straight row of low green, the soil dark between the plants." },
      { id: "gate", name: "Field gate", description: "A five-bar gate, the bottom rail polished by hands." },
      { id: "pump", name: "Yard pump", description: "An iron pump, the trough beneath it holding a little water." },
    ],
  },
  {
    id: "the-marsh",
    name: "The Marsh",
    biome: "marsh",
    x: 40,
    z: -160,
    radius: 28,
    seed: 121,
    description: "Wet ground and a walkway on stilts. The water is shallow and brown-green.",
    points: [
      { id: "stilt-walk", name: "Stilt walk", description: "A narrow plank walk on posts, the boards spaced a finger apart." },
      { id: "lily-patch", name: "Lily patch", description: "Round leaves on the water, one white flower open." },
      { id: "heron-post", name: "Heron post", description: "A lone post in the water, the top whitened." },
      { id: "peat-cut", name: "Peat cut", description: "A straight cut in the bank, the dark soil stacked to dry." },
    ],
  },
  {
    id: "pine-ridge",
    name: "Pine Ridge",
    biome: "pine",
    x: -150,
    z: -30,
    radius: 26,
    seed: 141,
    description: "A ridge of pines and a small cabin. The needles make a soft floor. The chimney is cold.",
    points: [
      { id: "cabin-porch", name: "Cabin porch", description: "A one-room cabin, a chair on the porch, the door shut." },
      { id: "woodpile", name: "Woodpile", description: "Split wood under the eaves, stacked with the bark out." },
      { id: "lookout-stump", name: "Lookout stump", description: "A flat stump at the ridge edge, the view back toward the village." },
      { id: "pine-cone-cache", name: "Cone cache", description: "A hollow at the roots of a pine, filled with cones." },
    ],
  },
];

export function placeById(id: string): PlaceDef | undefined {
  const key = id.trim().toLowerCase().replaceAll(" ", "-");
  return PLACES.find((place) => place.id === key || place.name.toLowerCase() === id.trim().toLowerCase());
}

export function placeByQuery(value: string): PlaceDef | undefined {
  const text = value.trim().toLowerCase();
  if (!text) return undefined;
  return (
    PLACES.find((place) => place.id === text || place.name.toLowerCase() === text) ??
    PLACES.find((place) => place.name.toLowerCase().includes(text) || place.id.includes(text.replaceAll(" ", "-")))
  );
}

export function routeOf(place: PlaceDef): { x: number; z: number }[] {
  const bend = place.seed % 2 === 0 ? 18 : -18;
  return [
    { x: 0, z: 0 },
    { x: place.x * 0.42 + bend, z: place.z * 0.42 - bend * 0.4 },
    { x: place.x, z: place.z },
  ];
}

export function nearestPlaces(x: number, z: number, count = 4): PlaceDef[] {
  return [...PLACES].sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z)).slice(0, count);
}

const SIGHT = ["a low stone", "a bent tree", "a still pool", "a worn step", "a pale shell", "a split stump"];
const BIOME_CYCLE = ["meadow", "forest", "pine", "marsh", "lake", "beach", "hills", "rocky"] as const;

function hashName(name: string): number {
  let h = 2166136261;
  for (const char of name.trim().toLowerCase()) h = Math.imul(h ^ char.charCodeAt(0), 16777619);
  return h >>> 0;
}

/** A stable place for a name that is not already in the bible. The same name always yields the same place. */
export function mintPlace(name: string): PlaceDef {
  const clean = name.trim().replace(/\s+/g, " ").slice(0, 48);
  const seed = hashName(clean);
  const id = clean.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "place";
  const angle = ((seed % 360) * Math.PI) / 180;
  const distance = 220 + (seed % 260);
  const biome = BIOME_CYCLE[seed % BIOME_CYCLE.length] ?? "meadow";
  const points: PointOfInterest[] = [0, 1, 2, 3].map((index) => {
    const sight = SIGHT[(seed + index * 3) % SIGHT.length] ?? "a low stone";
    return {
      id: `${id}-sight-${index + 1}`,
      name: sight.charAt(0).toUpperCase() + sight.slice(1),
      description: `Pip's account of this spot is ${sight}, seen the same way whenever he returns.`,
    };
  });
  return {
    id,
    name: clean,
    biome,
    x: Math.round(Math.cos(angle) * distance),
    z: Math.round(Math.sin(angle) * distance),
    radius: 18,
    seed,
    description: `A ${biome} place Pip named ${clean}. The same name always describes the same ground.`,
    points,
  };
}

export function pointOf(place: PlaceDef, id: string): PointOfInterest | undefined {
  const key = id.trim().toLowerCase();
  return place.points.find((point) => point.id === key || point.name.toLowerCase() === key);
}
