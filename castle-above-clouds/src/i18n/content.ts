/**
 * Language-aware names and descriptions for game data. The data modules keep
 * their original fields (Thai text plus an English `label`/`title`); this file
 * picks the right one per language and supplies English copy where the data
 * only carries Thai.
 */
import type { CatalogItem } from '../engine/catalog'
import type { WeatherMeta } from '../engine/weather'
import type { Challenge, CosmeticItem, TemplateId } from '../sql/types'
import type { Lang } from './prefs'

/** Strip decorative sparkles that some data labels carry. */
const clean = (s: string) => s.replace(/\s*✨/g, '').trim()

const CATALOG_DESC_EN: Record<string, string> = {
  keep: 'The great keep with a tall spire, banner and glowing windows',
  tower: 'A round stone tower with a cone roof and a waving flag',
  observatory: 'A brass-domed observatory with a slowly turning telescope',
  windmill: 'A cloud-top windmill whose sails spin faster in wind and storms',
  gatehouse: 'An arched gatehouse with twin towers and an iron portcullis',
  wall: 'Battlemented stone wall — chain pieces to ring your realm',
  hall: 'A grand hall with a timber balcony and chimney',
  house: 'A two-storey house with a porch and flower boxes',
  cottage: 'A cosy gabled cottage with chimney smoke',
  barn: 'A tall timber barn for storing sky supplies',
  stall: 'A striped market stall with fruit crates',
  cathedral: 'A twin-spired Gothic cathedral with glowing rose windows and bell towers',
  clock_tower: 'A tall stone clock tower with four illuminated brass dials and turning hands',
  wizard_tower: 'A crooked arcane spire with floating rune crystals orbiting its peak',
  library: 'An octagonal domed archive with arched glowing windows and a brass astrolabe',
  tavern: 'A cosy half-timbered sky tavern with a glowing hanging sign and chimney smoke',
  blacksmith: 'A bustling sky forge with a blazing hearth, iron anvil, and stone chimney',
  greenhouse: 'An arched glass conservatory glowing softly with lush sky flora inside',
  pagoda: 'A three-tiered Eastern sky pagoda with curved eaves and hanging corner lanterns',
  pavilion: 'An open octagonal marble gazebo with a glowing centrepiece chandelier',
  lighthouse: 'A towering cloud lighthouse sweeping a rotating golden searchlight beam',
  dock: 'A cliffside wooden skyship pier jutting over the clouds with crane and crates',
  bastion: 'A heavy square corner bastion with battlements and a royal watch banner',
  waterfall: 'A spring that spills over the island edge in a misty fall',
  sakura_tree: 'A pink sakura tree with drifting petals',
  glow_tree: 'A fantasy tree with glowing leaves in any colour',
  crystal_cluster: 'Magic crystals spinning and glowing above a stone base',
  flower_garden: 'A colourful flower garden around a clear lily pond',
  pine_tree: 'A tall dark-green pine that suits snow and castles',
  willow_tree: 'A graceful weeping willow with cascading fronds swaying in the breeze',
  autumn_tree: 'A golden-crimson maple tree with drifting autumn leaves',
  bamboo_grove: 'A cluster of emerald bamboo stalks rustling gently in the sky breeze',
  giant_mushroom: 'Fairytale bioluminescent giant mushrooms with floating glowing spores',
  cherry_pond: 'A tranquil stone pond with blooming lotuses and swimming koi fish',
  hedge_maze: 'A manicured royal garden hedge accented with rose blooms',
  rock_arch: 'A natural mossy stone arch lined with glowing cliff crystals',
  magic_fountain: 'A round stone fountain with glowing spray',
  arch_gate: 'A stone archway with a lantern hanging at its centre',
  bridge_arch: 'An arched timber-and-stone bridge with lanterns on both sides',
  banner_pole: 'A tall flagpole with a banner that ripples in the wind',
  torch_brazier: 'A wrought-iron brazier with flames and rising sparks',
  statue: 'A stone guardian statue set with golden crystals',
  stone_path: 'A cobbled stone walkway tile — chain pieces to link your plaza and gates',
  well: 'A classic stone wishing well with a timber roof, bucket, and soft glow',
  campfire: 'A ringed stone campfire with flickering flames, sparks, and sitting logs',
  portal_gate: 'An ancient rune-carved stone ring framing a swirling arcane vortex',
  torii_gate: 'A curved vermilion sky torii gate with glowing hanging talismans',
  clock_sundial: 'A stepped plaza sundial with an engraved brass celestial compass',
  cart_wagon: 'A covered wooden merchant wagon with spoked wheels and a front lantern',
  bench_lamp: 'A wrought-iron garden bench beside a flower planter and warm lamp',
  airship: 'A propeller airship circling the castle above the clouds',
  hot_air_balloon: 'A glowing hot-air balloon drifting around the island',
  birds: 'A flock of birds circling the tower tops',
  fireflies: 'A grove of fireflies twinkling over the grass',
  butterflies: 'A cluster of luminous butterflies fluttering above your gardens',
  sky_lanterns: 'Warm Yi Peng paper sky lanterns drifting steadily up into the night sky',
  cloud_manta: 'A luminous cloud manta ray gliding gracefully around your island',
  lantern: 'A glowing lantern post you can place anywhere, in any colour',
  floating_obelisk: 'An ancient three-part obelisk hovering around a spinning crystal core',
  rune_ring: 'Two counter-rotating rings of glowing runes around the island',
  sky_beacon: 'A brass lighthouse firing a beam straight through the clouds',
  sky_dragon: 'A fantasy dragon circling the castle with glowing crystal scales',
  star_orrery: 'A brass celestial orrery with golden rings and orbiting planets',
  sky_phoenix: 'A fiery golden phoenix soaring around your castle with glowing trails',
  astral_whale: 'A translucent astral whale swimming gently through the clouds',
}

