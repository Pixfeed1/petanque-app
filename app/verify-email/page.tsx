'use client'

import { Suspense, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { FadeIn, BouleSvg } from '@/components/ui'
import { Check } from '@/components/Icons'

// Résultat de l'activation de compte (après clic sur le lien de l'email).
// useSearchParams impose une frontière Suspense pour le prérendu (page publique).
function VerifyEmailContent() {
  const router = useRouter()
  const params = useSearchParams()
  // Les emails envoyés avant le correctif pointent ici avec ?token=… :
  // on transmet le jeton à l'API d'activation, qui revient avec ?status=…
  const token = params?.get('token')
  const forwarding = !!token && !params?.get('status')
  const status = params?.get('status') || 'invalid'
  const [count, setCount] = useState(4)

  useEffect(() => {
    if (forwarding) window.location.replace(`/api/auth/verify-email?token=${encodeURIComponent(token!)}`)
  }, [forwarding, token])

  useEffect(() => {
    if (status !== 'success') return
    const t = setInterval(() => setCount(c => c - 1), 1000)
    const go = setTimeout(() => router.push('/dashboard'), 4000)
    return () => { clearInterval(t); clearTimeout(go) }
  }, [status, router])

  if (forwarding) {
    return (
      <div className="min-h-screen bg-petanque-sable-pale flex items-center justify-center">
        <div className="text-center">
          <BouleSvg className="w-12 h-12 mx-auto animate-pulse" />
          <p className="mt-4 text-sm text-petanque-bois">Activation de ton compte…</p>
        </div>
      </div>
    )
  }

  const ok = status === 'success'
  return (
    <div className="min-h-screen bg-petanque-sable-pale flex items-center justify-center px-4">
      <FadeIn>
        <div className="w-full max-w-md bg-white rounded-2xl border border-petanque-sable-bord/50 shadow-sm p-8 text-center">
          <div className="flex justify-center mb-5"><BouleSvg className="w-12 h-12" /></div>
          {ok ? (
            <>
              <div className="w-12 h-12 mx-auto mb-4 rounded-full bg-petanque-vert-pale flex items-center justify-center text-petanque-vert-fonce"><Check className="w-6 h-6" /></div>
              <h1 className="text-xl font-medium text-petanque-vert-fonce mb-1">Compte activé 🎉</h1>
              <p className="text-sm text-petanque-bois mb-5">Ton email est confirmé. On t&apos;emmène à ton tableau de bord… ({count})</p>
              <button onClick={() => router.push('/dashboard')} className="px-5 py-2.5 rounded-lg bg-petanque-vert text-petanque-sable font-medium hover:bg-petanque-vert-fonce transition-colors">Continuer</button>
            </>
          ) : (
            <>
              <h1 className="text-xl font-medium text-petanque-vert-fonce mb-2">Lien invalide ou expiré</h1>
              <p className="text-sm text-petanque-bois mb-2">Bonne nouvelle possible : ton compte est peut-être <strong>déjà activé</strong> (certaines messageries vérifient les liens à ta place). Essaie d&apos;abord de te connecter.</p>
              <p className="text-sm text-petanque-bois mb-5">Si la connexion te redemande l&apos;activation, demande un nouvel email depuis le bandeau d&apos;activation.</p>
              <button onClick={() => router.push('/login')} className="px-5 py-2.5 rounded-lg bg-petanque-vert text-petanque-sable font-medium hover:bg-petanque-vert-fonce transition-colors">Se connecter</button>
            </>
          )}
        </div>
      </FadeIn>
    </div>
  )
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-petanque-sable-pale flex items-center justify-center">
        <BouleSvg className="w-12 h-12 animate-pulse" />
      </div>
    }>
      <VerifyEmailContent />
    </Suspense>
  )
}
