import { describe, it, expect } from 'vitest'
import { sanitizeTournoiSettings } from '@/lib/validations'

// Les réglages passent par une liste blanche côté serveur : un réglage absent
// de cette liste disparaît sans erreur à l'enregistrement du tournoi.
describe('sanitizeTournoiSettings', () => {
  it('conserve « aucun terrain » (terrains optionnels)', () => {
    expect(sanitizeTournoiSettings({ terrains: 0 }).terrains).toBe(0)
  })

  it('conserve le choix « élimination directe »', () => {
    expect(sanitizeTournoiSettings({ eliminationDirecte: true }).eliminationDirecte).toBe(true)
    expect(sanitizeTournoiSettings({ eliminationDirecte: false }).eliminationDirecte).toBe(false)
  })

  it('borne toujours le nombre de terrains à 50', () => {
    expect(sanitizeTournoiSettings({ terrains: 999 }).terrains).toBe(50)
  })
})