export function catalogName(item: Pick<CatalogItem, 'label' | 'thaiLabel'>, lang: Lang): string {
  return lang === 'th' ? clean(item.thaiLabel) : clean(item.label)
}

export function catalogDescription(item: CatalogItem, lang: Lang): string {
  if (lang === 'en') return CATALOG_DESC_EN[item.kind] ?? item.label
  // Lock state is shown by an icon, so the shop hint in the data is redundant.
  return item.description.replace(/\s*\(ปลดล็อกจากร้าน Stardust\)/, '')
}

export function weatherName(w: Pick<WeatherMeta, 'label' | 'thaiLabel'>, lang: Lang): string {
  return lang === 'th' ? clean(w.thaiLabel) : clean(w.label)
}

const COSMETIC_DESC_EN: Record<string, string> = {
  'decor:floating_obelisk': 'An ancient three-part stone obelisk hovering over a plinth around a spinning crystal core.',
  'roof:crystal': 'A clear crystal roof finish that catches moonlight and aurora.',
  'roof:aurora_roof': 'A magical roof that slowly shifts through emerald, sky blue and violet.',
  'decor:rune_ring': 'Two layers of glowing rune rings turning in opposite directions around your island.',
  'decor:sky_beacon': 'A brass lighthouse that fires a vertical beam through the clouds — visible across the Shared Sky.',
  'weather:eclipse': 'An eclipsed sky with a copper corona, dramatic rim light and drifting embers.',
  'decor:sky_dragon': 'A fantasy dragon that circles your castle on beating wings, with horns and glowing crystal scales.',
  'biome:sakura': 'Turns your floating island turf into rosy sakura moss with warm stone cliffs.',
  'biome:crystal': 'Transforms your island into luminous cyan crystal rock with glowing veins.',
  'biome:volcanic': 'Dark basalt rock veined with warm magma glow beneath your fortress.',
  'biome:cloud_palace': 'Ivory marble and pearlescent cloud-stone fit for a celestial palace.',
  'decor:star_orrery': 'An animated brass planetarium with counter-rotating rings and orbiting moons.',
  'decor:sky_phoenix': 'A mythical golden phoenix circling the castle with fiery wings.',
  'decor:astral_whale': 'A glowing starlight whale drifting serenely around your floating realm.',
}

export function cosmeticName(item: CosmeticItem, lang: Lang): string {
  return lang === 'th' ? clean(item.thaiLabel) : clean(item.label)
}

export function cosmeticDescription(item: CosmeticItem, lang: Lang): string {
  return lang === 'th' ? item.description : COSMETIC_DESC_EN[item.key] ?? item.label
}

const TEMPLATE_EN: Record<TemplateId, { name: string; desc: string }> = {
  starter_keep: {
    name: 'Starter castle (recommended)',
    desc: 'A wide main island with a castle, observatory and waterfall, plus open space to build on.',
  },
  classic_clouds: {
    name: 'Classic seven-island town',
    desc: 'The original archipelago: 7 islands and 17 buildings, ready for every kind of SQL query.',
  },
  blank_isle: {
    name: 'Blank island',
    desc: 'A wide, empty island with a single lantern — design your realm from scratch.',
  },
}

