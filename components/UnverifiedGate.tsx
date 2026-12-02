'use client'

import { useState } from 'react'
import { usePathname } from 'next/navigation'
import { useAuth } from '@/app/providers/AuthProvider'
import { useToast } from '@/components/ui/Toast'
import { FadeIn, BouleSvg } from '@/components/ui'
import { EmailSuggestion } from '@/components/EmailSuggestion'
import { suggestEmail } from '@/lib/emailSuggest'

// Routes accessibles sans compte activé (auth, activation, pages publiques).
const EXEMPT_EXACT = ['/', '/login', '/signup', '/verify-email', '/reset-password', '/avis', '/modes', '/features', '/guide', '/faq', '/contact', '/rejoindre']
function isExempt(pathname: string): boolean {
  return EXEMPT_EXACT.includes(pathname)
    || pathname.startsWith('/legal/')
    || pathname.startsWith('/rejoindre/')
    || pathname.startsWith('/verify-email')
}

/**
 * Bloque l'accès à l'app tant que l'email n'est pas vérifié : un utilisateur
 * connecté mais non activé ne voit qu'un écran d'activation (rien à consulter ni
 * créer). Les comptes OAuth (Google) sont vérifiés d'office, donc jamais bloqués.
 * Les anciens comptes sont « grandfathered » vérifiés (migration 011).
 */
export function UnverifiedGate({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated } = useAuth()
  const pathname = usePathname() || '/'
  const { showSuccess, showError } = useToast()
  const [busy, setBusy] = useState(false)
  // Correction d'adresse (faute de frappe à l'inscription).
  const [editing, setEditing] = useState(false)
  const [newEmail, setNewEmail] = useState('')
  const [editError, setEditError] = useState('')
  const [emailShown, setEmailShown] = useState<string | null>(null)

  const blocked = isAuthenticated && user && !user.email_verified && !isExempt(pathname)
  if (!blocked) return <>{children}</>

  const resend = async () => {
    setBusy(true)
    try {
      const res = await fetch('/api/auth/resend-verification', { method: 'POST', credentials: 'include' })
      if (res.ok) showSuccess('Email d\'activation renvoyé — pense à vérifier tes spams.')
      else showError('Impossible d\'envoyer l\'email pour le moment.')
    } catch { showError('Erreur réseau') } finally { setBusy(false) }
  }
  const currentEmail = emailShown ?? user!.email
  // Domaine suspect (gmail.comm…) : on le signale tout de suite.
  const typo = suggestEmail(currentEmail)

  const startEdit = (prefill?: string) => {
    setNewEmail(prefill ?? currentEmail)
    setEditError('')
    setEditing(true)
  }
  const saveEmail = async () => {
    setBusy(true)
    setEditError('')
    try {
      const res = await fetch('/api/auth/change-email', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: newEmail.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setEditError(data.error || 'Impossible de changer l\'adresse pour le moment.'); return }
      setEmailShown(data.email)
      setEditing(false)
      if (data.sent === false) showError('Adresse corrigée, mais l\'email n\'a pas pu partir. Clique sur « Renvoyer ».')
      else showSuccess('Adresse corrigée. Le lien d\'activation vient de partir.')
    } catch { setEditError('Erreur réseau') } finally { setBusy(false) }
  }

  const logout = async () => {
    try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }) } catch {}
    window.location.href = '/login'
  }

  return (
    <div className="min-h-screen bg-petanque-sable-pale flex items-center justify-center px-4">
      <FadeIn>
        <div className="w-full max-w-md bg-white rounded-2xl border border-petanque-sable-bord/50 shadow-sm p-8 text-center">
          <div className="flex justify-center mb-5"><BouleSvg className="w-12 h-12" /></div>
          <h1 className="text-xl font-medium text-petanque-vert-fonce mb-2">Active ton compte ✉️</h1>
          {editing ? (
            <div className="text-left mb-6">
              <label htmlFor="fix-email" className="block text-sm font-medium text-petanque-vert-fonce mb-2">Ta bonne adresse email</label>
              <input
                id="fix-email"
                type="email"
                value={newEmail}
                onChange={e => setNewEmail(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && newEmail.trim()) saveEmail() }}
                autoFocus
                className="w-full px-3 py-2.5 border border-petanque-sable-bord rounded-lg focus:ring-2 focus:ring-petanque-vert/40 focus:border-transparent outline-none text-sm"
              />
              <EmailSuggestion value={newEmail} onAccept={setNewEmail} />
              {editError && <p className="mt-2 text-sm text-petanque-cochonnet-fonce">{editError}</p>}
              <div className="flex gap-2 mt-4">
                <button onClick={saveEmail} disabled={busy || !newEmail.trim()}
                  className="flex-1 px-3 py-2.5 rounded-lg bg-petanque-vert text-petanque-sable font-medium hover:bg-petanque-vert-fonce disabled:opacity-50 transition-colors">
                  {busy ? 'Envoi…' : 'Corriger et renvoyer'}
                </button>
                <button onClick={() => setEditing(false)} disabled={busy}
                  className="px-4 py-2.5 rounded-lg border border-petanque-sable-bord text-petanque-bois hover:text-petanque-vert-fonce transition-colors">
                  Annuler
                </button>
              </div>
            </div>
          ) : (
            <>
              <p className="text-sm text-petanque-bois mb-1 leading-relaxed">
                On a envoyé un lien d&apos;activation à <strong className="text-petanque-vert-fonce break-all">{currentEmail}</strong>.
              </p>
              {typo ? (
                <p className="text-sm text-amber-700 mb-3 leading-relaxed">
                  Cette adresse semble contenir une faute.{' '}
                  <button onClick={() => startEdit(typo)} className="font-semibold underline underline-offset-2 hover:text-amber-900">
                    Corriger en {typo}
                  </button>
                </p>
              ) : (
                <button onClick={() => startEdit()} className="text-sm text-petanque-vert-fonce underline underline-offset-2 hover:text-petanque-vert mb-3">
                  Ce n&apos;est pas la bonne adresse ? Corriger
                </button>
              )}
              <p className="text-sm text-petanque-bois mb-6 leading-relaxed">
                Clique sur le lien reçu pour débloquer ton accès. (Pense à regarder tes <strong>spams</strong>.)
              </p>
            </>
          )}
          {!editing && <button onClick={resend} disabled={busy}
            className="w-full py-3 rounded-lg bg-petanque-vert text-petanque-sable font-medium hover:bg-petanque-vert-fonce disabled:opacity-50 transition-colors mb-3">
            {busy ? 'Envoi…' : 'Renvoyer l\'email d\'activation'}
          </button>}
          <button onClick={logout} className="text-sm text-petanque-bois hover:text-petanque-vert-fonce underline underline-offset-2">
            Se déconnecter
          </button>
        </div>
      </FadeIn>
    </div>
  )
}
