'use client'

import { suggestEmail } from '@/lib/emailSuggest'

/**
 * « Tu voulais dire …@gmail.com ? » sous un champ email. Un clic applique la
 * correction ; sinon l'utilisateur garde son adresse telle quelle.
 */
export function EmailSuggestion({ value, onAccept, className = '' }: {
  value: string
  onAccept: (email: string) => void
  className?: string
}) {
  const suggestion = suggestEmail(value)
  if (!suggestion) return null
  return (
    <p className={`mt-1.5 text-xs text-amber-700 ${className}`} role="status">
      Tu voulais dire{' '}
      <button
        type="button"
        onClick={() => onAccept(suggestion)}
        className="font-semibold underline underline-offset-2 hover:text-amber-900"
      >
        {suggestion}
      </button>{' '}?
    </p>
  )
}

export default EmailSuggestion