export function templateName(tpl: { id: TemplateId; thaiName: string; name: string }, lang: Lang): string {
  return lang === 'th' ? tpl.thaiName : TEMPLATE_EN[tpl.id]?.name ?? tpl.name
}

export function templateDescription(tpl: { id: TemplateId; description: string }, lang: Lang): string {
  return lang === 'th' ? tpl.description : TEMPLATE_EN[tpl.id]?.desc ?? tpl.description
}

const BLITZ_PROMPT_EN: Record<string, string> = {
  'sakura-citadel': 'Build a castle with a sakura garden, a waterfall and warm lanterns — as gentle as you can.',
  'aurora-crystal': 'Raise tall towers, glowing trees and blue-violet lights under the aurora.',
  'storm-lighthouse': 'Build a stone fortress and a watchtower that blazes through the thunderstorm.',
  'sky-harbor': 'Build a bustling trade town with windmills, airships and balloons at sunset.',
  'winter-bell': 'Build a snowy village with a pine forest and warm golden lanterns.',
  'starlight-obs': 'Build an observatory, twin towers and glowing crystals under the full moon.',
}

export function blitzThemeTitle(theme: { title: string; thaiTitle: string }, lang: Lang): string {
  return lang === 'th' ? theme.thaiTitle : theme.title
}

export function blitzThemePrompt(theme: { id: string; prompt: string }, lang: Lang): string {
  return lang === 'th' ? theme.prompt : BLITZ_PROMPT_EN[theme.id] ?? theme.prompt
}

export function challengeTitle(ch: Pick<Challenge, 'title' | 'thai_title'>, lang: Lang): string {
  return lang === 'th' ? ch.thai_title || ch.title : ch.title || ch.thai_title
}

export function triggerEventName(ev: { label: string; thaiLabel: string }, lang: Lang): string {
  return lang === 'th' ? ev.thaiLabel : ev.label
}

const VISUAL_ACTION_EN: Record<string, string> = {
  lantern_color_bright: 'Turn every lantern to the chosen colour (full brightness)',
  lantern_cycle_aurora: 'Cycle lanterns through rainbow/aurora colours',
  roof_recolor_all: 'Recolour every roof on the island',
  weather_switch: "Switch the island's weather",
  spawn_fireflies: 'Conjure more glowing fireflies (up to 8)',
  brighten_all_lanterns: 'Flash every lantern to 100% brightness',
}

export function visualActionName(p: { id: string; thaiLabel: string }, lang: Lang): string {
  return lang === 'th' ? p.thaiLabel : VISUAL_ACTION_EN[p.id] ?? p.thaiLabel
}

/** Quick ideas for the Magic Wand. The local engine understands both languages. */
const SPELL_CHIP_EN: Record<string, { label: string; prompt: string }> = {
  'ring-towers': {
    label: '4 towers around the castle',
    prompt: 'build 4 purple towers around the castle and switch to aurora',
  },
  'sakura-garden': {
    label: 'Sakura garden + fireflies',
    prompt: 'add 5 sakura trees, 3 fireflies and 1 magic fountain',
  },
  'storm-fortress': {
    label: 'Storm fort + gold lanterns',
    prompt: 'switch to storm and make all lanterns gold',
  },
  'sky-fleet': {
    label: 'Airship fleet + balloons',
    prompt: 'add 2 airships and 2 pink hot air balloons',
  },
  'royal-gold': {
    label: 'Gold roofs everywhere',
    prompt: 'paint all roofs gold',
  },
  'snow-village': {
    label: 'Snow village + pines',
    prompt: 'switch to snow and build 3 houses in a row and add 6 pine trees',
  },
}

export function spellChipText(chip: { id: string; label: string; prompt: string }, lang: Lang) {
  if (lang === 'th') return { label: chip.label, prompt: chip.prompt }
  return SPELL_CHIP_EN[chip.id] ?? { label: chip.label, prompt: chip.prompt }
}

export function dateText(iso: string, lang: Lang, withTime = false): string {
  const d = new Date(iso)
  const locale = lang === 'th' ? 'th-TH' : 'en-GB'
  return withTime ? d.toLocaleString(locale) : d.toLocaleDateString(locale)
}
