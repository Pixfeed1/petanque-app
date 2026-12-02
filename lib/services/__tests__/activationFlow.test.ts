/**
 * Parcours complet d'activation de compte, de bout en bout côté serveur :
 * inscription → email envoyé → clic sur le lien de l'email → compte activé.
 *
 * Ce test existe parce qu'un lien d'activation qui pointait vers la mauvaise
 * page a bloqué des dizaines d'inscriptions sans que personne ne le voie
 * (les comptes de démo sont déjà activés). Ici on suit le VRAI lien trouvé
 * dans le VRAI email, à travers les vraies routes API. Seuls la base de
 * données (en mémoire) et l'envoi SMTP (capturé) sont simulés.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.hoisted(() => {
  process.env.JWT_SECRET = 'test-secret-de-plus-de-32-caracteres-pour-jwt'
  process.env.NEXT_PUBLIC_APP_URL = 'https://petanquepro.fr'
})

// ─── Emails envoyés (SMTP capturé) ────────────────────────────────────────
const sentMails = vi.hoisted(() => [] as { to: string; subject: string; html: string }[])
vi.mock('nodemailer', () => ({
  default: { createTransport: () => ({ sendMail: async (m: any) => { sentMails.push(m) } }) },
}))

// Pas de limitation de débit pendant le test.
vi.mock('@/lib/rate-limit', async (orig) => ({
  ...(await orig<typeof import('@/lib/rate-limit')>()),
  applyRateLimit: () => null,
  resetRateLimit: () => {},
}))

// ─── Base de données en mémoire ───────────────────────────────────────────
type UserRow = {
  id: string; email: string; password_hash: string; full_name: string | null
  email_verified: boolean; email_verified_at: string | null
  verification_token: string | null; verification_token_expires: string | null
  reset_token: string | null; reset_token_expires: string | null
  created_at: string; last_login_at: string | null; metadata: Record<string, unknown>
}
const db = vi.hoisted(() => ({ users: [] as any[], nextId: 1 }))

vi.mock('@/lib/db', () => {
  const run = async (sql: string, params: any[] = []): Promise<{ rows: any[]; rowCount: number }> => {
    const s = sql.replace(/\s+/g, ' ').trim()
    const users = db.users as UserRow[]
    const pub = (u: UserRow) => ({
      id: u.id, email: u.email, full_name: u.full_name, email_verified: u.email_verified,
      created_at: u.created_at, last_login_at: u.last_login_at, metadata: u.metadata,
    })
    const res = (rows: any[]) => ({ rows, rowCount: rows.length })

    if (s.startsWith('SELECT id FROM users WHERE email = $1')) {
      return res(users.filter(u => u.email === params[0]).map(u => ({ id: u.id })))
    }
    if (s.startsWith('SELECT id FROM users WHERE LOWER(email) = $1 AND id <> $2')) {
      return res(users.filter(u => u.email.toLowerCase() === params[0] && u.id !== params[1]).map(u => ({ id: u.id })))
    }
    if (s.startsWith('INSERT INTO users')) {
      const u: UserRow = {
        id: String(db.nextId++), email: params[0], password_hash: params[1], full_name: params[2],
        email_verified: false, email_verified_at: null, verification_token: null, verification_token_expires: null,
        reset_token: null, reset_token_expires: null, created_at: new Date().toISOString(), last_login_at: null, metadata: {},
      }
      users.push(u)
      return res([pub(u)])
    }
    if (s.startsWith('INSERT INTO organisations')) return res([{ id: '100', name: params[0] }])
    if (s.startsWith('INSERT INTO user_roles')) return res([])
    if (s.startsWith('SELECT id, email, full_name, email_verified, created_at, last_login_at, metadata FROM users WHERE id = $1')) {
      return res(users.filter(u => u.id === String(params[0])).map(pub))
    }
    if (s.startsWith('SELECT email_verified FROM users WHERE id = $1')) {
      return res(users.filter(u => u.id === String(params[0])).map(u => ({ email_verified: u.email_verified })))
    }
    if (s.startsWith('SELECT verification_token, verification_token_expires FROM users WHERE id = $1')) {
      return res(users.filter(u => u.id === String(params[0])))
    }
    if (s.startsWith('UPDATE users SET verification_token = $1, verification_token_expires = $2 WHERE id = $3')) {
      const u = users.find(x => x.id === String(params[2]))!
      u.verification_token = params[0]; u.verification_token_expires = params[1]
      return res([])
    }
    if (s.startsWith('SELECT id, verification_token_expires FROM users WHERE verification_token = $1')) {
      return res(users.filter(u => u.verification_token === params[0]))
    }
    if (s.startsWith('UPDATE users SET email_verified = true')) {
      const u = users.find(x => x.id === String(params[0]))!
      u.email_verified = true; u.email_verified_at ||= new Date().toISOString()
      return res([])
    }
    if (s.startsWith('UPDATE users SET email = $1, verification_token = NULL')) {
      const u = users.find(x => x.id === String(params[1]) && !x.email_verified)
      if (u) {
        u.email = params[0]; u.verification_token = null; u.verification_token_expires = null
        u.reset_token = null; u.reset_token_expires = null
      }
      return res([])
    }
    throw new Error(`Requête SQL non simulée dans le test : ${s.slice(0, 120)}`)
  }
  const client = { query: run }
  return {
    query: run,
    queryOne: async (sql: string, params?: any[]) => (await run(sql, params)).rows[0] ?? null,
    queryMany: async (sql: string, params?: any[]) => (await run(sql, params)).rows,
    transaction: async (fn: (c: typeof client) => any) => fn(client),
    pool: {},
  }
})

// Routes testées (importées après les mocks).
import { POST as signup } from '@/app/api/auth/signup/route'
import { GET as verifyEmail } from '@/app/api/auth/verify-email/route'
import { POST as changeEmail } from '@/app/api/auth/change-email/route'
import { POST as resendVerification } from '@/app/api/auth/resend-verification/route'

// ─── Outils ───────────────────────────────────────────────────────────────
const users = () => db.users as UserRow[]

async function doSignup(email: string) {
  const res = await signup(new NextRequest('https://petanquepro.fr/api/auth/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'MotDePasse123', fullName: 'Tonny', organizationName: 'Club test' }),
  }))
  const cookie = res.cookies.get('auth-token')?.value
  return { res, cookie: cookie! }
}

/** Le lien du bouton « Activer mon compte », tel que le joueur le reçoit. */
function activationLinkFrom(html: string): string {
  const m = html.match(/<a href="([^"]+)"[^>]*>\s*Activer mon compte/)
  if (!m) throw new Error('Bouton « Activer mon compte » introuvable dans l\'email')
  return m[1].replace(/&amp;/g, '&')
}

