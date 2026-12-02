/**
 * Hook principal pour charger et gérer les données d'un tournoi
 * Centralise le chargement de: tournament, teams, matches
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import { useAuth } from '@/app/providers/AuthProvider'
import { useRealtimeUpdates } from '@/hooks/useRealtimeUpdates'
import type { Joueur } from '@/lib/types'

// Types locaux pour le hook
export interface TournamentSettings {
  date: string
  time: string
  location?: string
  terrains: number
  terrainNames?: string[]
  maxPoints: number
  pouleSize?: number
  eliminationFormat?: 'simple' | 'double'
  meleeRotation?: 'par_tour' | 'par_match'
  nombreParties?: number
  eliminationDirecte?: boolean
  mixiteObligatoire?: boolean
  mixiteAdversaire?: boolean
  qualifiedPerPoule?: number
  consolante?: boolean
  fairPlay?: boolean
  recordMenes?: boolean
  timeLimit?: boolean
  timeLimitMinutes?: number
  current_round?: number
  melee_tournante_players?: string[]
  poules_created?: boolean
  allowPhotos?: boolean
  sendNotifications?: boolean
  players: string[]
  // Mode « Personnalisé » : config du moteur de règles libre + nombre d'équipes d'origine.
  ruleEngine?: {
    formation?: { method?: string; teamSize?: number }
    phases?: { type: string }[]
    [k: string]: unknown
  }
  ruleEngineTeamCount?: number
  equilibrageNiveau?: boolean
}

export interface Tournament {
  id: string
  name: string
  mode: 'choisi' | 'melee_fixe' | 'melee_tournante' | 'personnalise'
  format: 'tete_a_tete' | 'doublette' | 'triplette'
  status: 'preparation' | 'en_cours' | 'termine'
  settings: TournamentSettings
  org_id?: string
}

export interface EquipeJoueur {
  joueur: Joueur
  role: string
}

export interface Team {
  id: string
  name: string
  joueur_ids?: string[]
  equipes_joueurs?: EquipeJoueur[]
  victories?: number
  defeats?: number
  difference?: number
  points?: number
  pointsFor?: number
  pointsAgainst?: number
}

export interface Manche {
  scoreA: number
  scoreB: number
}

export interface Match {
  id: string
  equipe_a: Team | null
  equipe_b: Team | null
  equipe_a_id?: string
  equipe_b_id?: string
  terrain: number | null
  tour: number
  status: 'a_jouer' | 'en_cours' | 'termine' | 'en_attente_validation'
  score_a: number
  score_b: number
  type?: 'poule' | 'elimination' | 'demi' | 'finale' | 'petite_finale' | 'bye' | 'quart' | 'huitieme'
  poule?: string
  round?: number
  manches_json?: Manche[]
  started_at?: string
  ended_at?: string
  validated_at?: string
  played_at?: string
  proposed_by?: string
  proposed_at?: string
  tournoi?: Tournament
}

interface UseTournamentDataProps {
  tournamentId: string | string[] | undefined
}

interface UseTournamentDataReturn {
  // States
  tournament: Tournament | null
  setTournament: React.Dispatch<React.SetStateAction<Tournament | null>>
  teams: Team[]
  setTeams: React.Dispatch<React.SetStateAction<Team[]>>
  matches: Match[]
  setMatches: React.Dispatch<React.SetStateAction<Match[]>>
  loading: boolean
  isOrganizer: boolean
  userPlan: string
  realtimeConnected: boolean

  // Actions
  loadTournamentData: () => Promise<void>
  checkAndUpdateTournamentStatus: (tournamentData: Tournament, matchesData: Match[]) => Promise<Tournament>
}

export function useTournamentData({ tournamentId }: UseTournamentDataProps): UseTournamentDataReturn {
  const { user, organization, orgRole } = useAuth()

  // States principaux
  const [tournament, setTournament] = useState<Tournament | null>(null)
  const [teams, setTeams] = useState<Team[]>([])
  const [matches, setMatches] = useState<Match[]>([])
  const [loading, setLoading] = useState(true)
  const [isOrganizer, setIsOrganizer] = useState(false)
  const [userPlan, setUserPlan] = useState('free')

  // Récupérer le plan de l'utilisateur
  useEffect(() => {
    if (organization?.settings?.plan && typeof organization.settings.plan === 'string') {
      setUserPlan(organization.settings.plan)
    }
  }, [organization])

  /**
   * Vérifie et met à jour automatiquement le statut du tournoi
   * - preparation -> en_cours si matchs commencés
   * - en_cours -> termine si tous matchs finis
   */
  const checkAndUpdateTournamentStatus = useCallback(async (
    tournamentData: Tournament,
    matchesData: Match[]
  ): Promise<Tournament> => {
    if (matchesData.length === 0) return tournamentData

    // 1. Si le tournoi est en "préparation" et qu'un match a commencé ou est terminé, passer à "en_cours"
    if (tournamentData.status === 'preparation') {
      const hasStartedMatches = matchesData.some(m => m.status === 'en_cours' || m.status === 'termine')

      if (hasStartedMatches) {
        try {
          const updateResponse = await fetch(`/api/tournois/${tournamentId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ status: 'en_cours' })
          })

          if (updateResponse.ok) {
            const updatedTournoi = await updateResponse.json()
            setTournament(updatedTournoi)
            return updatedTournoi
          }
        } catch (error) {
          console.error('Erreur mise à jour statut tournoi en_cours:', error)
        }
      }
    }

    // 2. Si le tournoi est "en_cours" et que tous les matchs sont terminés, passer à "termine"
    // MAIS seulement si les phases finales sont bien terminées (pas juste les poules)
    //
    // EXCEPTION mêlée tournante ET mode « N parties » : ne JAMAIS clôturer
    // automatiquement. « Tous les matchs de la partie terminés » est précisément
    // la condition pour lancer la partie suivante — une clôture auto à ce moment
    // fermait le tournoi avant que l'organisateur puisse lancer la partie 2
    // (catch-22). Ces tournois se terminent via le bouton explicite « Clôturer ».
    if (
      tournamentData.status === 'en_cours' &&
      tournamentData.mode !== 'melee_tournante' &&
      !tournamentData.settings?.nombreParties
    ) {
      const allMatchesFinished = matchesData.every(m => m.status === 'termine')

      if (allMatchesFinished) {
        const eliminationTypes = ['elimination', 'finale', 'petite_finale', 'demi', 'quart', 'huitieme']
        const hasEliminationMatches = matchesData.some(m => eliminationTypes.includes(m.type || ''))
        const hasFinaleTerminee = matchesData.some(m =>
          (m.type === 'finale' || m.type === 'petite_finale') && m.status === 'termine'
        )
        const qualifiedPerPoule = tournamentData.settings?.qualifiedPerPoule ?? 0
        const hasOnlyPouleMatches = matchesData.every(m => m.type === 'poule' || m.type === 'bye')

        // Ne pas terminer si : il n'y a que des matchs de poule, des qualifiés sont prévus,
        // mais aucun match d'élimination n'a encore été créé
        if (hasOnlyPouleMatches && qualifiedPerPoule > 0) {
          return tournamentData
        }

        // Ne pas terminer si des matchs d'élimination existent mais qu'aucune finale n'est terminée
        if (hasEliminationMatches && !hasFinaleTerminee) {
          return tournamentData
        }
      }

      if (allMatchesFinished) {
        try {
          const updateResponse = await fetch(`/api/tournois/${tournamentId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ status: 'termine' })
          })

          if (updateResponse.ok) {
            const updatedTournoi = await updateResponse.json()
            setTournament(updatedTournoi)
            return updatedTournoi
          }
        } catch (error) {
          console.error('Erreur mise à jour statut tournoi termine:', error)
        }
      }
    }

    return tournamentData
  }, [tournamentId])

  /**
   * Charge toutes les données du tournoi (tournoi, équipes, matchs)
   */
  const loadTournamentData = useCallback(async () => {
    if (!tournamentId) return

    try {
      // Charger le tournoi
      const tournamentResponse = await fetch(`/api/tournois/${tournamentId}`, {
        credentials: 'include'
      })

      if (!tournamentResponse.ok) throw new Error('Erreur chargement tournoi')
      const tournamentData = await tournamentResponse.json()

      if (tournamentData) {
        setTournament(tournamentData)

        // Charger les équipes - enrichies avec les joueurs via l'API
        const teamsResponse = await fetch(`/api/equipes?tournoi_id=${tournamentId}`, {
          credentials: 'include'
        })

        if (!teamsResponse.ok) throw new Error('Erreur chargement équipes')
        const teamsData = await teamsResponse.json()

        // Optimisation: charger tous les joueurs de l'org en une seule requête
        // puis les mapper aux équipes côté client (évite N+1 queries)
        const allJoueurIds = new Set<string>()
        teamsData.forEach((team: Team) => {
          if (team.joueur_ids && Array.isArray(team.joueur_ids)) {
            team.joueur_ids.forEach(id => allJoueurIds.add(id))
          }
        })

        let joueursMap: Map<string, Joueur> = new Map()
        if (allJoueurIds.size > 0 && organization?.id) {
          try {
            const joueursResponse = await fetch(`/api/joueurs?org_id=${organization.id}&limit=1000`, {
              credentials: 'include'
            })
            if (joueursResponse.ok) {
              const joueursData = await joueursResponse.json()
              const joueurs = Array.isArray(joueursData) ? joueursData : joueursData.joueurs || []
              joueurs.forEach((j: Joueur) => joueursMap.set(j.id, j))
            }
          } catch (e) {
            console.warn('Erreur chargement joueurs:', e)
          }
        }

        // Enrichir les équipes avec les joueurs du cache
        const enrichedTeams = teamsData.map((team: Team) => {
          if (team.joueur_ids && Array.isArray(team.joueur_ids) && team.joueur_ids.length > 0) {
            team.equipes_joueurs = team.joueur_ids
              .map(id => joueursMap.get(id))
              .filter((j): j is Joueur => j !== undefined)
              .map(joueur => ({ joueur, role: 'joueur' }))
          }
          return team
        })
        setTeams(enrichedTeams)

        // Charger les matchs
        const matchesResponse = await fetch(`/api/matches?tournoi_id=${tournamentId}`, {
          credentials: 'include'
        })

        if (!matchesResponse.ok) throw new Error('Erreur chargement matchs')
        const matchesData = await matchesResponse.json()

        // Mise à jour de l'état des matchs
        setMatches(matchesData || [])

        // Vérifier et mettre à jour le statut du tournoi si nécessaire
        const finalTournamentData = await checkAndUpdateTournamentStatus(tournamentData, matchesData)

        // Vérifier si l'utilisateur est organisateur : il faut être owner ou
        // admin du club, pas simple membre — sinon tout joueur avec un compte
        // verrait les contrôles d'organisation (démarrer, phases finales…).
        if (user && organization && finalTournamentData.org_id === organization.id &&
            (orgRole === 'owner' || orgRole === 'admin')) {
          setIsOrganizer(true)
        } else {
          setIsOrganizer(false)
        }
      }
    } catch (error) {
      console.error('Erreur chargement tournoi:', error)
      // Erreur silencieuse côté hook - le composant affichera un état d'erreur via loading/tournament null
    } finally {
      setLoading(false)
    }
  }, [tournamentId, user, organization, orgRole, checkAndUpdateTournamentStatus])

  // Charger les données au montage
  useEffect(() => {
    if (user && tournamentId) {
      loadTournamentData()
    }
  }, [user, tournamentId, loadTournamentData])

  // Temps réel via SSE quand le tournoi est en cours
  const isLive = !!tournament && tournament.status === 'en_cours'
  const tournamentIdStr = typeof tournamentId === 'string' ? tournamentId : Array.isArray(tournamentId) ? tournamentId[0] : undefined

  // Debounce pour éviter les re-fetch trop fréquents (multiples events rapides)
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined)

  const handleRealtimeEvent = useCallback((event: { type: string }) => {
    if (event.type === 'connected') return

    // Debounce: attendre 500ms après le dernier event avant de re-fetch
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      loadTournamentData()
    }, 500)
  }, [loadTournamentData])

  const { connected: realtimeConnected } = useRealtimeUpdates({
    tournoiId: tournamentIdStr,
    enabled: isLive,
    onEvent: handleRealtimeEvent
  })

  // Fallback: polling toutes les 30s si SSE n'est pas connecté (réseau instable)
  useEffect(() => {
    if (!isLive) return

    // Si SSE est connecté, pas besoin de polling agressif
    // Juste un safety net toutes les 30s
    const interval = setInterval(() => {
      loadTournamentData()
    }, realtimeConnected ? 30000 : 10000)

    // Rafraîchir quand l'utilisateur revient sur l'onglet
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        loadTournamentData()
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [isLive, realtimeConnected, loadTournamentData])

  // Cleanup debounce
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [])

  return {
    // States
    tournament,
    setTournament,
    teams,
    setTeams,
    matches,
    setMatches,
    loading,
    isOrganizer,
    userPlan,
    realtimeConnected,

    // Actions
    loadTournamentData,
    checkAndUpdateTournamentStatus
  }
}

export default useTournamentData
