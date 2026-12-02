// Corrige l'adresse email d'un compte PAS ENCORE ACTIVÉ (faute de frappe à
// l'inscription), puis renvoie le lien d'activation à la nouvelle adresse.
// Un compte déjà activé ne passe pas par ici : son adresse a été prouvée.
import { NextRequest } from 'next/server'
import { z } from 'zod'
import { requireAuth, apiSuccess, apiError, parseJsonBody } from '@/lib/middleware'
import { applyRateLimit, RATE_LIMITS } from '@/lib/rate-limit'
import { query, queryOne } from '@/lib/db'
import { issueVerificationToken } from '@/lib/services/emailVerification'
import { sendVerificationEmail } from '@/lib/server/mailer'

const bodySchema = z.object({ email: z.string().trim().max(255).email('Adresse email invalide') })

export async function POST(request: NextRequest) {
  try {
    const limited = applyRateLimit(request, 'change-email', RATE_LIMITS.resetPassword)
    if (limited) return limited

    const authResult = await requireAuth(request)
    if (authResult instanceof Response) return authResult
    const { user } = authResult

    if (user.email_verified) {
      return apiError('Ton adresse est déjà confirmée.', 400)
    }

    const bodyResult = await parseJsonBody(request)
    if ('error' in bodyResult) return bodyResult.error
    const parsed = bodySchema.safeParse(bodyResult.data)
    if (!parsed.success) return apiError('Adresse email invalide (ex. : nom@exemple.fr)', 400)
    const email = parsed.data.email.toLowerCase()

    if (email === (user.email || '').toLowerCase()) {
      return apiError('C\'est déjà l\'adresse de ton compte.', 400)
    }

    const taken = await queryOne<{ id: string }>(
      'SELECT id FROM users WHERE LOWER(email) = $1 AND id <> $2',
      [email, user.id]
    )
    if (taken) {
      return apiError('Cette adresse est déjà utilisée par un autre compte. Connecte-toi avec elle, ou utilise « Mot de passe oublié ».', 409)
    }

    // Nouveaux jetons : les anciens liens (activation, mot de passe oublié) sont
    // partis vers la mauvaise adresse, ils ne doivent plus rien débloquer.
    try {
      await query(
        `UPDATE users SET email = $1, verification_token = NULL, verification_token_expires = NULL,
                reset_token = NULL, reset_token_expires = NULL, updated_at = NOW()
         WHERE id = $2 AND email_verified = false`,
        [email, user.id]
      )
    } catch (e: any) {
      if (e?.code === '23505') {
        return apiError('Cette adresse est déjà utilisée par un autre compte.', 409)
      }
      throw e
    }

    const token = await issueVerificationToken(user.id)
    try {
      await sendVerificationEmail(email, token, user.full_name || undefined)
    } catch (e) {
      console.error('change-email: envoi du mail impossible:', e)
      return apiSuccess({ email, sent: false })
    }
    return apiSuccess({ email, sent: true })
  } catch (error) {
    console.error('❌ change-email:', error)
    return apiError('Erreur lors du changement d\'adresse', 500)
  }
}