async function click(link: string) {
  const res = await verifyEmail(new NextRequest(link))
  return { status: res.status, location: res.headers.get('location') || '' }
}

function authed(url: string, cookie: string, body?: unknown) {
  return new NextRequest(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: `auth-token=${cookie}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

beforeEach(() => {
  db.users.length = 0
  db.nextId = 1
  sentMails.length = 0
})

// ─── Tests ────────────────────────────────────────────────────────────────
describe('Activation de compte — parcours complet', () => {
  it('inscription → email reçu → clic sur le lien → compte activé', async () => {
    const { res } = await doSignup('Tonny.Spruyt@skynet.be')
    expect(res.status).toBe(201)
    expect(users()[0].email_verified).toBe(false)

    // Un email d'activation est parti, vers la bonne adresse.
    expect(sentMails).toHaveLength(1)
    expect(sentMails[0].to).toBe('tonny.spruyt@skynet.be')

    // Le lien pointe vers le site et vers la route qui ACTIVE le compte
    // (et pas vers la simple page de résultat, cause du bug de Tonny).
    const link = activationLinkFrom(sentMails[0].html)
    const url = new URL(link)
    expect(url.origin).toBe('https://petanquepro.fr')
    expect(url.pathname).toBe('/api/auth/verify-email')
    expect(url.searchParams.get('token')).toBeTruthy()

    // Le joueur clique : compte activé et page « succès ».
    const r = await click(link)
    expect([302, 303, 307, 308]).toContain(r.status)
    expect(r.location).toBe('https://petanquepro.fr/verify-email?status=success')
    expect(users()[0].email_verified).toBe(true)
  })

  it('le lien marche encore si un antivirus ou la messagerie l\'a ouvert avant le joueur', async () => {
    await doSignup('jean@orange.fr')
    const link = activationLinkFrom(sentMails[0].html)
    expect((await click(link)).location).toContain('status=success') // pré-clic du scanner
    expect((await click(link)).location).toContain('status=success') // vrai clic du joueur
  })

  it('« Renvoyer l\'email » garde valides les liens des emails précédents', async () => {
    const { cookie } = await doSignup('jean@free.fr')
    const first = activationLinkFrom(sentMails[0].html)
    const res = await resendVerification(authed('https://petanquepro.fr/api/auth/resend-verification', cookie))
    expect(res.status).toBe(200)
    expect(sentMails).toHaveLength(2)
    expect((await click(first)).location).toContain('status=success')
  })

  it('un lien bidon ou expiré affiche « lien invalide » sans activer', async () => {
    await doSignup('jean@sfr.fr')
    expect((await click('https://petanquepro.fr/api/auth/verify-email?token=nimportequoi')).location).toContain('status=invalid')

    const link = activationLinkFrom(sentMails[0].html)
    users()[0].verification_token_expires = new Date(Date.now() - 1000).toISOString()
    expect((await click(link)).location).toContain('status=invalid')
    expect(users()[0].email_verified).toBe(false)
  })
})

describe('Correction de l\'adresse email avant activation', () => {
  it('faute de frappe → correction → le lien part à la bonne adresse et active le compte', async () => {
    const { cookie } = await doSignup('petanque.chassieu4047@gmail.comm')
    const oldLink = activationLinkFrom(sentMails[0].html)

    const res = await changeEmail(authed('https://petanquepro.fr/api/auth/change-email', cookie, { email: 'Petanque.Chassieu4047@gmail.com' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ email: 'petanque.chassieu4047@gmail.com', sent: true })
    expect(users()[0].email).toBe('petanque.chassieu4047@gmail.com')

    // Nouvel email, à la nouvelle adresse.
    expect(sentMails).toHaveLength(2)
    expect(sentMails[1].to).toBe('petanque.chassieu4047@gmail.com')

    // L'ancien lien (parti vers la mauvaise adresse) ne doit plus rien activer.
    expect((await click(oldLink)).location).toContain('status=invalid')
    expect(users()[0].email_verified).toBe(false)

    // Le nouveau lien active le compte.
    expect((await click(activationLinkFrom(sentMails[1].html))).location).toContain('status=success')
    expect(users()[0].email_verified).toBe(true)
  })

  it('refuse une adresse déjà prise par un autre compte', async () => {
    await doSignup('deja@pris.fr')
    const { cookie } = await doSignup('jean@gmial.com')
    const res = await changeEmail(authed('https://petanquepro.fr/api/auth/change-email', cookie, { email: 'DEJA@pris.fr' }))
    expect(res.status).toBe(409)
    expect(users()[1].email).toBe('jean@gmial.com')
  })

  it('refuse une adresse mal formée', async () => {
    const { cookie } = await doSignup('jean@gmial.com')
    const res = await changeEmail(authed('https://petanquepro.fr/api/auth/change-email', cookie, { email: 'pas-une-adresse' }))
    expect(res.status).toBe(400)
  })

  it('un compte déjà activé ne peut pas changer d\'adresse par ce chemin', async () => {
    const { cookie } = await doSignup('jean@orange.fr')
    await click(activationLinkFrom(sentMails[0].html))
    const res = await changeEmail(authed('https://petanquepro.fr/api/auth/change-email', cookie, { email: 'autre@orange.fr' }))
    expect(res.status).toBe(400)
    expect(users()[0].email).toBe('jean@orange.fr')
  })

  it('refuse sans être connecté', async () => {
    const res = await changeEmail(new NextRequest('https://petanquepro.fr/api/auth/change-email', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'a@b.fr' }),
    }))
    expect(res.status).toBe(401)
  })
})
