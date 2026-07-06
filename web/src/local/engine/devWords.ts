// Themed word list for the developer-mode "Fill with gibberish" command (issue 78, ADR 0017).
// Mirrors the server's server/devwords.go. Real-ish words keep hand-testing legible while staying
// obviously throwaway; only reachable from the import.meta.env.DEV-gated dev surface.

const DEV_WORDS = [
  'otter',
  'walrus',
  'penguin',
  'cactus',
  'teapot',
  'lantern',
  'comet',
  'waffle',
  'banjo',
  'goblin',
  'meadow',
  'pretzel',
  'harbor',
  'velvet',
  'marble',
  'thunder',
  'cinnamon',
  'compass',
  'dolphin',
  'igloo',
  'juniper',
  'kettle',
  'lemur',
  'mango',
  'noodle',
  'octopus',
  'pickle',
  'quokka',
  'raccoon',
  'saffron',
  'tulip',
  'umbrella',
  'violin',
  'wombat',
  'xylophone',
  'yak',
  'zeppelin',
  'acorn',
  'biscuit',
  'chestnut',
] as const

/** A random themed word for a generated dev Entry (issue 78). */
export function randomDevWord(): string {
  return DEV_WORDS[Math.floor(Math.random() * DEV_WORDS.length)] ?? 'otter'
}
