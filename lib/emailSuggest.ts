/**
 * Suggestion de correction d'adresse email (« Tu voulais dire …@gmail.com ? »).
 *
 * Une faute de frappe dans le domaine (gmail.comm, gmial.com, hotmal.fr…) envoie
 * l'email d'activation dans le vide : l'utilisateur reste bloqué sans comprendre.
 * On ne corrige jamais d'office, on propose seulement : l'adresse peut être juste.
 *
 * Logique pure, sans dépendance, testée dans lib/__tests__/emailSuggest.test.ts.
 */

// Messageries courantes (France, Belgique, Suisse, Luxembourg).
const KNOWN_DOMAINS = [
  'gmail.com', 'googlemail.com',
  'hotmail.fr', 'hotmail.com', 'hotmail.be', 'outlook.fr', 'outlook.com', 'outlook.be', 'live.fr', 'live.com', 'live.be', 'msn.com',
  'yahoo.fr', 'yahoo.com', 'ymail.com',
  'orange.fr', 'wanadoo.fr', 'free.fr', 'sfr.fr', 'neuf.fr', 'laposte.net', 'bbox.fr', 'numericable.fr', 'aliceadsl.fr', 'club-internet.fr', 'cegetel.net',
  'icloud.com', 'me.com', 'mac.com', 'aol.com', 'aol.fr', 'gmx.fr', 'gmx.com', 'mail.com', 'protonmail.com', 'proton.me',
  'skynet.be', 'telenet.be', 'proximus.be', 'voo.be', 'scarlet.be', 'bluewin.ch', 'pt.lu',
]

// Erreurs fréquentes où le domaine existe « presque » mais pas pour des adresses perso.
const COMMON_MISTAKES: Record<string, string> = {
  'gmail.fr': 'gmail.com',
  'gmail.be': 'gmail.com',
  'gmail.co': 'gmail.com',
  'gmail.net': 'gmail.com',
  'icloud.fr': 'icloud.com',
  'orange.com': 'orange.fr',
  'wanadoo.com': 'wanadoo.fr',
  'free.com': 'free.fr',
  'sfr.com': 'sfr.fr',
  'laposte.fr': 'laposte.net',
  'laposte.com': 'laposte.net',
}

// Extensions réelles les plus courantes : un domaine qui se termine par l'une
// d'elles n'est pas considéré comme une faute d'extension.
const VALID_TLDS = ['fr', 'com', 'net', 'org', 'be', 'ch', 'lu', 'de', 'es', 'it', 'nl', 'eu', 'me', 'io', 'info', 'biz', 'ca', 'uk', 'pt', 're', 'mc', 'asso.fr', 'co.uk']
const COMMON_TLDS = ['fr', 'com', 'net', 'org', 'be', 'ch']

/** Distance d'édition avec transposition (deux lettres inversées = 1 faute). */
function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
      }
    }
  }
  return d[a.length][b.length]
}

function splitDomain(domain: string): { sld: string; tld: string } {
  const dot = domain.indexOf('.')
  return dot === -1 ? { sld: domain, tld: '' } : { sld: domain.slice(0, dot), tld: domain.slice(dot + 1) }
}

function closest(value: string, candidates: string[], maxDistance: number): string | null {
  let best: string | null = null
  let bestDist = maxDistance + 1
  for (const c of candidates) {
    const dist = editDistance(value, c)
    if (dist < bestDist) { best = c; bestDist = dist }
  }
  return best
}

/**
 * Renvoie l'adresse corrigée à proposer, ou null si rien de suspect.
 * Ex. : « jean@gmail.comm » → « jean@gmail.com ».
 */
export function suggestEmail(input: string): string | null {
  const email = (input || '').trim()
  const at = email.lastIndexOf('@')
  if (at <= 0 || at === email.length - 1) return null
  const local = email.slice(0, at)
  const domain = email.slice(at + 1).toLowerCase()
  if (KNOWN_DOMAINS.includes(domain)) return null

  if (COMMON_MISTAKES[domain]) return `${local}@${COMMON_MISTAKES[domain]}`

  const { sld, tld } = splitDomain(domain)

  // « jean@gmail » : extension oubliée ; « jean@gmailcom » : point oublié.
  if (!tld) {
    const known = KNOWN_DOMAINS.find(k => splitDomain(k).sld === sld)
      || KNOWN_DOMAINS.find(k => k.replace('.', '') === sld)
    return known ? `${local}@${known}` : null
  }

  // Domaine proche d'une messagerie connue (gmial.com, hotmal.fr, gmail.comm…).
  // Tolérance plus faible pour les domaines courts, pour éviter les faux positifs.
  const maxDist = domain.length < 8 ? 1 : 2
  const near = closest(domain, KNOWN_DOMAINS, maxDist)
  if (near) {
    const n = splitDomain(near)
    // Même nom, autre extension réelle (gmx.de, yahoo.es…) : adresse sans doute juste.
    if (n.sld === sld && VALID_TLDS.includes(tld)) return null
    return `${local}@${near}`
  }

  // Domaine inconnu mais extension mal tapée (club-petanque.frr, cheva.con…).
  if (!VALID_TLDS.includes(tld)) {
    const fixed = closest(tld, COMMON_TLDS, 1)
    if (fixed) return `${local}@${sld}.${fixed}`
  }

  return null
}
